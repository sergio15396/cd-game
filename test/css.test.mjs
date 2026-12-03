// Comprueba que las hojas de estilo empiezan por sus @import: cualquier texto suelto antes de ellos
// (por ejemplo, una línea fuera de un comentario) hace que el navegador los ignore y la página pierde
// colores y tipografías.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../css/game.css', import.meta.url), 'utf8');
const body = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
assert.ok(body.startsWith('@import url("tokens.css");'), 'css/game.css debe empezar por sus @import');
assert.equal((css.match(/\/\*/g) || []).length, (css.match(/\*\//g) || []).length, 'comentarios sin cerrar en css/game.css');
console.log('ok hojas de estilo');
