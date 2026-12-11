# PR #8 응답시간 P2 리뷰 반영

- 대상: [choihwanwoo의 응답시간 리뷰](https://github.com/MoDuTa/admin-web/pull/8#discussion_r4869519974).
- 작업 브랜치: `mockup/platform-monitoring`, 시작 HEAD: `3786ec3`. 시작 시 미커밋 변경과 기준 커밋 이후 변경은 없었다.
- 기존 공용 응답시간 배열과 한 점만 교체하던 1시간 처리를 기간별·서비스별 고정 P95 시연 표본으로 교체했다. API나 난수는 사용하지 않는다.

## 표본과 집계 기준

`src/lib/platform-operations.ts`의 `responseSamples`는 두 기간에 대해 인증·계정, 대여·반납, 결제, 마일리지, 재배치 작업, 수요 예측의 표본을 각각 가진다. 전체 서비스는 같은 시각의 여섯 서비스 P95 중 최댓값이며 결제는 해당 시각의 결제 P95다. 기존 15개 응답시간 표본은 15분 결제 곡선에 재사용하고, 마지막 시각 및 나머지 서비스·1시간 표본은 고정 목업으로 보완했다. 이전 도시별 결제 모니터링 표본은 집계 대상이 달라 혼합하지 않았다.

시간축 양끝을 포함한 관측점 기준이다. 10:15부터 10:30까지 1분 간격은 16점, 09:30부터 10:30까지 5분 간격은 13점이다. 각각 네 개의 기존 축 눈금과 정확히 대응한다. 이 표본 수는 응답시간 차트 기준이다.

| 기간 | 서비스 | 응답시간 표본 수 | 차트 최댓값 | 상단·표의 서비스 P95 집계 |
| --- | --- | ---: | ---: | ---: |
| 최근 15분 | 전체 서비스 | 16 | 286 ms | 286 ms |
| 최근 15분 | 결제 | 16 | 286 ms | 286 ms |
| 최근 1시간 | 전체 서비스 | 13 | 318 ms | 306 ms |
| 최근 1시간 | 결제 | 13 | 318 ms | 306 ms |

같은 기간의 두 서비스 필터는 최고점이 같아도 표본 배열이 다르다. 차트 선과 카드의 `최대 N ms`는 동일한 `responseSeries`를 사용하며 최댓값은 `Math.max(...responseSeries)`다. 상단 KPI는 기존 표의 조회 기간별 서비스 P95 중 최댓값을 유지한다. 구간별 P95의 최고점으로 전체 기간의 P95를 계산하지 않는다.

장애 이력의 결제 응답시간도 15분 결제 표본 16점을 사용하며 카드 문구는 `최대 286 ms`다.

## 검증

2026-12-11, Node v26.5.1에서 실행했다.

| 검사 | 실제 결과 |
| --- | --- |
| `npm run lint` | 통과 |
| `npx --no-install tsc --noEmit` | 통과 |
| `npm run build` | 통과 |
| `node scripts/platform-monitoring-regression.cjs` | 25/25 통과 |
| `node scripts/review-auth-regression.cjs` | 19/19 통과 |
| `node scripts/review-workspace-regression.cjs` | 30/30 통과 |
| `node scripts/platform-monitoring-browser.cjs` (전체 모드) | 서버 시작의 `listen EPERM 127.0.0.1:3107`으로 차단. 예정 12개, 실행 0개 |

회귀 검사는 네 조합의 전체 응답시간 배열, 표본 간격·개수, 표/KPI의 별도 집계 의미, 실제 React 출력의 카드별 `data-series`와 최댓값, 장애 이력의 결제 표본을 확인한다.

브라우저 검사는 네 필터 조합 각각의 전체 `data-series`, SVG 선 좌표, 같은 카드의 최댓값, 선택값·URL·표·KPI를 대조하도록 보강했다. 네 조합 모두 새로고침과 뒤로가기 이후 배열 복원도 검사한다. 이 브라우저 검사의 실제 통과 여부는 환경 제한으로 미검증이다. `--smoke`는 트래픽 검사를 포함하지 않으므로 이번 검증에 사용하지 않았다.

차단 기록은 `/private/tmp/moduta-platform-response-review-browser/results.json`과 같은 폴더의 `server.log`에 있다.

## 이 맥에서 재실행

현재 확인한 작업 폴더와 설치된 Playwright 경로를 사용한다. 다른 맥에서는 두 경로를 해당 환경에 맞게 지정한다. 아래 전체 모드 명령은 서버가 없으면 3107 포트에서 자동으로 시작하고, 다른 작업 폴더의 서버가 해당 포트를 쓰면 중단한다.

```sh
cd '/Users/yusung/LG CNS/FinalProject/Develop/FrontEnd/admin-web-mockup'
npm run lint && npx --no-install tsc --noEmit && npm run build && \
node scripts/platform-monitoring-regression.cjs && \
node scripts/review-auth-regression.cjs && \
node scripts/review-workspace-regression.cjs

MODUTA_PLAYWRIGHT_PATH='/Users/yusung/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright' \
MODUTA_QA_URL='http://127.0.0.1:3107' \
MODUTA_QA_DIR='/private/tmp/moduta-platform-response-review-browser' \
node scripts/platform-monitoring-browser.cjs
```
