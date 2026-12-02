// Fichas de los tres operativos: un peón de metal de juego de mesa, vestido con los rasgos de cada personaje.
//  · Runner: casco con visor azul y aletas, bufanda al viento y una hoja cruzada a la espalda.
//  · Hacker: capucha abierta, visor verde, cables por el cuerpo y una pantalla holográfica flotando delante.
//  · Ex-Op: gabardina morada con cuello alzado, pelo de punta, gafas ámbar y dos pistolas a la cadera.
// Origen en la base, mirando hacia +z. Altura sin escalar: ~0.95.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lathe = (pts, seg = 40, start = 0, len = Math.PI * 2) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg, start, len);

// Perfil del peón (radio, altura)
const PAWN = [[0, 0.08], [0.22, 0.08], [0.22, 0.12], [0.16, 0.16], [0.125, 0.26], [0.1, 0.44], [0.095, 0.52], [0.15, 0.56], [0.15, 0.59], [0.08, 0.62], [0, 0.62]];
const HEAD_Y = 0.74, HEAD_R = 0.135;

function kit({ color, metal, shadows }) {
  const mats = {
    metal: new THREE.MeshStandardMaterial({ color: metal, roughness: 0.28, metalness: 0.85 }),
    dark: new THREE.MeshStandardMaterial({ color: metal.clone().multiplyScalar(0.45), roughness: 0.4, metalness: 0.7 }),
    tint: new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.5), roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }),
    glow: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: 1.6, toneMapped: false }),
  };
  const put = (parent, geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], sc) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    if (sc) m.scale.set(...sc);
    m.castShadow = shadows;
    m.receiveShadow = shadows;
    parent.add(m);
    return m;
  };
  return { ...mats, put };
}

function pawn(g, k, headMat) {
  k.put(g, new THREE.CylinderGeometry(0.33, 0.36, 0.06, 56), k.dark, [0, 0.03, 0]);
  k.put(g, new THREE.TorusGeometry(0.345, 0.012, 8, 80), k.glow, [0, 0.062, 0], [Math.PI / 2, 0, 0]);
  k.put(g, lathe(PAWN), k.metal);
  k.put(g, new THREE.SphereGeometry(HEAD_R, 32, 24), headMat ?? k.metal, [0, HEAD_Y, 0]);
}

// Banda de visor que rodea la parte delantera de la cabeza (centrada en +z)
function visor(g, k, mat, y, r = HEAD_R + 0.008, arc = 2.3, h = 0.035) {
  k.put(g, new THREE.CylinderGeometry(r, r, h, 32, 1, true, -arc / 2, arc), mat, [0, y, 0]);
}

function runner(o) {
  const g = new THREE.Group();
  const k = kit(o);
  pawn(g, k);
  // Visor azul y casco con cresta
  visor(g, k, k.glow, HEAD_Y + 0.01);
  k.put(g, new THREE.BoxGeometry(0.03, 0.05, 0.26), k.dark, [0, HEAD_Y + 0.125, -0.02]);
  // Aletas hacia atrás
  [1, -1].forEach((s) => k.put(g, new THREE.ConeGeometry(0.026, 0.3, 8), k.glow, [0.09 * s, HEAD_Y + 0.08, -0.12], [-1.15, 0, -0.35 * s]));
  // Bufanda al viento
  const path = new THREE.CatmullRomCurve3([V(0.02, 0.6, -0.12), V(-0.06, 0.64, -0.22), V(-0.18, 0.6, -0.34), V(-0.24, 0.66, -0.48), V(-0.36, 0.62, -0.58)]);
  k.put(g, new THREE.TorusGeometry(0.13, 0.04, 10, 32), k.tint, [0, 0.6, 0], [Math.PI / 2, 0, 0]);
  k.put(g, new THREE.TubeGeometry(path, 48, 0.034, 10), k.tint);
  k.put(g, new THREE.TubeGeometry(path, 48, 0.009, 6), k.glow, [0, 0.012, 0]);
  // Hoja cruzada a la espalda
  const blade = new THREE.Group();
  blade.position.set(0.02, 0.5, -0.17);
  blade.rotation.set(-0.15, 0, -0.7);
  k.put(blade, new THREE.BoxGeometry(0.04, 0.14, 0.04), k.dark, [0, 0.42, 0]);
  k.put(blade, new THREE.BoxGeometry(0.13, 0.025, 0.05), k.dark, [0, 0.34, 0]);
  k.put(blade, new THREE.BoxGeometry(0.045, 0.66, 0.014), k.metal, [0, -0.01, 0]);
  k.put(blade, new THREE.BoxGeometry(0.008, 0.64, 0.016), k.glow, [0.024, -0.01, 0]);
  g.add(blade);
  // Líneas de energía en el cuerpo
  [0.05, -0.05].forEach((x) => k.put(g, new THREE.BoxGeometry(0.01, 0.22, 0.01), k.glow, [x, 0.36, 0.112], [-0.11, 0, 0]));
  return g;
}

function hacker(o) {
  const g = new THREE.Group();
  const k = kit(o);
  pawn(g, k, k.dark);
  // Capucha abierta por delante, con pico, y cuello de la chaqueta
  k.put(g, new THREE.SphereGeometry(HEAD_R + 0.03, 32, 24, Math.PI * 0.72, Math.PI * 1.56), k.tint, [0, HEAD_Y + 0.01, -0.005], [0, 0, 0], [1, 1.08, 1.05]);
  k.put(g, new THREE.ConeGeometry(0.07, 0.17, 14), k.tint, [0, HEAD_Y + 0.07, -0.16], [-1.2, 0, 0]);
  k.put(g, lathe([[0.17, 0.5], [0.2, 0.58], [0.16, 0.66]], 32), k.tint);
  // Visor
  visor(g, k, k.glow, HEAD_Y, HEAD_R + 0.004, 1.6, 0.032);
  // Cables enroscados en el cuerpo
  [[0.34, 0.6], [0.24, -0.5]].forEach(([y, tilt]) => k.put(g, new THREE.TorusGeometry(0.125, 0.009, 6, 40), k.glow, [0, y, 0], [Math.PI / 2 + tilt * 0.4, tilt * 0.2, 0]));
  // Pantalla holográfica flotando delante, con su marco y líneas de código
  const holo = new THREE.Group();
  holo.position.set(0, 0.5, 0.32);
  holo.rotation.x = -0.25;
  const screen = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: o.color, emissiveIntensity: 0.7, transparent: true, opacity: 0.4, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
  k.put(holo, new THREE.PlaneGeometry(0.36, 0.22), screen);
  [[0, 0.11, 0.36, 0.008], [0, -0.11, 0.36, 0.008], [0.18, 0, 0.008, 0.22], [-0.18, 0, 0.008, 0.22]].forEach(([x, y, w, h]) => k.put(holo, new THREE.BoxGeometry(w, h, 0.008), k.glow, [x, y, 0]));
  [[-0.12, 0.05, 0.12], [-0.12, 0.01, 0.2], [-0.12, -0.03, 0.14]].forEach(([x, y, w]) => k.put(holo, new THREE.BoxGeometry(w, 0.012, 0.004), k.glow, [x + w / 2, y, 0.002]));
  g.add(holo);
  // Teclado bajo la pantalla
  k.put(g, new THREE.BoxGeometry(0.3, 0.02, 0.1), k.dark, [0, 0.3, 0.26], [0.35, 0, 0]);
  k.put(g, new THREE.BoxGeometry(0.26, 0.004, 0.07), k.glow, [0, 0.312, 0.262], [0.35, 0, 0]);
  return g;
}

function exop(o) {
  const g = new THREE.Group();
  const k = kit(o);
  const coat = new THREE.MeshStandardMaterial({ color: o.color.clone().multiplyScalar(0.7), roughness: 0.5, metalness: 0.25, side: THREE.DoubleSide });
  const amber = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: o.glasses, emissiveIntensity: 1.0, toneMapped: false });
  pawn(g, k);
  // Gabardina abierta por delante, con vuelo, y cuello alzado
  k.put(g, lathe([[0.27, 0.1], [0.2, 0.26], [0.15, 0.44], [0.17, 0.57]], 40, Math.PI * 0.18 + Math.PI / 2, Math.PI * 1.64), coat, [0, 0, 0], [0, -Math.PI / 2, 0]);
  k.put(g, new THREE.CylinderGeometry(0.15, 0.17, 0.1, 32, 1, true, Math.PI * 0.25 + Math.PI, Math.PI * 1.5), coat, [0, 0.63, 0]);
  [0.06, -0.06].forEach((x) => k.put(g, new THREE.BoxGeometry(0.012, 0.3, 0.012), k.glow, [x, 0.36, 0.115], [-0.12, 0, 0]));
  // Pelo de punta y gafas ámbar
  for (let i = 0; i < 7; i++) {
    const a = (i / 6 - 0.5) * 1.8;
    k.put(g, new THREE.ConeGeometry(0.03, 0.12, 6), k.dark, [Math.sin(a) * 0.09, HEAD_Y + 0.11, -0.03 + Math.cos(a) * 0.02], [-0.55, 0, -a * 0.5]);
  }
  visor(g, k, amber, HEAD_Y + 0.015, HEAD_R + 0.006, 1.5, 0.034);
  // Dos pistolas a la cadera, con la bocacha encendida
  [1, -1].forEach((s) => {
    const gun = new THREE.Group();
    gun.position.set(0.2 * s, 0.36, 0.07);
    gun.rotation.set(0.5, 0.35 * s, 0);
    k.put(gun, new THREE.BoxGeometry(0.07, 0.08, 0.24), k.dark, [0, 0, 0.04]);
    k.put(gun, new THREE.BoxGeometry(0.045, 0.1, 0.05), k.dark, [0, -0.07, -0.04], [0.3, 0, 0]);
    k.put(gun, new THREE.BoxGeometry(0.02, 0.006, 0.2), k.glow, [0, 0.043, 0.04]);
    k.put(gun, new THREE.CylinderGeometry(0.022, 0.022, 0.02, 14), k.glow, [0, 0.005, 0.165], [Math.PI / 2, 0, 0]);
    g.add(gun);
  });
  return g;
}

const BUILDERS = { runner, hacker, exop };
export function buildOperative(kind, opts) { return BUILDERS[kind](opts); }
