/* 离线缓存：首次打开后，断网也能继续使用（照片始终只在本机） */
const CACHE = 'rili-v3';
const ASSETS = ['./', 'index.html', 'css/app.css?v=3', 'js/data/lunar-data.js?v=3', 'js/data/holidays.js?v=3', 'js/calendar-core.js?v=3',
  'js/layout.js?v=3', 'js/export.js?v=3', 'js/print.js?v=3', 'js/app.js?v=3'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// 网络优先（保证更新及时），断网时回退缓存
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: false }).then((m) => m || caches.match('index.html'))));
});
