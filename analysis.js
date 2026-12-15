(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const md = (d) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '');
  const sign = (v) => (v == null ? '-' : `${v > 0 ? '+' : ''}${v}%`);
  const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const dash = (v, u = '') => (v == null ? '-' : `${v}${u}`);
  let loaded = false;

  // ── 탭 전환 ──
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); });
    const v = t.dataset.v;
    document.querySelectorAll('main.app').forEach((m) => { m.hidden = m.id !== `v-${v}`; });
    if (v === 'analysis' && !loaded) load();
    if (v === 'my') dispatchEvent(new Event('gz:my'));
    scrollTo(0, 0);
  }));

  function tiles(list) {
    return `<div class="tiles">${list.map(([k, v, u]) => `<div class="tile"><span>${k}</span><b>${v}</b>${u ? `<em>${u}</em>` : ''}</div>`).join('')}</div>`;
  }

  function seg(parts) {
    const total = parts.reduce((a, p) => a + p[1], 0) || 1;
    return `<div class="seg" role="img" aria-label="${parts.map((p) => `${p[0]} ${p[1]}건`).join(', ')}">${parts.filter((p) => p[1]).map(([label, n, c]) =>
      `<div class="${c}" style="flex:${n / total}" title="${label} ${n}건 (${Math.round(n / total * 100)}%)">${n}</div>`).join('')}</div>
      <div class="lg">${parts.map(([label, n, c]) => `<span><span class="dot ${c}"></span>${label} ${n}건</span>`).join('')}</div>`;
  }

  function hist(b, label = '정배열 도달까지 걸린 기간 (사례 수)') {
    const ks = Object.keys(b), max = Math.max(1, ...Object.values(b));
    return `<p class="hlabel">${label}</p><div class="hist">${ks.map((k) =>
      `<div class="col" title="${k}: ${b[k]}건"><i style="height:${b[k] / max * 100}%"></i><b style="bottom:calc(${b[k] / max * 100}% + 2px)">${b[k]}</b><span>${k}</span></div>`).join('')}</div>`;
  }

  function row(e, kind) {
    let extra = '';
    if (e.result === 'success') extra = `유지 ${e.hold}일${e.hold_ongoing ? '+' : ''}` + (e.after_days ? ` · 이후 ${e.after_days}일 <span class="${cls(e.after)}">${sign(e.after)}</span>` : '');
    if (e.result === 'fail') extra = e.later_full ? `${md(e.later_full)} 결국 정배열` : e.later_near ? `${md(e.later_near)} 직전 재진입` : '';
    if (e.result === 'ongoing') extra = '진행 중';
    const via = kind === 'short' && e.near_date ? ` · ${md(e.near_date)} 직전` : '';
    return `<div class="ep"><div class="nm">${esc(e.name)}<small>${esc(e.market)} · ${esc(e.sector)}</small></div>
      <div class="rt ${cls(e.ret)}">${sign(e.ret)}</div>
      <div class="dt">${e.lag ? `${esc(e.lag)} · ` : ''}${md(e.start)} → ${md(e.end)} · ${e.days}거래일${e.logged && e.logged !== e.start ? ` · 상위100 첫 기록 ${md(e.logged)}` : ''}${via}${e.fail_stage ? ` · ${e.fail_stage} 단계에서 하락` : ''}</div>
      <div class="ex">${extra}</div></div>`;
  }

  function lists(eps, kind) {
    const groups = [['success', '정배열 도달', 'g'], ['fail', kind === 'short' ? '하락 (5일선 < 20일선)' : kind === 'near2' ? '직전 단계에서 하락 (어긋난 선 3개 이상 / 200일선 이탈)' : '직전 단계에서 하락 (5일선 < 20일선)', 'b'], ['ongoing', '진행 중', 'n']];
    return groups.map(([r, title, c]) => {
      const rs = eps.filter((e) => e.result === r).sort((a, b) => b.start.localeCompare(a.start));
      if (!rs.length) return '';
      return `<details class="eps"${r === 'ongoing' ? ' open' : ''}><summary><span class="dot ${c}"></span>${title} ${rs.length}건</summary>${rs.map((e) => row(e, kind)).join('')}</details>`;
    }).join('');
  }

  function near(d, el = 'an-near', title = '정배열 직전 → 정배열', sub = '200일선만 위에 남은 종목이 완전 정배열로 넘어갔는지') {
    const s = d.summary;
    const tr = (k, v, strong) => `<tr${strong ? ' class="strong"' : ''}><td>${esc(k)}</td><td>${v.total}</td><td>${v.success}</td><td>${v.fail}</td><td>${v.success + v.fail ? Math.round(v.success / (v.success + v.fail) * 100) + '%' : '-'}</td></tr>`;
    let lag = '';
    if (s.by_lag) {
      const all = Object.entries(s.by_lag).sort((x, y) => y[1].total - x[1].total), top = all.slice(0, 8), rest = all.slice(8);
      const etc = rest.reduce((a, [, v]) => ({total: a.total + v.total, success: a.success + v.success, fail: a.fail + v.fail}), {total: 0, success: 0, fail: 0});
      lag = `<table class="lagtbl"><tr><th>어긋난 선</th><th>사례</th><th>도달</th><th>하락</th><th>도달률</th></tr>
        ${Object.entries(s.by_count || {}).sort().map(([k, v]) => tr(k, v, true)).join('')}
        ${top.map(([k, v]) => tr(k, v)).join('')}${rest.length ? tr(`그 외 ${rest.length}가지`, etc) : ''}</table>`;
    }
    $(el).innerHTML = `<h3>${title}</h3><p class="sub">${sub}</p>
      ${tiles([['도달률', dash(s.success_rate), '%'], ['도달까지 (중앙값)', dash(s.days_success_median), '거래일'],
        ['도달 시 평균 수익률', sign(s.ret_success_avg)], ['하락 시 평균 수익률', sign(s.ret_fail_avg)],
        ['도달 후 정배열 유지 (중앙값)', dash(s.hold_median), '거래일'], ['사례', s.total, '건']])}
      ${seg([['정배열 도달', s.success, 'g'], ['직전에서 하락', s.fail, 'b'], ['진행 중', s.ongoing, 'n']])}
      ${lag}
      ${hist(s.buckets)}
      <p class="note2">정배열 도달 뒤 ${d.after}거래일 평균 <b class="${cls(s.after_avg)}">${sign(s.after_avg)}</b> (${s.after_n}건 중 ${s.after_up}건 상승) ·
        하락했던 ${s.fail}건 중 <b>${s.fail_later_full}건</b>은 나중에 결국 정배열 · 하락까지 걸린 기간 중앙값 ${dash(s.days_fail_median, '거래일')}</p>
      ${lists(d.episodes, d.kind || 'near')}`;
  }

  function short(d) {
    const s = d.summary, w = (n) => `${Math.max(2, n / Math.max(1, s.total) * 100)}%`;
    $('an-short').innerHTML = `<h3>단기 정배열 → 직전 → 정배열 (신규상장)</h3><p class="sub">장기선이 없던 신규상장 종목이 단계를 밟아 올라갔는지</p>
      ${tiles([['사례', s.total, '건'], ['직전 도달', s.reached_near, '건'], ['정배열 도달', s.success, '건'], ['하락', s.fail, '건']])}
      <div class="funnel" aria-label="단계별 사례 수">
        <div class="fstep"><div class="fb" style="width:${w(s.total)}"></div><span>단기 정배열 <b>${s.total}</b></span></div>
        <div class="fstep"><div class="fb" style="width:${w(s.reached_near)};background:var(--yellow)"></div><span>→ 직전 도달 <b>${s.reached_near}</b></span></div>
        <div class="fstep"><div class="fb" style="width:${w(s.success)};background:var(--green)"></div><span>→ 정배열 도달 <b>${s.success}</b> (직전 거쳐 ${s.near_then_success})</span></div>
      </div>
      ${seg([['정배열 도달', s.success, 'g'], ['하락', s.fail, 'b'], ['진행 중', s.ongoing, 'n']])}
      <p class="note2">하락 ${s.fail}건: 단기 단계에서 ${s.fail_at_short}건, 직전 단계에서 ${s.near_then_fail}건 · 하락까지 중앙값 ${dash(s.days_fail_median, '거래일')}, 평균 ${sign(s.ret_fail_avg)}<br>
        하락 뒤 나중에 직전 재진입 ${s.fail_later_near}건, 정배열 도달 ${s.fail_later_full}건${s.no_200 ? ` · 200일 데이터가 아직 없어 판정 대기 ${s.no_200}건` : ''}</p>
      ${lists(d.episodes, 'short')}`;
  }

  function runRow(r) {
    return `<div class="ep"><div class="nm">${esc(r.name)}<small>${esc(r.market)} · ${esc(r.sector)}</small></div>
      <div class="rt ${cls(r.ret)}">${sign(r.ret)}</div>
      <div class="dt">${r.entry.slice(2).replace(/-/g, '.')} → ${r.ongoing ? '유지 중' : md(r.exit)} · 유지 ${r.days}거래일${r.ongoing ? '+' : ''} · 최고 ${sign(r.max_gain)}</div>
      <div class="ex">최대 ${Math.round(r.top_amount).toLocaleString('ko-KR')}억</div></div>`;
  }

  function hold(d) {
    const a = d.summary, b = d.big_summary;
    const t = (x) => [['유지 (중앙값)', dash(x.days_median), '거래일'], ['유지 (평균)', dash(x.days_avg), '거래일'],
      ['끝날 때 평균 수익률', sign(x.ret_avg)], ['구간 중 평균 최고', sign(x.max_gain_avg)]];
    $('an-hold').innerHTML = `<h3>정배열 유지기간</h3><p class="sub">정배열이 된 날부터 이평선 배열이 깨질 때까지 · 전체 ${a.total}구간 (유지 중 ${a.ongoing})</p>
      ${tiles(t(a))}
      <p class="note2">끝난 ${a.ended}구간 중 ${a.ret_up}구간(${Math.round(a.ret_up / Math.max(1, a.ended) * 100)}%)이 진입가보다 높게 끝남</p>
      ${hist(a.buckets, '유지 기간별 구간 수 (끝난 구간)')}`;
    const years = [...new Set(d.big.map((r) => r.entry.slice(0, 4)))].sort().reverse();
    const counts = {}; d.big.forEach((r) => { counts[r.name] = (counts[r.name] || 0) + 1; });
    const top = Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 12);
    const live = d.big.filter((r) => r.ongoing);
    $('an-big').innerHTML = `<h3>거래대금 1,000억+ 정배열 종목</h3><p class="sub">정배열 구간 중 거래대금 1,000억 이상인 날이 있던 ${b.total}구간 · ${Object.keys(counts).length}종목</p>
      ${tiles(t(b))}
      <p class="note2">끝난 ${b.ended}구간 중 ${b.ret_up}구간(${Math.round(b.ret_up / Math.max(1, b.ended) * 100)}%)이 진입가보다 높게 끝남<br>
        자주 나온 종목: ${top.map(([n, c]) => `${esc(n)} ${c}`).join(' · ')}</p>
      ${hist(b.buckets, '유지 기간별 구간 수 (끝난 구간)')}
      ${live.length ? `<details class="eps" open><summary><span class="dot g"></span>지금 정배열 유지 중 ${live.length}종목</summary>${live.map(runRow).join('')}</details>` : ''}
      ${years.map((y) => `<details class="eps" data-y="${y}"><summary>${y}년 진입 ${d.big.filter((r) => r.entry.startsWith(y)).length}구간</summary></details>`).join('')}`;
    $('an-big').querySelectorAll('details[data-y]').forEach((el) => el.addEventListener('toggle', () => {
      if (el.open && !el.dataset.done) { el.insertAdjacentHTML('beforeend', d.big.filter((r) => r.entry.startsWith(el.dataset.y)).map(runRow).join('')); el.dataset.done = 1; }
    }));
  }

  function conv(d) {
    const s = d.summary, g = d.groups;
    const res = {up: ['상방 이탈', 'g'], down: ['하방 이탈', 'b'], undecided: ['미결정', 'n'], ongoing: ['진행 중', 'n']};
    const rv = (e) => (e.r20 != null ? e.r20 : e.now_ret);
    const row = (e) => `<div class="ep w"><div class="nm">${esc(e.name)}<small>${esc(e.market)} · ${esc(e.sector)}</small></div>
      <div class="rt ${cls(rv(e))}" title="${e.r20 != null ? '20거래일 뒤' : '지금까지'} 수익률">${sign(rv(e))}${e.r20 != null ? '' : '<small> 현재</small>'}</div>
      <div class="dt">${e.start.slice(2).replace(/-/g, '.')} 수렴 ${e.spread}% (전 ${e.spread_before}%) · VWMA ${e.vwma_above ? '위' : '아래'} · ${esc(e.long)}</div>
      <div class="ex"><span class="dot ${res[e.result][1]}"></span>${res[e.result][0]}${e.result === 'up' || e.result === 'down' ? ` ${e.days}일` : ''}${e.full_date ? ` · ${md(e.full_date)} 정배열` : ''}</div></div>`;
    const tr = (k, v) => `<tr><td>${esc(k.replace('👑 왕관 (진짜 골든크로스, 정배열 아님)', '★ 진짜 골든크로스 (정배열 아님)').replace(/^🔥 /, '★ '))}</td><td>${v.total}</td><td>${dash(v.up_rate, '%')}</td><td class="${cls(v.r20_avg)}">${sign(v.r20_avg)}</td><td>${dash(v.r20_up, '%')}</td><td>${dash(v.full_rate, '%')}</td></tr>`;
    const order = ['VWMA가 20일선 위', 'VWMA가 20일선 아래', '장기 정배열(60>100>200)', 'VWMA 위 + 장기 정배열', '장기선 혼조', '장기 역배열(200>100>60)', '장기선 없음'];
    const years = [...new Set(d.episodes.map((e) => e.start.slice(0, 4)))].sort().reverse();
    $('an-conv').innerHTML = `<h3>VWMA·이평선 수렴</h3><p class="sub">VWMA20과 5·20·60일선이 벌어져 있다가 3% 안으로 모인 날부터 20거래일 동안 어느 쪽으로 풀렸는지</p>
      ${tiles([['사례', s.total, '건'], ['상방 이탈 비율', dash(s.up_rate), '%'], ['20일 뒤 평균', sign(s.r20_avg)], ['60일 안 정배열 도달', dash(s.full_rate), '%']])}
      ${seg([['상방 이탈', s.up, 'g'], ['하방 이탈', s.down, 'b'], ['미결정·진행 중', s.undecided + s.ongoing, 'n']])}
      <table class="lagtbl conv"><tr><th>수렴 당시</th><th>사례</th><th>상방</th><th>20일 뒤</th><th>20일 상승</th><th>정배열</th></tr>
        ${tr('전체', s)}${order.filter((k) => g[k]).map((k) => tr(k, g[k])).join('')}</table>
      <p class="note2">이탈까지 중앙값 ${dash(s.up_days_median, '거래일')}(상방) · 20일 뒤 수익률 중앙값 ${sign(s.r20_median)} · 5일 뒤 평균 ${sign(s.r5_avg)}, 10일 뒤 ${sign(s.r10_avg)}</p>
      ${d.recent.length ? `<details class="eps" open><summary><span class="dot n"></span>최근 ${d.params.recent}거래일 수렴 시작 ${d.recent.length}종목</summary>${d.recent.map((e) =>
        row(e).replace('</div></div>', ` · 지금 벌어짐 ${dash(e.now_spread, '%')}</div></div>`)).join('')}</details>` : ''}
      ${years.map((y) => `<details class="eps" data-cy="${y}"><summary>${y}년 수렴 ${d.episodes.filter((e) => e.start.startsWith(y)).length}건</summary></details>`).join('')}`;
    $('an-conv').querySelectorAll('details[data-cy]').forEach((el) => el.addEventListener('toggle', () => {
      if (el.open && !el.dataset.done) { el.insertAdjacentHTML('beforeend', d.episodes.filter((e) => e.start.startsWith(el.dataset.cy)).reverse().map(row).join('')); el.dataset.done = 1; }
    }));
  }

  function gcross(d) {
    const s = d.summary, g = d.groups;
    const MK = {rocket: '🚀', crown: '👑', hot: '🔥', quiet: '🌱', diamond: '💎', reentry: '🔁'};
    const st = (e) => window.GZ && window.GZ.icon ? window.GZ.icon(e) : (MK[e.mark] || '');   // 아이콘 하나만
    const row = (e) => `<div class="ep w"><div class="nm">${esc(e.name)} <span class="gst">${st(e)}</span><small>${esc(e.market)} · ${esc(e.sector)}</small></div>
      <div class="rt ${cls(e.emerg_date ? e.emerg_ret : e.r20 ?? e.now_ret)}">${e.emerg_date ? sign(e.emerg_ret) : e.r20 != null ? sign(e.r20) : sign(e.now_ret) + '<small> 현재</small>'}</div>
      <div class="dt">${e.start.slice(2).replace(/-/g, '.')} 신호${e.lag ? ` (GC ${e.lag}일째)` : ''} · ${Math.round(e.amount).toLocaleString('ko-KR')}억 · 이격도 ${dash(e.disp, '%')} · 당시 ${esc(e.status)}</div>
      <div class="ex">${e.emerg_date ? `🔴 ${md(e.emerg_date)} 비상 (${e.emerg_days}일째)` : e.crisis_date ? `🟠 ${md(e.crisis_date)} 위기 (${e.crisis_days}일째) · 비상 없음` : e.corr_date ? `⚠️ ${md(e.corr_date)} 조정만` : '<span class="dot g"></span>조정 없음'} · 고점 ${sign(e.max_gain)} (${e.peak_days}일째) · 상승추세 ${e.hold}일${e.result === 'ongoing' ? ' 유지 중' : ''}</div></div>`;
    const tr = (k, v) => `<tr><td>${esc(k.replace('👑 왕관 (진짜 골든크로스, 정배열 아님)', '★ 진짜 골든크로스 (정배열 아님)').replace(/^🔥 /, '★ '))}</td><td>${v.total}</td><td>${sign(v.max_gain_median)}</td><td class="${cls(v.r20_avg)}">${sign(v.r20_avg)}</td><td>${dash(v.crisis_rate, '%')}</td><td>${dash(v.emerg_rate, '%')}</td><td class="${cls(v.strat2_avg)}">${sign(v.strat2_avg)}</td></tr>`;
    const order = ['🔁 정배열 복귀 (장기 정배열 + 5일선 재돌파 + 과열 아님)', '💎 다이아몬드 (박스권 → 거래량 10배 저항선 돌파)', '🌱 조용한 상승 (거래대금 10억~1,000억 + 🚀 조건)', '🚀 로켓 (정배열 + 진짜 골든크로스)', '👑 왕관 (진짜 골든크로스, 정배열 아님)', '★ 별표만', '🔥 과열 (60일선 이격도 130%+)', '골든크로스 당일 신호', '⏩ 따라잡기 (골든크로스 며칠 뒤)', '★ 1,000억+', '★★ 2,000억+'];
    const years = [...new Set(d.episodes.map((e) => e.start.slice(0, 4)))].sort().reverse();
    const live = d.ongoing.filter((e) => !e.emerg_date);
    $('an-gc').innerHTML = `<h3>★ 골든크로스 신호 이후</h3><p class="sub">별표 신호(1,000억+ · 캔들이 5·20일선 위) 뒤 고점까지 얼마나 갔는지, 상승추세(5일선>20일선)가 며칠 갔는지, 조정·위기·비상 단계별 결과</p>
      ${tiles([['신호', s.total, '건'], ['고점까지 (중앙값)', sign(s.max_gain_median)], ['고점까지 걸린 날', dash(s.peak_days_median), '거래일'], ['상승추세 유지 (중앙값)', dash(s.hold_median), '거래일'],
        ['20일 보유 평균', sign(s.r20_avg)], ['비상 때 탈출 평균', sign(s.strat2_avg)]])}
      <p class="note2">신호 뒤 ${d.watch}거래일 안에: ⚠️ 조정(고점 -${d.trail}%) ${dash(s.corr_rate, '%')} · 🟠 위기(20일선 이탈) ${dash(s.crisis_rate, '%')} (중앙 ${dash(s.crisis_days_median, '일째')}) · 🔴 비상(신호가 -7% 또는 고점 -10%) ${dash(s.emerg_rate, '%')} (중앙 ${dash(s.emerg_days_median, '일째')}, 그날 평균 ${sign(s.emerg_ret_avg)})<br>
        −15% 넘는 큰 손실: 그대로 보유 ${s.big_loss_hold}건 → 비상 때 탈출 ${s.big_loss_strat2}건</p>
      <table class="lagtbl conv"><tr><th>구분</th><th>사례</th><th>고점</th><th>20일 보유</th><th>🟠 위기</th><th>🔴 비상</th><th>비상 탈출</th></tr>
        ${tr('전체', s)}${order.filter((k) => g[k]).map((k) => tr(k, g[k])).join('')}</table>
      <p class="hlabel">고점 = 고점까지 수익률 중앙값 · 위기 = 신호 뒤 ${d.watch}거래일 안에 한 번이라도 20일선 아래로 내려간 비율 · 비상 = 신호가 -7% 또는 고점 -10%에 닿은 비율 · 비상 탈출 = 비상이 뜬 날 판 것으로, 아니면 ${d.watch}일 뒤 판 것으로 친 평균</p>
      ${live.length ? `<details class="eps" open><summary><span class="dot g"></span>최근 ${d.watch}거래일 신호 중 비상 아닌 ${live.length}종목</summary>${live.map(row).join('')}</details>` : ''}
      ${d.diamonds && d.diamonds.length ? `<details class="eps"><summary>💎 다이아몬드 ${d.diamonds.length}건 (최근 순)</summary>${d.diamonds.map(row).join('')}</details>` : ''}
      ${years.map((y) => `<details class="eps" data-gy="${y}"><summary>${y}년 신호 ${d.episodes.filter((e) => e.start.startsWith(y)).length}건</summary></details>`).join('')}`;
    $('an-gc').querySelectorAll('details[data-gy]').forEach((el) => el.addEventListener('toggle', () => {
      if (el.open && !el.dataset.done) { el.insertAdjacentHTML('beforeend', d.episodes.filter((e) => e.start.startsWith(el.dataset.gy)).reverse().map(row).join('')); el.dataset.done = 1; }
    }));
  }


  async function load() {
    try {
      const r = await fetch(`data/transitions.json?ts=${Date.now()}`, {cache: 'no-store'});
      const d = await r.json();
      $('an-asof').textContent = `${d.start} ~ ${d.asof} 기록 기준`;
      near({...d.near, after: d.after_days}); near({...d.near2, after: d.after_days, kind: 'near2'}, 'an-near2', '정배열 직전(기타) → 정배열', '200일선은 제자리, 5·20·60·100일선 중 1~2개가 어긋난 종목이 완전 정배열로 넘어갔는지'); short(d.short); hold(d.runs); loaded = true;
      fetch(`data/gcross.json?ts=${Date.now()}`, {cache: 'no-store'}).then((r) => r.json()).then(gcross).catch(() => { $('an-gc').textContent = '골든크로스 분석 데이터를 불러오지 못했습니다.'; });
      fetch(`data/converge.json?ts=${Date.now()}`, {cache: 'no-store'}).then((r) => r.json()).then(conv).catch(() => { $('an-conv').textContent = '수렴 분석 데이터를 불러오지 못했습니다.'; });
    } catch (e) { $('an-near').textContent = '분석 데이터를 불러오지 못했습니다.'; }
  }
})();
