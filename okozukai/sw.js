// オフラインでも動くように、アプリ本体を iPhone に保存しておく仕組み
// アプリを更新したら VERSION を上げる（開いたときに自動で入れ替わる）

const VERSION = 'okozukai-0.1.0';
const FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/app.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './js/main.js',
  './js/version.js',
  './js/util.js',
  './js/db.js',
  './js/store.js',
  './js/model.js',
  './js/receipt.js',
  './js/categorize.js',
  './js/charts.js',
  './js/ui.js',
  './js/screens/common.js',
  './js/screens/home.js',
  './js/screens/add.js',
  './js/screens/receipt.js',
  './js/screens/history.js',
  './js/screens/settings.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
