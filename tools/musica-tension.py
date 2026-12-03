# CyberDungeon · tema de tensión (alguien tiene el botín): darksynth original más rápido y agresivo, generado por síntesis (sin muestras ni material de terceros): libre de derechos.
# 124 BPM, la menor con giros frigios (Si bemol) y dominante (Mi): bajo distorsionado en semicorcheas,
# batería contundente con palmas, acordes cortados, melodía de sierra saturada, puente con subida de ruido.
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile
SR = 44100
BPM = 136
BEAT = 60 / BPM
STEP = BEAT / 4
BAR = 4 * BEAT
rng = np.random.default_rng(13)

# Estructura: intro 4, A 8, B 8, puente 4, A' 8  -> 32 compases
SECTIONS = ['intro'] * 4 + ['A'] * 8 + ['B'] * 8 + ['break'] * 4 + ['A2'] * 8
BARS = len(SECTIONS)
N = int(BARS * BAR * SR); TAIL = int(4 * SR); L = N + TAIL

def mtof(m): return 440 * 2 ** ((m - 69) / 12)
def lp(x, f, o=2): return sosfilt(butter(o, f, 'low', fs=SR, output='sos'), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x)
def bp(x, a, b, o=2): return sosfilt(butter(o, [a, b], 'band', fs=SR, output='sos'), x)
def saw(f, n, ph=0.0):
    t = np.arange(n) / SR
    return 2 * ((t * f + ph) % 1) - 1
def add(buf, start, sig):
    i = int(round(start * SR))
    if i >= len(buf): return
    sig = sig[: len(buf) - i]; buf[i:i + len(sig)] += sig
def adsr(n, a, d, s, r):
    e = np.full(n, s, float)
    na = min(int(a * SR), n); nd = min(int(d * SR), n - na)
    if na: e[:na] = np.linspace(0, 1, na, endpoint=False)
    if nd: e[na:na + nd] = np.linspace(1, s, nd)
    nr = min(int(r * SR), n)
    if nr: e[-nr:] *= np.linspace(1, 0, nr)
    return e
def svf_lp(x, fc, q=0.3):
    # filtro de estado variable con corte variable muestra a muestra
    y = np.empty_like(x); low = band = 0.0
    f = 2 * np.sin(np.pi * np.minimum(fc, SR / 6) / SR)
    for i in range(len(x)):
        low += f[i] * band; high = x[i] - low - q * band; band += f[i] * high; y[i] = low
    return y

CH = ['Am', 'Am', 'F', 'G', 'Am', 'Am', 'Bb', 'E']
ROOT = {'Am': 45, 'F': 41, 'G': 43, 'Bb': 46, 'E': 40}
CHORD = {'Am': [57, 60, 64], 'F': [57, 60, 65], 'G': [55, 59, 62], 'Bb': [58, 62, 65], 'E': [56, 59, 64]}
BASSPAT = [0, 0, 12, 0, 0, 0, 12, 0, 0, 12, 0, 0, 12, 0, 12, 0]
ACC = [1, .5, .8, .5, .9, .5, .8, .5, 1, .8, .5, .6, .9, .5, .8, .6]
MEL = [
    [(0, 3, 69), (3, 3, 72), (6, 2, 76), (8, 4, 74), (12, 2, 72), (14, 2, 71)],
    [(0, 6, 69), (6, 2, 64), (8, 4, 69), (12, 4, 72)],
    [(0, 3, 72), (3, 3, 74), (6, 2, 77), (8, 4, 76), (12, 4, 74)],
    [(0, 3, 74), (3, 3, 76), (6, 2, 79), (8, 4, 77), (12, 2, 76), (14, 2, 74)],
    [(0, 3, 76), (3, 3, 77), (6, 2, 76), (8, 4, 72), (12, 4, 69)],
    [(0, 6, 81), (6, 2, 79), (8, 8, 76)],
    [(0, 3, 77), (3, 3, 74), (6, 2, 70), (8, 4, 74), (12, 4, 77)],
    [(0, 4, 76), (4, 4, 80), (8, 4, 83), (12, 4, 80)],
]

bass, sub, stabs, lead, arp, pad = (np.zeros(L) for _ in range(6))
kick, clap, hats, crash, riser = (np.zeros(L) for _ in range(5))
duck = np.ones(L)

def kick_hit(t, amp=1.0):
    n = int(0.38 * SR); tt = np.arange(n) / SR
    f = 48 + 150 * np.exp(-tt * 35)
    k = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 8)
    k += hp(rng.standard_normal(n), 3000) * np.exp(-tt * 180) * 0.35  # clic de ataque
    add(kick, t, np.tanh(k * 2.2) * 0.9 * amp)
    i0 = int(t * SR); dl = min(int(0.28 * SR), L - i0)
    if dl > 0: duck[i0:i0 + dl] = np.minimum(duck[i0:i0 + dl], 1 - 0.7 * np.exp(-np.arange(dl) / SR * 11))
def clap_hit(t, amp=1.0):
    n = int(0.32 * SR); tt = np.arange(n) / SR
    noise = bp(rng.standard_normal(n), 900, 4500)
    e = np.exp(-tt * 18)
    for d in (0.0, 0.011, 0.022): e += (tt >= d) * np.exp(-np.maximum(tt - d, 0) * 220) * 0.8
    tone = np.sin(2 * np.pi * 200 * tt) * np.exp(-tt * 35) * 0.5
    add(clap, t, (noise * e * 0.5 + tone) * 0.6 * amp)
def hat(t, amp, open_=False):
    n = int((0.22 if open_ else 0.05) * SR); tt = np.arange(n) / SR
    add(hats, t, hp(rng.standard_normal(n), 7500) * np.exp(-tt * (14 if open_ else 90)) * amp)

for b, sec in enumerate(SECTIONS):
    t0 = b * BAR; c = CH[b % 8]; inb = b - SECTIONS.index(sec)  # compás dentro de la sección
    # Crash al empezar sección
    if inb == 0 and sec != 'intro':
        n = int(2.2 * SR); tt = np.arange(n) / SR
        add(crash, t0, hp(rng.standard_normal(n), 5000) * np.exp(-tt * 2.2) * 0.22)
    # ---- Bajo: dos sierras desafinadas, filtro que se abre en cada nota, saturado; sub en seno
    if sec != 'break':
        open_ = 0.35 + 0.65 * (inb / 4 if sec == 'intro' else 1)
        for s in range(16):
            m = ROOT[c] + BASSPAT[s]; f = mtof(m)
            n = int(STEP * SR * 0.95); tt = np.arange(n) / SR
            raw = saw(f * 0.996, n, rng.random()) + saw(f * 1.004, n, rng.random())
            fc = 150 + (2200 * ACC[s] * open_) * np.exp(-tt * 28)
            sig = np.tanh(svf_lp(raw, fc, 0.22) * 3.4) * adsr(n, 0.002, 0.08, 0.7, 0.01)
            add(bass, t0 + s * STEP, sig * 0.3)
            if BASSPAT[s] == 0:
                add(sub, t0 + s * STEP, np.sin(2 * np.pi * f / 2 * tt) * adsr(n, 0.003, 0.05, 0.8, 0.01) * 0.32)
    else:
        # puente: notas largas de bajo, tensión
        n = int(BAR * SR); tt = np.arange(n) / SR; f = mtof(ROOT[c])
        raw = saw(f * 0.996, n) + saw(f * 1.004, n)
        add(bass, t0, np.tanh(svf_lp(raw, 300 + 900 * (tt / BAR), 0.2) * 2) * adsr(n, 0.05, 0.3, 0.7, 0.1) * 0.25)
    # ---- Acordes cortados (stabs) en A y A'
    if sec in ('A', 'A2'):
        for s in (0, 3, 6, 10, 12):
            n = int(0.18 * SR); tt = np.arange(n) / SR
            sig = sum(saw(mtof(m + 12) * dt, n, rng.random()) for m in CHORD[c] for dt in (0.995, 1.005))
            add(stabs, t0 + s * STEP, lp(np.tanh(sig * 0.6), 2600) * np.exp(-tt * 16) * 0.09)
    # ---- Colchón en puente y B
    if sec in ('break', 'B'):
        n = int((BAR + 0.5) * SR)
        e = adsr(n, 0.4, 0.5, 0.8, 0.5)
        for m in CHORD[c]:
            for dt in (0.993, 1.007):
                add(pad, t0, saw(mtof(m) * dt, n, rng.random()) * e * 0.035)
    # ---- Arpegio rápido en B y A'
    if sec in ('B', 'A2'):
        tones = CHORD[c] + [CHORD[c][0] + 12]
        pat = [0, 1, 2, 3, 2, 1, 2, 3]
        for s in range(16):
            m = tones[pat[s % 8]] + 12; n = int(STEP * SR * 1.3); tt = np.arange(n) / SR
            sq = np.sign(np.sin(2 * np.pi * mtof(m) * tt))
            add(arp, t0 + s * STEP, sq * np.exp(-tt * 22) * (0.05 if sec == 'B' else 0.06))
    # ---- Melodía principal en B: sierra saturada con vibrato
    if sec == 'B':
        for st, du, m in MEL[b % 8]:
            n = int((du * STEP + 0.12) * SR); tt = np.arange(n) / SR
            vib = 1 + 0.006 * np.sin(2 * np.pi * 6 * tt) * np.clip(tt * 4 - 0.5, 0, 1)
            ph = np.cumsum(mtof(m) * vib) / SR
            raw = (2 * (ph % 1) - 1) + (2 * ((ph * 1.005) % 1) - 1) * 0.7 + (2 * ((ph * 0.5) % 1) - 1) * 0.4
            add(lead, t0 + st * STEP, np.tanh(raw * 1.6) * adsr(n, 0.01, 0.15, 0.8, 0.1) * 0.085)
    # ---- Batería
    for q in range(4):
        tb = t0 + q * BEAT
        if sec == 'break':
            if q == 0: kick_hit(tb, 0.8)
            if q == 2: clap_hit(tb, 0.8)
        elif sec == 'intro':
            kick_hit(tb, 0.9)
        else:
            kick_hit(tb)
            if q in (1, 3): clap_hit(tb)
        for s in range(4):
            if sec == 'break' and s % 2: continue
            vel = (0.05, 0.03, 0.08, 0.03)[s]
            if sec == 'A2' and s == 2: hat(tb + s * STEP, 0.07, True)
            else: hat(tb + s * STEP, vel * (0.7 if sec == 'intro' else 1))
    # redoble de palmas al final del puente
    if sec == 'break' and inb == 3:
        for s in range(8, 16): clap_hit(t0 + s * STEP, 0.25 + 0.06 * (s - 8))

# Subida de ruido en el puente (4 compases)
bi = SECTIONS.index('break'); n = int(4 * BAR * SR); tt = np.arange(n) / SR
noise = rng.standard_normal(n); r = np.zeros(n); CH_N = 2048
for k in range(0, n, CH_N):
    fc = 400 + 7000 * (k / n) ** 2
    r[k:k + CH_N] = bp(noise[k:k + CH_N], fc * 0.7, min(fc * 1.4, 18000))
add(riser, bi * BAR, r * (tt / tt[-1]) ** 2 * 0.25)

bass *= 0.5 + 0.5 * duck; sub *= 0.4 + 0.6 * duck; pad *= duck; stabs *= 0.6 + 0.4 * duck
lead = lp(lead, 5000)

def delay(x, sec, fb, mix):
    d = int(sec * SR); y = x.copy()
    for k in range(1, 6):
        if d * k < len(x): y[d * k:] += x[:-d * k] * (fb ** k)
    return x * (1 - mix) + y * mix
arpL, arpR = delay(arp, BEAT * 0.75, 0.35, 0.45), delay(arp, BEAT * 0.5, 0.35, 0.45)
leadL, leadR = delay(lead, BEAT * 0.75, 0.25, 0.3), delay(lead, BEAT * 0.5, 0.25, 0.3)

nIR = int(1.8 * SR); tIR = np.arange(nIR) / SR
irL = lp(rng.standard_normal(nIR) * np.exp(-tIR * 3.2), 6000) / 30
irR = lp(rng.standard_normal(nIR) * np.exp(-tIR * 3.2), 6000) / 30
send = pad + lead * 0.7 + clap * 0.5 + stabs * 0.4 + arp * 0.4
revL, revR = fftconvolve(send, irL)[:L], fftconvolve(send, irR)[:L]

drums = kick + clap + hats + crash
left = bass + sub + stabs + pad + arpL * 0.9 + arpR * 0.3 + leadL + drums + riser + revL * 0.45
right = bass + sub + stabs + pad + arpR * 0.9 + arpL * 0.3 + leadR + drums + riser + revR * 0.45
mix = np.stack([left, right], 1)
mix[:TAIL] += mix[N:N + TAIL]
mix = mix[:N]
mix = hp(mix.T, 28).T
mix = np.tanh(mix * 1.1)
mix /= np.abs(mix).max() / 0.85
wavfile.write('cd-tension.wav', SR, (mix * 32767).astype(np.int16))
for i in range(0, BARS, 4):
    seg = mix[int(i * BAR * SR):int((i + 4) * BAR * SR)]
    print(i, SECTIONS[i], round(20 * np.log10(np.sqrt((seg ** 2).mean())), 1))
print('dur', N / SR)
