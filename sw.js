/* JB PDF service worker: the app works offline after the first visit.
   Change VERSION whenever you change any of the app's files, so phones pick up the new copy.
   The example files in samples/ are saved the first time an example is opened. */
const VERSION = 'v2';
const CACHE = 'pdfstudio-' + VERSION;

const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/engine.js',
  'js/zip.js',
  'js/templates.js',
  'js/app.js',
  'lib/pdf-lib.min.js',
  'lib/pdf.min.mjs',
  'lib/pdf.worker.min.mjs',
  'lib/standard_fonts/FoxitDingbats.pfb',
  'lib/standard_fonts/FoxitFixed.pfb',
  'lib/standard_fonts/FoxitFixedBold.pfb',
  'lib/standard_fonts/FoxitFixedBoldItalic.pfb',
  'lib/standard_fonts/FoxitFixedItalic.pfb',
  'lib/standard_fonts/FoxitSerif.pfb',
  'lib/standard_fonts/FoxitSerifBold.pfb',
  'lib/standard_fonts/FoxitSerifBoldItalic.pfb',
  'lib/standard_fonts/FoxitSerifItalic.pfb',
  'lib/standard_fonts/FoxitSymbol.pfb',
  'lib/standard_fonts/LICENSE_FOXIT',
  'lib/standard_fonts/LICENSE_LIBERATION',
  'lib/standard_fonts/LiberationSans-Bold.ttf',
  'lib/standard_fonts/LiberationSans-BoldItalic.ttf',
  'lib/standard_fonts/LiberationSans-Italic.ttf',
  'lib/standard_fonts/LiberationSans-Regular.ttf',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map(u => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('pdfstudio-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // The app is one page: serve the saved index.html for any page address.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match('index.html');
      if (cached) return cached;
      return fetch(req);
    })());
    return;
  }

  // Saved copy first, then the network.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  })());
});
