// 가즈아!! 알림 켜기: 이 기기를 웹 푸시에 구독하고, 구독 코드를 GitHub 비밀값에 넣도록 안내
(() => {
  const KEY = 'BDpkWDWKO-JgL4qo5VoJ_OZsII-gjxMdPzjqcA5HcuUqLi956TsiByJXs2u5dqw1o8Kw6OSKwym-6xvETBkZ3j0';
  const $ = (id) => document.getElementById(id);
  const bell = $('bell'), box = $('pushbox');
  const b64 = (s) => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const SECRET = 'https://github.com/84wjddus2-ai/gazua/settings/secrets/actions';

  function showCode(sub) {
    box.hidden = false;
    box.innerHTML = `<b>이 기기에서 알림 허용이 끝났습니다.</b>
      <p>마지막으로 한 번만: 아래 <b>구독 코드</b>를 <b>앱 관리자에게 보내 주세요.</b> 관리자가 등록하면 다음 날부터 매일 갱신이 끝날 때 이 기기로 알림이 오고 앱 아이콘에 표시가 뜹니다.</p>
      <textarea id="subcode" readonly></textarea>
      <button class="bell dark" id="sharesub" type="button">관리자에게 보내기</button>
      <button class="bell dark" id="copysub" type="button">구독 코드 복사</button> <span id="copied" class="note"></span>
      <details class="admin"><summary>관리자용: 코드 등록하는 법</summary>
        <ol><li><a href="${SECRET}" target="_blank" rel="noopener">GitHub 비밀값 설정</a>을 열고 <code>PUSH_SUBSCRIPTIONS</code>를 엽니다(없으면 <b>New repository secret</b>).</li>
        <li>받은 코드들을 <code>[코드1, 코드2, …]</code>처럼 대괄호와 쉼표로 묶어 붙여넣고 저장합니다. 기존 코드를 지우지 않게 주의하세요.</li></ol>
      </details>`;
    $('subcode').value = JSON.stringify(sub);
  }

  async function refresh() {
    if (!supported) { bell.textContent = standalone ? '이 기기는 알림 미지원' : '🔔 알림 켜기'; return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    bell.classList.toggle('on', !!sub);
    bell.textContent = sub ? '🔔 알림 켜짐' : '🔔 알림 켜기';
  }

  bell.addEventListener('click', async () => {
    if (!supported || (!standalone && /iPhone|iPad/.test(navigator.userAgent))) {
      box.hidden = !box.hidden;
      box.innerHTML = '<b>알림 켜는 방법</b><p>아이폰은 Safari로 이 주소를 열고 <b>공유 → 홈 화면에 추가</b>한 다음, <b>홈 화면의 가즈아!! 앱</b>에서 이 단추를 눌러야 알림을 켤 수 있습니다(iOS 16.4 이상). 안드로이드는 Chrome에서 바로 됩니다.</p>';
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { bell.textContent = '알림 권한이 꺼져 있음'; box.hidden = false; box.innerHTML = '<b>알림 권한이 거부돼 있습니다.</b><p>폰 설정 → 알림에서 가즈아!!(또는 Chrome) 알림을 허용한 뒤 다시 눌러 주세요.</p>'; return; }
      try { sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64(KEY)}); }
      catch (e) { box.hidden = false; box.innerHTML = `<b>구독하지 못했습니다.</b><p>${String(e.message || e)}</p>`; return; }
    }
    await refresh();
    if (box.hidden || !$('subcode')) showCode(sub); else box.hidden = true;
  });

  const copyCode = async (msg) => {
    try { await navigator.clipboard.writeText($('subcode').value); $('copied').textContent = msg; }
    catch (err) { $('subcode').select(); $('copied').textContent = '선택된 코드를 길게 눌러 복사하세요'; }
  };
  box.addEventListener('click', async (e) => {
    if (e.target.id === 'sharesub') {
      if (navigator.share) {
        try { await navigator.share({title: '가즈아!! 알림 구독 코드', text: $('subcode').value}); return; }
        catch (err) { if (err.name === 'AbortError') return; }
      }
      await copyCode('복사했습니다. 카톡·문자에 붙여넣어 관리자에게 보내 주세요');   // 공유 기능이 없는 기기
    } else if (e.target.id === 'copysub') {
      await copyCode('복사했습니다');
    }
  });

  // 앱을 열면 아이콘 알림 표시를 지운다
  // 앱을 열면: 아이콘 숫자 지우기 + 알림 센터에 남은 가즈아!! 알림 닫기(숫자가 알림 개수에 묶인 폰 대비)
  const clearBadge = async () => {
    try { if (navigator.clearAppBadge) await navigator.clearAppBadge(); else if (navigator.setAppBadge) await navigator.setAppBadge(0); } catch (e) {}
    try {
      if (!('serviceWorker' in navigator)) return;
      const reg = await navigator.serviceWorker.ready;
      const ns = await reg.getNotifications();
      ns.forEach((n) => n.close());
      diag(`알림 정리: 남은 알림 ${ns.length}개 닫음`);
    } catch (e) { diag(`알림 정리 실패: ${e.message || e}`); }
  };
  // 문제 확인용: 앱 맨 아래 버전 줄 옆에 표시
  function diag(msg) {
    const el = document.querySelector('.ver');
    if (!el) return;
    const mode = standalone ? '앱으로 실행' : '브라우저로 실행';
    const badge = navigator.clearAppBadge ? '배지 지우기 지원' : '배지 지우기 미지원(알림 개수로 표시)';
    el.dataset.base = el.dataset.base || el.textContent;
    el.textContent = `${el.dataset.base} · ${mode} · ${badge} · ${msg}`;
  }
  clearBadge();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) clearBadge(); });
  addEventListener('pageshow', clearBadge);
  addEventListener('focus', clearBadge);
  if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(refresh).catch(() => {}); else refresh();
})();
