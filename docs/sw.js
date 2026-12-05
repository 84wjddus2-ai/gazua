// 가즈아!! 서비스워커: 온라인이면 항상 최신 파일(network-first), 오프라인이면 마지막으로 받은 파일
const C = 'gazua-v38';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'analysis.js', 'push.js', 'my.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  // cache: 'reload' = 브라우저 HTTP 캐시를 건너뛰고 서버에서 새로 받음
  e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL.map((u) => new Request(u, {cache: 'reload'})))));
});
self.addEventListener('activate', (e) => {
  // 새 버전이 켜질 때 남아 있던 아이콘 숫자도 서비스워커 쪽에서 지움(갤럭시에서 화면 쪽 지우기가 안 먹던 숫자)
  const clearBadge = self.navigator && self.navigator.clearAppBadge ? self.navigator.clearAppBadge().catch(() => {}) : Promise.resolve();
  e.waitUntil(Promise.all([clearBadge, caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('gazua-') && k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())]));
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

// 웹 푸시: 매일 갱신 알림 + 앱 아이콘 표시
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch (err) { d = {title: '가즈아!!', body: e.data ? e.data.text() : '오늘 정배열 일지가 갱신됐습니다'}; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || '가즈아!!', {body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: d.tag || 'gazua', data: {url: d.url || './'}}),
    // 안드로이드는 알림 자체가 아이콘 숫자가 되므로 따로 숫자를 걸지 않음(걸면 알림을 확인해도 숫자가 남음)
    self.navigator && self.navigator.setAppBadge && !/Android/i.test(self.navigator.userAgent || '') ? self.navigator.setAppBadge(d.badge || 1).catch(() => {}) : Promise.resolve(),
  ]));
});
// 알림을 눌러 앱을 열 때 숫자·남은 알림을 지움
const clearAll = () => Promise.all([
  self.navigator && self.navigator.clearAppBadge ? self.navigator.clearAppBadge().catch(() => {}) : Promise.resolve(),
  self.registration.getNotifications().then((ns) => ns.forEach((n) => n.close())).catch(() => {}),
]);
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clearAll());
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({type: 'window', includeUncontrolled: true}).then((cs) => {
    for (const c of cs) { if ('focus' in c) { c.navigate(url); return c.focus(); } }
    return clients.openWindow(url);
  }));
});
