// Tablero 3D de la partida: el mismo complejo de la web (muros sacados de la imagen original, salas con
// su carta, fichas modeladas) sobre su planta en la ciudad. Aquí además se juega: la cámara se mueve con
// el ratón o con los dedos, las casillas alcanzables se iluminan y las fichas avanzan casilla a casilla.
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MAP, ROOMS, CONNECTIONS, GOAL } from '../shared/board.js';
import { MONSTERS, cardBack } from '../shared/data.js';
import { nodeAt, roomAt, canStep } from '../shared/rules.js';
import { WALL_RES, WALL_RECTS } from './walls.js';
import { wallSide, wallGlow, wallTop, floorTile, skyTexture } from './textures.js';
import { buildOperative } from './operatives3d.js';
import { buildCity } from './city.js';

export function webglOk() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
export function token(name) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  probe.clearRect(0, 0, 1, 1); probe.fillStyle = v; probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
}

const H = MAP.length, W = MAP[0].length;
const LIFT = 2;                         // el complejo es la segunda planta de su edificio
const WALL_H = 1.0;
const FLOOR = { '.': 0.08, H: 0.2, g: 0.16, room: 0.14 };
const floorH = (ch) => FLOOR[ch] ?? FLOOR.room;
const LEVEL_KEY = 'rmytpb';
export const cellToXZ = (r, c) => [c - (W - 1) / 2, r - (H - 1) / 2];

export function createBoard(canvas, { small = false, reduce = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const C = {
    paper: token('--color-paper'), wall: token('--color-wall'), wallTop: token('--color-wall-top'),
    corridor: token('--color-corridor'), hall: token('--color-hall'), grey: token('--color-room-grey'),
    r: token('--color-l1'), m: token('--color-l2'), y: token('--color-l3'), t: token('--color-l4'), p: token('--color-l5'), b: token('--color-l6'),
    runner: token('--color-runner'), hacker: token('--color-hacker'), exop: token('--color-exop'),
    road: token('--color-road'), muted: token('--color-muted'), accent: token('--color-accent'), cyan: token('--color-cyan'),
    horizon: token('--color-horizon'), metal: token('--color-metal'), glasses: token('--color-l5'), gold: token('--color-l3'),
  };

  const scene = new THREE.Scene();
  scene.background = skyTexture(C.paper, C.horizon);
  scene.fog = new THREE.FogExp2(C.horizon.getHex(), 0.009);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);

  scene.add(new THREE.HemisphereLight(0xffffff, C.paper.getHex(), 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9);
  sun.position.set(-16, 28, 18);
  scene.add(sun);

  const complex = new THREE.Group();
  complex.position.y = LIFT;
  scene.add(complex);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();

  // ---------- Muros ----------
  const X0 = -W / 2, Z0 = -H / 2, R = WALL_RES;
  const rects = WALL_RECTS.map(([x, y, w, h]) => [X0 + x * R, Z0 + y * R, w * R, h * R]);
  // Contorno exacto del tablero original, en casillas: los muros de la imagen van de 0,05 a 47,95 y
  // terminan abajo en 26,95; la franja superior, los dos salientes y la muesca derecha siguen el dibujo.
  const L = 0.05, Rt = 47.95, B = 26.95;
  rects.push([X0 + L, Z0 - 1, Rt - L, 1.06], [X0 + 1.05, Z0 + B - 0.01, 18.95, 28 - B + 0.01], [X0 + 32, Z0 + B - 0.01, 5, 28 - B + 0.01]);
  // Ningún muro puede tapar una entrada del juego: en cada paso entre casillas que el reglamento permite
  // (pasillo-sala o sala-sala) se recorta el muro que la imagen original pudiera tener encima.
  const cut = (r, h) => {
    const [x, z, w, d] = r, [hx, hz, hw, hd] = h;
    if (hx >= x + w || hx + hw <= x || hz >= z + d || hz + hd <= z) return [r];
    const out = [], x1 = x + w, z1 = z + d, ix0 = Math.max(x, hx), ix1 = Math.min(x1, hx + hw);
    if (hz > z) out.push([x, z, w, hz - z]);
    if (hz + hd < z1) out.push([x, hz + hd, w, z1 - hz - hd]);
    const mz0 = Math.max(z, hz), mz1 = Math.min(z1, hz + hd);
    if (ix0 > x) out.push([x, mz0, ix0 - x, mz1 - mz0]);
    if (ix1 < x1) out.push([ix1, mz0, x1 - ix1, mz1 - mz0]);
    return out.filter(([, , ww, dd]) => ww > 0.001 && dd > 0.001);
  };
  const ROOM_ID = new Map(); ROOMS.forEach((room) => room.cells.forEach(([r, c]) => ROOM_ID.set(r * 100 + c, room.id)));
  CONNECTIONS.forEach(([a, b, c, d]) => {
    const ra = ROOM_ID.get(a * 100 + b);
    if (ra && ra === ROOM_ID.get(c * 100 + d)) return; // dentro de la misma sala no hay muros
    const cx = X0 + (b + d) / 2 + 0.5, cz = Z0 + (a + c) / 2 + 0.5;
    const hole = a === c ? [cx - 0.15, cz - 0.4, 0.3, 0.8] : [cx - 0.4, cz - 0.15, 0.8, 0.3];
    const next = rects.flatMap((r) => cut(r, hole));
    rects.length = 0; rects.push(...next);
  });
  const OUTLINE = [[L, -1], [Rt, -1], [Rt, 11.95], [46.95, 11.95], [46.95, 13.05], [Rt, 13.05], [Rt, B], [37, B], [37, 28], [32, 28], [32, B], [20, B], [20, 28], [1.05, 28], [1.05, 25.95], [L, 25.95]].map(([i, j]) => [X0 + i, Z0 + j]);
  const sides = { pos: [], nrm: [], uv: [], idx: [] }, tops = { pos: [], nrm: [], uv: [], idx: [] };
  const quad = (b, pts, n, uvs) => { const o = b.pos.length / 3; pts.forEach((v) => b.pos.push(...v)); for (let k = 0; k < 4; k++) b.nrm.push(...n); uvs.forEach((u) => b.uv.push(...u)); b.idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  rects.forEach(([x, z, w, d]) => {
    const x1 = x + w, z1 = z + d, y = WALL_H;
    quad(tops, [[x, y, z1], [x1, y, z1], [x1, y, z], [x, y, z]], [0, 1, 0], [[x, -z1], [x1, -z1], [x1, -z], [x, -z]]);
    quad(sides, [[x, 0, z1], [x1, 0, z1], [x1, y, z1], [x, y, z1]], [0, 0, 1], [[x, 0], [x1, 0], [x1, 1], [x, 1]]);
    quad(sides, [[x1, 0, z], [x, 0, z], [x, y, z], [x1, y, z]], [0, 0, -1], [[-x1, 0], [-x, 0], [-x, 1], [-x1, 1]]);
    quad(sides, [[x1, 0, z1], [x1, 0, z], [x1, y, z], [x1, y, z1]], [1, 0, 0], [[-z1, 0], [-z, 0], [-z, 1], [-z1, 1]]);
    quad(sides, [[x, 0, z], [x, 0, z1], [x, y, z1], [x, y, z]], [-1, 0, 0], [[z, 0], [z1, 0], [z1, 1], [z, 1]]);
  });
  const toGeo = (b) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.setIndex(b.idx); return g; };
  complex.add(
    new THREE.Mesh(toGeo(sides), new THREE.MeshStandardMaterial({ color: C.wall, map: wallSide(), roughness: 0.62, metalness: 0.35, emissive: C.cyan, emissiveMap: wallGlow(), emissiveIntensity: 1.1 })),
    new THREE.Mesh(toGeo(tops), new THREE.MeshStandardMaterial({ color: C.wallTop, map: wallTop(), roughness: 0.55, metalness: 0.45 })),
  );

  // ---------- Suelos ----------
  // Pasillos y Main Hall casilla a casilla; cada sala, una única losa (en el juego es una sola casilla)
  const floorList = MAP.flatMap((row, r) => [...row].map((ch, c) => [r, c, ch])).filter(([r, c, ch]) => ch !== '#' && !roomAt(r, c));
  const floors = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ map: floorTile(), roughness: 0.55, metalness: 0.25 }), floorList.length);
  floorList.forEach(([r, c, ch], k) => {
    const [x, z] = cellToXZ(r, c), h = floorH(ch);
    floors.setMatrixAt(k, m4.compose(p.set(x, h / 2, z), q.identity(), s.set(0.985, h, 0.985)));
    floors.setColorAt(k, ch === '.' ? C.corridor : ch === 'H' ? C.hall.clone().multiplyScalar(0.7) : ch === 'g' ? C.grey : C[ch].clone().multiplyScalar(0.5));
  });
  complex.add(floors);
  const ROOM_RECT = new Map(); // id -> { x, z, w, d, y }: centro, tamaño y altura del suelo de cada sala
  ROOMS.forEach((room) => {
    const rs = room.cells.map(([r]) => r), cs = room.cells.map(([, c]) => c);
    const r0 = Math.min(...rs), r1 = Math.max(...rs), c0 = Math.min(...cs), c1 = Math.max(...cs);
    const [x, z] = cellToXZ((r0 + r1) / 2, (c0 + c1) / 2);
    ROOM_RECT.set(room.id, { x, z, w: c1 - c0 + 1, d: r1 - r0 + 1, y: floorH(MAP[r0][c0]) });
  });
  const slabs = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 }), ROOMS.length);
  ROOMS.forEach((room, k) => {
    const { x, z, w, d, y } = ROOM_RECT.get(room.id), ch = MAP[room.cells[0][0]][room.cells[0][1]];
    slabs.setMatrixAt(k, m4.compose(p.set(x, y / 2, z), q.identity(), s.set(w - 0.015, y, d - 0.015)));
    slabs.setColorAt(k, ch === 'g' ? C.grey : C[ch].clone().multiplyScalar(0.22)); // sin la trama de las baldosas, más oscura para no deslumbrar al quedar vacía
  });
  complex.add(slabs);
  // Punto donde se dibuja algo en una casilla: el centro de su sala si está en una, o la propia casilla
  const spot = (r, c) => {
    const id = roomAt(r, c);
    if (id) { const R = ROOM_RECT.get(id); return [R.x, R.y + 0.02, R.z]; }
    const [x, z] = cellToXZ(r, c);
    return [x, floorH(MAP[r][c]) + 0.02, z];
  };
  const nodeKey = (r, c) => { const [a, b] = nodeAt(r, c); return a * 100 + b; };
  // Recorrido visible de un paso entre nodos, en puntos [x, y, z]: al entrar o salir de una sala se pasa
  // por su puerta y se acaba en su centro
  const doorPt = ([r, c]) => { const [x, z] = cellToXZ(r, c); return [x, floorH(MAP[r][c]) + 0.02, z]; };
  function waypoints(from, to) {
    const A = roomAt(...from), B = roomAt(...to);
    if (!A && !B) return [spot(...to)];
    const cellsA = A ? ROOMS.find((r) => r.id === A).cells : [from];
    for (const a of cellsA) for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const b = [a[0] + dr, a[1] + dc];
      if ((A && roomAt(...b) === A) || !canStep(a, b) || nodeKey(...b) !== to[0] * 100 + to[1]) continue;
      return [...(A ? [doorPt(a)] : []), B ? doorPt(b) : spot(...b), ...(B ? [spot(...to)] : [])];
    }
    return [spot(...to)];
  }

  // Umbrales luminosos en las entradas de cada sala (las conexiones pasillo-sala del juego original)
  const isCorr = (r, c) => MAP[r][c] === '.' || MAP[r][c] === 'H';
  const roomOf = new Map(); ROOMS.forEach((room) => room.cells.forEach(([r, c]) => roomOf.set(r * 100 + c, room)));
  const entries = CONNECTIONS.filter(([a, b, c, d]) => isCorr(a, b) !== isCorr(c, d));
  const doors = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ toneMapped: false }), entries.length);
  entries.forEach(([a, b, c, d], k) => {
    const room = roomOf.get(isCorr(a, b) ? c * 100 + d : a * 100 + b);
    const [x1, z1] = cellToXZ(a, b), [x2, z2] = cellToXZ(c, d);
    const vertical = a === c;
    doors.setMatrixAt(k, m4.compose(p.set((x1 + x2) / 2, FLOOR.room + 0.02, (z1 + z2) / 2), q.identity(), vertical ? s.set(0.1, 0.03, 0.8) : s.set(0.8, 0.03, 0.1)));
    doors.setColorAt(k, (room.common ? C.muted : C[LEVEL_KEY[room.level - 1]]).clone().multiplyScalar(room.common ? 1.2 : 2.2));
  });
  complex.add(doors);

  // Casilla de extracción: un círculo de teletransporte dorado con anillos que suben en una columna de luz.
  // Cuando alguien tiene el botín, se intensifica.
  const [gx, gz] = cellToXZ(...GOAL);
  const gold = C.gold.clone().multiplyScalar(1.8);
  const goal = new THREE.Group();
  goal.position.set(gx, FLOOR.H + 0.015, gz);
  complex.add(goal);
  goal.visible = false;
  const additive = (opacity) => ({ color: gold, toneMapped: false, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const goalDisc = new THREE.Mesh(new THREE.CircleGeometry(0.44, 48), new THREE.MeshBasicMaterial(additive(0.35)));
  goalDisc.rotation.x = -Math.PI / 2;
  const goalRim = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.46, 48), new THREE.MeshBasicMaterial(additive(0.9)));
  goalRim.rotation.x = -Math.PI / 2; goalRim.position.y = 0.003;
  // Columna: cilindro abierto con un degradado que se desvanece hacia arriba y franjas que suben
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uColor: { value: gold }, uTime: { value: 0 }, uPower: { value: 0.5 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uTime; uniform float uPower; varying vec2 vUv; void main(){ float fade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6); float bands = 0.55 + 0.45 * sin((vUv.y * 9.0 - uTime * 2.2) * 6.2831); float a = fade * bands * uPower; gl_FragColor = vec4(uColor * (0.6 + bands * 0.6), a); }',
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 3, 40, 1, true), beamMat);
  beam.position.y = 1.5;
  const goalRings = [0, 1, 2].map(() => { const r = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.42, 48), new THREE.MeshBasicMaterial(additive(0.7))); r.rotation.x = -Math.PI / 2; goal.add(r); return r; });
  goal.add(goalDisc, goalRim, beam);
  let goalHot = false;
  function stepGoal(t) {
    const speed = goalHot ? 0.75 : 0.35, height = goalHot ? 3 : 1.6;
    goalRings.forEach((r, i) => {
      const ph = (t * speed + i / goalRings.length) % 1;
      r.position.y = ph * height;
      r.scale.setScalar(1 - ph * 0.25);
      r.material.opacity = (1 - ph) * (goalHot ? 0.9 : 0.55);
    });
    beamMat.uniforms.uTime.value = t;
    beamMat.uniforms.uPower.value = goalHot ? 0.95 : 0.4;
    beam.scale.y = goalHot ? 1 : 0.55; beam.position.y = 1.5 * beam.scale.y;
    goalDisc.material.opacity = (goalHot ? 0.55 : 0.3) + Math.sin(t * 4) * 0.1;
  }

  // ---------- Ciudad ----------
  const city = buildCity({ C, board: [W / 2 + 0.5 + 2.5, H / 2 + 0.5 + 2.5], podium: { outline: OUTLINE, height: LIFT, front: Z0 + B }, tiles: floorTile(), small });
  scene.add(city.group);

  // ---------- Cartas ----------
  const loader = new THREE.TextureLoader();
  const texCache = new Map();
  const tex = (src) => {
    if (!texCache.has(src)) {
      const t = loader.load(src);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      texCache.set(src, t);
    }
    return texCache.get(src);
  };
  const cards = new Map();
  ROOMS.forEach((room) => {
    const rs = room.cells.map(([r]) => r), cs = room.cells.map(([, c]) => c);
    const rows = Math.max(...rs) - Math.min(...rs) + 1, cols = Math.max(...cs) - Math.min(...cs) + 1;
    const [x, z] = cellToXZ((Math.min(...rs) + Math.max(...rs)) / 2, (Math.min(...cs) + Math.max(...cs)) / 2);
    const g = new THREE.Group();
    g.position.set(x, floorH(MAP[room.cells[0][0]][room.cells[0][1]]) + 0.012, z); // encima de su suelo (las comunes son más altas)
    // Salas 3×2: la carta gira para que «M-0x» se lea de izquierda a derecha
    g.rotation.y = cols > rows ? -Math.PI / 2 : 0;
    const square = room.common;
    const backGeo = square ? new THREE.PlaneGeometry(2.8, 2.8) : new THREE.PlaneGeometry(1.8, 2.7);
    const back = new THREE.Mesh(backGeo, new THREE.MeshBasicMaterial({ map: tex(cardBack(room.level, room.common)), color: 0xbfbfbf, transparent: true }));
    back.rotation.x = -Math.PI / 2;
    const frontGeo = square ? new THREE.PlaneGeometry(1.86, 2.79) : new THREE.PlaneGeometry(1.8, 2.7);
    const front = new THREE.Mesh(frontGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }));
    // Boca abajo hasta que se gira; en salas apaisadas se lee girando la cabeza hacia la izquierda
    front.rotation.set(Math.PI / 2, 0, cols > rows ? 0 : Math.PI);
    front.position.y = -0.002;
    const flip = new THREE.Group();
    flip.add(back, front);
    g.add(flip);
    complex.add(g);
    // Botín acumulado: créditos que otros perdieron en la sala, flotando sobre la carta
    const badge = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, toneMapped: false }));
    badge.visible = false; badge.renderOrder = 5;
    badge.position.set(x, 1.4, z);
    complex.add(badge);
    cards.set(room.id, { g, flip, back, front, badge, status: 'hidden', monster: null, dropped: 0 });
  });

  function setDropped(id, amount) {
    const card = cards.get(id);
    if (!card || card.dropped === amount) return;
    card.dropped = amount;
    card.badge.visible = amount > 0;
    if (!amount) return;
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 160;
    const g2 = cv.getContext('2d');
    g2.fillStyle = 'rgba(13,14,29,0.88)'; g2.strokeStyle = `#${C.gold.getHexString()}`; g2.lineWidth = 8;
    g2.beginPath(); g2.roundRect(8, 8, 496, 144, 40); g2.fill(); g2.stroke();
    g2.fillStyle = `#${C.gold.getHexString()}`; g2.font = '800 78px Archivo, sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillText(`+${amount.toLocaleString('es-ES')}`, 256, 84);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    card.badge.material.map?.dispose(); card.badge.material.map = t; card.badge.material.needsUpdate = true;
    card.badge.scale.set(2.2, 0.69, 1);
  }

  // ---------- Casillas iluminadas ----------
  // Cada casilla alcanzable: una base oscura que apaga el color del suelo y encima un marco de neón.
  // Así se lee igual sobre pasillos claros que sobre salas amarillas o rojas. Las entradas a salas con
  // monstruo llevan además un halo y una cortina de luz del color del personaje: ahí empieza un combate.
  const MAXH = 400;
  const squareRing = (outer, inner) => {
    const sh = new THREE.Shape([[-outer, -outer], [outer, -outer], [outer, outer], [-outer, outer]].map(([x, y]) => new THREE.Vector2(x, y)));
    sh.holes.push(new THREE.Path([[-inner, -inner], [-inner, inner], [inner, inner], [inner, -inner]].map(([x, y]) => new THREE.Vector2(x, y))));
    return new THREE.ShapeGeometry(sh);
  };
  const hlBase = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.98, 0.98), new THREE.MeshBasicMaterial({ color: C.paper, transparent: true, opacity: 0.5, depthWrite: false }), MAXH);
  const hl = new THREE.InstancedMesh(squareRing(0.49, 0.39), new THREE.MeshBasicMaterial({ transparent: true, opacity: 1, toneMapped: false, depthWrite: false }), MAXH);
  const glowTex = (() => {
    const n = 128, cv = document.createElement('canvas'); cv.width = cv.height = n;
    const g = cv.getContext('2d');
    g.shadowColor = '#fff'; g.shadowBlur = 22; g.strokeStyle = '#fff'; g.lineWidth = 7;
    for (let i = 0; i < 3; i++) g.strokeRect(n * 0.27, n * 0.27, n * 0.46, n * 0.46);
    return new THREE.CanvasTexture(cv);
  })();
  const curtainTex = (() => {
    const cv = document.createElement('canvas'); cv.width = 4; cv.height = 64;
    const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
    return new THREE.CanvasTexture(cv);
  })();
  const glowMat = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const hlGlow = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.1, 2.1), glowMat(glowTex), 64);
  const CURTAIN_H = 0.7;
  const curtainGeo = new THREE.CylinderGeometry(0.49 * Math.SQRT2, 0.49 * Math.SQRT2, CURTAIN_H, 4, 1, true);
  curtainGeo.rotateY(Math.PI / 4); curtainGeo.translate(0, CURTAIN_H / 2, 0);
  const hlCurtain = new THREE.InstancedMesh(curtainGeo, glowMat(curtainTex), 64);
  // Salas: una base del tamaño de la sala, un marco por su contorno y, si hay combate, halo y cortina de luz
  const MAXR = 40;
  const roomBase = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: C.paper, transparent: true, opacity: 0.18, depthWrite: false }), MAXR); // la carta debe seguir leyéndose
  const roomBars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), hl.material, MAXR * 4);
  const roomGlow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glowMat(glowTex), MAXR);
  const curtainSide = new THREE.PlaneGeometry(1, CURTAIN_H); curtainSide.translate(0, CURTAIN_H / 2, 0);
  const roomCurtain = new THREE.InstancedMesh(curtainSide, hlCurtain.material, MAXR * 4);
  [roomBase, roomBars, roomGlow, roomCurtain].forEach((m, i) => { m.count = 0; m.frustumCulled = false; m.renderOrder = 2 + i; complex.add(m); });
  [hlBase, hl, hlGlow, hlCurtain].forEach((m, i) => { m.count = 0; m.frustumCulled = false; m.renderOrder = 2 + i; complex.add(m); }); // su número cambia: sin esto desaparecen según el encuadre
  const pathMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false }), 16);
  pathMesh.count = 0;
  pathMesh.frustumCulled = false;
  pathMesh.renderOrder = 3;
  complex.add(pathMesh);
  // Camino previsto: cada casilla y cada sala por la que pasa se tiñe con un velo translúcido del color del personaje
  const hatchMat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color() } },
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 color; varying vec3 vW; void main() { gl_FragColor = vec4(color, 0.3); }',
  });
  const hatch = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), hatchMat, 24);
  hatch.count = 0; hatch.frustumCulled = false; hatch.renderOrder = 3;
  complex.add(hatch);
  const yOf = (r, c) => floorH(MAP[r][c]) + 0.02;
  const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  let reach = new Map();
  function setReachable(map, color) {
    reach = map;
    let k = 0, g = 0, rk = 0, bk = 0, ck = 0;
    const base = (color ? C[color] : C.accent).clone();
    const side = new THREE.Quaternion();
    for (const [cellKey] of map) {
      const r = Math.floor(cellKey / 100), c = cellKey % 100;
      const id = roomAt(r, c);
      if (id) {
        if (rk >= MAXR) continue;
        const R = ROOM_RECT.get(id), y = R.y + 0.02;
        const fight = cards.get(id).status !== 'cleared';
        roomBase.setMatrixAt(rk, m4.compose(p.set(R.x, y + 0.003, R.z), flat, s.set(R.w - 0.04, R.d - 0.04, 1)));
        const t = 0.1, hw = R.w / 2 - 0.02 - t / 2, hd = R.d / 2 - 0.02 - t / 2;
        const bars = [[R.x, R.z - hd, R.w - 0.04, t, 0], [R.x, R.z + hd, R.w - 0.04, t, 0], [R.x - hw, R.z, t, R.d - 0.04, 0], [R.x + hw, R.z, t, R.d - 0.04, 0]];
        const col = base.clone().multiplyScalar(fight ? 1.6 : 1.5);
        bars.forEach(([bx, bz, bw, bd]) => { roomBars.setMatrixAt(bk, m4.compose(p.set(bx, y + 0.006, bz), flat, s.set(bw, bd, 1))); roomBars.setColorAt(bk, col); bk++; });
        if (fight) {
          roomGlow.setMatrixAt(g, m4.compose(p.set(R.x, y + 0.004, R.z), flat, s.set(R.w / 0.46, R.d / 0.46, 1))); // el aro de la textura ocupa el 46 % central
          roomGlow.setColorAt(g, base.clone().multiplyScalar(0.18));
          const edges = [[R.x, R.z - R.d / 2 + 0.02, R.w - 0.04, 0], [R.x, R.z + R.d / 2 - 0.02, R.w - 0.04, 0], [R.x - R.w / 2 + 0.02, R.z, R.d - 0.04, Math.PI / 2], [R.x + R.w / 2 - 0.02, R.z, R.d - 0.04, Math.PI / 2]];
          edges.forEach(([ex, ez, len, rot]) => {
            side.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
            roomCurtain.setMatrixAt(ck, m4.compose(p.set(ex, y - 0.02, ez), side, s.set(len, 0.3, 1)));
            roomCurtain.setColorAt(ck, base.clone().multiplyScalar(0.3));
            ck++;
          });
          g++;
        }
        rk++;
        continue;
      }
      if (k >= MAXH) continue;
      const [x, z] = cellToXZ(r, c);
      hlBase.setMatrixAt(k, m4.compose(p.set(x, yOf(r, c) + 0.003, z), flat, s.set(1, 1, 1)));
      hl.setMatrixAt(k, m4.compose(p.set(x, yOf(r, c) + 0.006, z), flat, s.set(1, 1, 1)));
      hl.setColorAt(k, base.clone().multiplyScalar(1.5));
      k++;
    }
    hl.count = hlBase.count = k;
    hlGlow.count = hlCurtain.count = 0;
    roomBase.count = rk; roomBars.count = bk; roomGlow.count = g; roomCurtain.count = ck;
    [hl, hlBase, roomBase, roomBars, roomGlow, roomCurtain].forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
    showPath(null);
  }
  function showPath(path, color) {
    pathMesh.count = 0;
    if (!path) { hatch.count = 0; return; }
    hatchMat.uniforms.color.value.copy((color ? C[color] : C.accent).clone().multiplyScalar(1.2));
    let h = 0;
    path.slice(0, 24).forEach(([r, c]) => {
      const id = roomAt(r, c);
      if (id) { const R = ROOM_RECT.get(id); hatch.setMatrixAt(h++, m4.compose(p.set(R.x, R.y + 0.035, R.z), flat, s.set(R.w - 0.06, R.d - 0.06, 1))); return; }
      const [x, y, z] = spot(r, c);
      hatch.setMatrixAt(h++, m4.compose(p.set(x, y + 0.012, z), flat, s.set(0.9, 0.9, 1)));
    });
    hatch.count = h;
    hatch.instanceMatrix.needsUpdate = true;
  }

  // ---------- Fichas ----------
  const tokens = new Map();
  function setPlayers(players) {
    players.forEach((pl) => {
      if (tokens.has(pl.id)) return;
      const fig = buildOperative(pl.char, { color: C[pl.char], metal: C.metal, glasses: C.glasses, shadows: false });
      fig.scale.setScalar(1.25);
      fig.rotation.y = -0.35;
      // Halo bajo la ficha del turno
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.46, 40), new THREE.MeshBasicMaterial({ color: C[pl.char].clone().multiplyScalar(2), toneMapped: false, transparent: true, opacity: 0 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.012;
      const holder = new THREE.Group();
      holder.add(fig, ring);
      complex.add(holder);
      tokens.set(pl.id, { holder, fig, ring, char: pl.char, pos: null, anim: null });
    });
  }
  // Varias fichas en la misma casilla se reparten un poco
  function placeAll(players, skip) {
    const groups = new Map();
    players.forEach((pl) => { const k = nodeKey(...pl.pos); (groups.get(k) || groups.set(k, []).get(k)).push(pl); });
    groups.forEach((list) => list.forEach((pl, i) => {
      const t = tokens.get(pl.id);
      if (!t || t.anim || pl.id === skip) return;
      const [x, y, z] = spot(...pl.pos);
      const off = list.length > 1 ? (i - (list.length - 1) / 2) * (roomAt(...pl.pos) ? 0.6 : 0.3) : 0;
      t.holder.position.set(x + off, y - 0.02, z + off * 0.4);
      t.holder.scale.setScalar(list.length > 1 ? 0.72 : 1);
      t.pos = pl.pos;
    }));
  }
  // Punto de la pantalla sobre la cabeza de una ficha (para los bocadillos del chat)
  const head = new THREE.Vector3();
  function tokenScreen(playerId) {
    const t = tokens.get(playerId);
    if (!t) return null;
    t.holder.getWorldPosition(head);
    head.y += 1.5 * t.holder.scale.y;
    head.project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + ((head.x + 1) / 2) * r.width, y: r.top + ((1 - head.y) / 2) * r.height, on: head.z < 1 && Math.abs(head.x) < 1.1 && Math.abs(head.y) < 1.1 };
  }
  function setTurn(playerId) {
    tokens.forEach((t, id) => { t.ring.material.opacity = id === playerId ? 0.9 : 0; });
  }
  // Avanza casilla a casilla con un pequeño salto
  function animateMove(playerId, path) {
    const t = tokens.get(playerId);
    if (!t || !path.length) return Promise.resolve();
    if (reduce) { const [x, y, z] = spot(...path.at(-1)); t.holder.position.set(x, y - 0.02, z); t.pos = path.at(-1); return Promise.resolve(); }
    // Pasos lógicos -> puntos visibles: las salas se cruzan por su puerta hasta el centro
    let at = t.pos ? nodeAt(...t.pos) : path[0];
    const pts3 = [];
    path.forEach((n) => { pts3.push(...waypoints(at, n)); at = n; });
    t.pos = path.at(-1);
    return new Promise((resolve) => {
      const pts = [[t.holder.position.x, t.holder.position.z, t.holder.position.y], ...pts3.map(([x, y, z]) => [x, z, y - 0.02])];
      t.holder.scale.setScalar(1);
      t.anim = { pts, k: 0, u: 0, done: resolve };
    });
  }
  function stepAnims(dt) {
    tokens.forEach((t) => {
      const a = t.anim;
      if (!a) return;
      a.u += dt / 0.2;
      while (a.u >= 1 && a.k < a.pts.length - 1) { a.u -= 1; a.k += 1; onStep?.(); }
      if (a.k >= a.pts.length - 1) {
        const [x, z, y] = a.pts.at(-1);
        t.holder.position.set(x, y, z);
        t.anim = null; a.done();
        return;
      }
      const [x0, z0, y0] = a.pts[a.k], [x1, z1, y1] = a.pts[a.k + 1];
      const u = a.u;
      t.holder.position.set(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * 0.22, z0 + (z1 - z0) * u);
      t.fig.rotation.y = Math.atan2(x1 - x0, z1 - z0);
    });
  }

  // ---------- Estado de las salas ----------
  const flips = [];
  function setRoom(id, status, monster, animate = true) {
    const card = cards.get(id);
    if (!card) return Promise.resolve();
    if (monster && card.monster !== monster) { card.monster = monster; card.front.material.map = tex(MONSTERS[monster].image); card.front.material.needsUpdate = true; }
    const was = card.status;
    card.status = status;
    if (status === 'cleared') card.badge.visible = false;
    if (status === 'hidden') { card.flip.rotation.set(0, 0, 0); card.flip.position.y = 0; card.g.visible = true; return Promise.resolve(); }
    if (!animate || reduce || was === status) {
      card.flip.rotation.z = status === 'hidden' ? 0 : Math.PI;
      card.g.visible = status !== 'cleared';
      return Promise.resolve();
    }
    return new Promise((resolve) => flips.push({ card, t: 0, from: was, to: status, done: resolve }));
  }
  function stepFlips(dt) {
    for (let i = flips.length - 1; i >= 0; i--) {
      const f = flips[i];
      f.t += dt / (f.to === 'cleared' && f.from !== 'hidden' ? 0.7 : 1.1);
      const t = Math.min(1, f.t);
      const { card } = f;
      if (f.from === 'hidden') {
        // se levanta, gira y vuelve a posarse
        card.flip.position.y = Math.sin(t * Math.PI) * 0.9;
        card.flip.rotation.z = THREE.MathUtils.smootherstep(t, 0.15, 0.85) * Math.PI;
      }
      if (f.to === 'cleared') {
        const k = f.from === 'hidden' ? THREE.MathUtils.smoothstep(t, 0.8, 1) : t;
        card.back.material.opacity = card.front.material.opacity = 1 - k;
      }
      if (t >= 1) {
        if (f.to === 'cleared') { card.g.visible = false; card.back.material.opacity = card.front.material.opacity = 1; }
        flips.splice(i, 1); f.done();
      }
    }
  }

  // ---------- Cámara ----------
  let fly = null;
  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.minDistance = 6;
  controls.maxDistance = 70;
  // Vista casi cenital: con muros alrededor de cada casilla, solo desde arriba se ven bien puertas y pasos
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = 0.38;
  controls.target.set(0, LIFT, 0);
  camera.position.set(0, LIFT + 42, 8);
  controls.update();
  // Zoom suave con la rueda: la rueda fija una distancia objetivo y la cámara se acerca poco a poco
  let zoomTo = null;
  controls._handleMouseWheel = (e) => {
    const d = zoomTo ?? camera.position.distanceTo(controls.target);
    zoomTo = THREE.MathUtils.clamp(d * Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0022), controls.minDistance, controls.maxDistance);
  };
  function stepZoom(dt) {
    if (zoomTo === null) return;
    const off = camera.position.clone().sub(controls.target);
    const d = off.length(), next = d + (zoomTo - d) * (1 - Math.exp(-dt * 9));
    camera.position.copy(controls.target).add(off.setLength(next));
    if (Math.abs(next - zoomTo) < 0.01) zoomTo = null;
  }
  // Vista libre: se puede inclinar y girar la cámara a voluntad; al salir vuelve casi a la vertical
  let free = false;
  function setFree(on) {
    free = on;
    controls.maxPolarAngle = on ? 1.4 : 0.38;
    controls.maxDistance = on ? 120 : 70;
    bounds = on ? cityBounds : boardBounds; // en vista libre se puede salir a recorrer la ciudad
    if (!on) {
      const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      sph.phi = Math.min(sph.phi, 0.3);
      const back = boardBounds.clampPoint(controls.target, new THREE.Vector3());
      sph.theta = 0;
      fly = { t: 0, fromT: controls.target.clone(), toT: back, fromP: camera.position.clone(), toP: back.clone().add(new THREE.Vector3().setFromSpherical(sph)) };
    }
  }
  const boardBounds = new THREE.Box3(new THREE.Vector3(-W / 2, LIFT, -H / 2), new THREE.Vector3(W / 2, LIFT, H / 2));
  const cityBounds = new THREE.Box3(new THREE.Vector3(-110, 0, -90), new THREE.Vector3(110, LIFT, 90));
  let bounds = boardBounds;
  controls.addEventListener('change', () => {
    const t = controls.target, c = bounds.clampPoint(t, new THREE.Vector3());
    const d = c.sub(t); t.add(d); camera.position.add(d);
  });
  function focus([r, c], dist = 16, reset = false) {
    const [x, z] = cellToXZ(r, c);
    const to = new THREE.Vector3(x, LIFT, z);
    const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    sph.radius = dist; sph.phi = reset ? 0.2 : Math.min(sph.phi, 0.22);
    if (reset) sph.theta = 0; // norte arriba, como al empezar
    fly = { t: 0, fromT: controls.target.clone(), toT: to, fromP: camera.position.clone(), toP: to.clone().add(new THREE.Vector3().setFromSpherical(sph)) };
    if (reduce) { fly.t = 1; }
  }
  function stepFly(dt) {
    if (!fly) return;
    fly.t = Math.min(1, fly.t + dt / 0.9);
    const k = THREE.MathUtils.smootherstep(fly.t, 0, 1);
    controls.target.lerpVectors(fly.fromT, fly.toT, k);
    camera.position.lerpVectors(fly.fromP, fly.toP, k);
    if (fly.t >= 1) { fly = null; zoomTo = null; }
  }

  // Portada: vuelo lento en círculo alrededor del complejo
  let intro = false, introT = 0;
  function setIntro(on) {
    intro = on;
    controls.enabled = !on;
    if (!on) { camera.position.set(0, LIFT + 42, 8); controls.target.set(0, LIFT, 0); controls.update(); }
  }

  // ---------- Selección de casilla ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(LIFT + 0.15));
  const hit = new THREE.Vector3();
  function cellAt(ev) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    const c = Math.round(hit.x + (W - 1) / 2), r = Math.round(hit.z + (H - 1) / 2);
    return r >= 0 && c >= 0 && r < H && c < W ? [r, c] : null;
  }
  let onPick = null, onHover = null, onStep = null, down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) { down = null; return; }
    down = null;
    const cell = cellAt(e);
    if (cell && onPick) onPick(cell, e.pointerType);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !onHover) return;
    const cell = cellAt(e);
    onHover(cell, cell ? reach.get(nodeKey(...cell)) : null);
  });

  // ---------- Bucle ----------
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: small ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.45, 0.88);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    const dpr = Math.min(devicePixelRatio, small ? 1.5 : 2);
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr); composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h; camera.fov = w / h < 0.8 ? 58 : 42; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  const clock = new THREE.Clock();
  let running = true, elapsed = 0;
  function frame() {
    if (!running) return;
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.05), dtA = Math.min(raw, 0.25); // las animaciones de juego no se alargan si el equipo va lento
    elapsed += dt;
    if (!reduce) city.update(small ? dt * 0.6 : dt);
    stepAnims(dtA); stepFlips(dtA); stepFly(dtA); stepZoom(dtA);
    stepGoal(elapsed);
    hl.material.opacity = 0.78 + Math.sin(elapsed * 4) * 0.22; // el marco late suavemente
    hlGlow.material.opacity = 0.75 + Math.sin(elapsed * 4) * 0.25;
    hlCurtain.material.opacity = 0.55 + Math.sin(elapsed * 4) * 0.2;
    tokens.forEach((t) => { if (t.ring.material.opacity > 0) t.ring.scale.setScalar(1 + Math.sin(elapsed * 4) * 0.06); });
    if (intro) {
      introT += reduce ? 0 : dt * 0.05;
      camera.position.set(Math.sin(introT) * 46, LIFT + 26, Math.cos(introT) * 40);
      camera.lookAt(0, LIFT, 0);
    } else controls.update();
    composer.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    debugCamera: (pos, look) => { controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI / 2; camera.position.set(...pos); controls.target.set(...look); controls.update(); },
    setPlayers, placeAll, setTurn, tokenScreen, animateMove, setRoom, setReachable, showPath, focus, setIntro, resize,
    onPick: (fn) => { onPick = fn; }, onHover: (fn) => { onHover = fn; }, onStep: (fn) => { onStep = fn; }, setDropped, setFree, setGoalHot: (on) => { goalHot = !!on; goal.visible = goalHot; }, // la salida solo aparece cuando alguien tiene el botín
    pause: () => { running = false; }, resume: () => { if (!running) { running = true; clock.getDelta(); requestAnimationFrame(frame); } },
  };
}
