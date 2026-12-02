// Dos formas de jugar con la misma interfaz:
//   LocalGame  — todos en el mismo dispositivo; las reglas corren aquí.
//   OnlineGame — cada uno en el suyo; las reglas corren en el servidor (Cloudflare) y aquí solo se dibuja.
// Ambas avisan con on('lobby' | 'state' | 'error' | 'status', fn) y reciben acciones con send(action).
import { createGame, applyAction, viewFor } from '../shared/rules.js';
import { SERVER_URL } from './config.js';

class Emitter {
  constructor() { this.fns = {}; }
  on(type, fn) { (this.fns[type] ||= []).push(fn); return this; }
  emit(type, data) { (this.fns[type] || []).forEach((fn) => fn(data)); }
}

export class LocalGame extends Emitter {
  constructor() { super(); this.local = true; this.me = null; this.state = null; }
  start(players) {
    this.state = createGame({ seed: `${Date.now()}-${Math.random()}`, players });
    this.emit('state', { view: viewFor(this.state), events: [{ type: 'start' }] });
  }
  send(action) {
    const res = applyAction(this.state, action);
    if (res.error) { this.emit('error', { message: res.error }); return; }
    this.state = res.state;
    this.emit('state', { view: viewFor(this.state), events: res.events });
  }
  close() {}
}

// Identificador estable de este navegador: permite volver a la partida tras recargar o perder la conexión
export function playerId() {
  try {
    let id = localStorage.getItem('cd-player');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('cd-player', id); }
    return id;
  } catch { return crypto.randomUUID(); }
}

export async function createRoom() {
  const res = await fetch(`${SERVER_URL}/api/rooms`, { method: 'POST' });
  if (!res.ok) throw new Error('No se pudo crear la sala');
  return (await res.json()).code;
}

export class OnlineGame extends Emitter {
  constructor(code, name) {
    super();
    this.local = false; this.code = code.toUpperCase(); this.name = name; this.me = playerId();
    this.tries = 0; this.closed = false;
    this.connect();
  }
  connect() {
    const url = `${SERVER_URL.replace(/^http/, 'ws')}/api/rooms/${this.code}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.addEventListener('open', () => {
      this.tries = 0;
      this.emit('status', { online: true });
      ws.send(JSON.stringify({ t: 'hello', id: this.me, name: this.name }));
    });
    ws.addEventListener('message', (e) => {
      let msg; try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.t === 'lobby') this.emit('lobby', msg);
      else if (msg.t === 'state') this.emit('state', msg);
      else if (msg.t === 'error') { this.emit('error', msg); if (msg.fatal) this.close(); }
    });
    ws.addEventListener('close', () => {
      if (this.closed) return;
      this.emit('status', { online: false });
      // Reconexión con espera creciente
      const wait = Math.min(8000, 500 * 2 ** this.tries++);
      setTimeout(() => !this.closed && this.connect(), wait);
    });
  }
  pick(char) { this.raw({ t: 'pick', char }); }
  startGame() { this.raw({ t: 'start' }); }
  send(action) { this.raw({ t: 'act', action }); }
  raw(msg) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg)); }
  close() { this.closed = true; this.raw({ t: 'leave' }); this.ws?.close(); }
}
