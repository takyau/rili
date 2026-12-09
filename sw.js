/* 离线缓存：首次打开后，断网也能继续设计（照片始终只在本机）
 * 只缓存日历工房自己的文件（本服务工作线程所在目录）；账号接口等其他路径一律不碰，避免缓存个人信息。 */
const CACHE = 'rili-v131';
const ASSETS = ['./', 'index.html', 'css/app.css?v=131', 'js/data/lunar-data.js?v=131', 'js/data/holidays.js?v=131', 'js/calendar-core.js?v=131',
  'js/layout.js?v=131', 'js/export.js?v=131', 'js/print.js?v=131', 'js/art.js?v=131', 'js/templates.js?v=131', 'js/app.js?v=131', 'js/fireworks.js?v=131', 'img/samples/woman-blue.jpg', 'manifest.webmanifest'];
const SCOPE = new URL(self.registration.scope).pathname;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// 网络优先（保证更新及时），断网时回退缓存
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(SCOPE)) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then((m) => m || caches.match('index.html'))));
});
