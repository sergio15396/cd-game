// Sonido del juego: la música (tema propio en bucle) y los efectos, todos sintetizados aquí mismo con
// Web Audio, sin archivos ni derechos de terceros. Cada canal tiene su volumen y su silencio, y la
// elección se recuerda. Los navegadores no dejan sonar nada sin un gesto: todo arranca con la primera
// pulsación o tecla.

const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

let ctx = null, master, musicGain, sfxGain, noiseBuf;
const prefs = {
  music: { on: read('cd-music') !== 'off', vol: Number(read('cd-vol') ?? 20) },
  sfx: { on: read('cd-sfx') !== 'off', vol: Number(read('cd-sfx-vol') ?? 60) },
};
let ended = false;
let musicSrc = null, musicLoading = null, musicUrl = '', tensionUrl = '', calmGain, tenseGain, intense = false;

function ensure() {
  if (ctx) return ctx;
  ctx = new AudioContext();
  master = ctx.createGain(); master.connect(ctx.destination);
  // Un compresor suave para que los golpes no saturen sobre la música
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(master);
  musicGain = ctx.createGain(); musicGain.gain.value = 0; musicGain.connect(comp);
  // Dos temas sonando a la vez en bucle (el normal y el de tensión, más rápido y agresivo): se pasa de uno a otro
  calmGain = ctx.createGain(); calmGain.connect(musicGain);
  tenseGain = ctx.createGain(); tenseGain.gain.value = 0; tenseGain.connect(musicGain);
  sfxGain = ctx.createGain(); sfxGain.gain.value = level('sfx'); sfxGain.connect(comp);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}
const level = (ch) => (prefs[ch].on ? prefs[ch].vol / 100 : 0);

async function startMusic() {
  ensure();
  await ctx.resume();
  if (!musicSrc && !musicLoading) {
    const load = (url) => fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b));
    musicLoading = Promise.all([load(musicUrl), load(tensionUrl).catch(() => null)]).then(([calm, tense]) => {
      const at = ctx.currentTime + 0.05;
      musicSrc = ctx.createBufferSource(); musicSrc.buffer = calm; musicSrc.loop = true; musicSrc.connect(calmGain); musicSrc.start(at);
      if (tense) { const t = ctx.createBufferSource(); t.buffer = tense; t.loop = true; t.connect(tenseGain); t.start(at); }
      setIntense(intense);
    }).catch(() => { musicLoading = null; });
  }
  await musicLoading;
  musicGain.gain.setTargetAtTime(level('music'), ctx.currentTime, 0.4);
}
function applyLevels() {
  if (!ctx) return;
  musicGain.gain.setTargetAtTime(level('music'), ctx.currentTime, 0.1);
  sfxGain.gain.setTargetAtTime(level('sfx'), ctx.currentTime, 0.05);
  if (level('music') > 0) startMusic();
}

// Con el botín conseguido por alguien suena solo la versión intensa; si se pierde, vuelve la normal
export function setIntense(on) {
  intense = !!on;
  if (!ctx || !calmGain || ended) return;
  calmGain.gain.setTargetAtTime(intense ? 0 : 1, ctx.currentTime, 0.5);
  tenseGain.gain.setTargetAtTime(intense ? 1 : 0, ctx.currentTime, 0.5);
}

// Final de partida: se apaga el tema y suena una vez la música de victoria o la de derrota
export async function playEnding(kind) {
  ended = true;
  if (!ctx || !calmGain) return;
  calmGain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  tenseGain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  try {
    const buf = await fetch(`audio/cyberdungeon-${kind}.mp3?v=1`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b));
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = 1.2; src.connect(g); g.connect(musicGain);
    src.start(ctx.currentTime + 0.5);
  } catch { /* sin música de final */ }
}
export const audioDebug = () => ({ intense, calm: calmGain?.gain.value, tense: tenseGain?.gain.value, state: ctx?.state, loaded: !!musicSrc });

// ---------- Efectos ----------
function osc(type, f0, f1, t0, dur, vol, dest = sfxGain) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t0); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(t0, dur, vol, { type = 'bandpass', f = 2000, f1 = f, q = 1 } = {}) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const flt = ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q; flt.frequency.setValueAtTime(f, t0); if (f1 !== f) flt.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(flt); flt.connect(g); g.connect(sfxGain); s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.02);
}
const SFX = {
  // paso de ficha: clic metálico corto con un poco de variación
  step(t) { const k = 0.9 + Math.random() * 0.2; osc('triangle', 520 * k, 300 * k, t, 0.07, 0.18); noise(t, 0.04, 0.12, { f: 4200 }); },
  select(t) { osc('sine', 880, 1320, t, 0.06, 0.08); },
  turn(t) { osc('sine', 660, 660, t, 0.12, 0.12); osc('sine', 990, 990, t + 0.1, 0.18, 0.1); },
  // dados: varios golpes secos contra la mesa, cada vez más flojos
  roll(t) { [0, 0.09, 0.2, 0.36, 0.55, 0.8, 1.05].forEach((d, i) => noise(t + d, 0.05, 0.35 * (1 - i * 0.11), { f: 2600 + Math.random() * 1600, q: 3 })); },
  land(t) { osc('sine', 150, 55, t, 0.22, 0.4); noise(t, 0.08, 0.25, { type: 'lowpass', f: 900 }); },
  flip(t) { noise(t, 0.3, 0.22, { f: 700, f1: 3500, q: 0.8 }); },
  // golpe: cuerpo grave más chasquido saturado
  hit(t) { osc('sine', 110, 38, t, 0.32, 0.6); noise(t, 0.16, 0.45, { type: 'lowpass', f: 2400, f1: 300 }); osc('square', 70, 40, t, 0.12, 0.12); },
  win(t) { [880, 1109, 1319, 1760].forEach((f, i) => osc('square', f, f, t + i * 0.07, 0.16, 0.06)); noise(t + 0.25, 0.4, 0.06, { type: 'highpass', f: 6000 }); },
  lose(t) { osc('sawtooth', 320, 70, t, 0.55, 0.14); osc('sawtooth', 326, 72, t, 0.55, 0.1); },
  coins(t) { for (let i = 0; i < 6; i++) osc('sine', 1800 + Math.random() * 900, 1800 + Math.random() * 900, t + i * 0.06, 0.12, 0.07); },
  alarm(t) { for (let i = 0; i < 3; i++) { osc('square', 740, 740, t + i * 0.22, 0.1, 0.06); osc('square', 554, 554, t + i * 0.22 + 0.11, 0.1, 0.06); } },
  victory(t) { [523, 659, 784, 1047, 1319].forEach((f, i) => osc('square', f, f, t + i * 0.11, 0.3, 0.07)); osc('sine', 262, 262, t + 0.55, 0.9, 0.15); },
};
export function sfx(name) {
  if (!ctx || !prefs.sfx.on || !prefs.sfx.vol || ctx.state !== 'running') return;
  SFX[name]?.(ctx.currentTime + 0.01);
}

// ---------- Panel ----------
export function initAudio(root) {
  if (!root) return;
  musicUrl = root.dataset.src;
  tensionUrl = root.dataset.tension;
  const btn = root.querySelector('.sound__toggle'), panel = root.querySelector('.sound__panel');
  const rows = { music: root.querySelector('[data-ch="music"]'), sfx: root.querySelector('[data-ch="sfx"]') };
  const paint = () => {
    Object.entries(rows).forEach(([ch, row]) => {
      const on = prefs[ch].on && prefs[ch].vol > 0;
      row.querySelector('.sound__mute').setAttribute('aria-pressed', String(!on));
      row.querySelector('.sound__mute').setAttribute('aria-label', `${on ? 'Silenciar' : 'Activar'} ${ch === 'music' ? 'música' : 'efectos'}`);
      row.querySelector('input').value = prefs[ch].vol;
      row.classList.toggle('is-muted', !on);
    });
    const any = level('music') > 0 || level('sfx') > 0;
    btn.setAttribute('aria-pressed', String(any));
    btn.setAttribute('aria-expanded', String(root.classList.contains('is-open')));
  };
  const save = (ch) => { store(ch === 'music' ? 'cd-music' : 'cd-sfx', prefs[ch].on ? 'on' : 'off'); store(ch === 'music' ? 'cd-vol' : 'cd-sfx-vol', String(prefs[ch].vol)); };
  Object.entries(rows).forEach(([ch, row]) => {
    row.querySelector('.sound__mute').addEventListener('click', () => {
      prefs[ch].on = !(prefs[ch].on && prefs[ch].vol > 0);
      if (prefs[ch].on && !prefs[ch].vol) prefs[ch].vol = ch === 'music' ? 20 : 60;
      save(ch); ensure(); ctx.resume(); applyLevels(); paint();
    });
    row.querySelector('input').addEventListener('input', (e) => {
      prefs[ch].vol = Number(e.target.value); prefs[ch].on = prefs[ch].vol > 0;
      save(ch); ensure(); ctx.resume(); applyLevels(); paint();
    });
  });
  const close = () => { root.classList.remove('is-open'); paint(); };
  btn.addEventListener('click', () => { root.classList.toggle('is-open'); paint(); if (root.classList.contains('is-open')) panel.querySelector('button').focus(); });
  document.addEventListener('pointerdown', (e) => { if (!root.contains(e.target) && root.classList.contains('is-open')) close(); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.classList.contains('is-open')) { close(); btn.focus(); } });
  // Primer gesto: se crea el audio y, si no se silenció antes, empieza la música
  const first = () => {
    removeEventListener('pointerdown', first, true); removeEventListener('keydown', first, true);
    ensure(); ctx.resume().then(() => { if (level('music') > 0) startMusic(); });
  };
  addEventListener('pointerdown', first, true); addEventListener('keydown', first, true);
  paint();
}
