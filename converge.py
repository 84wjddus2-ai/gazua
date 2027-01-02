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
    h = [chart[d]["h"] for d in days]
    lo = [chart[d]["l"] for d in days]
    ma = {n: roll(c, n) for n in s.MA_LIST}
    cv, vv = roll([a * b for a, b in zip(c, v)], 20), roll(v, 20)
    ma["vwma"] = [a / b if a is not None and b else None for a, b in zip(cv, vv)]
    spread = []
    for i in range(len(c)):
        ls = [ma[k][i] for k in LINES]
        spread.append(None if None in ls else (max(ls) - min(ls)) / c[i] * 100)
    amt = [(chart[d]["o"] + chart[d]["h"] + chart[d]["l"] + chart[d]["c"]) / 4 * chart[d]["v"] for d in days]
    return dict(days=days, c=c, o=o, h=h, l=lo, v=v, ma=ma, spread=spread, amt=amt)


def ichimoku(p, i):
    """일목균형표(9·26·52). 오늘 구름 = 26일 전에 계산한 선행스팬 A·B.
    pos: up(구름 위) · in(구름 안) · down(구름 아래). sy: 삼역호전(구름 위 + 전환선 > 기준선 + 후행스팬이 26일 전 주가 위).
    과거(2025~) 정배열 골든크로스: 구름 위 89%(20일 평균 +1.9%), 구름 안 8%(-0.6%), 삼역호전 37%(+3.5% · 오른 비율 49%)"""
    h, lo, c = p["h"], p["l"], p["c"]
    j = i - 26
    if j < 52:
        return None
    mid = lambda a, b: (max(h[a:b]) + min(lo[a:b])) / 2
    A = (mid(j - 8, j + 1) + mid(j - 25, j + 1)) / 2
    B = mid(j - 51, j + 1)
    top, bot = max(A, B), min(A, B)
    pos = "up" if c[i] > top else ("in" if c[i] >= bot else "down")
    sy = pos == "up" and mid(i - 8, i + 1) > mid(i - 25, i + 1) and c[i] > c[i - 26]
    return dict(pos=pos, sy=int(sy), top=round(top), bot=round(bot))


def long_state(ma, i, c):
    m = {n: ma[n][i] for n in s.MA_LIST}
    if m[200] is None:
        return "장기선 없음"
    if s.chain([m[60], m[100], m[200]]):
        return "장기 정배열(60>100>200)"
    if s.chain([m[200], m[100], m[60]]):
        return "장기 역배열(200>100>60)"
    return "장기선 혼조"


GC1, GC2 = 1000, 2000   # 별표 거래대금(억): ★ 1,000억+ / ★★ 2,000억+
HOT = 130               # 60일선 이격도(%) 이 이상이면 과열 🔥 (👑·🚀 대신)
TRAIL = 7               # 신호 뒤 고점 대비 -7% ⚠️ 조정 (상승추세 안의 조정)
STOP, DROP = 7, 10      # 🔴 비상(탈출, 신호 끝): 신호가 대비 -7% 또는 고점 대비 -10% 중 먼저
                        # 🟠 위기: 종가 < 20일선 (비중 조정, 다시 올라오면 해제)
WATCH = 20              # 신호 뒤 추적 거래일
GC = "골든크로스"
QUIET = "조용한 상승"
SURGE_ST = "거래량 급증"
DIA = "다이아몬드"      # 💎: 상승추세 중 박스권(이평선 수렴) → 거래량 10배 폭발 + 저항선 돌파 장대양봉
QLO = 10                # 🌱 조용한 상승: 거래대금 10억~1,000억 + 🚀 조건(정배열 + 진짜 골든크로스 + 과열 아님)


def find_signals(P, kdays):
    """골든크로스 구간(5일선 > 20일선)마다 첫 신호 하나.
    구간 안에서 처음으로 [거래대금 1,000억+ & 캔들 몸통(시가·종가 중 낮은 값)이 5·20일선 위]인 날.
    골든크로스 당일이면 lag=0, 며칠 뒤에 처음 조건을 맞추면 ⏩ 따라잡기(lag=n)."""
    kset, last = set(kdays), kdays[-1]
    out = []
    for code, (x, p) in P.items():
        ma, c, o, days, amt = p["ma"], p["c"], p["o"], p["days"], p["amt"]
        run, fired = None, False
        for i in range(1, len(days)):
            if days[i] > last:
                break
            a5, a20, b5, b20 = ma[5][i], ma[20][i], ma[5][i - 1], ma[20][i - 1]
            if None in (a5, a20, b5, b20):
                continue
            if b5 <= b20 and a5 > a20:
                run, fired = i, False
            elif a5 <= a20:
                run = None
                continue
            if run is None or fired or days[i] not in kset:
                continue
            A = amt[i] / 1e8
            if A < GC1 or min(o[i], c[i]) <= max(a5, a20):
                continue
            fired = True
            out.append(dict(code=code, x=x, p=p, i=i, amt=A, lag=i - run))
    return out


def find_quiet(P, kdays):
    """🌱 조용한 상승: 골든크로스 구간마다 처음으로 [거래대금 10억~1,000억 + 캔들 몸통이 5·20일선 위 + 🚀 조건]을 맞춘 날"""
    kset, last = set(kdays), kdays[-1]
    out = []
    for code, (x, p) in P.items():
        ma, c, o, days, amt = p["ma"], p["c"], p["o"], p["days"], p["amt"]
        run, fired = None, False
        for i in range(1, len(days)):
            if days[i] > last:
                break
            a5, a20, b5, b20 = ma[5][i], ma[20][i], ma[5][i - 1], ma[20][i - 1]
            if None in (a5, a20, b5, b20):
                continue
            if b5 <= b20 and a5 > a20:
                run, fired = i, False
            elif a5 <= a20:
                run = None
                continue
            if run is None or fired or days[i] not in kset:
                continue
            A = amt[i] / 1e8
            if not (QLO <= A < GC1) or min(o[i], c[i]) <= max(a5, a20):
                continue
            if grade(p, i)[0] != "rocket":
                continue
            fired = True
            out.append(dict(code=code, x=x, p=p, i=i, amt=A, lag=i - run, tier=0, quiet=True))
    return out


RE_ST, RE_DISP, RE_AMT = "정배열 복귀", 115, 100   # 🔁


def find_reentry(P, kdays):
    """🔁 정배열 복귀: 장기 정배열(60 > 100 > 200일선)은 그대로인데, 그날 5일선이 20일선을 다시 위로 뚫고
    종가가 5·20·60·100·200일선 모두 위, 60일선 이격도 115% 이하(과열 아님), 거래대금 100억 이상.
    눌렸던 상승 종목이 정배열을 다시 완성하기 전에 잡기 위한 신호 (예: 코스맥스 2026-11-16)."""
    kset, last = set(kdays), kdays[-1]
    out = []
    for code, (x, p) in P.items():
        ma, c, days, amt = p["ma"], p["c"], p["days"], p["amt"]
        for i in range(1, len(days)):
            if days[i] > last:
                break
            if days[i] not in kset or amt[i] < RE_AMT * 1e8:
                continue
            m = {n: ma[n][i] for n in s.MA_LIST}
            b5, b20 = ma[5][i - 1], ma[20][i - 1]
            if None in m.values() or None in (b5, b20):
                continue
            if not (b5 <= b20 and m[5] > m[20]):
                continue
            if not (m[60] > m[100] > m[200]) or c[i] <= max(m.values()) or c[i] / m[60] * 100 > RE_DISP:
                continue
            out.append(dict(code=code, x=x, p=p, i=i, amt=amt[i] / 1e8, lag=0, tier=0, mark="reentry"))
    return out


CAND_ST = "꾸준 상승 후보"   # 🌿


def find_cand(P, kdays):
    """🌿 꾸준 상승 후보(관심 목록): 그날 최근 60거래일 수익률이 전체 종목 상위 10%(상대강도) 이면서
    건강한 정배열(종가 > 5 > 20 > 60 > 100 > 200일선, 60일선 이격도 115% 이하, 20일선이 5거래일 전보다 높음),
    최근 20일 평균 거래대금 30억 이상. 신호처럼 하루만이 아니라 조건을 만족하는 날마다 목록에 오른다.
    과거(2025~): 5일 안 '꾸준한 상승(40일 +20%, 고점 대비 -12% 이내)' 시작 10.5% — 아무 날(3.9%)의 2.7배"""
    kset, last = set(kdays), kdays[-1]
    r60 = {}
    for code, (x, p) in P.items():
        c, days = p["c"], p["days"]
        for i in range(60, len(days)):
            if days[i] > last:
                break
            if days[i] in kset and c[i - 60] > 0:
                r60.setdefault(days[i], []).append(c[i] / c[i - 60])
    cut = {d: sorted(v)[int(len(v) * 0.9)] for d, v in r60.items() if len(v) > 50}
    out = []
    for code, (x, p) in P.items():
        ma, c, days, amt = p["ma"], p["c"], p["days"], p["amt"]
        for i in range(60, len(days)):
            if days[i] > last:
                break
            d = days[i]
            if d not in cut or c[i] / c[i - 60] < cut[d] or sum(amt[i - 19:i + 1]) / 20 < 30e8:
                continue
            m = [ma[n][i] for n in s.MA_LIST]
            if None in m or ma[20][i - 5] is None or not (c[i] > m[0] > m[1] > m[2] > m[3] > m[4]):
                continue
            if c[i] / m[2] * 100 > 115 or m[1] <= ma[20][i - 5]:
                continue
            out.append(dict(code=code, x=x, p=p, i=i, r60=round((c[i] / c[i - 60] - 1) * 100, 1)))
    return out


REST_ST = "쉬어가는 눌림"   # 💤 거래량 줄며 쉬는 상승 종목 (영상 '거래량 보는 법' ④)
TOP_ST = "고점 거래량"      # 🔺 한참 오른 뒤 거래량 폭발 (영상 ⑦, 경고)


def find_rest(P, kdays):
    """💤 쉬어가는 눌림: 장기 정배열(60>100>200), 60일선 이격도 115% 이하, 20일선 상승 중인 종목이
    최근 20일 고점 대비 -5~-15% 쉬는데(종가는 60일선 위) 최근 5일 평균 거래량이 평소(직전 20일 평균)의 0.7배 미만.
    '쉴 때 거래량이 줄면 쉬는 중, 늘면 떠나는 중'. 과거(2025~): 1,167건 20일 평균 +5.0% · 오른 비율 51%
    (거래량이 1.3배 넘게 늘어난 눌림은 +1.5% · 40%)"""
    kset, last = set(kdays), kdays[-1]
    out = []
    for code, (x, p) in P.items():
        ma, c, v, days, amt = p["ma"], p["c"], p["v"], p["days"], p["amt"]
        for i in range(25, len(days)):
            if days[i] > last:
                break
            if days[i] not in kset or amt[i] < 100e8:
                continue
            av = sum(v[i - 20:i]) / 20
            m = [ma[n][i] for n in s.MA_LIST]
            if not av or None in m or ma[20][i - 5] is None or not (m[2] > m[3] > m[4]):
                continue
            dd = (c[i] / max(c[i - 20:i + 1]) - 1) * 100
            pv = sum(v[i - 4:i + 1]) / 5 / av
            if -15 <= dd <= -5 and c[i] > m[2] and pv < 0.7 and c[i] / m[2] * 100 <= 115 and m[1] > ma[20][i - 5]:
                out.append(dict(code=code, x=x, p=p, i=i, flag=dict(rest=1, pv=round(pv, 2), dd=round(dd, 1))))
    return out


BAND_ST = "밴드 눌림 재출발"   # 📐 정배열 종목이 20일 밴드(고가·저가 평균) 안으로 눌렸다가 밴드 위로 마감


def find_band(P, kdays):
    """📐 밴드 눌림 재출발 (영상 '듀얼 이평 밴드' + 앱 정배열): 정배열(종가>5>20>60>100>200), 60일선 이격도 115% 이하,
    200일선이 10일 전보다 높음. 직전 3일 중 종가가 밴드 위선(20일 고가 평균) 이하이고 저가가 20일선까지 눌린 날이 있었는데
    오늘 종가가 밴드 위선 위로 마감. 손절가 = max(밴드 아래선(20일 저가 평균), 종가 −7%). 20일 평균 거래대금 30억 이상, 5일 안 중복 제외.
    과거(2025~2026): 1,418건 20일 평균 +4.3% · 오른 비율 51% / 손절 규칙 매매 +2.7%, 최악 −17%"""
    kset, last = set(kdays), kdays[-1]
    out = []
    def sma(a, n):
        r, t = [None] * len(a), 0
        for j, x in enumerate(a):
            t += x
            if j >= n: t -= a[j - n]
            if j >= n - 1: r[j] = t / n
        return r
    for code, (x, p) in P.items():
        ma, c, days, amt = p["ma"], p["c"], p["days"], p["amt"]
        if len(c) < 220:
            continue
        bh, bl = sma(p["h"], 20), sma(p["l"], 20)
        lastk = -99
        for i in range(210, len(days)):
            if days[i] > last:
                break
            if days[i] not in kset or sum(amt[i - 19:i + 1]) / 20 < 30e8:
                continue
            m = [ma[n][i] for n in s.MA_LIST]
            if None in m or ma[200][i - 10] is None or not (c[i] > m[0] > m[1] > m[2] > m[3] > m[4]):
                continue
            if c[i] / m[2] * 100 > 115 or m[4] <= ma[200][i - 10] or c[i] <= bh[i]:
                continue
            if not any(c[k] <= bh[k] and p["l"][k] <= ma[20][k] for k in range(i - 3, i)) or i - lastk <= 5:
                continue
            lastk = i
            out.append(dict(code=code, x=x, p=p, i=i, flag=dict(band=1, bstop=round(max(bl[i], c[i] * 0.93)))))
    return out


SCORE_ST = "상승 조건 상위"   # 🏆 7가지 상승 조건 중 6개 이상
SCORE_NAMES = ["정배열", "과열 아님", "20일선 상승", "일목 삼역호전", "최근 60일 상위 20% 강세", "거래량 경고 없음", "최근 5일 골든크로스"]


def rs_cut(P, kdays, q=0.8):
    """날짜별 최근 60거래일 수익률 상위 (1-q) 기준값"""
    kset, r60 = set(kdays), {}
    for code, (x, p) in P.items():
        c, days = p["c"], p["days"]
        for i in range(60, len(days)):
            if days[i] in kset and c[i - 60] > 0:
                r60.setdefault(days[i], []).append(c[i] / c[i - 60])
    return {d: sorted(v)[int(len(v) * q)] for d, v in r60.items() if len(v) > 50}


def score_at(p, i, cut):
    """상승 조건 7가지 점검(과거 2025~: 6개 20일 평균 +5.0% · 51%, 7개 +7.4% · 57%, 4개 이하 -0.5% 안팎).
    반환 (점수, '1011011' 비트열) — 조건 순서는 SCORE_NAMES"""
    c, o, v, ma = p["c"], p["o"], p["v"], p["ma"]
    if i < 80 or cut is None:
        return None
    m = [ma[n][i] for n in s.MA_LIST]
    if None in m or ma[20][i - 5] is None or ma[5][i - 5] is None:
        return None
    ic = ichimoku(p, i)
    av = sum(v[i - 20:i]) / 20 or 1
    rr = (c[i] / c[i - 60] - 1) * 100 if c[i - 60] else 0
    dd = (c[i] / max(c[i - 20:i + 1]) - 1) * 100
    p5 = sum(v[i - 4:i + 1]) / 5 / av
    bad_vol = (v[i] / av >= 3 and c[i] > o[i] and rr >= 60) or (-15 <= dd <= -5 and p5 > 1.3)
    gc5 = any(ma[5][k] > ma[20][k] and ma[5][k - 1] <= ma[20][k - 1] for k in range(i - 4, i + 1) if ma[5][k - 1] and ma[20][k - 1])
    cs = [c[i] > m[0] > m[1] > m[2] > m[3] > m[4], c[i] / m[2] * 100 <= 115, m[1] > ma[20][i - 5],
          bool(ic and ic["sy"]), c[i - 60] > 0 and c[i] / c[i - 60] >= cut, not bad_vol, gc5]
    return sum(cs), "".join("1" if x else "0" for x in cs)


def find_score(P, kdays, cut):
    kset, last = set(kdays), kdays[-1]
    out = []
    for code, (x, p) in P.items():
        days, amt = p["days"], p["amt"]
        for i in range(80, len(days)):
            if days[i] > last:
                break
            if days[i] not in kset or sum(amt[i - 19:i + 1]) / 20 < 30e8:
                continue
            sc = score_at(p, i, cut.get(days[i]))
            if sc and sc[0] >= 6:
                out.append(dict(code=code, x=x, p=p, i=i, flag=dict(sc=sc[0], ck=sc[1])))
    return out


BOT_ST = "바닥 후보"   # ⚓ 후보: 하락 중 한 번 깨고 망치형으로 복귀 + (거래량 폭발 또는 OBV 버팀)
BOK_ST = "저점 확인"   # ✅ 후보 저가를 지킨 채 직전 작은 고점 돌파 + 거래량·OBV 상승


def bottom_scan(p, kdays_set=None, last=None, start=80):
    """영상 '하락장 매매법'의 바닥 3단계를 숫자로.
    하락 중: 종가 < 60일선, 60일 고점 대비 -15% 이하, 거래대금 30억+.
    1단계(모양): 직전 8일 옆으로 기다(종가 범위 12% 이내) 그 저가를 한 번 깨고 다시 위로 마감 + 망치형(아래꼬리 ≥ 몸통, ≥ 하루 범위의 40%).
    2단계(거래량): 그날 거래량이 평소(직전 20일 평균)의 1.5배+.  3단계(OBV): 저가가 직전 저점(8~60일 전) 수준인데 OBV는 그때보다 높음.
    후보 = 1단계 + (2단계 또는 3단계). 확인 = 10거래일 안에 후보일 저가를 지키며 직전 8일 고점 위로 마감하고,
    그날 5일 평균 거래량 > 20일 평균(볼륨 오실레이터 0선 위) & OBV가 5일 전보다 높음.
    과거(2025~): 후보일에 사면 20일 평균 -0.6%, 확인일에 사면 +3.3% · 오른 비율 56%(하락 종목 아무 날 -1.0%),
    돌파했지만 거래량·OBV가 약하면 -5.3%."""
    c, o, h, lo, v, amt, days, ma = p["c"], p["o"], p["h"], p["l"], p["v"], p["amt"], p["days"], p["ma"]
    n = len(c)
    obv = [0] * n
    for i in range(1, n):
        obv[i] = obv[i - 1] + (v[i] if c[i] > c[i - 1] else -v[i] if c[i] < c[i - 1] else 0)
    cands, oks, prev = [], [], -99
    for i in range(start, n):
        if last and days[i] > last:
            break
        if (kdays_set and days[i] not in kdays_set) or amt[i] < 30e8 or ma[60][i] is None:
            continue
        if not (c[i] < ma[60][i] and c[i] / max(c[i - 60:i]) <= 0.85):
            continue
        rng, body, wick = h[i] - lo[i], abs(c[i] - o[i]), min(o[i], c[i]) - lo[i]
        hammer = rng > 0 and wick >= body and wick >= 0.4 * rng
        bc = c[i - 8:i]
        blo, bhi = min(lo[i - 8:i]), max(h[i - 8:i])
        spring = (max(bc) / min(bc) - 1) * 100 <= 12 and lo[i] < blo and c[i] >= blo * 0.99
        if not (spring and hammer) or i - prev < 10:
            continue
        av = sum(v[i - 20:i]) / 20
        vx = v[i] / av if av else 0
        pj = min(range(i - 60, i - 8), key=lambda k: lo[k])
        div = lo[i] <= lo[pj] * 1.02 and obv[i] > obv[pj]
        if not (vx >= 1.5 or div):
            continue
        prev = i
        cands.append(dict(i=i, flag=dict(bc=1, blow=round(lo[i]), bhi=round(bhi), bvx=round(vx, 1), bdiv=int(div))))
        for j in range(i + 1, min(i + 11, n)):
            if last and days[j] > last:
                break
            if lo[j] < lo[i]:
                break
            if c[j] > bhi:
                vo = sum(v[j - 4:j + 1]) / 5 > sum(v[j - 19:j + 1]) / 20
                ob = obv[j] > obv[j - 5]
                if vo and ob and (not kdays_set or days[j] in kdays_set):
                    oks.append(dict(i=j, flag=dict(bok=1, blow=round(lo[i]), bfrom=iso(days[i]))))
                break
    return cands, oks


def find_bottom(P, kdays):
    kset, last = set(kdays), kdays[-1]
    cs, ks = [], []
    for code, (x, p) in P.items():
        a, b = bottom_scan(p, kset, last)
        cs += [dict(code=code, x=x, p=p, **g) for g in a]
        ks += [dict(code=code, x=x, p=p, **g) for g in b]
    return cs, ks


def find_top(P, kdays):
    """🔺 고점 거래량(경고): 최근 60거래일 +60% 이상 오른 종목이 그날 평소(직전 20일 평균)의 3배 넘는 거래량으로 양봉.
    '한참 오른 뒤 터지면 줄일 자리'. 과거(2025~): 2,702건 20일 평균 -2.7% · 중앙값 -10.9% · 오른 비율 34%"""
    kset, last = set(kdays), kdays[-1]
    out = []
    for code, (x, p) in P.items():
        c, o, v, days, amt = p["c"], p["o"], p["v"], p["days"], p["amt"]
        for i in range(60, len(days)):
            if days[i] > last:
                break
            if days[i] not in kset or amt[i] < 100e8 or c[i] <= o[i] or c[i - 60] <= 0:
                continue
            av = sum(v[i - 20:i]) / 20
            r60 = (c[i] / c[i - 60] - 1) * 100
            if av and v[i] >= 3 * av and r60 >= 60:
                out.append(dict(code=code, x=x, p=p, i=i, flag=dict(topx=round(v[i] / av, 1), r60=round(r60, 1))))
    return out


FOLLOW_WAIT = 25   # 신호 뒤 이 거래일 안에 정배열이 안 되면 추적 끝


def follow_rows(sigs, kdays):
    """신호(★·🚀·🌱·🔁·💎)가 뜬 종목은 상위 100 밖으로 밀려도 정배열인 날을 계속 기록한다.
    신호 다음 날부터, 정배열이 된 뒤 이평선 배열이 깨지거나 종가가 20일선 아래로 내려오면 끝
    (종가만 5일선 아래인 눌림은 '눌림'으로 표시하고 계속). 25거래일 안에 정배열이 안 되면 끝.
    반환: {(날짜, 종목코드): (신호, 인덱스)}"""
    kset, last = set(kdays), kdays[-1]
    out = {}
    for g in sigs:
        p, i0 = g["p"], g["i"]
        ma, c, days = p["ma"], p["c"], p["days"]
        seen = False
        for i in range(i0 + 1, len(days)):
            if days[i] > last:
                break
            if days[i] not in kset:
                continue
            m = {n: ma[n][i] for n in s.MA_LIST}
            if None in m.values():
                break
            lines = m[5] > m[20] > m[60] > m[100] > m[200]
            if lines and c[i] > m[5]:                       # 정배열
                seen = True
                out.setdefault((iso(days[i]), g["code"]), (g, i, False))
            elif seen and lines and c[i] >= m[20]:          # 이평선 배열은 그대로, 종가만 5일선 아래(눌림) → 계속 추적
                out.setdefault((iso(days[i]), g["code"]), (g, i, True))
            elif seen or i - i0 > FOLLOW_WAIT:              # 20일선 아래로 내려오거나 배열이 깨지면 끝
                break
    return out


BOX, BOX_RNG, BOX_SPR, DVOL = 20, 20, 7, 10


def is_diamond(p, i):
    """💎 저항선 돌파 (상승추세 → 박스권 물량 소화 → 거래량 폭발 돌파)
    - 앞선 상승추세: 전날 60 > 100 > 200일선, 종가 > 200일선
    - 박스권: 직전 20일 종가 범위 20% 안, 전날 5·20·60일선이 7% 안에 수렴
    - 그날 종가가 박스 상단 저항선(직전 20일 고가 최고치)을 돌파
    - 거래량이 직전 10봉 평균의 10배 이상
    - 몸통이 시가 대비 5% 이상인 양봉, 윗꼬리가 몸통의 10% 이상
    - 거래대금 100억 이상"""
    ma, c, o, h, v = p["ma"], p["c"], p["o"], p["h"], p["v"]
    if i < BOX + 1 or p["amt"][i] < 100e8:
        return False
    m = {n: ma[n][i - 1] for n in s.MA_LIST}
    if None in m.values():
        return False
    if not (m[60] > m[100] > m[200] and c[i - 1] > m[200]):
        return False
    bc = c[i - BOX:i]
    sh = (m[5], m[20], m[60])
    if (max(bc) / min(bc) - 1) * 100 > BOX_RNG or (max(sh) / min(sh) - 1) * 100 > BOX_SPR:
        return False
    if c[i] <= max(h[i - BOX:i]):
        return False
    prev = v[i - 10:i]
    if min(prev) <= 0 or v[i] < DVOL * sum(prev) / 10:
        return False
    body = c[i] - o[i]
    return body > 0 and body / o[i] * 100 >= 5 and h[i] - c[i] >= 0.1 * body


def find_diamond(P, kdays):
    kset, last = set(kdays), kdays[-1]
    out = []
    for code, (x, p) in P.items():
        for i, d in enumerate(p["days"]):
            if d > last:
                break
            if d in kset and is_diamond(p, i):
                v = p["v"]
                out.append(dict(code=code, x=x, p=p, i=i, amt=p["amt"][i] / 1e8, lag=0, tier=0, mark="diamond",
                                vx=round(v[i] / (sum(v[i - 10:i]) / 10)), res=int(max(p["h"][i - BOX:i]))))
    return out


SURGE, SURGE_AMT, SURGE_TOP = 2, 100, 12   # 📢 거래량 급증: 직전 10일 평균 거래량의 2배+, 거래대금 100억+, 시장별 배수 상위 12


def find_surge(P, kdays):
    """📢 날짜·시장별로 '직전 10일 평균 대비 거래량 배수'가 큰 종목 (거래대금 100억 이상, 2배 이상)"""
    kset, last = set(kdays), kdays[-1]
    cand = {}
    for code, (x, p) in P.items():
        v, c, amt = p["v"], p["c"], p["amt"]
        for i, d in enumerate(p["days"]):
            if d > last:
                break
            if d not in kset or i < 11 or amt[i] < SURGE_AMT * 1e8:
                continue
            prev = v[i - 10:i]
            if min(prev) <= 0:
                continue
            r = v[i] / (sum(prev) / 10)
            if r >= SURGE:
                cand.setdefault((d, x["market"]), []).append(dict(code=code, x=x, p=p, i=i, sx=round(r, 1),
                                                                   chg=round((c[i] / c[i - 1] - 1) * 100, 1)))
    out = []
    for k, g in cand.items():
        g.sort(key=lambda e: -e["sx"])
        for n, e in enumerate(g[:SURGE_TOP]):
            e["srank"] = n + 1
            out.append(e)
    return out


def grade(p, i):
    """🚀 로켓: 진짜 골든크로스 + 정배열 + 과열 아님 / 👑 왕관: 진짜 골든크로스(정배열 아님) / 🔥 과열: 60일선 이격도 130%+
    진짜 골든크로스 = 20일선이 5거래일 전보다 높음 + 거래량 5일 평균 > 20일 평균 + 20일선 > 60일선"""
    ma, c, v = p["ma"], p["c"], p["v"]
    a20, m60 = ma[20][i], ma[60][i]
    m20_5 = ma[20][i - 5] if i >= 5 else None
    vol5 = sum(v[i - 4:i + 1]) / 5 if i >= 4 else None
    vol20 = sum(v[i - 19:i + 1]) / 20 if i >= 19 else None
    crown = None not in (m20_5, vol5, vol20, m60) and a20 > m20_5 and vol5 > vol20 and a20 > m60
    disp = c[i] / m60 * 100 if m60 else None
    full = s.classify(c[i], {n: ma[n][i] for n in s.MA_LIST})[0] == "정배열"
    mark = "hot" if disp is not None and disp >= HOT else "rocket" if crown and full else "crown" if crown else None
    return mark, (round(disp, 1) if disp else None), full, bool(crown)


def level(p, k):
    """그날 위치: 1 = 종가 < 20일선(🟠 위기), 0 = 그 위"""
    ma, c = p["ma"], p["c"]
    return 1 if ma[20][k] is not None and c[k] < ma[20][k] else 0


def follow(p, i, last):
    """신호 뒤 20거래일: ⚠️ 조정(고점 -7%)·🟠 위기(20일선 이탈)·🔴 비상(신호가 -7% 또는 고점 -10%) 첫날,
    5일선이 20일선 위에 머문 기간(상승추세), 고점까지 수익률"""
    ma, c = p["ma"], p["c"]
    peak, corr, crisis, emerg = c[i], None, None, None
    for k in range(i + 1, min(i + WATCH, last) + 1):
        peak = max(peak, c[k])
        if corr is None and c[k] <= peak * (1 - TRAIL / 100):
            corr = k
        if crisis is None and level(p, k):
            crisis = k
        if c[k] <= c[i] * (1 - STOP / 100) or c[k] <= peak * (1 - DROP / 100):
            emerg = k
            break
    k = i
    while k + 1 <= last and ma[5][k + 1] is not None and ma[5][k + 1] > ma[20][k + 1]:
        k += 1
    seg = c[i:k + 1]
    pk = max(seg)
    return dict(corr=corr, crisis=crisis, emerg=emerg, trend_end=k, broke=k < last, peak=pct(c[i], pk), peak_days=seg.index(pk))


def patch_gcross(P, kdays, sectors, known):
    """신호를 앱용 월별 파일(j/YYYY-MM.json)·날짜 요약(days.json)에 표시하고, 신호 뒤 경로(gcsig.json)를 쓴다.
    analysis.py 의 publish() 다음에 돌아야 한다(매일 순서: screener → analysis → converge)."""
    sigs = find_signals(P, kdays)
    quiet = find_quiet(P, kdays)
    dia = find_diamond(P, kdays)
    reent = find_reentry(P, kdays)
    cby_month, cd_count = {}, {}
    for g in find_cand(P, kdays):
        cby_month.setdefault(g["p"]["days"][g["i"]][:6], []).append(g)
    lby_month, rest_count, top_count, bc_count, bk_count, sc_count, band_count = {}, {}, {}, {}, {}, {}, {}
    bcs, bks = find_bottom(P, kdays)
    cut80 = rs_cut(P, kdays)
    scs = find_score(P, kdays, cut80)
    bok_at = {}                                  # 종목별 저점 확인 날짜 인덱스 (뒤이은 상승 신호 표시용)
    for g in bks:
        bok_at.setdefault(g["code"], []).append((g["i"], g["flag"]["blow"]))
    for st_, cnt_, gs_ in ((BAND_ST, band_count, find_band(P, kdays)), (REST_ST, rest_count, find_rest(P, kdays)), (TOP_ST, top_count, find_top(P, kdays)),
                           (BOT_ST, bc_count, bcs), (BOK_ST, bk_count, bks), (SCORE_ST, sc_count, scs)):
        for g in gs_:
            lby_month.setdefault(g["p"]["days"][g["i"]][:6], []).append((st_, cnt_, g))
    rby_month, re_count = {}, {}
    for g in reent:
        rby_month.setdefault(g["p"]["days"][g["i"]][:6], []).append(g)
    fol = follow_rows(sigs + quiet + dia + reent, kdays)
    fby_month = {}
    for (D, code), v in fol.items():
        fby_month.setdefault(D[:4] + D[5:7], []).append((D, code, v))
    sby_month = {}
    for g in find_surge(P, kdays):
        sby_month.setdefault(g["p"]["days"][g["i"]][:6], []).append(g)
    dby_month, dm_count = {}, {}
    for g in dia:
        dby_month.setdefault(g["p"]["days"][g["i"]][:6], []).append(g)
    qby_month, qt_count = {}, {}
    for g in quiet:
        qby_month.setdefault(g["p"]["days"][g["i"]][:6], []).append(g)
    kpos = {d: n for n, d in enumerate(kdays)}
    jd = s.DATA / "j"
    by_month = {}
    for g in sigs:
        by_month.setdefault(g["p"]["days"][g["i"]][:6], []).append(g)
    gc_count, rk_count = {}, {}
    for ym in sorted({d[:6] for d in kdays}):
        f = jd / f"{ym[:4]}-{ym[4:]}.json"
        rows = json.loads(f.read_text(encoding="utf-8"))["rows"] if f.exists() else []
        rows = [r for r in rows if r["status"] not in (GC, QUIET, DIA, SURGE_ST, RE_ST, CAND_ST, REST_ST, TOP_ST, BOT_ST, BOK_ST, SCORE_ST, BAND_ST) and not r.get("follow")]
        for r in rows:
            for k in ("gc", "crown", "rocket", "mark", "gclag", "disp", "quiet", "qlag", "dia", "vx", "res", "sx", "srank", "schg", "re", "cand", "r60", "rest", "pv", "dd", "band", "bstop", "topx", "bc", "blow", "bhi", "bvx", "bdiv", "bok", "bfrom", "sc", "ck"):
                r.pop(k, None)
        by = {}
        for r in rows:
            by.setdefault((r["date"], r["code"]), []).append(r)
        for g in by_month.get(ym, []):
            x, p, i = g["x"], g["p"], g["i"]
            D = iso(p["days"][i])
            have = by.get((D, g["code"]))
            real = max((r["amount_eok"] for r in have or [] if not r.get("amount_estimated")), default=None)
            A = real or g["amt"]
            if A < GC1:
                continue
            g["tier"] = 2 if A >= GC2 else 1
            g["mark"], g["disp"], g["full"], g["crown"] = grade(p, i)
            info = dict(gc=g["tier"], mark=g["mark"], gclag=g["lag"], disp=g["disp"],
                        crown=g["mark"] == "crown", rocket=g["mark"] == "rocket")
            gc_count[D] = gc_count.get(D, 0) + 1
            if g["mark"] == "rocket":
                rk_count[D] = rk_count.get(D, 0) + 1
            if have:
                for r in have:
                    r.update(info)
                continue
            row = dict(date=D, name=x["stockName"], code=g["code"], market=x["market"],
                       sector=known.get(g["code"]) or sectors.get(g["code"], "-"), status=GC, rank=None,
                       amount_eok=round(g["amt"]), amount_date=D, amount_estimated=True,
                       volume=int(p["v"][i]), volume_date=D, close=int(p["c"][i]), price_date=D, trend_start=False, **info)
            for n in s.MA_LIST:
                v = p["ma"][n][i]
                row[f"ma{n}"] = round(v) if v is not None else None
            rows.append(row)
        for g in qby_month.get(ym, []):
            x, p, i = g["x"], g["p"], g["i"]
            D = iso(p["days"][i])
            g["mark"], g["disp"], g["full"], g["crown"] = "quiet", *grade(p, i)[1:]
            qt_count[D] = qt_count.get(D, 0) + 1
            have = by.get((D, g["code"]))
            if have:
                for r in have:
                    r.update(quiet=1, qlag=g["lag"])
                continue
            row = dict(date=D, name=x["stockName"], code=g["code"], market=x["market"],
                       sector=known.get(g["code"]) or sectors.get(g["code"], "-"), status=QUIET, rank=None,
                       amount_eok=round(g["amt"]), amount_date=D, amount_estimated=True,
                       volume=int(p["v"][i]), volume_date=D, close=int(p["c"][i]), price_date=D, trend_start=False,
                       quiet=1, qlag=g["lag"])
            for n in s.MA_LIST:
                v = p["ma"][n][i]
                row[f"ma{n}"] = round(v) if v is not None else None
            rows.append(row)
        for g in dby_month.get(ym, []):
            x, p, i = g["x"], g["p"], g["i"]
            D = iso(p["days"][i])
            g["disp"], g["full"], g["crown"] = grade(p, i)[1:]
            dm_count[D] = dm_count.get(D, 0) + 1
            have = by.get((D, g["code"]))
            if have:
                for r in have:
                    r.update(dia=1, vx=g["vx"], res=g["res"])
                continue
            row = dict(date=D, name=x["stockName"], code=g["code"], market=x["market"],
                       sector=known.get(g["code"]) or sectors.get(g["code"], "-"), status=DIA, rank=None,
                       amount_eok=round(g["amt"]), amount_date=D, amount_estimated=True,
                       volume=int(p["v"][i]), volume_date=D, close=int(p["c"][i]), price_date=D, trend_start=False,
                       dia=1, vx=g["vx"], res=g["res"])
            for n in s.MA_LIST:
                v = p["ma"][n][i]
                row[f"ma{n}"] = round(v) if v is not None else None
            rows.append(row)
        for g in rby_month.get(ym, []):
            x, p, i = g["x"], g["p"], g["i"]
            D = iso(p["days"][i])
            g["disp"], g["full"], g["crown"] = grade(p, i)[1:]
            re_count[D] = re_count.get(D, 0) + 1
            have = by.get((D, g["code"]))
            if have:
                for r in have:
                    r["re"] = 1
                continue
            row = dict(date=D, name=x["stockName"], code=g["code"], market=x["market"],
                       sector=known.get(g["code"]) or sectors.get(g["code"], "-"), status=RE_ST, rank=None,
                       amount_eok=round(g["amt"]), amount_date=D, amount_estimated=True,
                       volume=int(p["v"][i]), volume_date=D, close=int(p["c"][i]), price_date=D, trend_start=False, re=1)
            for n in s.MA_LIST:
                v = p["ma"][n][i]
                row[f"ma{n}"] = round(v) if v is not None else None
            rows.append(row)
            by.setdefault((D, g["code"]), []).append(row)
        have_full = {(r["date"], r["code"]) for r in rows if r["status"] == "정배열"}
        for D, code, (g, i, dip) in fby_month.get(ym, []):
            if (D, code) in have_full:
                continue
            x, p = g["x"], g["p"]
            row = dict(date=D, name=x["stockName"], code=code, market=x["market"],
                       sector=known.get(code) or sectors.get(code, "-"), status="정배열", rank=None,
                       amount_eok=round(p["amt"][i] / 1e8), amount_date=D, amount_estimated=True,
                       volume=int(p["v"][i]), volume_date=D, close=int(p["c"][i]), price_date=D, trend_start=False,
                       tracked=True, follow=1, **({"lag": "눌림(종가<5일선)"} if dip else {}))
            for n in s.MA_LIST:
                v = p["ma"][n][i]
                row[f"ma{n}"] = round(v) if v is not None else None
            rows.append(row)
        by = {}
        for r in rows:
            by.setdefault((r["date"], r["code"]), []).append(r)
        for g in cby_month.get(ym, []):                 # 🌿 꾸준 상승 후보
            x, p, i = g["x"], g["p"], g["i"]
            D = iso(p["days"][i])
            cd_count[D] = cd_count.get(D, 0) + 1
            have = by.get((D, g["code"]))
            if have:
                for r in have:
                    r.update(cand=1, r60=g["r60"])
                continue
            row = dict(date=D, name=x["stockName"], code=g["code"], market=x["market"],
                       sector=known.get(g["code"]) or sectors.get(g["code"], "-"), status=CAND_ST, rank=None,
                       amount_eok=round(p["amt"][i] / 1e8), amount_date=D, amount_estimated=True,
                       volume=int(p["v"][i]), volume_date=D, close=int(p["c"][i]), price_date=D, trend_start=False,
                       cand=1, r60=g["r60"])
            for n in s.MA_LIST:
                v = p["ma"][n][i]
                row[f"ma{n}"] = round(v) if v is not None else None
            rows.append(row)
        by = {}                                  # 위에서 새로 넣은 신호 행까지 포함해 다시 묶음(중복 행 방지)
        for r in rows:
            by.setdefault((r["date"], r["code"]), []).append(r)
        for st_, cnt_, g in lby_month.get(ym, []):      # 💤 쉬어가는 눌림 · 🔺 고점 거래량
            x, p, i = g["x"], g["p"], g["i"]
            D = iso(p["days"][i])
            cnt_[D] = cnt_.get(D, 0) + 1
            have = by.get((D, g["code"]))
            if have:
                for r in have:
                    r.update(g["flag"])
                continue
            row = dict(date=D, name=x["stockName"], code=g["code"], market=x["market"],
                       sector=known.get(g["code"]) or sectors.get(g["code"], "-"), status=st_, rank=None,
                       amount_eok=round(p["amt"][i] / 1e8), amount_date=D, amount_estimated=True,
                       volume=int(p["v"][i]), volume_date=D, close=int(p["c"][i]), price_date=D, trend_start=False,
                       **g["flag"])
            for n in s.MA_LIST:
                v = p["ma"][n][i]
                row[f"ma{n}"] = round(v) if v is not None else None
            rows.append(row)
            by.setdefault((D, g["code"]), []).append(row)
        by = {}
        for r in rows:
            by.setdefault((r["date"], r["code"]), []).append(r)
        for g in sby_month.get(ym, []):
            x, p, i = g["x"], g["p"], g["i"]
            D = iso(p["days"][i])
            info = dict(sx=g["sx"], srank=g["srank"], schg=g["chg"])
            have = by.get((D, g["code"]))
            if have:
                for r in have:
                    r.update(info)
                continue
            row = dict(date=D, name=x["stockName"], code=g["code"], market=x["market"],
                       sector=known.get(g["code"]) or sectors.get(g["code"], "-"), status=SURGE_ST, rank=None,
                       amount_eok=round(p["amt"][i] / 1e8), amount_date=D, amount_estimated=True,
                       volume=int(p["v"][i]), volume_date=D, close=int(p["c"][i]), price_date=D, trend_start=False, **info)
            for n in s.MA_LIST:
                v = p["ma"][n][i]
                row[f"ma{n}"] = round(v) if v is not None else None
            rows.append(row)
            by.setdefault((D, g["code"]), []).append(row)
        for r in rows:                         # 신호·관심 목록 행에 일목균형표 위치
            r.pop("ichi", None); r.pop("sy", None)
            if r.get("gc") or r.get("quiet") or r.get("re") or r.get("rest") or r.get("band") or r.get("cand") or r.get("dia") or r.get("bok") or r.get("sc"):
                pp = P.get(r["code"])
                k = pp and pp[1].get("_idx", {}).get(r["date"].replace("-", ""))
                ic = ichimoku(pp[1], k) if k is not None and pp else None
                if ic:
                    r["ichi"], r["sy"] = ic["pos"], ic["sy"]
                if k is not None and "sc" not in r:
                    sc = score_at(pp[1], k, cut80.get(r["date"].replace("-", "")))
                    if sc:
                        r["sc"], r["ck"] = sc
                r.pop("abok", None); r.pop("ablow", None)
                if k is not None and not r.get("bok") and (r.get("gc") or r.get("quiet") or r.get("re") or r.get("dia")):
                    prev = [b for b in bok_at.get(r["code"], []) if 0 < k - b[0] <= 60]
                    if prev:                     # 저점 확인 뒤 60거래일 안에 뜬 상승 신호: 바닥이 맞았다는 확인
                        r["abok"], r["ablow"] = iso(pp[1]["days"][prev[-1][0]]), prev[-1][1]
        f.write_text(json.dumps({"rows": rows}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sigs = [g for g in sigs if "tier" in g] + quiet + dia
    same = {(g["code"], g["i"]) for g in sigs}
    sigs += [g for g in reent if (g["code"], g["i"]) not in same]   # 같은 날 다른 신호가 있으면 🔁는 진행 추적에서 뺌(중복 방지)

    dp = s.DATA / "days.json"
    days = json.loads(dp.read_text(encoding="utf-8"))["rows"]
    have_days = {x["d"] for x in days}
    for x in days:
        x["gc"], x["rk"], x["qt"], x["dm"], x["re"], x["cd"] = gc_count.get(x["d"], 0), rk_count.get(x["d"], 0), qt_count.get(x["d"], 0), dm_count.get(x["d"], 0), re_count.get(x["d"], 0), cd_count.get(x["d"], 0)
        x["rs"], x["tp"], x["bd"] = rest_count.get(x["d"], 0), top_count.get(x["d"], 0), band_count.get(x["d"], 0)
        x["bc"], x["bk"], x["sc"] = bc_count.get(x["d"], 0), bk_count.get(x["d"], 0), sc_count.get(x["d"], 0)
    for D in sorted((set(gc_count) | set(qt_count) | set(dm_count)) - have_days):
        days.append(dict(d=D, scanned=None, al=0, nr=0, n2=0, sh=0, t=0, names=[], gc=gc_count.get(D, 0),
                         rk=rk_count.get(D, 0), qt=qt_count.get(D, 0), dm=dm_count.get(D, 0)))
    days.sort(key=lambda x: x["d"])
    dp.write_text(json.dumps({"rows": days}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # 앱 '진행 중인 신호'용: 신호 뒤 20거래일 종가 경로 (거래 정지일은 직전 종가)
    recent = []
    for g in sigs:
        p, i = g["p"], g["i"]
        d0 = kpos[p["days"][i]]
        f = follow(p, i, max(k for k, dd in enumerate(p["days"]) if dd <= kdays[-1]))
        em = kpos.get(p["days"][f["emerg"]]) - d0 - 1 if f["emerg"] is not None else None   # 비상 날 = path[em]
        path, lv, m20, prev, plv, pm = [], "", [], p["c"][i], "0", p["ma"][20][i]
        for j in range(d0 + 1, min(d0 + WATCH, len(kdays) - 1) + 1):
            k = p["_idx"].get(kdays[j])
            if k is not None:
                prev, plv, pm = p["c"][k], str(level(p, k)), p["ma"][20][k]
            path.append(int(prev))
            lv += plv
            m20.append(round(pm))
        x = g["x"]
        recent.append(dict(code=g["code"], name=x["stockName"], market=x["market"],
                           sector=known.get(g["code"]) or sectors.get(g["code"], "-"),
                           d=d0, tier=g["tier"], mark=g["mark"], lag=g["lag"], close=int(p["c"][i]), path=path, lv=lv, m20=m20, em=em,
                           **({"res": g["res"]} if "res" in g else {})))
    # 앱은 고른 달의 파일만 받는다: gs/YYYY-MM.json = 그 달 어느 날이라도 '진행 중'일 수 있는 신호(신호 날 ~ +20거래일)
    gd = s.DATA / "gs"
    gd.mkdir(exist_ok=True)
    meta = dict(days=[iso(d) for d in kdays], trail=TRAIL, stop=STOP, drop=DROP, watch=WATCH)
    for ym in sorted({d[:6] for d in kdays}):
        pos = [n for n, d in enumerate(kdays) if d[:6] == ym]
        lo, hi = pos[0], pos[-1]
        part = [g for g in recent if g["d"] <= hi and g["d"] + WATCH >= lo]
        (gd / f"{ym[:4]}-{ym[4:]}.json").write_text(json.dumps(dict(meta, sigs=part), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    old = s.DATA / "gcsig.json"
    if old.exists():
        old.unlink()
    last = kdays[-1]
    em = {"rocket": "🚀", "crown": "👑", "hot": "🔥", "diamond": "💎", "reentry": "🔁", None: ""}
    print(f"별표 신호 {len(sigs)}건 · {iso(last)}:",
          ", ".join(f"{em.get(g['mark'], '🌱')}{g['x']['stockName']}{'★★' if g['tier'] == 2 else '★' if g['tier'] else ''}{'⏩' if g['lag'] else ''}"
                    for g in sigs if g["p"]["days"][g["i"]] == last) or "없음")
    return sigs


def state_key(p, k):
    """보유 브리핑용 상태 키: 추세|20일선 위치|60일선 이격도|20일 고점 대비 하락
    추세 F=정배열, U=5일선>20일선, D=5일선<20일선 / 20일선 A=3% 넘게 위, N=0~3% 위, B=아래
    이격도 L<110, M 110~130, H≥130 / 20일 고점 대비 0:<3%, 1:3~7%, 2:7~12%, 3:12%+"""
    ma, c = p["ma"], p["c"]
    m = [ma[n][k] for n in s.MA_LIST]
    if None in m[:3] or k < 20:
        return None
    full = None not in m and c[k] > m[0] > m[1] > m[2] > m[3] > m[4]
    tr = "F" if full else "U" if m[0] > m[1] else "D"
    g = c[k] / m[1] - 1
    p20 = "A" if g > 0.03 else "N" if g >= 0 else "B"
    dsp = c[k] / m[2] * 100
    dp = "L" if dsp < 110 else "M" if dsp < 130 else "H"
    dd = 1 - c[k] / max(c[k - 19:k + 1])
    d = "0" if dd < 0.03 else "1" if dd < 0.07 else "2" if dd < 0.12 else "3"
    return f"{tr}|{p20}|{dp}|{d}"


def write_odds(P, kdays):
    """과거 전 종목(그날 거래대금 10억+)에서 같은 상태 키였던 날 뒤 20거래일 결과 → odds.json
    up20 = 20일 뒤 오른 비율, avg20/med20 = 20일 뒤 수익률, hit = +10%와 -7% 중 +10%에 먼저 닿은 비율(20일 안),
    miss = -7%에 먼저 닿은 비율, brk = 10일 안에 종가가 20일선 아래로 간 비율, nh = 20일 안에 20일 고점을 넘은 비율"""
    kset = set(kdays)
    acc = {}
    for code, (x, p) in P.items():
        c, ma, days, amt = p["c"], p["ma"], p["days"], p["amt"]
        n = len(c)
        for k in range(20, n - 20):
            if days[k] not in kset or amt[k] < 10e8:
                continue
            key = state_key(p, k)
            if not key:
                continue
            ck = c[k]
            r20 = c[k + 20] / ck - 1
            hit = miss = 0
            for j in range(k + 1, k + 21):
                if c[j] >= ck * 1.10:
                    hit = 1
                    break
                if c[j] <= ck * 0.93:
                    miss = 1
                    break
            brk = any(ma[20][j] is not None and c[j] < ma[20][j] for j in range(k + 1, k + 11))
            h20 = max(c[k - 19:k + 1])
            nh = any(c[j] > h20 for j in range(k + 1, k + 21))
            tr, p20, dp, dd = key.split("|")
            for kk in (key, f"{tr}|{p20}|{dp}|*", f"{tr}|{p20}|*|*"):
                a = acc.setdefault(kk, [0, 0, 0.0, [], 0, 0, 0, 0])
                a[0] += 1; a[1] += r20 > 0; a[2] += r20; a[3].append(r20)
                a[4] += hit; a[5] += miss; a[6] += brk; a[7] += nh
    out = {}
    for kk, (cnt, up, sm, lst, hit, miss, brk, nh) in acc.items():
        if cnt < 30:
            continue
        lst.sort()
        out[kk] = dict(n=cnt, up20=round(up / cnt * 100, 1), avg20=round(sm / cnt * 100, 1),
                       med20=round(lst[cnt // 2] * 100, 1), hit=round(hit / cnt * 100, 1), miss=round(miss / cnt * 100, 1),
                       brk=round(brk / cnt * 100, 1), nh=round(nh / cnt * 100, 1))
    (s.DATA / "odds.json").write_text(json.dumps(dict(asof=iso(kdays[-1]), start=iso(kdays[0]), table=out),
                                                 ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"보유 브리핑 통계표 {len(out)}칸")


def closes60(p, k):
    """최근 60거래일 종가(시장 날짜 _days 에 맞춤, 거래 없는 날은 직전 종가) — 보유 중 고점·비상 가격 계산용"""
    out, prev = [], None
    for d in NOW_DAYS:
        j = p["_idx"].get(d)
        if j is not None and j <= k:
            prev = int(p["c"][j])
        out.append(prev)
    return out


NOW_DAYS = []


def vol_read(p, k):
    """거래량 읽기(영상 '거래량 보는 법 8가지' 중 과거 데이터로 맞았던 것만 판정, 평소 = 직전 20거래일 평균).
    lv: bad(줄일 자리) · warn(주의) · good(쉬는 중) · info"""
    c, o, v, ma = p["c"], p["o"], p["v"], p["ma"]
    if k < 60:
        return None
    av = sum(v[k - 20:k]) / 20
    if not av:
        return None
    vx = v[k] / av
    p5 = sum(v[k - 4:k + 1]) / 5 / (sum(v[k - 24:k - 4]) / 20 or 1)
    r60 = (c[k] / c[k - 60] - 1) * 100 if c[k - 60] else 0
    body = (c[k] - o[k]) / o[k] * 100 if o[k] else 0
    dd = (c[k] / max(c[k - 20:k + 1]) - 1) * 100
    m60, m100, m200 = ma[60][k], ma[100][k], ma[200][k]
    longup = None not in (m60, m100, m200) and m60 > m100 > m200
    up = c[k] > o[k]
    if vx >= 3 and up and r60 >= 60:
        lv, t = "bad", f"60일 +{r60:.0f}% 오른 뒤 거래량 {vx:.1f}배 — 줄일 자리 신호(과거 20일 평균 -2.7%, 오른 비율 34%)"
    elif vx >= 3 and up and body < 2:
        lv, t = "warn", f"거래량 {vx:.1f}배인데 봉이 작음(+{body:.1f}%) — 위에서 파는 물량이 많다는 뜻(과거 20일 평균 -1.2%)"
    elif vx >= 3:
        lv, t = "info", f"거래량 {vx:.1f}배 폭발 — 폭발한 날이 단기 고점인 경우가 많았음. 다음 날 선 위 마감인지 확인"
    elif longup and -15 <= dd <= -5 and m60 and c[k] > m60 and p5 < 0.7:
        lv, t = "good", f"고점 대비 {dd:.0f}% 쉬는 중, 거래량 평소의 {p5:.1f}배로 줄어듦 — 파는 사람이 적은 '쉬는 중'(과거 20일 평균 +2.7%)"
    elif longup and -15 <= dd <= -5 and m60 and c[k] > m60 and p5 > 1.3:
        lv, t = "warn", f"고점 대비 {dd:.0f}% 내려오며 거래량 평소의 {p5:.1f}배로 늘어남 — '떠나는 중'일 수 있음(과거 20일 평균 +0.1%)"
    else:
        lv, t = "info", f"거래량 평소(20일 평균)의 {vx:.1f}배"
    return dict(lv=lv, t=t, vx=round(vx, 1))


def write_now(P, kdays, sectors, known, sigs):
    """종목을 누르면 보여 줄 '현재 상태' 스냅숏(now.json): 일지·신호에 나온 종목만"""
    journal = json.loads((s.DATA / "journal.json").read_text(encoding="utf-8"))["rows"]
    codes = set(P)          # 전 종목: 이미 보유 중인 종목도 내 종목에 넣고 매일 점검할 수 있게
    for ym in sorted({d[:6] for d in kdays[-20:]}):            # 📢 거래량 급증 종목도 누르면 현재 상태가 보이게
        f = s.DATA / "j" / f"{ym[:4]}-{ym[4:]}.json"
        if f.exists():
            codes |= {r["code"] for r in json.loads(f.read_text(encoding="utf-8"))["rows"] if r.get("sx") or r.get("cand") or r.get("follow") or r.get("rest") or r.get("topx") or r.get("bc") or r.get("bok") or r.get("sc")}
    last_sig = {}
    for g in sigs:
        d = g["p"]["days"][g["i"]]
        if d > last_sig.get(g["code"], ("",))[0]:
            last_sig[g["code"]] = (d, g.get("mark"), g.get("tier", 0), g["lag"])
    last_dia = {}                               # 💎 돌파 뒤 3일 관찰 브리핑용: 가장 최근 돌파일·저항선
    for g in sigs:
        d = g["p"]["days"][g["i"]]
        if g.get("mark") == "diamond" and d >= kdays[-60] and d > last_dia.get(g["code"], ("",))[0]:
            last_dia[g["code"]] = (d, g["res"])
    end = kdays[-1]
    cut_now = rs_cut(P, kdays[-1:]).get(end)
    NOW_DAYS[:] = kdays[-60:]
    out = {"_days": [iso(d) for d in NOW_DAYS]}
    for code in codes:
        if code not in P:
            continue
        x, p = P[code]
        days, c, ma, v = p["days"], p["c"], p["ma"], p["v"]
        ks = [k for k, d in enumerate(days) if d <= end]
        if len(ks) < 2:
            continue
        k = ks[-1]
        m = {n: ma[n][k] for n in s.MA_LIST}
        st_, lag = s.classify(c[k], m)
        j = k                                   # 5일선·20일선 관계가 시작된 날
        up = ma[5][k] is not None and ma[20][k] is not None and ma[5][k] > ma[20][k]
        while j > 0 and ma[5][j - 1] is not None and ma[20][j - 1] is not None and (ma[5][j - 1] > ma[20][j - 1]) == up:
            j -= 1
        hi = max(c[max(0, k - 249):k + 1])
        rnd = lambda val: round(val) if val is not None else None
        o = dict(n=x["stockName"], mk=x["market"], sec=known.get(code) or sectors.get(code, "-"), d=iso(days[k]),
                 c=int(c[k]), chg=pct(c[k - 1], c[k]), amt=round(p["amt"][k] / 1e8), v=int(v[k]),
                 ma={n: rnd(m[n]) for n in s.MA_LIST}, st=st_, lag=lag,
                 up=up, since=iso(days[j]), sd=k - j, r5=pct(c[k - 5], c[k]) if k >= 5 else None,
                 r20=pct(c[k - 20], c[k]) if k >= 20 else None, hi=int(hi), fh=pct(hi, c[k]),
                 hi20=int(max(c[max(0, k - 19):k + 1])), key=state_key(p, k), cl=closes60(p, k))
        if code in last_sig:
            d, mark, tier, lg = last_sig[code]
            o["sig"] = dict(d=iso(d), mark=mark, tier=tier, lag=lg)
        if code in last_dia:
            o["dia"] = dict(d=iso(last_dia[code][0]), res=last_dia[code][1])
        bcs_, bks_ = bottom_scan(p, None, end, max(80, k - 30))
        bcs_ = [g for g in bcs_ if k - g["i"] <= 20]
        if bcs_:
            g = bcs_[-1]
            okd = [b for b in bks_ if b["i"] > g["i"]]
            broke = any(p["l"][t] < p["l"][g["i"]] for t in range(g["i"] + 1, k + 1))
            o["bot"] = dict(d=iso(days[g["i"]]), low=g["flag"]["blow"], hi=g["flag"]["bhi"], vx=g["flag"]["bvx"], div=g["flag"]["bdiv"],
                            st="ok" if okd else "fail" if broke or k - g["i"] > 10 else "wait", okd=iso(days[okd[0]["i"]]) if okd else None)
        ic = ichimoku(p, k)
        if ic:
            o["ichi"] = ic
        sc = score_at(p, k, cut_now) if days[k] == end else None
        if sc:
            o["sc"], o["ck"] = sc
        vr = vol_read(p, k)
        if vr:
            o["vol"] = vr
        out[code] = o
    (s.DATA / "now.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"현재 상태 스냅숏 {len(out) - 1}종목")


def gc_analysis(sigs, kdays, end, sectors, known):
    """별표 신호 이후 성과: 고점까지 수익률, 상승추세(5>20) 유지, 고점 대비 -7% 정정, 20일 뒤"""
    eps = []
    for g in sigs:
        x, p, i = g["x"], g["p"], g["i"]
        c, days = p["c"], p["days"]
        last = max(k for k, dd in enumerate(days) if dd <= end)
        f = follow(p, i, last)
        fwd = lambda n: pct(c[i], c[i + n]) if i + n <= last else None
        stop = f["trend_end"] + 1 if f["broke"] else last
        corr, cri, emg = f["corr"], f["crisis"], f["emerg"]
        r20 = fwd(20)
        eps.append(dict(
            code=g["code"], name=x["stockName"], market=x["market"], sector=known.get(g["code"]) or sectors.get(g["code"], "-"),
            start=iso(days[i]), close=int(c[i]), amount=round(g["amt"]), tier=g["tier"], mark=g["mark"], lag=g["lag"],
            disp=g["disp"], full=g["full"], crown=g["mark"] == "crown", rocket=g["mark"] == "rocket",
            status=s.classify(c[i], {n: p["ma"][n][i] for n in s.MA_LIST})[0] or "해당 없음",
            result="broke" if f["broke"] else "ongoing", hold=f["trend_end"] - i + 1, end=iso(days[stop]),
            ret=pct(c[i], c[stop]), max_gain=f["peak"], peak_days=f["peak_days"],
            corr_date=iso(days[corr]) if corr else None, corr_days=(corr - i) if corr else None,
            corr_ret=pct(c[i], c[corr]) if corr else None,
            strat=(pct(c[i], c[corr]) if corr else r20),
            crisis_date=iso(days[cri]) if cri else None, crisis_days=(cri - i) if cri else None,
            crisis_ret=pct(c[i], c[cri]) if cri else None,
            emerg_date=iso(days[emg]) if emg else None, emerg_days=(emg - i) if emg else None,
            emerg_ret=pct(c[i], c[emg]) if emg else None,
            strat2=(pct(c[i], c[emg]) if emg else r20),
            r5=fwd(5), r10=fwd(10), r20=r20,
            now_ret=pct(c[i], c[last]), days_since=last - i))

    def summ(es):
        done = [e["hold"] for e in es if e["result"] == "broke"]
        avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else None
        med = lambda xs: round(st.median(xs), 1) if xs else None
        fin = [e for e in es if e["r20"] is not None or e["corr_date"]]
        cor = [e for e in fin if e["corr_date"]]
        keep = [e for e in fin if not e["corr_date"] and e["r20"] is not None]
        up = lambda xs: round(sum(1 for x_ in xs if x_ > 0) / len(xs) * 100, 1) if xs else None
        return dict(
            total=len(es), broke=len(done), ongoing=sum(e["result"] == "ongoing" for e in es),
            hold_median=med(done), hold_avg=avg(done),
            ret_broke_avg=avg([e["ret"] for e in es if e["result"] == "broke"]),
            max_gain_avg=avg([e["max_gain"] for e in es]), max_gain_median=med([e["max_gain"] for e in es]),
            peak_days_median=med([e["peak_days"] for e in es]),
            r5_avg=avg([e["r5"] for e in es if e["r5"] is not None]),
            r10_avg=avg([e["r10"] for e in es if e["r10"] is not None]),
            r20_avg=avg([e["r20"] for e in es if e["r20"] is not None]),
            r20_up=up([e["r20"] for e in es if e["r20"] is not None]),
            corr_rate=round(len(cor) / len(fin) * 100, 1) if fin else None,
            corr_days_median=med([e["corr_days"] for e in cor]), corr_ret_avg=avg([e["corr_ret"] for e in cor]),
            corr_pos_rate=up([e["corr_ret"] for e in cor]),
            crisis_rate=round(sum(1 for e in fin if e["crisis_date"]) / len(fin) * 100, 1) if fin else None,
            crisis_days_median=med([e["crisis_days"] for e in fin if e["crisis_date"]]),
            emerg_rate=round(sum(1 for e in fin if e["emerg_date"]) / len(fin) * 100, 1) if fin else None,
            emerg_days_median=med([e["emerg_days"] for e in fin if e["emerg_date"]]),
            emerg_ret_avg=avg([e["emerg_ret"] for e in fin if e["emerg_date"]]),
            strat2_avg=avg([e["strat2"] for e in fin if e["strat2"] is not None]),
            big_loss_strat2=sum(1 for e in fin if e["strat2"] is not None and e["strat2"] <= -15),
            keep_r20_avg=avg([e["r20"] for e in keep]), keep_r20_up=up([e["r20"] for e in keep]),
            strat_avg=avg([e["strat"] for e in fin if e["strat"] is not None]),
            big_loss_hold=sum(1 for e in es if e["r20"] is not None and e["r20"] <= -15),
            big_loss_strat=sum(1 for e in fin if e["strat"] is not None and e["strat"] <= -15),
            buckets={k_: sum(1 for x_ in done if lo <= x_ <= hi) for k_, (lo, hi) in {
                "1~3일": (1, 3), "4~5일": (4, 5), "6~10일": (6, 10), "11~20일": (11, 20),
                "21~40일": (21, 40), "41일+": (41, 10 ** 6)}.items()})

    reps = [e for e in eps if e["mark"] == "reentry"]
    qeps = [e for e in eps if e["mark"] == "quiet"]
    deps = [e for e in eps if e["mark"] == "diamond"]
    eps = [e for e in eps if e["mark"] not in ("quiet", "diamond", "reentry")]
    groups = {
        "🔁 정배열 복귀 (장기 정배열 + 5일선 재돌파 + 과열 아님)": reps,
        "💎 다이아몬드 (박스권 → 거래량 10배 저항선 돌파)": deps,
        "🌱 조용한 상승 (거래대금 10억~1,000억 + 🚀 조건)": qeps,
        "🚀 로켓 (정배열 + 진짜 골든크로스)": [e for e in eps if e["mark"] == "rocket"],
        "👑 왕관 (진짜 골든크로스, 정배열 아님)": [e for e in eps if e["mark"] == "crown"],
        "🔥 과열 (60일선 이격도 130%+)": [e for e in eps if e["mark"] == "hot"],
        "★ 별표만": [e for e in eps if e["mark"] is None],
        "골든크로스 당일 신호": [e for e in eps if not e["lag"]],
        "⏩ 따라잡기 (골든크로스 며칠 뒤)": [e for e in eps if e["lag"]],
        "★ 1,000억+": [e for e in eps if e["tier"] == 1],
        "★★ 2,000억+": [e for e in eps if e["tier"] == 2],
    }
    active = [e for e in eps if e["days_since"] <= WATCH]
    out = dict(asof=iso(end), start=iso(kdays[0]), trail=TRAIL, watch=WATCH,
               summary=summ(eps), groups={k: summ(v) for k, v in groups.items()},
               ongoing=sorted(active, key=lambda e: e["start"], reverse=True), episodes=eps,   # 🌱 목록은 통계만
               diamonds=sorted(deps, key=lambda e: e["start"], reverse=True))
    (s.DATA / "gcross.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("별표 신호 이후", json.dumps(out["summary"], ensure_ascii=False))
    for k, v in out["groups"].items():
        print(f"  {k}: n={v['total']} 고점 {v['max_gain_avg']}/{v['max_gain_median']} 20일 {v['r20_avg']} 조정 {v['corr_rate']}% 위기 {v['crisis_rate']}% 비상 {v['emerg_rate']}% (그날 {v['emerg_ret_avg']}) 비상 탈출 시 {v['strat2_avg']}")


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
    gc_sigs = patch_gcross(P, kdays, sectors, known)
    gc_analysis(gc_sigs, kdays, end, sectors, known)
    write_now(P, kdays, sectors, known, gc_sigs)
    write_odds(P, kdays)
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
