#!/usr/bin/env python3
"""가즈아!! — 코스피+코스닥 거래대금 상위 100 중 이평선 정배열 종목 검색

분류 (종가 기준 단순이동평균 5·20·60·100·200일):
  정배열        종가 > MA5 > MA20 > MA60 > MA100 > MA200
  정배열 직전   MA200만 빼면 정배열인데 MA200이 아직 MA100 위에 있음
  정배열 직전(기타)  종가>MA5, MA200은 맨 아래 제자리, MA5·20·60·100 중 1~2개만 제자리를 벗어남
                     (예: 60일선만 아래, 5·20일선이 아직 60일선 아래). 단 5·20일선이 '위'에 남은 경우(꺾이는 눌림)는 제외
  단기 정배열   상장 기간이 짧아 MA200이 없고 종가 > MA5 > MA20 > MA60 (> MA100, 있으면)
  추세 시작     정배열이 최근 10거래일 안에 처음 완성 + MA20·MA60이 5거래일 전보다 높음
그 외 종목은 저장하지 않는다.

제외: ETF·ETN, 스팩 (우선주는 포함)
데이터: 네이버 증권. 장 마감(15:31) 뒤에 돌리면 분봉 15:30 봉으로 정규장 종가·거래량을 쓴다
        (16:00 이후 네이버 현재가에는 시간외 단일가가 섞이기 때문).
결과: docs/data/journal.json, scans.json (같은 날짜는 교체, 새 날짜는 추가)

사용: python3 screener.py         오늘 (휴장일이면 HOLIDAY 출력 후 종료코드 3)
      python3 screener.py latest  최근 거래일 (자정 넘어 돌릴 때)
기술적 분류일 뿐 매수 추천이 아니다.
"""
import datetime as dt
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import time
import types
import urllib.request

ROOT = Path(__file__).resolve().parent

TOP_N = 100
MA_LIST = [5, 20, 60, 100, 200]
FRESH_DAYS = 10
SLOPE_DAYS = 5
BARS = 320                        # 200일선 + 여유
DATA = ROOT / "docs" / "data"


# ───────── 네이버 증권 요청 ─────────
KST = dt.timezone(dt.timedelta(hours=9))


def get(url, retries=3):
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "gazua-script/1.0 (python-urllib)"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read()
        except Exception:
            if i == retries - 1:
                raise
            time.sleep(1 + i)


def get_json(url):
    return json.loads(get(url))


def num(s):
    if s is None:
        return None
    s = str(s).replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def kr_sector_map():
    groups, page = [], 1
    while True:
        d = get_json(f"https://m.stock.naver.com/api/stocks/industry?page={page}&pageSize=100")
        groups += d["groups"]
        if page * 100 >= d["totalCount"]:
            break
        page += 1

    def members(g, retry=2):
        codes, p = [], 1
        while True:
            d = get_json(f"https://m.stock.naver.com/api/stocks/industry/{g['no']}?page={p}&pageSize=100")
            st = d.get("stocks", [])
            codes += [s["itemCode"] for s in st]
            if not st or p * 100 >= g["totalCount"]:
                break
            p += 1
        if len(codes) < g["totalCount"] and retry:  # 응답 누락 시 재시도
            time.sleep(1)
            return members(g, retry - 1)
        return g["name"], codes

    m = {}
    with ThreadPoolExecutor(8) as ex:
        for name, codes in ex.map(members, groups):
            for c in codes:
                m[c] = name
    return m


def fchart(symbol, count=10):
    xml = get(f"https://fchart.stock.naver.com/sise.nhn?symbol={symbol}&timeframe=day&count={count}&requestType=0").decode("euc-kr", "replace")
    rows = {}
    for item in re.findall(r'data="([^"]+)"', xml):
        d, o, h, l, c, v = item.split("|")
        rows[d] = dict(o=float(o), h=float(h), l=float(l), c=float(c), v=float(v))
    return rows


m = types.SimpleNamespace(KST=KST, get=get, get_json=get_json, num=num, kr_sector_map=kr_sector_map, fchart=fchart)


def listing():
    out = []
    for mk in ("KOSPI", "KOSDAQ"):
        page = 1
        while True:
            d = m.get_json(f"https://m.stock.naver.com/api/stocks/marketValue/{mk}?page={page}&pageSize=100")
            st = d.get("stocks", [])
            if not st:
                break
            for s in st:
                s["market"] = mk
            out += st
            if page * 100 >= d.get("totalCount", 0):
                break
            page += 1
    return out


def excluded(s):
    name = s["stockName"]
    if s.get("stockEndType") != "stock":
        return True                                   # ETF·ETN 등
    if "스팩" in name or "SPAC" in name.upper():
        return True
    return False


def regular(s, date):
    """정규장(15:30) 종가·거래량·거래대금(원). 실패하면 현재값."""
    close, vol = m.num(s["closePrice"]), m.num(s["accumulatedTradingVolume"]) or 0
    now_v, value = vol, (m.num(s["accumulatedTradingValue"]) or 0) * 1e6
    try:
        xml = m.get(f"https://fchart.stock.naver.com/sise.nhn?symbol={s['itemCode']}"
                    f"&timeframe=minute&count=500&requestType=0").decode("euc-kr", "replace")
        bars = [b.split("|") for b in re.findall(r'data="([^"]+)"', xml)]
        bars = [b for b in bars if b[0].startswith(date) and b[0] <= date + "1530" and b[4] != "null"]
        if bars:
            close, vol = float(bars[-1][4]), float(bars[-1][5])
            value = value * (vol / now_v if now_v else 1)
    except Exception:
        pass
    return close, vol, value


def sma(xs, n):
    return sum(xs[-n:]) / n if len(xs) >= n else None


def chain(vals):
    return all(a is not None and b is not None and a > b for a, b in zip(vals, vals[1:]))


def full_aligned(closes):
    mas = [sma(closes, n) for n in MA_LIST]
    return chain([closes[-1]] + mas)


NEAR = "정배열 직전"
NEAR2 = "정배열 직전(기타)"
SHORT = "단기 정배열"


def classify(c, m):
    """(상태, 어긋난 선 설명) — 해당 없음이면 (None, None). m: {5:..,20:..,60:..,100:..,200:..}"""
    if m[200] is not None:
        full = [c, m[5], m[20], m[60], m[100], m[200]]
        if chain(full):
            return "정배열", None
        if chain(full[:5]) and m[200] > m[100]:
            return NEAR, "200일선 위"
        # 정배열 직전(기타): 종가>5일선이고 200일선은 맨 아래 제자리, 5·20·60·100일선 중 1~2개만 제자리를 벗어남
        if c <= m[5]:
            return None, None
        lv = level(c, m)
        if not lv:
            return None, None
        return NEAR2, lag_text(c, m, lv)
    short = [c, m[5], m[20], m[60]] + ([m[100]] if m[100] else [])
    return (SHORT, None) if chain(short) else (None, None)


def level(c, m, any_side=False):
    """200일선은 제자리(맨 아래)에 두고, 5·20·60·100 중 몇 개를 빼야 종가>나머지 이평선 순서가 되는지.
    1~2개면 그 빼야 하는 선들(튜플), 0개(정배열)·3개 이상·200일선 이탈이면 None"""
    from itertools import combinations
    if m[200] is None:
        return None
    for k in (1, 2):
        for drop in combinations((5, 20, 60, 100), k):
            if not chain([c] + [m[n] for n in (5, 20, 60, 100) if n not in drop] + [m[200]]):
                continue
            # 5·20일선이 제자리보다 '위'에 남은 건 고점에서 꺾이는 눌림이라 제외 (아래에서 따라 올라오는 경우만)
            if not any_side and any(n in (5, 20) and side(c, m, drop, n) == "위" for n in drop):
                continue
            return drop
    return None


def side(c, m, drop, n):
    keep = [("c", c)] + [(k, m[k]) for k in (5, 20, 60, 100) if k not in drop]
    upper = [v for k, v in keep if k == "c" or k < n][-1]
    return "위" if m[n] > upper else "아래"


def lag_text(c, m, drop):
    """빠진 선이 제자리보다 위인지 아래인지: '60일선 아래', '5·20일선 아래', '20일선 위·60일선 아래'"""
    words = [(n, side(c, m, drop, n)) for n in drop]
    if len({w for _, w in words}) == 1:
        return "·".join(str(n) for n, _ in words) + f"일선 {words[0][1]}"
    return "·".join(f"{n}일선 {w}" for n, w in words)


def analyze(closes):
    mas = {n: sma(closes, n) for n in MA_LIST}
    status, lag = classify(closes[-1], mas)
    if not status:
        return None

    trend = False
    if status == "정배열" and len(closes) >= 200 + FRESH_DAYS + 1:
        past = [full_aligned(closes[:len(closes) - k]) for k in range(1, FRESH_DAYS + 1)]
        prev = closes[:-SLOPE_DAYS]
        trend = (not all(past)
                 and mas[20] > sma(prev, 20) and mas[60] > sma(prev, 60))
    return status, mas, trend, lag


def main():
    now = dt.datetime.now(m.KST)
    latest = max(m.fchart("KOSPI", 5))
    date = sys.argv[1] if len(sys.argv) > 1 else now.strftime("%Y%m%d")
    if date == "latest":
        date = latest
    if date != latest:
        if len(sys.argv) > 1:
            sys.exit(f"{date}: 최근 거래일({latest})만 계산할 수 있습니다")
        print("HOLIDAY", date)
        sys.exit(3)
    iso = f"{date[:4]}-{date[4:6]}-{date[6:]}"
    after_close = date < now.strftime("%Y%m%d") or now.time() >= dt.time(15, 31)

    stocks = [s for s in listing() if not excluded(s)]
    stocks.sort(key=lambda s: m.num(s["accumulatedTradingValue"]) or 0, reverse=True)
    cand = stocks[:TOP_N + 30]                         # 정규장 보정으로 순위가 바뀔 여유

    with ThreadPoolExecutor(12) as ex:
        reg = list(ex.map(lambda s: regular(s, date) if after_close else
                          (m.num(s["closePrice"]), m.num(s["accumulatedTradingVolume"]),
                           (m.num(s["accumulatedTradingValue"]) or 0) * 1e6), cand))
    ranked = sorted(zip(cand, reg), key=lambda x: x[1][2], reverse=True)[:TOP_N]

    def hist(item):
        s, (close, vol, value) = item
        try:
            ch = m.fchart(s["itemCode"], BARS)
        except Exception as e:
            print("  건너뜀", s["stockName"], e)
            return item, None
        days = sorted(ch)
        if not days or days[-1] != date:
            return item, None                         # 거래정지 등 오늘 시세 없음
        closes = [ch[d]["c"] for d in days]
        closes[-1] = close
        return item, closes

    with ThreadPoolExecutor(12) as ex:
        hists = list(ex.map(hist, ranked))

    old = json.loads((DATA / "journal.json").read_text(encoding="utf-8"))["rows"] if (DATA / "journal.json").exists() else []
    known = {r["code"]: r["sector"] for r in old if r.get("sector") and r["sector"] != "-"}
    sectors = m.kr_sector_map()

    rows, scanned = [], 0
    for rank, ((s, (close, vol, value)), closes) in enumerate(hists, 1):
        if not closes:
            continue
        scanned += 1
        res = analyze(closes)
        if not res:
            continue
        status, mas, trend, lag = res
        code = s["itemCode"]
        row = dict(date=iso, name=s["stockName"], code=code, market=s["market"],
                   sector=known.get(code) or sectors.get(code, "-"), status=status, rank=rank,
                   amount_eok=round(value / 1e8), amount_date=iso,
                   volume=int(vol), volume_date=iso, close=int(close), price_date=iso,
                   trend_start=trend, lag=lag)
        for n in MA_LIST:
            row[f"ma{n}"] = round(mas[n]) if mas[n] else None
        rows.append(row)

    order = {"정배열": 0, NEAR: 1, NEAR2: 2, SHORT: 3}
    rows.sort(key=lambda r: (order[r["status"]], -r["amount_eok"]))
    aligned = sum(r["status"] == "정배열" for r in rows)
    near = sum(r["status"] == "정배열 직전" for r in rows)
    short = sum(r["status"] == SHORT for r in rows)
    near2 = sum(r["status"] == NEAR2 for r in rows)
    note = ("네이버 증권 기준, 코스피+코스닥 거래대금 상위 100(ETF·ETN·스팩 제외, 우선주 포함), "
            f"이평선 5·20·60·100·200일{'' if after_close else ' · 장중 값'}")

    DATA.mkdir(parents=True, exist_ok=True)
    journal = [r for r in old if r["date"] != iso] + rows
    journal.sort(key=lambda r: r["date"])
    sp = DATA / "scans.json"
    scans = json.loads(sp.read_text(encoding="utf-8"))["rows"] if sp.exists() else []
    scans = [r for r in scans if r["date"] != iso] + [dict(date=iso, scanned=scanned, aligned=aligned,
                                                           near=near, near2=near2, short=short, note=note)]
    scans.sort(key=lambda r: r["date"])
    (DATA / "journal.json").write_text(json.dumps({"rows": journal}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sp.write_text(json.dumps({"rows": scans}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"{iso} 검사 {scanned} · 정배열 {aligned} · 직전 {near} · 직전(기타) {near2} · 단기 {short}")
    for r in rows:
        print(f"  [{r['status']}{' · ' + r['lag'] if r['lag'] and r['status'] == NEAR2 else ''}{' · 추세 시작' if r['trend_start'] else ''}] {r['name']}({r['code']}, {r['market']}) "
              f"{r['sector']} · 거래대금 {r['amount_eok']:,}억 · 거래량 {r['volume']:,}")
    print("기술적 분류일 뿐 매수 추천이 아닙니다.")


if __name__ == "__main__":
    main()
