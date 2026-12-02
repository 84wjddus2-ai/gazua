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
    box.innerHTML = `<b>알림이 켜졌습니다.</b>
      <p>마지막으로 한 번만: 아래 <b>구독 코드</b>를 복사해서 GitHub 가즈아 저장소의 비밀값 <code>PUSH_SUBSCRIPTIONS</code>에 넣어 주세요. 그러면 매일 갱신이 끝날 때 이 기기로 알림이 오고 앱 아이콘에 표시가 뜹니다.</p>
      <ol><li><b>구독 코드 복사</b>를 누릅니다.</li><li><a href="${SECRET}" target="_blank" rel="noopener">GitHub 비밀값 설정</a>을 열고 <code>PUSH_SUBSCRIPTIONS</code>를 고르거나 <b>New repository secret</b>으로 만듭니다.</li><li>복사한 코드를 붙여넣고 저장합니다. 기기가 여러 대면 <code>[코드1, 코드2]</code>처럼 대괄호로 묶습니다.</li></ol>
      <textarea id="subcode" readonly></textarea>
      <button class="bell dark" id="copysub" type="button">구독 코드 복사</button> <span id="copied" class="note"></span>`;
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

  box.addEventListener('click', async (e) => {
    if (e.target.id !== 'copysub') return;
    try { await navigator.clipboard.writeText($('subcode').value); $('copied').textContent = '복사했습니다'; }
    catch (err) { $('subcode').select(); $('copied').textContent = '선택된 코드를 길게 눌러 복사하세요'; }
  });

  // 앱을 열면 아이콘 알림 표시를 지운다
  const clearBadge = () => { try { navigator.clearAppBadge && navigator.clearAppBadge(); } catch (e) {} };
  clearBadge();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) clearBadge(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(refresh).catch(() => {}); else refresh();
})();
