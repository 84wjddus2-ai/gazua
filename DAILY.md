# 가즈아!! 매일 갱신

**자동 실행: GitHub Actions** — `.github/workflows/daily.yml`, 평일 15:35 / 16:05 / 16:45 KST 세 번 예약.
GitHub 예약 실행은 몇 시간까지 늦을 수 있어 세 번 걸어 두었고, 먼저 오늘 데이터를 올린 실행 뒤의 실행은 바로 끝납니다(알림도 한 번). 실행 기록: https://github.com/84wjddus2-ai/gazua/actions

순서 (워크플로가 하는 일, 손으로 돌릴 때도 같음):

```bash
python3 screener.py      # 오늘 검색 → docs/data/journal.json·scans.json (휴장이면 HOLIDAY, 종료코드 3 → 여기서 끝)
python3 analysis.py      # 추적 기록 + 전환 분석 → transitions.json, runs.json, days.json, j/YYYY-MM.json (약 2분)
python3 converge.py      # VWMA·이평선 수렴 → converge.json + 골든크로스 ★/★★ 표시 + 골든크로스 이후 분석 gcross.json (약 5분, analysis.py 다음에)
git add docs/data && git commit -m "data YYYY-MM-DD" && git push origin main
git push -f origin $(git subtree split --prefix docs HEAD):refs/heads/gh-pages
node .github/scripts/send-push.js   # 웹 푸시 (비밀값 VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTIONS 필요)
```

- 테스트로 지금 한 번 돌리기: `git push -f origin main:run-daily` (run-daily 브랜치 push 가 워크플로를 실행)
- Claude 예약 작업 '가즈아!! 매일 갱신 확인·알림'(평일 18:47)은 반영 여부만 확인하고 Claude 앱 알림을 보냅니다. 저장소는 건드리지 않습니다.

기술적 분류일 뿐 매수 추천이 아닙니다.
