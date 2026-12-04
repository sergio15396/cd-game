// Dibujo de los stickers: un casco de operativo con visor de neón que cambia de expresión, dentro de una
// placa de esquinas cortadas. Todo con los colores del tema (variables CSS), así que se ve igual en la
// rueda, en el chat y sobre las fichas del tablero.
import { STICKERS } from '../shared/stickers.js';

const ACCENT = {
  ok: '--color-hacker', jaja: '--color-l3', gg: '--color-cyan', que: '--color-focus',
  grr: '--color-l1', nooo: '--color-runner', ups: '--color-l5', teveo: '--color-exop',
};
// Rasgos de la cara de cada sticker (ojos y boca sobre el visor), en un lienzo de 120 × 120
const FACE = {
  ok: '<path d="M42 55l6-6 6 6M66 55l6-6 6 6"/><path d="M50 70q10 8 20 0"/>',
  jaja: '<path d="M42 47l9 5-9 5M78 47l-9 5 9 5"/><path d="M48 67h24q-2 12-12 12t-12-12z" class="fill"/>',
  gg: '<path d="M47 47v12M41 53h12M73 47v12M67 53h12"/><path d="M48 69q12 10 24 0"/>',
  que: '<circle cx="47" cy="53" r="5"/><circle cx="73" cy="53" r="5"/><circle cx="60" cy="73" r="5"/>',
  grr: '<path d="M39 45l14 6M81 45l-14 6"/><path d="M44 56h8M68 56h8"/><path d="M46 74l5-4 5 4 5-4 5 4 5-4 3 2"/>',
  nooo: '<path d="M41 50h12M67 50h12M47 50v8M73 50v8"/><path d="M47 62v8M73 62v8" class="tear"/><path d="M50 77q10-8 20 0"/>',
  ups: '<circle cx="47" cy="53" r="4"/><circle cx="73" cy="53" r="4"/><path d="M52 73h16"/><path d="M95 24q7 11 0 16-7-5 0-16z" class="drop"/>',
  teveo: '<circle cx="47" cy="53" r="6"/><circle cx="73" cy="53" r="6"/><path d="M47 44v18M38 53h18M73 44v18M64 53h18" class="thin"/><path d="M52 73h16"/>',
};

export function stickerSvg(id, { size = 96, title = true } = {}) {
  const st = STICKERS.find((s) => s.id === id);
  if (!st) return '';
  return `<svg class="sticker" style="--st: var(${ACCENT[id]})" width="${size}" height="${size}" viewBox="0 0 120 120" role="img" aria-label="${st.label}">${title ? `<title>${st.label}</title>` : ''}
    <path class="sticker__plate" d="M22 6h76l16 16v76l-16 16H22L6 98V22z"/>
    <path class="sticker__helmet" d="M30 40q30-28 60 0v24q0 16-16 20H46q-16-4-16-20z"/>
    <rect class="sticker__visor" x="34" y="42" width="52" height="22" rx="7"/>
    <g class="sticker__face">${FACE[id]}</g>
    <text class="sticker__label" x="60" y="106">${st.label}</text>
  </svg>`;
}
