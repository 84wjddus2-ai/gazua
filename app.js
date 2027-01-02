(() => {
  const $ = (id) => document.getElementById(id);
  const N2 = '정배열 직전(기타)', GC = '골든크로스', QUIET = '조용한 상승';
  const stars = (r) => (r.gc === 2 ? '★★' : r.gc === 1 ? '★' : '');
  const MARK = {rocket: '🚀', crown: '👑', hot: '🔥', quiet: '🌱', diamond: '💎'}, RANK = {rocket: 0, crown: 1, hot: 3};
  const mk = (r) => MARK[r.mark] || '';
  // 칩·목록에는 아이콘 하나만: 💎 다이아몬드 > 🚀 로켓 > 🔁 정배열 복귀 > 🌱 조용한 상승 > ★ 골든크로스 (👑·🔥·★★·⏩ 같은 세부는 종목 창에서)
  const icon = (x) => (x.dia || x.mark === 'diamond' ? '💎' : x.mark === 'rocket' ? '🚀' : x.re || x.mark === 'reentry' ? '🔁' : x.bok ? '⚓' : x.quiet || x.mark === 'quiet' ? '🌱' : x.gc || x.tier ? '★' : '');
  const rank = (r) => (r.mark in RANK ? RANK[r.mark] : 2);
  const STATE = {dwatch: {label: '👀 관찰'}, ok: {label: '유지'}, corr: {label: '⚠️ 조정'}, crisis: {label: '🟠 위기'}, emerg: {label: '🔴 비상'}, reclaim: {label: '📍 재돌파'}};
  const ST = {dwatch: -2, reclaim: -1, crisis: 0, corr: 1, ok: 2, emerg: 3};
  const pctf = (v) => (v == null ? '-' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
  const ud = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const fmt = (n) => (n == null ? '-' : Math.round(n).toLocaleString('ko-KR'));
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  let idx = {}, sel = null, view = null, dayRows = [];
  const months = {};

  async function load(path) {
    const r = await fetch(`data/${path}.json?ts=${Date.now()}`, {cache: 'no-store'});
    return (await r.json()).rows || [];
  }
  const once = (path) => { let p = null; return () => (p ||= fetch(`data/${path}.json?ts=${Date.now()}`, {cache: 'no-store'}).then((r) => r.json()).catch(() => { p = null; return null; })); };
  const sigMonths = {};
  const sigData = (d) => (sigMonths[d.slice(0, 7)] ||= fetch(`data/gs/${d.slice(0, 7)}.json?ts=${Date.now()}`, {cache: 'no-store'}).then((r) => r.json()).catch(() => { delete sigMonths[d.slice(0, 7)]; return null; }));   // 진행 중인 신호 (그 달 파일만)
  const nowData = once('now');     // 종목 '현재 상태' 스냅숏
  const month = (ym) => (months[ym] ||= load(`j/${ym}`).catch(() => { delete months[ym]; return null; }));
  const dates = () => Object.keys(idx).sort();
  const KEY = {'정배열': 'al', '정배열 직전': 'nr', [N2]: 'n2', '단기 정배열': 'sh'};
  const count = (d, st) => (idx[d] ? idx[d][KEY[st]] || 0 : 0);

  function summary(d) {
    const x = idx[d] || {};
    $('summary').innerHTML = `<b>${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일</b> 종가 기준 <span class="muted">· 거래대금 상위 ${x.scanned ?? '-'}종목</span>`;
    $('s-gc').textContent = x.gc || 0; $('s-rk').textContent = x.rk || 0; $('s-qt').textContent = x.qt || 0; $('s-al').textContent = count(d, '정배열');
  }

  // ── 달력 ──
  function fillSelects() {
    const ds = dates(), y0 = +(ds[0] || '2026').slice(0, 4), y1 = Math.max(new Date().getFullYear(), +(ds.at(-1) || '2026').slice(0, 4));
    $('year').innerHTML = Array.from({length: y1 - y0 + 1}, (_, i) => `<option>${y0 + i}</option>`).join('');
    $('month').innerHTML = Array.from({length: 12}, (_, i) => `<option value="${i + 1}">${i + 1}월</option>`).join('');
  }
  function calendar() {
    const [y, mo] = view;
    $('year').value = y; $('month').value = mo;
    const first = new Date(y, mo - 1, 1).getDay(), last = new Date(y, mo, 0).getDate();
    const now = new Date(), todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    let h = '<span></span>'.repeat(first);
    for (let d = 1; d <= last; d++) {
      const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const x = idx[iso];
      const top = ((x || {}).names || []).map(esc).join('<br>');
      h += `<button class="day${x ? ' has' : ' empty'}${iso === sel ? ' sel' : ''}${iso === todayIso ? ' today' : ''}" data-d="${iso}" ${x ? '' : 'disabled'}>
        <span class="n">${d}</span>${x ? `<span class="chips"><i class="chip g">${count(iso, '정배열')}</i>${x.gc ? `<i class="chip r">★${x.gc}</i>` : ''}${x.rk ? `<i class="chip k">🚀${x.rk}</i>` : ''}</span><span class="names">${top}</span>` : ''}</button>`;
    }
    $('days').innerHTML = h;
  }
  function move(delta) {
    let [y, mo] = view; mo += delta;
    if (mo < 1) { mo = 12; y--; } if (mo > 12) { mo = 1; y++; }
    const ys = [...$('year').options].map((o) => +o.value);
    if (y < ys[0] || y > ys.at(-1)) return;
    view = [y, mo]; calendar();
  }

  // ── 종목 이름표(칩) ──
  const chip = (r, extra = '') => `<button class="nchip${r.tracked ? ' out' : ''}" data-code="${esc(r.code)}">${icon(r) ? `<span class="cm">${icon(r)}</span>` : ''}${esc(r.name)}${extra}</button>`;
  const chips = (rs, extra) => (rs.length ? `<div class="nlist">${rs.map((r) => chip(r, extra ? extra(r) : '')).join('')}</div>` : '<p class="none">없음</p>');

  async function lists(d) {
    $('dayTitle').textContent = `${d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
    $('lists').innerHTML = '<p class="none">불러오는 중…</p>';
    const all = await month(d.slice(0, 7));
    if (sel !== d) return;
    if (!all) { $('lists').innerHTML = '<p class="none">이 달 기록을 불러오지 못했습니다. 인터넷 연결을 확인하세요.</p>'; return; }
    const rows = dayRows = all.filter((r) => r.date === d);
    const byAmt = (a, b) => (!!a.tracked - !!b.tracked) || b.amount_eok - a.amount_eok;
    const gcs = rows.filter((r) => r.gc).sort((a, b) => (rank(a) - rank(b)) || (b.gc - a.gc) || byAmt(a, b));
    const qts = rows.filter((r) => r.quiet).sort(byAmt);
    const dms = rows.filter((r) => r.dia).sort(byAmt);
    const res = rows.filter((r) => r.re).sort(byAmt);
    const cds = rows.filter((r) => r.cand).sort((a, b) => b.r60 - a.r60);
    const rss = rows.filter((r) => r.rest).sort((a, b) => a.pv - b.pv);
    const bds = rows.filter((r) => r.band).sort(byAmt);
    const tps = rows.filter((r) => r.topx).sort((a, b) => b.r60 - a.r60);
    const bks = rows.filter((r) => r.bok).sort(byAmt);
    const sgs = (mk) => rows.filter((r) => r.sx && r.market === mk).sort((a, b) => b.sx - a.sx);
    const sgChip = (r) => `<small>${r.sx}배 <b class="${r.schg > 0 ? 'up' : r.schg < 0 ? 'down' : ''}">${r.schg > 0 ? '+' : ''}${r.schg}%</b></small>`;
    const nSg = rows.filter((r) => r.sx).length;
    const groups = [['정배열', '완전 정배열', 'g'], ['정배열 직전', '정배열 직전 (200일선만 위)', 'y'], [N2, '정배열 직전 (다른 선 1~2개 어긋남)', 'o'], ['단기 정배열', '단기 정배열 (신규상장)', 's']];
    $('lists').innerHTML = `
      <section class="box">
        <h3 class="box-h">오늘 새 신호</h3>
        <details class="mklg"><summary>❔ 표시 한눈에</summary>
          <table class="mktb">
            <tr><th colspan="2">신호 — 이름 앞 아이콘은 하나만 붙습니다</th></tr>
            <tr><td>★</td><td><b>골든크로스</b> · 거래대금 1,000억+로 단기 상승 시작</td></tr>
            <tr><td>🚀</td><td><b>로켓</b> · ★ 중 가장 강한 것 (정배열 + 진짜 골든크로스). <b>손절가(−7%)는 꼭 지키기</b> — 로켓의 절반은 4일 안에 −7%를 찍었고, 그런 종목은 데드크로스까지 버티면 10번 중 9번 손실이었습니다</td></tr>
            <tr><td>🔁</td><td><b>정배열 복귀</b> · 장기 정배열인데 눌렸다가 5일선이 20일선을 다시 뚫음 (정배열 완성 전에 잡기)</td></tr>
            <tr><td>🌱</td><td><b>조용한 상승</b> · 🚀 조건인데 거래대금이 작음 (10억~1,000억)</td></tr>
            <tr><td>💎</td><td><b>다이아몬드</b> · 박스권을 거래량 10배로 돌파 → 3일 관찰</td></tr>
            <tr><td>⚓</td><td><b>저점 확인</b> · 하락 중 한 번 깨고 망치형 복귀(바닥 후보) → 그 저가를 지키며 직전 고점 돌파 + 거래량·OBV 상승</td></tr>
            <tr><th colspan="2">진행 상태 — 신호 뒤 20거래일, 왼쪽 글자</th></tr>
            <tr><td></td><td>유지 → ⚠️ 조정(고점 −7%, 20일선 위) → 🟠 위기(20일선 아래) → 🔴 비상(탈출, 신호 끝)</td></tr>
            <tr><td></td><td>📍 재돌파: 20일선을 살짝 깼다가 회복 · 👀 관찰: 💎 돌파 뒤 3일</td></tr>
            <tr><th colspan="2">참고 목록 — 신호 아님</th></tr>
            <tr><td>🌿</td><td><b>꾸준 상승 후보</b> · 최근 60일 시장 상위 10% 강세 + 과열 없는 정배열 (매일 갱신되는 관심 목록)</td></tr>
            <tr><td>📐</td><td><b>밴드 눌림 재출발</b> · 정배열 종목이 20일 밴드까지 눌렸다가 밴드 위로 다시 마감</td></tr>
            <tr><td>💤</td><td><b>쉬어가는 눌림</b> · 정배열 상승 종목이 거래량을 줄이며 쉬는 중 (쉴 때 거래량이 줄면 쉬는 중, 늘면 떠나는 중)</td></tr>
            <tr><td>🔺</td><td><b>고점 거래량</b> · 60일 +60% 넘게 오른 뒤 거래량 3배+ 폭발 (경고: 줄일 자리)</td></tr>
            <tr><td>📢</td><td><b>거래량 급증</b> · 그날 거래가 평소(10일 평균)의 2배+ 몰린 종목</td></tr>
            <tr><td></td><td><b>상위100 밖</b> · 신호가 떴던 종목은 거래대금이 줄어도 정배열인 동안 계속 목록에 남깁니다</td></tr>
          </table></details>
        <div class="sub-h"><span class="dot r"></span>★ 골든크로스 <span class="cnt">${gcs.length}</span><span class="hint">거래대금 1,000억+ · 🚀 = 그중 가장 강한 것</span></div>
        ${chips(gcs)}
        <div class="sub-h"><span class="dot g"></span>🔁 정배열 복귀 <span class="cnt">${res.length}</span><span class="hint">장기 정배열 + 5일선 재돌파 · 과열 아님</span></div>
        ${chips(res)}
        <div class="sub-h"><span class="dot q"></span>🌱 조용한 상승 <span class="cnt">${qts.length}</span><span class="hint">거래대금 10억~1,000억</span></div>
        ${chips(qts)}
        <div class="sub-h"><span class="dot g"></span>⚓ 저점 확인 <span class="cnt">${bks.length}</span><span class="hint">바닥 후보 → 직전 고점 돌파 + 거래량·OBV 상승</span></div>
        ${chips(bks, (r) => `<small>손절가 ${fmt(r.blow)}</small>`)}
        ${dms.length ? `<div class="sub-h"><span class="dot d"></span>💎 다이아몬드 <span class="cnt">${dms.length}</span><span class="hint">박스권 → 거래량 10배 저항선 돌파</span></div>${chips(dms, (r) => `<small>거래량 ${r.vx}배</small>`)}<p class="dwnote">👀 돌파한 날부터 <b>최소 3거래일</b>은 종가가 저항선 위를 지키는지 유의 깊게 지켜보세요. 과거 3일을 버틴 경우 그 뒤 20일 평균 +2.0%, 밀린 경우 −0.6%. 종목을 누르면 관찰 브리핑이 나옵니다.</p>` : ''}
      </section>
      ${nSg ? `<section class="box"><details class="grp" open><summary><span class="dot s"></span>📢 거래량 급증 <span class="cnt">${nSg}</span><span class="hint">10일 평균 거래량 대비 2배+ · 거래대금 100억+</span></summary>
        <div class="sub-h">코스피</div>${chips(sgs('KOSPI'), sgChip)}<div class="sub-h">코스닥</div>${chips(sgs('KOSDAQ'), sgChip)}
        <p class="dwnote">시장별 배수 상위 ${12}종목. 이름 앞 표시(★·🚀·💎·🌱)는 같은 날 다른 신호도 함께 뜬 종목입니다. 대부분은 💎(10배 + 박스권 돌파)보다 약한 쏠림입니다.</p></details></section>` : ''}
      <section class="box"><details class="grp" open><summary><span class="dot g"></span>🌿 꾸준 상승 후보 <span class="cnt">${cds.length}</span><span class="hint">최근 60일 상위 10% 강세 + 건강한 정배열</span></summary>
        ${chips(cds, (r) => `<small>60일 <b class="up">+${r.r60}%</b></small>`)}
        <p class="dwnote">신호가 아니라 관심 목록입니다. 조건을 만족하는 날마다 올라오고, 과거에는 아무 종목보다 2.7배 자주 꾸준한 상승(40거래일 +20%, 고점 대비 −12% 이내)으로 이어졌습니다(10번 중 1번꼴). 🔁 정배열 복귀와 함께 보세요.</p></details></section>
      <section class="box"><details class="grp"${bds.length ? ' open' : ''}><summary><span class="dot g"></span>📐 밴드 눌림 재출발 <span class="cnt">${bds.length}</span><span class="hint">정배열 종목이 밴드까지 눌렸다 다시 위로</span></summary>
        ${chips(bds, (r) => `<small>손절가 ${fmt(r.bstop)}</small>`)}
        <p class="dwnote">과거 20일 평균 +4.3% · 오른 비율 51%. 손절가(밴드 아래선 또는 −7%)를 꼭 지키세요.</p></details></section>
      <section class="box"><details class="grp"${rss.length ? ' open' : ''}><summary><span class="dot g"></span>💤 쉬어가는 눌림 <span class="cnt">${rss.length}</span><span class="hint">정배열 상승 중 쉬는데 거래량은 평소의 0.7배 미만</span></summary>
        ${chips(rss, (r) => `<small>고점 ${r.dd}% · 거래량 ${r.pv}배</small>`)}
        <p class="dwnote">“쉴 때 거래량이 줄면 쉬는 중, 늘면 떠나는 중.” 과거 20일 평균 +5.0% · 오른 비율 51% (거래량이 늘며 내려온 눌림은 +1.5% · 40%). 60일선 아래로 내려오면 무효.</p></details></section>
      ${tps.length ? `<section class="box"><details class="grp" open><summary><span class="dot r"></span>🔺 고점 거래량 <span class="cnt">${tps.length}</span><span class="hint">60일 +60%+ 오른 뒤 거래량 3배+ (경고)</span></summary>
        ${chips(tps, (r) => `<small>60일 +${r.r60}% · ${r.topx}배</small>`)}
        <p class="dwnote">“한참 오른 뒤 터지면 줄일 자리.” 과거 20일 평균 −2.7% · 중앙값 −10.9% · 오른 비율 34%. 새로 사기보다 가진 사람이 비중을 줄일지 점검할 때입니다.</p></details></section>` : ''}
      <section class="box" id="actbox"><h3 class="box-h">진행 중인 신호</h3><p class="none">불러오는 중…</p></section>
      <section class="box">
        <h3 class="box-h">이평선 배열</h3>
        ${groups.map(([st, title, c]) => {
          const rs = rows.filter((r) => r.status === st).sort(byAmt);
          if (!rs.length && st === '단기 정배열') return '';
          return `<details class="grp"${st === '정배열' ? ' open' : ''}><summary><span class="dot ${c}"></span>${title} <span class="cnt">${rs.length}</span></summary>
            ${chips(rs, (r) => ((r.status === N2 || r.follow) && r.lag ? `<small>${esc(r.follow ? '눌림' : r.lag)}</small>` : '') + (r.trend_start ? '<small class="tr">추세</small>' : ''))}</details>`;
        }).join('')}
      </section>`;
    const G = await sigData(d);
    if (sel !== d) return;
    const box = $('actbox');
    if (!G) { box.innerHTML = '<h3 class="box-h">진행 중인 신호</h3><p class="none">불러오지 못했습니다.</p>'; return; }
    const act = active(G, d), live = act.filter((a) => !a.end), done = act.filter((a) => a.end);
    const row = (a) => `<button class="sig st-${a.state}" data-code="${esc(a.code)}">
        <span class="pill">${a.state === 'dwatch' ? a.dw.label : STATE[a.state].label}</span>
        <span class="sg-n">${icon(a)}${esc(a.name)}</span>
        <span class="sg-r ${ud(a.ret)}">${pctf(a.ret)}</span>
        <span class="sg-s">${a.dw && !a.end ? `<b class="${a.dw.tone === 'bad' ? 'near20' : 'rcl'}">${a.dw.title}</b><br>` : ''}${a.rc != null && !a.end ? `<b class="rcl">📍 ${a.rc ? `재돌파 ${a.rc + 1}일째` : '오늘 20일선 재돌파'} · 손절 20일선 −3% ${fmt(Math.ceil(a.rcStop))}원 · 과거 고점 회복 49%·붕괴 47%</b><br>` : ''}${md(a.date)} 신호 · ${a.end ? `${md(a.endDate)} 종료` : `${a.n}일째 · ${fmt(Math.ceil(a.stop))}원 이하면 비상`} · 고점 ${pctf(a.dd)}${a.state === 'corr' && a.gap != null ? ` · ${a.gap < 3 ? '<b class="near20">20일선 임박</b> ' : ''}20일선까지 ${a.gap.toFixed(1)}%` : ''}</span>
      </button>`;
    box.innerHTML = `<h3 class="box-h">진행 중인 신호 <span class="cnt">${live.length}</span><span class="hint">최근 ${G.watch}거래일 · 신호가 대비</span></h3>
      ${live.length ? live.map(row).join('') : '<p class="none">없음</p>'}
      ${done.length ? `<details class="grp fin"><summary>🔴 비상으로 끝난 신호 <span class="cnt">${done.length}</span></summary>${done.map(row).join('')}</details>` : ''}`;
  }


  // 💎 돌파 뒤 최소 3거래일 관찰 브리핑. after = 돌파 다음 날부터의 종가들(오늘까지), res = 저항선(박스 상단)
  //  과거 158건(2025~): 3일 동안 종가로 저항선 위 유지 62% → 그 뒤 20일 평균 +2.0%·오른 비율 43% / 3일 안 이탈 → −0.6%·37%
  //  1일째 유지하면 3일 모두 유지 75%, 2일째까지 유지하면 91%
  function diaWatch(after, res) {
    const n = after.length, w = after.slice(0, 3), below = w.findIndex((x) => x < res);
    const R = `저항선 ${fmt(res)}원`, cur = after.length ? after[n - 1] : null;
    if (n === 0) return {k: 'watch', label: '👀 관찰 시작', tone: 'warn', title: `💎 오늘 ${R} 돌파 — 앞으로 최소 3거래일은 유의 깊게 지켜볼 구간`,
      text: `돌파가 진짜인지는 며칠 뒤에 갈립니다. 과거 💎 158건 중 62%가 3일 동안 종가로 저항선 위를 지켰고, 그런 경우 그 뒤 20거래일 평균 +2.0%(오른 비율 43%), 3일 안에 저항선 아래로 밀린 경우 −0.6%(37%)였습니다. 돌파 당일 추격보다 ${R}을 종가로 지키는지 확인하세요.`};
    if (below >= 0 && n < 3) return {k: 'fail', label: `👀 관찰 ${n}/3 이탈`, tone: 'bad', title: `💎 관찰 ${n}/3일째 — 종가가 ${R} 아래로 밀림`,
      text: `돌파 뒤 ${below + 1}일째에 저항선 아래로 내려왔습니다. 남은 관찰 기간에 ${R}을 다시 종가로 회복하는지 보세요. 회복 못 하고 3일을 넘기면 돌파 실패(과거 그 뒤 20일 평균 −0.6%)로 봅니다.`};
    if (below >= 0) return {k: 'fail', label: '💎 돌파 실패', tone: 'bad', title: `💎 3일 확인 실패 — ${below + 1}일째 ${R} 아래로 밀림`,
      text: `과거 같은 경우 60건은 그 뒤 20거래일 평균 −0.6%, 오른 비율 37%였습니다. ${cur != null && cur >= res ? `지금은 다시 ${R} 위지만, 한 번 밀린 돌파라 무게를 낮춰 보세요.` : `지금도 ${R} 아래 — 박스 안으로 돌아간 것으로 보고 비중을 점검하세요.`}`};
    if (n < 3) return {k: 'watch', label: `👀 관찰 ${n}/3`, tone: 'warn', title: `💎 관찰 ${n}/3일째 — ${R} 위 유지 중`,
      text: `여기까지 버틴 과거 사례는 3일 모두 유지할 확률이 ${n === 1 ? '75' : '91'}%였습니다. 남은 ${3 - n}일 동안 종가가 ${R} 아래로 내려오는지만 확인하세요.`};
    return {k: 'ok', label: '💎 돌파 확인', tone: 'good', title: `💎 3일 확인 완료 — ${R} 위에서 추세 지속`,
      text: `과거 3일을 버틴 98건은 그 뒤 20거래일 평균 +2.0%, 오른 비율 43%였습니다. 이제 ${R}이 지지선입니다${cur != null && cur < res ? ` — 지금 종가가 그 아래로 내려와 있어 경계가 필요합니다` : ' — 종가로 깨지면 경계하세요'}.`};
  }


  // now.json 의 최근 💎(o.dia)로 관찰 브리핑: 돌파 뒤 20거래일 안이면
  function diaOf(o, N) {
    if (!o || !o.dia || !N || !N._days) return null;
    const ds = N._days, i = ds.indexOf(o.dia.d), cl = o.cl || [];
    if (i < 0 || ds.length - 1 - i > 20) return null;
    const after = []; for (let j = i + 1; j < cl.length && j < ds.length; j++) if (cl[j] != null) after.push(cl[j]);
    return diaWatch(after, o.dia.res);
  }

  // 최근 20거래일 신호의 그날 기준 상태
  //  유지 / ⚠️ 조정(고점 -7%, 20일선 위) / 🟠 위기(종가 < 20일선, 비중 조정) / 🔴 비상(신호가 -7% 또는 고점 -10%, 탈출 → 신호 끝)
  function active(G, d) {
    const t = G.days.indexOf(d);
    if (t < 0) return [];
    return G.sigs.filter((g) => g.d < t && t - g.d <= G.watch).map((g) => {
      const n = Math.min(t - g.d, g.path.length), lv = g.lv || '';
      const emerg = g.em != null && g.em < n ? g.em : null;
      const upto = emerg !== null ? emerg + 1 : n;
      const cur = upto ? g.path[upto - 1] : g.close, top = Math.max(g.close, ...g.path.slice(0, upto));
      const o = {...g, cur, date: G.days[g.d], n: upto, ret: (cur / g.close - 1) * 100, dd: (cur / top - 1) * 100,
        stop: Math.max(g.close * (1 - (G.stop || 7) / 100), top * (1 - (G.drop || 10) / 100))};   // 🔴 다음 장중 비상 가격
      const m = g.m20 && upto ? g.m20[upto - 1] : null;
      o.gap = m ? (cur / m - 1) * 100 : null;
      // 📍 20일선 재돌파 (🚀·🌱만): 20일선을 살짝(−3% 안) 깼다가 다시 위로 올라선 날. −3% 넘게 깨지면 기회 끝
      if (emerg === null && (g.mark === 'rocket' || g.mark === 'quiet') && g.m20) {
        let below = false, rc = null, deep = false;
        for (let k = 0; k < n; k++) {
          const c = g.path[k], m = g.m20[k];
          if (!m) continue;
          if (c < m * 0.97) { deep = true; break; }
          if (c < m) { below = true; rc = null; } else if (below && rc === null) rc = k;
        }
        if (!deep && rc !== null) Object.assign(o, {rc: n - 1 - rc, rcStop: g.m20[n - 1] * 0.97});
      }
      if (g.res) o.dw = diaWatch(g.path.slice(0, upto), g.res);
      if (emerg !== null) Object.assign(o, {state: 'emerg', end: true, endDate: G.days[g.d + emerg + 1]});
      else if (o.rc === 0) o.state = 'reclaim';
      else if (o.dw && n <= 3) o.state = 'dwatch';
      else if (lv[n - 1] === '1') o.state = 'crisis';
      else if (o.dd <= -G.trail) o.state = 'corr';
      else o.state = 'ok';
      return o;
    }).sort((a, b) => (!!a.end - !!b.end) || (ST[a.state] - ST[b.state]) || (rank(a) - rank(b)) || (b.d - a.d));
  }

  // ── 종목 상세(아래에서 올라오는 창): 현재 증시 상태 설명 ──
  function track(r) {
    const lines = [['종가', r.close, 'c']];
    for (const n of [5, 20, 60, 100, 120, 200, 240]) if (r[`ma${n}`] != null) lines.push([`${n}`, r[`ma${n}`], '']);
    const vals = lines.map((l) => l[1]), lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const sorted = [...lines].sort((a, b) => a[1] - b[1]);
    const colors = {'5': '#E24B4A', '20': '#EF9F27', '60': '#F2C230', '100': '#1D9E75', '120': '#1D9E75', '200': '#378ADD', '240': '#378ADD'};
    const pos = sorted.map((l) => (l[1] - lo) / span * 100);
    for (let i = 1; i < pos.length; i++) if (pos[i] - pos[i - 1] < 9) pos[i] = pos[i - 1] + 9;
    const over = pos.at(-1) - 100; if (over > 0) for (let i = 0; i < pos.length; i++) pos[i] = pos[i] * 100 / (100 + over);
    return `<div class="track" aria-label="가격 순 이평선 위치"><div class="ln"></div>${sorted.map((l, i) =>
      `<div class="mk ${l[2]}" style="left:${pos[i]}%"><i style="${l[2] ? '' : `background:${colors[l[0]]}`}"></i><span>${l[0]}</span></div>`).join('')}</div>`;
  }

  function explain(o, sig) {
    // 사실 문장들
    const m = o.ma, c = o.c, g20 = m[20] ? (c / m[20] - 1) * 100 : null, disp = m[60] ? c / m[60] * 100 : null;
    const arr = o.st === '정배열' ? '정배열 (종가 > 5 > 20 > 60 > 100 > 200일선) — 이평선이 모두 위로 가지런한 상승 구조'
      : o.st === '정배열 직전' ? '정배열 직전 — 200일선 하나만 아직 위에 남아 있음'
      : o.st === N2 ? `정배열 직전(기타) — ${esc(o.lag || '')}`
      : o.st === '단기 정배열' ? '단기 정배열 — 신규상장이라 장기선이 없음'
      : '정배열 아님 — 이평선 순서가 흐트러진 상태';
    const trend = o.up ? `5일선이 20일선 위 — ${md(o.since)} 골든크로스부터 ${o.sd + 1}일째 단기 상승추세`
      : `5일선이 20일선 아래 — ${md(o.since)} 데드크로스부터 ${o.sd + 1}일째 쉬는 중`;
    const posi = [g20 != null ? `20일선 대비 ${pctf(g20)}` : null, disp != null ? `60일선 이격도 ${disp.toFixed(0)}%${disp >= 130 ? ' (과열)' : ''}` : null].filter(Boolean).join(' · ');
    const flow = `5일 ${pctf(o.r5)} · 20일 ${pctf(o.r20)} · 52주 고점 대비 ${pctf(o.fh)}`;
    // 한 줄 판단
    let verdict, tone;
    if (sig && sig.state === 'emerg') { verdict = `🔴 비상 — 신호(${md(sig.date)}) 뒤 손절선(신호가 -7% 또는 고점 -10%)을 넘었습니다.`; tone = 'bad'; }
    else if (m[60] && c < m[60]) { verdict = '60일선 아래 — 중기 추세가 꺾인 상태입니다.'; tone = 'bad'; }
    else if (m[20] && c < m[20]) { verdict = '🟠 20일선 아래 — 단기 추세를 벗어난 위기 구간, 비중 조정을 생각할 때입니다.'; tone = 'warn'; }
    else if (disp >= 130) { verdict = '🔥 60일선보다 30% 이상 높은 과열 구간 — 오른 만큼 되돌림이 클 수 있습니다.'; tone = 'warn'; }
    else if (sig && sig.state === 'corr') { verdict = `⚠️ 고점 대비 ${pctf(sig.dd)} 조정 중이지만 20일선 위를 지키고 있습니다${sig.gap != null && sig.gap < 3 ? ' — 20일선이 가까워(3% 미만) 이탈에 주의' : ''}.`; tone = 'warn'; }
    else if (o.up && o.st === '정배열') { verdict = '🚀 정배열 상승추세가 이어지고 있습니다.'; tone = 'good'; }
    else if (o.up) { verdict = '단기 상승추세(5일선 > 20일선)는 살아 있지만 장기선 정리는 아직입니다.'; tone = 'ok'; }
    else { verdict = '20일선 위지만 5일선이 20일선 아래로 내려와 숨 고르는 중입니다.'; tone = 'ok'; }
    return {arr, trend, posi, flow, verdict, tone};
  }

  async function openStock(code) {
    const sheet = $('sheet'), body = $('sheet-body');
    sheet.hidden = false; document.body.classList.add('noscroll');
    body.innerHTML = '<p class="none">불러오는 중…</p>';
    const N = await nowData();
    const G = N && N[code] ? await sigData(N[code].d) : null;
    const o = N && N[code];
    const r = dayRows.find((x) => x.code === code);
    if (!o) { body.innerHTML = `<h3>${esc(r ? r.name : code)}</h3><p class="none">현재 상태 자료가 없습니다.</p>${r ? cardHtml(r) : ''}`; return; }
    // 가장 최근 날짜 기준 신호 상태
    let sig = null;
    if (G) {
      sig = active(G, o.d).find((a) => a.code === code) || null;
    }
    const e = explain(o, sig);
    const dw = diaOf(o, N);
    const marks = o.sig ? icon(o.sig) : '';
    body.innerHTML = `
      <div class="sh-top"><div><h3>${marks ? `<span class="cm">${marks}</span> ` : ''}${esc(o.n)}</h3>
        <p class="sh-meta">${esc(o.mk)} · ${esc(code)} · ${esc(o.sec)}</p></div>
        <div class="sh-price"><b>${fmt(o.c)}</b><span class="${ud(o.chg)}">${pctf(o.chg)}</span><small>${md(o.d)} 종가 · ${fmt(o.amt)}억</small></div></div>
      <div class="sh-act">${window.GZmy && window.GZmy.has(code) ? `<button class="addmy on" data-my="${esc(code)}">💼 내 종목에 있음 · 보기</button>` : `<button class="addmy" data-add="${esc(code)}">＋ 내 종목에 추가 (매수 기록)</button>`}</div>
      <p class="verdict ${e.tone}">${e.verdict}</p>
      ${dw ? `<div class="dwbox ${dw.tone}"><b>${dw.title}</b><p>${dw.text}</p></div>` : ''}
      <dl class="facts">
        <dt>이평선 배열</dt><dd>${e.arr}</dd>
        <dt>단기 추세</dt><dd>${e.trend}</dd>
        <dt>위치</dt><dd>${e.posi}</dd>
        <dt>최근 흐름</dt><dd>${e.flow}</dd>
        ${o.bot && o.bot.st === 'ok' ? `<dt>바닥 확인</dt><dd>${o.bot.st === 'ok' ? `⚓ <b>저점 확인</b> (${md(o.bot.okd)}) — ${md(o.bot.d)} 바닥 후보 저가 ${fmt(o.bot.low)}원을 지키며 직전 고점 ${fmt(o.bot.hi)}원 돌파, 거래량·OBV 상승. <b>손절가 ${fmt(o.bot.low)}원</b> (바닥 저가, 지금 종가 대비 ${pctf((o.bot.low / o.c - 1) * 100)})` : o.bot.st === 'wait' ? `🟡 바닥 후보 (${md(o.bot.d)}) — 한 번 깨고 망치형으로 복귀${o.bot.vx >= 1.5 ? ` · 거래량 ${o.bot.vx}배` : ''}${o.bot.div ? ' · OBV 버팀' : ''}. 아직 사는 자리 아님: ${fmt(o.bot.hi)}원 위로 마감 + 거래량·OBV 상승을 기다림 (후보일에 사면 과거 −0.6%, 확인 뒤 +3.3%)` : `⚪ ${md(o.bot.d)} 바닥 후보였지만 확인 실패 — 저가를 깨거나 10일 안에 돌파 못 함. 아직 ‘떨어지는 중’으로 보고 기다리기`}</dd>` : ''}
        ${o.ichi ? `<dt>일목균형표</dt><dd>${o.ichi.pos === 'up' ? (o.ichi.sy ? '🟢 <b>삼역호전</b> — 구름 위 + 전환선 &gt; 기준선 + 후행스팬 위 (정배열 골든크로스 중 이 경우 과거 20일 평균 +3.5%)' : '🟢 구름대 위') : o.ichi.pos === 'in' ? '🟠 구름대 안 — 위로 뚫기 전까지는 한 단계 낮게 보기' : '🔴 구름대 아래 — 저항이 위에 남아 있음'} · 구름 ${fmt(o.ichi.bot)}~${fmt(o.ichi.top)}원</dd>` : ''}
        ${o.vol ? `<dt>거래량 읽기</dt><dd>${{bad: '🔴', warn: '🟠', good: '🟢', info: '⚪'}[o.vol.lv]} ${esc(o.vol.t)}</dd>` : ''}
        ${o.sig && o.sig.mark === 'rocket' && (N._days || []).filter((d) => d > o.sig.d).length <= 5 ? `<dt>💡 분할 매수</dt><dd>${md(o.sig.d)} 🚀 로켓 — 사려면 <b>오늘은 계획한 금액의 절반만</b>. 5거래일 뒤 종가가 ${fmt(Math.ceil(o.c * 1.05))}원(+5%) 이상이고 20일선 위면 나머지 절반을 추가하세요. 손절가 ${fmt(Math.ceil(o.c * 0.93))}원(−7%)에 닿으면 절반 매도. 과거 로켓을 이렇게 사면 큰 손실(−10% 초과)이 0건이었습니다.</dd>` : ''}
        ${o.sig ? `<dt>최근 신호</dt><dd>${md(o.sig.d)} ${o.sig.mark === 'quiet' ? '🌱 조용한 상승' : o.sig.mark === 'diamond' ? '💎 다이아몬드' : o.sig.mark === 'rocket' ? '🚀 로켓' : o.sig.mark === 'reentry' ? '🔁 정배열 복귀' : '★ 골든크로스'}${o.sig.lag ? ` (골든크로스 ${o.sig.lag}일째에 조건 충족)` : ''}${sig ? ` → 지금 <b>${STATE[sig.state].label}</b> · 신호가 대비 ${pctf(sig.ret)} · 고점 대비 ${pctf(sig.dd)}${sig.end ? '' : ` · 다음 장중 <b>🔴 ${fmt(Math.ceil(sig.stop))}원</b> 이하면 비상`}` : o.sig.d === o.d ? ' — 오늘 새로 뜬 신호' : ' (추적 기간 20거래일 지남)'}</dd>` : ''}
      </dl>
      ${track({close: o.c, ...Object.fromEntries(Object.entries(o.ma).map(([k, v]) => [`ma${k}`, v]))})}
      ${r && r.date !== o.d ? `<details class="grp"><summary>${md(r.date)} 기록 보기</summary>${cardHtml(r)}</details>` : ''}
      <p class="sh-note">${md(o.d)} 종가 기준 자동 설명입니다. 기술적 분류일 뿐 매수 추천이 아닙니다.</p>`;
  }
  function cardHtml(r) {
    const dd = (x) => (x && x !== r.date ? `<em> ${md(x)}</em>` : '');
    return `<article class="stock">
      <div class="st-top"><div>${r.gc ? `<span class="badge ${r.mark === 'rocket' ? 'rkt' : 'gcb'}">${r.mark === 'rocket' ? '🚀 로켓' : '★ 골든크로스'} · ${r.gc === 2 ? '2,000억+' : '1,000억+'}${r.mark === 'crown' ? ' · 진짜 골든크로스' : ''}${r.gclag ? ` · GC ${r.gclag}일째` : ''}</span>` : ''}${r.mark === 'hot' ? `<span class="badge hot">과열 주의 · 이격도 ${r.disp}%</span>` : ''}${r.cand ? `<span class="badge qt">🌿 꾸준 상승 후보 · 60일 +${r.r60}%</span>` : ''}${r.sy ? '<span class="badge qt">일목 삼역호전</span>' : r.ichi === 'in' ? '<span class="badge lag">일목 구름 안</span>' : r.ichi === 'down' ? '<span class="badge lag">일목 구름 아래</span>' : ''}${r.bok ? `<span class="badge qt">⚓ 저점 확인 · 손절가 ${fmt(r.blow)}원 (${md(r.bfrom)} 바닥 저가)</span>` : ''}${r.abok ? `<span class="badge qt">바닥 확인(${md(r.abok)}) 뒤 상승 신호 · 바닥 손절가 ${fmt(r.ablow)}원</span>` : ''}${r.band ? `<span class="badge qt">📐 밴드 눌림 재출발 · 손절가 ${fmt(r.bstop)}</span>` : ''}${r.rest ? `<span class="badge qt">💤 쉬어가는 눌림 · 고점 ${r.dd}% · 거래량 ${r.pv}배</span>` : ''}${r.topx ? `<span class="badge hot">🔺 고점 거래량 ${r.topx}배 · 60일 +${r.r60}%</span>` : ''}${r.re ? '<span class="badge qt">🔁 정배열 복귀 · 장기 정배열 + 5일선 재돌파</span>' : ''}${r.follow ? '<span class="badge out">신호 뒤 추적 중</span>' : ''}${r.quiet ? `<span class="badge qt">🌱 조용한 상승${r.qlag ? ` · GC ${r.qlag}일째` : ''}</span>` : ''}${r.sx ? `<span class="badge sg">거래량 급증 ${r.sx}배 (10일 평균 대비) · ${r.market === 'KOSPI' ? '코스피' : '코스닥'} ${r.srank}위</span>` : ''}${r.dia ? `<span class="badge dia">💎 저항선 ${fmt(r.res)}원 돌파 · 거래량 ${r.vx}배</span>` : ''}<span class="badge st">${esc(r.status)}</span>${(r.status === N2 || r.follow) && r.lag ? `<span class="badge lag">${esc(r.lag)}</span>` : ''}${r.tracked ? '<span class="badge out">상위100 밖</span>' : ''}</div>
      <span class="st-meta">${r.rank ? `${r.rank}위` : ''}</span></div>
      <div class="nums">
        <div><span>거래대금</span><b>${fmt(r.amount_eok)}억</b>${r.amount_estimated ? '<em> 추정</em>' : ''}${dd(r.amount_date)}</div>
        <div><span>거래량</span><b>${fmt(r.volume)}</b>${dd(r.volume_date)}</div>
        <div><span>종가</span><b>${fmt(r.close)}</b>${dd(r.price_date)}</div>
      </div>${track(r)}</article>`;
  }
  const closeSheet = () => { $('sheet').hidden = true; document.body.classList.remove('noscroll'); };
  $('sheet').addEventListener('click', (e) => {
    if (e.target.id === 'sheet' || e.target.closest('.sh-close')) { closeSheet(); return; }
    const add = e.target.closest('[data-add]'), my = e.target.closest('[data-my]');
    if (add && window.GZmy) window.GZmy.startAdd(add.dataset.add);
    if (my && window.GZmy) { closeSheet(); window.GZmy.show(my.dataset.my); }
  });
  // 내 종목(my.js)이 쓰는 도구
  window.GZ = {icon, diaOf, diaWatch, select, nowData, sigData, active, explain, openStock, closeSheet, md, fmt, pctf, esc, ud, STATE, MARK};
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  document.querySelector('.tab[data-v="journal"]')?.addEventListener('click', () => { if (sel) brief(sel); });
  try { if (localStorage.getItem('gazua.adv') === '1') $('adv').open = true; } catch (e) { /* 무시 */ }
  $('adv')?.addEventListener('toggle', () => { try { localStorage.setItem('gazua.adv', $('adv').open ? '1' : '0'); } catch (e) { /* 무시 */ } });
  $('brief')?.addEventListener('click', (e) => { const b = e.target.closest('[data-code]'); if (b) openStock(b.dataset.code); });
  $('lists').addEventListener('click', (e) => { const b = e.target.closest('[data-code]'); if (b) openStock(b.dataset.code); });

  // ── 날짜별 막대 ──
  function chart() {
    const ds = dates();
    const max = Math.max(1, ...ds.map((d) => count(d, '정배열') + count(d, '정배열 직전') + count(d, N2)));
    $('chart').innerHTML = ds.map((d) => {
      const al = count(d, '정배열'), nr = count(d, '정배열 직전'), n2 = count(d, N2);
      return `<button class="bar${d === sel ? ' sel' : ''}" data-d="${d}" title="${d} 정배열 ${al} · 직전 ${nr} · 직전(기타) ${n2}">
        <div class="g" style="height:${al / max * 100}%"></div><div class="y" style="height:${nr / max * 100}%"></div><div class="o" style="height:${n2 / max * 100}%"></div><label>${md(d)}</label></button>`;
    }).join('');
    $('chart').scrollLeft = 1e6;
  }


  // ── 첫 화면: 오늘의 브리핑 (초보자용) ──
  //  ① 내 종목 점검 ② 오늘 주목할 종목(검증된 신호만, 최대 5) ③ 조심할 것
  const PICK = {
    bok: {name: '저점 확인', ic: '⚓', rank: 1.5, why: (r) => `하락하다 한 번 더 깨고 망치형으로 복귀한 뒤(${md(r.bfrom)}), 그 저가를 지키며 직전 고점을 뚫었어요 · 거래량·OBV도 상승`, past: '과거 20일 평균 +3.3% · 오른 비율 56%'},
    band: {name: '밴드 눌림 재출발', ic: '📐', rank: 0.5, why: '정배열 종목이 20일 밴드까지 눌렸다가 다시 위로 마감', past: '과거 20일 평균 +4.3% · 오른 비율 51%'},
    rest: {name: '쉬어가는 눌림', ic: '💤', rank: 1, why: (r) => `정배열 상승 중 고점 대비 ${r.dd}% 쉬는데, 거래량은 평소의 ${r.pv}배로 줄었어요 — 파는 사람이 적은 ‘쉬는 중’`, past: '과거 20일 평균 +5.0% · 오른 비율 51%'},
    re: {name: '정배열 복귀', ic: '🔁', rank: 0, why: '쉬던 상승 종목이 다시 오르기 시작했어요 (장기 정배열 + 5일선 재돌파)', past: '과거 20일 평균 +4.3% · 오른 비율 53%'},
    cand: {name: '꾸준 상승 후보', ic: '🌿', rank: 2, why: (r) => `최근 60일 +${r.r60}%로 시장 상위 10%, 과열 없이 정배열 유지 중`, past: '꾸준한 상승으로 이어진 비율이 보통의 2.7배'},
    rocket: {name: '로켓', ic: '🚀', rank: 3, why: (r) => `정배열 종목에 제대로 된 상승 신호 (거래대금 ${fmt(r.amount_eok)}억)`, past: '💡 절반만 사고, 오르면 나머지 · 과거 20일 평균 +2.6%'},
    quiet: {name: '조용한 상승', ic: '🌱', rank: 4, why: '거래는 적지만 🚀와 같은 상승 신호', past: '과거 20일 평균 +2.2% · 오른 비율 45%'},
  };
  const kindOf = (r) => (r.re ? 're' : r.band ? 'band' : r.rest ? 'rest' : r.bok ? 'bok' : r.cand ? 'cand' : r.mark === 'rocket' && r.gc ? 'rocket' : r.quiet ? 'quiet' : null);
  const bItem = (light, code, name, line, sub) => `<button class="bi" data-code="${esc(code)}"><span class="lt">${light}</span><span class="bt"><b>${name}</b><span>${line}</span>${sub ? `<small>${sub}</small>` : ''}</span><span class="go">›</span></button>`;

  async function brief(d) {
    const el = $('brief');
    if (!el) return;
    const latest = dates().at(-1);
    const all = await month(d.slice(0, 7));
    if (sel !== d) return;
    const rows = (all || []).filter((r) => r.date === d);
    // ② 상승 조건을 많이 채운 종목 (7가지 체크) — 초보자는 이 순서대로만 보면 됨
    const CK = ['정배열', '과열 아님', '20일선 상승', '일목 삼역호전', '60일 상위 20% 강세', '거래량 경고 없음', '최근 5일 골든크로스'];
    const SCP = {7: '과거 20일 평균 +7.4% · 오른 비율 57%', 6: '과거 20일 평균 +5.0% · 오른 비율 51%', 5: '과거 20일 평균 +2.0% · 오른 비율 45%'};
    const best = {};
    for (const r of rows) {
      const k = kindOf(r);
      if (!(r.sc >= 5 && (k || r.sc >= 6))) continue;
      const b = best[r.code];
      if (!b || r.sc > b.r.sc || (k && !b.k)) best[r.code] = {r, k};
    }
    const picks = Object.values(best).sort((a, b) => b.r.sc - a.r.sc || (!!b.k - !!a.k) || (b.k && a.k ? PICK[a.k].rank - PICK[b.k].rank : 0) || (!!b.r.abok - !!a.r.abok) || b.r.amount_eok - a.r.amount_eok);
    const top = picks.slice(0, 5);
    const dots = (ck) => [...(ck || '')].map((x) => (x === '1' ? '<i class="ck on"></i>' : '<i class="ck"></i>')).join('');
    const pickHtml = top.length ? top.map(({r, k}) => {
      const P = k ? PICK[k] : null;
      const NO = ['정배열 아님', '과열(60일선과 너무 멂)', '20일선 꺾임', '일목 삼역호전 아님', '강세 약함', '거래량 경고', '최근 골든크로스 없음'];
      const miss = [...(r.ck || '')].map((x, i) => (x === '0' ? NO[i] : null)).filter(Boolean);
      const stop = r.band && r.bstop ? r.bstop : Math.max(Math.ceil(r.close * 0.93), r.ma20 && r.ma20 < r.close ? Math.ceil(r.ma20) : 0);
      const sl = `<b>손절가 ${fmt(stop)}원</b> (${pctf((stop / r.close - 1) * 100)})`;
      const sig = P ? ` · ${P.ic} ${P.name || ''}`.replace(/ $/, '') : '';
      const ab = r.abok ? ` · ${md(r.abok)} 바닥 확인 뒤 이어진 상승` : '';
      return `<button class="bi" data-code="${esc(r.code)}"><span class="lt sc${r.sc}">${r.sc}<small>/7</small></span><span class="bt"><b>${P ? P.ic + ' ' : ''}${esc(r.name)}</b><span class="cks">${dots(r.ck)}</span><span>${miss.length ? `아쉬운 점: ${miss.join(', ')}` : '7가지 조건을 모두 채웠어요'}${ab}</span><small>${sl}${r.band ? ' · 📐 밴드 눌림 재출발' : ''}</small></span><span class="go">›</span></button>`;
    }).join('') + (picks.length > 5 ? `<p class="bmore">그 밖에 ${picks.length - 5}종목은 ‘전체 보기’에 있어요.</p>` : '')
      : '<p class="bnone">오늘은 상승 조건을 많이 채운 종목이 없어요. 쉬어 가는 것도 전략입니다.</p>';
    const bokNow = rows.filter((r) => r.bok);
    const bokHtml = bokNow.length ? `<p class="bwatch">⚓ 오늘 바닥 확인: ${bokNow.map((r) => `${esc(r.name)} (손절가 ${fmt(r.blow)}원)`).join(', ')} — 하락하던 종목이라 점수는 낮지만, 바닥 확인 뒤 과거 20일 평균 +3.3%</p>` : '';
    const ckHelp = `<details class="mklg"><summary>❔ 7가지 상승 조건</summary><ol class="cklist">${CK.map((x) => `<li>${x}</li>`).join('')}</ol><p class="dwnote">2025~2026년 데이터: 7개 모두 20일 평균 +7.4%(57% 상승) · 6개 +5.0%(51%) · 5개 +2.0% · 4개 이하 약 −0.5%(42% 안팎). 점수가 높아도 손절가는 꼭 지키세요.</p></details>`;
    // ③ 조심 + 🟡 지켜보기 (진행 중인 신호 상태)
    const G = await sigData(d);
    if (sel !== d) return;
    const act = G ? active(G, d) : [];
    const warn = [], watch = [];
    const seen = new Set();
    act.sort((x, y) => (x.state === 'emerg' ? 0 : 1) - (y.state === 'emerg' ? 0 : 1));
    for (const a of act) {
      if (seen.has(a.code)) continue;
      const lv = a.lv || '', newCrisis = a.state === 'crisis' && (a.n === 1 || lv[a.n - 2] === '0');   // 오늘 처음 20일선 아래로
      if ((a.state === 'emerg' && a.endDate === d) || (!a.end && newCrisis)) seen.add(a.code);
      if (a.state === 'emerg' && a.endDate === d) warn.push(bItem('🔴', a.code, `${icon(a)} ${esc(a.name)}`, `비상 — 신호가 대비 ${pctf(a.ret)} · 고점 대비 ${pctf(a.dd)}, 정리 신호`, `${md(a.date)} 신호 · 기계적으로 정리하는 게 원칙`));
      else if (!a.end && newCrisis) warn.push(bItem('🟠', a.code, `${icon(a)} ${esc(a.name)}`, '오늘 20일선 아래로 내려왔어요 — 비중 줄이기 검토', `${md(a.date)} 신호 · ${fmt(Math.ceil(a.stop))}원 이하면 비상`));
      else if (!a.end && (a.state === 'dwatch' || a.state === 'corr' || a.state === 'reclaim')) watch.push(`${icon(a)}${esc(a.name)}${a.state === 'dwatch' ? ' (💎 관찰)' : a.state === 'corr' ? ' (조정)' : ' (재돌파)'}`);
    }
    for (const r of rows.filter((x) => x.topx)) if (!seen.has(r.code)) { seen.add(r.code); warn.push(bItem('🔴', r.code, `🔺 ${esc(r.name)}`, `60일 +${r.r60}% 오른 뒤 거래량 ${r.topx}배 폭발 — 줄일 자리, 추격 금지`, '과거 20일 평균 −2.7% · 중앙값 −10.9%')); }
    for (const r of rows.filter((x) => x.mark === 'hot' && x.gc)) warn.push(bItem('🔴', r.code, `★ ${esc(r.name)}`, `과열 — 60일선보다 ${Math.round(r.disp - 100)}% 위, 추격 금지`, '과거 과열 신호는 20일 평균 −3.8%'));
    // ① 내 종목
    let myHtml = '';
    const chk = window.GZmy && window.GZmy.check ? await window.GZmy.check() : null;
    if (sel !== d) return;
    if (chk == null) myHtml = '<p class="bnone">내 종목 상태를 불러오지 못했어요.</p>';
    else if (!chk.length) myHtml = '<p class="bnone">산 종목을 💼 내 종목에 기록하면, 위험한 종목을 여기서 먼저 알려 드려요.</p>';
    else {
      const bad = chk.filter((x) => x.tone !== 'ok' && x.tone !== 'mute');
      const L = {bad: '🔴', warn: '🟠', ok: '🟢', mute: '⚪'};
      myHtml = (bad.length ? bad : chk.slice(0, 1)).slice(0, 3).map((x) => bItem(L[x.tone], x.h.code, esc(x.h.name), x.text, x.pnl != null ? `수익률 ${pctf(x.pnl)}` : '')).join('')
        + (bad.length ? (chk.length > bad.length ? `<p class="bmore">나머지 ${chk.length - bad.length}종목은 이상 없음</p>` : '') : `<p class="bmore">보유 ${chk.length}종목 모두 이상 없음</p>`);
      if (d !== latest) myHtml = '<p class="bmore">내 종목 점검은 항상 최신 종가 기준이에요.</p>' + myHtml;
    }
    const guide = (() => { try { return !localStorage.getItem('gazua.guide.v1'); } catch (e) { return false; } })();
    el.innerHTML = `
      ${guide ? `<div class="bguide"><b>👋 이 앱 보는 법</b>
        <ol><li><b>내 종목</b>에 위험 표시(🔴🟠)가 있는지 먼저 봅니다.</li><li><b>상승 조건 점수</b>(7점 만점)가 높은 종목부터 눌러 봅니다. 초록 점이 많을수록 조건을 많이 채운 종목이에요.</li><li>샀다면 💼에 기록하고, 알려 주는 <b>비상 가격</b>을 꼭 지킵니다.</li></ol>
        <p>원칙: 신호 뜬 날은 절반만 사고 오르는 게 확인되면 나머지 · 과열 종목 추격 금지 · 비상 가격에선 기계적으로 정리 · 신호 하나만 믿고 몰빵 금지</p>
        <button class="btn" id="guideok">알겠어요</button></div>` : ''}
      <h2 class="btitle">${md(d)} 브리핑${d === latest ? '' : ' <small>(지난 날짜)</small>'}</h2>
      <section class="bcard"><h3>① 💼 내 종목 점검</h3>${myHtml}</section>
      <section class="bcard"><h3>② 🏆 상승 조건을 많이 채운 종목 <span class="cnt">${Math.min(picks.length, 5)}</span></h3>${ckHelp}${pickHtml}${bokHtml}
        ${watch.length ? `<p class="bwatch">🟡 지켜보는 중: ${watch.slice(0, 6).join(', ')}${watch.length > 6 ? ' 외' : ''}</p>` : ''}</section>
      <section class="bcard"><h3>③ ⚠️ 조심할 것 <span class="cnt">${warn.length}</span></h3>${warn.length ? warn.slice(0, 5).join('') + (warn.length > 5 ? `<p class="bmore">그 밖에 ${warn.length - 5}종목</p>` : '') : '<p class="bnone">오늘 새로 위험해진 신호는 없어요. (계속 위기인 종목은 ‘전체 보기 → 진행 중인 신호’에)</p>'}</section>
      <p class="bnote">🟢 관심 · 🟡 지켜보기 · 🟠 비중 점검 · 🔴 조심/정리. 기술적 분류일 뿐 매수 추천이 아닙니다.</p>`;
    $('guideok')?.addEventListener('click', () => { try { localStorage.setItem('gazua.guide.v1', '1'); } catch (e) { /* 저장 불가 */ } brief(d); });
  }

  function select(d) {
    sel = d; view = [+d.slice(0, 4), +d.slice(5, 7)];
    summary(d); calendar(); lists(d); chart(); brief(d);
  }

  $('days').addEventListener('click', (e) => { const b = e.target.closest('.day'); if (b && !b.disabled) { select(b.dataset.d); $('dayTitle').scrollIntoView({behavior: 'smooth'}); } });
  $('chart').addEventListener('click', (e) => { const b = e.target.closest('.bar'); if (b) select(b.dataset.d); });
  $('prev').onclick = () => move(-1); $('next').onclick = () => move(1);
  $('year').onchange = () => { view = [+$('year').value, view[1]]; calendar(); };
  $('month').onchange = () => { view = [view[0], +$('month').value]; calendar(); };

  load('days').then((rows) => {
    idx = Object.fromEntries(rows.map((x) => [x.d, x])); fillSelects();
    const ds = dates();
    if (ds.length) select(ds.at(-1)); else $('summary').textContent = '아직 기록이 없습니다.';
  }).catch(() => { $('summary').textContent = '데이터를 불러오지 못했습니다. 인터넷 연결을 확인하세요.'; });

  // 새 버전이 올라오면 자동으로 새로고침 (설치한 앱을 다시 열 때도 확인)
  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then((reg) => {
      const check = () => reg.update().catch(() => {});
      check();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    }).catch(() => {});
  }
})();
