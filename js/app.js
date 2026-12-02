// Interfaz del juego: portada, sala, partida y ventanas de combate. Recibe estados de la partida
// (local o del servidor), anima lo que ha pasado y dibuja el resultado. Nunca decide reglas: solo envía
// la acción que el jugador pide y espera la respuesta.
import { createBoard, webglOk } from './board3d.js';
import { LocalGame, OnlineGame, createRoom } from './transport.js';
import { reachable, ROOM_BY_ID } from '../shared/rules.js';
import { CHARACTERS, CHARACTER_IDS, MONSTERS, cardBack } from '../shared/data.js';
import { initMusic } from './music.js';

const $ = (s) => document.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = matchMedia('(max-width: 40rem)').matches;
const fmt = (n) => Number(n).toLocaleString('es-ES');
const art = (char) => `img/operativos/${char}.webp`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, reduceMotion ? 0 : ms));

initMusic(document.querySelector('.sound'));

// ---------- Escenario 3D ----------
let board = null;
if (webglOk()) {
  board = createBoard($('#stage'), { small, reduce: reduceMotion });
  board.setIntro(true);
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
    <span class="pick__by">${taken ? esc(taken) : 'Libre'}</span>`;
  return el;
}

// Partida local: de uno a tres asientos en el mismo dispositivo
let seats = [];
function goLocal(firstName) {
  mode = 'local';
  seats = [{ name: firstName || 'Jugador 1', char: 'runner' }];
  show('scr-lobby');
  $('#lobby-h').textContent = 'Partida local';
  $('#roomCodeBox').hidden = true;
  renderLocalLobby();
}
function renderLocalLobby() {
  picksEl.replaceChildren(...CHARACTER_IDS.map((ch) => pickCard(ch, { taken: seats.find((s) => s.char === ch)?.name, clickable: false })));
  seatsEl.replaceChildren(...seats.map((seat, i) => {
    const row = document.createElement('div');
    row.className = 'seat';
    row.innerHTML = `<label class="field seat__name"><span class="visually-hidden">Nombre del jugador ${i + 1}</span><input class="field__input" maxlength="18" value="${esc(seat.name)}"></label>
      <div class="seat__chars" role="radiogroup" aria-label="Operativo del jugador ${i + 1}">${CHARACTER_IDS.map((ch) => `<button type="button" role="radio" class="chip chip--${ch}" data-char="${ch}" aria-checked="${seat.char === ch}" ${seats.some((s, k) => k !== i && s.char === ch) ? 'disabled' : ''}>${CHARACTERS[ch].name}</button>`).join('')}</div>
      ${i > 0 ? `<button type="button" class="icon-btn seat__remove" aria-label="Quitar jugador ${i + 1}">×</button>` : ''}`;
    row.querySelector('input').addEventListener('input', (e) => { seat.name = e.target.value; picksEl.querySelectorAll('.pick__by').forEach(() => {}); });
    row.querySelector('input').addEventListener('change', renderLocalLobby);
    row.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { seat.char = b.dataset.char; renderLocalLobby(); }));
    row.querySelector('.seat__remove')?.addEventListener('click', () => { seats.splice(i, 1); renderLocalLobby(); });
    return row;
  }));
  if (seats.length < 3) {
    const add = document.createElement('button');
    add.type = 'button'; add.className = 'btn btn--quiet seat__add'; add.textContent = 'Añadir jugador';
    add.addEventListener('click', () => { seats.push({ name: `Jugador ${seats.length + 1}`, char: CHARACTER_IDS.find((ch) => !seats.some((s) => s.char === ch)) }); renderLocalLobby(); });
    seatsEl.append(add);
  }
  startBtn.disabled = false;
  hint.textContent = seats.length === 1 ? 'Una sola persona: perfecta para aprender las reglas.' : `${seats.length} jugadores por turnos en este dispositivo.`;
}

// Partida en línea
function goOnline(code, name) {
  mode = 'online';
  game?.close();
  game = new OnlineGame(code, name);
  try { localStorage.setItem('cd-room', JSON.stringify({ code: game.code, name })); } catch { /* sin almacenamiento */ }
  show('scr-lobby');
  $('#lobby-h').textContent = 'Elige operativo';
  $('#roomCodeBox').hidden = false;
  $('#roomCode').textContent = game.code;
  hint.textContent = 'Conectando…';
  game.on('lobby', (msg) => { lobby = msg; if (!view) renderOnlineLobby(); });
  game.on('state', onState);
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
      case 'tie': $('#pvpResult').textContent = `Empate a ${e.value}: se vuelve a tirar.`; await wait(900); resetPvpDice(); updatePvpButton(); break;
      case 'pvpResult': showPvpResult(e); break;
      case 'turn':
        closeModals();
        if (prev) { syncRooms(true); }
        if (prev && (mode === 'local' || e.player === game.me)) { toast(mode === 'local' ? `Turno de ${nameOf(e.player)}` : 'Tu turno'); board?.focus(view.players.find((p) => p.id === e.player).pos, small ? 20 : 16); }
        break;
      case 'win': showVictory(e.player); break;
      default: break;
    }
  }
  render();
}

// El tablero refleja el estado de cada sala; las que cambian se animan
function syncRooms(animate) {
  Object.entries(view.rooms).forEach(([id, room]) => board?.setRoom(id, room.status, room.monster, animate));
}

function render() {
  if (!view) return;
  const cur = actor();
  board?.placeAll(view.players);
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
    li.className = `player player--${p.char}${p.id === cur.id ? ' is-turn' : ''}`;
    li.innerHTML = `<img class="player__art" src="${art(p.char)}" alt="" width="400" height="600">
      <span class="player__name">${esc(p.name)}${mode === 'online' && p.id === game.me ? ' (tú)' : ''}</span>
      <span class="player__credits num">${fmt(p.credits)} / ${fmt(goal)}</span>
      <span class="player__bar" style="--v:${Math.min(1, p.credits / goal).toFixed(3)}"></span>
      <span class="player__tags">${p.bonus ? `<span class="tag">+${p.bonus} al combate</span>` : ''}${p.skip ? '<span class="tag tag--warn">Pierde turno</span>' : ''}${ready ? '<span class="tag tag--gold">Botín listo: al Main Hall</span>' : ''}${p.online === false ? '<span class="tag tag--warn">Sin conexión</span>' : ''}</span>`;
    return li;
  }));
  // Registro
  $('#logList').replaceChildren(...view.log.slice(-30).map((l) => { const li = document.createElement('li'); li.textContent = l.text; return li; }));
  $('#logList').scrollTop = 1e6;
}

// ---------- Tablero ----------
board?.onPick((cell) => {
  if (!view || view.phase !== 'playing' || view.pending) return;
  const cur = actor();
  if (!canAct(cur.id)) return;
  const path = reachable(view, cur.id).get(cell[0] * 100 + cell[1]);
  if (!path) return;
  game.send({ type: 'move', player: cur.id, to: cell });
});
board?.onHover((cell, path) => board.showPath(path || null, actor()?.char));
$('#endTurnBtn').addEventListener('click', () => { const cur = actor(); game.send({ type: 'endTurn', player: cur.id }); });
$('#centerBtn').addEventListener('click', () => {
  const me = mode === 'online' ? view?.players.find((p) => p.id === game.me) : actor();
  if (me) board?.focus(me.pos, small ? 20 : 16);
});
$('#logToggle').addEventListener('click', () => {
  const open = $('#logBox').classList.toggle('is-open');
  $('#logToggle').setAttribute('aria-expanded', String(open));
});

// ---------- Dados ----------
const FACE = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function dieHtml(cls = '') {
  const faces = [1, 2, 3, 4, 5, 6].map((f) => `<span class="face f${f}">${Array.from({ length: 9 }, (_, i) => (PIPS[f].includes(i) ? '<b></b>' : '<i></i>')).join('')}</span>`).join('');
  return `<div class="die3d ${cls}"><div class="cube">${faces}</div></div>`;
}
function throwDie(el, v) {
  const n = (Number(el.dataset.turns) || 0) + 2;
  el.dataset.turns = n;
  const [x, y] = FACE[v];
  const cube = el.querySelector('.cube');
  cube.style.setProperty('--rx', `${x - 16 + 360 * n}deg`);
  cube.style.setProperty('--ry', `${y + 22 + 360 * n}deg`);
}

// ---------- Combate contra una sala ----------
const combat = $('#combat');
function openCombat() {
  const pend = view.pending;
  const room = ROOM_BY_ID[pend.room], info = view.rooms[pend.room];
  const pl = view.players.find((p) => p.id === pend.player);
  $('#combatOp').src = art(pl.char);
  $('#combat-h').textContent = room.common ? `Sala gris · nivel ${room.level}` : `Sala de nivel ${room.level}`;
  $('#combatBack').src = cardBack(room.level, room.common);
  const m = info.monster && MONSTERS[info.monster];
  $('#combatFront').src = m ? m.image : '';
  $('#combatFront').alt = m ? `Carta de ${m.name}` : '';
  $('#combatCard').classList.toggle('is-open', !!m);
  $('#combatCard').classList.toggle('is-square', !!room.common && !m);
  $('#combatNeed').textContent = m ? `${m.name} pide un ${m.need[pl.char]} a ${CHARACTERS[pl.char].name}${pl.bonus ? `; sumas +${pl.bonus}` : ''}.` : `Monstruo oculto. Tira dos dados${pl.bonus ? ` y suma +${pl.bonus}` : ''}.`;
  $('#combatDice').innerHTML = dieHtml('die--a') + dieHtml('die--b');
  $('#combatResult').textContent = canAct(pl.id) ? '' : `${pl.name} está luchando.`;
  setCombatButton();
  if (!combat.open) combat.showModal();
}
function setCombatButton() {
  const pend = view.pending, btn = $('#combatBtn');
  if (!pend || pend.kind !== 'pve') return;
  btn.textContent = pend.stage === 'attack' ? 'Tirar dados' : pend.stage === 'penalty' ? 'Tirar dado de penalización' : 'Continuar';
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

async function showRoll(e) {
  if (e.stage === 'pvp') return showPvpRoll(e);
  if (!combat.open) openCombat();
  const pl = view.players.find((p) => p.id === e.player);
  if (e.stage === 'attack') {
    const m = MONSTERS[e.monster];
    $('#combatFront').src = m.image; $('#combatFront').alt = `Carta de ${m.name}`;
    $('#combatCard').classList.remove('is-square');
    const dice = $('#combatDice').querySelectorAll('.die3d');
    dice.forEach((d, i) => throwDie(d, e.dice[i]));
    $('#combatResult').textContent = '';
    await wait(500);
    $('#combatCard').classList.add('is-open');
    await wait(800);
    const sum = `${e.dice[0]} + ${e.dice[1]}${e.bonus ? ` + ${e.bonus}` : ''} = ${e.total}`;
    $('#combatNeed').textContent = `${m.name} pide un ${e.need} a ${CHARACTERS[pl.char].name}.`;
    const res = view.pending?.result;
    $('#combatResult').innerHTML = e.win
      ? `${sum}: <span class="win">victoria</span>.${res?.treasure ? ` ${res.treasure.type === 'credits' ? `Tesoro: ${fmt(res.treasure.amount)} créditos` : `Tesoro: +${res.treasure.modifier} al combate`}.` : ''}${res?.recovered ? ` Recuperas ${fmt(res.recovered)} créditos.` : ''}`
      : `${sum}: <span class="lose">derrota</span>. Tira el dado de penalización.`;
  } else {
    $('#combatDice').innerHTML = dieHtml('die--pen');
    await wait(30);
    throwDie($('#combatDice .die3d'), e.dice[0]);
    await wait(1300);
    const txt = e.penalty === 'ninguna' ? 'Sales sin heridas y sin perder créditos.' : `Herida ${e.penalty}: ${e.lost ? `pierdes ${fmt(e.lost)} créditos, que quedan en la sala` : 'no tenías créditos que perder'}.`;
    $('#combatResult').innerHTML = `<span class="lose">${e.dice[0]}</span>. ${txt} Retrocedes una casilla.`;
  }
  setCombatButton();
}

// ---------- Emboscada ----------
const ambush = $('#ambush');
function openAmbush(e) {
  if (!canAct(e.player)) return;
  $('#ambushText').textContent = `${nameOf(e.target)} está en tu casilla. Cada uno tira dos dados: quien saque más se lleva el 25 % de los créditos del otro, y el que pierde se queda un turno sin jugar.`;
  ambush.showModal();
}
$('#ambushYes').addEventListener('click', () => { ambush.close(); game.send({ type: 'ambush', player: view.pending.player, accept: true }); });
$('#ambushNo').addEventListener('click', () => { ambush.close(); game.send({ type: 'ambush', player: view.pending.player, accept: false }); });
ambush.addEventListener('cancel', (e) => { e.preventDefault(); $('#ambushNo').click(); });

const pvp = $('#pvp');
function openPvp(e) {
  $('#pvpA').src = art(charOf(e.player)); $('#pvpAName').textContent = nameOf(e.player);
  $('#pvpB').src = art(charOf(e.target)); $('#pvpBName').textContent = nameOf(e.target);
  resetPvpDice();
  $('#pvpResult').textContent = '';
  updatePvpButton();
  if (!pvp.open) pvp.showModal();
}
function resetPvpDice() { ['#pvpADice', '#pvpBDice'].forEach((s) => { $(s).innerHTML = dieHtml('die--a') + dieHtml('die--b'); }); }
function updatePvpButton() {
  const pend = view.pending, btn = $('#pvpBtn');
  if (!pend || pend.kind !== 'pvp') return;
  const roller = pend.stage === 'attacker' ? pend.player : pend.stage === 'target' ? pend.target : pend.player;
  btn.textContent = pend.stage === 'done' ? 'Continuar' : mode === 'local' ? `Tira ${nameOf(roller)}` : 'Tirar dados';
  btn.hidden = !canAct(roller);
  btn.disabled = false;
  if (pend.stage !== 'done' && !canAct(roller)) $('#pvpResult').textContent = `Le toca tirar a ${nameOf(roller)}.`;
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
  const side = e.player === view.pending.player ? '#pvpADice' : '#pvpBDice';
  $(side).querySelectorAll('.die3d').forEach((d, i) => throwDie(d, e.dice[i]));
  await wait(1300);
  $('#pvpResult').textContent = `${nameOf(e.player)} saca ${e.total}${e.bonus ? ` (con +${e.bonus})` : ''}.`;
  await wait(400);
  updatePvpButton();
}
function showPvpResult(e) {
  $('#pvpResult').innerHTML = `<span class="win">${esc(nameOf(e.winner))}</span> gana y se lleva ${fmt(e.stolen)} créditos. ${esc(nameOf(e.loser))} pierde su próximo turno.`;
  updatePvpButton();
}

function closeModals() { [combat, ambush, pvp].forEach((d) => d.open && d.close()); }

// ---------- Final ----------
function showVictory(id) {
  closeModals();
  const p = view.players.find((x) => x.id === id);
  $('#victoryArt').src = art(p.char);
  $('#victory-h').textContent = mode === 'online' && id === game.me ? 'Has escapado con el botín' : `${p.name} escapa con el botín`;
  $('#victoryText').textContent = `${CHARACTERS[p.char].name} sale del complejo con ${fmt(p.credits)} créditos.`;
  try { localStorage.removeItem('cd-room'); } catch { /* sin almacenamiento */ }
  $('#victory').showModal();
}

show('scr-title');

// Ganchos de prueba: ?debug=1 expone el estado para las pruebas automáticas
if (new URLSearchParams(location.search).has('debug')) {
  window.cd = { get view() { return view; }, get game() { return game; }, reachable: (id) => [...reachable(view, id).entries()] };
}
