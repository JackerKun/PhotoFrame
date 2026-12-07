const CACHE = 'photoframe-v74';
const ASSETS = [
  './', './index.html', './css/style.css?v=74', './favicon.svg', './manifest.webmanifest',
  './js/mobile-viewport.js?v=49',
  './vendor/exifr-lite.umd.js', './vendor/jszip.min.js', './vendor/FileSaver.min.js',
  './vendor/heic2any.min.js', './vendor/UTIF.js',
  './js/instant-frames.js?v=68', './js/presets.js?v=53', './js/film-stocks.js', './js/film-frame.js', './js/exif-reader.js', './js/image-decoder.js',
  './js/photo-orientation.js', './js/terrain-map.js', './js/city-map.js', './js/terrain-map-editor.js?v=69',
  './assets/maps/val-di-funes.json', './assets/maps/saint-petersburg.json',
  './vendor/vector-tile.mjs', './vendor/point-geometry.mjs', './vendor/pbf.mjs',
  './js/font-library.js?v=69', './js/canvas-renderer.js?v=70', './js/crop-editor.js', './js/collage-layouts.js', './js/collage-engine.js', './js/collage-studio.js?v=59', './js/collage-flow.js?v=68', './js/camera-cutout-library.js', './js/sticker-library.js',
  './js/storage.js', './js/session-store.js?v=51', './js/batch-processor.js?v=53', './js/layout-templates.js?v=59', './js/creative-tools.js?v=74', './js/app.js?v=73', './docs/screenshots/demo-photo.jpg'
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
