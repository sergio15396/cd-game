# CyberDungeon · músicas de final (victoria y derrota), originales y generadas por síntesis.
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile
SR = 44100
rng = np.random.default_rng(5)
def mtof(m): return 440 * 2 ** ((m - 69) / 12)
def lp(x, f): return sosfilt(butter(2, f, 'low', fs=SR, output='sos'), x)
def hp(x, f): return sosfilt(butter(2, f, 'high', fs=SR, output='sos'), x)
def saw(f, n): t = np.arange(n) / SR; return 2 * ((t * f + rng.random()) % 1) - 1
def env(n, a, r):
    e = np.ones(n); na = int(a * SR); nr = int(r * SR)
    if na: e[:na] = np.linspace(0, 1, na)
    if nr: e[-nr:] *= np.linspace(1, 0, nr) ** 2
    return e
def add(buf, t, sig):
    i = int(t * SR); sig = sig[:len(buf) - i]; buf[i:i + len(sig)] += sig
def chord(buf, t, notes, dur, vol, cut=2200):
    n = int(dur * SR)
    for m in notes:
        for d in (0.995, 1.005): add(buf, t, lp(saw(mtof(m) * d, n), cut) * env(n, 0.05, dur * 0.5) * vol)
def lead(buf, t, m, dur, vol):
    n = int(dur * SR); tt = np.arange(n) / SR
    ph = np.cumsum(mtof(m) * (1 + 0.005 * np.sin(2 * np.pi * 6 * tt))) / SR
    add(buf, t, lp(np.tanh(((ph % 1) * 2 - 1) * 1.3) * 0.7 + np.sin(2 * np.pi * ph) * 0.5, 4000) * env(n, 0.01, min(0.3, dur * 0.6)) * vol)
def kick(buf, t, v=0.9):
    n = int(0.4 * SR); tt = np.arange(n) / SR
    add(buf, t, np.sin(2 * np.pi * np.cumsum(50 + 120 * np.exp(-tt * 30)) / SR) * np.exp(-tt * 7) * v)
def crash(buf, t, v=0.25):
    n = int(2.5 * SR); tt = np.arange(n) / SR; add(buf, t, hp(rng.standard_normal(n), 5000) * np.exp(-tt * 1.8) * v)
def finish(buf, path):
    nIR = int(2.2 * SR); tIR = np.arange(nIR) / SR
    ir = lp(rng.standard_normal(nIR) * np.exp(-tIR * 2.5), 6000) / 30
    wet = fftconvolve(buf, ir)[:len(buf)]
    l, r = buf + wet * 0.5, buf + np.roll(wet, 400) * 0.5
    mix = np.stack([l, r], 1); mix = hp(mix.T, 30).T; mix = np.tanh(mix); mix /= np.abs(mix).max() / 0.85
    n = len(mix); fade = int(1.0 * SR); mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
    wavfile.write(path, SR, (mix * 32767).astype(np.int16))

# Victoria: fanfarria en La mayor, arpegios que suben, acordes brillantes y redobles
B = 60 / 120
v = np.zeros(int(11 * SR))
for i, m in enumerate([69, 73, 76, 81, 76, 81, 85, 88]): lead(v, i * B / 2, m, B / 2 * 0.95, 0.12)
prog = [([57, 61, 64, 69], 4 * B), ([54, 57, 61, 66], 2 * B), ([50, 54, 57, 62], 2 * B), ([52, 56, 59, 64], 2 * B), ([57, 61, 64, 69, 73], 6 * B)]
t = 4 * B
for notes, d in prog:
    chord(v, t, notes, d, 0.045, 3000); kick(v, t); t += d
for k in range(8): kick(v, 4 * B + k * B, 0.6)
mel = [(76, 1), (78, 0.5), (80, 0.5), (81, 2), (78, 1), (81, 1), (83, 1), (85, 3)]
t = 4 * B
for m, d in mel: lead(v, t, m, d * B, 0.11); t += d * B
crash(v, 4 * B); crash(v, 14 * B, 0.3)
finish(v, 'cd-victory.wav')

# Derrota: La menor lenta, notas que caen y un acorde grave que se apaga
B = 60 / 70
d = np.zeros(int(12 * SR))
prog = [([57, 60, 64], 2 * B), ([53, 57, 60], 2 * B), ([50, 53, 57], 2 * B), ([45, 52, 57, 60], 6 * B)]
t = 0
for notes, du in prog: chord(d, t, notes, du * 1.1, 0.05, 1200); t += du
t = 0
for m, du in [(76, 1), (74, 1), (72, 1), (69, 1), (65, 1), (64, 1), (62, 2), (57, 4)]: lead(d, t, m, du * B, 0.08); t += du * B
for k in (0, 2, 4, 6): kick(d, k * B, 0.5)
finish(d, 'cd-defeat.wav')
print('ok')
