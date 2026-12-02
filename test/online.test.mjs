// Prueba de extremo a extremo contra el servidor local (npx wrangler dev): node test/online.test.mjs
import assert from 'node:assert/strict';
import { reachable, roomAt } from '../shared/rules.js';
const BASE = process.env.SERVER || 'http://127.0.0.1:8787';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(code, id, name) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/rooms/${code}/ws`);
  const c = { ws, id, lobby: null, view: null, errors: [], events: [], fatal: null };
  ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'hello', id, name })));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'lobby') c.lobby = m;
    if (m.t === 'state') { c.view = m.view; c.events.push(...m.events); }
    if (m.t === 'error') { c.errors.push(m.message); if (m.fatal) c.fatal = m.message; }
  });
  c.send = (msg) => ws.send(JSON.stringify(msg));
  c.act = (action) => c.send({ t: 'act', action });
  return c;
}

const code = (await (await fetch(`${BASE}/api/rooms`, { method: 'POST' })).json()).code;
console.log('sala', code);
const a = client(code, 'id-a', 'Ana'), b = client(code, 'id-b', 'Bea'), c = client(code, 'id-c', 'Cris');
await sleep(800);
assert.equal(a.lobby.players.length, 3);
assert.equal(a.lobby.host, 'id-a');
const d = client(code, 'id-d', 'Dani');
await sleep(500);
assert.match(d.fatal, /completa/); console.log('ok cuarto jugador rechazado');
const bad = client('ZZZZZZ', 'id-x', 'X'); await sleep(500);
assert.match(bad.fatal, /No existe/); console.log('ok código inexistente');

a.send({ t: 'pick', char: 'runner' }); b.send({ t: 'pick', char: 'runner' }); await sleep(300);
assert.ok(b.errors.some((e) => /ya está elegido/.test(e))); console.log('ok operativo repetido rechazado');
b.send({ t: 'pick', char: 'hacker' }); c.send({ t: 'pick', char: 'exop' }); await sleep(300);
b.send({ t: 'start' }); await sleep(300);
assert.ok(b.errors.some((e) => /anfitrión/.test(e))); console.log('ok solo empieza el anfitrión');
a.send({ t: 'start' }); await sleep(600);
assert.ok(a.view && b.view && c.view); console.log('ok partida empezada para los tres');
assert.ok(Object.values(a.view.rooms).every((r) => r.monster === null && r.treasure === null)); console.log('ok monstruos y tesoros ocultos');

const clients = { 'id-a': a, 'id-b': b, 'id-c': c };
// Trampa: mover fuera de turno haciéndose pasar por otro
const cur = a.view.players[a.view.turn].id;
const other = Object.values(clients).find((x) => x.id !== cur);
other.act({ type: 'endTurn', player: cur }); await sleep(300);
assert.ok(other.errors.some((e) => /No es tu turno/.test(e))); console.log('ok nadie actúa por otro');

// Juego automático: cada cliente actúa cuando le toca
let steps = 0;
while (steps++ < 400 && a.view.phase === 'playing') {
  const v = a.view, pend = v.pending;
  let who, action;
  if (pend?.kind === 'pve') { who = pend.player; action = { type: pend.stage === 'done' ? 'continue' : 'roll' }; }
  else if (pend?.kind === 'ambush') { who = pend.player; action = { type: 'ambush', accept: true }; }
  else if (pend?.kind === 'pvp') { who = pend.stage === 'target' ? pend.target : pend.player; action = { type: pend.stage === 'done' ? 'continue' : 'roll' }; }
  else {
    who = v.players[v.turn].id;
    const opts = [...reachable(v, who).keys()];
    const room = opts.find((k) => { const id = roomAt(Math.floor(k / 100), k % 100); return id && v.rooms[id].status !== 'cleared'; });
    const pick = room ?? opts.at(-1);
    action = opts.length ? { type: 'move', to: [Math.floor(pick / 100), pick % 100] } : { type: 'endTurn' };
  }
  const before = JSON.stringify(a.view);
  clients[who].act(action);
  for (let k = 0; k < 40 && JSON.stringify(a.view) === before; k++) await sleep(25);
  assert.equal(JSON.stringify(a.view), JSON.stringify(b.view));
}
console.log(JSON.stringify([a.errors, b.errors, c.errors].map(e => e.slice(0, 5))), a.events.reduce((m, e) => (m[e.type] = (m[e.type] || 0) + 1, m), {}));
console.log(`ok ${steps} acciones con las tres vistas idénticas; combates: ${a.events.filter((e) => e.type === 'combat').length}, emboscadas: ${a.events.filter((e) => e.type === 'pvp').length}`);
assert.deepEqual([...a.errors, ...b.errors, ...c.errors].filter((e) => !/anfitrión|elegido|No es tu turno/.test(e)), []);

// Reconexión: el cliente B se cae y vuelve con el mismo id
b.ws.close(); await sleep(400);
assert.equal(a.view.players.find((p) => p.id === 'id-b').online, false); console.log('ok desconexión visible para los demás');
const b2 = client(code, 'id-b', 'Bea'); await sleep(600);
assert.ok(b2.view && b2.view.players.length === 3); console.log('ok reconexión recupera la partida');
[a, b2, c, d].forEach((x) => x.ws.close());
console.log('\ntodas las pruebas en línea superadas');
process.exit(0);
