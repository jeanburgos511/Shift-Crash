// Tokens: ['f',largo] plano | ['r',largo,dy] rampa (dy<0 sube) | ['g',largo] vacío
// ['s',largo] plano con trampa de púas intermitentes | ['z',largo] zona de carga
// ['w',largo] plano con muro rompible (hay que chocar a velocidad) | ['e',largo] meta
export const LEVELS = [
  { name: 'Muelle norte', t: [['f',720],['z',340],['f',260],['r',240,-110],['f',140],['g',130],['f',360],['s',300],['f',240],['z',320],['r',200,70],['f',200],['e',420]] },
  { name: 'Patio de contenedores', t: [['f',620],['w',320],['f',200],['z',320],['r',260,-120],['f',120],['g',170],['f',300],['s',320],['f',180],['r',220,-90],['f',120],['g',190],['f',360],['z',300],['e',420]] },
  { name: 'Rampas del almacén', t: [['f',500],['r',300,-150],['f',160],['z',300],['r',260,120],['s',360],['f',160],['w',300],['r',240,-130],['f',100],['g',200],['f',280],['r',200,-100],['f',100],['g',210],['f',300],['z',320],['e',420]] },
  { name: 'Cinta transportadora', t: [['f',500],['s',320],['w',280],['z',300],['r',240,-120],['f',100],['g',190],['f',200],['r',200,100],['w',300],['s',300],['r',260,-130],['f',100],['g',210],['f',300],['z',300],['s',300],['w',300],['e',420]] },
  { name: 'Turno de noche', t: [['f',400],['w',260],['s',300],['r',260,-140],['f',100],['g',200],['f',240],['z',280],['r',240,110],['s',280],['w',260],['r',250,-130],['f',90],['g',215],['f',220],['r',240,-120],['f',90],['g',225],['f',300],['z',300],['s',280],['w',260],['f',200],['e',450]] },
];

export function buildLevel(def, idx) {
  const segs = [], spikes = [], zones = [], walls = [], pick = [];
  let x = 0, y = 0, finishX = 0, maxY = 0;
  const seg = (len, dy) => {
    const l = Math.hypot(len, dy);
    segs.push({ x1: x, y1: y, x2: x + len, y2: y + dy, nx: dy / l, ny: -len / l });
    for (let px = 70; px < len - 30; px += 150) {
      const pickupX = x + px;
      // El primer crédito quedaba detrás del tren al iniciar (cabeza en x=140).
      // Se omite solo ese pickup inicial en todos los niveles.
      if (pickupX < 140) continue;
      pick.push({ x: pickupX, y: y + dy * (px / len) - 28, got: false });
    }
    x += len; y += dy; maxY = Math.max(maxY, y);
  };
  for (const [k, len, dy] of def.t) {
    const x0 = x;
    if (k === 'f') seg(len, 0);
    else if (k === 'r') seg(len, dy);
    else if (k === 'g') {
      for (let i = 1; i <= 3; i++) pick.push({ x: x + len * i / 4, y: y - 38 - 12 * Math.sin(Math.PI * i / 4), got: false });
      x += len;
    }
    else if (k === 's') { seg(len, 0); spikes.push({ x: x0 + len / 2 - 42, w: 84, y, ph: spikes.length * 0.9, per: 2.8 - 0.2 * idx, h: 0, warn: false }); }
    else if (k === 'z') { seg(len, 0); zones.push({ x1: x0 + 40, x2: x0 + len - 40, y, paid: false, dropped: false }); }
    else if (k === 'w') { seg(len, 0); walls.push({ x: x0 + len / 2, w: 28, h: 84, y, broken: false }); }
    else if (k === 'e') { seg(len, 0); finishX = x0 + len * 0.6; }
  }
  // Evita generar créditos después de la meta o tan cerca de ella que el
  // jugador no tenga tiempo/espacio para recogerlos antes de completar el nivel.
  const finalPickups = pick.filter(p => p.x < finishX - 48);
  return { segs, spikes, zones, walls, pick: finalPickups, finishX, endX: x, killY: maxY + 320, name: def.name };
}
