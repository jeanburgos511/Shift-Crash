// Audio 100% sintético (Web Audio API). Sin archivos externos.
let ctx = null, master = null, eng = null, engG = null, noiseBuf = null, muted = false, held = false;

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    eng = ctx.createOscillator(); eng.type = 'sawtooth'; eng.frequency.value = 48;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 360;
    engG = ctx.createGain(); engG.gain.value = 0;
    eng.connect(lp); lp.connect(engG); engG.connect(master); eng.start();
    if (held) ctx.suspend().catch(() => {});
  } catch (e) { ctx = null; return false; }
  return true;
}

function tone(f1, f2, dur, type = 'square', vol = 0.2, delay = 0) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f1, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.03);
}

function noise(dur, vol = 0.3, freq = 1200, delay = 0) {
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.03);
}

const SFX = {
  ui: () => tone(520, 760, 0.07, 'square', 0.1),
  couple: () => { tone(180, 120, 0.08, 'square', 0.18); tone(420, 640, 0.1, 'triangle', 0.14, 0.06); },
  uncouple: () => { tone(300, 90, 0.16, 'sawtooth', 0.16); noise(0.08, 0.14, 2000); },
  pickup: () => tone(780, 1320, 0.09, 'triangle', 0.12),
  zone: () => [660, 880, 1320].forEach((f, i) => tone(f, f, 0.12, 'square', 0.11, i * 0.07)),
  smash: () => { noise(0.25, 0.4, 700); tone(140, 50, 0.2, 'sawtooth', 0.22); },
  bump: () => tone(120, 60, 0.12, 'square', 0.22),
  land: () => noise(0.08, 0.16, 300),
  crash: () => { noise(0.6, 0.5, 500); tone(200, 35, 0.5, 'sawtooth', 0.28); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.16, 'square', 0.13, i * 0.09)),
  buy: () => { tone(440, 880, 0.12, 'triangle', 0.16); tone(880, 1320, 0.14, 'triangle', 0.16, 0.1); },
  rescue: () => tone(200, 900, 0.35, 'triangle', 0.18),
};

export const Sfx = {
  unlock() { if (ensure() && ctx.state === 'suspended' && !held) ctx.resume().catch(() => {}); },
  play(n) { if (muted || held || !ctx || !SFX[n]) return; try { SFX[n](); } catch (e) {} },
  setMuted(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.02); },
  get muted() { return muted; },
  // Suspende todo el audio (anuncios, pausa, pestaña oculta).
  hold(h) { held = h; if (!ctx) return; (h ? ctx.suspend() : ctx.resume()).catch(() => {}); },
  engine(n, on) {
    if (!ctx || !engG) return;
    const t = ctx.currentTime;
    eng.frequency.setTargetAtTime(48 + n * 90, t, 0.08);
    engG.gain.setTargetAtTime(on && !muted ? 0.05 + 0.05 * n : 0, t, 0.1);
  },
};
