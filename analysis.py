#!/usr/bin/env python3
"""단계 전환 분석 → docs/data/transitions.json

일지(journal.json)에 '정배열 직전' 또는 '단기 정배열'로 처음 기록된 날을 출발점으로 잡고,
그 뒤 종목의 매일 이평선 상태를 일봉 전체로 추적한다(거래대금 상위 100에서 빠진 날도 추적).

  직전 → 정배열   (정배열 직전 = 200일선만 위, 정배열 직전(기타) = 200일선은 제자리에 5·20·60·100일선 중 1~2개 어긋남 — 따로 집계)
                  출발일: 그 상태가 끊김 없이 시작된 날 (거래대금 상위 100에 기록되기 전이라도)
                  성공: 정배열(종가>5>20>60>100>200) 도달
                  하락: (정배열 직전) 정배열 전에 5일선이 20일선 아래로 내려감(데드크로스)
                        (직전(기타)) 정배열 전에 구조가 더 무너짐 = 어긋난 선이 3개 이상이거나 200일선 이탈(대개 종가가 60일선 아래)
                  진행 중: 아직 둘 다 아님
  단기 → 직전 → 정배열 (신규상장)
                  직전 도달 / 정배열 도달 / 하락(5일선<20일선, 어느 단계에서 꺾였는지 표시) / 진행 중
                  상장 200거래일이 안 되면 200일선이 없어 '직전'·'정배열' 판정 자체가 불가 → 따로 표시

한 번 결과가 난 뒤 다시 일지에 같은 상태로 기록되면 새 사례로 센다.
기간은 거래일 수, 수익률은 출발일 종가 대비.

정배열 유지: 정배열(종가 포함)이 된 날부터 이평선 배열 5>20>60>100>200 이 깨지기 전날까지의 거래일 수.
             일지에 정배열로 기록된 날이 하나라도 있는 구간만 센다. 거래대금 1,000억 이상(일지 기록 기준)인 날이
             있었던 구간은 따로 모은다. 기술적 분류일 뿐 매수 추천이 아니다.
사용: python3 analysis.py
"""
import json
import re
import statistics as st
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import screener as s  # noqa: E402

BARS = 800
AFTER = 20                       # 정배열 도달 뒤 성과 확인 기간(거래일)
BIG = 1000                       # 별도 표시할 거래대금(억)


def series(chart, end):
    days = [d for d in sorted(chart) if d <= end]
    c = [chart[d]["c"] for d in days]
    pre = [0.0]
    for x in c:
        pre.append(pre[-1] + x)
    ma = {n: [(pre[i + 1] - pre[i + 1 - n]) / n if i + 1 >= n else None for i in range(len(c))] for n in s.MA_LIST}
    code_of = {"정배열": "정배열", s.NEAR: "직전", s.NEAR2: "직전2", s.SHORT: "단기"}
    cls = [s.classify(c[i], {n: ma[n][i] for n in s.MA_LIST}) for i in range(len(c))]
    status = [code_of.get(x[0], "") for x in cls]
    lags = [x[1] for x in cls]
    # 직전(기타) 구조가 살아 있는지: 정배열·직전이거나, 200일선 제자리 + 어긋난 선 1~2개 (종가>5일선 조건은 무시 = 하루 눌림 허용)
    alive2 = [status[i] in ("정배열", "직전", "직전2") or bool(s.level(c[i], {n: ma[n][i] for n in s.MA_LIST}, any_side=True))
              for i in range(len(c))]
    dead = [ma[5][i] is not None and ma[20][i] is not None and ma[5][i] < ma[20][i] for i in range(len(c))]
    # 이평선 배열(5>20>60>100>200)만 유지되는지 — 정배열 '유지' 판정용 (종가가 하루 5일선 밑으로 빠지는 건 무시)
    mach = [s.chain([ma[n][i] for n in s.MA_LIST]) for i in range(len(c))]
    amt = [round((chart[d]["o"] + chart[d]["h"] + chart[d]["l"] + chart[d]["c"]) / 4 * chart[d]["v"] / 1e8) for d in days]
    return days, c, status, dead, mach, amt, alive2, lags, ma


def hold_from(j, mach):
    """j일(정배열) 부터 이평선 배열이 유지된 마지막 날 인덱스, 끝까지 유지면 ongoing"""
    k = j
    while k + 1 < len(mach) and mach[k + 1]:
        k += 1
    return k, k == len(mach) - 1


def runs_of(days, c, status, mach):
    """정배열 구간: 이평선 배열이 이어지는 구간 안에서 처음 정배열(종가 포함)이 된 날 ~ 배열이 깨지기 전날"""
    out, i = [], 0
    while i < len(days):
        if not mach[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(days) and mach[j + 1]:
            j += 1
        entry = next((k for k in range(i, j + 1) if status[k] == "정배열"), None)
        if entry is not None and i > 0:                 # 데이터 첫날부터 이어진 구간은 시작을 몰라 제외
            out.append((entry, j, j == len(days) - 1))
        i = j + 1
    return out


def iso(d):
    return f"{d[:4]}-{d[4:6]}-{d[6:]}"


def pct(a, b):
    return round((b / a - 1) * 100, 1)


def summarize(eps, done_key="success"):
    ok = [e for e in eps if e["result"] == done_key]
    bad = [e for e in eps if e["result"] == "fail"]
    run = [e for e in eps if e["result"] == "ongoing"]
    closed = len(ok) + len(bad)
    med = lambda xs: round(st.median(xs), 1) if xs else None
    avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else None
    return dict(
        total=len(eps), success=len(ok), fail=len(bad), ongoing=len(run),
        success_rate=round(len(ok) / closed * 100, 1) if closed else None,
        days_success_median=med([e["days"] for e in ok]), days_success_avg=avg([e["days"] for e in ok]),
        days_fail_median=med([e["days"] for e in bad]),
        ret_success_avg=avg([e["ret"] for e in ok]), ret_fail_avg=avg([e["ret"] for e in bad]),
        after_avg=avg([e["after"] for e in ok if e.get("after_days") == AFTER]),
        after_up=sum(1 for e in ok if e.get("after_days") == AFTER and e["after"] > 0),
        after_n=sum(1 for e in ok if e.get("after_days") == AFTER),
        fail_later_full=sum(1 for e in bad if e.get("later_full")),
        buckets={k: sum(1 for e in ok if lo <= e["days"] <= hi)
                 for k, (lo, hi) in {"1~5일": (1, 5), "6~10일": (6, 10), "11~20일": (11, 20),
                                     "21~40일": (21, 40), "41일+": (41, 10 ** 6)}.items()},
    )


LABEL = {"정배열": "정배열", "직전": s.NEAR, "직전2": s.NEAR2}


def track_rows(journal, charts, meta, end):
    """거래대금 상위 100 밖이라 빠진 날을 채운다 (tracked=True).
    - 상위 100에서 정배열·직전·직전(기타)로 기록된 날 앞의, 끊김 없이 이어진 직전 날들
    - 상위 100에서 직전·직전(기타)로 기록된 뒤, 정배열 도달(그날 포함) 또는 하락 전까지 매일
    """
    first = min(r["date"] for r in journal).replace("-", "")
    by_code = {}
    for r in journal:
        if r["status"] in ("정배열", s.NEAR, s.NEAR2):
            by_code.setdefault(r["code"], {})[r["date"].replace("-", "")] = r["status"]
    have = {(r["code"], r["date"]) for r in journal}
    sector = {r["code"]: r["sector"] for r in journal}
    out = []
    for code, logged in by_code.items():
        ch = charts.get(code)
        if not ch:
            continue
        days, c, status, dead, mach, amt, alive2, lags, ma = series(ch, end)
        idx = {d: i for i, d in enumerate(days)}
        rec = set()
        for d, st_ in logged.items():
            if d not in idx:
                continue
            i = idx[d]
            k = i - 1                                     # 뒤로: 이어진 직전 날 (직전(기타)는 하루 눌림 허용)
            while k >= 0 and days[k] >= first:
                if status[k] in ("직전", "직전2") or (status[k] == "" and alive2[k]):
                    rec.add(k)
                else:
                    break
                k -= 1
            while rec and min(rec) < i and status[min(rec)] == "":   # 눌림일로 시작하지 않게
                rec.discard(min(rec))
            if st_ in (s.NEAR, s.NEAR2):                  # 앞으로: 결과가 날 때까지
                for k in range(i + 1, len(days)):
                    if status[k] == "정배열":
                        rec.add(k)
                        break
                    broke = dead[k] if st_ == s.NEAR else not alive2[k]
                    if broke:
                        break
                    if status[k] in ("직전", "직전2") or (st_ == s.NEAR2 and status[k] == "" and alive2[k]):
                        rec.add(k)
        # 눌림일은 앞뒤로 실제 직전 날이 있을 때만(구간 사이 빈칸 메우기)
        real = sorted(k for k in rec if status[k] != "")
        rec = {k for k in rec if status[k] != "" or (real and real[0] < k < real[-1]
               and any(r_ < k for r_ in real) and any(r_ > k for r_ in real)
               and all(status[j] in ("", "직전2") for j in range(max(r_ for r_ in real if r_ < k), min(r_ for r_ in real if r_ > k))))}
        name, market, _ = meta[code]
        for k in sorted(rec):
            D = iso(days[k])
            if (code, D) in have:
                continue
            bar = ch[days[k]]
            row = dict(date=D, name=name, code=code, market=market, sector=sector.get(code, "-"),
                       status=LABEL.get(status[k], s.NEAR2), rank=None, amount_eok=amt[k], amount_date=D, amount_estimated=True,
                       volume=int(bar["v"]), volume_date=D, close=int(c[k]), price_date=D,
                       trend_start=False, tracked=True,
                       lag=lags[k] if status[k] == "직전2" else ("눌림(종가<5일선)" if status[k] == "" else None))
            for n in s.MA_LIST:
                row[f"ma{n}"] = round(ma[n][k]) if ma[n][k] is not None else None
            out.append(row)
    return out


def publish(journal):
    """앱용: 날짜별 요약(days.json) + 월별 종목 행(j/YYYY-MM.json). journal.json 전체는 앱이 받지 않는다."""
    scans = {r["date"]: r for r in json.loads((s.DATA / "scans.json").read_text(encoding="utf-8"))["rows"]}
    by_day, by_month = {}, {}
    for r in journal:
        by_day.setdefault(r["date"], []).append(r)
        by_month.setdefault(r["date"][:7], []).append(r)
    days = []
    for d in sorted(set(by_day) | set(scans)):
        rs = by_day.get(d, [])
        cnt = lambda st_: sum(1 for r in rs if r["status"] == st_)
        names = [r["name"] for r in sorted((r for r in rs if not r.get("tracked") and r["status"] in ("정배열", s.NEAR, s.NEAR2)),
                                             key=lambda r: ({"정배열": 0, s.NEAR: 1, s.NEAR2: 2}[r["status"]], -r["amount_eok"]))][:2]
        days.append(dict(d=d, scanned=scans.get(d, {}).get("scanned"), al=cnt("정배열"), nr=cnt(s.NEAR), n2=cnt(s.NEAR2),
                         sh=cnt(s.SHORT), t=sum(1 for r in rs if r.get("tracked")), names=names))
    (s.DATA / "days.json").write_text(json.dumps({"rows": days}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    jd = s.DATA / "j"
    jd.mkdir(exist_ok=True)
    for ym, rs in by_month.items():
        (jd / f"{ym}.json").write_text(json.dumps({"rows": rs}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main():
    journal = json.loads((s.DATA / "journal.json").read_text(encoding="utf-8"))["rows"]
    journal = [r for r in journal if not r.get("tracked")]          # 추적 행은 매번 새로 만든다
    end = max(r["date"] for r in journal).replace("-", "")
    starts = {}
    meta = {}
    for r in sorted(journal, key=lambda r: r["date"]):
        if r["status"] in (s.NEAR, s.NEAR2, s.SHORT):
            starts.setdefault((r["code"], r["status"]), []).append(r["date"].replace("-", ""))
        meta[r["code"]] = (r["name"], r["market"], r["sector"])
    full_dates = {}
    for r in journal:
        if r["status"] == "정배열":
            full_dates.setdefault(r["code"], {})[r["date"].replace("-", "")] = r["amount_eok"]
    codes = sorted({c for c, _ in starts} | set(full_dates))

    def chart(code):
        try:
            return code, s.fchart(code, BARS)
        except Exception:
            return code, None

    with ThreadPoolExecutor(12) as ex:
        charts = dict(ex.map(chart, codes))

    tracked = track_rows(journal, charts, meta, end)
    full_journal = sorted(journal + tracked, key=lambda r: r["date"])
    (s.DATA / "journal.json").write_text(json.dumps({"rows": full_journal}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"추적 행 {len(tracked)}개 (상위100 밖 직전·정배열 진입일)")
    publish(full_journal)

    near_eps, near2_eps, short_eps = [], [], []
    for (code, kind), dates in sorted(starts.items()):
        if not charts.get(code):
            continue
        days, c, status, dead, mach, _, alive2, lags, _ = series(charts[code], end)
        idx = {d: i for i, d in enumerate(days)}
        name, market, sector = meta[code]
        free_from = ""                                   # 이전 사례가 끝난 날 이후만 새 사례
        for d0 in dates:
            if d0 <= free_from or d0 not in idx:
                continue
            i0 = idx[d0]
            # 출발일 = 거래대금 상위 100에 처음 기록된 날이 아니라, 그 상태가 끊김 없이 시작된 날
            if kind == s.NEAR:
                while i0 > 0 and status[i0 - 1] == "직전" and days[i0 - 1] > free_from:
                    i0 -= 1
            elif kind == s.NEAR2:
                while i0 > 0 and alive2[i0 - 1] and status[i0 - 1] not in ("정배열", "직전") and days[i0 - 1] > free_from:
                    i0 -= 1
                while status[i0] != "직전2":                # 눌림일(종가<5일선)로 시작하지 않게
                    i0 += 1
            ep = dict(code=code, name=name, market=market, sector=sector, start=iso(days[i0]), start_close=int(c[i0]),
                      logged=iso(d0))
            near_day = None
            result, j = "ongoing", len(days) - 1
            for k in range(i0 + 1, len(days)):
                if kind == s.SHORT and status[k] == "직전" and near_day is None:
                    near_day = k
                if status[k] == "정배열":
                    result, j = "success", k
                    break
                broke = (not alive2[k]) if kind == s.NEAR2 else dead[k]
                if broke:
                    result, j = "fail", k
                    break
            ep.update(result=result, end=iso(days[j]), days=j - i0, ret=pct(c[i0], c[j]), last_close=int(c[j]))
            if result == "success":
                a = min(j + AFTER, len(days) - 1)
                ep["after"] = pct(c[j], c[a]) if a > j else None
                ep["after_days"] = a - j
                h, live = hold_from(j, mach)
                ep["hold"], ep["hold_ongoing"] = h - j + 1, live
            if result == "fail":                         # 하락 뒤에 결국 올라갔는지
                later = {st_: next((iso(days[k]) for k in range(j + 1, len(days)) if status[k] == st_), None)
                         for st_ in ("직전", "정배열")}
                ep["later_near"], ep["later_full"] = later["직전"], later["정배열"]
            if kind == s.NEAR2:
                ep["lag"] = lags[i0]
            if kind in (s.NEAR, s.NEAR2):
                (near_eps if kind == s.NEAR else near2_eps).append(ep)
            else:
                ep["via_near"] = near_day is not None
                ep["near_date"] = iso(days[near_day]) if near_day is not None else None
                ep["near_days"] = near_day - i0 if near_day is not None else None
                ep["fail_stage"] = ("직전" if near_day is not None else "단기") if result == "fail" else None
                ep["bars_now"] = len(days)                # 200 미만이면 200일선 없음
                short_eps.append(ep)
            free_from = days[j] if result != "ongoing" else "99999999"

    runs = []
    for code, jd in sorted(full_dates.items()):
        if not charts.get(code):
            continue
        days, c, status, dead, mach, amt, _, _, _ = series(charts[code], end)
        name, market, sector = meta[code]
        for a, b, live in runs_of(days, c, status, mach):
            inside = {d: v for d, v in jd.items() if days[a] <= d <= days[b]}
            if not inside:
                continue                                  # 거래대금 상위 100에 정배열로 기록된 적 없는 구간
            stop = b if live else b + 1                   # 배열이 깨진 날 종가로 수익률
            runs.append(dict(
                code=code, name=name, market=market, sector=sector,
                entry=iso(days[a]), last=iso(days[b]), exit=None if live else iso(days[stop]),
                days=b - a + 1, ongoing=live, entry_close=int(c[a]),
                ret=pct(c[a], c[stop]), max_gain=pct(c[a], max(c[a:b + 1])),
                top_amount=max(inside.values()), top_amount_date=iso(max(inside, key=inside.get)),
                entry_amount=amt[a], logged=len(inside)))
    runs.sort(key=lambda r: r["entry"])

    def run_sum(rs):
        done = [r["days"] for r in rs if not r["ongoing"]]
        med = lambda xs: round(st.median(xs), 1) if xs else None
        avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else None
        return dict(
            total=len(rs), ended=len(done), ongoing=sum(r["ongoing"] for r in rs),
            days_median=med(done), days_avg=avg(done),
            ret_avg=avg([r["ret"] for r in rs if not r["ongoing"]]),
            ret_up=sum(1 for r in rs if not r["ongoing"] and r["ret"] > 0),
            max_gain_avg=avg([r["max_gain"] for r in rs]),
            buckets={k: sum(1 for x in done if lo <= x <= hi) for k, (lo, hi) in {
                "1~5일": (1, 5), "6~10일": (6, 10), "11~20일": (11, 20), "21~40일": (21, 40),
                "41~60일": (41, 60), "61~120일": (61, 120), "121일+": (121, 10 ** 6)}.items()})

    big = [r for r in runs if r["top_amount"] >= BIG]
    near_ok = [e for e in near_eps if e["result"] == "success"]
    near_hold = [e["hold"] for e in near_ok if not e["hold_ongoing"]]

    short_sum = summarize(short_eps)
    short_sum.update(
        reached_near=sum(1 for e in short_eps if e["via_near"]),
        near_then_success=sum(1 for e in short_eps if e["via_near"] and e["result"] == "success"),
        near_then_fail=sum(1 for e in short_eps if e["fail_stage"] == "직전"),
        fail_at_short=sum(1 for e in short_eps if e["fail_stage"] == "단기"),
        fail_later_near=sum(1 for e in short_eps if e["result"] == "fail" and e.get("later_near")),
        no_200=sum(1 for e in short_eps if e["result"] == "ongoing" and e["bars_now"] < 200),
        near_days_median=(round(st.median([e["near_days"] for e in short_eps if e["via_near"]]), 1)
                          if any(e["via_near"] for e in short_eps) else None),
    )
    def with_hold(eps):
        sm = summarize(eps)
        ok = [e for e in eps if e["result"] == "success"]
        hs = [e["hold"] for e in ok if not e["hold_ongoing"]]
        sm.update(hold_median=round(st.median(hs), 1) if hs else None,
                  hold_avg=round(sum(hs) / len(hs), 1) if hs else None,
                  hold_ongoing=sum(1 for e in ok if e["hold_ongoing"]))
        return sm

    near_summary = with_hold(near_eps)
    near2_summary = with_hold(near2_eps)
    near2_summary["by_lag"] = {}
    near2_summary["by_count"] = {}
    for e in near2_eps:
        e["lines"] = len(re.findall(r"\d+", e.get("lag") or ""))
        for key, val in (("by_lag", e.get("lag") or "-"), ("by_count", f"어긋난 선 {e['lines']}개")):
            b = near2_summary[key].setdefault(val, dict(total=0, success=0, fail=0, ongoing=0))
            b["total"] += 1; b[e["result"]] += 1
    out = dict(asof=iso(end), start=min(r["date"] for r in journal), after_days=AFTER, big_eok=BIG,
               runs=dict(summary=run_sum(runs), big_summary=run_sum(big), big=big[::-1]),
               near=dict(summary=near_summary, episodes=near_eps),
               near2=dict(summary=near2_summary, episodes=near2_eps),
               short=dict(summary=short_sum, episodes=short_eps))
    (s.DATA / "runs.json").write_text(json.dumps({"rows": runs}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (s.DATA / "transitions.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    for key, title in (("near", "정배열 직전 → 정배열"), ("near2", "정배열 직전(기타) → 정배열"), ("short", "단기 정배열 → 직전 → 정배열")):
        print(title, json.dumps(out[key]["summary"], ensure_ascii=False))
    print("정배열 유지 전체", json.dumps(out["runs"]["summary"], ensure_ascii=False))
    print(f"정배열 유지 {BIG}억+", json.dumps(out["runs"]["big_summary"], ensure_ascii=False))
    print("기술적 분류일 뿐 매수 추천이 아닙니다.")


if __name__ == "__main__":
    main()
