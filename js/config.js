// Dirección del servidor de partidas (Cloudflare Worker).
// - Publicado en Cloudflare, el propio Worker sirve el juego: el servidor está en la misma dirección.
// - En GitHub Pages (u otro alojamiento estático), pon en DEPLOYED la dirección del Worker.
// - En desarrollo, `npm run dev` levanta juego y servidor en http://127.0.0.1:8787.
// - Siempre se puede forzar con ?server=https://… en la dirección de la página.
const DEPLOYED = 'https://cd-game-server.cyberdungeons.workers.dev';
const params = new URLSearchParams(location.search);
const staticHost = location.hostname.endsWith('github.io') || location.port === '8124';
export const SERVER_URL = params.get('server') || (staticHost ? (location.port === '8124' ? `http://${location.hostname}:8787` : DEPLOYED) : location.origin);
