// Guarda la app completa en el equipo para que abra sin internet. Sube VERSION en cada cambio.
const VERSION = 'v1';
const ARCHIVOS = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'sync.js', 'config.js', 'scan.js', 'recibo.js',
  'manifest.webmanifest', 'icono-192.png', 'icono-512.png', 'vendor/zxing.js', 'vendor/zxing_reader.wasm', 'vendor/archivo.woff2'];
const CACHE = 'mitienda-' + VERSION;
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('mitienda-') && k !== CACHE) await caches.delete(k);
  await clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'actualizar') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    return await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('index.html')) || fetch(e.request);
  })());
});
