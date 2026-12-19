import { PokiBridge as P } from './pokiBridge.js';
import { Sfx } from './audio.js';
import { LEVELS, buildLevel } from './levels.js';

const $ = s => document.querySelector(s);
const cv = $('#c'), cx = cv.getContext('2d', { alpha: false });
const ui = $('#ui'), hud = $('#hud'), touchUI = $('#touch'), hint = $('#hint'), wipeEl = $('#wipe');
const G = 1100, L = 44, DT = 1 / 120;
const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;

// ---------- Guardado ----------
const KEY = 'shiftcrash.v1';
const save = { credits: 0, unlocked: 1, muted: false, up: { m: 0, b: 0, g: 0 } };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s) {
    save.credits = s.credits | 0; save.muted = !!s.muted;
    save.unlocked = Math.max(1, Math.min(LEVELS.length, s.unlocked | 0));
    for (const k of ['m', 'b', 'g']) save.up[k] = Math.max(0, Math.min(4, (s.up && s.up[k]) | 0));
  }
} catch (e) {}
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) {} };

const UPS = [
  { id: 'm', name: 'Motor', desc: 'Más aceleración y velocidad punta', cost: [60, 110, 180, 260] },
  { id: 'b', name: 'Freno y estabilidad', desc: 'Frenada más fuerte y mejor control en el aire', cost: [50, 100, 160, 240] },
  { id: 'g', name: 'Imán de carga', desc: 'Atrae los créditos desde más lejos', cost: [40, 90, 150, 220] },
];
const accel = () => 2200 * (1 + 0.14 * save.up.m);
const maxV = () => 520 + 40 * save.up.m;
const brakeK = () => 1.6 + 0.45 * save.up.b;
const airK = () => 0.3 + 0.1 * save.up.b;
const magR = () => 34 + 42 * save.up.g;

// ---------- Estado ----------
let S = 1, VW = 960, VH = 540, skyG = null;
let lv, tr, cam = { x: 0, y: 0 }, t = 0, inv = 0, shake = 0, safe = [], safeT = 0;
let state = 'menu', panel = 'none', paused = false, adActive = false, waiting = true, busy = false;
let lvIdx = 0, failStreak = 0, earned = 0, lastWhy = '', shopFrom = 'menu';
let uncoupleCooldown = 0;
const ANGLE_LIMIT = 0.62;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const smoothAngle = (current, target, dt, rate = 10) => {
  target = clamp(target, -ANGLE_LIMIT, ANGLE_LIMIT);
  return clamp(current + angleDelta(current, target) * Math.min(1, dt * rate), -ANGLE_LIMIT, ANGLE_LIMIT);
};
const run = { rescue: false };
let clearInfo = { base: 0, doubled: false };
const parts = [], texts = [], deliveries = [];
const HB = [.5, .9, .6, 1, .7, .4, .95, .55, .8, .45, .75, .65];

// ---------- Canvas responsivo (DPR limitado) ----------
function resize() {
  let d = Math.min(window.devicePixelRatio || 1, 2);
  const w = innerWidth, h = innerHeight, maxPx = 2.2e6;
  if (w * h * d * d > maxPx) d = Math.sqrt(maxPx / (w * h));
  cv.width = Math.max(2, Math.round(w * d)); cv.height = Math.max(2, Math.round(h * d));
  S = Math.min(cv.height / 540, cv.width / 640);
  VW = cv.width / S; VH = cv.height / S;
  skyG = cx.createLinearGradient(0, 0, 0, cv.height);
  skyG.addColorStop(0, '#0e2229'); skyG.addColorStop(.7, '#1f4d56'); skyG.addColorStop(1, '#2d6b6a');
}
addEventListener('resize', resize);

// ---------- Mundo ----------
function groundAt(x) {
  // Solo existe suelo dentro de la proyección horizontal real de un segmento.
  // No extender los extremos: hacerlo rellenaba artificialmente los huecos.
  for (const s of lv.segs) {
    if (x < s.x1 || x > s.x2) continue;
    const k = (x - s.x1) / Math.max(1e-6, s.x2 - s.x1);
    return { y: s.y1 + (s.y2 - s.y1) * k, nx: s.nx, ny: s.ny };
  }
  return null;
}
const chain = () => { const c = [tr[0]]; for (let i = 1; i < tr.length; i++) if (tr[i].att && tr[i].alive) c.push(tr[i]); return c; };

function loadAttempt() {
  lv = buildLevel(LEVELS[lvIdx], lvIdx);
  t = 0; inv = 0; earned = 0; safe = []; safeT = 0; shake = 0; uncoupleCooldown = 0;
  parts.length = 0; texts.length = 0; deliveries.length = 0;
  tr = [{ h: 1, r: 16, im: .5, vx: 0, vy: 0, ang: 0, visAng: 0 }];
  for (let i = 0; i < 3; i++) tr.push({ h: 0, r: 13, im: 1, att: true, alive: true, vx: 0, vy: 0, a: 0, ang: 0, visAng: 0 });
  tr.forEach((p, i) => { p.x = 140 - i * L; const g = groundAt(p.x); p.y = (g ? g.y : 0) - p.r; p.ang = 0; p.visAng = 0; p.px = p.x; p.py = p.y; });
  cam.x = tr[0].x - VW * .33; cam.y = tr[0].y - VH * .62;
  $('#hSector').textContent = `Sector ${lvIdx + 1}: ${lv.name}`;
}

// ---------- Efectos ----------
function spawn(x, y, n, col, sp, life, g = 600, z = 3) {
  for (let i = 0; i < n && parts.length < 260; i++) {
    const a = Math.random() * 6.283, s = sp * (.3 + Math.random() * .7);
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - sp * .3, l: life * (.6 + Math.random() * .4), m: life, g, z, c: col });
  }
}
const sparks = (x, y, n) => spawn(x, y, n, '#ffd35a', 260, .45, 700, 2.5);
const dust = (x, y, n) => spawn(x, y, n, '#8fa9a5', 90, .5, -40, 5);
function gain(n, x, y) {
  save.credits += n; earned += n;
  texts.push({ x, y: y - 24, t: 1, s: '+' + n, c: '#ffb81c' });
}

// ---------- Simulación ----------
function dir() { return ((keys.r || tch.r) ? 1 : 0) - ((keys.l || tch.l) ? 1 : 0); }

function link(a, b, dt) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-4, nx = dx / d, ny = dy / d;
  const invMass = a.im + b.im;
  // Corrige solo la velocidad relativa; la distancia se resuelve con posición.
  // Evita acumular grandes impulsos verticales al iterar varias veces por frame.
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  const lam = clamp(-rel / invMass, -220, 220);
  a.vx -= lam * a.im * nx; a.vy -= lam * a.im * ny;
  b.vx += lam * b.im * nx; b.vy += lam * b.im * ny;
  const error = d - L;
  if (Math.abs(error) > .05) {
    const correction = clamp(error * .18, -2.5, 2.5) / invMass;
    a.x += nx * correction * a.im; a.y += ny * correction * a.im;
    b.x -= nx * correction * b.im; b.y -= ny * correction * b.im;
  }
}

function destroyWagon(p) {
  if (!p.alive) return;
  p.alive = false; p.att = false;
  spawn(p.x, p.y, 14, '#2fb89a', 220, .7, 800, 4); sparks(p.x, p.y, 8);
  shake = Math.max(shake, 6); Sfx.play('bump');
}

function step(dt) {
  t += dt; if (inv > 0) inv -= dt;
  uncoupleCooldown = Math.max(0, uncoupleCooldown - dt);
  const h = tr[0], inp = (state === 'play' && !waiting && !h.dead) ? dir() : 0;
  for (const p of tr) { p.px = p.x; p.py = p.y; }
  for (const p of tr) if (p.alive !== false) p.vy += G * dt;
  const mv = maxV();
  if (inp) {
    let a = accel();
    const reversing = Math.sign(h.vx) === -inp && Math.abs(h.vx) > 20;
    if (reversing) a *= brakeK();
    if (!h.gnd) a *= airK();
    if (inp * h.vx < mv) h.vx += inp * a * dt;
    // No recortar vy directamente: en una pendiente eso introduce un salto
    // artificial en el eje vertical. El frenado actúa únicamente en vx.
  }
  if (Math.abs(h.vx) > mv * 1.55) h.vx = Math.sign(h.vx) * mv * 1.55;
  for (const p of tr) {
    if (p.alive === false || !p.gnd) continue;
    p.vx *= 1 - (p.h ? (inp ? 0 : .9) : .25) * dt;
  }
  const ch = chain();
  for (let it = 0; it < 8; it++) for (let i = 1; i < ch.length; i++) link(ch[i - 1], ch[i], dt);

  for (const s of lv.spikes) {
    const ph = (t + s.ph) % s.per;
    s.h += ((ph < s.per * .5 ? 1 : 0) - s.h) * Math.min(1, dt * 18);
    s.warn = ph > s.per - .45;
  }
  for (const p of tr) {
    if (p.alive === false) continue;
    p.x += p.vx * dt; p.y += p.vy * dt; p.gnd = false;
    // Si la cabeza entra en un hueco mientras desciende, toda la formación cae
    // unida: los vagones no se destruyen por separado ni recuperan apoyo.
    if (state === 'play' && !groundAt(p.x) && p.vy > 0) {
      // Si una unidad de la formación queda sin superficie al descender,
      // la cadena acoplada pierde apoyo y cae; una unidad libre cae sola.
      const attached = chain();
      if (attached.includes(p)) {
        for (const unit of attached) unit.forcedFall = true;
      } else p.forcedFall = true;
    }
    const g = p.forcedFall ? null : groundAt(p.x);
    if (g) {
      const pen = p.y + p.r - g.y;
      if (pen > -8) p.gnd = true;
      if (pen > 0) {
        p.y = g.y - p.r;
        const vn = p.vx * g.nx + p.vy * g.ny;
        if (vn < 0) {
          p.vx -= vn * g.nx; p.vy -= vn * g.ny;
          if (p.h && -vn > 380) { dust(p.x, p.y + p.r, 6); Sfx.play('land'); shake = Math.max(shake, 3); }
        }
      }
      p.ang = smoothAngle(p.ang || 0, Math.atan2(g.nx, -g.ny), dt, 12);
    }
    // Sin apoyo real, el vehículo pierde gradualmente el impulso horizontal.
    // La gravedad sigue actuando incluso si todavía hay una plataforma más adelante.
    if (!p.gnd) {
      p.vx *= Math.exp(-1.35 * dt);
      if (p.h) p.vy += 180 * dt;
    }
    const airAngle = p.h
      ? Math.atan2(-p.vy, Math.max(80, Math.abs(p.vx))) * Math.sign(p.vx || 1)
      : Math.atan2(p.vy, Math.max(80, Math.abs(p.vx))) * Math.sign(p.vx || 1);
    p.visAng = smoothAngle(p.visAng || 0, p.gnd ? p.ang : airAngle, dt, p.h ? 8 : 7);
    for (const w of lv.walls) {
      if (w.broken) continue;
      const top = w.y - w.h;
      if (p.x + p.r > w.x && p.x - p.r < w.x + w.w && p.y + p.r > top && p.y - p.r < w.y) {
        if (p.h && Math.abs(p.vx) > 340) {
          // Recupera la mecánica original: a suficiente velocidad la
          // locomotora rompe el muro naranja y conserva parte del impulso.
          w.broken = true; p.vx *= .8; shake = 11; Sfx.play('smash');
          spawn(w.x + w.w / 2, w.y - w.h / 2, 22, '#c4622d', 330, .8, 900, 4);
          sparks(w.x, w.y - 40, 10);
          if (state === 'play') gain(10, w.x, w.y - w.h);
        } else if (p.h) {
          // Si la locomotora llega demasiado lento, el impacto termina el intento.
          sparks(p.x, p.y, 16);
          crash('La locomotora amarilla no tuvo velocidad suficiente para romper el muro naranja.');
        } else {
          const left = p.x < w.x + w.w / 2;
          p.x = left ? w.x - p.r : w.x + w.w + p.r;
          if (p.vx * (left ? 1 : -1) > 0) {
            if (p.h && Math.abs(p.vx) > 150) { shake = Math.max(shake, 7); Sfx.play('bump'); sparks(p.x, p.y, 6); }
            p.vx *= -.25;
          }
        }
      }
    }
    if (inv <= 0) for (const s of lv.spikes) {
      if (s.h > .6 && p.x > s.x - p.r * .4 && p.x < s.x + s.w + p.r * .4 && p.y + p.r > s.y - 22) {
        if (p.h) { if (state === 'play') { sparks(p.x, p.y, 16); crash('Las púas te alcanzaron.'); } } else destroyWagon(p);
      }
    }
    if (p.y > lv.killY) {
      if (p.h) {
        if (state === 'play') {
          // El vehículo amarillo es la unidad principal: al caer, arrastra al resto del tren.
          for (const wagon of tr.slice(1)) {
            if (!wagon.alive) continue;
            wagon.att = false; wagon.forcedFall = true; wagon.gnd = false;
            wagon.vx = h.vx * .65; wagon.vy = Math.max(wagon.vy, 120);
          }
          crash('El vehículo principal cayó al vacío.');
        }
      } else if (!p.forcedFall) destroyWagon(p);
    }
  }
  // Orden físico fijo y separación mínima: amarillo primero y cada vagón
  // detrás del anterior. La distancia evita que los sprites se superpongan.
  const orderedTrain = chain();
  for (let i = 1; i < orderedTrain.length; i++) {
    const front = orderedTrain[i - 1], rear = orderedTrain[i];
    const minGap = L;
    if (rear.x > front.x - minGap) {
      rear.x = front.x - minGap;
      if (rear.vx > front.vx) rear.vx = front.vx;
    }
  }
  if (h.gnd && Math.abs(h.vx) > 150 && Math.random() < dt * 40) dust(h.x - Math.sign(h.vx) * 14, h.y + 14, 1);
  if (state !== 'play') return;

  const nc = chain().length - 1;
  for (const pk of lv.pick) {
    if (pk.got) continue;
    const dx = h.x - pk.x, dy = h.y - pk.y, d = Math.hypot(dx, dy);
    const mx = h.x - h.px, my = h.y - h.py, m2 = mx * mx + my * my;
    const u = m2 > 1e-6 ? clamp(((pk.x - h.px) * mx + (pk.y - h.py) * my) / m2, 0, 1) : 1;
    const sweptD = Math.hypot(pk.x - (h.px + mx * u), pk.y - (h.py + my * u));
    const travel = Math.hypot(mx, my);
    const magnet = magR() + 30 + Math.min(28, travel * .12);
    // La imantación no equivale a recoger: exige proximidad vertical y física.
    const inMagnetLane = Math.abs(dy) < 54;
    const pickupRadius = 26;

    if (sweptD < pickupRadius || d < pickupRadius) {
      pk.got = true;
      gain(3, pk.x, pk.y);
      Sfx.play('pickup');
      continue;
    }

    if (d < magnet && inMagnetLane) {
      const k = Math.min(.34, dt * (5 + save.up.g * 1.5) + travel / 1800);
      pk.x += dx * k;
      pk.y += dy * k;
    }
  }
  for (const z of lv.zones) {
    // La entrega empieza al entrar en la estación: así el paquete recorre
    // una distancia visible desde el vagón hasta el andén.
    if (!z.dropped && h.x > z.x1) {
      z.dropped = true;
      const attached = chain();
      const tail = attached[attached.length - 1] || h;
      // El paquete se representa como una animación independiente: ningún
      // vagón se desacopla ni cambia de lugar al atravesar la estación.
      deliveries.push({ fromX: tail.x, fromY: tail.y - 12, toX: (z.x1 + z.x2) / 2 - 12, toY: z.y - 34, t: 0, duration: 1.35 });
    }
    if (!z.paid && h.x > z.x2) {
      z.paid = true;
      const n = 25 + 15 * nc; gain(n, h.x, h.y); Sfx.play('zone'); sparks(h.x, h.y, 10);
      texts.push({ x: h.x, y: h.y - 52, t: 1.2, s: 'Carga entregada', c: '#3ad1b0' });
    }
  }
  safeT -= dt;
  if (safeT <= 0 && h.gnd) { safeT = .3; safe.push({ x: h.x, y: h.y }); if (safe.length > 12) safe.shift(); }
  if (h.x > lv.finishX) win();
}

function updFx(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.l -= dt;
    if (p.l <= 0) { parts.splice(i, 1); continue; }
    p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (let i = texts.length - 1; i >= 0; i--) { const q = texts[i]; q.t -= dt; q.y -= 30 * dt; if (q.t <= 0) texts.splice(i, 1); }
  for (let i = deliveries.length - 1; i >= 0; i--) {
    deliveries[i].t += dt;
    if (deliveries[i].t >= deliveries[i].duration) deliveries.splice(i, 1);
  }
  shake = Math.max(0, shake - dt * 40);
  const h = tr[0], tx = h.x - VW * .33 + h.vx * .25, ty = h.y - VH * .62, k = Math.min(1, dt * 5);
  cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
}

// ---------- Acciones de juego ----------
function couple() {
  if (state !== 'play' || paused || adActive || busy) return;
  if (waiting) return startPlay();
  // El cooldown bloquea tanto desacoplar como volver a acoplar por rebote.
  if (uncoupleCooldown > 0) return;
  const ch = chain(), tail = ch[ch.length - 1];
  let best = null, bd = 130;
  for (const w of tr) {
    if (w.h || !w.alive || w.att) continue;
    const d = Math.hypot(w.x - tail.x, w.y - tail.y);
    if (d < bd) { bd = d; best = w; }
  }
  if (best) { best.att = true; Sfx.play('couple'); sparks(best.x, best.y, 8); }
  else if (ch.length > 1 && uncoupleCooldown <= 0) {
    const w = ch[ch.length - 1], h = tr[0];
    const forward = Math.sign(h.vx) || dir() || 1;

    w.att = false;
    // Reacción opuesta: conserva el movimiento del tren y separa el vagón
    // hacia atrás, independientemente del sentido de marcha.
    w.vx -= forward * 180;
    w.vy += 90;

    // Impulso fuerte de avance y salto: el vagón liberado transfiere
    // energía a la cabeza para cruzar huecos y alcanzar créditos elevados.
    h.vx = clamp(h.vx + forward * 260, -maxV() * 1.45, maxV() * 1.45);
    h.vy = Math.min(h.vy - 230, -230);
    uncoupleCooldown = .55;
    Sfx.play('uncouple'); sparks(w.x, w.y, 8); sparks(h.x, h.y, 4);
  }
}

function startPlay() { waiting = false; hint.textContent = ''; P.gameplayStart(); }

function crash(why) {
  if (state !== 'play') return;
  state = 'fail'; lastWhy = why;
  const h = tr[0]; h.dead = true;
  spawn(h.x, h.y, 30, '#ffb81c', 380, .9, 900, 4); sparks(h.x, h.y, 20);
  shake = 16; Sfx.play('crash'); P.gameplayStop();
  failStreak++; persist();
  setTimeout(() => { if (state === 'fail' && panel === 'none') showFail(); }, 550);
}

function win() {
  if (state !== 'play') return;
  state = 'clear'; P.gameplayStop(); Sfx.play('win');
  const n = chain().length - 1, h = tr[0];
  gain(60 + 25 * lvIdx + 20 * n, h.x, h.y);
  clearInfo = { base: earned, doubled: false, adShown: false };
  save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, lvIdx + 2));
  persist(); failStreak = 0; shake = 6;
  for (let i = 0; i < 5; i++) spawn(h.x, h.y - 40, 10, ['#ffb81c', '#3ad1b0', '#ff5a36'][i % 3], 420, 1.1, 700, 4);
  setTimeout(() => { if (state === 'clear') showClear(); }, 600);
}

function doRescue() {
  // Busca un bloque continuo con apoyo real bajo cada unidad; así ningún
  // vagón reaparece colgando sobre un hueco tras el anuncio de rescate.
  const s = safe.length ? safe[Math.max(0, safe.length - 5)] : { x: 140, y: 0 };
  const formation = tr.filter(p => p.alive !== false || p.h);
  let rescueX = 140;
  const startX = Math.max(140, s.x - 90);
  for (let candidate = startX; candidate >= 140; candidate -= 4) {
    const supported = formation.every((p, i) => !!groundAt(candidate - i * L));
    if (supported) { rescueX = candidate; break; }
  }
  formation.forEach((p, i) => {
    p.dead = false; p.vx = p.vy = 0; p.forcedFall = false;
    p.alive = true; p.att = !p.h;
    p.x = rescueX - i * L;
    const g = groundAt(p.x);
    p.y = g.y - p.r - 2;
    p.gnd = true;
  });
  safe = safe.filter(point => point.x <= rescueX);
  inv = 1.5; state = 'play'; waiting = true; Sfx.play('rescue');
  hint.textContent = isTouch ? 'Toca ▶ para continuar' : 'Pulsa D o → para continuar';
  hud.hidden = false; touchUI.hidden = !isTouch;
}

function wipe() { wipeEl.classList.remove('on'); void wipeEl.offsetWidth; wipeEl.classList.add('on'); }

function goPlay() {
  P.gameplayStop(); hideUI(); state = 'play'; waiting = true; paused = false;
  loadAttempt(); wipe(); syncAudio();
  hud.hidden = false; touchUI.hidden = !isTouch;
  hint.textContent = isTouch ? 'Toca ▶ para arrancar. Acoplar suelta o recoge vagones.' : 'Pulsa D o → para arrancar. Espacio: acoplar o soltar vagón. R: reiniciar.';
}
function startRun(i) { lvIdx = i; run.rescue = false; failStreak = 0; goPlay(); }

function resetProgress() {
  if (busy || adActive) return;
  if (!confirm('¿Reiniciar todo el progreso? Se borrarán los créditos, niveles desbloqueados y mejoras.')) return;
  save.credits = 0;
  save.unlocked = 1;
  save.up.m = 0; save.up.b = 0; save.up.g = 0;
  persist();
  lvIdx = 0; failStreak = 0; run.rescue = false;
  showMenu();
}


// Reinicio instantáneo: nunca pasa por un anuncio recompensado.
function restart() {
  if (busy || adActive) return;
  if (state === 'play' && panel === 'none') { paused = false; goPlay(); }
  else if (state === 'fail' && panel !== 'shop') retry();
}

async function retry() {
  if (busy) return;
  if (failStreak >= 3) {
    busy = true; failStreak = 0; hideUI();
    try { await P.commercialBreak(); } finally { busy = false; }
  }
  goPlay();
}

async function rescue() {
  if (busy) return;
  busy = true; hideUI();
  let ok = false;
  try { ok = await P.rewardedBreak(); } catch (e) {}
  busy = false;
  if (ok) { failStreak = Math.max(0, failStreak - 1); doRescue(); }
  else showFail('El anuncio no estaba disponible. Puedes reintentar sin coste.');
}

async function doubleCredits() {
  if (busy || clearInfo.doubled) return;
  busy = true; hideUI();
  let ok = false;
  try { ok = await P.rewardedBreak(); } catch (e) {}
  busy = false;
  if (ok) {
    clearInfo.doubled = true; clearInfo.adShown = true;
    save.credits += clearInfo.base; earned += clearInfo.base; persist(); Sfx.play('buy');
  }
  showClear();
}

async function leaveClear(next) {
  if (busy) return;
  if (!clearInfo.adShown) {
    busy = true; hideUI();
    try { await P.commercialBreak(); } finally { busy = false; }
    clearInfo.adShown = true;
  }
  next();
}

function togglePause() {
  if (busy || adActive) return;
  if (!paused && state === 'play' && panel === 'none') {
    paused = true; P.gameplayStop(); syncAudio();
    panel_('pause', `<h2>Pausa</h2><button class="primary" data-a="resume">Continuar</button><button data-a="restart">Reiniciar sector</button><button data-a="menu">Menú</button>`);
  } else if (paused) {
    paused = false; hideUI(); syncAudio(); if (!waiting) P.gameplayStart();
  }
}
const syncAudio = () => Sfx.hold(paused || adActive || document.hidden);
function toggleMute() {
  save.muted = !save.muted; Sfx.setMuted(save.muted); persist();
  $('#bMute').textContent = save.muted ? '🔇' : '🔊';
}

// ---------- Paneles ----------
function panel_(name, html) {
  panel = name;
  ui.innerHTML = `<div class="panel">${html}<p class="keys">Teclado: ↑ / ↓ para recorrer las opciones · Enter o Espacio para elegir · Esc para volver.</p></div>`;
  ui.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}
function hideUI() { panel = 'none'; ui.innerHTML = ''; }

function showMenu() {
  state = 'menu'; paused = false; P.gameplayStop(); syncAudio();
  hud.hidden = true; touchUI.hidden = true; hint.textContent = '';
  lvIdx = Math.min(lvIdx, save.unlocked - 1); loadAttempt();
  const cur = Math.min(save.unlocked, LEVELS.length) - 1;
  const chips = LEVELS.map((l, i) => `<button class="chip" data-a="sector" data-i="${i}" ${i < save.unlocked ? '' : 'disabled'} aria-label="Sector ${i + 1}">${i + 1}</button>`).join('');
  panel_('menu', `<h1>Shift &amp; Crash</h1><div class="stripe"></div>
    <p class="lead">Conduce el tren-dron, suelta vagones para ganar velocidad y entrega la carga antes de que acabe el turno.</p>
    <button class="primary" data-a="sector" data-i="${cur}">Jugar sector ${cur + 1}</button>
    <div class="chips">${chips}</div>
    <button data-a="shop">Tienda: ${save.credits} créditos</button>
    <button data-a="resetProgress">Reiniciar todos los niveles y créditos</button>
    <p class="keys">A/D o ←/→: mover. Espacio: acoplar o soltar vagón. R: reiniciar. P: pausa. M: sonido.</p>`);
}

function showFail(msg) {
  state = 'fail'; if (msg) lastWhy = msg;
  panel_('fail', `<h2>Siniestro</h2><p>${lastWhy}</p>
    <button class="primary" data-a="retry">Reintentar</button>
    <button class="alt" data-a="rescue">Rescate: seguir desde aquí (anuncio)</button>
    <button data-a="shop">Tienda: ${save.credits} créditos</button><button data-a="menu">Menú</button>`);
}

function showClear() {
  const last = lvIdx >= LEVELS.length - 1;
  panel_('clear', `<h2>Sector completado</h2>
    <p>Créditos del sector: <b>${earned}</b>${clearInfo.doubled ? ' (duplicados)' : ''}. Total: ${save.credits}.</p>
    ${clearInfo.doubled ? '' : `<button class="alt" data-a="double">Duplicar créditos: +${clearInfo.base} (anuncio)</button>`}
    ${last ? '<p>Has completado todos los sectores.</p>' : '<button class="primary" data-a="next">Siguiente sector</button>'}
    <button data-a="repeatLevel">Repetir este sector</button>
    <button data-a="shop">Tienda</button><button data-a="menu">Menú</button>`);
}

function showShop(from) {
  if (from) shopFrom = from;
  const rows = UPS.map(u => {
    const lvl = save.up[u.id], max = lvl >= u.cost.length, c = u.cost[lvl];
    const pips = u.cost.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
    return `<div class="row"><b>${u.name}</b><span class="pips">${pips}</span><small>${u.desc}</small>
      <button data-a="buy" data-id="${u.id}" ${max || save.credits < c ? 'disabled' : ''}>${max ? 'Al máximo' : c + ' créditos'}</button></div>`;
  }).join('');
  panel_('shop', `<h2>Tienda</h2><p>Créditos: <b>${save.credits}</b></p>${rows}<button class="primary" data-a="back">Volver</button>`);
}
function buy(id) {
  const u = UPS.find(x => x.id === id), lvl = save.up[id];
  if (!u || lvl >= u.cost.length || save.credits < u.cost[lvl]) return;
  save.credits -= u.cost[lvl]; save.up[id]++; persist(); Sfx.play('buy'); showShop();
}
function back() { ({ menu: showMenu, fail: () => showFail(), clear: showClear })[shopFrom](); }

const ACT = {
  sector: b => startRun(+b.dataset.i),
  resetProgress,
  shop: () => showShop(panel),
  back, buy: b => buy(b.dataset.id), retry, rescue, double: doubleCredits,
  next: () => leaveClear(() => startRun(lvIdx + 1)),
  repeatLevel: () => startRun(lvIdx),
  menu: () => (state === 'clear' ? leaveClear(showMenu) : showMenu()),
  resume: togglePause,
  restart: () => { paused = false; goPlay(); },
};
ui.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b || busy || b.disabled) return;
  Sfx.unlock(); Sfx.play('ui'); b.blur();
  ACT[b.dataset.a](b);
});

// ---------- Entrada ----------
const keys = { l: 0, r: 0 }, tch = { l: 0, r: 0 };
addEventListener('keydown', e => {
  const k = e.code;
  if (panel !== 'none') {
    const options = [...ui.querySelectorAll('button:not(:disabled)')];
    const current = options.indexOf(document.activeElement);
    if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
    if ((k === 'ArrowDown' || k === 'ArrowRight') && options.length) {
      options[(current + 1 + options.length) % options.length].focus();
      return;
    }
    if ((k === 'ArrowUp' || k === 'ArrowLeft') && options.length) {
      options[(current <= 0 ? options.length : current) - 1].focus();
      return;
    }
    if ((k === 'Enter' || k === 'Space') && !e.repeat) {
      const target = options.includes(document.activeElement) ? document.activeElement : options[0];
      if (target && !busy) target.click();
      return;
    }
    if (k === 'KeyR' && !e.repeat && (panel === 'clear' || panel === 'fail' || panel === 'pause')) {
      startRun(lvIdx);
      return;
    }
    if (k === 'Escape' && !e.repeat) {
      if (panel === 'shop') back();
      else if (panel === 'pause') togglePause();
      else if (panel !== 'menu') {
        // Usa la acción visible para conservar los flujos de anuncios al salir del panel de victoria.
        const menuButton = ui.querySelector('[data-a="menu"]');
        if (menuButton) menuButton.click();
        else showMenu();
      }
      return;
    }
    if (k === 'KeyM' && !e.repeat) toggleMute();
    return;
  }
  if (['ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
  Sfx.unlock();
  if (k === 'ArrowLeft' || k === 'KeyA') keys.l = 1;
  else if (k === 'ArrowRight' || k === 'KeyD') keys.r = 1;
  else if (k === 'Space' && !e.repeat) couple();
  else if (k === 'KeyR' && !e.repeat) restart();
  else if (k === 'KeyP' && !e.repeat) togglePause();
  else if (k === 'Escape' && !e.repeat && paused) togglePause();
  else if (k === 'KeyM' && !e.repeat) toggleMute();
  if ((keys.l || keys.r) && state === 'play' && waiting && !paused && !busy) startPlay();
});
addEventListener('keyup', e => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.l = 0;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.r = 0;
});
addEventListener('blur', () => { keys.l = keys.r = tch.l = tch.r = 0; if (state === 'play' && !paused && panel === 'none') togglePause(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'play' && !paused && panel === 'none') togglePause();
  syncAudio();
});
addEventListener('pagehide', persist);
addEventListener('contextmenu', e => e.preventDefault());

function holdBtn(id, k) {
  const b = $(id);
  b.addEventListener('pointerdown', e => {
    e.preventDefault(); Sfx.unlock(); tch[k] = 1;
    if (state === 'play' && waiting && !paused && !busy) startPlay();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => b.addEventListener(n, e => { e.preventDefault(); tch[k] = 0; }));
}
holdBtn('#tL', 'l'); holdBtn('#tR', 'r');
$('#tC').addEventListener('pointerdown', e => { e.preventDefault(); Sfx.unlock(); couple(); });
$('#tX').addEventListener('pointerdown', e => { e.preventDefault(); Sfx.unlock(); restart(); });
$('#bPause').addEventListener('click', togglePause);
$('#bMute').addEventListener('click', toggleMute);

// ---------- Render ----------
function skyline(f, col, base, amp, w) {
  cx.fillStyle = col;
  const per = w * 12; let o = -((cam.x * f) % per); if (o > 0) o -= per;
  for (let x = o, i = 0; x < VW; x += w, i++) cx.fillRect(x, VH * base - amp * HB[i % 12], w + 1, VH);
}

function drawReceiver(x, groundY) {
  cx.save(); cx.translate(x, groundY);
  // Piernas, uniforme, brazos y cabeza: figura sencilla de recepción.
  cx.strokeStyle = '#e8efe9'; cx.lineWidth = 4; cx.beginPath();
  cx.moveTo(-4, -13); cx.lineTo(-7, -2); cx.moveTo(4, -13); cx.lineTo(7, -2); cx.stroke();
  cx.fillStyle = '#3ad1b0'; cx.fillRect(-8, -31, 16, 19);
  cx.strokeStyle = '#e8efe9'; cx.lineWidth = 3; cx.beginPath();
  cx.moveTo(-8, -27); cx.lineTo(-15, -18); cx.stroke();
  // Brazo derecho animado saludando desde el hombro.
  cx.save(); cx.translate(8, -27);
  cx.rotate(-0.85 + Math.sin(t * 7) * 0.58);
  cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(0, -17); cx.stroke();
  cx.beginPath(); cx.arc(0, -19, 2.5, 0, Math.PI * 2); cx.fillStyle = '#e8c39a'; cx.fill();
  cx.restore();
  cx.fillStyle = '#e8c39a'; cx.beginPath(); cx.arc(0, -39, 7, 0, Math.PI * 2); cx.fill();
  cx.fillStyle = '#0e2229'; cx.fillRect(-7, -46, 14, 4);
  cx.fillStyle = '#ffb81c'; cx.fillRect(-7, -47, 14, 3);
  cx.restore();
}

function drawHead(h, a) {
  cx.save(); cx.translate(h.x, h.y); cx.rotate(a);
  cx.fillStyle = '#ffb81c'; cx.beginPath(); cx.roundRect(-24, -14, 48, 22, 5); cx.fill();
  cx.fillStyle = '#bfe9e2'; cx.fillRect(4, -11, 15, 9);
  cx.fillStyle = '#0e2229'; cx.fillRect(-24, 3, 48, 4);
  cx.fillStyle = '#fff6c8'; cx.fillRect(22, -4, 4, 5);
  cx.fillStyle = '#0e2229';
  cx.beginPath(); cx.arc(-14, 10, 6, 0, 7); cx.arc(14, 10, 6, 0, 7); cx.fill();
  cx.fillRect(-1, -22, 2, 8);
  cx.fillStyle = 'rgba(223,233,230,.75)';
  cx.beginPath(); cx.ellipse(0, -22, 4 + 16 * Math.abs(Math.cos(t * 35)), 2.5, 0, 0, 7); cx.fill();
  cx.restore();
}
function drawWagon(w, a, free) {
  cx.save(); cx.translate(w.x, w.y); cx.rotate(a);
  cx.fillStyle = free ? '#6d7f84' : '#2fb89a'; cx.fillRect(-18, -11, 36, 20);
  cx.fillStyle = free ? '#51646a' : '#1d7f6c'; cx.fillRect(-18, -3, 36, 3); cx.fillRect(-2, -11, 4, 20);
  cx.fillStyle = '#0e2229'; cx.beginPath(); cx.arc(-10, 8, 5, 0, 7); cx.arc(10, 8, 5, 0, 7); cx.fill();
  cx.restore();
}

function render() {
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = skyG; cx.fillRect(0, 0, cv.width, cv.height);
  cx.setTransform(S, 0, 0, S, 0, 0);
  skyline(.08, '#1a4048', .78, 150, 64); skyline(.2, '#16353d', .9, 110, 48);
  const ox = (Math.random() - .5) * shake, oy = (Math.random() - .5) * shake;
  cx.save(); cx.translate(Math.round(-cam.x + ox), Math.round(-cam.y + oy));
  const x0 = cam.x - 70, x1 = cam.x + VW + 70;

  for (const s of lv.segs) {
    if (s.x2 < x0 || s.x1 > x1) continue;
    cx.fillStyle = '#22383f'; cx.beginPath(); cx.moveTo(s.x1, s.y1); cx.lineTo(s.x2, s.y2); cx.lineTo(s.x2, s.y2 + 1400); cx.lineTo(s.x1, s.y1 + 1400); cx.fill();
    cx.strokeStyle = '#2e4b52'; cx.lineWidth = 10; cx.beginPath(); cx.moveTo(s.x1, s.y1 + 12); cx.lineTo(s.x2, s.y2 + 12); cx.stroke();
    cx.strokeStyle = '#9fb8b1'; cx.lineWidth = 5; cx.beginPath(); cx.moveTo(s.x1, s.y1); cx.lineTo(s.x2, s.y2); cx.stroke();
  }
  for (const z of lv.zones) {
    if (z.x2 < x0 || z.x1 > x1) continue;
    for (let x = z.x1, i = 0; x < z.x2; x += 24, i++) { cx.fillStyle = i % 2 ? '#10262e' : '#ffb81c'; cx.fillRect(x, z.y - 8, Math.min(24, z.x2 - x), 8); }
    cx.fillStyle = '#10262e'; cx.fillRect(z.x1, z.y - 120, 6, 112); cx.fillRect(z.x2 - 6, z.y - 120, 6, 112);
    cx.fillStyle = z.paid ? '#3ad1b0' : '#ffb81c'; cx.fillRect(z.x1, z.y - 130, z.x2 - z.x1, 22);
    cx.fillStyle = '#0e2229'; cx.font = 'bold 15px sans-serif'; cx.textAlign = 'center'; cx.fillText(z.paid ? 'ENTREGADO' : 'CARGA', (z.x1 + z.x2) / 2, z.y - 114);
    // Pequeño andén y persona receptora, puramente visuales.
    const stationX = (z.x1 + z.x2) / 2;
    cx.fillStyle = '#c4622d'; cx.fillRect(stationX - 52, z.y - 88, 72, 7);
    cx.fillStyle = '#e8efe9'; cx.fillRect(stationX - 48, z.y - 81, 4, 14); cx.fillRect(stationX + 12, z.y - 81, 4, 14);
    drawReceiver(stationX + 34, z.y);
  }
  for (const d of deliveries) {
    const q = clamp(d.t / d.duration, 0, 1);
    const x = d.fromX + (d.toX - d.fromX) * q;
    const y = d.fromY + (d.toY - d.fromY) * q - Math.sin(q * Math.PI) * 48;
    cx.save(); cx.translate(x, y); cx.rotate(q * Math.PI * 2);
    cx.fillStyle = '#b9783e'; cx.fillRect(-7, -6, 14, 12);
    cx.strokeStyle = '#f2d6a2'; cx.lineWidth = 2; cx.strokeRect(-7, -6, 14, 12);
    cx.beginPath(); cx.moveTo(0, -6); cx.lineTo(0, 6); cx.stroke(); cx.restore();
  }
  for (const s of lv.spikes) {
    if (s.x + s.w < x0 || s.x > x1) continue;
    cx.fillStyle = s.warn ? '#ff5a36' : '#10262e'; cx.fillRect(s.x, s.y - 5, s.w, 5);
    const hh = 22 * s.h; if (hh < 1) continue;
    cx.fillStyle = '#ff5a36'; cx.beginPath();
    for (let x = s.x; x < s.x + s.w; x += 14) { cx.moveTo(x, s.y - 4); cx.lineTo(x + 7, s.y - 4 - hh); cx.lineTo(x + 14, s.y - 4); }
    cx.fill();
  }
  for (const w of lv.walls) {
    if (w.broken || w.x + w.w < x0 || w.x > x1) continue;
    cx.fillStyle = '#c4622d'; cx.fillRect(w.x, w.y - w.h, w.w, w.h);
    cx.strokeStyle = '#7a3615'; cx.lineWidth = 3; cx.strokeRect(w.x + 1, w.y - w.h + 1, w.w - 2, w.h - 2);
    cx.beginPath(); cx.moveTo(w.x, w.y - w.h); cx.lineTo(w.x + w.w, w.y); cx.moveTo(w.x + w.w, w.y - w.h); cx.lineTo(w.x, w.y); cx.stroke();
  }
  { // meta
    const fx = lv.finishX, g = groundAt(fx);
    if (g && fx > x0 - 100 && fx < x1) {
      cx.fillStyle = '#e8efe9'; cx.fillRect(fx - 3, g.y - 150, 6, 150); cx.fillRect(fx + 87, g.y - 150, 6, 150);
      for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) { cx.fillStyle = (i + j) % 2 ? '#10262e' : '#e8efe9'; cx.fillRect(fx + i * 10, g.y - 150 + j * 12, 10, 12); }
    }
  }
  for (const p of lv.pick) {
    if (p.got || p.x < x0 || p.x > x1) continue;
    const s = 5.5 + Math.sin(t * 6 + p.x) * .8;
    const bob = Math.sin(t * 3.5 + p.x * .04) * 2;
    cx.save(); cx.translate(p.x, p.y + bob); cx.rotate(.785); cx.fillStyle = '#3ad1b0'; cx.fillRect(-s, -s, s * 2, s * 2);
    cx.strokeStyle = '#e8efe9'; cx.lineWidth = 2; cx.strokeRect(-s, -s, s * 2, s * 2); cx.restore();
  }

  // tren
  const ch = chain(), h = tr[0];
  cx.strokeStyle = '#0e2229'; cx.lineWidth = 4; cx.beginPath();
  ch.forEach((p, i) => { if (i === 0) cx.moveTo(p.x, p.y); else cx.lineTo(p.x, p.y); });
  cx.stroke();
  for (const w of tr) {
    if (w.h || !w.alive || w.att) continue;
    const a = w.visAng || 0;
    drawWagon(w, a, true);
    const tail = ch[ch.length - 1];
    if (state === 'play' && Math.hypot(w.x - tail.x, w.y - tail.y) < 130) {
      cx.strokeStyle = '#ffb81c'; cx.lineWidth = 3; cx.beginPath(); cx.arc(w.x, w.y, 24 + Math.sin(t * 8) * 3, 0, 7); cx.stroke();
    }
  }
  for (let i = ch.length - 1; i >= 1; i--) drawWagon(ch[i], ch[i].visAng || 0, false);
  if (!h.dead) drawHead(h, h.visAng || h.ang || 0);

  for (const p of parts) { cx.globalAlpha = Math.max(0, p.l / p.m); cx.fillStyle = p.c; cx.fillRect(p.x - p.z / 2, p.y - p.z / 2, p.z, p.z); }
  cx.globalAlpha = 1; cx.font = 'bold 18px sans-serif'; cx.textAlign = 'center';
  for (const q of texts) { cx.globalAlpha = Math.min(1, q.t * 2); cx.fillStyle = q.c; cx.fillText(q.s, q.x, q.y); }
  cx.globalAlpha = 1; cx.restore();
}

// ---------- HUD y bucle ----------
const cache = {};
function setTxt(id, v) { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } }
function updHud() {
  if (hud.hidden) return;
  const h = tr[0], pr = Math.max(0, Math.min(1, h.x / lv.finishX));
  setTxt('#hCr', save.credits + ' créditos');
  setTxt('#hWag', 'Vagones ' + (chain().length - 1) + '/' + (tr.length - 1));
  const w = (pr * 100).toFixed(0) + '%'; if (cache.p !== w) { cache.p = w; $('#hProg').style.width = w; }
}

let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (!paused && !adActive && !document.hidden) {
    acc += dt; let n = 0;
    while (acc >= DT && n < 8) { step(DT); acc -= DT; n++; }
    if (n >= 8) acc = 0;
    updFx(dt);
  }
  render(); updHud();
  const h = tr[0];
  Sfx.engine(Math.min(1, Math.abs(h.vx) / maxV()), state === 'play' && !waiting && !paused && !adActive);
}

// ---------- Arranque ----------
P.setHooks({
  onAdStart() { adActive = true; keys.l = keys.r = tch.l = tch.r = 0; syncAudio(); },
  onAdEnd() { adActive = false; last = performance.now(); syncAudio(); },
});

(async function boot() {
  resize();
  Sfx.setMuted(save.muted); $('#bMute').textContent = save.muted ? '🔇' : '🔊';
  await P.init();
  P.loadingStart();
  loadAttempt();
  showMenu();
  requestAnimationFrame(frame);
  P.loadingFinished();
})();
