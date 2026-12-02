#!/usr/bin/env python3
"""과거 날짜 채우기: 지정 기간의 거래일마다 거래대금 상위 100 정배열 검색 → docs/data/*.json

screener.py 와 같은 기준(ETF·ETN·스팩 제외, 우선주 포함, 5·20·60·100·200일선)이지만
과거 일봉에는 거래대금이 없어 (시+고+저+종)/4 × 거래량으로 추정해 순위를 매긴다.
현재 상장 종목 기준이라 그사이 상장폐지된 종목은 빠진다.

사용: python3 backfill.py 20261101 20261130     (이미 있는 날짜는 덮어쓰지 않음, --force 로 교체)
      python3 backfill.py 20250101 20261201 --only=정배열 직전(기타)   (기존 기록은 두고 그 구분 행만 추가)
기술적 분류일 뿐 매수 추천이 아니다.
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import screener as s  # noqa: E402

BARS = 800                        # 2025년 초부터 채울 때도 200일선이 나오도록


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    only = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--only=")), None)   # 이 상태 행만 추가/교체
    start, end = args[0], args[1]
    days = [d for d in sorted(s.fchart("KOSPI", 600)) if start <= d <= end]

    jp, sp = s.DATA / "journal.json", s.DATA / "scans.json"
    journal = json.loads(jp.read_text(encoding="utf-8"))["rows"]
    scans = json.loads(sp.read_text(encoding="utf-8"))["rows"]
    have = {r["date"] for r in scans}
    iso = lambda d: f"{d[:4]}-{d[4:6]}-{d[6:]}"
    days = [d for d in days if force or only or iso(d) not in have]
    if not days:
        print("채울 날짜 없음"); return
    print("대상 거래일:", ", ".join(days))

    stocks = [x for x in s.listing() if not s.excluded(x)]
    print(f"종목 {len(stocks)}개 일봉 받는 중...")

    def chart(x):
        try:
            return x, s.fchart(x["itemCode"], BARS)
        except Exception:
            return x, None

    with ThreadPoolExecutor(12) as ex:
        charts = [(x, c) for x, c in ex.map(chart, stocks) if c]

    known = {r["code"]: r["sector"] for r in journal if r.get("sector") and r["sector"] != "-"}
    sectors = s.kr_sector_map()
    order = {"정배열": 0, s.NEAR: 1, s.NEAR2: 2, s.SHORT: 3}

    for d in days:
        D = iso(d)
        day = []
        for x, c in charts:
            bar = c.get(d)
            if not bar or bar["v"] <= 0:
                continue
            value = (bar["o"] + bar["h"] + bar["l"] + bar["c"]) / 4 * bar["v"]
            day.append((value, x, c, bar))
        day.sort(key=lambda t: t[0], reverse=True)
        top = day[:s.TOP_N]
        rows = []
        for rank, (value, x, c, bar) in enumerate(top, 1):
            closes = [c[k]["c"] for k in sorted(c) if k <= d]
            res = s.analyze(closes)
            if not res:
                continue
            status, mas, trend, lag = res
            if only and status != only:
                continue
            code = x["itemCode"]
            row = dict(date=D, name=x["stockName"], code=code, market=x["market"],
                       sector=known.get(code) or sectors.get(code, "-"), status=status, rank=rank,
                       amount_eok=round(value / 1e8), amount_date=D, amount_estimated=True,
                       volume=int(bar["v"]), volume_date=D, close=int(bar["c"]), price_date=D,
                       trend_start=trend, lag=lag)
            for n in s.MA_LIST:
                row[f"ma{n}"] = round(mas[n]) if mas[n] else None
            rows.append(row)
        rows.sort(key=lambda r: (order[r["status"]], -r["amount_eok"]))
        cnt = {k: sum(r["status"] == k for r in rows) for k in order}
        old = next((r for r in scans if r["date"] == D), None)
        if only and old:                                   # 기존 기록은 그대로, 새 구분만 덧붙임
            journal = [r for r in journal if not (r["date"] == D and r["status"] == only)] + rows
            old["near2" if only == s.NEAR2 else only] = len(rows)
            print(f"{D} {only} {len(rows)} :", ", ".join(f"{r['name']}({r['lag']})" for r in rows))
            continue
        journal = [r for r in journal if r["date"] != D] + rows
        scans = [r for r in scans if r["date"] != D] + [dict(
            date=D, scanned=len(top), aligned=cnt["정배열"], near=cnt[s.NEAR], near2=cnt[s.NEAR2], short=cnt[s.SHORT],
            note="과거 일봉으로 채운 기록 · 거래대금은 (시+고+저+종)/4×거래량 추정, 코스피+코스닥 상위 100"
                 "(ETF·ETN·스팩 제외, 우선주 포함), 이평선 5·20·60·100·200일")]
        print(f"{D} 정배열 {cnt['정배열']} · 직전 {cnt[s.NEAR]} · 직전(기타) {cnt[s.NEAR2]} · 단기 {cnt[s.SHORT]} :",
              ", ".join(r["name"] for r in rows if r["status"] in ("정배열", s.NEAR)))

    journal.sort(key=lambda r: r["date"]); scans.sort(key=lambda r: r["date"])
    jp.write_text(json.dumps({"rows": journal}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sp.write_text(json.dumps({"rows": scans}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("기술적 분류일 뿐 매수 추천이 아닙니다.")


if __name__ == "__main__":
    main()
