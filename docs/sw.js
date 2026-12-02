// 가즈아!! 서비스워커: 앱 화면은 캐시 우선, data/*.json 은 network-first (오프라인이면 마지막 데이터)
const C = 'gazua-v10';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'analysis.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('gazua-') && k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/data/')) {
    const key = url.origin + url.pathname;   // ?ts= 무시하고 같은 칸에 저장
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(C).then((c) => c.put(key, copy)); return r; }).catch(() => caches.match(key)));
    return;
  }
  // 앱 화면: 캐시를 먼저 보여주고 뒤에서 새 버전으로 갱신
  e.respondWith(caches.match(e.request).then((hit) => {
    const net = fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(C).then((c) => c.put(e.request, copy)); } return r; });
    return hit || net;
  }));
});
