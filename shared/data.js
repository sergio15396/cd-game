// Datos del juego, idénticos al original: operativos, los 24 monstruos con la tirada que piden a cada
// operativo y los mazos de tesoro de cada nivel (una carta por sala de ese nivel).

export const CHARACTERS = {
  runner: {
    id: 'runner', name: 'Runner', movement: 5, goal: 40000,
    ability: 'Con 10.000 créditos gana +1 permanente a todas sus tiradas de combate.',
    desc: 'Equilibrio y progresión constante: cuanto más rico, más fuerte.',
    pros: '+1 a todas sus tiradas al llegar a 10.000', cons: 'El objetivo más alto: 40.000',
    prosShort: '+1 al combate desde 10.000', consShort: 'El objetivo más alto',
  },
  hacker: {
    id: 'hacker', name: 'Hacker', movement: 5, goal: 32000,
    ability: 'Tirada objetivo más baja ante los monstruos de nivel 5 y 6, ya ajustada en la carta.',
    desc: 'Brilla en los niveles 5 y 6: tumba antes que nadie a los enemigos más poderosos.',
    pros: 'Monstruos de nivel 5 y 6 más débiles', cons: 'Sin ventaja por debajo del nivel 5',
    prosShort: 'Fuerte en niveles 5 y 6', consShort: 'Flojo en niveles bajos',
  },
  exop: {
    id: 'exop', name: 'Ex-Op', movement: 4, goal: 24000,
    ability: 'Sus enemigos son bastante más duros, a cambio del objetivo más bajo.',
    desc: 'Veterano militar con poco movimiento. Para jugadores confiados.',
    pros: 'El objetivo más bajo: 24.000', cons: 'Una casilla menos y monstruos más duros',
    prosShort: 'El objetivo más bajo', consShort: 'Lento y enemigos duros',
  },
};
export const CHARACTER_IDS = ['runner', 'hacker', 'exop'];
export const RUNNER_THRESHOLD = 10000;

// [id, nombre, nivel, runner, hacker, exop]
const M = [
  ['M1', 'Protocol', 1, 3, 3, 4], ['M2', 'Thrynn', 1, 3, 3, 3], ['M3', 'Aegis', 1, 4, 4, 5], ['M4', 'Scrappy', 1, 3, 4, 5],
  ['M5', 'Kharlo', 2, 4, 4, 6], ['M6', 'Krysal', 2, 5, 5, 6], ['M7', 'Stalker', 2, 4, 4, 4], ['M8', 'Zyphor', 2, 5, 4, 5],
  ['M9', 'Quorin', 3, 6, 6, 6], ['M10', 'Raxors', 3, 6, 7, 7], ['M11', 'Trevon', 3, 7, 7, 7], ['M12', 'Vortex', 3, 7, 6, 8],
  ['M13', 'Bastion', 4, 8, 8, 9], ['M14', 'Century', 4, 9, 9, 10], ['M15', 'Oracle', 4, 9, 10, 10], ['M16', 'Reaver', 4, 8, 8, 8],
  ['M17', 'Prophet', 5, 10, 9, 12], ['M18', 'Scourge', 5, 11, 10, 13], ['M19', 'Velarius', 5, 12, 11, 14], ['M20', 'Zarvok', 5, 11, 10, 13],
  ['M21', 'Azazel', 6, 13, 12, 15], ['M22', 'Dravok', 6, 15, 14, 20], ['M23', 'Evil-Hacker', 6, 12, 12, 15], ['M24', 'Marauder', 6, 14, 13, 16],
];
export const MONSTERS = Object.fromEntries(M.map(([id, name, level, runner, hacker, exop]) => [id, {
  id, name, level, need: { runner, hacker, exop },
  image: `img/cartas/n${level}-${name.toLowerCase()}.webp`,
}]));
export const monstersOfLevel = (level) => Object.values(MONSTERS).filter((m) => m.level === level);
export const cardBack = (level, common = false) => (common ? 'img/cartas/comun-back.webp' : `img/cartas/n${level}-back.webp`);

// Mazos de tesoro por nivel: c = créditos, b = bonificador de combate
const pool = (spec) => spec.flatMap(([kind, value, n]) => Array.from({ length: n }, () => (kind === 'c' ? { type: 'credits', amount: value } : { type: 'combat', modifier: value })));
export const TREASURES = {
  1: pool([['c', 250, 2], ['c', 500, 2], ['c', 750, 2], ['c', 1000, 2], ['b', 1, 1]]),
  2: pool([['c', 750, 2], ['c', 1000, 2], ['c', 1500, 2], ['c', 2000, 2], ['b', 1, 1]]),
  3: pool([['c', 1000, 4], ['c', 1500, 4], ['c', 2000, 4], ['c', 3000, 2], ['b', 1, 2]]),
  4: pool([['c', 2000, 4], ['c', 2500, 5], ['c', 3000, 5], ['c', 4000, 2], ['b', 1, 1], ['b', 2, 1]]),
  5: pool([['c', 3000, 5], ['c', 3500, 4], ['c', 4000, 5], ['b', 1, 1], ['b', 2, 1]]),
  6: pool([['c', 4000, 4], ['c', 5000, 5], ['c', 6000, 2], ['b', 2, 1]]),
};

// Penalización tras perder contra un monstruo (1 dado): 1-3 grave (10 %), 4-5 leve (5 %), 6 sin efecto
export const penaltyFor = (die) => (die <= 3 ? { kind: 'grave', pct: 0.10 } : die <= 5 ? { kind: 'leve', pct: 0.05 } : { kind: 'ninguna', pct: 0 });
export const PVP_STEAL = 0.25;
