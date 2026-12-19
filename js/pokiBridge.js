// Puente defensivo con el Poki SDK.
// mode: 'poki' (SDK real) | 'debug' (localhost sin SDK: anuncios simulados) | 'offline' (producción sin SDK/adblock: sin anuncios).
const isLocal = ['localhost', '127.0.0.1', '[::1]', ''].includes(location.hostname) || location.protocol === 'file:';
let sdk = null, mode = 'offline', playing = false, adActive = false;
const hooks = { onAdStart() {}, onAdEnd() {} };
const log = (...a) => { if (isLocal) console.log('[PokiBridge]', ...a); };
const safe = fn => { try { return fn(); } catch (e) { log('SDK error', e); } };

function fakeAd(rewarded) {
  return new Promise(res => {
    const d = document.createElement('div');
    d.className = 'fakead';
    d.innerHTML = rewarded
      ? '<div><b>Anuncio recompensado (simulado)</b><p>Modo debug local: el SDK de Poki no está disponible.</p><button class="primary" data-r="1">Ver y recibir recompensa</button><button data-r="0">Cerrar sin ver</button></div>'
      : '<div><b>Pausa publicitaria (simulada)</b><p>Continúas en <span>2</span> s</p></div>';
    document.body.appendChild(d);
    const done = v => { d.remove(); res(v); };
    if (rewarded) {
      d.addEventListener('click', e => { const b = e.target.closest('button'); if (b) done(b.dataset.r === '1'); });
    } else {
      let n = 2;
      const iv = setInterval(() => {
        n--; const s = d.querySelector('span'); if (s) s.textContent = n;
        if (n <= 0) { clearInterval(iv); done(true); }
      }, 700);
    }
  });
}

function adStart() { if (!adActive) { adActive = true; hooks.onAdStart(); } }
function adEnd() { if (adActive) { adActive = false; hooks.onAdEnd(); } }

export const PokiBridge = {
  get mode() { return mode; },
  setHooks(h) { Object.assign(hooks, h); },

  async init() {
    const s = window.PokiSDK;
    if (s && typeof s.init === 'function') {
      try {
        await s.init();
        sdk = s; mode = 'poki';
        if (isLocal) safe(() => s.setDebug && s.setDebug(true));
        log('SDK inicializado');
      } catch (e) {
        log('init falló (¿adblock?)', e);
        mode = isLocal ? 'debug' : 'offline';
      }
    } else {
      mode = isLocal ? 'debug' : 'offline';
    }
    return mode;
  },

  loadingStart() { if (sdk) safe(() => sdk.gameLoadingStart()); },
  loadingFinished() { if (sdk) safe(() => sdk.gameLoadingFinished()); },

  gameplayStart() { if (playing) return; playing = true; if (sdk) safe(() => sdk.gameplayStart()); },
  gameplayStop() { if (!playing) return; playing = false; if (sdk) safe(() => sdk.gameplayStop()); },

  // Pausa publicitaria. Siempre resuelve; el juego continúa aunque falle el SDK.
  async commercialBreak() {
    this.gameplayStop();
    try {
      if (mode === 'poki') await sdk.commercialBreak(() => adStart());
      else if (mode === 'debug') { adStart(); await fakeAd(false); }
    } catch (e) { log('commercialBreak falló', e); }
    adEnd();
  },

  // Devuelve true solo si el jugador debe recibir la recompensa.
  async rewardedBreak() {
    this.gameplayStop();
    let ok = false;
    try {
      if (mode === 'poki') ok = !!(await sdk.rewardedBreak({ size: 'small', onStart: () => adStart() }));
      else if (mode === 'debug') { adStart(); ok = await fakeAd(true); }
    } catch (e) { log('rewardedBreak falló', e); ok = false; }
    adEnd();
    return ok;
  },
};
