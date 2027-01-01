// 💼 내 종목: 매수 기록 → 현재가 기준 수익률 · 매도 시 확정 손익 · 보유 시 과거 통계 브리핑
// 기록은 이 기기(브라우저) 안에만 저장된다. 다른 기기로는 '백업 코드'로 옮긴다.
(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = 'gazua.my.v1';
  const G = () => window.GZ;
  let odds = null;
  const oddsData = () => (odds ||= fetch(`data/odds.json?ts=${Date.now()}`, {cache: 'no-store'}).then((r) => r.json()).catch(() => { odds = null; return null; }));

  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && v.hold ? v : {hold: [], sold: []}; } catch (e) { return {hold: [], sold: []}; } };
  const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch (e) { alert('이 브라우저에서는 저장할 수 없습니다(개인정보 보호 모드 등).'); return false; } };
  const uid = () => Math.random().toString(36).slice(2, 10);
  const num = (v) => { const n = parseFloat(String(v).replace(/,/g, '')); return isFinite(n) ? n : null; };
  const won = (n) => (n == null ? '-' : `${n < 0 ? '−' : n > 0 ? '+' : ''}${Math.abs(Math.round(n)).toLocaleString('ko-KR')}원`);
  const today = () => { const d = new Date(Date.now() + 9 * 3600e3); return d.toISOString().slice(0, 10); };

  // ── 상태창에서 '＋ 내 종목에 추가' ──
  async function startAdd(code) {
    const N = await G().nowData(), o = N && N[code];
    const body = $('sheet-body');
    const box = document.createElement('div');
    box.className = 'myform';
    box.innerHTML = `<h4>💼 매수 기록 · ${G().esc(o ? o.n : code)}</h4>
      <label>매수가 (원)<input id="f-price" inputmode="decimal" value="${o ? o.c : ''}"></label>
      <label>수량 (주, 선택)<input id="f-qty" inputmode="numeric" placeholder="비워 두면 수익률만"></label>
      <label>매수일<input id="f-date" type="date" value="${o ? o.d : today()}"></label>
      <label class="chk"><input id="f-half" type="checkbox" checked> 분할 매수 1차예요 (계획한 금액의 <b>절반만</b> 샀어요)</label>
      <p class="fnote">체크하면 오르는 게 확인될 때 ‘내일 나머지 절반 추가 매수’를 알려 드려요. 한 번에 다 샀으면 체크를 빼세요.</p>
      <div class="frow"><button class="btn pri" id="f-save">저장</button><button class="btn" id="f-cancel">취소</button></div>
      <p class="fnote">기록은 이 폰 안에만 저장됩니다.</p>`;
    const act = body.querySelector('.sh-act');
    (act || body).after(box);
    box.querySelector('#f-cancel').onclick = () => box.remove();
    box.querySelector('#f-save').onclick = () => {
      const price = num($('f-price').value), qty = num($('f-qty').value), date = $('f-date').value || today();
      if (!price || price <= 0) { $('f-price').focus(); return; }
      const v = read();
      v.hold.push({id: uid(), code, name: o ? o.n : code, market: o ? o.mk : '', buyPrice: price, firstPrice: price, qty: qty || null, buyDate: date, stage: $('f-half').checked ? 'half' : 'full'});
      if (!write(v)) return;
      G().closeSheet(); show(code);
    };
  }

  // ── 과거 통계 브리핑 ──
  function pickOdds(T, key) {
    if (!T || !key) return null;
    const [tr, p20, dp] = key.split('|');
    return T[key] || T[`${tr}|${p20}|${dp}|*`] || T[`${tr}|${p20}|*|*`] || null;
  }
  const TR = {F: '정배열', U: '5일선 > 20일선(단기 상승)', D: '5일선 < 20일선(쉬는 중)'};
  const P20 = {A: '20일선 3% 넘게 위', N: '20일선 바로 위(0~3%)', B: '20일선 아래'};
  const DP = {L: '60일선 이격도 110% 미만', M: '이격도 110~130%', H: '이격도 130% 이상(과열)'};
  const DD = {0: '20일 고점 근처(-3% 안)', 1: '20일 고점 대비 -3~-7%', 2: '20일 고점 대비 -7~-12%', 3: '20일 고점 대비 -12% 넘게'};

  // 🔴 비상 가격 = max(매수가 −7%, 매수 뒤 최고 종가 −10%) — 다음 장중 이 가격 이하면 탈출(증권사 감시 손절 주문용)
  function guard(h, o, days) {
    const cl = o.cl || [], ds = days || [];
    let peak = h.buyPrice, from = ds.findIndex((d) => d >= h.buyDate);
    if (from < 0) from = ds.length;            // 매수일이 60일보다 오래됐으면 남은 기간 전체
    if (h.buyDate < (ds[0] || '')) from = 0;
    for (let i = from; i < cl.length; i++) if (cl[i] != null) peak = Math.max(peak, cl[i]);
    const byBuy = h.buyPrice * 0.93, byPeak = peak * 0.90;
    if (h.halfSold) { const st2 = (h.firstPrice || h.buyPrice) * 0.86; return {peak, stop: st2, by: '1차 −14%', gap: (st2 / o.c - 1) * 100, hit: o.c <= st2, m20: o.ma[20]}; }
    const stop = Math.max(byBuy, byPeak);
    return {peak, stop, by: byPeak > byBuy ? '고점' : '매수가', gap: (stop / o.c - 1) * 100, hit: o.c <= stop, m20: o.ma[20]};
  }

  // 📍 20일선 재돌파: 최근 60일 종가로 20일선을 다시 계산해, 살짝(−3% 안) 깼다가 다시 올라섰는지 본다
  const RC = {rocket: [49, 47, '🚀 로켓'], quiet: [48, 50, '🌱 조용한 상승']}, RC_ALL = [44, 54, '★ 신호 전체'];
  function reclaim(o) {
    const cl = o.cl || [], n = cl.length;
    const m20 = cl.map((_, i) => { if (i < 19) return null; const w = cl.slice(i - 19, i + 1); return w.includes(null) ? null : w.reduce((a, b) => a + b, 0) / 20; });
    // 맨 끝에서 거슬러: 마지막으로 20일선 아래였던 구간을 찾고, 그 구간이 −3% 안쪽이었는지
    let i = n - 1, state = null;
    if (m20[i] == null) return null;
    if (cl[i] < m20[i] * 0.97) return {state: 'deep'};
    if (cl[i] < m20[i]) state = 'below';
    else {
      let j = i; while (j > 0 && m20[j] != null && cl[j] >= m20[j]) j--;
      if (j <= 0 || m20[j] == null || i - j > 10) return null;            // 최근 10일 안에 이탈이 없었으면 해당 없음
      let k = j, deep = false; while (k > 0 && m20[k] != null && cl[k] < m20[k]) { if (cl[k] < m20[k] * 0.97) deep = true; k--; }
      if (deep) return null;
      state = 'reclaim';
      const before = Math.max(...cl.slice(Math.max(0, k - 20), k + 1).filter((x) => x != null));   // 이탈 전 고점
      return {state, days: i - j - 1, stop: m20[i] * 0.97, line: m20[i], peak: before, done: cl[i] > before};
    }
    return {state, stop: m20[i] * 0.97, line: m20[i]};
  }

  function briefing(h, o, T, N) {
    const g = G(), pctf = g.pctf;
    const pnl = (o.c / h.buyPrice - 1) * 100;
    const stop = h.buyPrice * 0.93, toStop = (o.c / stop - 1) * 100;
    const m20 = o.ma[20], g20 = m20 ? (o.c / m20 - 1) * 100 : null;
    const st = o.key ? o.key.split('|') : null;
    const od = pickOdds(T, o.key);
    const lines = [];
    if (st) lines.push(`지금 상태: ${TR[st[0]]} · ${P20[st[1]]} · ${DP[st[2]]} · ${DD[st[3]]}`);
    let view = '', tone = 'ok';
    if (od) {
      const flat = Math.max(0, 100 - od.hit - od.miss);
      lines.push(`과거 같은 상태 <b>${od.n.toLocaleString('ko-KR')}건</b> 기준, 그 뒤 20거래일:`);
      lines.push(`<span class="odds"><span class="o-up" style="flex:${od.hit}"></span><span class="o-flat" style="flex:${flat || 0.0001}"></span><span class="o-dn" style="flex:${od.miss}"></span></span><span class="odds-l"><b class="up">▲ +10% 먼저 ${od.hit}%</b> · 둘 다 안 닿음 ${flat.toFixed(0)}% · <b class="down">▼ −7% 먼저 ${od.miss}%</b></span>`);
      lines.push(`20일 뒤 오른 비율 ${od.up20}% · 평균 ${pctf(od.avg20)} (중앙 ${pctf(od.med20)})${st && st[1] !== 'B' ? ` · 10일 안 20일선 이탈 ${od.brk}%` : ''} · 20일 안 20일 고점 돌파 ${od.nh}%`);
      const edge = od.hit - od.miss;
      if (edge >= 8 && od.up20 >= 50) { view = '위쪽이 우세했던 상태입니다. 추세가 살아 있는 동안 보유 쪽에 무게를 둘 만합니다.'; tone = 'good'; }
      else if (edge <= -8 || od.up20 < 45) { view = '아래쪽이 우세했던 상태입니다. 손절선과 20일선을 기준으로 비중을 점검할 때입니다.'; tone = 'bad'; }
      else { view = '위아래가 비슷했던 상태입니다. 방향보다 20일선 지지 여부를 보고 판단하는 편이 낫습니다.'; tone = 'ok'; }
    } else {
      lines.push('같은 상태의 과거 사례가 적어 확률을 내지 않았습니다.');
    }
    // 내 위치 기준 덧붙임
    const add = [];
    if (o.c <= stop) tone = 'bad';
    if (st && st[1] === 'B') { add.push('20일선 아래(🟠 위기) — 비중 조정 구간입니다.'); if (tone === 'good') tone = 'ok'; }
    else if (g20 != null && g20 < 3) add.push(`20일선까지 ${g20.toFixed(1)}% — 이탈에 주의하세요.`);
    if (st && st[2] === 'H') add.push(`과열(이격도 130%+) — ${pnl > 0 ? '일부 이익 실현을 고려할 만합니다.' : '되돌림이 클 수 있습니다.'}`);
    if (o.fh != null && o.fh > -3 && pnl > 0) add.push('52주 고점 근처라 새 고점 돌파 여부가 관건입니다.');
    const rc = reclaim(o), won0 = (x) => `${Math.round(x).toLocaleString('ko-KR')}원`;
    if (rc && rc.state !== 'deep') {
      const [w, f, src] = (o.sig && RC[o.sig.mark]) || RC_ALL;
      if (rc.state === 'reclaim') {
        add.unshift(`<b class="rcl">📍 ${rc.days ? `20일선 재돌파 ${rc.days + 1}일째` : '오늘 20일선 재돌파'}</b> — 과거 ${src} 기준 20거래일 안 직전 고점 회복 ${w}% · 20일선 −3% 붕괴 ${f}%. ${rc.done ? '직전 고점을 이미 넘었습니다.' : `직전 고점 ${won0(rc.peak)} 회복이 관건이고, 결과는 보통 2~4거래일 안에 갈립니다.`} 손절선(20일선 −3%) ${won0(rc.stop)}.`);
        if (!rc.done && tone === 'bad') tone = 'ok';
      } else {
        add.unshift(`<b class="rcl">📍 20일선 살짝 이탈 중</b> — 20일선(${won0(rc.line)}) 위로 다시 올라서면 재돌파(과거 ${src} 기준 고점 회복 ${w}%), ${won0(rc.stop)}(−3%) 아래로 빠지면 붕괴로 봅니다.`);
      }
    }
    // 💎 저항선 돌파 뒤 관찰 (돌파 뒤 20거래일 안)
    const dw = g.diaOf && g.diaOf(o, N);
    if (dw) {
      add.unshift(`<b class="rcl">${dw.title}</b> — ${dw.text}`);
      if (dw.tone === 'bad' && tone === 'good') tone = 'ok';
    }
    return {pnl, lines, view, tone, add};
  }

  // 📅 내일 할 일: 신호 해석을 내일 행동 한 가지로 (우선순위 순서대로 처음 맞는 것)
  function todo(h, o, N) {
    const g = G(), gd = guard(h, o, N._days), won0 = (x) => `${Math.ceil(x).toLocaleString('ko-KR')}원`;
    const pnl = (o.c / h.buyPrice - 1) * 100, st = o.key ? o.key.split('|') : [];
    const dw = g.diaOf && g.diaOf(o, N), rc = reclaim(o), stop = won0(gd.stop);
    const e0 = h.firstPrice || h.buyPrice, won1 = (x) => `${Math.ceil(x).toLocaleString('ko-KR')}원`;
    const held = (N._days || []).filter((d) => d > h.buyDate).length;      // 산 뒤 지난 거래일(최근 60일 안)
    if (h.halfSold && gd.hit) return {tone: 'bad', act: '내일 남은 절반도 매도하세요', why: `1차 매수가의 −14%(${stop}) 아래로 마감했습니다. 남은 물량을 정리하세요.`};
    if (h.halfSold && o.up === false && o.sd === 0) return {tone: 'bad', act: '내일 남은 절반도 매도하세요', why: '오늘 데드크로스(5일선이 20일선 아래로)가 났습니다. 절반 매도 뒤 남긴 물량은 데드크로스에서 정리하는 규칙이에요.'};
    if (gd.hit && h.firstPrice && h.buyPrice !== h.firstPrice) return {tone: 'bad', act: '내일 전량 매도하세요', why: `추가 매수까지 마친 뒤 손절선(평균 매수가 −7% 또는 고점 −10%, ${stop}) 아래로 마감했습니다. 오르는 게 확인돼서 더 산 종목이 꺾인 거라, 분할 매수 규칙에선 전부 정리합니다.`};
    if (gd.hit && gd.by === '매수가') return {tone: 'bad', act: '내일 절반 매도하세요', why: `손절선(매수가 −7%, ${stop})에 닿았습니다. <b>절반은 정리</b>하고, 나머지 절반은 ${won1(e0 * 0.86)}(1차 매수가 −14%) 아래로 가거나 데드크로스가 나면 정리하세요. 과거 이렇게 나눠 팔아도 평균 수익은 거의 같았고, 다시 오르는 종목의 기회는 남겨 둡니다. 정리하면 ‘½ 절반 매도’ 버튼으로 기록하세요.`};
    if (gd.hit) return {tone: 'bad', act: '내일 매도하세요', why: `보유 중 고점 대비 −10%(${stop}) 아래로 마감했습니다. ${o.c > e0 ? '이익을 지키려면 정리하세요.' : '손절 원칙대로 정리하세요.'} (과거 로켓이 −7%를 찍으면 3개 중 2개는 결국 회복했지만, 그 전에 4개 중 3개가 −15%보다 더 빠졌습니다)`};
    if (dw && dw.tone === 'bad') return {tone: 'bad', act: '내일 매도하세요', why: `${dw.title} — 💎 돌파가 실패했습니다.`};
    if (o.up === false && o.sd === 0) return {tone: 'bad', act: '내일 매도를 검토하세요', why: `오늘 데드크로스(5일선이 20일선 아래로)가 났습니다. 상승 흐름이 끝났다는 신호예요. 팔지 않는다면 적어도 ${stop} 아래로 떨어질 때 자동으로 팔리게 해 두세요(아래 ‘자동 매도 걸기’).`};
    if (o.vol && o.vol.lv === 'bad') return {tone: 'warn', act: pnl > 0 ? '내일 절반 매도해 이익을 지키세요' : '내일 매도를 검토하세요', why: `${o.vol.t.split(' — ')[0]} — 한참 오른 뒤 거래량이 폭발하면 단기 고점인 경우가 많았습니다(과거 20일 평균 −2.7%).`};
    if (h.stage === 'half' && !h.halfSold && held >= 5 && o.c >= e0 * 1.05 && o.ma[20] && o.c > o.ma[20]) return {tone: 'good', act: '내일 나머지 절반 추가 매수를 검토하세요', why: `1차 매수 뒤 ${held}거래일, 종가가 1차 매수가보다 ${(((o.c / e0) - 1) * 100).toFixed(1)}% 위이고 20일선 위예요. 오르는 게 확인됐을 때 나머지를 넣는 ‘불타기’ 조건을 채웠습니다. 사면 ‘＋ 추가 매수’ 버튼으로 기록하세요. 추가한 뒤 손절선은 평균 매수가 −7%(또는 고점 −10%)입니다.`};
    if (st[1] === 'B' && rc && rc.state === 'below') return {tone: 'warn', act: `내일 20일선(${won0(rc.line)}) 회복을 지켜보세요`, why: `20일선을 살짝 깼습니다. 다시 올라서면 보유, ${won0(rc.stop)} 아래로 빠지면 절반 이상 매도하세요.`};
    if (st[1] === 'B' && h.halfSold) return {tone: 'warn', act: '남은 절반 유지 (더 줄이지 않아요)', why: `이미 절반을 팔았어요. 20일선 아래지만 남은 물량은 ${stop} 아래로 가거나 데드크로스가 나면 정리하는 규칙입니다. 그 가격에 자동 매도를 걸어 두세요.`};
    if (st[1] === 'B') return {tone: 'warn', act: '내일 비중을 절반으로 줄이세요', why: `20일선 아래(🟠 위기)입니다. 남은 물량은 ${stop} 아래로 떨어지면 자동으로 팔리게 해 두세요.`};
    if (gd.gap > -3) return {tone: 'warn', act: `내일 ${stop} 아래로 내려가면 매도하세요`, why: `비상 가격까지 ${Math.abs(gd.gap).toFixed(1)}%밖에 안 남았습니다. 장중에 그 가격에 닿으면 바로 팔리도록 자동 매도를 걸어 두세요.`};
    if (st[2] === 'H' && pnl > 0) return {tone: 'warn', act: '내일 일부(1/3) 이익 실현을 검토하세요', why: `과열(60일선과 너무 멂) 구간이라 되돌림이 클 수 있습니다. 남은 물량은 ${stop} 아래로 떨어지면 자동으로 팔리게 해 두세요.`};
    const nxt = h.stage === 'half' && !h.halfSold ? ` 추가 매수 조건: 산 지 5거래일 뒤(지금 ${held}일째) 종가 ${won1(e0 * 1.05)}(+5%) 이상 & 20일선 위.` : h.halfSold ? ' 절반 매도 뒤 남은 물량은 데드크로스가 나면 정리합니다.' : '';
    if (o.sc >= 6) return {tone: 'good', act: '보유 유지', why: `상승 조건 ${o.sc}/7을 채우고 있어요. 내일 따로 할 일은 없고, ${stop} 아래로 떨어지면 자동으로 팔리게만 해 두세요.${nxt}`};
    return {tone: 'ok', act: '보유 유지', why: `특별한 위험 신호는 없어요. 내일 따로 할 일은 없고, ${stop} 아래로 떨어지면 자동으로 팔리게만 해 두세요.${nxt}`};
  }

  const TI = {bad: '🔴', warn: '🟠', good: '🟢', ok: '⚪'};
  const AUTO = `<details class="autohelp"><summary>❔ 자동 매도 걸기(감시 주문)가 뭐예요?</summary>
    <p>앱은 장이 끝난 뒤 하루 한 번만 갱신돼서, 장중에 갑자기 떨어지면 알려 드릴 수가 없어요. 그래서 증권사 앱에 <b>“이 가격 아래로 떨어지면 자동으로 팔아 줘”</b>라는 주문을 미리 걸어 두는 거예요. 증권사마다 이름이 달라요: <b>감시 주문 · 자동 감시 주문 · 스탑로스 · 손절 주문 · 조건부 주문</b>.</p>
    <p>걸 때는 종목을 고르고 → 조건을 <b>“현재가가 ○원 이하가 되면”</b> → 주문을 <b>“매도, 시장가(또는 조금 낮은 지정가), 보유 수량 전부”</b>로 넣으면 됩니다. 가격은 카드의 <b>🔴 비상 가격</b>을 쓰세요.</p>
    <p>비상 가격은 주가가 오르면 함께 올라가요(보유 중 고점 −10%). 그러니 앱에서 비상 가격이 바뀌면 주문 가격도 같이 고쳐 주세요. 대부분 주문 유효 기간이 있어서 기간이 끝나면 다시 걸어야 해요.</p></details>`;
  const todoBox = (t, o) => `<div class="todo ${t.tone}"><div class="todo-h">📅 내일 할 일 <small>${G().md(o.d)} 종가 기준</small></div>
    <div class="todo-b"><span class="todo-i">${TI[t.tone]}</span><b>${t.act}</b></div><p>${t.why}</p>${AUTO}</div>`;

  // ── '내 종목' 탭 화면 ──
  async function render(focus) {
    const root = $('my');
    if (!root || !G()) return;
    const v = read(), g = G();
    root.innerHTML = '<p class="none">불러오는 중…</p>';
    const [N, O] = await Promise.all([g.nowData(), oddsData()]);
    const T = O && O.table;
    let cost = 0, val = 0, hasQty = false, real = 0, realCost = 0;
    const holdHtml = v.hold.map((h) => {
      const o = N && N[h.code];
      if (!o) return `<article class="mycard"><h4>${g.esc(h.name)}</h4><p class="none">현재가 자료가 없습니다.</p>${btns(h)}</article>`;
      const b = briefing(h, o, T, N);
      if (h.qty) { hasQty = true; cost += h.buyPrice * h.qty; val += o.c * h.qty; }
      const e = g.explain(o, null);
      return `<article class="mycard${h.code === focus ? ' focus' : ''}" data-id="${h.id}">
        <div class="mc-top"><button class="mc-name" data-open="${g.esc(h.code)}">${g.esc(h.name)} <small>${g.esc(o.mk)} · ${g.esc(h.code)}</small></button>
          <span class="mc-ret ${g.ud(b.pnl)}">${g.pctf(b.pnl)}</span></div>
        ${(() => { const t = todo(h, o, N); return todoBox(t, o); })()}
        <div class="mc-nums">
          <div><span>매수</span><b>${g.fmt(h.buyPrice)}</b><em>${g.md(h.buyDate)}</em></div>
          <div><span>현재(${g.md(o.d)} 종가)</span><b>${g.fmt(o.c)}</b><em class="${g.ud(o.chg)}">${g.pctf(o.chg)}</em></div>
          <div><span>${h.qty ? `${h.qty.toLocaleString('ko-KR')}주 평가손익` : '평가손익'}</span><b class="${g.ud(b.pnl)}">${h.qty ? won((o.c - h.buyPrice) * h.qty) : '수량 없음'}</b></div>
        </div>
        ${(() => { const gd = guard(h, o, N._days); return `<div class="guard${gd.hit ? ' hit' : ''}">
          <div><span>🔴 비상 가격 (다음 장중 손절선)</span><b>${g.fmt(Math.ceil(gd.stop))}원</b><em>${gd.hit ? '이미 아래 — 즉시 대응' : `현재가 대비 ${g.pctf(gd.gap)}`} · ${gd.by === '고점' ? `보유 중 고점 ${g.fmt(gd.peak)}원 −10%` : '매수가 −7%'}</em></div>
          <div><span>🟠 위기선 (20일선)</span><b>${gd.m20 ? g.fmt(gd.m20) + '원' : '-'}</b><em>${gd.m20 ? (o.c < gd.m20 ? '이미 아래' : `현재가 대비 ${g.pctf((gd.m20 / o.c - 1) * 100)}`) : ''}</em></div>
        </div>`; })()}
        <p class="verdict ${e.tone}">${e.verdict}</p>
        <div class="brief"><h5>📊 보유하면 — 과거 통계로 본 방향</h5>${b.lines.map((l) => `<p>${l}</p>`).join('')}
          ${b.view ? `<p class="view ${b.tone}"><b>관점</b> ${b.view}</p>` : ''}
          <ul>${b.add.map((a) => `<li>${a}</li>`).join('')}</ul></div>
        ${btns(h)}
      </article>`;
    }).join('');
    const soldHtml = v.sold.slice().reverse().map((h) => {
      const r = (h.sellPrice / h.buyPrice - 1) * 100;
      if (h.qty) { real += (h.sellPrice - h.buyPrice) * h.qty; realCost += h.buyPrice * h.qty; }
      return `<div class="sold"><div><b>${g.esc(h.name)}</b><small>${g.md(h.buyDate)} ${g.fmt(h.buyPrice)} → ${g.md(h.sellDate)} ${g.fmt(h.sellPrice)}${h.qty ? ` · ${h.qty.toLocaleString('ko-KR')}주` : ''}</small></div>
        <div class="sold-r"><b class="${g.ud(r)}">${r >= 0 ? '수익' : '손실'} ${g.pctf(r)}</b>${h.qty ? `<small class="${g.ud(r)}">${won((h.sellPrice - h.buyPrice) * h.qty)}</small>` : ''}</div>
        <button class="x" data-del-sold="${h.id}" aria-label="삭제">✕</button></div>`;
    }).join('');
    root.innerHTML = `
      <section class="box mysum">
        <h3 class="box-h">💼 내 종목 <span class="cnt">${v.hold.length}</span><span class="hint">현재가 = 최근 종가</span></h3>
        ${v.hold.length || v.sold.length ? `<div class="tiles">
          <div class="tile"><span>평가손익</span><b class="${g.ud(val - cost)}">${hasQty ? won(val - cost) : '-'}</b>${hasQty && cost ? `<em>${g.pctf((val / cost - 1) * 100)}</em>` : ''}</div>
          <div class="tile"><span>실현손익 (매도 완료)</span><b class="${g.ud(real)}">${realCost ? won(real) : '-'}</b>${realCost ? `<em>${g.pctf(real / realCost * 100)}</em>` : ''}</div></div>`
          : '<p class="none">아직 기록이 없습니다. 일지에서 종목 이름을 누르고 <b>＋ 내 종목에 추가</b>를 누르세요.</p>'}
      </section>
      <section class="box addbox"><h3 class="box-h">＋ 보유 종목 추가</h3>
        <p class="fnote">이미 가지고 있는 종목도 넣을 수 있어요. 이름이나 종목코드를 입력하고 고르세요.</p>
        <input id="addq" list="addlist" placeholder="예: 삼성전자 또는 005930" autocomplete="off">
        <datalist id="addlist">${N ? Object.entries(N).filter(([k]) => k !== '_days').map(([k, o]) => `<option value="${g.esc(o.n)} (${k})"></option>`).join('') : ''}</datalist>
        <div class="frow"><button class="btn pri" id="addgo">이 종목 추가</button></div><p class="fnote" id="addmsg"></p></section>
      ${v.hold.length && N ? `<section class="box todosum"><h3 class="box-h">📅 내일 할 일 한눈에</h3>${v.hold.map((h) => { const o = N[h.code]; if (!o) return ''; const t = todo(h, o, N); return `<button class="tsum ${t.tone}" data-open-card="${h.id}"><span>${TI[t.tone]}</span><b>${g.esc(h.name)}</b><em>${t.act}</em></button>`; }).sort((a, b) => ('🔴🟠🟢⚪'.indexOf(a.match(/<span>(.)/u)[1]) - '🔴🟠🟢⚪'.indexOf(b.match(/<span>(.)/u)[1]))).join('')}</section>` : ''}
      ${v.hold.length ? `<p class="tip">💡 <b>장중 대응</b>: 앱은 장 마감 뒤 하루 한 번 갱신됩니다. 각 종목의 <b>🔴 비상 가격</b>을 증권사 앱의 <b>자동 매도(감시 주문·스탑로스)</b>에 걸어 두면, 장중 그 가격에 닿는 순간 자동으로 대응됩니다. 비상 가격은 매일 장 마감 뒤 다시 계산되니 그때 주문 가격도 고쳐 주세요.</p>` : ''}
      ${holdHtml}
      ${v.sold.length ? `<section class="box"><h3 class="box-h">매도 완료 <span class="cnt">${v.sold.length}</span></h3>${soldHtml}</section>` : ''}
      <details class="box fold"><summary>🔁 다른 기기로 옮기기 (백업 코드)</summary>
        <p class="fnote">기록은 이 폰 브라우저에만 저장됩니다. 아래 코드를 복사해 두었다가 다른 기기의 같은 칸에 붙여넣고 '불러오기'를 누르세요.</p>
        <textarea id="bk" rows="3">${btoa(unescape(encodeURIComponent(JSON.stringify(v))))}</textarea>
        <div class="frow"><button class="btn" id="bk-copy">코드 복사</button><button class="btn" id="bk-load">불러오기</button></div>
      </details>
      <p class="sh-note">확률은 2025년 이후 전 종목(그날 거래대금 10억 이상)에서 지금과 같은 상태였던 날의 20거래일 뒤 결과입니다. 미래를 보장하지 않으며, 기술적 분류일 뿐 매수 추천이 아닙니다.</p>`;
    if (focus) { const el = root.querySelector('.mycard.focus'); if (el) el.scrollIntoView({block: 'start'}); }
  }
  const btns = (h) => `<div class="frow mc-btn">${h.stage === 'half' && !h.halfSold ? `<button class="btn pri" data-addbuy="${h.id}">＋ 추가 매수</button>` : ''}${!h.halfSold ? `<button class="btn" data-halfsell="${h.id}">½ 절반 매도</button>` : ''}<button class="btn pri" data-sell="${h.id}">${h.halfSold ? '남은 물량 매도' : '전량 매도'}</button><button class="btn" data-edit="${h.id}">수정</button><button class="btn ghost" data-del="${h.id}">삭제</button></div>`;

  function form(card, h, mode) {
    const g = G();
    card.querySelector('.myform')?.remove();
    const f = document.createElement('div');
    f.className = 'myform';
    const cur = card.querySelector('.mc-nums div:nth-child(2) b')?.textContent.replace(/,/g, '') || '';
    if (mode === 'addbuy' || mode === 'halfsell') {
      f.innerHTML = mode === 'addbuy' ? `<h4>＋ 추가 매수 (분할 매수 2차)</h4>
        <label>추가 매수가 (원)<input id="a-price" inputmode="decimal" value="${cur}"></label>
        <label>추가 수량 (주${h.qty ? '' : ', 1차 수량을 안 적었으면 비워 두세요'})<input id="a-qty" inputmode="numeric" value="${h.qty || ''}"></label>
        <p class="fnote">평균 매수가로 합쳐서 계산합니다. 손절선은 평균 매수가 −7%(또는 보유 중 고점 −10%)가 됩니다.</p>
        <div class="frow"><button class="btn pri" id="a-ok">저장</button><button class="btn" id="a-no">취소</button></div>`
        : `<h4>½ 절반 매도 (분할 매도)</h4>
        <label>매도가 (원)<input id="a-price" inputmode="decimal" value="${cur}"></label>
        <label>매도일<input id="a-date" type="date" value="${today()}"></label>
        <p class="fnote">절반은 매도 완료로 옮기고, 남은 절반의 손절선은 1차 매수가 −14%(${Math.ceil((h.firstPrice || h.buyPrice) * 0.86).toLocaleString('ko-KR')}원) 또는 데드크로스가 됩니다.</p>
        <div class="frow"><button class="btn pri" id="a-ok">저장</button><button class="btn" id="a-no">취소</button></div>`;
      card.querySelector('.mc-btn').before(f);
      $('a-no').onclick = () => f.remove();
      $('a-ok').onclick = () => {
        const p = num($('a-price').value); if (!p) return;
        const v = read(), x = v.hold.find((y) => y.id === h.id); if (!x) return;
        x.firstPrice = x.firstPrice || x.buyPrice;
        if (mode === 'addbuy') {
          const q2 = num($('a-qty').value);
          if (x.qty && q2) { x.buyPrice = (x.buyPrice * x.qty + p * q2) / (x.qty + q2); x.qty += q2; } else x.buyPrice = (x.buyPrice + p) / 2;
          x.stage = 'full';
        } else {
          const half = x.qty ? Math.floor(x.qty / 2) : null;
          v.sold.push({...x, id: uid(), qty: half, sellPrice: p, sellDate: $('a-date').value || today(), partial: true});
          if (x.qty) x.qty -= half;
          x.halfSold = true; x.stage = 'full';
        }
        if (write(v)) render(x.code);
      };
      return;
    }
    f.innerHTML = mode === 'sell' ? `<h4>매도 기록</h4>
        <label>매도가 (원)<input id="s-price" inputmode="decimal" value="${card.querySelector('.mc-nums div:nth-child(2) b')?.textContent.replace(/,/g, '') || ''}"></label>
        <label>매도일<input id="s-date" type="date" value="${today()}"></label>
        <p class="fnote" id="s-preview"></p>
        <div class="frow"><button class="btn pri" id="s-ok">매도 확정</button><button class="btn" id="s-no">취소</button></div>`
      : `<h4>수정</h4>
        <label>매수가 (원)<input id="e-price" inputmode="decimal" value="${h.buyPrice}"></label>
        <label>수량 (주)<input id="e-qty" inputmode="numeric" value="${h.qty || ''}"></label>
        <label>매수일<input id="e-date" type="date" value="${h.buyDate}"></label>
        <div class="frow"><button class="btn pri" id="e-ok">저장</button><button class="btn" id="e-no">취소</button></div>`;
    card.querySelector('.mc-btn').before(f);
    if (mode === 'sell') {
      const pv = () => { const p = num($('s-price').value); if (!p) { $('s-preview').textContent = ''; return; }
        const r = (p / h.buyPrice - 1) * 100;
        $('s-preview').innerHTML = `${r >= 0 ? '수익률' : '손실률'} <b class="${g.ud(r)}">${g.pctf(r)}</b>${h.qty ? ` · ${won((p - h.buyPrice) * h.qty)}` : ''}`; };
      $('s-price').oninput = pv; pv();
      $('s-no').onclick = () => f.remove();
      $('s-ok').onclick = () => {
        const p = num($('s-price').value); if (!p) return;
        const v = read(), i = v.hold.findIndex((x) => x.id === h.id);
        if (i < 0) return;
        const [x] = v.hold.splice(i, 1);
        v.sold.push({...x, sellPrice: p, sellDate: $('s-date').value || today()});
        if (write(v)) render();
      };
    } else {
      $('e-no').onclick = () => f.remove();
      $('e-ok').onclick = () => {
        const v = read(), x = v.hold.find((y) => y.id === h.id); if (!x) return;
        x.buyPrice = num($('e-price').value) || x.buyPrice; x.qty = num($('e-qty').value) || null; x.buyDate = $('e-date').value || x.buyDate;
        if (write(v)) render(x.code);
      };
    }
  }

  document.addEventListener('click', async (e) => {
    if (e.target.id === 'addgo') {
      const q = ($('addq').value || '').trim(), N = await G().nowData();
      const m = q.match(/\((\d{6})\)$/) || q.match(/^(\d{6})$/);
      let code = m ? m[1] : null;
      if (!code && N) { const hit = Object.entries(N).find(([k, o]) => k !== '_days' && o.n === q); if (hit) code = hit[0]; }
      if (!code || !N || !N[code]) { $('addmsg').textContent = '종목을 찾지 못했어요. 목록에서 골라 주세요.'; return; }
      G().openStock(code); setTimeout(() => startAdd(code), 400); return;
    }
    const oc = e.target.closest('[data-open-card]');
    if (oc) { document.querySelector(`.mycard[data-id="${oc.dataset.openCard}"]`)?.scrollIntoView({behavior: 'smooth', block: 'start'}); return; }
    const root = $('my'); if (!root || !root.contains(e.target)) return;
    const t = e.target.closest('button'); if (!t) return;
    const v = read();
    if (t.dataset.open) { G().openStock(t.dataset.open); return; }
    if (t.dataset.addbuy || t.dataset.halfsell) {
      const id = t.dataset.addbuy || t.dataset.halfsell, h = v.hold.find((x) => x.id === id);
      if (h) form(t.closest('.mycard'), h, t.dataset.addbuy ? 'addbuy' : 'halfsell');
      return;
    }
    if (t.dataset.sell || t.dataset.edit) {
      const id = t.dataset.sell || t.dataset.edit, h = v.hold.find((x) => x.id === id);
      if (h) form(t.closest('.mycard'), h, t.dataset.sell ? 'sell' : 'edit');
      return;
    }
    if (t.dataset.del) { if (confirm('이 매수 기록을 지울까요?')) { v.hold = v.hold.filter((x) => x.id !== t.dataset.del); write(v); render(); } return; }
    if (t.dataset.delSold) { if (confirm('이 매도 기록을 지울까요?')) { v.sold = v.sold.filter((x) => x.id !== t.dataset.delSold); write(v); render(); } return; }
    if (t.id === 'bk-copy') { try { await navigator.clipboard.writeText($('bk').value); t.textContent = '복사했습니다'; } catch (err) { $('bk').select(); } return; }
    if (t.id === 'bk-load') {
      try {
        const nv = JSON.parse(decodeURIComponent(escape(atob($('bk').value.trim()))));
        if (!nv || !Array.isArray(nv.hold) || !Array.isArray(nv.sold)) throw new Error('형식');
        if (confirm(`보유 ${nv.hold.length}개 · 매도 ${nv.sold.length}개 기록으로 바꿀까요? (지금 기록은 덮어씁니다)`)) { write(nv); render(); }
      } catch (err) { alert('백업 코드를 읽지 못했습니다.'); }
    }
  });

  function show(code) {
    document.querySelector('.tab[data-v="my"]')?.click();
    render(code);
  }
  addEventListener('gz:my', () => render());
  // 첫 화면 브리핑용: 보유 종목을 위험한 순서로 (🔴 비상 가격 도달 → 🟠 비상 가격 3% 안·20일선 아래 → 🟢 정상)
  async function check() {
    const v = read();
    if (!v.hold.length) return [];
    const N = await G().nowData();
    if (!N) return null;
    return v.hold.map((h) => {
      const o = N[h.code];
      if (!o) return {h, tone: 'mute', text: '현재 상태 자료 없음'};
      const gd = guard(h, o, N._days), pnl = (o.c / h.buyPrice - 1) * 100, st = o.key ? o.key.split('|') : [];
      const t = todo(h, o, N);
      if (t.tone !== 'ok' && t.tone !== 'good') return {h, o, pnl, tone: t.tone === 'bad' ? 'bad' : 'warn', text: `📅 ${t.act} — ${t.why.split('. ')[0]}`};
      const dw = G().diaOf && G().diaOf(o, N);
      let tone = 'ok', text = `이상 없음 · 비상 가격 ${Math.ceil(gd.stop).toLocaleString('ko-KR')}원까지 ${Math.abs(gd.gap).toFixed(1)}%`;
      if (gd.hit) { tone = 'bad'; text = `비상 가격(${Math.ceil(gd.stop).toLocaleString('ko-KR')}원) 도달 — 정리를 검토할 때입니다`; }
      else if (gd.gap > -3) { tone = 'warn'; text = `비상 가격 ${Math.ceil(gd.stop).toLocaleString('ko-KR')}원까지 ${Math.abs(gd.gap).toFixed(1)}% — 가까워요`; }
      else if (st[1] === 'B') { tone = 'warn'; text = '20일선 아래로 내려옴 — 비중 점검 구간'; }
      else if (dw && dw.tone === 'bad') { tone = 'warn'; text = dw.title; }
      else if (o.vol && o.vol.lv === 'bad') { tone = 'warn'; text = `오른 뒤 거래량 ${o.vol.vx}배 폭발 — 비중 줄일 자리인지 점검`; }
      else if (o.vol && o.vol.lv === 'warn') { tone = 'warn'; text = o.vol.t.split(' — ')[0] + ' — 주의'; }
      return {h, o, pnl, tone, text};
    }).sort((a, b) => ({bad: 0, warn: 1, ok: 2, mute: 3}[a.tone] - {bad: 0, warn: 1, ok: 2, mute: 3}[b.tone]));
  }
  window.GZmy = {has: (code) => read().hold.some((h) => h.code === code), startAdd, show, check};
})();
