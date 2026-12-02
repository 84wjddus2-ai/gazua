# 가즈아!! 매일 갱신 절차 (평일 16:20 KST 예약 실행용)

이 저장소(84wjddus2-ai/gazua)만 다룹니다. 다른 저장소·앱(강세 일지 등)은 건드리지 않습니다.

## 1. 계산
```bash
python3 screener.py               # → docs/data/*.json (약 2분, 추가 패키지 불필요)
```
- `HOLIDAY`(종료코드 3)면 휴장일입니다. 아무것도 커밋하지 말고 조용히 끝냅니다.

```bash
python3 analysis.py               # 직전→정배열, 단기→직전→정배열 전환 분석 → docs/data/transitions.json (약 2분)
python3 converge.py               # VWMA·이평선 수렴 분석 → docs/data/converge.json (약 5분)
```

## 2. 반영
```bash
git add docs/data && git commit -m "data YYYY-MM-DD" && git push origin main
git push -f origin $(git subtree split --prefix docs HEAD):refs/heads/gh-pages
```

## 3. 알림 (한 번)
`가즈아!! M/D · 정배열 N(종목들, 추세 시작은 ★) · 직전 N(종목들) · 직전(기타) N(종목들, 어긋난 선) · 앱 https://84wjddus2-ai.github.io/gazua/` · 오늘 새로 정배열 도달/직전 단계 하락한 종목, 오늘 VWMA·이평선 수렴이 시작된 종목이 있으면 함께 + "기술적 분류일 뿐 매수 추천이 아닙니다."
