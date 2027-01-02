// docs/data 의 최신일 요약을 웹 푸시로 보낸다 (홈 화면 가즈아!! 앱 알림 + 아이콘 표시).
// 비밀값: VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTIONS(구독 JSON 하나 또는 [구독1, 구독2])
const fs = require('fs');
const webpush = require('web-push');

const PUBLIC_KEY = fs.readFileSync('push_public_key.txt', 'utf8').trim();
const { VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTIONS } = process.env;
if (!VAPID_PRIVATE_KEY || !PUSH_SUBSCRIPTIONS) {
  console.log('VAPID_PRIVATE_KEY 또는 PUSH_SUBSCRIPTIONS 비밀값이 없어 알림을 건너뜁니다.');
  process.exit(0);
}
webpush.setVapidDetails('https://84wjddus2-ai.github.io/gazua/', PUBLIC_KEY, VAPID_PRIVATE_KEY);

const days = JSON.parse(fs.readFileSync('docs/data/days.json', 'utf8')).rows;
const day = days[days.length - 1];
const d = day.d;
const rows = JSON.parse(fs.readFileSync(`docs/data/j/${d.slice(0, 7)}.json`, 'utf8')).rows.filter((r) => r.date === d);
const MARKS = {rocket: '🚀', quiet: '🌱', diamond: '💎', reentry: '🔁'}, RANK = {rocket: 0, crown: 1, hot: 3};
// 아이콘은 하나만: 💎 > 🚀 > 🌱 > ★ (앱과 같음)
const icon = (r) => (r.dia || r.mark === 'diamond' ? '💎' : r.mark === 'rocket' ? '🚀' : r.re ? '🔁' : r.quiet || r.mark === 'quiet' ? '🌱' : r.gc ? '★' : '');
const tag = (r) => icon(r) + r.name;
const names = (st, n = 4) => {
  const rs = rows.filter((r) => r.status === st).sort((a, b) => (!!a.tracked - !!b.tracked) || b.amount_eok - a.amount_eok);
  const list = rs.slice(0, n).map(tag);
  return rs.length ? `${rs.length}(${list.join(', ')}${rs.length > n ? ' 외' : ''})` : '0';
};
let conv = [];
try {
  conv = JSON.parse(fs.readFileSync('docs/data/converge.json', 'utf8')).episodes.filter((e) => e.start === d).map((e) => e.name);
} catch (e) { /* 수렴 데이터 없으면 생략 */ }
const md = `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const gcs = rows.filter((r) => r.gc).sort((a, b) => (RANK[a.mark] ?? 2) - (RANK[b.mark] ?? 2) || b.gc - a.gc || b.amount_eok - a.amount_eok).map(tag);
// 오늘 🟠 위기(20일선 이탈)·🔴 비상(60일선 이탈)에 처음 들어간 최근 신호
let crisis = [], emerg = [], reclaim = [], dwatch = [];
try {
  const G = JSON.parse(fs.readFileSync(`docs/data/gs/${d.slice(0, 7)}.json`, 'utf8'));
  const t = G.days.indexOf(d);
  for (const g of G.sigs.filter((x) => x.d < t && t - x.d <= G.watch && x.lv)) {
    const k = t - g.d - 1, lv = g.lv;
    if (k < 0 || k >= lv.length || (g.em != null && g.em < k)) continue;   // 이미 비상으로 끝난 신호 제외
    const nm = (MARKS[g.mark] || '★') + g.name;
    if (g.res && k < 3) {                                                    // 💎 돌파 뒤 3일 관찰
      const w = g.path.slice(0, k + 1), bad = w.findIndex((x) => x < g.res);
      dwatch.push(`${g.name} ${bad >= 0 ? (k === 2 ? '돌파 실패' : `${k + 1}/3 저항선 이탈`) : k === 2 ? '돌파 확인' : `${k + 1}/3 유지`}`);
    }
    if (g.em === k) emerg.push(nm);
    else if ((g.mark === 'rocket' || g.mark === 'quiet') && g.m20 && k > 0) {   // 📍 오늘 20일선 재돌파
      let below = false, deep = false;
      for (let j = 0; j < k; j++) { const m = g.m20[j]; if (!m) continue; if (g.path[j] < m * 0.97) { deep = true; break; } if (g.path[j] < m) below = true; else below = false; }
      if (!deep && below && g.m20[k] && g.path[k] >= g.m20[k] && g.path[k - 1] < g.m20[k - 1]) reclaim.push(nm);
    }
    else if (lv[k] === '1' && (k === 0 || lv[k - 1] === '0')) crisis.push(nm);
  }
} catch (e) { /* 신호 경로 없으면 생략 */ }
const rts = rows.filter((r) => r.re).sort((a, b) => b.amount_eok - a.amount_eok).map((r) => '🔁' + r.name);
const cds = rows.filter((r) => r.cand).sort((a, b) => b.r60 - a.r60).map((r) => r.name);
const qts = rows.filter((r) => r.quiet).sort((a, b) => b.amount_eok - a.amount_eok).map((r) => '🌱' + r.name);
const dms = rows.filter((r) => r.dia).sort((a, b) => b.amount_eok - a.amount_eok).map((r) => '💎' + r.name);
const sg = (mk) => rows.filter((r) => r.sx && r.market === mk).sort((a, b) => b.sx - a.sx).slice(0, 3).map((r) => `${r.name} ${r.sx}배`);
// 초보자용 짧은 브리핑: 주목(검증된 신호만) · 조심 · 정배열 수
const best = {};
const RK = (r) => (r.re ? 0 : r.band ? 6 : r.rest ? 1 : r.bok ? 2 : r.cand ? 3 : r.mark === 'rocket' && r.gc ? 4 : r.quiet ? 5 : 9);
const IC = ['🔁', '💤', '⚓', '🌿', '🚀', '🌱', '📐'];
for (const r of rows) { const k = RK(r); if (k < 9 && (!best[r.code] || k < best[r.code].k)) best[r.code] = {r, k}; }
// 상승 조건 점수(7점 만점) 높은 순: 5점 이상 신호 + 6점 이상 종목
const sbest = {};
for (const r of rows) { if (r.sc >= 6 || (r.sc >= 5 && RK(r) < 9)) { if (!sbest[r.code] || r.sc > sbest[r.code].sc) sbest[r.code] = r; } }
const picks = Object.values(sbest).filter((r) => !r.bok).sort((a, b) => b.sc - a.sc || b.amount_eok - a.amount_eok).map((r) => `${r.name} ${r.sc}/7`);
const warn = [...emerg.map((n) => '🔴' + n), ...rows.filter((r) => r.topx).map((r) => '🔺' + r.name), ...crisis.map((n) => '🟠' + n)];
const parts = [];
// ⚓ 바닥 후보가 저점 확인으로 바뀐 종목은 맨 앞에, 제목에도
const won = (x) => Math.round(x).toLocaleString('ko-KR');
const boks = rows.filter((r) => r.bok).sort((a, b) => b.amount_eok - a.amount_eok).map((r) => `${r.name}(손절 ${won(r.blow)})`);
const aboks = rows.filter((r) => r.abok && (r.gc || r.quiet || r.re || r.dia)).map((r) => `${r.name}(손절 ${won(Math.ceil(r.close * 0.93))})`);
if (aboks.length) parts.push(`바닥 확인 뒤 상승 신호 ${[...new Set(aboks)].slice(0, 3).join(', ')}`);
if (boks.length) parts.push(`⚓저점 확인 ${boks.slice(0, 4).join(', ')}${boks.length > 4 ? ` 외 ${boks.length - 4}` : ''}`);
parts.push(picks.length ? `🏆상승조건 ${picks.slice(0, 3).join(', ')}${picks.length > 3 ? ` 외 ${picks.length - 3}` : ''}` : '🏆상승조건 상위 없음(쉬어 가기)');
if (warn.length) parts.push(`⚠️조심 ${warn.slice(0, 3).join(', ')}${warn.length > 3 ? ` 외 ${warn.length - 3}` : ''}`);
if (dwatch.length) parts.push(`🟡💎관찰 ${dwatch.slice(0, 2).join(', ')}`);
parts.push(`정배열 ${day.al}`);
const payload = JSON.stringify({ title: boks.length ? `⚓ 저점 확인 ${boks.length}종목 · ${md}` : `가즈아!! · ${md} 브리핑`, body: parts.join(' · '), url: './', badge: 1, tag: `gazua-${d}` });

let subs = JSON.parse(PUSH_SUBSCRIPTIONS);
if (!Array.isArray(subs)) subs = [subs];
(async () => {
  let ok = 0;
  for (const [i, sub] of subs.entries()) {
    try {
      const r = await webpush.sendNotification(sub, payload, { TTL: 60 * 60 * 12 });
      ok++; console.log(`#${i + 1} 전송 ${r.statusCode}`);
    } catch (e) {
      console.log(`#${i + 1} 실패 ${e.statusCode || ''} ${e.body || e.message}`);
    }
  }
  console.log(`보냄 ${ok}/${subs.length}: ${payload}`);
})();
