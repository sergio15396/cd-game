/* ---------- Música ---------- */
// Tema synthwave original (generado por síntesis para esta web, sin derechos de terceros).
// Los navegadores no dejan sonar audio sin un gesto: arranca al 20 % con la primera pulsación o tecla,
// salvo que el visitante la haya silenciado antes. Web Audio para que el bucle no tenga corte.
export function initMusic(sound) {
  if (!sound) return;
  const btn = sound.querySelector('.sound__toggle'), vol = sound.querySelector('.sound__vol');
  let ctx, gain, playing = false, loading;
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const saved = Number(read('cd-vol'));
  if (read('cd-vol') !== null && saved >= 0 && saved <= 100) vol.value = saved;
  const level = () => Number(vol.value) / 100;
  const mute = sound.querySelector('.sound__mute');
  const phone = matchMedia('(max-width: 40rem)');
  const show = () => {
    btn.setAttribute('aria-pressed', String(playing));
    if (phone.matches) { btn.setAttribute('aria-label', 'Música'); btn.setAttribute('aria-expanded', String(sound.classList.contains('is-open'))); btn.setAttribute('aria-controls', 'soundPanel'); }
    else { btn.setAttribute('aria-label', playing ? 'Silenciar música' : 'Activar música'); btn.removeAttribute('aria-expanded'); }
    mute.textContent = playing ? 'Silenciar' : 'Activar';
  };
  phone.addEventListener('change', () => { sound.classList.remove('is-open'); show(); });
  async function start() {
    if (playing) return;
    playing = true; show();
    if (!ctx) {
      ctx = new AudioContext();
      gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination);
      loading = fetch(sound.dataset.src).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => {
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(gain); src.start();
      });
    }
    await ctx.resume();
    await loading;
    if (playing) gain.gain.setTargetAtTime(level(), ctx.currentTime, 0.4);
  }
  function stop() {
    playing = false; show();
    if (ctx) { gain.gain.setTargetAtTime(0, ctx.currentTime, 0.15); setTimeout(() => { if (!playing) ctx.suspend(); }, 700); }
  }
  const toggle = () => { if (playing) { stop(); store('cd-music', 'off'); } else { store('cd-music', 'on'); start(); } };
  // En el móvil el altavoz abre el panel; en escritorio silencia o activa directamente
  btn.addEventListener('click', () => { if (phone.matches) { sound.classList.toggle('is-open'); show(); } else toggle(); });
  mute.addEventListener('click', toggle);
  document.addEventListener('pointerdown', (e) => { if (!sound.contains(e.target) && sound.classList.contains('is-open')) { sound.classList.remove('is-open'); show(); } });
  addEventListener('scroll', () => { if (sound.classList.contains('is-open')) { sound.classList.remove('is-open'); show(); } }, { passive: true });
  sound.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sound.classList.contains('is-open')) { sound.classList.remove('is-open'); show(); btn.focus(); } });
  vol.addEventListener('input', () => {
    store('cd-vol', vol.value);
    if (Number(vol.value) === 0) { if (playing) stop(); return; }
    if (!playing) { store('cd-music', 'on'); start(); } else gain?.gain.setTargetAtTime(level(), ctx.currentTime, 0.05);
  });
  const first = (e) => {
    removeEventListener('pointerdown', first, true); removeEventListener('keydown', first, true);
    if (sound.contains(e.target) || read('cd-music') === 'off' || Number(vol.value) === 0) return;
    start();
  };
  addEventListener('pointerdown', first, true); addEventListener('keydown', first, true);
  show();
}
