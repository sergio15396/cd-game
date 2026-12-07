// Servidor de partidas de CyberDungeon en Cloudflare.
//   Worker       — crea salas y conecta a cada jugador con la suya.
//   GameRoom     — un Durable Object por sala: guarda la partida, aplica las reglas (shared/rules.js)
//                  y reparte a cada jugador lo que puede ver. Usa WebSockets hibernables: mientras nadie
//                  mueve ficha, la sala no consume nada.
import { DurableObject } from 'cloudflare:workers';
import { createGame, applyAction, viewFor } from '../shared/rules.js';
import { CHARACTER_IDS } from '../shared/data.js';
import { STICKER_IDS, CHAT_MAX } from '../shared/stickers.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I para dictarlo sin dudas
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % ALPHABET.length]).join('');

const OFFLINE_GRACE_MS = 20_000;          // si el jugador al que le toca se desconecta, su turno pasa a los 20 s
const LOBBY_GRACE_MS = 60_000;            // en la sala de espera, se le guarda el sitio un minuto
const IDLE_CLEANUP_MS = 24 * 3600_000;    // las salas sin actividad se borran al día
const CHAT_KEEP = 40;                     // mensajes que se guardan para quien entra o se reconecta
const CHAT_GAP_MS = 700;                  // como mucho un mensaje cada 0,7 s por jugador

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/api/health') return json({ ok: true });
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let i = 0; i < 5; i++) {
        const code = newCode();
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        if (await stub.init(code)) return json({ code });
      }
      return json({ error: 'No se pudo crear la sala' }, 503);
    }
    const m = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/ws$/i);
    if (m) {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'Se esperaba un WebSocket' }, 426);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1].toUpperCase()));
      return stub.fetch(request);
    }
    return json({ error: 'No encontrado' }, 404);
  },
};

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.data = null;
    this.lastChat = new Map(); // jugador -> hora de su último mensaje (en memoria: basta contra el spam)
    ctx.blockConcurrencyWhile(async () => { this.data = (await ctx.storage.get('data')) || null; });
  }

  async init(code) {
    if (this.data) return false;
    this.data = { code, created: Date.now(), active: Date.now(), host: null, players: [], game: null, away: {} };
    await this.save();
    return true;
  }

  async fetch() {
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    if (!this.data) {
      pair[1].send(JSON.stringify({ t: 'error', fatal: true, message: 'No existe ninguna sala con ese código.' }));
      pair[1].close(4004, 'sala inexistente');
    }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  // ---------- Utilidades ----------
  async save() { this.data.active = Date.now(); await this.ctx.storage.put('data', this.data); await this.schedule(); }
  sockets() { return this.ctx.getWebSockets().filter((ws) => ws.readyState === 1); }
  online() { return new Set(this.sockets().map((ws) => ws.deserializeAttachment()?.id).filter(Boolean)); }
  send(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch { /* cerrado */ } }
  lobbyMsg() {
    const on = this.online();
    return { t: 'lobby', code: this.data.code, host: this.data.host, started: !!this.data.game, players: this.data.players.map((p) => ({ ...p, online: on.has(p.id) })) };
  }
  stateMsg(events = []) {
    const on = this.online();
    const view = viewFor(this.data.game);
    view.players.forEach((p) => { p.online = on.has(p.id); });
    return { t: 'state', view, events };
  }
  broadcast(msg) { const s = JSON.stringify(msg); this.sockets().forEach((ws) => { try { ws.send(s); } catch { /* cerrado */ } }); }
  broadcastAll(events) { this.broadcast(this.lobbyMsg()); if (this.data.game) this.broadcast(this.stateMsg(events)); }

  // ---------- Mensajes ----------
  async webSocketMessage(ws, raw) {
    if (!this.data) return;
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const me = ws.deserializeAttachment()?.id;
    const d = this.data;

    if (msg.t === 'hello') {
      const id = String(msg.id || '').slice(0, 64), name = String(msg.name || '').trim().slice(0, 18) || 'Operativo';
      if (!id) return;
      const known = d.players.find((p) => p.id === id);
      if (!known) {
        if (d.game) return this.reject(ws, 'La partida de esta sala ya ha empezado.');
        if (d.players.length >= 3) return this.reject(ws, 'La sala está completa: ya hay tres operativos.');
        d.players.push({ id, name, char: null });
      } else if (!d.game) known.name = name;
      // Una sola conexión por jugador: la anterior se cierra
      this.sockets().forEach((other) => { if (other !== ws && other.deserializeAttachment()?.id === id) other.close(4000, 'otra pestaña'); });
      ws.serializeAttachment({ id });
      delete d.away[id];
      if (!d.host || !d.players.some((p) => p.id === d.host)) d.host = id;
      await this.save();
      this.broadcast(this.lobbyMsg());
      if (d.game) { this.send(ws, this.stateMsg([])); this.broadcast(this.stateMsg([])); }
      this.send(ws, { t: 'chatlog', list: d.chat || [] });
      return;
    }
    if (!me) return;
    const player = d.players.find((p) => p.id === me);
    if (!player) return;

    if (msg.t === 'pick' && !d.game) {
      if (!CHARACTER_IDS.includes(msg.char)) return;
      if (d.players.some((p) => p.id !== me && p.char === msg.char)) return this.send(ws, { t: 'error', message: 'Ese operativo ya está elegido.' });
      player.char = msg.char;
      await this.save();
      this.broadcast(this.lobbyMsg());
      return;
    }
    if (msg.t === 'start' && !d.game) {
      if (d.host !== me) return this.send(ws, { t: 'error', message: 'Solo el anfitrión puede empezar.' });
      if (d.players.length < 2 || d.players.some((p) => !p.char)) return this.send(ws, { t: 'error', message: 'Hacen falta al menos dos jugadores con operativo.' });
      const seed = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      d.game = createGame({ seed, players: d.players });
      await this.save();
      this.broadcastAll([{ type: 'start' }]);
      return;
    }
    if (msg.t === 'act' && d.game) {
      const action = { ...msg.action, player: me };     // nadie actúa en nombre de otro
      if (action.type === 'forfeitTurn') return;          // reservado al servidor
      const res = applyAction(d.game, action);
      if (res.error) return this.send(ws, { t: 'error', message: res.error });
      d.game = res.state;
      await this.save();
      this.broadcast(this.stateMsg(res.events));
      return;
    }
    if (msg.t === 'chat') {
      const now = Date.now();
      if (now - (this.lastChat.get(me) || 0) < CHAT_GAP_MS) return;
      const sticker = STICKER_IDS.includes(msg.sticker) ? msg.sticker : null;
      const text = sticker ? '' : String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
      if (!sticker && !text) return;
      this.lastChat.set(me, now);
      const char = d.game?.players.find((p) => p.id === me)?.char || player.char || null;
      const entry = { id: crypto.randomUUID().slice(0, 8), from: me, name: player.name, char, text, sticker, at: now };
      (d.chat ||= []).push(entry);
      if (d.chat.length > CHAT_KEEP) d.chat.splice(0, d.chat.length - CHAT_KEEP);
      await this.save();
      this.broadcast({ t: 'chat', msg: entry });
      return;
    }
    if (msg.t === 'leave') {
      if (!d.game) {
        d.players = d.players.filter((p) => p.id !== me);
        if (d.host === me) d.host = d.players[0]?.id || null;
        await this.save();
        this.broadcast(this.lobbyMsg());
      }
      ws.close(1000, 'sale');
    }
  }

  reject(ws, message) { this.send(ws, { t: 'error', fatal: true, message }); ws.close(4003, 'rechazado'); }

  async webSocketClose(ws) { await this.disconnected(ws); }
  async webSocketError(ws) { await this.disconnected(ws); }
  async disconnected(ws) {
    if (!this.data) return;
    const id = ws.deserializeAttachment()?.id;
    if (!id) return;
    // ¿Sigue conectado desde otra pestaña?
    if (this.sockets().some((o) => o !== ws && o.deserializeAttachment()?.id === id)) return;
    // Quien ya ha salido de la sala no deja sitio guardado (si no, la alarma se disparaba en bucle)
    if (!this.data.players.some((p) => p.id === id)) return;
    this.data.away[id] = Date.now();
    await this.save();
    const others = this.sockets().filter((o) => o !== ws);
    const lobby = JSON.stringify({ ...this.lobbyMsg(), players: this.lobbyMsg().players.map((p) => (p.id === id ? { ...p, online: false } : p)) });
    others.forEach((o) => { try { o.send(lobby); } catch { /* cerrado */ } });
    if (this.data.game) {
      const st = this.stateMsg([]);
      st.view.players.forEach((p) => { if (p.id === id) p.online = false; });
      const s = JSON.stringify(st);
      others.forEach((o) => { try { o.send(s); } catch { /* cerrado */ } });
    }
  }

  // Quién tiene que actuar ahora mismo
  waitingOn() {
    const g = this.data.game;
    if (!g || g.phase !== 'playing') return null;
    const pend = g.pending;
    if (pend?.kind === 'pvp' && pend.stage === 'target') return pend.target;
    return g.players[g.turn].id;
  }

  // Una única alarma: el turno de un desconectado, el sitio en la sala de espera o la limpieza
  async schedule() {
    // Arreglo del 7 de diciembre de 2026: la alarma se reprogramaba en el pasado y se disparaba sin parar
    // (sitios guardados de quien ya no estaba, o el turno de un desconectado con la sala vacía), agotando
    // el límite diario de Durable Objects de la cuenta.
    const d = this.data, now = Date.now(), times = [d.active + IDLE_CLEANUP_MS];
    for (const id of Object.keys(d.away)) if (!d.players.some((p) => p.id === id)) delete d.away[id];
    const w = this.waitingOn();
    if (w && d.away[w] && this.online().size > 0) times.push(d.away[w] + OFFLINE_GRACE_MS);
    if (!d.game) Object.values(d.away).forEach((t) => times.push(t + LOBBY_GRACE_MS));
    let next = Math.min(...times);
    if (next <= now && next !== d.active + IDLE_CLEANUP_MS) next = now + 30_000; // vencido y sin nada que hacer
    await this.ctx.storage.setAlarm(Math.max(now + 1000, next));
  }

  async alarm() {
    const d = this.data;
    if (!d) return;
    const now = Date.now();
    if (now >= d.active + IDLE_CLEANUP_MS) {
      this.sockets().forEach((ws) => ws.close(1001, 'sala cerrada'));
      await this.ctx.storage.deleteAll();
      this.data = null;
      return;
    }
    const on = this.online();
    if (!d.game) {
      // Sala de espera: fuera quien lleva un minuto sin volver
      const gone = d.players.filter((p) => !on.has(p.id) && d.away[p.id] && now - d.away[p.id] >= LOBBY_GRACE_MS).map((p) => p.id);
      if (gone.length) {
        d.players = d.players.filter((p) => !gone.includes(p.id));
        gone.forEach((id) => delete d.away[id]);
        if (!d.players.some((p) => p.id === d.host)) d.host = d.players.find((p) => on.has(p.id))?.id || d.players[0]?.id || null;
        await this.save();
        this.broadcast(this.lobbyMsg());
        return;
      }
    }
    const w = this.waitingOn();
    if (w && on.size > 0 && !on.has(w) && d.away[w] && now - d.away[w] >= OFFLINE_GRACE_MS) {
      const res = applyAction(d.game, { type: 'forfeitTurn', player: w });
      if (!res.error) {
        d.game = res.state;
        d.away[w] = now; // si sigue fuera, su siguiente turno también pasa tras la espera
        await this.save();
        this.broadcast(this.stateMsg(res.events));
        return;
      }
    }
    await this.schedule();
  }
}
