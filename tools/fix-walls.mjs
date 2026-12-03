// Endereza las esquinas de los muros: los muros finos trazados desde la imagen (2 unidades de grosor, centrados
// en el borde de las casillas) a veces terminan una unidad antes o después y dejan muescas donde se juntan.
// Se rasteriza todo, se rellena el bloque de 2×2 de cada cruce de bordes que el muro toca y se vuelve a fusionar
// en rectángulos. Uso: node tools/fix-walls.mjs js/walls.js
import { readFileSync, writeFileSync } from 'node:fs';
const file = process.argv[2];
const src = readFileSync(file, 'utf8');
const rects = JSON.parse(src.match(/WALL_RECTS = (\[.*\]);/s)[1]);
// Bordes que caen justo en la línea de casillas (múltiplo de 20) se llevan al canto del muro fino: ±1
rects.forEach((r) => {
  if (r[0] % 20 === 0) { r[0] -= 1; r[2] += 1; }
  if ((r[0] + r[2]) % 20 === 0) r[2] += 1;
  if (r[1] % 20 === 0) { r[1] -= 1; r[3] += 1; }
  if ((r[1] + r[3]) % 20 === 0) r[3] += 1;
  r[3] = Math.min(r[3], 539 - r[1]); // el borde inferior del tablero está en 539 (26,95 casillas)
});
const W = Math.max(...rects.map(([x, , w]) => x + w)) + 2, H = Math.max(...rects.map(([, y, , h]) => y + h)) + 2;
const g = new Uint8Array(W * H);
rects.forEach(([x, y, w, h]) => { for (let j = y; j < y + h; j++) g.fill(1, j * W + x, j * W + x + w); });
const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? g[y * W + x] : 0);
let filled = 0;
for (let Y = 20; Y < H; Y += 20) for (let X = 20; X < W; X += 20) {
  const block = [[X - 1, Y - 1], [X, Y - 1], [X - 1, Y], [X, Y]];
  if (block.every(([x, y]) => at(x, y))) continue;
  // brazos de muro que llegan al cruce por cada lado
  const L = at(X - 2, Y - 1) && at(X - 2, Y), R = at(X + 1, Y - 1) && at(X + 1, Y);
  const U = at(X - 1, Y - 2) && at(X, Y - 2), D = at(X - 1, Y + 1) && at(X, Y + 1);
  const arms = L + R + U + D;
  if (!block.some(([x, y]) => at(x, y)) && arms < 2) continue;
  block.forEach(([x, y]) => { if (!g[y * W + x]) { g[y * W + x] = 1; filled++; } });
}
// Fusión: tramos por fila y, después, filas consecutivas con el mismo tramo
const out = [], open = new Map();
for (let y = 0; y <= H; y++) {
  const runs = new Set();
  for (let x = 0; x < W && y < H; x++) {
    if (!g[y * W + x]) continue;
    let e = x; while (e < W && g[y * W + e]) e++;
    runs.add(`${x},${e}`); x = e;
  }
  for (const [k, r] of open) if (!runs.has(k)) { out.push([r.x, r.y, r.w, y - r.y]); open.delete(k); }
  for (const k of runs) if (!open.has(k)) { const [a, b] = k.split(',').map(Number); open.set(k, { x: a, y, w: b - a }); }
}
out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
writeFileSync(file, src.replace(/WALL_RECTS = \[.*\];/s, `WALL_RECTS = ${JSON.stringify(out)};`));
console.log(`${file}: ${filled} unidades rellenadas en esquinas, ${rects.length} -> ${out.length} rectángulos`);
