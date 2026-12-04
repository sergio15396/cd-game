// Equilibrio de personajes: partidas simuladas con bots razonables.
// Uso: node tools/balance.mjs [partidas] ['{"hacker":{"goal":25000}}']
import { createGame, applyAction, reachable, roomAt, neighborsOf, nodeAt, isCorridor, isHall, ambushWait, ROOM_BY_ID, GOAL } from '../shared/rules.js';
import { CHARACTERS, MONSTERS, TREASURES } from '../shared/data.js';
const N = Number(process.argv[2] || 300);
const over = JSON.parse(process.argv[3] || '{}');
for (const [id, o] of Object.entries(over)) Object.assign(CHARACTERS[id], o);
const hackerLow = over.hackerFlat; // opción: -1 a todos los monstruos para el Hacker
const K = (r, c) => r * 100 + c;
// Valor esperado de la carta de tesoro de cada nivel; un bonificador vale como BONUS_V créditos por punto
const BONUS_V = Number(process.env.BONUS_V ?? 3000);
const avg = Object.fromEntries(Object.entries(TREASURES).map(([l, d]) => [l, d.reduce((a, t) => a + (t.type === 'credits' ? t.amount : t.modifier * BONUS_V), 0) / d.length]));
// Probabilidad de ganar una emboscada (2d6 + bonif. contra 2d6 + bonif.; los empates se repiten)
const pDuel = (a, b) => { let gt = 0, lt = 0; for (let i = 2; i <= 12; i++) for (let j = 2; j <= 12; j++) { const w = (6 - Math.abs(i - 7)) * (6 - Math.abs(j - 7)); if (i + a > j + b) gt += w; else if (i + a < j + b) lt += w; } return gt / (gt + lt); };
const duelEV = (me, t) => { const pv = pDuel(me.bonus, t.bonus); return pv * 0.25 * t.credits - (1 - pv) * (0.25 * me.credits + 1500); };
const AGGR = process.env.AGGR !== '0'; // bots que cazan rivales
const pWin = (need) => { let w = 0; for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b >= need) w++; return w / 36; };
const passable = (s, k) => { const id = roomAt(Math.floor(k / 100), k % 100); return !id || s.rooms[id].status === 'cleared'; };
function dists(s, from) { // BFS en nodos; las salas sin limpiar se alcanzan pero no se atraviesan
  const d = new Map([[from, 0]]), q = [from];
  while (q.length) { const k = q.shift(); if (k !== from && !passable(s, k)) continue; for (const [r, c] of neighborsOf(Math.floor(k / 100), k % 100)) { const n = K(r, c); if (!d.has(n)) { d.set(n, d.get(k) + 1); q.push(n); } } }
  return d;
}
const STATS = {};
function play(seed, chars) {
  let s = createGame({ seed, players: chars.map((c, i) => ({ id: 'p' + i, name: c, char: c })) });
  for (let step = 0; step < 6000 && s.phase === 'playing'; step++) {
    const pend = s.pending; let act;
    if (pend?.kind === 'pve') act = pend.stage === 'done' ? { type: 'continue', player: pend.player } : { type: 'roll', player: pend.player };
    else if (pend?.kind === 'ambush') { const me = s.players.find((p) => p.id === pend.player), t = s.players.find((p) => p.id === pend.target); act = { type: 'ambush', player: me.id, accept: AGGR ? duelEV(me, t) > 0 : t.credits > me.credits * 0.5 && t.credits > 1000 }; }
    else if (pend?.kind === 'pvp') act = pend.stage === 'done' ? { type: 'continue', player: pend.player } : { type: 'roll', player: pend.stage === 'attacker' ? pend.player : pend.target };
    else {
      const p = s.players[s.turn], ch = CHARACTERS[p.char], opts = reachable(s, p.id);
      const here = K(...nodeAt(...p.pos));
      let target = null;
      if (p.credits >= ch.goal) target = K(...GOAL);
      else {
        const d = dists(s, here); let best = -Infinity; // siempre hay algún objetivo: quedarse quieto no gana partidas
        for (const [k, dist] of d) {
          const id = roomAt(Math.floor(k / 100), k % 100); if (!id || s.rooms[id].status === 'cleared') continue;
          const lvl = ROOM_BY_ID[id].level, room = s.rooms[id];
          const known = room.status === 'revealed' ? MONSTERS[room.monster].need[p.char] : null;
          const levelNeeds = Object.values(MONSTERS).filter((m) => m.level === lvl).map((m) => m.need[p.char]);
          const pw = known != null ? pWin(known - p.bonus) : levelNeeds.reduce((a, n) => a + pWin(n - p.bonus), 0) / levelNeeds.length;
          const gain = (ROOM_BY_ID[id].common ? 0 : avg[lvl]) + room.dropped;
          const ev = pw * gain - (1 - pw) * 0.075 * p.credits;
          const score = ev / (Math.ceil(dist / ch.movement) + 1);
          if (score > best) { best = score; target = k; }
        }
        // Caza: un rival con botín en un pasillo (o en el Main Hall abierto) al alcance
        if (AGGR) {
          const hallOpen = s.players.every((o) => o.leftHall);
          for (const o of s.players) {
            if (o === p || !isCorridor(...o.pos) || (isHall(...o.pos) && !hallOpen) || ambushWait(p, o) > 0) continue;
            const k = K(...o.pos);
            if (k === here || !opts.has(k)) continue; // solo se embosca a quien se alcanza este mismo turno
            const ev = duelEV(p, o), score = ev;
            if (ev > 0 && score > Math.max(best, 0)) { best = score; target = k; }
          }
        }
      }
      if (target == null || !opts.size) act = { type: 'endTurn', player: p.id };
      else {
        const dt = dists(s, target); let pick = null, bd = Infinity;
        for (const [k] of opts) { const v = k === target ? -1 : (passable(s, k) ? dt.get(k) ?? Infinity : Infinity); if (v < bd) { bd = v; pick = k; } }
        act = pick == null || bd === Infinity ? { type: 'endTurn', player: p.id } : { type: 'move', player: p.id, to: [Math.floor(pick / 100), pick % 100] };
      }
    }
    const r = applyAction(s, act); if (process.env.DBG) { STATS[act.type + (r.error ? ':ERR ' + r.error : '')] = (STATS[act.type + (r.error ? ':ERR ' + r.error : '')] || 0) + 1; }
    if (r.error) { s = applyAction(s, { type: 'endTurn', player: s.players[s.turn].id }).state || s; if (r.error && s.pending) s.pending = null; continue; }
    s = r.state;
  }
  const w = s.players.find((p) => p.id === s.winner);
  const high = Object.entries(s.rooms).filter(([id, r]) => r.status === 'cleared' && /^L[56]/.test(id)).length;
  if (process.env.DBG) console.log(s.players.map((p) => [p.char, p.credits, p.bonus, p.pos.join(','), p.turns]), Object.values(s.rooms).filter((r) => r.status !== 'cleared').length, 'salas sin limpiar', s.log.slice(-12).map((l) => l.text));
  return { winner: w?.char || null, turns: Math.max(...s.players.map((p) => p.turns || 0)), high };
}
const all = ['runner', 'hacker', 'exop'];
if (process.env.DBG) { const r = play(process.env.DBG, all); console.log(r, STATS); process.exit(0); }
const wins = { runner: 0, hacker: 0, exop: 0, none: 0 }; let high = 0, len = 0;
let fin = 0;
for (let g = 0; g < N; g++) { const r = play('b' + g, all); wins[r.winner || 'none']++; if (r.winner) { high += r.high; len += r.turns; fin++; } }
const solo = {};
for (const c of all) { let t = 0, k = 0; for (let g = 0; g < Math.min(N, Number(process.env.SOLO ?? 150)); g++) { const r = play('s' + g, [c]); if (r.winner) { t += r.turns; k++; } } solo[c] = (t / k).toFixed(1); }
console.log('3j %:', JSON.stringify(Object.fromEntries(Object.entries(wins).map(([k, v]) => [k, Math.round(v / N * 100)]))), '| turnos 3j (partidas acabadas):', (len / fin).toFixed(1), '| salas N5-6 limpiadas:', (high / fin).toFixed(1), '| solo:', JSON.stringify(solo));
