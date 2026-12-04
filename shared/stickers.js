// Stickers del chat: el servidor solo acepta estos identificadores; el dibujo vive en js/stickers.js.
// El orden es el de la rueda, empezando arriba y en el sentido de las agujas del reloj.
export const STICKERS = [
  { id: 'ok', label: 'OK' },
  { id: 'jaja', label: 'JAJAJA' },
  { id: 'gg', label: 'GG' },
  { id: 'que', label: '¿¡QUÉ!?' },
  { id: 'grr', label: 'GRRR' },
  { id: 'nooo', label: 'NOOO' },
  { id: 'ups', label: 'UPS' },
  { id: 'teveo', label: 'TE VEO' },
];
export const STICKER_IDS = STICKERS.map((s) => s.id);
export const CHAT_MAX = 140;
