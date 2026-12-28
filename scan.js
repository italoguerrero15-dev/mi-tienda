// Lector de códigos de barras con la cámara. Usa el lector del teléfono y, si no hay, el incluido en la app (ambos sin internet).
let nativo, zx;
const FORM = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];
export const normal = c => { c = String(c).trim(); return /^0\d{12}$/.test(c) ? c.slice(1) : c; };

async function cargarZx() {
  if (!zx) zx = (async () => {
    await new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'vendor/zxing.js'; s.onload = ok; s.onerror = mal; document.head.append(s); });
    ZXingWASM.prepareZXingModule({ overrides: { locateFile: () => new URL('vendor/zxing_reader.wasm', location.href).href } });
    return ZXingWASM;
  })().catch(e => { zx = null; throw e; });
  return zx;
}
async function cargarNativo() {
  if (nativo === undefined) {
    nativo = null;
    try {
      const f = await self.BarcodeDetector?.getSupportedFormats();
      if (f?.includes('ean_13')) nativo = new BarcodeDetector({ formats: FORM.filter(x => f.includes(x)) });
    } catch { /* se usa el incluido */ }
  }
  return nativo;
}
const lienzo = document.createElement('canvas');
async function leerCuadro(video) {
  if (await cargarNativo()) {
    try { const r = await nativo.detect(video); return r[0] && { c: r[0].rawValue, f: r[0].format }; }
    catch { nativo = null; }
  }
  const z = await cargarZx(), w = video.videoWidth, h = video.videoHeight;
  if (!w) return null;
  lienzo.width = w; lienzo.height = h;
  const g = lienzo.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, 0, 0);
  const r = await z.readBarcodes(g.getImageData(0, 0, w, h), { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39'], maxNumberOfSymbols: 1 });
  return r[0]?.isValid ? { c: r[0].text, f: r[0].format } : null;
}
let audio;
export function pito(mal) {
  try {
    audio ??= new AudioContext(); audio.resume();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = mal ? 280 : 1150; g.gain.value = .12;
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (mal ? .25 : .09));
  } catch { /* sin sonido */ }
  navigator.vibrate?.(mal ? [80, 60, 80] : 60);
}
// Lee sin parar y llama alLeer(código). Devuelve cómo pararlo y la linterna.
export async function escanear(video, alLeer) {
  if (!navigator.mediaDevices?.getUserMedia) throw Error('Este navegador no deja usar la cámara.');
  let flujo;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (e) {
    throw Error(e.name === 'NotAllowedError' ? window.Android ? 'La cámara está bloqueada. En Ajustes del teléfono, Aplicaciones, Mi tienda, Permisos, permite la cámara.' : 'La cámara está bloqueada. Toca el candado junto a la dirección y permite la cámara.'
      : e.name === 'NotFoundError' ? 'No encuentro una cámara en este equipo.' : 'La cámara está ocupada por otra app. Ciérrala y prueba otra vez.');
  }
  let vivo = true, ultimo = '', visto = 0, cand = '';
  const pista = flujo.getVideoTracks()[0], cap = pista.getCapabilities?.() || {};
  if (cap.focusMode?.includes('continuous')) pista.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  video.srcObject = flujo;
  await video.play().catch(() => {});
  (async () => {
    while (vivo) {
      let r = null;
      try { r = await leerCuadro(video); } catch (e) { console.error(e); await new Promise(f => setTimeout(f, 800)); }
      if (!vivo) break;
      const ya = Date.now();
      if (r) {
        const c = normal(r.c);
        if (c === ultimo && ya - visto < 1200) visto = ya; // el mismo sigue frente a la cámara
        else if (c === cand) { ultimo = c; visto = ya; cand = ''; alLeer(c); } // dos lecturas iguales
        else cand = c;
      }
      await new Promise(f => setTimeout(f, 90));
    }
  })();
  return {
    parar() { vivo = false; flujo.getTracks().forEach(t => t.stop()); video.srcObject = null; },
    linterna: cap.torch ? on => pista.applyConstraints({ advanced: [{ torch: on }] }) : null,
  };
}
