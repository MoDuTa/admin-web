> 이전 요청(304:* 시안)의 작업 기록입니다. 현재 정식 기준(308:7133)과 최신 검증은 [정식 시안 결과](../platform-official/results.md)를 확인하세요.

# 플랫폼 운영 모니터링 최종 시안 반영

- 작업 기준: `mockup/admin-web`, HEAD `6fc1c3309daf4fe2df81acbd530b8345902dea27`.
- 시작 시 worktree는 깨끗했음. 브랜치 생성·스테이징·커밋·푸시·PR 변경 없음.
- 기준 디자인: [304:2754 운영 모니터링](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=304-2754).
- 이 섹션의 실제 프레임 11개, 필터 팝업 5개, 프로토타입 연결을 확인. 이름이 유사한 다른 시안은 사용하지 않음.
- 기존 인증·Pretendard·이미지·도시 테넌트·배정/저장소/대화상자 로직을 보존함. 행안부·지자체 셸의 JSX/CSS는 변경하지 않음.

## 프레임과 경로

| 프레임 | 화면/상태 | 경로 |
| --- | --- | --- |
| 304:2755 | 운영 개요 | `/platform` |
| 304:2946 | 장애 및 복구 상세 | `/platform/incidents` |
| 304:3078 | 지자체별 운영시간 | `/platform/uptime` |
| 304:3253 | 헬스체크 전체 | `/platform/health` |
| 304:3435 | 헬스체크 서울 | `/platform/health?region=seoul` |
| 304:3617 | 헬스체크 대전 | `/platform/health?region=daejeon` |
| 304:3799 | 트래픽 전체·15분 | `/platform/traffic` |
| 304:3966 | 트래픽 결제·15분 | `/platform/traffic?service=payment` |
| 304:4093 | 트래픽 전체·1시간 | `/platform/traffic?range=60` |
| 304:4260 | 트래픽 결제·1시간 | `/platform/traffic?range=60&service=payment` |
| 304:4387 | 서킷 브레이커 | `/platform/circuit` |

팝업 304:4540/4548/4554/4560/4566은 접근 가능한 네이티브 select로 구현했다. 헬스체크 도시 버튼과 select는 같은 URL 조건을 변경한다. 필터는 `router.push`로 이동하며 서버 페이지가 searchParams를 정규화해 현재 선택과 데이터를 전달한다.

개요의 장애/최근 기록 → 해당 장애 상세, 도시 행 → 도시별 헬스체크, 지표/요청량/응답시간 → 트래픽, 운영 현황 → 운영시간, 외부 연동 → 서킷, 서킷 이력 → 장애 상세를 연결했다. 모바일 상단 메뉴는 기존 메뉴 포커스 가두기·Esc·열기 버튼 복원을 재사용한다.

## 데이터와 시안의 차이

- `admin-fixtures.json`의 기존 308:* 플랫폼 표/지표/이력과 이전 `platform-workspace.tsx`의 시간별 표를 재사용한다. 요청·P95·장애시간·헬스체크 실패 시계열은 기존 `workspace.tsx` 표본을 이동했다. 기존 파일의 다른 역할용 차트는 유지한다.
- 트래픽 지표는 선택한 표의 요청/오류/대기 합계, 기간별 평균 RPS, 서비스 최대 P95로 계산한다. **1시간 + 결제 = 18,480건 / 5.1 RPS / 306ms**. 피그마의 주요 지표·표 수치와 대조 시 차이 없음.
- 차트 곡선은 피그마의 벡터 이미지를 복제하지 않고 기존 목업 표본을 그린다. 따라서 선의 세부 모양·최댓값의 위치는 벡터 시안과 다를 수 있다. 새 관측값을 만들지 않는다.
- 요청에 따라 Pretendard를 사용한다. 기존 투명 모두타 로고 자산을 재사용한다.
- 기본 필터가 고정된 화면의 select는 비활성 상태다. 프로토타입으로 연결된 헬스체크 도시/트래픽 기간·서비스 필터는 동작한다.
- 새로고침은 같은 고정 시연 데이터를 다시 표시하며 스크린리더에 확인 결과를 알린다. 자동 갱신 ON/OFF는 목업 선택 상태만 바꾼다. 집계 시각은 `2026.12.07 10:30:00 KST`로 유지하며 실제 API·폴링·WebSocket을 추가하지 않았다.
- 모바일은 단일 열 카드/2열 지표/메뉴 대화상자/표 내부 가로 스크롤을 사용한다. 데이터가 없는 추가 지표는 만들지 않았다.

## 실행 및 검증

```sh
cd '/Users/yusung/LG CNS/FinalProject/Develop/FrontEnd/admin-web-mockup'
npm run dev
```

`/login`에서 `platform.ops / 1234` → `/platform`. 다른 역할은 `central.ops / 1234` → `/national`, `sd.operator / 1234` → `/seoul`.

검사 환경: Node **v26.5.1**. 저장소 `.nvmrc`의 Node 22는 현재 환경에 설치되지 않아 Node 22 결과로 보고하지 않는다.

| 검사 | 실제 결과 |
| --- | --- |
| `npm run lint` | 통과 |
| `npx --no-install tsc --noEmit` | 통과 |
| `npm run build` | 통과 |
| `node scripts/platform-monitoring-regression.cjs` | **22/22 통과**. 실제 React 렌더링 11상태 포함. DOM 클릭/레이아웃 검사는 아님 |
| `node scripts/review-auth-regression.cjs` | **19/19 통과** |
| `node scripts/review-workspace-regression.cjs` | **30/30 통과** |
| `node scripts/platform-monitoring-browser.cjs` | **미검증**: 서버 시작 `listen EPERM 127.0.0.1:3107`. 8개 브라우저 시나리오 실행 전 차단 |
| `node scripts/review-browser-regression.cjs` | **미검증**: 같은 서버 바인딩 제한 |
| Chrome 독립 실행 확인 | **차단**: headless Chrome 시작 직후 `SIGABRT` |

따라서 실제 로그인/클릭/뒤로가기/새로고침, 1440·1280·390px 잘림·페이지 넘침, 다른 역할 사이드바의 브라우저 확인은 완료로 간주하지 않는다. 스크린샷은 생성되지 않았다.

맥에서 재실행 (서버가 없으면 스크립트가 3107 포트로 실행):

```sh
export MODUTA_PLAYWRIGHT_PATH='/Users/yusung/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
node scripts/platform-monitoring-browser.cjs
node scripts/review-browser-regression.cjs
```

이미 서버를 실행했다면 `MODUTA_QA_URL=http://127.0.0.1:3000`을 함께 지정할 수 있다. 테스트는 별도 브라우저 context로 실행하며 개인 Chrome 프로필을 사용하지 않는다.

새 브라우저 스크립트는 로그인→장애 상세→뒤로가기, 도시별 헬스체크, 트래픽 네 가지 조건, 11개 직접 URL×세 해상도, 표 내부 스크롤/페이지 넘침/모바일 메뉴, 다른 두 역할 사이드바를 검사한다. 성공 시 `$TMPDIR/moduta-platform-final-browser`에 `results.json`과 해상도별 전체 화면 캡처가 저장된다. 기존 회귀 검사 스크립트/기대값은 변경하지 않았다.

## 변경 파일

- `src/app/(operations)/platform/page.tsx`
- `src/app/(operations)/platform/[screen]/page.tsx`
- `src/components/operations/operations-shell.tsx` — 플랫폼 분기만 추가
- `src/components/operations/platform-shell.module.css`
- `src/components/operations/platform-workspace.tsx`
- `src/components/operations/platform-workspace.module.css`
- `src/components/operations/platform-charts.tsx`
- `src/lib/platform-operations.ts`
- `scripts/platform-monitoring-regression.cjs`
- `scripts/platform-monitoring-browser.cjs`
- `docs/qa/platform-final/results.md`
