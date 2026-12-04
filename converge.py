#!/usr/bin/env python3
"""VWMA·이동평균선 수렴 분석 → docs/data/converge.json

선 묶음: VWMA20(20일 거래량 가중 이동평균) + 5·20·60일 단순이동평균
  벌어짐(%) = (선 묶음 최고값 − 최저값) / 종가 × 100

수렴 시작: 벌어짐이 TIGHT% 이하로 처음 내려온 날
           + 직전 LOOKBACK 거래일 안에 벌어짐이 WIDE% 이상이었음(벌어져 있다가 모이는 중)
           + 그날 기준 최근 20거래일 안에 거래대금 상위 100에 든 적 있는 종목(관심 종목군)
           + 같은 종목은 앞 신호 뒤 COOL 거래일 동안 새 신호 없음

결과 (수렴 시작 뒤 HORIZON 거래일 안에 먼저 나온 쪽):
  상방 이탈  종가 > 선 묶음 전부 이고 5일선 > 20일선 > 60일선 (단기 정배열 완성)
  하방 이탈  종가 < 선 묶음 전부 이고 5일선 < 20일선 < 60일선 (단기 역배열)
  미결정     둘 다 아님
추가: 5·10·20거래일 뒤 수익률, 20일 안 최고/최저, 60거래일 안 완전 정배열(5>20>60>100>200) 도달 여부
구분: 수렴 시작일의 VWMA20 vs 20일선 (VWMA가 위 = 오른 날 거래량이 더 많았음), 장기선 상태

사용: python3 converge.py [시작일YYYYMMDD]   (기본 20250101)
기술적 분류일 뿐 매수 추천이 아니다.
"""
import json
import statistics as st
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import screener as s  # noqa: E402

BARS = 800
TIGHT = 3.0          # 수렴 판정 벌어짐(%)
WIDE = 10.0          # 그 전에 벌어져 있던 정도(%)
LOOKBACK = 20
COOL = 20
HORIZON = 20
RECENT = 10          # 앱 '최근 수렴' 목록: 최근 몇 거래일 안의 신호
LINES = ("vwma", 5, 20, 60)


def iso(d):
    return f"{d[:4]}-{d[4:6]}-{d[6:]}"


def pct(a, b):
    return round((b / a - 1) * 100, 1)


def roll(xs, n):
    out, acc = [], 0.0
    for i, x in enumerate(xs):
        acc += x
        if i >= n:
            acc -= xs[i - n]
        out.append(acc / n if i + 1 >= n else None)
    return out


def prepare(chart):
    days = sorted(chart)
    c = [chart[d]["c"] for d in days]
    v = [chart[d]["v"] for d in days]
    o = [chart[d]["o"] for d in days]
    ma = {n: roll(c, n) for n in s.MA_LIST}
    cv, vv = roll([a * b for a, b in zip(c, v)], 20), roll(v, 20)
    ma["vwma"] = [a / b if a is not None and b else None for a, b in zip(cv, vv)]
    spread = []
    for i in range(len(c)):
        ls = [ma[k][i] for k in LINES]
        spread.append(None if None in ls else (max(ls) - min(ls)) / c[i] * 100)
    amt = [(chart[d]["o"] + chart[d]["h"] + chart[d]["l"] + chart[d]["c"]) / 4 * chart[d]["v"] for d in days]
    return dict(days=days, c=c, o=o, v=v, ma=ma, spread=spread, amt=amt)


def long_state(ma, i, c):
    m = {n: ma[n][i] for n in s.MA_LIST}
    if m[200] is None:
        return "장기선 없음"
    if s.chain([m[60], m[100], m[200]]):
        return "장기 정배열(60>100>200)"
    if s.chain([m[200], m[100], m[60]]):
        return "장기 역배열(200>100>60)"
    return "장기선 혼조"


GC1, GC2 = 1000, 2000          # 골든크로스 별표 기준 거래대금(억): ★ / ★★  (+ 캔들 몸통이 5·20일선 위)
GC = "골든크로스"


def is_rocket(p, i):
    """🚀: 왕관 종목 중 200일선이 20일선 아래"""
    m200, m20 = p["ma"][200][i], p["ma"][20][i]
    return m200 is not None and m20 is not None and m200 < m20


def patch_gcross(P, kdays, sectors, known):
    """5일선이 20일선을 아래에서 위로 뚫은 날(골든크로스) + 거래대금 1,000억 이상 종목을
    앱용 월별 파일(j/YYYY-MM.json)과 날짜 요약(days.json)에 표시한다.
    이미 그날 기록된 종목은 gc=1(★)/2(★★)만 붙이고, 없으면 '골든크로스' 행을 새로 넣는다.
    analysis.py 의 publish() 가 월별 파일을 새로 쓴 뒤에 돌아야 한다(매일 순서: screener → analysis → converge)."""
    hits = {}
    for code, (x, p) in P.items():
        ma, idx = p["ma"], p["_idx"]
        for d in kdays:
            i = idx.get(d)
            if not i:
                continue
            a5, a20, b5, b20 = ma[5][i], ma[20][i], ma[5][i - 1], ma[20][i - 1]
            if None in (a5, a20, b5, b20) or not (b5 <= b20 and a5 > a20):
                continue
            amt = p["amt"][i] / 1e8
            if amt < GC1:
                continue
            # 별표 조건: 캔들 몸통 아래쪽(시가·종가 중 낮은 값)이 5일선·20일선 위
            body_low = min(p["o"][i], p["c"][i])
            above = body_low > max(a5, a20)
            # 왕관(진짜 골든크로스): 별표 + 20일선이 5거래일 전보다 높음 + 거래량 5일 평균 > 거래량 20일 평균 + 20일선 > 60일선
            v = p["v"]
            m20_5 = ma[20][i - 5] if i >= 5 else None
            vol5 = sum(v[i - 4:i + 1]) / 5 if i >= 4 else None
            vol20 = sum(v[i - 19:i + 1]) / 20 if i >= 19 else None
            m60 = ma[60][i]
            crown = bool(above and None not in (m20_5, vol5, vol20, m60) and a20 > m20_5 and vol5 > vol20 and a20 > m60)
            hits.setdefault(d, []).append((code, x, p, i, amt, above, crown))
    jd = s.DATA / "j"
    months = sorted({d[:6] for d in kdays})
    gc_count, rk_count = {}, {}
    for ym in months:
        f = jd / f"{ym[:4]}-{ym[4:]}.json"
        rows = json.loads(f.read_text(encoding="utf-8"))["rows"] if f.exists() else []
        rows = [r for r in rows if r["status"] != GC]
        for r in rows:
            r.pop("gc", None)
            r.pop("crown", None)
            r.pop("rocket", None)
        by = {}
        for r in rows:
            by.setdefault((r["date"], r["code"]), []).append(r)
        for d in [d for d in kdays if d[:6] == ym]:
            D = iso(d)
            for code, x, p, i, amt, above, crown in hits.get(d, []):
                if not above:
                    continue
                have = by.get((D, code))
                real = max((r["amount_eok"] for r in have or [] if not r.get("amount_estimated")), default=None)
                tier = 2 if (real or amt) >= GC2 else 1 if (real or amt) >= GC1 else 0
                if not tier:
                    continue
                gc_count[D] = gc_count.get(D, 0) + 1
                if crown and is_rocket(p, i):
                    rk_count[D] = rk_count.get(D, 0) + 1
                if have:
                    for r in have:
                        r["gc"] = tier
                        if crown:
                            r["crown"] = True
                            if is_rocket(p, i):
                                r["rocket"] = True
                    continue
                bar_v = p["v"][i]
                row = dict(date=D, name=x["stockName"], code=code, market=x["market"],
                           sector=known.get(code) or sectors.get(code, "-"), status=GC, rank=None,
                           amount_eok=round(amt), amount_date=D, amount_estimated=True,
                           volume=int(bar_v), volume_date=D, close=int(p["c"][i]), price_date=D,
                           trend_start=False, gc=tier)
                if crown:
                    row["crown"] = True
                    if is_rocket(p, i):
                        row["rocket"] = True
                for n in s.MA_LIST:
                    v = p["ma"][n][i]
                    row[f"ma{n}"] = round(v) if v is not None else None
                rows.append(row)
        f.write_text(json.dumps({"rows": rows}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    dp = s.DATA / "days.json"
    days = json.loads(dp.read_text(encoding="utf-8"))["rows"]
    have_days = {x["d"] for x in days}
    for x in days:
        x["gc"] = gc_count.get(x["d"], 0)
        x["rk"] = rk_count.get(x["d"], 0)
    for D in sorted(set(gc_count) - have_days):
        days.append(dict(d=D, scanned=None, al=0, nr=0, n2=0, sh=0, t=0, names=[], gc=gc_count[D], rk=rk_count.get(D, 0)))
    days.sort(key=lambda x: x["d"])
    dp.write_text(json.dumps({"rows": days}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    last = kdays[-1]
    print(f"골든크로스(1,000억+) 표시 {sum(gc_count.values())}건 · {iso(last)}:",
          ", ".join(f"{'👑' if cr else ''}{x['stockName']}{'★★' if a >= GC2 else '★'}" for _, x, _, _, a, ab, cr in hits.get(last, []) if ab) or "없음")
    return hits


def gc_analysis(hits, kdays, end, sectors, known):
    """골든크로스(1,000억+) 이후: 5일선이 20일선 위에 며칠 머물렀는지(유지), 깨졌는지, 그 뒤 수익률"""
    eps = []
    for d in kdays:
        for code, x, p, i, amt, above, crown in hits.get(d, []):
            ma, c, days = p["ma"], p["c"], p["days"]
            last = max(k for k, dd in enumerate(days) if dd <= end)
            k = i
            while k + 1 <= last and ma[5][k + 1] is not None and ma[5][k + 1] > ma[20][k + 1]:
                k += 1
            broke = k < last
            stop = k + 1 if broke else last                  # 깨진 날(5일선이 다시 20일선 아래) 또는 마지막 날
            fwd = lambda n: pct(c[i], c[i + n]) if i + n <= last else None
            win = c[i:k + 1]
            status = s.classify(c[i], {n: ma[n][i] for n in s.MA_LIST})[0] or "해당 없음"
            full = next((j for j in range(i, min(i + 60, last) + 1)
                         if s.classify(c[j], {n: ma[n][j] for n in s.MA_LIST})[0] == "정배열"), None)
            eps.append(dict(
                code=code, name=x["stockName"], market=x["market"], sector=known.get(code) or sectors.get(code, "-"),
                start=iso(d), close=int(c[i]), amount=round(amt), tier=2 if amt >= GC2 else 1,
                status=status, long=long_state(ma, i, c[i]),
                result="broke" if broke else "ongoing", hold=k - i + 1, end=iso(days[stop]),
                ret=pct(c[i], c[stop]), max_gain=pct(c[i], max(win)),
                r5=fwd(5), r10=fwd(10), r20=fwd(20),
                full_date=iso(days[full]) if full is not None else None, above=above, crown=crown, rocket=bool(crown and is_rocket(p, i))))

    def summ(es):
        done = [e["hold"] for e in es if e["result"] == "broke"]
        avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else None
        med = lambda xs: round(st.median(xs), 1) if xs else None
        up = lambda key: (round(sum(1 for e in es if e[key] is not None and e[key] > 0) /
                                max(1, sum(1 for e in es if e[key] is not None)) * 100, 1))
        return dict(
            total=len(es), broke=len(done), ongoing=sum(e["result"] == "ongoing" for e in es),
            hold_median=med(done), hold_avg=avg(done),
            ret_broke_avg=avg([e["ret"] for e in es if e["result"] == "broke"]),
            ret_broke_up=round(sum(1 for e in es if e["result"] == "broke" and e["ret"] > 0) / max(1, len(done)) * 100, 1),
            max_gain_avg=avg([e["max_gain"] for e in es]),
            r5_avg=avg([e["r5"] for e in es if e["r5"] is not None]), r5_up=up("r5"),
            r10_avg=avg([e["r10"] for e in es if e["r10"] is not None]), r10_up=up("r10"),
            r20_avg=avg([e["r20"] for e in es if e["r20"] is not None]), r20_up=up("r20"),
            full_rate=round(sum(1 for e in es if e["full_date"]) / len(es) * 100, 1) if es else None,
            buckets={k_: sum(1 for x_ in done if lo <= x_ <= hi) for k_, (lo, hi) in {
                "1~3일": (1, 3), "4~5일": (4, 5), "6~10일": (6, 10), "11~20일": (11, 20),
                "21~40일": (21, 40), "41일+": (41, 10 ** 6)}.items()})

    others = [e for e in eps if not e["above"]]                 # 별표 조건(캔들이 5·20일선 위) 미충족 — 비교용
    eps = [e for e in eps if e["above"]]
    groups = {"★ 1,000억+": [e for e in eps if e["tier"] == 1], "★★ 2,000억+": [e for e in eps if e["tier"] == 2],
              "(비교) 캔들이 5·20일선 위 아님": others,
              "👑 진짜 골든크로스 (20일선↑ · 거래량 5>20 · 20>60)": [e for e in eps if e["crown"]],
              "👑🚀 왕관 + 200일선이 20일선 아래": [e for e in eps if e["rocket"]],
              "👑 왕관 (로켓 아님)": [e for e in eps if e["crown"] and not e["rocket"]],
              "★ 왕관 아님": [e for e in eps if not e["crown"]]}
    for e in eps:
        groups.setdefault(f"당시 {e['status']}", []).append(e)
        groups.setdefault(e["long"], []).append(e)
    out = dict(asof=iso(end), start=iso(kdays[0]), summary=summ(eps), groups={k: summ(v) for k, v in groups.items()},
               ongoing=sorted([e for e in eps if e["result"] == "ongoing"], key=lambda e: e["start"], reverse=True),
               episodes=eps)
    (s.DATA / "gcross.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("골든크로스 이후", json.dumps(out["summary"], ensure_ascii=False))
    print("유지 중:", ", ".join(f"{e['name']}({e['hold']}일째)" for e in out["ongoing"][:15]))


def main():
    start = sys.argv[1] if len(sys.argv) > 1 else "20250101"
    stocks = [x for x in s.listing() if not s.excluded(x)]
    print(f"종목 {len(stocks)}개 일봉 받는 중...")

    def chart(x):
        try:
            return x, s.fchart(x["itemCode"], BARS)
        except Exception:
            return x, None

    with ThreadPoolExecutor(12) as ex:
        charts = [(x, c) for x, c in ex.map(chart, stocks) if c]
    journal = json.loads((s.DATA / "journal.json").read_text(encoding="utf-8"))["rows"]
    end = max(r["date"] for r in journal).replace("-", "")          # 마감 종가가 확정된 마지막 날(장중 값 제외)
    kdays = [d for d in sorted(s.fchart("KOSPI", 600)) if start <= d <= end]

    # 날짜별 거래대금 상위 100 (추정 거래대금)
    P = {x["itemCode"]: (x, prepare(c)) for x, c in charts}
    top = {}
    for code, (x, p) in P.items():
        p["_idx"] = {d: i for i, d in enumerate(p["days"])}
    for d in kdays:
        vals = [(p["amt"][p["_idx"][d]], code) for code, (x, p) in P.items() if d in p["_idx"]]
        vals.sort(reverse=True)
        top[d] = {code for _, code in vals[:s.TOP_N]}
    kpos = {d: i for i, d in enumerate(kdays)}

    sectors = s.kr_sector_map()
    known = {r["code"]: r["sector"] for r in journal if r.get("sector") and r["sector"] != "-"}

    eps = []
    for code, (x, p) in P.items():
        n_ok = sum(1 for d in p["days"] if d <= end)
        days, c, ma, sp = p["days"][:n_ok], p["c"][:n_ok], {k: v[:n_ok] for k, v in p["ma"].items()}, p["spread"][:n_ok]
        last_sig = -10 ** 9
        for i in range(LOOKBACK + 1, len(days)):
            d = days[i]
            if d < start or d > end or sp[i] is None or sp[i - 1] is None:
                continue
            if not (sp[i] <= TIGHT < sp[i - 1]):
                continue
            prev = [x_ for x_ in sp[i - LOOKBACK:i] if x_ is not None]
            if not prev or max(prev) < WIDE or i - last_sig < COOL:
                continue
            kp = kpos.get(d)
            if kp is None or not any(code in top[kdays[j]] for j in range(max(0, kp - 19), kp + 1)):
                continue
            last_sig = i
            ls = lambda k: [ma[n][k] for n in LINES]
            result, j = "undecided", min(i + HORIZON, len(days) - 1)
            for k in range(i + 1, min(i + HORIZON, len(days) - 1) + 1):
                if c[k] > max(ls(k)) and s.chain([ma[5][k], ma[20][k], ma[60][k]]):
                    result, j = "up", k
                    break
                if c[k] < min(ls(k)) and s.chain([ma[60][k], ma[20][k], ma[5][k]]):
                    result, j = "down", k
                    break
            if result == "undecided" and i + HORIZON > len(days) - 1:
                result = "ongoing"
            fwd = lambda n: pct(c[i], c[i + n]) if i + n < len(days) else None
            win = c[i + 1:min(i + HORIZON, len(days) - 1) + 1]
            full = next((k for k in range(i + 1, min(i + 60, len(days) - 1) + 1)
                         if s.classify(c[k], {n: ma[n][k] for n in s.MA_LIST})[0] == "정배열"), None)
            eps.append(dict(
                code=code, name=x["stockName"], market=x["market"], sector=known.get(code) or sectors.get(code, "-"),
                start=iso(d), close=int(c[i]), spread=round(sp[i], 2), spread_before=round(max(prev), 1),
                vwma_above=ma["vwma"][i] > ma[20][i], vwma_gap=round((ma["vwma"][i] / ma[20][i] - 1) * 100, 2),
                long=long_state(ma, i, c[i]), in_top_today=code in top[d],
                result=result, end=iso(days[j]), days=j - i, ret=pct(c[i], c[j]),
                r5=fwd(5), r10=fwd(10), r20=fwd(20),
                max_up=pct(c[i], max(win)) if win else None, max_dn=pct(c[i], min(win)) if win else None,
                full_date=iso(days[full]) if full else None, full_days=(full - i) if full else None,
                now_spread=round(sp[-1], 2) if sp[-1] is not None else None, now_ret=pct(c[i], c[-1])))
    eps.sort(key=lambda e: e["start"])

    def summ(es):
        dec = [e for e in es if e["result"] in ("up", "down", "undecided")]
        avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else None
        med = lambda xs: round(st.median(xs), 1) if xs else None
        r20 = [e["r20"] for e in es if e["r20"] is not None]
        return dict(
            total=len(es), up=sum(e["result"] == "up" for e in es), down=sum(e["result"] == "down" for e in es),
            undecided=sum(e["result"] == "undecided" for e in es), ongoing=sum(e["result"] == "ongoing" for e in es),
            up_rate=round(sum(e["result"] == "up" for e in dec) / len(dec) * 100, 1) if dec else None,
            down_rate=round(sum(e["result"] == "down" for e in dec) / len(dec) * 100, 1) if dec else None,
            up_days_median=med([e["days"] for e in es if e["result"] == "up"]),
            r5_avg=avg([e["r5"] for e in es if e["r5"] is not None]),
            r10_avg=avg([e["r10"] for e in es if e["r10"] is not None]),
            r20_avg=avg(r20), r20_median=med(r20), r20_up=round(sum(x > 0 for x in r20) / len(r20) * 100, 1) if r20 else None,
            full_rate=round(sum(1 for e in es if e["full_date"]) / len(es) * 100, 1) if es else None)

    groups = {
        "VWMA가 20일선 위": [e for e in eps if e["vwma_above"]],
        "VWMA가 20일선 아래": [e for e in eps if not e["vwma_above"]],
    }
    for e in eps:
        groups.setdefault(e["long"], []).append(e)
    for e in eps:
        if e["vwma_above"] and e["long"].startswith("장기 정배열"):
            groups.setdefault("VWMA 위 + 장기 정배열", []).append(e)
    gc_hits = patch_gcross(P, kdays, sectors, known)
    gc_analysis(gc_hits, kdays, end, sectors, known)
    recent_from = kdays[max(0, len(kdays) - RECENT)]
    out = dict(asof=iso(end), start=iso(kdays[0]), params=dict(tight=TIGHT, wide=WIDE, lookback=LOOKBACK, horizon=HORIZON, recent=RECENT),
               summary=summ(eps), groups={k: summ(v) for k, v in groups.items()},
               recent=[e for e in eps if e["start"] >= iso(recent_from)][::-1], episodes=eps)
    (s.DATA / "converge.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("수렴 전체", json.dumps(out["summary"], ensure_ascii=False))
    for k, v in out["groups"].items():
        print(" ", k, json.dumps(v, ensure_ascii=False))
    print("최근:", ", ".join(f"{e['name']}({e['start'][5:]})" for e in out["recent"]))
    print("기술적 분류일 뿐 매수 추천이 아닙니다.")


if __name__ == "__main__":
    main()
