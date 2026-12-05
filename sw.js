const CACHE = 'photoframe-v54';
const ASSETS = [
  './', './index.html', './css/style.css?v=50', './favicon.svg', './manifest.webmanifest',
  './js/mobile-viewport.js?v=49',
  './vendor/exifr-lite.umd.js', './vendor/jszip.min.js', './vendor/FileSaver.min.js',
  './vendor/heic2any.min.js', './vendor/UTIF.js',
  './js/instant-frames.js?v=54', './js/presets.js?v=53', './js/film-stocks.js', './js/film-frame.js', './js/exif-reader.js', './js/image-decoder.js',
  './js/photo-orientation.js', './js/terrain-map.js', './js/city-map.js', './js/terrain-map-editor.js',
  './assets/maps/val-di-funes.json', './assets/maps/saint-petersburg.json',
  './vendor/vector-tile.mjs', './vendor/point-geometry.mjs', './vendor/pbf.mjs',
  './js/font-library.js', './js/canvas-renderer.js?v=53', './js/crop-editor.js', './js/collage-layouts.js', './js/collage-engine.js', './js/collage-studio.js', './js/collage-flow.js', './js/camera-cutout-library.js', './js/sticker-library.js',
  './js/storage.js', './js/session-store.js?v=51', './js/batch-processor.js?v=53', './js/creative-tools.js', './js/app.js?v=53'
];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    const clone = response.clone();
    caches.open(CACHE).then(cache => cache.put(event.request, clone));
    return response;
  })));
});
