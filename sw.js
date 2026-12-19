/* 코너 오프라인 지원: 앱 화면은 캐시에 두고, 같은 사이트의 파일은 늘 네트워크를 먼저 확인합니다 */
const V = 'corner-v17';
const SHELL = ['./', './index.html', './app.js?v=17', './data.js?v=17', './profiles.js?v=17', './manifest.webmanifest', './icons/icon-192.png', './icons/icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(V).then(c => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: r.mode === 'navigate' }).then(m => m || (r.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type:'window' }).then(cs => cs[0] ? cs[0].focus() : self.clients.openWindow('./'))); });
