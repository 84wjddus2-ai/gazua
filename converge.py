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
    ma = {n: roll(c, n) for n in s.MA_LIST}
    cv, vv = roll([a * b for a, b in zip(c, v)], 20), roll(v, 20)
    ma["vwma"] = [a / b if a is not None and b else None for a, b in zip(cv, vv)]
    spread = []
    for i in range(len(c)):
        ls = [ma[k][i] for k in LINES]
        spread.append(None if None in ls else (max(ls) - min(ls)) / c[i] * 100)
    amt = [(chart[d]["o"] + chart[d]["h"] + chart[d]["l"] + chart[d]["c"]) / 4 * chart[d]["v"] for d in days]
    return dict(days=days, c=c, v=v, ma=ma, spread=spread, amt=amt)


def long_state(ma, i, c):
    m = {n: ma[n][i] for n in s.MA_LIST}
    if m[200] is None:
        return "장기선 없음"
    if s.chain([m[60], m[100], m[200]]):
        return "장기 정배열(60>100>200)"
    if s.chain([m[200], m[100], m[60]]):
        return "장기 역배열(200>100>60)"
    return "장기선 혼조"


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
