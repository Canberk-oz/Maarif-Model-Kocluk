// Service worker: keeps the app shell in a cache so the app opens without internet.
// Your data is not here: it lives in localStorage/IndexedDB and is never touched by this file.
// VERSION is a hash of the files below, set by `node scripts/sw-version.mjs` (checked by tests/sw-list.test.mjs).
const VERSION = 'koc-604fba77d4';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'data/curriculum.js',
  'data/exam.js',
  'js/stats.js',
  'js/planner.js',
  'js/merge.js',
  'js/config.js',
  'js/util.js',
  'js/charts.js',
  'js/store.js',
  'js/sync.js',
  'js/app.js',
  'js/forms.js',
  'js/hazirla.js',
  'js/errors.js',
  'js/today.js',
  'js/program.js',
  'js/topics.js',
  'js/deneme.js',
  'js/review.js',
  'js/insights.js',
  'js/groups.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'fonts/nunito-latin.woff2',
  'fonts/nunito-latin-ext.woff2',
];

self.addEventListener('install', (e) => {
  // 'reload' skips the HTTP cache so a new version never mixes with old files
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'koc-group-photos').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

// cache first for our own files; pages fall back to the cached index.html
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    // files loaded only when needed (vendor/: the HEIC converter) are kept after their first use
    if (res.ok && new URL(req.url).pathname.includes('/vendor/')) {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(req, copy));
    }
    return res;
  }).catch(() => {
    if (req.mode === 'navigate') return caches.match('index.html');
    return Response.error();
  })));
});
