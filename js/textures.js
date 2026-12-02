// Texturas procedurales del complejo, dibujadas en canvas (sin archivos ni servicios externos).
// Van en escala de grises: el color real lo pone el material (tokens CSS) al multiplicar.
import * as THREE from 'three';

function canvasTex(size, draw, { repeat = true, color = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const grey = (v) => `rgb(${v},${v},${v})`;

// Pared: acero acanalado en vertical con pistas de circuito, nada que ver con la baldosa del suelo
export const wallSide = () => canvasTex(256, (g, s) => {
  g.fillStyle = grey(140); g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x += 16) {                                       // estrías verticales
    g.fillStyle = grey(165); g.fillRect(x, 0, 6, s);
    g.fillStyle = grey(110); g.fillRect(x + 12, 0, 4, s);
  }
  g.fillStyle = grey(85); g.fillRect(0, s * 0.88, s, s * 0.12);            // zócalo
  g.fillStyle = grey(60); g.fillRect(0, s * 0.875, s, 3);
  g.fillStyle = grey(70); g.fillRect(0, 0, s, 10);                        // remate superior
  g.strokeStyle = grey(210); g.lineWidth = 3;                             // pistas de circuito
  g.beginPath(); g.moveTo(0, s * 0.42); g.lineTo(s * 0.35, s * 0.42); g.lineTo(s * 0.45, s * 0.55); g.lineTo(s, s * 0.55); g.stroke();
  g.beginPath(); g.moveTo(s * 0.62, s * 0.55); g.lineTo(s * 0.7, s * 0.68); g.lineTo(s * 0.95, s * 0.68); g.stroke();
  [[s * 0.35, s * 0.42], [s * 0.95, s * 0.68]].forEach(([x, y]) => { g.fillStyle = grey(220); g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); });
});

// Línea luminosa en el remate superior de cada pared: dibuja el contorno del laberinto
export const wallGlow = () => canvasTex(256, (g, s) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#fff'; g.fillRect(0, 3, s, 3);
  g.fillStyle = '#444'; g.fillRect(0, s * 0.42 - 1, s * 0.35, 3);
});

// Techo de los muros: malla hexagonal oscura, como la cubierta de un piso superior
export const wallTop = () => canvasTex(256, (g, s) => {
  g.fillStyle = grey(95); g.fillRect(0, 0, s, s);
  const r = 16, hgt = Math.sqrt(3) * r;
  g.strokeStyle = grey(150); g.lineWidth = 2;
  for (let row = -1; row * hgt < s + hgt; row++) {
    for (let col = -1; col * r * 3 < s + r * 3; col++) {
      const cx = col * r * 3 + (row % 2 ? r * 1.5 : 0), cy = row * hgt / 2 * 1;
      g.beginPath();
      for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k; g[k ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy * 2 + r * Math.sin(a)); }
      g.closePath(); g.stroke();
    }
  }
});

// Baldosa de suelo: borde biselado y rejilla central
export const floorTile = () => canvasTex(256, (g, s) => {
  g.fillStyle = grey(205); g.fillRect(0, 0, s, s);
  for (let i = 0; i < 1800; i++) { g.fillStyle = grey(190 + Math.random() * 30); g.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
  g.strokeStyle = grey(140); g.lineWidth = 8; g.strokeRect(4, 4, s - 8, s - 8);
  g.strokeStyle = grey(240); g.lineWidth = 2; g.strokeRect(12, 12, s - 24, s - 24);
  g.fillStyle = grey(165);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) g.fillRect(s * 0.3 + x * s * 0.09, s * 0.3 + y * s * 0.09, s * 0.05, s * 0.05);
});

// Suelo exterior: rejilla tenue que se pierde en la niebla
export const groundGrid = () => canvasTex(256, (g, s) => {
  g.fillStyle = grey(40); g.fillRect(0, 0, s, s);
  g.strokeStyle = grey(85); g.lineWidth = 2; g.strokeRect(0, 0, s, s);
  g.strokeStyle = grey(55); g.lineWidth = 1;
  g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
});

// Fondo: degradado vertical del color de la página hacia un rojo muy oscuro en el horizonte
export function skyTexture(top, horizon) {
  return canvasTex(512, (g, s) => {
    const grad = g.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, `#${top.getHexString(THREE.SRGBColorSpace)}`);
    grad.addColorStop(0.62, `#${horizon.getHexString(THREE.SRGBColorSpace)}`);
    grad.addColorStop(1, `#${top.getHexString(THREE.SRGBColorSpace)}`);
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
  }, { repeat: false });
}
