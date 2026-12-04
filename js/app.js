// Interfaz del juego: portada, sala, partida y ventanas de combate. Recibe estados de la partida
// (local o del servidor), anima lo que ha pasado y dibuja el resultado. Nunca decide reglas: solo envía
// la acción que el jugador pide y espera la respuesta.
import { createBoard, webglOk } from './board3d.js';
import { LocalGame, OnlineGame, createRoom } from './transport.js';
import { reachable, ROOM_BY_ID, fmt, ambushWait, nodeAt } from '../shared/rules.js';
import { CHARACTERS, CHARACTER_IDS, MONSTERS, cardBack } from '../shared/data.js';
import { initAudio, sfx, setIntense, playEnding, audioDebug } from './audio.js';
import { STICKERS } from '../shared/stickers.js';
import { stickerSvg } from './stickers.js';

const $ = (s) => document.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = matchMedia('(max-width: 40rem)').matches;
const art = (char) => `img/operativos/${char}.webp`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, reduceMotion ? 0 : ms));

initAudio(document.querySelector('.sound'));

// ---------- Escenario 3D ----------
let board = null;
if (webglOk()) {
  board = createBoard($('#stage'), { small, reduce: reduceMotion });
  board.setIntro(true);
  board.onStep(() => sfx('step'));
} else document.body.classList.add('no-3d');

// ---------- Pantallas ----------
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => { s.hidden = s.id !== id; });
  document.body.dataset.screen = id;
  $('#leaveBtn').hidden = id === 'scr-title';
}
function toast(text, kind = '') {
  const el = document.createElement('p');
  el.className = `toast ${kind}`;
  el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3600);
}

let game = null;         // transporte activo
let mode = null;         // 'local' | 'online'
let view = null;         // último estado recibido
let lobby = null;        // último estado de la sala en línea

// ---------- Portada ----------
const nameInput = $('#playerName');
try { nameInput.value = localStorage.getItem('cd-name') || ''; } catch { /* sin almacenamiento */ }
const titleError = (t) => { $('#titleError').textContent = t || ''; };
const askName = () => {
  const name = nameInput.value.trim();
  if (!name) { titleError('Escribe tu nombre de operativo.'); nameInput.focus(); return null; }
  try { localStorage.setItem('cd-name', name); } catch { /* sin almacenamiento */ }
  return name;
};
$('#nameForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = askName(); if (!name) return;
  titleError();
  const btn = e.submitter || $('[data-mode="create"]');
  btn.disabled = true;
  try { const code = await createRoom(); goOnline(code, name); }
  catch { titleError('No hay conexión con el servidor de partidas. Prueba la partida local.'); }
  finally { btn.disabled = false; }
});
$('[data-mode="join"]').addEventListener('click', () => { const box = $('#joinBox'); box.hidden = !box.hidden; if (!box.hidden) $('#joinCode').focus(); });
$('#joinBtn').addEventListener('click', () => {
  const name = askName(); if (!name) return;
  const code = $('#joinCode').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) { titleError('El código tiene seis letras o números.'); return; }
  goOnline(code, name);
});
$('#joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#joinBtn').click(); } });
$('[data-mode="local"]').addEventListener('click', () => { titleError(); goLocal(nameInput.value.trim()); });
$('#leaveBtn').addEventListener('click', () => {
  if (view?.phase === 'playing' && !confirm('¿Salir de la partida?')) return;
  game?.close();
  try { localStorage.removeItem('cd-room'); } catch { /* sin almacenamiento */ }
  location.href = './';
});

// Volver a una partida en línea tras recargar
try {
  const saved = JSON.parse(localStorage.getItem('cd-room') || 'null');
  if (saved?.code && saved?.name) {
    const p = document.createElement('p');
    p.className = 'title__local';
    p.innerHTML = `Tienes una sala abierta. <button type="button" class="textlink">Volver a ${esc(saved.code)}</button>`;
    p.querySelector('button').addEventListener('click', () => goOnline(saved.code, saved.name));
    $('#nameForm').append(p);
  }
} catch { /* sin almacenamiento */ }

// ---------- Sala ----------
const picksEl = $('#picks'), seatsEl = $('#seats'), startBtn = $('#startBtn'), hint = $('#lobbyHint');
function pickCard(char, { taken, mine, clickable }) {
  const c = CHARACTERS[char];
  const el = document.createElement(clickable ? 'button' : 'div');
  if (clickable) { el.type = 'button'; el.setAttribute('role', 'radio'); el.setAttribute('aria-checked', String(!!mine)); el.disabled = !!taken && !mine; }
  el.className = `pick pick--${char}${mine ? ' is-mine' : ''}${taken && !mine ? ' is-taken' : ''}`;
  el.innerHTML = `<img src="${art(char)}" alt="" width="400" height="600"><span class="pick__name">${c.name}</span>
    <span class="pick__stats"><span>${c.movement} casillas</span><span>${fmt(c.goal)} créditos</span></span>
    <span class="pick__traits"><span class="pick__pro"><span aria-hidden="true">+</span> <span class="t-long">${c.pros}</span><span class="t-short">${c.prosShort}</span></span><span class="pick__con"><span aria-hidden="true">−</span> <span class="t-long">${c.cons}</span><span class="t-short">${c.consShort}</span></span></span>
    <span class="pick__by">${taken ? esc(taken) : 'Libre'}</span>`;
  return el;
}

// Partida local: de uno a tres asientos en el mismo dispositivo
let seats = [], activeSeat = 0;
function goLocal(firstName) {
  mode = 'local';
  seats = [{ name: firstName || 'Jugador 1', char: 'runner' }]; activeSeat = 0;
  show('scr-lobby');
  $('#lobby-h').textContent = 'Partida local';
  $('#roomCodeBox').hidden = true;
  renderLocalLobby();
}
function renderLocalLobby() {
  activeSeat = Math.min(activeSeat, seats.length - 1);
  picksEl.replaceChildren(...CHARACTER_IDS.map((ch) => {
    const owner = seats.findIndex((s) => s.char === ch);
    const el = pickCard(ch, { taken: seats[owner]?.name, mine: owner === activeSeat, clickable: true });
    el.disabled = false; // en local, pulsar una carta ocupada intercambia los personajes
    el.addEventListener('click', () => {
      const seat = seats[activeSeat];
      if (owner >= 0 && owner !== activeSeat) seats[owner].char = seat.char;
      seat.char = ch; sfx('select'); renderLocalLobby();
    });
    return el;
  }));
  seatsEl.replaceChildren(...seats.map((seat, i) => {
    const row = document.createElement('div');
    row.className = `seat${seats.length > 1 && i === activeSeat ? ' is-active' : ''}`;
    row.addEventListener('focusin', () => { if (activeSeat !== i) { activeSeat = i; picksEl.querySelectorAll('.pick').forEach((el, k) => { const mine = seats[i].char === CHARACTER_IDS[k]; el.classList.toggle('is-mine', mine); el.setAttribute('aria-checked', String(mine)); }); seatsEl.querySelectorAll('.seat').forEach((r, k) => r.classList.toggle('is-active', k === i)); } });
    row.innerHTML = `<span class="seat__dot seat__dot--${seat.char}" aria-hidden="true"></span><label class="field seat__name"><span class="visually-hidden">Nombre del jugador ${i + 1}</span><input class="field__input" maxlength="18" value="${esc(seat.name)}"></label>
      <div class="seat__chars" role="radiogroup" aria-label="Operativo del jugador ${i + 1}">${CHARACTER_IDS.map((ch) => `<button type="button" role="radio" class="chip chip--${ch}" data-char="${ch}" aria-checked="${seat.char === ch}" ${seats.some((s, k) => k !== i && s.char === ch) ? 'disabled' : ''}>${CHARACTERS[ch].name}</button>`).join('')}</div>
      ${i > 0 ? `<button type="button" class="icon-btn seat__remove" aria-label="Quitar jugador ${i + 1}">×</button>` : ''}`;
    row.querySelector('input').addEventListener('input', (e) => { seat.name = e.target.value; picksEl.querySelectorAll('.pick__by').forEach(() => {}); });
    row.querySelector('input').addEventListener('change', renderLocalLobby);
    row.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { seat.char = b.dataset.char; activeSeat = i; renderLocalLobby(); }));
    row.querySelector('.seat__remove')?.addEventListener('click', () => { seats.splice(i, 1); renderLocalLobby(); });
    return row;
  }));
  if (seats.length < 3) {
    const add = document.createElement('button');
    add.type = 'button'; add.className = 'btn btn--quiet seat__add'; add.textContent = 'Añadir jugador';
    add.addEventListener('click', () => { seats.push({ name: `Jugador ${seats.length + 1}`, char: CHARACTER_IDS.find((ch) => !seats.some((s) => s.char === ch)) }); activeSeat = seats.length - 1; renderLocalLobby(); });
    seatsEl.append(add);
  }
  startBtn.disabled = false;
  hint.textContent = 'Toca un operativo para dárselo al jugador marcado.';
}

// Partida en línea
function goOnline(code, name) {
  mode = 'online';
  game?.close();
  game = new OnlineGame(code, name);
  resetChat();
  try { localStorage.setItem('cd-room', JSON.stringify({ code: game.code, name })); } catch { /* sin almacenamiento */ }
  show('scr-lobby');
  $('#lobby-h').textContent = 'Elige operativo';
  $('#roomCodeBox').hidden = false;
  $('#roomCode').textContent = game.code;
  hint.textContent = 'Conectando…';
  game.on('lobby', (msg) => { lobby = msg; if (!view) renderOnlineLobby(); });
  game.on('state', onState);
  game.on('chat', onChat); game.on('chatlog', onChatLog);
  game.on('error', (e) => {
    if (e.fatal) { try { localStorage.removeItem('cd-room'); } catch { /* sin almacenamiento */ } show('scr-title'); titleError(e.message); return; }
    toast(e.message, 'toast--error');
  });
  game.on('status', ({ online }) => { document.body.classList.toggle('is-offline', !online); if (!online) toast('Conexión perdida. Reconectando…', 'toast--error'); });
}
$('#roomCode').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#roomCode').textContent); toast('Código copiado'); } catch { /* sin portapapeles */ }
});
function renderOnlineLobby() {
  const me = lobby.players.find((p) => p.id === game.me);
  picksEl.replaceChildren(...CHARACTER_IDS.map((ch) => {
    const owner = lobby.players.find((p) => p.char === ch);
    const el = pickCard(ch, { taken: owner?.name, mine: owner && owner.id === game.me, clickable: true });
    el.addEventListener('click', () => game.pick(ch));
    return el;
  }));
  seatsEl.replaceChildren(...lobby.players.map((p) => {
    const row = document.createElement('div');
    row.className = `seat seat--online${p.online ? '' : ' is-away'}`;
    row.innerHTML = `<span class="seat__dot seat__dot--${p.char || 'none'}"></span><span class="seat__label">${esc(p.name)}${p.id === game.me ? ' (tú)' : ''}${p.id === lobby.host ? ' · anfitrión' : ''}</span><span class="seat__char">${p.char ? CHARACTERS[p.char].name : 'Eligiendo…'}${p.online ? '' : ' · sin conexión'}</span>`;
    return row;
  }));
  const ready = lobby.players.length >= 2 && lobby.players.every((p) => p.char);
  const host = lobby.host === game.me;
  startBtn.disabled = !(host && ready);
  startBtn.hidden = !host;
  hint.textContent = !me?.char ? 'Elige tu operativo.' : lobby.players.length < 2 ? 'Comparte el código: hacen falta al menos dos jugadores.' : !ready ? 'Esperando a que todos elijan.' : host ? 'Todo listo.' : 'Esperando a que el anfitrión empiece.';
}
startBtn.addEventListener('click', () => {
  if (mode === 'local') {
    const used = new Set();
    const players = seats.map((s, i) => ({ id: `local-${i}`, name: s.name.trim() || `Jugador ${i + 1}`, char: s.char }));
    if (players.some((p) => used.has(p.char) || !used.add(p.char))) { hint.textContent = 'Cada jugador necesita un operativo distinto.'; return; }
    game = new LocalGame();
    game.on('state', onState);
    game.on('chat', onChat);
    resetChat();
    game.on('error', (e) => toast(e.message, 'toast--error'));
    game.start(players);
  } else game.startGame();
});

// ---------- Partida ----------
const actor = () => view?.players[view.turn];
const canAct = (id) => mode === 'local' || id === game?.me;
const nameOf = (id) => view.players.find((p) => p.id === id)?.name || '';
const charOf = (id) => view.players.find((p) => p.id === id)?.char;
let queue = Promise.resolve();
function onState(msg) { queue = queue.then(() => play(msg.view, msg.events || [])).catch((e) => console.error(e)); }

let started = false;
let openPlayer = null; // ficha de jugador desplegada en el panel
async function play(next, events) {
  const prev = view;
  view = next;
  if (!started) {
    started = true;
    show('scr-game');
    board?.setIntro(false);
    board?.setPlayers(view.players);
    syncRooms(false);
    board?.placeAll(view.players);
    const me = mode === 'online' ? view.players.find((p) => p.id === game.me) : actor();
    board?.focus((me || actor()).pos, small ? 26 : 21);
  }
  for (const e of events) {
    switch (e.type) {
      case 'move':
        board?.showPath(null); board?.setReachable(new Map());
        if (board) await board.animateMove(e.player, e.path);
        break;
      case 'retreat':
        if (board) await board.animateMove(e.player, [e.to]);
        break;
      case 'combat': openCombat(); break;
      case 'reveal': board?.setRoom(e.room, 'revealed', e.monster); break;
      case 'roll': await showRoll(e); break;
      case 'ambush': openAmbush(e); break;
      case 'pvp': openPvp(e); break;
      case 'tie': stamp($('#pvpStamp'), `Empate a ${e.value}`, 'safe'); await wait(1100); resetPvpDice(); $('#pvpStamp').textContent = ''; updatePvpButton(); break;
      case 'pvpResult': showPvpResult(e); break;
      case 'turn':
        closeModals();
        if (prev) { syncRooms(true); }
        if (prev && (mode === 'local' || e.player === game.me)) { sfx('turn'); board?.focus(view.players.find((p) => p.id === e.player).pos, small ? 20 : 16); }
        break;
      case 'win': playEnding(mode === 'local' || e.player === game.me ? 'victory' : 'defeat'); showVictory(e.player); break;
      case 'ambushBlocked': if (canAct(e.player)) toast(`${nameOf(e.target)} está a salvo de tus emboscadas ${e.left === 1 ? 'un turno más' : `${e.left} turnos más`}`); break;
      case 'lootReady': alertBanner(`<b class="who who--${charOf(e.player)}">${esc(nameOf(e.player))}</b> tiene el botín. Va hacia la salida del Main Hall`); sfx('alarm'); break;
      case 'lootLost': toast(`${nameOf(e.player)} ya no tiene el botín completo`); break;
      default: break;
    }
  }
  render();
}

// El tablero refleja el estado de cada sala; las que cambian se animan
function syncRooms(animate) {
  Object.entries(view.rooms).forEach(([id, room]) => { board?.setRoom(id, room.status, room.monster, animate); board?.setDropped(id, room.status === 'cleared' ? 0 : room.dropped); });
}

function alertBanner(html) {
  const el = $('#alert');
  el.innerHTML = html;
  el.hidden = false;
  fx(el, [{ opacity: 0, transform: 'translate(-50%, -12px) scale(.96)' }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.1 }, { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.85 }, { opacity: 0, transform: 'translate(-50%, -8px)' }], { duration: 4200 });
  clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 4200);
}

// Protección tras una emboscada: se ve desde el punto de vista de quien juega (el del turno en local)
function safeTag(p) {
  const me = mode === 'online' ? view.players.find((x) => x.id === game.me) : actor();
  if (!me || me.id === p.id) return '';
  const left = ambushWait(me, p);
  return left ? `<span class="tag tag--safe">A salvo de ti: ${left === 1 ? '1 turno' : `${left} turnos`}</span>` : '';
}

function render() {
  armed = null;
  if (!view) return;
  // Con alguien que ya tiene su botín, la música se intensifica y la salida se enciende
  const hot = view.phase === 'playing' && view.players.some((p) => p.credits >= CHARACTERS[p.char].goal);
  setIntense(hot);
  board?.setGoalHot(hot);
  const cur = actor();
  board?.placeAll(view.players);
  Object.entries(view.rooms).forEach(([id, room]) => board?.setDropped(id, room.status === 'cleared' ? 0 : room.dropped));
  board?.setTurn(view.phase === 'playing' ? cur.id : null);
  // Barra del turno
  const myTurn = view.phase === 'playing' && canAct(cur.id) && !view.pending;
  $('#turnName').innerHTML = `<span class="dot dot--${cur.char}"></span>${mode === 'online' && cur.id === game.me ? 'Tu turno' : `Turno de ${esc(cur.name)}`}`;
  $('#turnMoves').textContent = `${view.moves} de ${CHARACTERS[cur.char].movement} movimientos`;
  $('#endTurnBtn').disabled = !myTurn;
  // Casillas alcanzables
  board?.setReachable(myTurn ? reachable(view, cur.id) : new Map(), cur.char);
  // Jugadores
  $('#players').replaceChildren(...view.players.map((p) => {
    const goal = CHARACTERS[p.char].goal, ready = p.credits >= goal;
    const li = document.createElement('li');
    const open = openPlayer === p.id;
    li.className = `player player--${p.char}${p.id === cur.id ? ' is-turn' : ''}${open ? ' is-open' : ''}`;
    const c = CHARACTERS[p.char];
    // Ficha desplegable hacia la izquierda con lo que no cabe en la pestaña
    li.innerHTML = `<button type="button" class="player__toggle" aria-expanded="${open}" aria-label="Ficha de ${esc(p.name)}"></button>
      <div class="player__more" ${open ? '' : 'hidden'}>
        <p class="player__op">${c.name}</p>
        <p>${c.desc}</p>
        <p><strong>Habilidad.</strong> ${c.ability}</p>
      </div>
      <img class="player__art" src="${art(p.char)}" alt="" width="400" height="600">
      <span class="player__name">${esc(p.name)}${mode === 'online' && p.id === game.me ? ' (tú)' : ''}</span>
      <span class="player__credits num">${fmt(p.credits)} / ${fmt(goal)}</span>
      <span class="player__bar" style="--v:${Math.min(1, p.credits / goal).toFixed(3)}"></span>
      <span class="player__tags">${p.bonus ? `<span class="tag">+${p.bonus} al combate</span>` : ''}${p.skip ? '<span class="tag tag--warn">Pierde turno</span>' : ''}${ready ? '<span class="tag tag--gold">Botín listo: al Main Hall</span>' : ''}${p.online === false ? '<span class="tag tag--warn">Sin conexión</span>' : ''}${safeTag(p)}</span>`;
    li.querySelector('.player__toggle').addEventListener('click', () => { openPlayer = openPlayer === p.id ? null : p.id; sfx('select'); render(); });
    return li;
  }));
  // Registro
  $('#logList').replaceChildren(...view.log.slice(-40).map(logLine));
  $('#logList').scrollTop = 1e6;
}

// Registro con jerarquía: el color es el del operativo, los nombres en negrita, los monstruos en
// cursiva y las cifras destacadas; los cambios de turno, más discretos
const MONSTER_NAMES = Object.values(MONSTERS).map((m) => m.name).sort((a, b) => b.length - a.length);
const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function logLine(l) {
  const li = document.createElement('li');
  const who = view.players.find((p) => p.id === l.p);
  li.className = `log__line log__line--${l.k || 'info'}${who ? ` log__line--${who.char}` : ''}`;
  // Los nombres se apartan primero (pueden llevar espacios, cifras o signos) y se devuelven al final enteros
  let text = l.text;
  const names = [...view.players].sort((a, b) => b.name.length - a.name.length);
  names.forEach((p, i) => { text = text.split(p.name).join(String.fromCharCode(0xe000 + i)); }); // marcas sin cifras
  let html = esc(text);
  html = html.replace(new RegExp(`(${MONSTER_NAMES.map(reEsc).join('|')})`, 'g'), '<em>$1</em>');
  html = html.replace(/(\d{1,3}(?:\.\d{3})+|\d+)( créditos)?/g, (m0, n, c) => `<strong>${n}${c || ''}</strong>`);
  html = html.replace(/[\ue000-\ue00f]/g, (m0) => { const p = names[m0.charCodeAt(0) - 0xe000]; return `<b class="who who--${p.char}">${esc(p.name)}</b>`; });
  li.innerHTML = html;
  return li;
}

// ---------- Tablero ----------
// Con el dedo no hay «pasar por encima»: el primer toque enseña el camino y el segundo, en el mismo
// sitio, mueve la ficha. Con ratón basta un clic (el camino ya se ve al pasar).
let armed = null, armedHint = false;
board?.onPick((cell, kind) => {
  if (!view || view.phase !== 'playing' || view.pending) return;
  const cur = actor();
  if (!canAct(cur.id)) return;
  const to = nodeAt(...cell); // cualquier casilla de una sala es la sala entera
  const k = to[0] * 100 + to[1];
  const path = reachable(view, cur.id).get(k);
  if (!path) { armed = null; board.showPath(null); return; }
  if (kind !== 'mouse' && armed !== k) {
    armed = k;
    board.showPath(path, cur.char);
    sfx('select');
    if (!armedHint) { armedHint = true; toast('Toca otra vez para moverte'); }
    return;
  }
  armed = null;
  game.send({ type: 'move', player: cur.id, to });
});
board?.onHover((cell, path) => board.showPath(path || null, actor()?.char));
$('#endTurnBtn').addEventListener('click', () => { const cur = actor(); game.send({ type: 'endTurn', player: cur.id }); });
$('#centerBtn').addEventListener('click', () => {
  const me = mode === 'online' ? view?.players.find((p) => p.id === game.me) : actor();
  // Centrar también deshace los giros de la vista libre
  if ($('#freeBtn').getAttribute('aria-pressed') === 'true') { $('#freeBtn').setAttribute('aria-pressed', 'false'); $('#freeBtn').setAttribute('aria-label', 'Vista libre'); board?.setFree(false); }
  if (me) board?.focus(me.pos, small ? 20 : 16, true);
});
$('#freeBtn').addEventListener('click', () => {
  const on = $('#freeBtn').getAttribute('aria-pressed') !== 'true';
  $('#freeBtn').setAttribute('aria-pressed', String(on));
  $('#freeBtn').setAttribute('aria-label', on ? 'Volver a la vista cenital' : 'Vista libre');
  board?.setFree(on);
  toast(on ? 'Vista libre: arrastra con el botón derecho o con dos dedos para inclinar y girar' : 'Vista cenital');
});
$('#logToggle').addEventListener('click', () => {
  const open = $('#logBox').classList.toggle('is-open');
  $('#logToggle').setAttribute('aria-expanded', String(open));
  if (open) { setChat(false); requestAnimationFrame(() => { $('#logList').scrollTop = $('#logList').scrollHeight; }); } // siempre por lo último
});

// ---------- Chat y stickers ----------
// Los mensajes llegan del transporte (en línea, del servidor; en local, del propio dispositivo, firmados por
// quien tiene el turno). Cada uno sale en el panel de chat y, un momento, como bocadillo sobre la ficha.
const chatList = $('#chatList'), chatInput = $('#chatInput'), wheel = $('#wheel');
let chatOpen = false, unread = 0, lastSent = 0;
const chatAuthor = () => (mode === 'local' ? actor() : null);
function sendChat(payload) {
  const now = Date.now();
  if (now - lastSent < 700 || !game?.chat || !view) return; // el servidor tampoco acepta más de uno cada 0,7 s
  lastSent = now;
  game.chat(payload, chatAuthor());
}
function setUnread(n) { unread = n; $('#chatBadge').hidden = !n; $('#chatBadge').textContent = n > 9 ? '9+' : String(n); }
function setChat(open) {
  chatOpen = open;
  $('#chatPanel').hidden = !open;
  $('#chatToggle').setAttribute('aria-expanded', String(open));
  $('#logBox').classList.toggle('is-chat', open);
  if (open) {
    $('#logBox').classList.remove('is-open'); $('#logToggle').setAttribute('aria-expanded', 'false');
    setUnread(0);
    chatInput.placeholder = mode === 'local' && actor() ? `Escribe como ${actor().name}` : 'Escribe y pulsa Enter';
    requestAnimationFrame(() => { chatList.scrollTop = chatList.scrollHeight; }); // siempre por lo último
  }
}
function resetChat() { chatList.replaceChildren(); setUnread(0); setChat(false); }
function chatLine(m) {
  const li = document.createElement('li');
  li.className = `chat__line chat__line--${m.char || 'none'}${m.sticker ? ' chat__line--sticker' : ''}`;
  const time = new Date(m.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  li.innerHTML = `<span class="chat__who">${esc(m.name)}</span> <time class="chat__time" datetime="${new Date(m.at).toISOString()}">${time}</time>`;
  if (m.sticker) li.insertAdjacentHTML('beforeend', stickerSvg(m.sticker, { size: 40 }));
  else { const t = document.createElement('p'); t.className = 'chat__text'; t.textContent = m.text; li.append(t); }
  chatList.append(li);
  while (chatList.children.length > 60) chatList.firstElementChild.remove();
  chatList.scrollTop = chatList.scrollHeight;
}
function onChatLog({ list }) { chatList.replaceChildren(); (list || []).forEach(chatLine); }
function onChat({ msg }) {
  chatLine(msg);
  bubble(msg);
  if (msg.sticker) sfx('select');
  if (!chatOpen && msg.from !== game?.me && mode === 'online') setUnread(unread + 1);
}
// Bocadillo sobre la ficha de quien habla: sigue a la ficha aunque se mueva la cámara
const bubbles = new Map();
function bubble(m) {
  if (!board || !view?.players.some((p) => p.id === m.from)) return;
  bubbles.get(m.from)?.el.remove();
  const el = document.createElement('div');
  el.className = `bubble bubble--${m.char || 'none'}${m.sticker ? ' bubble--sticker' : ''}`;
  el.setAttribute('aria-hidden', 'true');
  if (m.sticker) el.innerHTML = stickerSvg(m.sticker, { size: small ? 52 : 68, title: false });
  else el.textContent = m.text.length > 70 ? `${m.text.slice(0, 68)}…` : m.text;
  $('#scr-game').append(el);
  const b = { el, until: performance.now() + (m.sticker ? 2600 : 3800) };
  bubbles.set(m.from, b);
  const follow = (now) => {
    if (bubbles.get(m.from) !== b) return;
    if (now > b.until) { el.classList.add('is-gone'); setTimeout(() => el.remove(), 300); bubbles.delete(m.from); return; }
    const pos = board.tokenScreen(m.from);
    el.hidden = !pos?.on;
    if (pos) el.style.translate = `${Math.round(pos.x)}px ${Math.round(pos.y)}px`;
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
}
$('#chatToggle').addEventListener('click', () => { setChat(!chatOpen); if (chatOpen) chatInput.focus(); });
$('#chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) { chatInput.blur(); return; }
  sendChat({ text });
  chatInput.value = '';
});
chatInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); chatInput.blur(); setChat(false); } });

// Rueda: ocho stickers en círculo. Con la tecla T se abre donde está el ratón y se elige soltando la tecla
// sobre uno (como en los shooters); con el botón o en táctil, se pulsa el sticker.
const SLICES = STICKERS.map((st, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'wheel__item'; b.setAttribute('role', 'menuitem'); b.dataset.id = st.id;
  b.style.setProperty('--a', `${i * 45}deg`);
  b.innerHTML = stickerSvg(st.id, { size: 60, title: false });
  b.setAttribute('aria-label', st.label);
  b.addEventListener('click', () => { sendChat({ sticker: st.id }); closeWheel(); });
  b.addEventListener('pointerenter', () => pickSlice(i));
  b.addEventListener('focus', () => pickSlice(i));
  wheel.append(b);
  return b;
});
let wheelAt = null, slice = -1, holdT = false;
function pickSlice(i) {
  slice = i;
  SLICES.forEach((b, k) => b.classList.toggle('is-active', k === i));
  $('#wheelLabel').textContent = i >= 0 ? STICKERS[i].label : 'Elige';
}
function openWheel(x, y, viaKey = false) {
  if (!view || document.body.dataset.screen !== 'scr-game' || document.querySelector('dialog[open]')) return;
  const r = Math.min(150, innerWidth / 2 - 8, innerHeight / 2 - 8);
  wheelAt = [Math.min(Math.max(x, r), innerWidth - r), Math.min(Math.max(y, r), innerHeight - r)];
  wheel.style.left = `${wheelAt[0]}px`; wheel.style.top = `${wheelAt[1]}px`;
  wheel.hidden = false; holdT = viaKey;
  $('#stickerBtn').setAttribute('aria-expanded', 'true');
  pickSlice(-1);
  if (!viaKey) SLICES[0].focus();
}
function closeWheel() { wheel.hidden = true; wheelAt = null; holdT = false; $('#stickerBtn').setAttribute('aria-expanded', 'false'); }
let mouse = [innerWidth / 2, innerHeight / 2];
addEventListener('pointermove', (e) => {
  mouse = [e.clientX, e.clientY];
  if (!wheelAt) return;
  // como en los juegos: basta con apuntar en la dirección del sticker
  const dx = e.clientX - wheelAt[0], dy = e.clientY - wheelAt[1];
  if (Math.hypot(dx, dy) < 34) { pickSlice(-1); return; }
  pickSlice(Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360 / 45) % 8);
});
$('#stickerBtn').addEventListener('click', () => {
  if (wheelAt) { closeWheel(); return; }
  openWheel(innerWidth / 2, innerHeight / 2);
});
addEventListener('pointerdown', (e) => { if (wheelAt && !wheel.contains(e.target) && e.target !== $('#stickerBtn') && !$('#stickerBtn').contains(e.target)) closeWheel(); });
addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
  if (e.key === 'Escape' && wheelAt) { closeWheel(); return; }
  if (typing || document.body.dataset.screen !== 'scr-game') return;
  if ((e.key === 't' || e.key === 'T') && !e.repeat && !wheelAt) { e.preventDefault(); openWheel(mouse[0], mouse[1], true); }
  else if (e.key === 'Enter' && !wheelAt && !document.querySelector('dialog[open]')) { e.preventDefault(); setChat(true); chatInput.focus(); }
});
addEventListener('keyup', (e) => {
  if ((e.key === 't' || e.key === 'T') && holdT) {
    if (slice >= 0) sendChat({ sticker: STICKERS[slice].id });
    closeWheel();
  }
});

// ---------- Efectos ----------
// Animaciones con la Web Animations API; con movimiento reducido no se ejecuta ninguna
const fx = (el, frames, opts) => (reduceMotion || !el ? null : el.animate(frames, { duration: 600, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'none', ...opts }));
function flash(el, color) {
  el.style.setProperty('--flash', `var(--color-${color})`);
  fx(el, [{ opacity: 0 }, { opacity: 0.55, offset: 0.15 }, { opacity: 0 }], { duration: 700 });
}
const shake = (el) => fx(el, [{ transform: 'none' }, { transform: 'translateX(-10px) rotate(-1deg)' }, { transform: 'translateX(9px) rotate(1deg)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 500 });
const pulse = (el) => fx(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.05)', filter: 'brightness(1.35)' }, { transform: 'scale(1)' }], { duration: 650 });
function floatText(anchor, text, kind) {
  if (!anchor) return;
  const el = document.createElement('span');
  el.className = `float float--${kind}`;
  el.textContent = text;
  anchor.append(el);
  const a = fx(el, [{ opacity: 0, transform: 'translate(-50%, 10px) scale(.8)' }, { opacity: 1, transform: 'translate(-50%, -14px) scale(1.1)', offset: 0.2 }, { opacity: 1, transform: 'translate(-50%, -40px)', offset: 0.75 }, { opacity: 0, transform: 'translate(-50%, -60px)' }], { duration: 1800 });
  if (a) a.onfinish = () => el.remove(); else setTimeout(() => el.remove(), 2000);
}
function countUp(el, to) {
  if (reduceMotion) { el.textContent = to; return; }
  const t0 = performance.now(), dur = 450;
  const step = (now) => { const k = Math.min(1, (now - t0) / dur); el.textContent = Math.round(to * k); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
// Entrada en escena: el operativo llega por la izquierda, la carta por la derecha
function enter(fight) {
  const [left, , right] = fight.children;
  fx(left, [{ opacity: 0, transform: 'translateX(-60px) skewX(6deg)' }, { opacity: 1, transform: 'none' }], { duration: 650 });
  fx(right, [{ opacity: 0, transform: 'translateX(60px) skewX(-6deg)' }, { opacity: 1, transform: 'none' }], { duration: 650, delay: 120 });
  fx(fight.children[1], [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 500, delay: 200 });
}

// ---------- Dados ----------
const FACE = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function dieHtml(cls = '') {
  const faces = [1, 2, 3, 4, 5, 6].map((f) => `<span class="face f${f}">${Array.from({ length: 9 }, (_, i) => (PIPS[f].includes(i) ? '<b></b>' : '<i></i>')).join('')}</span>`).join('');
  return `<div class="die3d ${cls}"><div class="cube">${faces}</div></div>`;
}
// El dado salta, gira y al caer se enciende la cara que ha salido
function throwDie(el, v) {
  const n = (Number(el.dataset.turns) || 0) + 2;
  el.dataset.turns = n;
  const [x, y] = FACE[v];
  const cube = el.querySelector('.cube');
  el.classList.remove('is-landed');
  cube.style.setProperty('--rx', `${x - 16 + 360 * n}deg`);
  cube.style.setProperty('--ry', `${y + 22 + 360 * n}deg`);
  fx(el, [{ transform: 'translateY(0)' }, { transform: 'translateY(-90px) scale(1.15)', offset: 0.35 }, { transform: 'translateY(0) scale(.95)', offset: 0.7 }, { transform: 'translateY(-16px)', offset: 0.83 }, { transform: 'translateY(0)' }], { duration: 1300, easing: 'ease-out' });
  setTimeout(() => { el.classList.add('is-landed'); if (!el.previousElementSibling) sfx('land'); }, reduceMotion ? 0 : 1250);
}

// ---------- Combate contra una sala ----------
// Lo justo en texto: el nombre del monstruo, fichas con lo que importa y un sello con el resultado
const chip = (text, kind = '') => `<span class="chip-i${kind ? ` chip-i--${kind}` : ''}">${text}</span>`;
const combat = $('#combat');
// El bonificador de combate va sobre el retrato del operativo, arriba a la derecha
function setBonus(sel, n) { const el = $(sel); el.hidden = !n; el.textContent = n ? `+${n}` : ''; el.setAttribute('aria-label', n ? `Bonificador de combate +${n}` : ''); }
function openCombat() {
  const pend = view.pending;
  const room = ROOM_BY_ID[pend.room], info = view.rooms[pend.room];
  const pl = view.players.find((p) => p.id === pend.player);
  const m = MONSTERS[info.monster];
  $('#combatOp').src = art(pl.char);
  $('#combatOpBox').className = `portrait portrait--${pl.char}`;
  setBonus('#combatOpBoxBonus', pl.bonus);
  $('#combat-h').textContent = m.name;
  $('#combatBack').src = cardBack(room.level, room.common);
  $('#combatFront').src = m.image;
  $('#combatFront').alt = `Carta de ${m.name}`;
  $('#combatCard').getAnimations().forEach((a) => a.cancel());
  $('#combatCard').className = `flipcard${room.common ? ' is-square' : ''}`;
  $('#combatChips').innerHTML = chip(room.common ? `Sala común · nivel ${room.level}` : `Nivel ${room.level}`, `l${room.level}`)
    + (info.dropped ? chip(`Botín extra +${fmt(info.dropped)}`, 'gold') : '')
    + (canAct(pl.id) ? '' : chip(`Lucha ${esc(pl.name)}`));
  $('#scoreVal').textContent = '?'; $('#scoreVal').className = 'score__val';
  $('#scoreNeed').textContent = m.need[pl.char];
  $('#combatDice').innerHTML = dieHtml('die--a') + dieHtml('die--b');
  $('#combatStamp').textContent = ''; $('#combatStamp').className = 'stamp';
  $('#combatResult').innerHTML = '';
  setCombatButton();
  if (!combat.open) { combat.showModal(); enter($('#combatFight')); sfx('flip'); }
  // La carta se gira nada más entrar: se lucha sabiendo contra quién
  setTimeout(() => $('#combatCard').classList.add('is-open'), reduceMotion ? 0 : 450);
}
function setCombatButton() {
  const pend = view.pending, btn = $('#combatBtn');
  if (!pend || pend.kind !== 'pve') return;
  btn.textContent = pend.stage === 'attack' ? 'Tirar dados' : pend.stage === 'penalty' ? 'Tirar penalización' : 'Continuar';
  btn.hidden = !canAct(pend.player);
  btn.disabled = false;
}
$('#combatBtn').addEventListener('click', () => {
  const pend = view.pending;
  if (!pend) return;
  $('#combatBtn').disabled = true;
  game.send({ type: pend.stage === 'done' ? 'continue' : 'roll', player: pend.player });
});
combat.addEventListener('cancel', (e) => e.preventDefault()); // el combate no se cierra con Escape
function stamp(el, text, kind) {
  el.textContent = text;
  el.className = `stamp stamp--${kind}`;
  fx(el, [{ opacity: 0, transform: 'translateY(-28px) scale(1.6)' }, { opacity: 1, transform: 'translateY(0) scale(.96)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,1.4,.4,1)' });
}

async function showRoll(e) {
  if (e.stage === 'pvp') return showPvpRoll(e);
  if (!combat.open) openCombat();
  const score = $('#combatScore');
  if (e.stage === 'attack') {
    sfx('roll');
    $('#combatDice').querySelectorAll('.die3d').forEach((d, i) => throwDie(d, e.dice[i]));
    await wait(1300);
    countUp($('#scoreVal'), e.total);
    await wait(500);
    $('#scoreVal').className = `score__val ${e.win ? 'is-win' : 'is-lose'}`;
    pulse(score);
    const res = view.pending?.result;
    if (e.win) {
      flash($('#combatFlash'), 'hacker');
      fx($('#combatCard'), [{ transform: 'none', filter: 'none' }, { transform: 'translate(6px,-4px) rotate(2deg)', filter: 'hue-rotate(90deg) brightness(1.8)', offset: 0.2 }, { transform: 'translate(-8px,3px) rotate(-3deg)', filter: 'brightness(.6)', offset: 0.45 }, { transform: 'scale(.96) rotate(-2deg)', filter: 'grayscale(1) brightness(.55)' }], { duration: 800, fill: 'forwards' });
      $('#combatCard').classList.add('is-defeated');
      pulse($('#combatOpBox'));
      sfx('hit'); setTimeout(() => sfx(res?.treasure ? 'coins' : 'win'), 250);
      stamp($('#combatStamp'), 'Victoria', 'win');
      $('#combatResult').innerHTML = (res?.treasure ? chip(res.treasure.type === 'credits' ? `Tesoro +${fmt(res.treasure.amount)}` : `+${res.treasure.modifier} al combate`, 'gold') : '')
        + (res?.recovered ? chip(`Recuperas +${fmt(res.recovered)}`, 'gold') : '');
      if (res?.treasure) floatText(score, res.treasure.type === 'credits' ? `+${fmt(res.treasure.amount)}` : `+${res.treasure.modifier}`, 'win');
    } else {
      flash($('#combatFlash'), 'l1');
      shake($('#combatOpBox'));
      fx($('#combatCard'), [{ transform: 'scale(1)' }, { transform: 'scale(1.08)', filter: 'drop-shadow(0 0 24px var(--color-l1)) brightness(1.3)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 700 });
      sfx('hit'); setTimeout(() => sfx('lose'), 200);
      stamp($('#combatStamp'), 'Derrota', 'lose');
      $('#combatResult').innerHTML = chip('Toca el dado de penalización', 'red');
    }
  } else {
    $('#combatDice').innerHTML = dieHtml('die--pen');
    await wait(40);
    sfx('roll');
    throwDie($('#combatDice .die3d'), e.dice[0]);
    await wait(1350);
    if (e.lost) { floatText(score, `-${fmt(e.lost)}`, 'lose'); flash($('#combatFlash'), 'l1'); shake($('#combatOpBox')); sfx('hit'); }
    stamp($('#combatStamp'), e.penalty === 'ninguna' ? 'Sin heridas' : `Herida ${e.penalty}`, e.penalty === 'ninguna' ? 'safe' : 'lose');
    $('#combatResult').innerHTML = (e.lost ? chip(`−${fmt(e.lost)} créditos`, 'red') : '') + chip('Retrocedes 1 casilla');
  }
  setCombatButton();
}

// ---------- Emboscada ----------
const ambush = $('#ambush');
function openAmbush(e) {
  if (!canAct(e.player)) return;
  $('#ambushText').innerHTML = `<strong>${esc(nameOf(e.target))}</strong> está en tu casilla. Dos dados cada uno: quien gana se lleva el <strong>25 %</strong> de los créditos del otro y el que pierde se queda un turno sin jugar.`;
  ambush.showModal();
  sfx('alarm');
}
$('#ambushYes').addEventListener('click', () => { ambush.close(); game.send({ type: 'ambush', player: view.pending.player, accept: true }); });
$('#ambushNo').addEventListener('click', () => { ambush.close(); game.send({ type: 'ambush', player: view.pending.player, accept: false }); });
ambush.addEventListener('cancel', (e) => { e.preventDefault(); $('#ambushNo').click(); });

const pvp = $('#pvp');
function openPvp(e) {
  const ca = charOf(e.player), cb = charOf(e.target);
  $('#pvpA').src = art(ca); $('#pvpABox').className = `portrait portrait--${ca}`; $('#pvpAName').textContent = nameOf(e.player);
  $('#pvpB').src = art(cb); $('#pvpBBox').className = `portrait portrait--${cb}`; $('#pvpBName').textContent = nameOf(e.target);
  setBonus('#pvpABoxBonus', view.players.find((p) => p.id === e.player).bonus);
  setBonus('#pvpBBoxBonus', view.players.find((p) => p.id === e.target).bonus);
  resetPvpDice();
  $('#pvpStamp').textContent = ''; $('#pvpStamp').className = 'stamp';
  $('#pvpResult').innerHTML = '';
  updatePvpButton();
  if (!pvp.open) { pvp.showModal(); enter($('#pvpFight')); sfx('flip'); }
}
function resetPvpDice() {
  ['A', 'B'].forEach((k) => { $(`#pvp${k}Dice`).innerHTML = dieHtml('die--a') + dieHtml('die--b'); $(`#pvp${k}Val`).textContent = '?'; $(`#pvp${k}Val`).className = 'score__val'; $(`#pvp${k}Chips`).innerHTML = ''; });
}
function updatePvpButton() {
  const pend = view.pending, btn = $('#pvpBtn');
  if (!pend || pend.kind !== 'pvp') return;
  const roller = pend.stage === 'attacker' ? pend.player : pend.stage === 'target' ? pend.target : pend.player;
  btn.textContent = pend.stage === 'done' ? 'Continuar' : mode === 'local' ? `Tira ${nameOf(roller)}` : 'Tirar dados';
  btn.hidden = !canAct(roller);
  btn.disabled = false;
  if (pend.stage !== 'done' && !canAct(roller)) $('#pvpResult').innerHTML = chip(`Tira ${esc(nameOf(roller))}`);
  // Se ilumina el lado al que le toca tirar
  $('#pvpABox').classList.toggle('is-turn', pend.stage === 'attacker');
  $('#pvpBBox').classList.toggle('is-turn', pend.stage === 'target');
}
$('#pvpBtn').addEventListener('click', () => {
  const pend = view.pending;
  $('#pvpBtn').disabled = true;
  if (pend.stage === 'done') game.send({ type: 'continue', player: pend.player });
  else game.send({ type: 'roll', player: pend.stage === 'attacker' ? pend.player : pend.target });
});
pvp.addEventListener('cancel', (e) => e.preventDefault());
async function showPvpRoll(e) {
  if (!pvp.open) openPvp({ player: view.pending.player, target: view.pending.target });
  const k = e.player === view.pending.player ? 'A' : 'B';
  sfx('roll');
  $(`#pvp${k}Dice`).querySelectorAll('.die3d').forEach((d, i) => throwDie(d, e.dice[i]));
  await wait(1300);
  countUp($(`#pvp${k}Val`), e.total);
  pulse($(`#pvp${k}Box`));
  $('#pvpResult').innerHTML = '';
  await wait(500);
  updatePvpButton();
}
function showPvpResult(e) {
  const kw = e.winner === view.pending?.player ? 'A' : 'B', kl = kw === 'A' ? 'B' : 'A';
  $(`#pvp${kw}Val`).className = 'score__val is-win'; $(`#pvp${kl}Val`).className = 'score__val is-lose';
  flash($('#pvpFlash'), charOf(e.winner));
  pulse($(`#pvp${kw}Box`)); shake($(`#pvp${kl}Box`));
  sfx('hit'); setTimeout(() => sfx(e.stolen ? 'coins' : 'win'), 250);
  if (e.stolen) { floatText($(`#pvp${kw}Val`).parentElement, `+${fmt(e.stolen)}`, 'win'); floatText($(`#pvp${kl}Val`).parentElement, `-${fmt(e.stolen)}`, 'lose'); }
  stamp($('#pvpStamp'), `Gana ${nameOf(e.winner)}`, 'win');
  $(`#pvp${kw}Chips`).innerHTML = chip(`+${fmt(e.stolen)}`, 'gold');
  $(`#pvp${kl}Chips`).innerHTML = chip(`−${fmt(e.stolen)}`, 'red') + chip('Pierde turno', 'red');
  $('#pvpResult').innerHTML = '';
  updatePvpButton();
}

function closeModals() { [combat, ambush, pvp].forEach((d) => d.open && d.close()); }

// ---------- Final ----------
function showVictory(id) {
  closeModals();
  const winner = view.players.find((x) => x.id === id);
  const won = mode === 'local' || id === game.me;
  const dlg = $('#victory');
  dlg.classList.toggle('is-defeat', !won);
  $('#victory-h').textContent = won ? 'Victoria' : 'Derrota';
  $('#victoryText').textContent = mode === 'online' && won ? 'Has escapado con el botín.' : `${winner.name} ha escapado con el botín.`;
  // Clasificación: quien gana primero; el resto, por lo cerca que quedó de su objetivo
  const pct = (p) => p.credits / CHARACTERS[p.char].goal;
  const ranked = [...view.players].sort((a, b) => (a.id === id ? -1 : b.id === id ? 1 : pct(b) - pct(a)));
  $('#ranking').replaceChildren(...ranked.map((p, i) => {
    const li = document.createElement('li');
    li.className = `rank rank--${p.char}${p.id === id ? ' is-winner' : ''}`;
    li.innerHTML = `<span class="rank__pos">${i + 1}</span><img class="rank__art" src="${art(p.char)}" alt="" width="666" height="1000">
      <span class="rank__name">${esc(p.name)} <span class="rank__char">${CHARACTERS[p.char].name}</span></span>
      <span class="rank__credits">${fmt(p.credits)} / ${fmt(CHARACTERS[p.char].goal)} <span class="rank__pct">${Math.round(pct(p) * 100)} %</span></span>
      <span class="rank__bonus">${p.bonus ? `+${p.bonus} al combate` : 'Sin bonificador'}</span>`;
    return li;
  }));
  try { localStorage.removeItem('cd-room'); } catch { /* sin almacenamiento */ }
  dlg.showModal();
  fx($('#victory-h'), [{ opacity: 0, filter: 'blur(10px)', transform: 'scale(1.15)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: 900 });
  [...$('#ranking').children].forEach((li, i) => fx(li, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 500, delay: 400 + i * 140, fill: 'backwards' }));
}

show('scr-title');

// Ganchos de prueba: ?debug=1 expone el estado para las pruebas automáticas
if (new URLSearchParams(location.search).has('debug')) {
  window.cd = { board, audio: audioDebug, get view() { return view; }, get game() { return game; }, reachable: (id) => [...reachable(view, id).entries()] };
}
