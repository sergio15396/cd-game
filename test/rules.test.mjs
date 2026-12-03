// Pruebas de las reglas: node test/rules.test.mjs
import assert from 'node:assert/strict';
import { createGame, applyAction, reachable, viewFor, roomAt, canStep, nodeAt, neighborsOf, ROOM_ANCHOR, MAP, ROOMS, START, GOAL } from '../shared/rules.js';
import { CHARACTERS } from '../shared/data.js';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('casillas de salida y meta en el Main Hall', () => {
  Object.values(START).forEach(([r, c]) => assert.equal(MAP[r][c], 'H'));
  assert.equal(MAP[GOAL[0]][GOAL[1]], 'H');
});

t('todas las salas son alcanzables desde el Main Hall', () => {
  // BFS ignorando monstruos (como si todo estuviera limpio)
  const seen = new Set([START.runner.join()]); const q = [START.runner];
  while (q.length) { const c = q.shift(); for (const [dr, dc] of [[1,0],[-1,0],[0,1],[0,-1]]) { const n = [c[0]+dr, c[1]+dc]; if (!seen.has(n.join()) && canStep(c, n)) { seen.add(n.join()); q.push(n); } } }
  ROOMS.forEach((room) => assert.ok(room.cells.some((cell) => seen.has(cell.join())), room.id));
});

t('mazos y monstruos repartidos', () => {
  const s = createGame({ seed: 'x', players: [{ id: 'a', name: 'A', char: 'runner' }] });
  const lv = Object.entries(s.rooms).filter(([id]) => !id.startsWith('C'));
  assert.equal(lv.length, 80);
  assert.ok(lv.every(([, r]) => r.treasure));
  assert.ok(Object.entries(s.rooms).filter(([id]) => id.startsWith('C')).every(([, r]) => !r.treasure));
});

t('la vista oculta monstruos, tesoros y semilla', () => {
  const s = createGame({ seed: 'x', players: [{ id: 'a', name: 'A', char: 'runner' }] });
  const v = viewFor(s);
  assert.equal(v.rng, undefined);
  assert.ok(Object.values(v.rooms).every((r) => r.monster === null && r.treasure === null));
});

t('misma semilla, misma partida', () => {
  const mk = () => createGame({ seed: 'abc', players: [{ id: 'a', name: 'A', char: 'runner' }, { id: 'b', name: 'B', char: 'exop' }] });
  assert.deepEqual(mk(), mk());
});

t('no se mueve fuera de turno ni más allá del movimiento', () => {
  const s = createGame({ seed: 'm', players: [{ id: 'a', name: 'A', char: 'runner' }, { id: 'b', name: 'B', char: 'hacker' }] });
  const cur = s.players[s.turn], other = s.players[1 - s.turn];
  assert.ok(applyAction(s, { type: 'move', player: other.id, to: other.pos }).error);
  const far = [0, 0];
  assert.ok(applyAction(s, { type: 'move', player: cur.id, to: far }).error);
  const opts = [...reachable(s, cur.id).values()];
  assert.ok(opts.length > 0 && opts.every((p) => p.length <= CHARACTERS[cur.char].movement));
});

t('Main Hall: sin emboscadas hasta que todos han salido; luego sí. Misma víctima: espera de 3 turnos', () => {
  let s = createGame({ seed: 'amb', players: [{ id: 'a', name: 'Ana Luz 1', char: 'runner' }, { id: 'b', name: 'B', char: 'hacker' }] });
  s.turn = 0; s.players[0].turns = 1; s.players[1].turns = 1; s.moves = 5;
  const meet = () => { const A = s.players[0], B = s.players[1]; B.pos = [13, 27]; A.pos = [13, 26]; s.turn = 0; s.pending = null; s.moves = 5; return applyAction(s, { type: 'move', player: 'a', to: [13, 27] }); };
  let r = meet();
  assert.ok(!r.events.some((e) => e.type === 'ambush'), 'sin emboscadas en el Main Hall al empezar');
  s.players.forEach((pl) => { pl.leftHall = true; });
  r = meet();
  assert.ok(r.events.some((e) => e.type === 'ambush'), 'emboscada en el Main Hall cuando todos han salido');
  s = r.state;
  s = applyAction(s, { type: 'ambush', player: 'a', accept: true }).state;
  // se resuelve la emboscada
  for (let k = 0; k < 20 && s.pending?.stage !== 'done'; k++) s = applyAction(s, { type: 'roll', player: s.pending.stage === 'attacker' ? 'a' : 'b' }).state;
  s = applyAction(s, { type: 'continue', player: 'a' }).state;
  const attackTurn = s.players[0].cool.b - 3, blocked = [];
  for (let k = 1; k <= 3; k++) { s.players[0].turns = attackTurn + k; r = meet(); blocked.push(r.events.some((e) => e.type === 'ambushBlocked')); s = r.state; s.pending = null; }
  assert.deepEqual(blocked, [true, true, false]); // los dos turnos siguientes protegido; al tercero, ya se puede
});

t('cada sala cuenta como una sola casilla: se entra en un paso y se sale por cualquier entrada', () => {
  const room = ROOMS.find((r) => neighborsOf(...ROOM_ANCHOR[r.id]).length >= 2 && neighborsOf(...ROOM_ANCHOR[r.id]).every(([a, b]) => !roomAt(a, b)));
  const [n1, n2] = neighborsOf(...ROOM_ANCHOR[room.id]);
  const s = createGame({ seed: 'sala', players: [{ id: 'a', name: 'A', char: 'runner' }] });
  s.players[0].pos = n1; s.turn = 0; s.moves = 5; s.pending = null;
  // sin limpiar: se puede entrar (1 paso) pero no atravesar
  assert.equal(reachable(s, 'a').get(ROOM_ANCHOR[room.id][0] * 100 + ROOM_ANCHOR[room.id][1]).length, 1);
  s.rooms[room.id].status = 'cleared';
  const path = reachable(s, 'a').get(n2[0] * 100 + n2[1]);
  assert.deepEqual(path, [ROOM_ANCHOR[room.id], n2]);
  // pulsar cualquier casilla de la sala lleva a la sala
  const corner = room.cells.at(-1);
  assert.deepEqual(nodeAt(...corner), ROOM_ANCHOR[room.id]);
  const r = applyAction(s, { type: 'move', player: 'a', to: corner });
  assert.ok(!r.error); assert.deepEqual(r.state.players[0].pos, ROOM_ANCHOR[room.id]); assert.equal(r.state.moves, 4);
});

// Partidas completas con decisiones al azar: ningún error inesperado, invariantes siempre ciertas
t('60 partidas simuladas sin romper reglas', () => {
  let finished = 0, combats = 0, pvps = 0;
  for (let g = 0; g < 60; g++) {
    const n = 1 + (g % 3);
    const chars = ['runner', 'hacker', 'exop'].slice(0, n);
    let s = createGame({ seed: 'sim' + g, players: chars.map((c, i) => ({ id: 'p' + i, name: 'P' + i, char: c })) });
    let rnd = g * 7 + 1; const r = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let step = 0; step < 6000 && s.phase === 'playing'; step++) {
      const cur = s.players[s.turn];
      let action;
      const pend = s.pending;
      if (pend?.kind === 'pve') action = pend.stage === 'done' ? { type: 'continue', player: pend.player } : { type: 'roll', player: pend.player };
      else if (pend?.kind === 'ambush') action = { type: 'ambush', player: pend.player, accept: r() < 0.6 };
      else if (pend?.kind === 'pvp') action = pend.stage === 'done' ? { type: 'continue', player: pend.player } : { type: 'roll', player: pend.stage === 'attacker' ? pend.player : pend.target };
      else {
        const opts = [...reachable(s, cur.id).values()];
        // con prisa por volver si ya tiene el botín
        if (!opts.length || r() < 0.05) action = { type: 'endTurn', player: cur.id };
        else {
          const ready = cur.credits >= CHARACTERS[cur.char].goal;
          const pick = ready ? opts.sort((a, b) => dist(a.at(-1)) - dist(b.at(-1)))[0] : opts[Math.floor(r() * opts.length)];
          action = { type: 'move', player: cur.id, to: pick.at(-1) };
        }
      }
      const res = applyAction(s, action);
      assert.equal(res.error, undefined, `${res.error} ${JSON.stringify(action)}`);
      if (res.events.some((e) => e.type === 'combat')) combats++;
      if (res.events.some((e) => e.type === 'pvp')) pvps++;
      s = res.state;
      // invariantes
      s.players.forEach((p) => { assert.ok(p.credits >= 0); assert.notEqual(MAP[p.pos[0]][p.pos[1]], '#'); const id = roomAt(...p.pos); if (id && s.rooms[id].status !== 'cleared') assert.ok(s.pending?.kind === 'pve' && s.pending.player === p.id); });
      assert.ok(s.moves >= 0);
    }
    if (s.phase === 'finished') finished++;
  }
  console.log(`   ${finished}/60 terminadas, ${combats} combates, ${pvps} emboscadas`);
  assert.ok(finished > 10);
});
function dist([r, c]) { return Math.abs(r - GOAL[0]) + Math.abs(c - GOAL[1]); }

console.log(`\n${ok} pruebas superadas`);
