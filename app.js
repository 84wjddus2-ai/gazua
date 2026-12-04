(() => {
  const $ = (id) => document.getElementById(id);
  const N2 = '정배열 직전(기타)', GC = '골든크로스';
  const stars = (r) => (r.gc === 2 ? '★★' : r.gc === 1 ? '★' : '');
  const MARK = {rocket: '🚀', crown: '👑', hot: '🔥'}, RANK = {rocket: 0, crown: 1, hot: 3};
  const mk = (r) => MARK[r.mark] || '';
  const rank = (r) => (r.mark in RANK ? RANK[r.mark] : 2);
  const STATE = {ok: {icon: '', label: '유지'}, corr: {icon: '⚠️', label: '조정'}, crisis: {icon: '🟠', label: '위기 · 비중 조정'}, emerg: {icon: '🔴', label: '비상 · 탈출'}};
  const ST = {crisis: 0, corr: 1, ok: 2, emerg: 3};
  const pctf = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  let SIG = null;   // 진행 중인 신호용 (gcsig.json, 처음 한 번만 받음)
  const sigData = () => (SIG ||= fetch(`data/gcsig.json?ts=${Date.now()}`, {cache: 'no-store'}).then((r) => r.json()).catch(() => { SIG = null; return null; }));
  const fmt = (n) => (n == null ? '-' : Math.round(n).toLocaleString('ko-KR'));
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  let idx = {}, sel = null, view = null;
  const months = {};

  async function load(path) {
    const r = await fetch(`data/${path}.json?ts=${Date.now()}`, {cache: 'no-store'});
    return (await r.json()).rows || [];
  }
  // 월별 종목 행은 그 달을 열 때만 받는다
  const month = (ym) => (months[ym] ||= load(`j/${ym}`).catch(() => { delete months[ym]; return null; }));
  const dates = () => Object.keys(idx).sort();
  const KEY = {'정배열': 'al', '정배열 직전': 'nr', [N2]: 'n2', '단기 정배열': 'sh'};
  const count = (d, st) => (idx[d] ? idx[d][KEY[st]] || 0 : 0);

  function summary(d) {
    const x = idx[d] || {}, al = count(d, '정배열'), nr = count(d, '정배열 직전'), n2 = count(d, N2);
    const n = x.scanned ?? '-';
    $('summary').innerHTML = `<b>${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일</b> 종가 기준, 거래대금 상위 <b>${n}</b>종목 중 정배열 <b>${al}</b>종목, 정배열 직전 <b>${nr}</b>종목, 직전(기타) <b>${n2}</b>종목${x.gc ? `, <b class="gcs">★ 골든크로스 ${x.gc}</b>종목` : ''}${x.t ? ` <span class="muted">(상위100 밖 추적 ${x.t} 포함)</span>` : ''}`;
    $('s-scan').textContent = n; $('s-al').textContent = al; $('s-near').textContent = nr; $('s-near2').textContent = n2;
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
      const has = !!idx[iso];
      const al = count(iso, '정배열'), nr = count(iso, '정배열 직전'), n2 = count(iso, N2);
      const top = ((idx[iso] || {}).names || []).map(esc).join('<br>');
      h += `<button class="day${has ? ' has' : ' empty'}${iso === sel ? ' sel' : ''}${iso === todayIso ? ' today' : ''}" data-d="${iso}" ${has ? '' : 'disabled'}>
        <span class="n">${d}</span>${has ? `<span class="chips"><i class="chip g">${al}</i>${(idx[iso] || {}).gc ? `<i class="chip r">★${idx[iso].gc}</i>` : ''}${(idx[iso] || {}).rk ? `<i class="chip k">🚀${idx[iso].rk}</i>` : ''}</span><span class="names">${top}</span>` : ''}</button>`;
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

  // ── 종목 카드 ──
  function track(r) {
    const lines = [['종가', r.close, 'c']];
    for (const n of [5, 20, 60, 100, 120, 200, 240]) if (r[`ma${n}`] != null) lines.push([`${n}`, r[`ma${n}`], '']);
    const vals = lines.map((l) => l[1]), lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const sorted = [...lines].sort((a, b) => a[1] - b[1]);
    const colors = {'5': '#E24B4A', '20': '#EF9F27', '60': '#F2C230', '100': '#1D9E75', '120': '#1D9E75', '200': '#378ADD', '240': '#378ADD'};
    // 겹치지 않게 최소 간격을 두고 배치
    const pos = sorted.map((l) => (l[1] - lo) / span * 100);
    for (let i = 1; i < pos.length; i++) if (pos[i] - pos[i - 1] < 9) pos[i] = pos[i - 1] + 9;
    const over = pos.at(-1) - 100; if (over > 0) for (let i = 0; i < pos.length; i++) pos[i] = pos[i] * 100 / (100 + over);
    return `<div class="track" aria-label="가격 순 이평선 위치"><div class="ln"></div>${sorted.map((l, i) =>
      `<div class="mk ${l[2]}" style="left:${pos[i]}%"><i style="${l[2] ? '' : `background:${colors[l[0]]}`}"></i><span>${l[0]}</span></div>`).join('')}</div>`;
  }
  function card(r, sec) {
    const cls = r.status === '정배열' ? 'g' : r.status === '정배열 직전' ? 'y' : r.status === N2 ? 'o' : r.status === GC ? 'r' : 's';
    const dd = (x) => (x && x !== r.date ? `<em> ${md(x)}</em>` : '');
    return `<article class="stock ${cls}">
      <div class="st-top"><div><span class="st-name">${esc(r.name)}</span>${r.mark === 'rocket' ? '<span class="badge rkt">🚀 로켓</span>' : r.mark === 'crown' ? '<span class="badge crw">👑 진짜 골든크로스</span>' : r.mark === 'hot' ? `<span class="badge hot">🔥 과열 · 이격도 ${r.disp}%</span>` : ''}${r.gc ? `<span class="badge gcb">${stars(r)} 5·20 골든크로스${r.gclag ? ` · ⏩ GC ${r.gclag}일째` : ''}</span>` : ''}${r.status !== GC && sec === GC ? `<span class="badge st">${esc(r.status)}</span>` : ''}${r.trend_start ? '<span class="badge">추세 시작</span>' : ''}${r.status === N2 && r.lag ? `<span class="badge lag">${esc(r.lag)}</span>` : ''}${r.tracked ? '<span class="badge out">상위100 밖</span>' : ''}</div>
      <span class="st-meta">${esc(r.market)} · ${esc(r.code)}${r.rank ? ` · ${r.rank}위` : ''}</span></div>
      <div class="sector">${esc(r.sector)}</div>
      <div class="nums">
        <div><span>거래대금</span><b>${fmt(r.amount_eok)}억</b>${r.amount_estimated ? '<em> 추정</em>' : ''}${dd(r.amount_date)}</div>
        <div><span>거래량</span><b>${fmt(r.volume)}</b>${dd(r.volume_date)}</div>
        <div><span>종가</span><b>${fmt(r.close)}</b>${dd(r.price_date)}</div>
      </div>${track(r)}</article>`;
  }
  async function lists(d) {
    $('dayTitle').textContent = `${d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 기록`;
    $('lists').innerHTML = '<p class="none">불러오는 중…</p>';
    const all = await month(d.slice(0, 7));
    if (sel !== d) return;
    if (!all) { $('lists').innerHTML = '<p class="none">이 달 기록을 불러오지 못했습니다. 인터넷 연결을 확인하세요.</p>'; return; }
    const rows = all.filter((r) => r.date === d);
    const secs = [[GC, '★ 오늘 새로 뜬 골든크로스 신호', 'r'], ['정배열', '완전 정배열', 'g'], ['정배열 직전', '정배열 직전 (200일선만 위)', 'y'], [N2, '정배열 직전 (다른 선 1~2개 어긋남)', 'o'], ['단기 정배열', '단기 정배열 (신규상장)', 's']];
    $('lists').innerHTML = secs.map(([st, title, c]) => {
      const rs = rows.filter((r) => (st === GC ? r.gc : r.status === st)).sort((a, b) => (st === GC ? ((rank(a) - rank(b)) || (b.gc - a.gc)) : 0) || (!!a.tracked - !!b.tracked) || b.amount_eok - a.amount_eok);
      if (!rs.length && st === GC) return '';
      if (!rs.length) return `<section class="sec"><h3 class="sec-h off"><span class="dot ${c}"></span>${title} <span class="cnt">0</span></h3><p class="none">해당 종목 없음</p></section>`;
      const chip = (r, i) => `<button class="nchip${r.tracked ? ' out' : ''}" data-i="${i}">${r.gc ? `<span class="mk">${mk(r)}</span>` : ''}${esc(r.name)}${r.status === N2 && r.lag ? `<small>${esc(r.lag)}</small>` : ''}${r.trend_start ? '<small class="tr">추세</small>' : ''}${r.gc ? `<i class="star">${stars(r)}</i>${r.gclag ? `<small>⏩GC${r.gclag}일</small>` : ''}` : ''}</button>`;
      return `<section class="sec">
        <button class="sec-h" aria-expanded="false"><span class="dot ${c}"></span>${title} <span class="cnt">${rs.length}</span><span class="chev" aria-hidden="true">›</span></button>
        <div class="nlist">${rs.map(chip).join('')}</div>
        <div class="cards" hidden>${rs.map((r, i) => card(r, st).replace('<article class="stock', `<article data-i="${i}" class="stock`)).join('')}</div></section>`;
    }).join('');
    const G = await sigData();
    if (sel !== d || !G) return;
    const act = active(G, d);
    const html = `<section class="sec act"><h3 class="sec-h off"><span class="dot r"></span>★ 진행 중인 신호 (최근 ${G.watch}거래일) <span class="cnt">${act.filter((a) => !a.end).length}</span></h3>
      ${act.length ? (() => { const row = (a) => `<div class="sig st-${a.state}">
        <div class="sg-n">${STATE[a.state].icon}${MARK[a.mark] || ''}${esc(a.name)} <span class="star">${a.tier === 2 ? '★★' : '★'}</span>${a.lag ? '<small>⏩</small>' : ''}<small>${md(a.date)} 신호</small></div>
        <div class="sg-s"><b class="lab">${STATE[a.state].label}</b> ${a.end ? `${md(a.endDate)} · ` : `${a.n}일째 · `}고점 대비 <b>${pctf(a.dd)}</b> · 신호가 대비 <b class="${a.ret > 0 ? 'up' : a.ret < 0 ? 'down' : ''}">${pctf(a.ret)}</b>${a.state === 'corr' && a.gap != null ? ` · ${a.gap < 3 ? '<b class="near20">🚨 20일선 임박</b> ' : ''}20일선까지 <b>${a.gap.toFixed(1)}%</b>` : ''}</div></div>`;
        const live = act.filter((a) => !a.end), done = act.filter((a) => a.end);
        return live.map(row).join('') + (done.length ? `<details class="eps fin"><summary>🔴 비상 탈출로 끝난 신호 ${done.length}</summary>${done.map(row).join('')}</details>` : ''); })()
        : '<p class="none">최근 신호 없음</p>'}</section>`;
    const first = $('lists').querySelector('.sec');
    if (first && first.querySelector('.dot.r')) first.insertAdjacentHTML('afterend', html); else $('lists').insertAdjacentHTML('afterbegin', html);
  }

  // 최근 20거래일 신호의 그날 기준 상태
  //  유지 / ⚠️ 조정(고점 -7%, 20일선 위) / 🟠 위기(종가 < 20일선, 비중 조정) / 🔴 비상(종가 < 60일선, 탈출 → 신호 끝)
  function active(G, d) {
    const t = G.days.indexOf(d);
    if (t < 0) return [];
    return G.sigs.filter((g) => g.d < t && t - g.d <= G.watch).map((g) => {
      const n = Math.min(t - g.d, g.path.length), lv = g.lv || '';
      const emerg = g.em != null && g.em < n ? g.em : null;   // 🔴 비상: 신호가 -7% 또는 고점 -10% 첫날
      const upto = emerg !== null ? emerg + 1 : n;
      const cur = upto ? g.path[upto - 1] : g.close, top = Math.max(g.close, ...g.path.slice(0, upto));
      const o = {...g, date: G.days[g.d], n: upto, ret: (cur / g.close - 1) * 100, dd: (cur / top - 1) * 100};
      const m = g.m20 && upto ? g.m20[upto - 1] : null;
      o.gap = m ? (cur / m - 1) * 100 : null;          // 20일선까지 남은 거리(%)
      if (emerg !== null) Object.assign(o, {state: 'emerg', end: true, endDate: G.days[g.d + emerg + 1]});
      else if (lv[n - 1] === '1') o.state = 'crisis';
      else if (o.dd <= -G.trail) o.state = 'corr';
      else o.state = 'ok';
      return o;
    }).sort((a, b) => (!!a.end - !!b.end) || (ST[a.state] - ST[b.state]) || (rank(a) - rank(b)) || (b.d - a.d));
  }


  function openSec(sec, open) {
    const h = sec.querySelector('.sec-h'), cards = sec.querySelector('.cards');
    if (!cards) return;
    cards.hidden = !open; h.setAttribute('aria-expanded', open); sec.classList.toggle('open', open);
  }
  $('lists').addEventListener('click', (e) => {
    const h = e.target.closest('.sec-h'), n = e.target.closest('.nchip');
    if (h) { const sec = h.closest('.sec'); openSec(sec, sec.querySelector('.cards').hidden); return; }
    if (n) {
      const sec = n.closest('.sec'); openSec(sec, true);
      const el = sec.querySelector(`.stock[data-i="${n.dataset.i}"]`);
      if (el) { el.scrollIntoView({behavior: 'smooth', block: 'start'}); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); }
    }
  });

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

  function select(d) {
    sel = d; view = [+d.slice(0, 4), +d.slice(5, 7)];
    summary(d); calendar(); lists(d); chart();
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
