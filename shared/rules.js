// Reglas de CyberDungeon como funciones puras: el mismo módulo corre en el navegador (partida local)
// y en el servidor (partida en línea), así nadie puede trucar dados ni movimientos.
//
//   createGame({ seed, players })        -> estado inicial
//   applyAction(state, action)           -> { state, events, error }
//   viewFor(state, playerId)             -> estado sin información oculta (monstruos y tesoros sin revelar)
//   reachable(state, playerId)           -> casillas alcanzables este turno, con su camino
//
// El estado es JSON plano (se guarda tal cual en el servidor). Los dados salen de un generador con
// semilla que vive dentro del estado: la partida se puede reproducir y nadie elige su tirada.

import { MAP, ROWS, COLS, ROOMS, CONNECTIONS, START, GOAL } from './board.js';
import { CHARACTERS, MONSTERS, monstersOfLevel, TREASURES, RUNNER_THRESHOLD, penaltyFor, PVP_STEAL } from './data.js';

// ---------- Tablero ----------
const key = (r, c) => r * 100 + c;
const ROOM_OF = new Map();
ROOMS.forEach((room) => room.cells.forEach(([r, c]) => ROOM_OF.set(key(r, c), room.id)));
export const ROOM_BY_ID = Object.fromEntries(ROOMS.map((r) => [r.id, r]));
const EDGES = new Set();
CONNECTIONS.forEach(([a, b, c, d]) => { EDGES.add(`${key(a, b)}>${key(c, d)}`); EDGES.add(`${key(c, d)}>${key(a, b)}`); });

export const roomAt = (r, c) => ROOM_OF.get(key(r, c)) || null;
export const isCorridor = (r, c) => MAP[r]?.[c] === '.' || MAP[r]?.[c] === 'H';
export const isHall = (r, c) => MAP[r]?.[c] === 'H';
const inside = (r, c) => r >= 0 && c >= 0 && r < ROWS && c < COLS;

// Un paso de una casilla: pasillo a pasillo es libre; todo lo que toca una sala necesita su conexión
export function canStep([r, c], [r2, c2]) {
  if (!inside(r2, c2) || Math.abs(r - r2) + Math.abs(c - c2) !== 1 || MAP[r2][c2] === '#') return false;
  if (isCorridor(r, c) && isCorridor(r2, c2)) return true;
  return EDGES.has(`${key(r, c)}>${key(r2, c2)}`);
}

// Cada sala (de nivel o común) es una única casilla grande: entrar cuesta un paso, se sale por cualquiera
// de sus entradas y dentro no se camina. Su posición lógica es su «ancla», la casilla más cercana al centro;
// pasillos y Main Hall siguen yendo casilla a casilla.
export const ROOM_ANCHOR = {};
ROOMS.forEach((room) => {
  const cr = room.cells.reduce((a, [r]) => a + r, 0) / room.cells.length, cc = room.cells.reduce((a, [, c]) => a + c, 0) / room.cells.length;
  ROOM_ANCHOR[room.id] = room.cells.reduce((best, cell) => (Math.hypot(cell[0] - cr, cell[1] - cc) < Math.hypot(best[0] - cr, best[1] - cc) ? cell : best));
});
// Nodo del movimiento al que pertenece una casilla: el ancla de su sala o la propia casilla
export const nodeAt = (r, c) => { const id = roomAt(r, c); return id ? [...ROOM_ANCHOR[id]] : [r, c]; };
const NEIGHBORS = new Map(); // clave de nodo -> claves de nodos vecinos
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  if (MAP[r][c] === '#') continue;
  const from = key(...nodeAt(r, c));
  for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const n = [r + dr, c + dc];
    if (!canStep([r, c], n)) continue;
    const to = key(...nodeAt(...n));
    if (to === from) continue;
    if (!NEIGHBORS.has(from)) NEIGHBORS.set(from, new Set());
    NEIGHBORS.get(from).add(to);
  }
}
export const neighborsOf = (r, c) => [...(NEIGHBORS.get(key(...nodeAt(r, c))) || [])].map((k) => [Math.floor(k / 100), k % 100]);

// ---------- Azar con semilla (mulberry32) ----------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function next(state) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const die = (state) => 1 + Math.floor(next(state) * 6);
function shuffle(state, arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(next(state) * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

// ---------- Partida ----------
export function createGame({ seed = String(Date.now()), players }) {
  if (!players?.length || players.length > 3) throw new Error('La partida necesita de 1 a 3 operativos');
  const chars = new Set(players.map((p) => p.char));
  if (chars.size !== players.length) throw new Error('Cada jugador lleva un operativo distinto');
  const state = {
    v: 1, rng: hash(String(seed)) || 1, phase: 'playing', seq: 0,
    players: players.map((p) => ({
      id: String(p.id), name: String(p.name).slice(0, 18) || 'Operativo', char: p.char,
      pos: [...START[p.char]], credits: 0, bonus: CHARACTERS[p.char].startBonus || 0, runnerBonus: false, skip: false, treasures: [], wounds: 0,
    })),
    turn: 0, moves: 0, rooms: {}, pending: null, winner: null, log: [],
  };
  // Un monstruo al azar de su nivel en cada sala y una carta del mazo de tesoro en cada sala de nivel
  const byLevel = {};
  ROOMS.forEach((room) => {
    const options = monstersOfLevel(room.level);
    state.rooms[room.id] = { monster: options[Math.floor(next(state) * options.length)].id, treasure: null, status: 'hidden', dropped: 0 };
    if (!room.common) (byLevel[room.level] ||= []).push(room.id);
  });
  Object.entries(byLevel).forEach(([level, ids]) => {
    const deck = shuffle(state, TREASURES[level].map((t) => ({ ...t })));
    ids.forEach((id, k) => { state.rooms[id].treasure = deck[k] || null; });
  });
  // Empieza un jugador al azar
  state.turn = Math.floor(next(state) * state.players.length);
  startTurn(state, []);
  return state;
}

const current = (state) => state.players[state.turn];
const byId = (state, id) => state.players.find((p) => p.id === String(id));
// Cada línea del registro lleva quién la protagoniza (p) y de qué tipo es (k), para darle color y peso:
// turn, move, enter, win, lose, loot, pvp, info, end
function log(state, events, text, p = null, k = 'info') {
  state.seq += 1;
  state.log.push({ n: state.seq, text, p, k });
  if (state.log.length > 80) state.log.shift();
  events.push({ type: 'log', text, p, k });
}

function startTurn(state, events) {
  const p = current(state);
  p.turns = (p.turns || 0) + 1;            // turnos jugados: miden la espera entre emboscadas
  state.moves = CHARACTERS[p.char].movement;
  events.push({ type: 'turn', player: p.id });
  log(state, events, `Turno de ${p.name}.`, p.id, 'turn');
}
function endTurn(state, events) {
  state.pending = null;
  for (let hop = 0; hop < state.players.length; hop++) {
    state.turn = (state.turn + 1) % state.players.length;
    const p = current(state);
    if (p.skip) { p.skip = false; log(state, events, `${p.name} pierde este turno.`, p.id, 'lose'); continue; }
    break;
  }
  startTurn(state, events);
}

// Casillas alcanzables con los movimientos que quedan. Una sala sin limpiar se puede pisar
// (empieza el combate) pero no atravesar.
export function reachable(state, playerId) {
  const p = byId(state, playerId);
  if (!p || state.phase !== 'playing' || current(state) !== p || state.pending) return new Map();
  return paths(state, p.pos, state.moves);
}
function paths(state, from, budget) {
  const out = new Map();
  const start = key(...nodeAt(...from));
  const prev = new Map([[start, null]]);
  let frontier = [start];
  for (let step = 1; step <= budget && frontier.length; step++) {
    const nextFrontier = [];
    for (const node of frontier) {
      const id = roomAt(Math.floor(node / 100), node % 100);
      if (id && state.rooms[id].status !== 'cleared' && node !== start) continue; // parada obligatoria
      for (const k of NEIGHBORS.get(node) || []) {
        if (prev.has(k)) continue;
        prev.set(k, node);
        nextFrontier.push(k);
        const path = [];
        for (let x = k; x !== start; x = prev.get(x)) path.unshift([Math.floor(x / 100), x % 100]);
        out.set(k, path);
      }
    }
    frontier = nextFrontier;
  }
  return out;
}

// Miles con punto siempre (toLocaleString no agrupa los números de cuatro cifras en español)
export const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const goalOf = (p) => CHARACTERS[p.char].goal;
export const AMBUSH_COOLDOWN = 3;
// Turnos propios que le faltan a «p» para poder volver a emboscar a «target» (0 = ya puede)
export const ambushWait = (p, target) => Math.max(0, (p.cool?.[target.id] || 0) - (p.turns || 0));
function addCredits(state, events, p, amount, why) {
  if (!amount) return;
  p.credits = Math.max(0, p.credits + amount);
  events.push({ type: 'credits', player: p.id, amount, why });
  // Aviso a todos cuando alguien junta (o pierde) el botín de su objetivo
  const ready = p.credits >= goalOf(p);
  if (ready && !p.lootReady) {
    p.lootReady = true;
    events.push({ type: 'lootReady', player: p.id });
    log(state, events, `${p.name} ya tiene el botín: corre hacia la salida del Main Hall.`, p.id, 'end');
  } else if (!ready && p.lootReady) {
    p.lootReady = false;
    events.push({ type: 'lootLost', player: p.id });
    log(state, events, `${p.name} ya no tiene el botín completo.`, p.id, 'lose');
  }
  if (p.char === 'runner' && !p.runnerBonus && p.credits >= RUNNER_THRESHOLD) {
    p.runnerBonus = true; p.bonus += 1;
    log(state, events, `${p.name} desbloquea su habilidad: +1 permanente al combate.`, p.id, 'loot');
  }
}
function checkWin(state, events, p) {
  if (p.pos[0] === GOAL[0] && p.pos[1] === GOAL[1] && p.credits >= goalOf(p)) {
    state.phase = 'finished'; state.winner = p.id; state.pending = null;
    events.push({ type: 'win', player: p.id });
    log(state, events, `${p.name} sale del complejo con ${fmt(p.credits)} créditos y gana la partida.`, p.id, 'end');
    return true;
  }
  return false;
}

// ---------- Acciones ----------
export function applyAction(input, action) {
  const state = structuredClone(input);
  const events = [];
  const fail = (error) => ({ state: input, events: [], error });
  if (state.phase !== 'playing') return fail('La partida ha terminado');
  const p = byId(state, action.player);
  if (!p) return fail('Jugador desconocido');
  const mine = current(state) === p;
  const pend = state.pending;

  switch (action.type) {
    case 'move': {
      if (!mine) return fail('No es tu turno');
      if (pend) return fail('Termina primero lo que tienes pendiente');
      if (!Array.isArray(action.to) || MAP[action.to[0]]?.[action.to[1]] === undefined) return fail('Destino no válido');
      const to = nodeAt(action.to[0], action.to[1]); // pulsar cualquier casilla de una sala es ir a la sala
      const path = paths(state, p.pos, state.moves).get(key(to[0], to[1]));
      if (!path) return fail('No puedes llegar ahí este turno');
      const from = path.length > 1 ? path[path.length - 2] : nodeAt(...p.pos);
      p.pos = [...to];
      if (path.some(([r, c]) => !isHall(r, c))) p.leftHall = true; // ya ha salido alguna vez del Main Hall
      state.moves -= path.length;
      events.push({ type: 'move', player: p.id, path });
      const id = roomAt(...to);
      if (id && state.rooms[id].status !== 'cleared') {
        // Combate contra la sala: se tira cuando el jugador lo pida
        // La carta se revela al entrar: se lucha sabiendo contra qué
        state.pending = { kind: 'pve', player: p.id, room: id, from, stage: 'attack' };
        const room = state.rooms[id];
        room.status = 'revealed';
        events.push({ type: 'reveal', room: id, monster: room.monster });
        events.push({ type: 'combat', player: p.id, room: id });
        log(state, events, `${p.name} entra en una ${ROOM_BY_ID[id].common ? 'sala común de' : 'sala de'} nivel ${ROOM_BY_ID[id].level} y se enfrenta a ${MONSTERS[room.monster].name}.`, p.id, 'enter');
        return { state, events };
      }
      if (checkWin(state, events, p)) return { state, events };
      // Emboscada: en pasillos y, cuando todos han salido ya alguna vez, también en el Main Hall; con un
      // único rival en la casilla. A la misma víctima no se la puede volver a emboscar hasta pasados
      // AMBUSH_COOLDOWN turnos propios.
      const others = state.players.filter((o) => o !== p && o.pos[0] === to[0] && o.pos[1] === to[1]);
      const hallOpen = state.players.every((o) => o.leftHall);
      if (others.length === 1 && isCorridor(...to) && (!isHall(...to) || hallOpen)) {
        const left = ambushWait(p, others[0]);
        if (left > 0) {
          events.push({ type: 'ambushBlocked', player: p.id, target: others[0].id, left });
          if (state.moves <= 0) endTurn(state, events);
          return { state, events };
        }
        state.pending = { kind: 'ambush', player: p.id, target: others[0].id };
        events.push({ type: 'ambush', player: p.id, target: others[0].id });
        return { state, events };
      }
      if (state.moves <= 0) { log(state, events, `${p.name} agota su movimiento.`, p.id, 'move'); endTurn(state, events); }
      return { state, events };
    }

    case 'ambush': {
      if (!mine || pend?.kind !== 'ambush') return fail('No hay emboscada pendiente');
      const target = byId(state, pend.target);
      if (!action.accept) {
        log(state, events, `${p.name} deja pasar a ${target.name}.`, p.id, 'move');
        state.pending = null;
        if (state.moves <= 0) endTurn(state, events);
        return { state, events };
      }
      state.pending = { kind: 'pvp', player: p.id, target: target.id, stage: 'attacker', rolls: {} };
      (p.cool ||= {})[target.id] = (p.turns || 0) + AMBUSH_COOLDOWN;
      events.push({ type: 'pvp', player: p.id, target: target.id });
      log(state, events, `${p.name} embosca a ${target.name}.`, p.id, 'pvp');
      return { state, events };
    }

    case 'roll': {
      if (pend?.kind === 'pve' && pend.player === p.id) {
        const room = state.rooms[pend.room], roomDef = ROOM_BY_ID[pend.room], monster = MONSTERS[room.monster];
        if (pend.stage === 'attack') {
          const dice = [die(state), die(state)];
          const total = dice[0] + dice[1] + p.bonus, need = monster.need[p.char];
          const win = total >= need;
          room.status = win ? 'cleared' : 'revealed';
          events.push({ type: 'roll', player: p.id, dice, bonus: p.bonus, total, need, win, stage: 'attack', monster: room.monster });
          pend.result = { dice, total, need, win, monster: room.monster };
          if (win) {
            log(state, events, `${p.name} derrota a ${monster.name} (${total} contra ${need}).`, p.id, 'win');
            const t = room.treasure;
            if (t) {
              p.treasures.push(t);
              if (t.type === 'credits') addCredits(state, events, p, t.amount, 'tesoro');
              else { p.bonus += t.modifier; log(state, events, `${p.name} consigue un bonificador +${t.modifier}.`, p.id, 'loot'); }
              pend.result.treasure = t;
              room.treasure = null;
            }
            if (room.dropped) { pend.result.recovered = room.dropped; addCredits(state, events, p, room.dropped, 'recuperado'); log(state, events, `${p.name} recupera ${fmt(room.dropped)} créditos perdidos en la sala.`, p.id, 'loot'); room.dropped = 0; }
            if (t?.type === 'credits') log(state, events, `${p.name} se lleva ${fmt(t.amount)} créditos.`, p.id, 'loot');
            pend.stage = 'done';
            if (checkWin(state, events, p)) return { state, events };
          } else {
            log(state, events, `${p.name} cae ante ${monster.name} (${total} contra ${need}).`, p.id, 'lose');
            pend.stage = 'penalty';
          }
          void roomDef;
          return { state, events };
        }
        if (pend.stage === 'penalty') {
          const d = die(state), pen = penaltyFor(d);
          const lost = Math.floor(p.credits * pen.pct);
          if (lost) { addCredits(state, events, p, -lost, 'herida'); room.dropped += lost; }
          if (pen.kind !== 'ninguna') p.wounds += 1;
          p.pos = [...pend.from];
          events.push({ type: 'roll', player: p.id, dice: [d], stage: 'penalty', penalty: pen.kind, lost });
          events.push({ type: 'retreat', player: p.id, to: p.pos });
          pend.result.penalty = { die: d, kind: pen.kind, lost };
          pend.stage = 'done';
          log(state, events, pen.kind === 'ninguna' ? `${p.name} escapa sin perder nada.` : `${p.name} sufre una herida ${pen.kind} y deja ${fmt(lost)} créditos en la sala.`, p.id, 'lose');
          return { state, events };
        }
        return fail('El combate ya está resuelto');
      }
      if (pend?.kind === 'pvp' && pend.stage !== 'done') {
        const roller = pend.stage === 'attacker' ? pend.player : pend.target;
        if (roller !== p.id) return fail('Ahora tira el otro jugador');
        const dice = [die(state), die(state)];
        pend.rolls[p.id] = { dice, total: dice[0] + dice[1] + p.bonus };
        events.push({ type: 'roll', player: p.id, dice, bonus: p.bonus, total: pend.rolls[p.id].total, stage: 'pvp' });
        if (pend.stage === 'attacker') { pend.stage = 'target'; return { state, events }; }
        const a = byId(state, pend.player), b = byId(state, pend.target);
        const ra = pend.rolls[a.id].total, rb = pend.rolls[b.id].total;
        if (ra === rb) {
          log(state, events, `Empate a ${ra}: se vuelve a tirar.`, null, 'pvp');
          events.push({ type: 'tie', value: ra });
          pend.rolls = {}; pend.stage = 'attacker';
          return { state, events };
        }
        const [winner, loser] = ra > rb ? [a, b] : [b, a];
        const stolen = Math.floor(loser.credits * PVP_STEAL);
        addCredits(state, events, loser, -stolen, 'emboscada');
        addCredits(state, events, winner, stolen, 'emboscada');
        loser.skip = true;
        pend.stage = 'done';
        pend.result = { winner: winner.id, loser: loser.id, stolen, rolls: { [a.id]: ra, [b.id]: rb } };
        events.push({ type: 'pvpResult', ...pend.result });
        log(state, events, `${winner.name} gana la emboscada (${Math.max(ra, rb)} contra ${Math.min(ra, rb)}) y se lleva ${fmt(stolen)} créditos. ${loser.name} pierde su próximo turno.`, winner.id, 'pvp');
        return { state, events };
      }
      return fail('No hay nada que tirar');
    }

    case 'continue': {
      // Tras un combate resuelto, el turno termina
      if (!pend || pend.stage !== 'done' || pend.player !== p.id) return fail('No hay combate que cerrar');
      endTurn(state, events);
      return { state, events };
    }

    case 'endTurn': {
      if (!mine) return fail('No es tu turno');
      if (pend) return fail('Termina primero lo que tienes pendiente');
      log(state, events, `${p.name} termina su turno.`, p.id, 'move');
      endTurn(state, events);
      return { state, events };
    }

    // Acción del servidor cuando el jugador del turno se desconecta: lo que tenga pendiente se resuelve solo
    case 'forfeitTurn': {
      if (!mine && !(pend?.kind === 'pvp' && pend.target === p.id)) return fail('No le toca');
      log(state, events, `${p.name} no responde: su turno pasa.`, p.id, 'lose');
      if (pend?.kind === 'pvp' && pend.stage !== 'done') {
        // el que no responde pierde la emboscada sin tirar
        const other = byId(state, pend.player === p.id ? pend.target : pend.player);
        const stolen = Math.floor(p.credits * PVP_STEAL);
        addCredits(state, events, p, -stolen, 'emboscada'); addCredits(state, events, other, stolen, 'emboscada');
      } else if (pend?.kind === 'pve' && pend.stage === 'penalty') {
        p.pos = [...pend.from];
        events.push({ type: 'retreat', player: p.id, to: p.pos });
      } else if (pend?.kind === 'pve' && pend.stage === 'attack') {
        p.pos = [...pend.from];
        events.push({ type: 'retreat', player: p.id, to: p.pos });
      }
      endTurn(state, events); // tras una emboscada o un abandono, el turno en curso termina
      return { state, events };
    }

    default:
      return fail('Acción desconocida');
  }
}

// ---------- Lo que ve cada jugador ----------
// Los monstruos de salas sin abrir y todos los tesoros quedan ocultos; la semilla no sale del servidor.
export function viewFor(state) {
  const v = structuredClone(state);
  delete v.rng;
  Object.values(v.rooms).forEach((room) => {
    if (room.status === 'hidden') room.monster = null;
    room.treasure = null;
  });
  return v;
}

export { MAP, ROWS, COLS, ROOMS, START, GOAL };
