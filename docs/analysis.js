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
    $('v-journal').hidden = v !== 'journal'; $('v-analysis').hidden = v !== 'analysis';
    if (v === 'analysis' && !loaded) load();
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

  function hist(b) {
    const ks = Object.keys(b), max = Math.max(1, ...Object.values(b));
    return `<p class="hlabel">정배열 도달까지 걸린 기간 (사례 수)</p><div class="hist">${ks.map((k) =>
      `<div class="col" title="${k}: ${b[k]}건"><i style="height:${b[k] / max * 100}%"></i><b style="bottom:calc(${b[k] / max * 100}% + 2px)">${b[k]}</b><span>${k}</span></div>`).join('')}</div>`;
  }

  function row(e, kind) {
    let extra = '';
    if (e.result === 'success') extra = e.after_days ? `이후 ${e.after_days}일 <span class="${cls(e.after)}">${sign(e.after)}</span>` : '';
    if (e.result === 'fail') extra = e.later_full ? `${md(e.later_full)} 결국 정배열` : e.later_near ? `${md(e.later_near)} 직전 재진입` : '';
    if (e.result === 'ongoing') extra = '진행 중';
    const via = kind === 'short' && e.near_date ? ` · ${md(e.near_date)} 직전` : '';
    return `<div class="ep"><div class="nm">${esc(e.name)}<small>${esc(e.market)} · ${esc(e.sector)}</small></div>
      <div class="rt ${cls(e.ret)}">${sign(e.ret)}</div>
      <div class="dt">${md(e.start)} → ${md(e.end)} · ${e.days}거래일${via}${e.fail_stage ? ` · ${e.fail_stage} 단계에서 하락` : ''}</div>
      <div class="ex">${extra}</div></div>`;
  }

  function lists(eps, kind) {
    const groups = [['success', '정배열 도달', 'g'], ['fail', kind === 'short' ? '하락 (5일선 < 20일선)' : '직전 단계에서 하락 (5일선 < 20일선)', 'b'], ['ongoing', '진행 중', 'n']];
    return groups.map(([r, title, c]) => {
      const rs = eps.filter((e) => e.result === r).sort((a, b) => b.start.localeCompare(a.start));
      if (!rs.length) return '';
      return `<details class="eps"${r === 'ongoing' ? ' open' : ''}><summary><span class="dot ${c}"></span>${title} ${rs.length}건</summary>${rs.map((e) => row(e, kind)).join('')}</details>`;
    }).join('');
  }

  function near(d) {
    const s = d.summary;
    $('an-near').innerHTML = `<h3>정배열 직전 → 정배열</h3><p class="sub">200일선만 위에 남은 종목이 완전 정배열로 넘어갔는지</p>
      ${tiles([['도달률', dash(s.success_rate), '%'], ['도달까지 (중앙값)', dash(s.days_success_median), '거래일'],
        ['도달 시 평균 수익률', sign(s.ret_success_avg)], ['하락 시 평균 수익률', sign(s.ret_fail_avg)]])}
      ${seg([['정배열 도달', s.success, 'g'], ['직전에서 하락', s.fail, 'b'], ['진행 중', s.ongoing, 'n']])}
      ${hist(s.buckets)}
      <p class="note2">정배열 도달 뒤 ${d.after}거래일 평균 <b class="${cls(s.after_avg)}">${sign(s.after_avg)}</b> (${s.after_n}건 중 ${s.after_up}건 상승) ·
        하락했던 ${s.fail}건 중 <b>${s.fail_later_full}건</b>은 나중에 결국 정배열 · 하락까지 걸린 기간 중앙값 ${dash(s.days_fail_median, '거래일')}</p>
      ${lists(d.episodes, 'near')}`;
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

  async function load() {
    try {
      const r = await fetch(`data/transitions.json?ts=${Date.now()}`, {cache: 'no-store'});
      const d = await r.json();
      $('an-asof').textContent = `${d.asof} 종가까지 추적`;
      near({...d.near, after: d.after_days}); short(d.short); loaded = true;
    } catch (e) { $('an-near').textContent = '분석 데이터를 불러오지 못했습니다.'; }
  }
})();
