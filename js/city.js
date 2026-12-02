// La ciudad alrededor del complejo, a la misma escala: una planta del complejo mide 1 unidad.
// El complejo ocupa una planta alta de su edificio; abajo, el vestíbulo con su acceso a la calle.
// Manzanas con avenidas, pasos de cebra y marcas que se cortan en los cruces, prioridad alterna en
// los cruces, farolas, neones, azoteas con depósitos, máquinas, placas y vallas luminosas, y gente
// paseando por las aceras. Casi todo es geometría fusionada o instanciada: pocas llamadas de dibujo.
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const hexOf = (c) => `#${c.getHexString(THREE.SRGBColorSpace)}`;

function canvasTexture(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// Fachada: la textura cubre 8 × 8 unidades (8 plantas de 16 ventanas), así el patrón casi no se repite.
// Cada ventana se enciende o no por separado; algunas plantas tienden a estar más vivas que otras.
const FACADE_UV = 1 / 8;
function facadeTextures(seed, colors, litRatio) {
  const r = rng(seed);
  const cols = 16, rows = 8;
  const lit = [];
  for (let y = 0; y < rows; y++) {
    const mood = litRatio * (0.4 + r() * 1.2);
    for (let x = 0; x < cols; x++) lit.push(r() < mood ? colors[r() < 0.8 ? Math.floor(r() * 2) : 2 + Math.floor(r() * (colors.length - 2))] : null);
  }
  const draw = (emissive) => (g, w, h) => {
    const cw = w / cols, rh = h / rows;
    g.fillStyle = emissive ? '#000' : '#5e5e6b'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const c = lit[y * cols + x];
      const wx = x * cw + cw * 0.14, wy = y * rh + rh * 0.2, ww = cw * 0.72, wh = rh * 0.58;
      if (emissive) {
        if (c) { g.fillStyle = c; g.globalAlpha = 0.55 + ((x * 7 + y * 3) % 5) * 0.09; g.fillRect(wx, wy, ww, wh); g.globalAlpha = 1; }
      } else {
        g.fillStyle = '#23232e'; g.fillRect(wx, wy, ww, wh);
        g.fillStyle = '#34343f'; g.fillRect(wx + ww / 2 - 1, wy, 2, wh);              // parteluz
        if (((x * 5 + y * 3) % 9) === 0) { g.fillStyle = '#3c3c49'; g.fillRect(wx, wy, ww, wh * 0.55); } // persiana
      }
    }
    if (!emissive) { g.fillStyle = '#4a4a57'; for (let y = 0; y < rows; y++) g.fillRect(0, y * rh, w, 5); }
  };
  return { map: canvasTexture(512, 512, draw(false)), emissiveMap: canvasTexture(512, 512, draw(true)) };
}

// Letrero de neón: barras y trazos que recuerdan a caracteres
function signTexture(seed, w = 64, h = 256) {
  const r = rng(seed);
  return canvasTexture(w, h, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#fff';
    const horiz = w > h;
    const n = horiz ? Math.floor(w / 40) : Math.floor(h / 36);
    for (let k = 0; k < n; k++) {
      for (let j = 0; j < 4; j++) {
        const x = horiz ? 12 + k * 40 + r() * 20 : 12 + r() * (w - 30);
        const y = horiz ? 14 + r() * (h - 34) : 16 + k * 36 + r() * 20;
        const hz = r() < 0.5;
        g.fillRect(x, y, hz ? 8 + r() * 14 : 4, hz ? 4 : 8 + r() * 12);
      }
    }
  }, false);
}

// Rótulo del acceso al complejo
function entranceSign() {
  return canvasTexture(1024, 160, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff';
    g.font = '800 96px "Archivo", "Arial Black", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('CYBERDUNGEON', w / 2, h / 2 + 4);
  }, false);
}

class Merge {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.idx = []; }
  quad(pts, n, uvs) {
    const o = this.pos.length / 3;
    pts.forEach((v) => this.pos.push(...v));
    for (let k = 0; k < 4; k++) this.nrm.push(...n);
    uvs.forEach((u) => this.uv.push(...u));
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  // Caja con UV en unidades de mundo (escala s), de y0 a y1; caras opcionales
  box(x, z, w, d, y0, y1, s = 0.5, top = true, ox = 0, oz = 0) {
    const x1 = x + w, z1 = z + d;
    this.quad([[x, y0, z1], [x1, y0, z1], [x1, y1, z1], [x, y1, z1]], [0, 0, 1], [[x * s, y0 * s], [x1 * s, y0 * s], [x1 * s, y1 * s], [x * s, y1 * s]]);
    this.quad([[x1, y0, z], [x, y0, z], [x, y1, z], [x1, y1, z]], [0, 0, -1], [[-x1 * s, y0 * s], [-x * s, y0 * s], [-x * s, y1 * s], [-x1 * s, y1 * s]]);
    this.quad([[x1, y0, z1], [x1, y0, z], [x1, y1, z], [x1, y1, z1]], [1, 0, 0], [[-z1 * s, y0 * s], [-z * s, y0 * s], [-z * s, y1 * s], [-z1 * s, y1 * s]]);
    this.quad([[x, y0, z], [x, y0, z1], [x, y1, z1], [x, y1, z]], [-1, 0, 0], [[z * s, y0 * s], [z1 * s, y0 * s], [z1 * s, y1 * s], [z * s, y1 * s]]);
    if (top) this.quad([[x, y1, z1], [x1, y1, z1], [x1, y1, z], [x, y1, z]], [0, 1, 0], [[(x - ox) * s, -(z1 - oz) * s], [(x1 - ox) * s, -(z1 - oz) * s], [(x1 - ox) * s, -(z - oz) * s], [(x - ox) * s, -(z - oz) * s]]);
  }
  // Prisma de planta poligonal (lados rectos u oblicuos): la fachada corre por el perímetro sin costuras
  prism(poly, y0, y1, s = 0.5, keep = () => true) {
    let u = 0;
    poly.forEach(([ax, az], k) => {
      const [bx, bz] = poly[(k + 1) % poly.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-4) return;
      if (!keep([ax, az], [bx, bz])) { u += len; return; }
      const n = [-(bz - az) / len, 0, (bx - ax) / len];
      this.quad([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], n, [[u * s, y0 * s], [(u + len) * s, y0 * s], [(u + len) * s, y1 * s], [u * s, y1 * s]]);
      u += len;
    });
  }
  // Tapa horizontal de un polígono (azoteas y techos), UV en unidades de mundo × s
  cap(poly, y, s = 1) {
    const tris = THREE.ShapeUtils.triangulateShape(poly.map(([x, z]) => new THREE.Vector2(x, z)), []);
    const o = this.pos.length / 3;
    poly.forEach(([x, z]) => { this.pos.push(x, y, z); this.nrm.push(0, 1, 0); this.uv.push(x * s, -z * s); });
    tris.forEach(([a, b, c]) => {
      const [ax, az] = poly[a], [bx, bz] = poly[b], [cx, cz] = poly[c];
      const up = (bz - az) * (cx - ax) - (bx - ax) * (cz - az); // componente y de (b-a)×(c-a)
      if (up >= 0) this.idx.push(o + a, o + b, o + c); else this.idx.push(o + a, o + c, o + b);
    });
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return g;
  }
}

function intervals(half, road, sizes, limit) {
  const out = [[-half, half]];
  let a = half + road, k = 0;
  while (a < limit) { const s = sizes[k++ % sizes.length]; out.push([a, a + s]); a += s + road; }
  a = -half - road; k = 2;
  while (a > -limit) { const s = sizes[k++ % sizes.length]; out.push([a - s, a]); a -= s + road; }
  return out.sort((p, q) => p[0] - q[0]);
}

// Orientación de los polígonos: la que da normales hacia fuera con prism()
function orient(poly) {
  let a = 0;
  poly.forEach(([x0, z0], k) => { const [x1, z1] = poly[(k + 1) % poly.length]; a += x0 * z1 - x1 * z0; });
  return a > 0 ? poly.slice().reverse() : poly;
}
// Plantas variadas: rectángulo, L, esquinas achaflanadas, patio abierto en U o escalonada.
// Devuelve el polígono y un rectángulo libre donde caben las máquinas de la azotea.
function footprint(x0, z0, x1, z1, kind, r) {
  const w = x1 - x0, d = z1 - z0;
  if (kind === 'L' && w > 8 && d > 8) {
    const cw = w * (0.35 + r() * 0.2), cd = d * (0.35 + r() * 0.2), c = Math.floor(r() * 4);
    const P = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    const cut = c === 0 ? [[x1 - cw, z0], [x1 - cw, z0 + cd], [x1, z0 + cd]] : null;
    let poly;
    if (c === 0) poly = [[x0, z0], ...cut, [x1, z1], [x0, z1]];
    else if (c === 1) poly = [[x0, z0], [x1, z0], [x1, z1 - cd], [x1 - cw, z1 - cd], [x1 - cw, z1], [x0, z1]];
    else if (c === 2) poly = [[x0, z0], [x1, z0], [x1, z1], [x0 + cw, z1], [x0 + cw, z1 - cd], [x0, z1 - cd]];
    else poly = [[x0, z0 + cd], [x0 + cw, z0 + cd], [x0 + cw, z0], [x1, z0], [x1, z1], [x0, z1]];
    void P;
    const safe = c === 0 || c === 3 ? [x0, z0 + cd, x1, z1] : [x0, z0, x1, z1 - cd];
    return { poly: orient(poly), safe };
  }
  if (kind === 'chamfer' && w > 6 && d > 6) {
    const c = Math.min(w, d) * (0.18 + r() * 0.12);
    return { poly: orient([[x0 + c, z0], [x1 - c, z0], [x1, z0 + c], [x1, z1 - c], [x1 - c, z1], [x0 + c, z1], [x0, z1 - c], [x0, z0 + c]]), safe: [x0 + c * 0.7, z0 + c * 0.7, x1 - c * 0.7, z1 - c * 0.7] };
  }
  if (kind === 'U' && w > 12 && d > 10) {
    const nw = w * 0.34, nd = d * 0.4, nx = x0 + (w - nw) / 2;
    return { poly: orient([[x0, z0], [x1, z0], [x1, z1], [nx + nw, z1], [nx + nw, z1 - nd], [nx, z1 - nd], [nx, z1], [x0, z1]]), safe: [x0, z0, x1, z1 - nd] };
  }
  if (kind === 'step' && w > 9 && d > 9) {
    const sw = w * 0.5, sd = d * (0.25 + r() * 0.15);
    return { poly: orient([[x0, z0 + sd], [x0 + sw, z0 + sd], [x0 + sw, z0], [x1, z0], [x1, z1 - sd], [x1 - sw, z1 - sd], [x1 - sw, z1], [x0, z1]]), safe: [x0, z0 + sd, x1, z1 - sd] };
  }
  return { poly: orient([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]), safe: [x0, z0, x1, z1] };
}

export function buildCity({ C, board, podium, tiles, small }) {
  const group = new THREE.Group();
  const r = rng(20261202);
  const ROAD = 7, LIMIT = small ? 90 : 140;
  const [hx, hz] = board;
  const xs = intervals(hx, ROAD, [30, 22, 38, 26, 34], LIMIT);
  const zs = intervals(hz, ROAD, [24, 18, 30, 22], LIMIT * 0.8);
  const XMIN = xs[0][0], XMAX = xs[xs.length - 1][1], ZMIN = zs[0][0], ZMAX = zs[zs.length - 1][1];

  // ---------- Calzada ----------
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(LIMIT * 2.6, LIMIT * 2.6), new THREE.MeshStandardMaterial({ color: C.road, roughness: 0.85, metalness: 0.2 }));
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.position.y = -0.02;
  asphalt.receiveShadow = true;
  group.add(asphalt);

  // ---------- Edificios ----------
  const palette = [hexOf(C.p), hexOf(C.hall), hexOf(C.cyan), hexOf(C.m)]; // cálida, fría y algún neón
  const VARIANTS = [
    { tex: facadeTextures(7, palette, 0.22), color: C.wallTop },
    { tex: facadeTextures(19, palette, 0.38), color: C.wall },
    { tex: facadeTextures(31, palette, 0.55), color: C.metal },
  ];
  const facades = VARIANTS.map(() => new Merge());
  const walk = new Merge(), roofs = new Merge();
  const roofBoxes = [], tanks = [], antennas = [], signs = [], panels = [], lamps = [], blocks = [];
  const posts = [], rails = [], curbs = [], huts = [], chimneys = [], doors = [];
  // Azotea con baldosa: coordenadas de textura en unidades de mundo, una baldosa por unidad
  const roofPoly = (poly, y) => roofs.cap(poly, y + 0.01);
  // Borde de azotea: bordillo bajo por todo el perímetro y barandilla de postes con pasamanos
  const parapet = (poly, y) => {
    const t = 0.16, h = 0.18, H = y + 0.75;
    poly.forEach(([ax, az], k) => {
      const [bx, bz] = poly[(k + 1) % poly.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.3) return;
      const ux = (bx - ax) / len, uz = (bz - az) / len, nx = uz, nz = -ux; // hacia dentro
      const ang = Math.atan2(ux, uz);
      curbs.push([(ax + bx) / 2 + nx * t / 2, y + h / 2, (az + bz) / 2 + nz * t / 2, len, h, t, ang]);
      rails.push([(ax + bx) / 2 + nx * 0.08, H, (az + bz) / 2 + nz * 0.08, len, ang]);
      const n = Math.max(1, Math.round(len / 1.2));
      for (let i = 0; i < n; i++) posts.push([ax + ux * (i * len / n) + nx * 0.08, y, az + uz * (i * len / n) + nz * 0.08]);
    });
  };
  const roofKit = (poly, [x0, z0, x1, z1], y, tall) => {
    parapet(poly, y);
    const w = x1 - x0, d = z1 - z0;
    const at = (m) => [x0 + m + r() * Math.max(0, w - 2 * m), z0 + m + r() * Math.max(0, d - 2 * m)];
    // Caseta de la escalera, con su puerta
    const [hx0, hz0] = at(Math.min(2.2, Math.min(w, d) / 2 - 0.2)); huts.push([hx0, y, hz0]);
    for (let k = 0; k < 3; k++) if (r() < 0.75) { const [ax, az] = at(1.6); roofBoxes.push([ax, y, az, 0.8 + r() * 1.4, 0.45 + r() * 0.6, 0.8 + r() * 1.1]); }
    if (r() < 0.5) { const [tx, tz] = at(2); tanks.push([tx, y, tz]); }
    for (let k = 0; k < (w * d > 120 ? 2 : 1); k++) { const [cx0, cz0] = at(1.5); chimneys.push([cx0, y, cz0, 1 + r() * 0.8]); }
    if (r() < 0.35 && w > 7 && d > 7) { const pz = z0 + d * 0.62; for (let i = 0; i < Math.floor((w - 4) / 1.4); i++) panels.push([x0 + 2 + i * 1.4, y, pz]); }
    if (tall || r() < 0.5) { const [nx, nz] = at(1.5); antennas.push([nx, y, nz, tall ? 3 + r() * 4 : 1.2 + r() * 2]); }
  };

  xs.forEach(([x0, x1]) => zs.forEach(([z0, z1]) => {
    walk.box(x0, z0, x1 - x0, z1 - z0, -0.02, 0.1, 1, true, x0, z0); // baldosas enteras desde la esquina de la manzana
    blocks.push([x0, z0, x1, z1]);
    for (let x = x0 + 2; x < x1 - 1; x += 9) { lamps.push([x, z0 + 0.6, Math.PI]); if (!(x0 === -hx && z0 === -hz && Math.abs(x) < 5)) lamps.push([x, z1 - 0.6, 0]); } // sin farola delante del rótulo del complejo
    for (let z = z0 + 2; z < z1 - 1; z += 9) { lamps.push([x0 + 0.6, z, -Math.PI / 2]); lamps.push([x1 - 0.6, z, Math.PI / 2]); }
    if (x0 === -hx && z0 === -hz) return; // la manzana del complejo

    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const dist = Math.hypot(cx, cz * 1.3);
    const near = dist < 60;
    const inset = 2, gap = 2; // la acera visible mide baldosas enteras
    const W = x1 - x0 - inset * 2, D = z1 - z0 - inset * 2;
    const mode = r();
    const parts = mode < 0.3 ? [[0, 0, 1, 1]] : mode < 0.7 ? (W > D ? [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] : [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]]) : [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]];
    parts.forEach(([u, v, su, sv]) => {
      const sx = Math.round(W / 2), sz = Math.round(D / 2); // cortes en unidades enteras: los pasos entre edificios también
      const bx = x0 + inset + (u > 0 ? sx + gap / 2 : 0), bz = z0 + inset + (v > 0 ? sz + gap / 2 : 0);
      const bw = su < 1 ? (u > 0 ? W - sx - gap / 2 : sx - gap / 2) : W, bd = sv < 1 ? (v > 0 ? D - sz - gap / 2 : sz - gap / 2) : D;
      const floors = Math.max(2, Math.round(near ? 3 + r() * 9 : 6 + Math.min(1, dist / 120) * 30 * (0.4 + r())));
      const f = facades[Math.floor(r() * facades.length)];
      const kinds = ['rect', 'L', 'chamfer', 'U', 'step', 'L', 'chamfer'];
      const base = footprint(bx, bz, bx + bw, bz + bd, kinds[Math.floor(r() * kinds.length)], r);
      if (floors > 12 && r() < 0.8) {
        // Torre sobre zócalo, a veces con un segundo retranqueo: cada cuerpo con su propia planta
        const pd = 3 + Math.round(r() * 4);
        f.prism(base.poly, 0, pd, FACADE_UV);
        roofPoly(base.poly, pd); parapet(base.poly, pd);
        const [sx0, sz0, sx1, sz1] = base.safe;
        const ix = (sx1 - sx0) * (0.12 + r() * 0.12), iz = (sz1 - sz0) * (0.12 + r() * 0.12);
        const off = (r() - 0.5) * ix;
        let tower = footprint(sx0 + ix + off, sz0 + iz, sx1 - ix + off, sz1 - iz, r() < 0.5 ? 'chamfer' : kinds[Math.floor(r() * kinds.length)], r);
        let top = floors;
        if (floors > 20 && r() < 0.6) {
          const mid = Math.round(pd + (floors - pd) * (0.55 + r() * 0.2));
          f.prism(tower.poly, pd, mid, FACADE_UV);
          roofPoly(tower.poly, mid); parapet(tower.poly, mid);
          const [tx0, tz0, tx1, tz1] = tower.safe;
          const jx = (tx1 - tx0) * 0.18, jz = (tz1 - tz0) * 0.18;
          tower = footprint(tx0 + jx, tz0 + jz, tx1 - jx, tz1 - jz, r() < 0.5 ? 'chamfer' : 'rect', r);
          f.prism(tower.poly, mid, top, FACADE_UV);
        } else f.prism(tower.poly, pd, top, FACADE_UV);
        roofPoly(tower.poly, top);
        roofKit(tower.poly, tower.safe, top, true);
      } else {
        f.prism(base.poly, 0, floors, FACADE_UV);
        roofPoly(base.poly, floors);
        roofKit(base.poly, base.safe, floors, false);
      }
      // Portales a pie de calle, en lados rectos de la planta baja
      const sides = base.poly.map((a, k) => [a, base.poly[(k + 1) % base.poly.length]]).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 3 && (a[0] === b[0] || a[1] === b[1]));
      for (let k = 0; k < (bw + bd > 30 ? 2 : 1) && sides.length; k++) {
        const [[ax, az], [qx, qz]] = sides[Math.floor(r() * sides.length)];
        const t = 0.3 + r() * 0.4, len = Math.hypot(qx - ax, qz - az);
        const ux = (qx - ax) / len, uz = (qz - az) / len;
        doors.push([ax + (qx - ax) * t - uz * 0.02, az + (qz - az) * t + ux * 0.02, Math.atan2(-uz, ux)]);
      }
      // Neón vertical en un lado recto
      if (r() < 0.6 && sides.length) {
        const [[ax, az], [qx, qz]] = sides[Math.floor(r() * sides.length)];
        const t = 0.2 + r() * 0.6, len = Math.hypot(qx - ax, qz - az), ux = (qx - ax) / len, uz = (qz - az) / len;
        const hgt = Math.min(floors - 1, 3 + r() * 5), y = 1 + r() * Math.max(0, Math.min(floors, 8) - hgt - 1);
        if (hgt > 2) signs.push([ax + (qx - ax) * t - uz * 0.12, y + hgt / 2, az + (qz - az) * t + ux * 0.12, Math.atan2(-uz, ux), hgt, Math.floor(r() * 2)]);
      }
    });
  }));

  // ---------- Vestíbulo del complejo: plantas bajas con el acceso al sur ----------
  const entrance = [];
  const darkFront = new Merge();
  if (podium) {
    // Las plantas bajas siguen el contorno del tablero, con sus escalones y su muesca
    const { outline, height: ph, front: pz } = podium;
    // Se parte el tramo de la entrada en x = ±3 (límite de ventana) para apagar solo lo que rodea la puerta
    const poly = [];
    orient(outline).forEach((a, k, arr) => {
      const b = arr[(k + 1) % arr.length];
      poly.push(a);
      if (Math.abs(a[1] - pz) < 0.01 && Math.abs(b[1] - pz) < 0.01) {
        [-3, 3].filter((x) => (x - a[0]) * (x - b[0]) < 0).sort((p0, p1) => (p0 - a[0]) * Math.sign(b[0] - a[0]) - (p1 - a[0]) * Math.sign(b[0] - a[0])).forEach((x) => poly.push([x, pz]));
      }
    });
    // El tramo de fachada de la entrada, entre los dos salientes, va con las luces apagadas:
    // el rótulo y la marquesina se leen limpios
    const atDoor = ([ax, az], [bx, bz]) => Math.abs(az - pz) < 0.01 && Math.abs(bz - pz) < 0.01 && Math.max(Math.abs(ax), Math.abs(bx)) <= 3.01;
    facades[1].prism(poly, 0, ph, FACADE_UV, (a, b) => !atDoor(a, b));
    darkFront.prism(poly, 0, ph, FACADE_UV, atDoor);
    roofs.cap(poly, ph - 0.005);
    // Puerta de cristal más estrecha que la marquesina que la cubre
    entrance.push(['glass', 0, 0.62, pz + 0.01, 2.4, 1.24]);
    entrance.push(['canopy', 0, 1.42, pz + 0.4, 4.2, 0.8]);
    entrance.push(['sign', 0, 1.78, pz + 0.03, 5.6, 0.36]);
  }

  const buildingMats = VARIANTS.map((vr) => new THREE.MeshStandardMaterial({ color: vr.color, map: vr.tex.map, emissive: 0xffffff, emissiveMap: vr.tex.emissiveMap, emissiveIntensity: 0.75, roughness: 0.65, metalness: 0.35 }));
  group.add(new THREE.Mesh(darkFront.geometry(), new THREE.MeshStandardMaterial({ color: VARIANTS[1].color, map: VARIANTS[1].tex.map, roughness: 0.65, metalness: 0.35 })));
  facades.forEach((m, k) => { const mesh = new THREE.Mesh(m.geometry(), buildingMats[k]); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); });
  const roofMat = new THREE.MeshStandardMaterial({ color: C.road.clone().lerp(C.wall, 0.5), map: tiles, roughness: 0.9, metalness: 0.15 });
  const roofMesh = new THREE.Mesh(roofs.geometry(), roofMat);
  roofMesh.receiveShadow = true;
  const walkMesh = new THREE.Mesh(walk.geometry(), new THREE.MeshStandardMaterial({ color: C.corridor, map: tiles, roughness: 0.8, metalness: 0.1 }));
  walkMesh.receiveShadow = true;
  group.add(roofMesh, walkMesh);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const inst = (geo, mat, list, fn) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    m.count = list.length;
    list.forEach((it, k) => { fn(it); m.setMatrixAt(k, m4.compose(p, q, s)); });
    group.add(m);
    return m;
  };
  const glow = (col, k = 2) => new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(k), toneMapped: false });
  const darkMat = new THREE.MeshStandardMaterial({ color: C.wall, roughness: 0.7, metalness: 0.4 });

  // Azoteas: todo en los tonos del edificio
  const metalMat = new THREE.MeshStandardMaterial({ color: C.metal, roughness: 0.5, metalness: 0.6 });
  inst(box, darkMat, roofBoxes, ([x, y, z, w, h, d]) => { p.set(x, y + h / 2, z); q.identity(); s.set(w, h, d); });
  inst(new THREE.CylinderGeometry(0.6, 0.6, 1.3, 14), metalMat, tanks, ([x, y, z]) => { p.set(x, y + 1.25, z); q.identity(); s.set(1, 1, 1); });
  inst(box, darkMat, tanks, ([x, y, z]) => { p.set(x, y + 0.3, z); q.identity(); s.set(1.1, 0.6, 1.1); });
  inst(box, metalMat, panels, ([x, y, z]) => { p.set(x, y + 0.35, z); q.setFromEuler(e.set(-0.5, 0, 0)); s.set(1.2, 0.05, 2.2); });
  inst(new THREE.CylinderGeometry(0.05, 0.08, 1, 6), metalMat, antennas, ([x, y, z, h]) => { p.set(x, y + h / 2, z); q.identity(); s.set(1, h, 1); });
  inst(box, metalMat, posts, ([x, y, z]) => { p.set(x, y + 0.4, z); q.identity(); s.set(0.05, 0.8, 0.05); });
  inst(box, metalMat, rails, ([x, y, z, len, ang]) => { p.set(x, y, z); q.setFromEuler(e.set(0, ang, 0)); s.set(0.06, 0.06, len); });
  inst(box, new THREE.MeshStandardMaterial({ color: C.wall, roughness: 0.7, metalness: 0.3 }), curbs, ([x, y, z, len, h, t, ang]) => { p.set(x, y, z); q.setFromEuler(e.set(0, ang, 0)); s.set(t, h, len); });
  inst(box, darkMat, huts, ([x, y, z]) => { p.set(x, y + 1.1, z); q.identity(); s.set(1.8, 2.2, 1.4); });
  inst(box, new THREE.MeshStandardMaterial({ color: C.road, roughness: 0.6, metalness: 0.4 }), huts, ([x, y, z]) => { p.set(x, y + 0.85, z + 0.71); q.identity(); s.set(0.7, 1.6, 0.03); });
  inst(box, new THREE.MeshStandardMaterial({ color: C.wallTop, roughness: 0.8, metalness: 0.2 }), chimneys, ([x, y, z, h]) => { p.set(x, y + h / 2, z); q.identity(); s.set(0.42, h, 0.42); });

  // Humo de las chimeneas: muchas bocanadas de tamaño, ritmo y deriva distintos; el viento las tuerce
  // y una turbulencia lenta las deshilacha, así ninguna columna se parece a otra.
  const PUFFS = small ? 10 : 18;
  const N = chimneys.length * PUFFS;
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1));
  smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1));
  const seeds = new Float32Array(N * 4).map(() => r());
  smokeGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds.filter((_, i) => i % 4 === 0), 1));
  const smokeRate = chimneys.map(() => 0.1 + r() * 0.08);
  const smoke = new THREE.Points(smokeGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uColor: { value: C.muted.clone().multiplyScalar(0.68) } },
    vertexShader: 'attribute float aSize; attribute float aAlpha; attribute float aSeed; varying float vA; varying float vS; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * (420.0 / -mv.z); vA = aAlpha; vS = aSeed; }',
    fragmentShader: 'uniform vec3 uColor; varying float vA; varying float vS; void main(){ vec2 c = gl_PointCoord - 0.5; float n = sin(c.x * 13.0 + vS * 40.0) * sin(c.y * 11.0 - vS * 23.0) * 0.09 + sin((c.x + c.y) * 21.0 + vS * 9.0) * 0.04; float d = length(c) + n; float a = smoothstep(0.5, 0.05, d) * vA; if (a < 0.01) discard; gl_FragColor = vec4(uColor * (0.85 + vS * 0.3), a); }',
  }));
  smoke.frustumCulled = false;
  group.add(smoke);
  const placeSmoke = (time) => {
    const pos = smokeGeo.attributes.position.array, size = smokeGeo.attributes.aSize.array, alpha = smokeGeo.attributes.aAlpha.array;
    const gust = 1 + Math.sin(time * 0.37) * 0.35 + Math.sin(time * 1.1) * 0.15;
    chimneys.forEach(([x, y, z, h], c) => {
      for (let k = 0; k < PUFFS; k++) {
        const i = c * PUFFS + k, s0 = seeds[i * 4], s1 = seeds[i * 4 + 1], s2 = seeds[i * 4 + 2], s3 = seeds[i * 4 + 3];
        const ph = (time * smokeRate[c] * (0.8 + s0 * 0.4) + k / PUFFS + s1 * 0.05 + c * 0.137) % 1;
        const rise = Math.pow(ph, 0.8);
        const wob = Math.sin(time * (0.9 + s2) + k * 1.7 + c) * 0.45 * ph;
        pos[i * 3] = x + (s2 - 0.5) * 0.25 + ph * ph * 2.4 * gust + wob;
        pos[i * 3 + 1] = y + h + 0.1 + rise * (2.4 + s3 * 1.6);
        pos[i * 3 + 2] = z + (s3 - 0.5) * 0.25 + ph * 0.7 + Math.cos(time * (0.7 + s1) + k) * 0.3 * ph;
        size[i] = (0.8 + rise * 3.6) * (0.65 + s0 * 0.7);
        alpha[i] = Math.pow(Math.sin(ph * Math.PI), 0.7) * (1 - ph * 0.35) * (0.42 + s1 * 0.3);
      }
    });
    smokeGeo.attributes.position.needsUpdate = smokeGeo.attributes.aSize.needsUpdate = smokeGeo.attributes.aAlpha.needsUpdate = true;
  };
  placeSmoke(0);

  // Neones de fachada: magenta y cian
  [C.m, C.cyan].forEach((col, k) => {
    inst(new THREE.PlaneGeometry(1.1, 1), new THREE.MeshBasicMaterial({ map: signTexture(11 + k), color: col.clone().multiplyScalar(1.8), toneMapped: false, side: THREE.DoubleSide }), signs.filter((sg) => sg[5] === k), ([x, y, z, ry, h]) => { p.set(x, y, z); q.setFromEuler(e.set(0, ry, 0)); s.set(1, h, 1); });
  });

  // Portales: hueco iluminado y tejadillo
  inst(new THREE.PlaneGeometry(1.2, 0.85), new THREE.MeshBasicMaterial({ color: C.p.clone().multiplyScalar(0.9), toneMapped: false }), doors, ([x, z, ry]) => { p.set(x, 0.53, z); q.setFromEuler(e.set(0, ry, 0)); s.set(1, 1, 1); });
  inst(box, darkMat, doors, ([x, z, ry]) => { p.set(x + Math.sin(ry) * 0.3, 1.05, z + Math.cos(ry) * 0.3); q.setFromEuler(e.set(0, ry, 0)); s.set(1.6, 0.06, 0.6); });

  // Acceso del complejo: cristal iluminado, marquesina y rótulo
  entrance.forEach(([kind, x, y, z, w, h]) => {
    if (kind === 'glass') { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: C.cyan.clone().multiplyScalar(0.55), toneMapped: false })); m.position.set(x, y, z); group.add(m); }
    if (kind === 'canopy') { const m = new THREE.Mesh(box, darkMat); m.position.set(x, y, z); m.scale.set(w, 0.15, h); m.castShadow = true; group.add(m); const l = new THREE.Mesh(box, glow(C.cyan, 2)); l.position.set(x, y - 0.09, z + h / 2 - 0.05); l.scale.set(w, 0.04, 0.08); group.add(l); }
    if (kind === 'sign') { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: entranceSign(), color: C.cyan.clone().multiplyScalar(2), transparent: true, blending: THREE.AdditiveBlending, toneMapped: false })); m.position.set(x, y, z); group.add(m); }
  });

  // Farolas
  inst(box, darkMat, lamps, ([x, z]) => { p.set(x, 1.3, z); q.identity(); s.set(0.08, 2.6, 0.08); });
  inst(box, glow(C.hall, 1.6), lamps, ([x, z, ry]) => { p.set(x + Math.sin(ry) * 0.35, 2.6, z + Math.cos(ry) * 0.35); q.setFromEuler(e.set(0, ry, 0)); s.set(0.18, 0.06, 0.7); });

  // ---------- Marcas viales: discontinuas solo entre cruces, pasos de cebra y líneas de detención ----------
  const roadsX = [], roadsZ = [];
  for (let k = 0; k < xs.length - 1; k++) roadsX.push((xs[k][1] + xs[k + 1][0]) / 2);
  for (let k = 0; k < zs.length - 1; k++) roadsZ.push((zs[k][1] + zs[k + 1][0]) / 2);
  const dashes = [], zebra = [], stops = [];
  roadsX.forEach((x) => zs.forEach(([z0, z1]) => { for (let z = z0 + 2.5; z < z1 - 2; z += 3) dashes.push([x, z + 0.65, 0]); }));
  roadsZ.forEach((z) => xs.forEach(([x0, x1]) => { for (let x = x0 + 2.5; x < x1 - 2; x += 3) dashes.push([x + 0.65, z, Math.PI / 2]); }));
  roadsX.forEach((x) => roadsZ.forEach((z) => {
    // Pasos de cebra en los cuatro lados del cruce
    for (let k = -2.5; k <= 2.5; k += 0.9) {
      zebra.push([x + k, z - ROAD / 2 - 1.2, 0]); zebra.push([x + k, z + ROAD / 2 + 1.2, 0]);
      zebra.push([x - ROAD / 2 - 1.2, z + k, Math.PI / 2]); zebra.push([x + ROAD / 2 + 1.2, z + k, Math.PI / 2]);
    }
    stops.push([x - 1.7, z - ROAD / 2 - 2.4, 0], [x + 1.7, z + ROAD / 2 + 2.4, 0], [x + ROAD / 2 + 2.4, z - 1.7, Math.PI / 2], [x - ROAD / 2 - 2.4, z + 1.7, Math.PI / 2]);
  }));
  const paint = new THREE.MeshBasicMaterial({ color: C.muted });
  inst(box, paint, dashes, ([x, z, ry]) => { p.set(x, 0, z); q.setFromEuler(e.set(0, ry, 0)); s.set(0.12, 0.02, 1.3); });
  inst(box, paint, zebra, ([x, z, ry]) => { p.set(x, 0, z); q.setFromEuler(e.set(0, ry, 0)); s.set(0.45, 0.02, 1.6); });
  inst(box, paint, stops, ([x, z, ry]) => { p.set(x, 0, z); q.setFromEuler(e.set(0, ry, 0)); s.set(3.2, 0.02, 0.18); });

  // ---------- Tráfico ----------
  // Prioridad alterna en los cruces (sin semáforos a la vista): cada 12 s, 5 s pasa un eje, 1 s nadie, 5 s el otro, 1 s nadie.
  // Los coches ceden el paso en la línea de detención y guardan distancia con el de delante.
  const CYCLE = 12;
  const greenFor = (time, axis) => { const c = time % CYCLE; return axis === 0 ? c < 5 : c >= 6 && c < 11; };
  // Carriles: cada coche guarda distancia con el de delante y se detiene en rojo antes del cruce
  const lanes = [
    ...roadsX.flatMap((x) => [{ c: x - 1.7, axis: 0, dir: 1, cross: roadsZ }, { c: x + 1.7, axis: 0, dir: -1, cross: roadsZ }]),
    ...roadsZ.flatMap((z) => [{ c: z - 1.7, axis: 1, dir: -1, cross: roadsX }, { c: z + 1.7, axis: 1, dir: 1, cross: roadsX }]),
  ];
  const cars = [];
  const perLane = small ? 3 : 5;
  lanes.forEach((lane) => {
    lane.min = lane.axis === 0 ? ZMIN : XMIN; lane.max = lane.axis === 0 ? ZMAX : XMAX;
    lane.cars = [];
    const len = lane.max - lane.min, off = r() * len;
    for (let k = 0; k < perLane; k++) {
      const car = { lane, t: lane.min + ((off + (k * len) / perLane) % len), v: 0, vmax: 8 + r() * 2 };
      lane.cars.push(car); cars.push(car);
    }
  });
  const body = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: C.wall, roughness: 0.4, metalness: 0.7 }), cars.length);
  const head = new THREE.InstancedMesh(box, glow(C.hall, 2.5), cars.length);
  const tail = new THREE.InstancedMesh(box, glow(C.r, 2.5), cars.length);
  group.add(body, head, tail);

  // ---------- Gente por las aceras ----------
  const walkers = [];
  const nPer = small ? 2 : 4;
  blocks.forEach(([x0, z0, x1, z1]) => {
    const rect = [x0 + 0.8, z0 + 0.8, x1 - 0.8, z1 - 0.8];
    const per = 2 * ((rect[2] - rect[0]) + (rect[3] - rect[1]));
    for (let k = 0; k < nPer; k++) walkers.push({ rect, per, s: r() * per, v: (0.5 + r() * 0.5) * (r() < 0.5 ? 1 : -1), col: Math.floor(r() * 5) });
  });
  const peopleCols = [C.cyan, C.m, C.y, C.hall, C.p];
  const people = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.11, 0.3, 3, 8), new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.15 }), walkers.length);
  walkers.forEach((w, k) => people.setColorAt(k, peopleCols[w.col].clone().multiplyScalar(0.7)));
  group.add(people);
  const walkerPos = (w) => {
    if (w.fixed) return w.fixed;
    const [ax, az, bx, bz] = w.rect, wd = bx - ax, dp = bz - az;
    let d = ((w.s % w.per) + w.per) % w.per;
    if (d < wd) return [ax + d, az]; d -= wd;
    if (d < dp) return [bx, az + d]; d -= dp;
    if (d < wd) return [bx - d, bz]; d -= wd;
    return [ax, bz - d];
  };

  let time = 0;
  const step = (dt) => {
    time += dt;
    placeSmoke(time);
    // Coches
    lanes.forEach((lane) => {
      const green = greenFor(time, lane.axis);
      const sorted = lane.cars.slice().sort((a, b) => (b.t - a.t) * lane.dir); // de delante a detrás
      sorted.forEach((car, i) => {
        let room = Infinity;
        const ahead = sorted[i - 1];
        if (ahead) room = (ahead.t - car.t) * lane.dir - 3;
        if (!green) {
          // Línea de detención del siguiente cruce
          lane.cross.forEach((cc) => {
            const stopAt = cc - lane.dir * (ROAD / 2 + 2.6);
            const d = (stopAt - car.t) * lane.dir;
            if (d > -0.2 && d < room) room = d;
          });
        }
        const target = Math.max(0, Math.min(car.vmax, room * 1.6));
        car.v += (target - car.v) * Math.min(1, dt * 3);
        car.t += lane.dir * car.v * dt;
        if (car.t > lane.max) car.t = lane.min; else if (car.t < lane.min) car.t = lane.max;
      });
    });
    cars.forEach((car, k) => {
      const { lane } = car;
      const x = lane.axis === 0 ? lane.c : car.t, z = lane.axis === 0 ? car.t : lane.c;
      const ry = lane.axis === 0 ? (lane.dir > 0 ? 0 : Math.PI) : (lane.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      q.setFromEuler(e.set(0, ry, 0));
      const fx = Math.sin(ry), fz = Math.cos(ry);
      body.setMatrixAt(k, m4.compose(p.set(x, 0.3, z), q, s.set(0.9, 0.4, 2)));
      head.setMatrixAt(k, m4.compose(p.set(x + fx * 1.01, 0.3, z + fz * 1.01), q, s.set(0.8, 0.1, 0.05)));
      tail.setMatrixAt(k, m4.compose(p.set(x - fx * 1.01, 0.32, z - fz * 1.01), q, s.set(0.8, 0.1, 0.05)));
    });
    body.instanceMatrix.needsUpdate = head.instanceMatrix.needsUpdate = tail.instanceMatrix.needsUpdate = true;
    // Gente
    walkers.forEach((w, k) => {
      if (!w.fixed) w.s += w.v * dt;
      const [x, z] = walkerPos(w);
      people.setMatrixAt(k, m4.compose(p.set(x, 0.38 + (w.fixed ? 0 : Math.abs(Math.sin(time * 6 + k)) * 0.03), z), q.identity(), s.set(1, 1, 1)));
    });
    people.instanceMatrix.needsUpdate = true;
  };
  step(0);

  return { group, update: step };
}
