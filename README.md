# 가즈아!! — 거래대금 상위 정배열 종목 강세일지

홈 화면에 설치하는 웹앱: https://84wjddus2-ai.github.io/gazua/

- `screener.py`: 코스피+코스닥 거래대금 상위 100 (ETF·ETN·스팩 제외, 우선주 포함), 종가 기준 5·20·60·100·200일 단순이평
  - 분류: 정배열 / 정배열 직전(200일선만 위) / 정배열 직전(기타: 종가>5>20일선은 지키고 20·60·100일선 중 하나만 어긋남) / 단기 정배열(신규상장), 추세 시작(정배열 10거래일 이내 완성 + 20·60일선 우상향)
  - 결과: `docs/data/journal.json`, `scans.json` (같은 날짜 교체, 새 날짜 추가). 파이썬 표준 라이브러리만 사용
  - `python3 screener.py` 오늘(휴장이면 HOLIDAY, 종료코드 3) / `python3 screener.py latest` 최근 거래일
- `analysis.py`: 정배열 직전→정배열, 단기 정배열→직전→정배열 전환 확률·기간·수익률, 정배열 유지기간, 거래대금 1,000억+ 정배열 구간 → `docs/data/transitions.json` (앱 '전환 분석' 탭)
- `converge.py`: VWMA20과 5·20·60일선이 벌어져 있다가 3% 안으로 모인 '수렴 시작' 종목과 그 뒤 상방/하방 이탈 통계 → `docs/data/converge.json` (앱 '전환 분석' 탭)
- 추적 기록: 상위 100에서 직전·정배열로 잡힌 종목은 앞뒤로 이어진 직전 구간과 정배열 도달일을 상위 100 밖이어도 `tracked: true` 로 일지에 함께 기록 (`analysis.py` 가 매번 다시 만듦)
- 앱용 데이터: `docs/data/days.json`(날짜별 요약) + `docs/data/j/YYYY-MM.json`(월별 종목). `journal.json` 은 스크립트용 원본
- `docs/`: 앱 화면 (gh-pages 브랜치로 배포)
- 매일 갱신 절차: `DAILY.md` (평일 16:20 KST 예약 작업)
- `backfill.py 시작일 종료일`: 과거 날짜 채우기 (거래대금은 OHLC 평균×거래량 추정). 2025-01 ~ 2026-11 을 이걸로 채움

기술적 분류일 뿐 매수 추천이 아닙니다.
