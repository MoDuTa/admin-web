# 플랫폼 실행 경로 진단 및 두 화면 회귀 검사

## 원인 — 다른 작업 폴더의 개발 서버

2026-12-10 확인 시 작업 폴더는 `admin-web-mockup`, 브랜치는 `mockup/admin-web`, HEAD는 `6fc1c33`이었다. 기존 14개 수정/미추적 파일을 `/private/tmp/moduta-platform-routing/before`에 복사하고 해시를 기록했다.

`lsof -nP -iTCP -sTCP:LISTEN`과 `lsof -a -p 46115 -d cwd -Fn`으로 확인한 3000번 Next.js 서버의 실제 작업 폴더는 다음과 같았다.

- PID: `46115`
- 작업 폴더: `/Users/yusung/LG CNS/FinalProject/Develop/FrontEnd/admin-web`
- 해당 폴더의 브랜치/HEAD: `develop` / `ee131bd`
- 서버를 종료하거나 해당 폴더를 수정하지 않았다.

두 폴더의 실제 import 경로는 다르다.

| URL | 3000번 서버의 `admin-web` | 작업 대상 `admin-web-mockup` |
| --- | --- | --- |
| `/platform` | `page.tsx` → `PlatformMonitoring` → 서비스 모니터링 / 결제 성능 | `page.tsx` → `PlatformWorkspace(308:7134)` → `Overview` → 운영 개요 |
| `/platform/uptime` | `[screen]/page.tsx` → `PlatformWorkspace` → 공통 `WorkspaceScreen` → `TrendChart` | `[screen]/page.tsx` → `PlatformWorkspace(308:7486)` → `Uptime` → `PlatformChart` |

이전 `WorkspaceScreen`은 `darkCharts`에 `일별 장애시간`을 포함하며, 패널에 `data-dark=true`를 지정한다. `workspace.module.css`의 `.panel[data-dark=true]`가 `background: #123e34`를 적용한다. `TrendChart`도 같은 dark 값을 받는다.

현재 작업 대상의 플랫폼 화면은 공통 `WorkspaceScreen`을 사용하지 않는다. 전용 `platform-workspace.module.css`의 `.card`는 `background: white`이며 `PlatformChart`의 차트/plot/SVG 배경은 투명하다. SVG에는 녹색·회청색 데이터 막대와 밝은 눈금만 있고 어두운 배경 도형이 없다. 이미 적용된 라우트와 전용 CSS를 재사용하며, 행안부·지자체에도 쓰이는 공통 CSS를 덮어쓰지 않았다.

이 차이는 브라우저 캐시라고 추정한 것이 아니라, 실행 프로세스의 cwd와 두 폴더의 실제 소스를 대조한 결과다. 이 환경에서는 HTTP 접근/서버 시작이 제한되어 새 화면의 실제 브라우저 렌더링까지 확인하지는 못했다.

## 기존 32/32와 추가 검사

사용자 Mac 결과 `/private/tmp/moduta-platform-browser.l6eDf6/results.json`은 Node `v26.5.1`, URL `http://127.0.0.1:3107`, **32/32 PASS**였다. 3000번 서버와 포트가 다르며, 해당 32개 시나리오는 운영 개요 첫 줄 배치나 운영시간 카드 배경색을 검사하지 않는다. 기존 32개 스크립트와 목업 데이터는 변경하지 않았다.

이번 추가 사항:

- `scripts/platform-monitoring-regression.cjs`: 실제 App Router 파일 2개를 import하고 그 반환값을 React로 렌더링한다. 사용되지 않는 새 컴포넌트만 검사하고 실제 라우트는 이전 화면을 유지하는 회귀를 검출한다.
- `scripts/platform-monitoring-browser.cjs`: `--smoke`로 다음 2건만 실행한다. 옵션 생략 시 기존 플랫폼 10건과 함께 총 12건이다.
  1. `platform.ops / 1234` 로그인 직후·직접 `/platform` 진입·새로고침 모두 `운영 개요`. 216px 사이드바 하나, 현재 장애/도시별 헬스체크의 같은 줄 배치, 바로 아래 한 줄의 지표 5개, 1440×900 화면 내 표시와 가로 넘침 검사.
  2. 운영시간 메뉴 클릭·직접 진입·새로고침 모두 `일별 장애시간` 카드의 계산된 배경색이 흰색. SVG까지의 모든 배경 레이어가 흰색 또는 투명이고 배경 이미지가 없으며 SVG 막대도 지정된 밝은 시안의 녹색/회청색을 사용하는지 검사.
- macOS에서는 테스트 전 `lsof`로 서버 포트와 cwd를 대조한다. 다른 worktree이면 해당 경로를 출력하고 중단한다. 기존 서버는 종료하지 않는다. 결과 JSON에 작업 폴더, URL, PID/cwd, 계획/실행 건수를 기록한다.
- `docs/qa/platform-official/results.md`의 모호한 3000번 실행 명령을 이 작업 폴더의 3107번 명령으로 바로잡았다.

## 이번 실행 결과

CI 기준은 Node 22이고 이번 환경은 **Node v26.5.1**이다.

| 검사 | 결과 |
| --- | --- |
| `npm run lint` | 통과 |
| `npx --no-install tsc --noEmit` | 통과 |
| `npm run build` | 통과 (Next.js 15.5.29) |
| `node scripts/platform-monitoring-regression.cjs` | **24/24 통과**, 실제 라우트 2건 포함 |
| 3000번 서버 worktree 보호 검사 | 의도대로 차단. PID 46115의 `admin-web`과 기대하는 `admin-web-mockup`이 다름을 출력 |
| 3107번 브라우저 2건 | **미검증**, 서버 시작 `listen EPERM 127.0.0.1:3107`으로 시나리오 0건 실행 |
| 실제 브라우저 캡처 | **미생성**, 브라우저 검사 준비 단계 차단 |
| 기존 32개 브라우저 회귀 | 사용자 Mac의 32/32 결과 확인. 이번 작업에서 재실행한 결과로 간주하지 않음 |

진단/차단 기록:

- `/private/tmp/moduta-platform-wrong-worktree/results.json`
- `/private/tmp/moduta-platform-route-smoke/results.json`
- `/private/tmp/moduta-platform-route-smoke/server.log`

## Mac에서 두 화면만 검증하고 캡처

아래 한 명령 묶음은 3107번 서버가 없으면 **현재 작업 폴더**에서 테스트 서버를 시작하며, 검사가 끝나면 자신이 시작한 서버만 종료한다. 기존 3000번 서버는 유지한다.

```sh
cd '/Users/yusung/LG CNS/FinalProject/Develop/FrontEnd/admin-web-mockup'
MODUTA_PLAYWRIGHT_PATH='/Users/yusung/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright' \
MODUTA_QA_URL='http://127.0.0.1:3107' \
MODUTA_QA_DIR='/private/tmp/moduta-platform-route-smoke' \
node scripts/platform-monitoring-browser.cjs --smoke
```

성공 시 생성되는 **실제 브라우저** 캡처 (현재는 미생성):

- `/private/tmp/moduta-platform-route-smoke/1440-overview.png`
- `/private/tmp/moduta-platform-route-smoke/1440-uptime.png`

계속 직접 시연할 서버가 필요하면 별도 터미널에서 다음을 실행한다.

```sh
cd '/Users/yusung/LG CNS/FinalProject/Develop/FrontEnd/admin-web-mockup'
npm run dev -- --hostname 127.0.0.1 --port 3107
```

접속 URL: `http://127.0.0.1:3107/login` → `platform.ops / 1234`. 로그인 후 `/platform`, 운영시간 `/platform/uptime`. 위 서버는 이 환경에서 실행해 둔 상태가 아니며, Mac에서 명령을 실행한 뒤 접속해야 한다.

앱 코드, Pretendard, 데이터 및 기존 미커밋 작업을 보존했다. 이번 진단에서는 위 검사 스크립트 2개와 문서 2개만 추가 수정했다. 스테이징·커밋·푸시 없음.
