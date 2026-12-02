// Genera shared/board.js a partir del juego original (dungeon-test/js) y del mapa de la web (cd-web/js/map.js).
// Uso: copia matrix.js, rooms.js, roomsCommon.js, connections.js y map.js (como cdmap.js) junto a este script y ejecútalo.
import { ROOMS } from './rooms.js';
import { COMMON_ROOMS } from './roomsCommon.js';
import { CONNECTIONS } from './connections.js';
import { MAP } from './cdmap.js';
import fs from 'fs';
const LET = { 1: 'r', 2: 'm', 3: 'y', 4: 't', 5: 'p', 6: 'b' };
const sh = ([r, c]) => [r - 1, c - 1];
const rooms = [];
let bad = 0;
for (const r of ROOMS) {
  const cells = r.matrixCells.map(sh);
  cells.forEach(([y, x]) => { if (MAP[y][x] !== LET[r.level]) bad++; });
  rooms.push({ id: r.id, level: r.level, common: false, cells });
}
for (const r of COMMON_ROOMS) {
  const cells = r.matrixCells.map(sh);
  cells.forEach(([y, x]) => { if (MAP[y][x] !== 'g') bad++; });
  rooms.push({ id: r.id, level: r.monsterLevel, common: true, cells });
}
// conexiones: pares de celdas (fila, col) del MAP
const conns = CONNECTIONS.map((c) => [...sh(c.a), ...sh(c.b)]);
// sanity: todas adyacentes, sin muros
let badc = 0;
conns.forEach(([a, b, c, d]) => { if (Math.abs(a - c) + Math.abs(b - d) !== 1 || MAP[a][b] === '#' || MAP[c][d] === '#') badc++; });
// ¿cada celda de sala está en alguna sala?
const inRoom = new Set(rooms.flatMap((r) => r.cells.map(([y, x]) => y * 100 + x)));
let orphan = 0;
MAP.forEach((row, y) => [...row].forEach((ch, x) => { if ('rmytpbg'.includes(ch) && !inRoom.has(y * 100 + x)) orphan++; }));
// cada sala con alguna entrada
const isCorr = (y, x) => '.H'.includes(MAP[y][x]);
const noEntry = rooms.filter((r) => { const s = new Set(r.cells.map(([y, x]) => y * 100 + x)); return !conns.some(([a, b, c, d]) => (s.has(a * 100 + b) && isCorr(c, d)) || (s.has(c * 100 + d) && isCorr(a, b))); });
console.log({ rooms: rooms.length, bad, conns: conns.length, badc, orphan, noEntry: noEntry.map((r) => r.id) });
const levels = {}; rooms.filter(r=>!r.common).forEach(r=>levels[r.level]=(levels[r.level]||0)+1); console.log(levels);
const out = `// Tablero de CyberDungeon: 48 × 27 casillas (la imagen original de 50 × 30 sin el marco).
// Generado desde el juego original (matrix.js, rooms.js, roomsCommon.js y connections.js) con tools/gen-board.mjs.
// Coordenadas [fila, columna]. Leyenda del mapa: # muro, . pasillo, H Main Hall, g sala gris (común),
// r m y t p b salas de nivel 1 a 6.
export const MAP = ${JSON.stringify(MAP, null, 0).replace(/","/g, '",\n  "').replace('["', '[\n  "').replace('"]', '",\n]')};
export const ROWS = MAP.length;
export const COLS = MAP[0].length;

// Salas: id, nivel del monstruo, sala gris (sin tesoro) y casillas
export const ROOMS = ${JSON.stringify(rooms.map((r) => [r.id, r.level, r.common ? 1 : 0, r.cells]))}.map(([id, level, common, cells]) => ({ id, level, common: !!common, cells }));

// Pasos permitidos que tocan una sala (entradas y movimiento interno), en ambos sentidos: [f1, c1, f2, c2]
export const CONNECTIONS = ${JSON.stringify(conns)};

// Salida de los operativos y casilla de extracción para ganar (Main Hall)
export const START = { runner: [13, 25], hacker: [13, 26], exop: [13, 27] };
export const GOAL = [14, 26];
`;
fs.writeFileSync(new URL('../shared/board.js', import.meta.url), out);
