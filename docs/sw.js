// 가즈아!! 서비스워커: 온라인이면 항상 최신 파일(network-first), 오프라인이면 마지막으로 받은 파일
const C = 'gazua-v12';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'analysis.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  // cache: 'reload' = 브라우저 HTTP 캐시를 건너뛰고 서버에서 새로 받음
  e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL.map((u) => new Request(u, {cache: 'reload'})))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('gazua-') && k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = url.pathname.includes('/data/') ? url.origin + url.pathname : e.request;   // 데이터는 ?ts= 무시
  e.respondWith(
    fetch(e.request, {cache: 'no-cache'})                 // 서버에 바뀌었는지 확인(안 바뀌면 304로 가볍게)
      .then((r) => { if (r.ok) { const copy = r.clone(); caches.open(C).then((c) => c.put(key, copy)); } return r; })
      .catch(() => caches.match(key).then((hit) => hit || caches.match('index.html')))
  );
});
