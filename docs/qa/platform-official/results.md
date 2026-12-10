# 정식 플랫폼 운영 모니터링 반영

> 최신 실행 경로 진단은 [route-diagnosis.md](./route-diagnosis.md)를 참고한다. 3000번 포트는 다른 `admin-web` 폴더를 실행하고 있었다. 아래 재실행 명령은 이 worktree 전용 3107번 포트로 수정했다.

## 기준과 보존

- 브랜치 `mockup/admin-web`, 시작/종료 HEAD `6fc1c33`.
- [정식 섹션 308:7133](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-7133)만 사용했다. 11개 화면과 5개 필터 팝업의 상세 디자인 및 스크린샷, 섹션 내 프로토타입 연결 118건을 확인했다.
- 시작 시 이전 플랫폼 구현이 미커밋 상태였다. 수정/미추적 파일 사본과 기존 diff를 `/private/tmp/moduta-platform-official/before`에 보존했다. 기존 데이터 집계, URL 필터, 라우트 어댑터 위에서 플랫폼 UI만 조정했다.
- 인증, Pretendard, 목업 원본, CodeRabbit 저장소/배정 수정, ActionDialog 및 기존 브라우저 회귀 스크립트는 HEAD와 동일함을 확인했다. 행안부·지자체 셸에 적용되는 CSS 및 메뉴 구성은 보존했다.
- 스테이징·커밋·푸시·PR 변경 없음.

## 확인한 프레임과 구현 경로

| 정식 프레임 | 화면·상태 | URL |
| --- | --- | --- |
| 308:7134 | 운영 개요 | `/platform` |
| 308:7486 | 운영시간 | `/platform/uptime` |
| 308:7666 | 헬스체크 전체 | `/platform/health` |
| 308:7854 | 헬스체크 서울 | `/platform/health?region=seoul` |
| 308:8042 | 헬스체크 대전 | `/platform/health?region=daejeon` |
| 308:8230 | 트래픽 전체 15분 | `/platform/traffic` |
| 308:8404 | 트래픽 결제 15분 | `/platform/traffic?service=payment` |
| 308:8538 | 트래픽 전체 1시간 | `/platform/traffic?range=60` |
| 308:8712 | 트래픽 결제 1시간 | `/platform/traffic?range=60&service=payment` |
| 308:8846 | 서킷 브레이커 | `/platform/circuit` |
| 308:7349 | 장애 및 복구 상세 | `/platform/incidents` |

팝업: 308:9004(도시), 308:9012/9018(기간), 308:9024/9030(서비스). 기존 `DropdownMenu`를 조합한 `PlatformFilter`가 동일한 선택지·제목·294px 패널을 제공하며, 선택된 기간/서비스/도시는 기존 URL 상태에 반영한다. 키보드 이동·Esc·포커스 복원은 기존 UI 라이브러리를 사용한다. 쿼리 이동 중에는 다음 필터 입력을 잠시 막아 이전 URL 조건으로 덮어쓰지 않도록 했다.

## 구현 대조

- 기존 `OperationsShell` 하나에 216px 플랫폼 사이드바를 적용. 6개 메뉴의 순서·이름과 경로 표시를 일치시켰다. 가로 메뉴 분기는 제거했다.
- 사이드바 `#E6EFEA`, 기본 글자 `#344F46`, 선택 `#075C4D`/흰색. 첫 메뉴 y≈199px, 행 높이 41px, 간격 7px. 기존 모바일 열기/닫기/포커스 로직 유지.
- 1440px 기준 상단 경로 56px, 본문 좌우 28px. 개요 본문 시작 x=244px/y=176px, 좌우 카드 비율 약 734:420, 상단 카드 191px, 지표 띠 104px, 차트 카드 250px.
- 개요는 현재 장애+도시 헬스체크 → 5개 지표 → 요청량+응답시간 → 도시 운영 현황+외부 연동 보호 순서. 도시 표는 원본 7개 열을 유지한다.
- 하위 프레임별 카드 비율·표 행 높이·배지·가용률 표현을 조정했다. 녹색 요청량 선, 회청색 응답시간 선, 얇은 막대와 밝은 차트 면적을 사용한다.
- 기존 로컬 Pretendard와 투명 모두타 로고를 재사용한다.
- 기존 목업 데이터와 계산을 유지했다. 1시간+결제는 **18,480건 / 평균 5.1 RPS / P95 306ms**. Figma 그림의 곡선을 데이터처럼 역추출하거나 새 수치를 만들지 않았다.
- 시연 데이터 표시와 고정 집계 시각을 유지한다. 자동 갱신은 기존 목업 선택 상태이며 실제 API/폴링/모니터링 서버를 추가하지 않았다.

위 치수는 코드·Figma 구조 대조 결과다. 실제 브라우저 렌더링의 픽셀 일치 확인은 아래 제한 때문에 완료하지 못했다.

## 실제 실행 결과

CI의 `.nvmrc`는 Node 22이고, quality 작업은 npm ci → lint → tsc → build이다. 이번 실행 환경은 **Node v26.5.1**이며 Node 22 결과로 간주하지 않는다.

| 검사 | 결과 |
| --- | --- |
| `npm run lint` | 통과 |
| `npx --no-install tsc --noEmit` | 통과 |
| `npm run build` | 통과 |
| `node scripts/platform-monitoring-regression.cjs` | 22/22 통과: 4개 트래픽 조건, 3개 도시 조건, 집계·경로 및 실제 React 11상태 렌더링 |
| `node scripts/review-auth-regression.cjs` | 19/19 통과 |
| `node scripts/review-workspace-regression.cjs` | 30/30 통과 |
| `node scripts/review-browser-regression.cjs` | **미검증**. 기존 32건 모두 서버 시작 전 `listen EPERM 127.0.0.1:3107`으로 차단 |
| `node scripts/platform-monitoring-browser.cjs` | **미검증**. 같은 서버 시작 제한으로 10개 시나리오 실행 전 차단 |
| Chrome 독립 실행 | **차단**. headless Chrome 시작 직후 `SIGABRT` |
| 1440×900 캡처 및 Figma 나란히 비교 | **미검증**. 실제 브라우저 캡처 생성 안 됨 |
| 390px 메뉴·필터 클릭/포커스 | **미검증**. 구현 및 검사 코드만 준비됨 |

브라우저 차단 기록:
- `/private/tmp/moduta-platform-official-browser/results.json`
- `/private/tmp/moduta-platform-official-browser/server.log`
- `/private/tmp/moduta-platform-official-review32/results.json`

Figma 원본 캡처(브라우저 캡처가 아님):
- `/private/tmp/moduta-platform-official/figma-overview.png` — 1440×1054
- `/private/tmp/moduta-platform-official/figma-traffic.png` — 1440×907

## 맥에서 재실행

```sh
cd '/Users/yusung/LG CNS/FinalProject/Develop/FrontEnd/admin-web-mockup'
npm run dev -- --hostname 127.0.0.1 --port 3107
```

`http://127.0.0.1:3107/login` → `platform.ops / 1234` → `/platform`. 다른 worktree의 3000번 서버와 구분한다.

별도 터미널에서:

```sh
export MODUTA_PLAYWRIGHT_PATH='/Users/yusung/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
export MODUTA_QA_URL='http://127.0.0.1:3107'
MODUTA_QA_DIR=/private/tmp/moduta-platform-official-browser node scripts/platform-monitoring-browser.cjs
MODUTA_QA_DIR=/private/tmp/moduta-platform-official-review32 node scripts/review-browser-regression.cjs
```

테스트는 별도 브라우저 context를 사용한다. 서버를 따로 실행하지 않으면 `MODUTA_QA_URL` 없이 스크립트를 실행해 3107 포트 테스트 서버를 자동으로 시작할 수 있다.

운영 개요와 운영시간 두 화면만 검사·캡처하려면 `node scripts/platform-monitoring-browser.cjs --smoke`를 사용한다. macOS에서는 실행 중인 서버의 작업 폴더를 대조하고, 다른 worktree이면 서버를 건드리지 않고 검사를 중단한다. 전체 플랫폼 검사는 기존 10개에 두 화면 전용 검사를 더한 12개이며, 기존 CodeRabbit 브라우저 회귀 32건은 별도다.

플랫폼 검사 성공 시 `/private/tmp/moduta-platform-official-browser/`에 다음 파일을 생성한다:
- `1440-overview.png`, `1440-traffic.png` — 정확히 1440×900 브라우저 캡처
- `1440-1.png` 등 — 11개 화면의 전체 페이지 캡처, 1280/390px 포함
- `compare-overview.html`, `compare-traffic.html` — 실제 캡처와 Figma 원본을 같은 배율로 나란히 표시. 원본 폴더는 `MODUTA_FIGMA_DIR`로 지정 가능
- `results.json`

현재 이 브라우저 캡처·비교 파일들은 아직 생성되지 않았다.

## 이번 요청에서 변경한 파일

- `src/components/operations/operations-shell.tsx`
- `src/components/operations/operations-shell.module.css`
- `src/components/operations/platform-workspace.tsx`
- `src/components/operations/platform-workspace.module.css`
- `src/components/operations/platform-charts.tsx`
- `src/components/operations/platform-filter.tsx` (추가)
- `scripts/platform-monitoring-browser.cjs`
- `scripts/platform-monitoring-regression.cjs`
- `docs/qa/platform-official/results.md` (추가)
- `docs/qa/platform-final/results.md` (이전 기준 기록임을 표시)

이전 미커밋 플랫폼 라우트 2개, `src/lib/platform-operations.ts`의 계산·데이터, 사용하지 않게 된 `platform-shell.module.css`는 삭제하지 않고 보존했다. 현재 화면은 `operations-shell.module.css`만 사용한다.
