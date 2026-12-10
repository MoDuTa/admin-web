# PR #7 CodeRabbit 로컬 수정 기록

최신 리뷰 `6256655315`(기준 `e3c5cbb`)의 추가 수정과 검증은 [최신 리뷰 기록](latest-review.md)을 참고하세요. 아래 내용은 이전 리뷰와 기준 브라우저 검증 이력입니다.

- 대상: `mockup/admin-web`, [리뷰 원문](https://github.com/MoDuTa/admin-web/pull/7#pullrequestreview-6255741216).
- 인라인 댓글 외 리뷰 본문의 Minor 항목까지 Major 7건 / Minor 21건을 대조했습니다.
- 아래 상태는 **구현 상태**입니다. 실제 브라우저 검증 결과와 구분합니다.
- Git 스테이징·커밋·푸시·PR 수정·리뷰 답글·Resolve는 수행하지 않았습니다.

## 리뷰 28건 대조

| 번호 | 지적 | 상태 | 반영 내용 |
| --- | --- | --- | --- |
| Major 1 | 선택 예외 유형과 증빙 | 수정 | 선택 건의 유형·자전거 ID에 맞는 증빙 표시, 누락 시 버튼과 저장 모두 차단 |
| Major 2 | 선택 없이 첫 행 변경 | 수정 | 유효한 선택 행 필요, 신규 등록·화면 전체 지급 기준 수정은 별도 처리 |
| Major 3 | 수정 시 대여소 초기화 | 수정 | 현재 출발·도착 대여소를 선택지와 초기값에 보존 |
| Major 4 | 배정 후 작업 저장 실패 | 수정 | 안정된 제안별 작업 ID로 재시도·마운트 시 복구, 중복 생성 방지 |
| Major 5 | 배정 후 오래된 수정 저장 | 수정 | 저장 잠금 안에서 최신 배정을 검사하고 수량·경로 수정 거절 |
| Major 6 | 여러 탭의 제안 유실 | 수정 | 공통 Web Lock 안에서 최신 목록 읽기·변경·저장, 같은 제안의 오래된 수정은 충돌 안내 |
| Major 7 | PR 제목 검사 형식 | 이미 충족 | 실제 제목 `chore: 관리자 웹 클릭형 목업 공유` 유지, 오래된 QA 기록만 수정 |
| Minor 1 | 성동 03호 선택 초기화 | 수정 | 선택 차량 ID와 공통 용량으로 초기값 구성 |
| Minor 2 | 재고 차트의 대여소 선택 | 수정 | 선택 대여소의 표본·수용 규모·설명 연동 |
| Minor 3 | 저장 목록의 딥링크 페이지 | 수정 | 복원한 목록의 실제 인덱스로 페이지와 상세 선택 |
| Minor 4 | 창원 수집 오류 배지 | 수정 | `red`로 정상과 구분 |
| Minor 5 | 차량 용량 불일치 | 수정 | 목록·선택·검증의 공통 차량 ID/용량, 저장한 차량 변경·신규 차량도 조회 |
| Minor 6 | 토큰 없는 비밀번호 재설정 | 수정 | 명시적 유효 URL 토큰만 허용, 최근 메일 조회 함수 분리 |
| Minor 7 | 메일 안내 경로 문서 | 수정 | 세 역할 모두 `id`와 요청 `token`이 있는 실제 경로로 수정 |
| Minor 8 | 일반 담당자의 PG 변경 | 수정 | 대표 관리자 메타데이터, 버튼과 저장 시 권한 검사 |
| Minor 9 | PG 키 평문 저장 | 수정 | 입력란 제거, 새 저장에서 키 제외, 이전 v1/v2의 키도 제거 |
| Minor 10 | 인증 저장소 실패 | 수정 | 메일 요청·최근 메일·토큰 조회 오류 안내와 재시도 |
| Minor 11 | 이미 완료한 최초 변경 | 수정 | 저장된 비밀번호 재검사, 오래된 대기 제거, 일반 로그인 안내 |
| Minor 12 | 중복 id 쿼리 | 수정 | 배열을 폼에 전달하지 않음, 단일·생략 흐름 유지 |
| Minor 13 | 모바일 메뉴 포커스 | 수정 | 내부 이동·Tab 순환·배경 inert·닫은 후 열기 버튼 복원 |
| Minor 14 | 숫자 필드 하나만 검사 | 수정 | 모든 수치 필드 검사, 유효한 기간과 음수 판매가 조합도 거절 |
| Minor 15 | 검증값/저장값 불일치 | 수정 | 단위·쉼표 정규화, 양의 정수 검증 후 같은 값 저장 |
| Minor 16 | 이름/버전 복합 입력 | 수정 | 약관명·정책명·버전을 각 열에 저장 |
| Minor 17 | 모바일 5열 지표 | 수정 | 기본 열 수를 CSS 변수로 전달, 미디어 쿼리 우선 적용 |
| Minor 18 | 재배정 상세 중복 | 수정 | `기사 / 차량`으로 정규화, 이전 값 교체, 제안 배정과도 동기화 |
| Minor 19 | 지급 기준 저장 미반영 | 수정 | 낮음/보통/높음의 1회 지급량과 상세 일일 한도 갱신 |
| Minor 20 | 배정 저장소 읽기 실패 | 수정 | 초기 조회·재조회 오류 표시, 저장소 복구 후 재시도 |
| Minor 21 | 직접 작업 유형 유실 | 수정 | 제안 생성→배정→작업 관리까지 선택 유형 보존 |

## 실제 실행한 검사

| 검사 | 결과 | 환경·범위 |
| --- | --- | --- |
| `npm ci --offline --no-audit --no-fund` | 통과 | 잠금 파일 기준 537개 설치, 의존성/잠금 파일 변경 없음 |
| `npm run lint` | 통과 | 전체 프로젝트, 추가 회귀 스크립트 포함 |
| `npx --no-install tsc --noEmit` | 통과 | 전체 프로젝트 |
| `npm run build` | 통과 | Next.js 15.5.29, 16개 App Router 경로 |
| `node scripts/review-auth-regression.cjs` | 15/15 통과 | 실제 인증 함수 + 격리된 저장소 대역 |
| `node scripts/review-workspace-regression.cjs` | 21/21 통과 | 실제 운영 저장 함수 + 저장 실패·동시 호출·잠금 대역 |
| 사용자 Mac의 최신 브라우저 QA | 23/24 통과, 1건 실패 | label 수정 후 결과. 아래 탐색 동기화 수정 후 결과와 구분 |
| 기존 Pretendard 변경 | 보존 | 시작 시 기록한 8개 경로의 SHA-256/삭제 상태와 일치 |

실행 Node는 **v26.5.1**입니다. Node 22 바이너리가 없고 npm 레지스트리 다운로드가 `ENOTFOUND`로 실패했습니다. `.nvmrc`, 팀 CI, `package.json`, `package-lock.json`은 변경하지 않았으며 Node 22 실행은 미검증입니다.

운영 회귀 검사는 선택 없음/없는 ID 보호, 증빙 유형·누락, 모든 숫자 필드, 약관·정책 열, 마일리지, PG 권한·과거 키 제거, 저장소 읽기 실패, 차량 용량 변경, 동시 생성·수정, 배정 후 수정 차단, 작업 저장 실패·재시도·재배정 복구, 유형 보존을 검증했습니다. 이 테스트의 저장소/잠금 대역 결과를 두 개의 실제 브라우저 탭 검증으로 표시하지 않습니다.

## 최신 브라우저 검사: 성수 배차 후 탭 이동·새로고침

`/private/tmp/moduta-review7-browser-label-fix/results.json`의 실제 결과는 **23/24 통과**입니다. 이전 select label 조회 실패 7건은 해결됐으며, 남은 실패는 성수 배차 시나리오의 마지막 재배치 목록 복귀 단계입니다. 두 탭 생성·배정 후 수정 차단, 작업 저장 실패 후 재시도/새로고침 시 정확히 한 건 복구, 마장 경로·03호 보존, 직접 작업 유형·재배정, PG 대표 관리자 저장은 모두 통과했습니다.

실패 캡처 `06-failed.png`와 당시 스크립트·서버 기록을 대조했습니다.

| 확인 항목 | 실제 증거 |
| --- | --- |
| 마지막 새로고침 경로 | 서버 로그의 `/seoul/tasks`. 기존 결과에는 `page.url()`이 저장되지 않아 주소창 값을 직접 기록한 것은 아님 |
| 화면 제목·선택 탭 | 둘 다 `작업 관리` |
| 목록·검색·필터·페이지 | `작업 목록`, 검색어 없음(`작업 번호 검색`), `전체 보기`, 1페이지(6건 중 1–5건) |
| 새 성수 작업의 행 버튼 | `WK-20261203-014`, 같은 행에 `서준호`, `배정 완료` 표시 |
| 재배치 제안의 축약 버튼 | 이 캡처에는 제안 목록 자체가 없음. 앞선 242행의 동일한 정확한 이름 검사와 배정 상세 검사는 이미 통과 |

248행의 `재배치 제안` 링크 클릭 직후 249행에서 `page.reload()`를 호출해 Next.js 화면 전환과 새로고침이 경합했습니다. 서버에는 `/seoul/redistribution` 요청 다음에 `/seoul/tasks` 새로고침이 기록되어 있습니다. 제안이 필터로 숨겨지거나 전체 대여소명으로 바뀐 실패가 아니라, 작업 관리 화면에서 제안 목록을 찾은 테스트 문제입니다.

`scripts/review-browser-redistribution.cjs`의 해당 시나리오만 수정했습니다. 링크 클릭 후 `/seoul/redistribution` URL과 `재배치 제안` 제목을 기다리고 동일 성수 목록·상세를 확인한 뒤 새로고침합니다. 새로고침 후에도 경로·제목과 기존 배정/작업 검증을 유지합니다. 축약 버튼의 정확한 이름, 상차 6대·하차 4/2대, 서준호·성동 02호, 배정 완료, 작업 한 건 검증과 기존 timeout은 유지했습니다. 화면 코드와 목업 데이터는 변경하지 않았습니다.

이 수정 후 전체 24건 실행을 시도했으나 서버 시작이 `listen EPERM 127.0.0.1:3107`으로 차단되어 **시나리오는 0건 실행**됐습니다. 이는 24건 중 실패 결과가 아닌 준비 단계 차단이며, 수정 후 24/24 통과로 보고하지 않습니다. 시도 기록: `/private/tmp/moduta-review7-navigation-attempt`. 이번에 `node --check scripts/review-browser-redistribution.cjs`와 `npm run lint`는 Node v26.5.1에서 통과했습니다.

최신 23/24 원본과 기존 변경은 `/private/tmp/moduta-seongsu-navigation-baseline-20261209-171442`에 백업했습니다. 이번 변경은 해당 테스트와 이 문서 두 파일이며, 기존 Pretendard와 애플리케이션 수정은 보존합니다. Mac 재실행 명령은 다음과 같습니다.

```sh
cd '/Users/yusung/LG CNS/FinalProject/Develop/FrontEnd/admin-web-mockup'
MODUTA_QA_DIR='/private/tmp/moduta-review7-browser-navigation-fix' \
MODUTA_PLAYWRIGHT_PATH='/Users/yusung/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright' \
node scripts/review-browser-regression.cjs
```

## 이전 브라우저 검사와 공통 label 수정 (17/24 당시 기록)

사용자 Mac에서 실행한 실제 `results.json`을 먼저 확인했습니다. **24건 중 17건 통과, 7건 실패**이며, 실패는 모두 공통 ActionDialog의 select를 `getByLabel(..., { exact: true })`로 찾는 단계입니다.

- 작업 직접 생성의 `작업 유형`: 2건.
- 기사·차량 배정의 `배정 기사`: 3건.
- 제안 수정의 `출발 대여소`: 1건.
- PG 설정 변경의 `연동 환경`: 1건.

`03-failed.png`에는 열린 ‘작업 직접 생성’ 대화상자, 일치하는 제목, 렌더링된 ‘작업 유형’ select가 모두 보입니다. 실패 로그도 제목으로 대화상자를 찾은 다음 필드 조회에서 멈췄습니다. 기존 구조는 `<label><span>작업 유형</span><select>…</select></label>`로, 설치된 Playwright의 `getElementLabels → elementText`가 label 안 옵션 텍스트까지 모아 정확한 label 일치를 실패시킵니다. 이는 Chrome 접근성 트리 이름을 직접 측정한 결과와 구분합니다.

수정은 `action-dialog.tsx`와 `workspace.module.css`의 필드 마크업/배치 규칙에 한정했습니다. label과 select/input을 형제로 분리하고 `useId` 기반 고유 `id/htmlFor`로 연결했습니다. 제목 ID도 대화상자별로 고유합니다. 테스트의 기대값, 선택자, timeout은 변경하지 않았습니다.

실제 컴포넌트 4개를 HTML로 렌더링한 검사에서 select 6개의 label이 각각 `작업 유형`, `배정 기사`, `배정 차량`, `출발 대여소`, `도착 대여소`, `연동 환경`으로만 구성되고, ID 15개가 중복되지 않음을 확인했습니다. HTML 검사를 실제 브라우저 접근성 트리 검사로 표시하지 않습니다.

당시 수정 후 전체 브라우저 스크립트 실행은 이 환경의 `listen EPERM 127.0.0.1:3107`로 차단됐습니다. 별도의 Chrome 실행도 `SIGABRT`로 종료됐습니다. 이후 사용자 Mac에서 얻은 label 수정 후 23/24 결과는 위 최신 검사에 기록했습니다. 이전 실행 시도 기록은 `/private/tmp/moduta-review7-label-fix-attempt`에 있으며, 기존 17/24 결과는 덮어쓰지 않았습니다.

| 필수 브라우저 흐름 | label 수정 전 실제 결과 |
| --- | --- |
| 계정 검색 0건 보호 | 통과 |
| 예외별 증빙·확정 차단 | 통과 |
| 두 탭 생성·배정 후 수정 차단 | 필드 조회 실패로 배정/저장까지 미검증 |
| 부분 저장 실패 후 한 건 복구 | 필드 조회 실패로 배정/저장까지 미검증 |
| 성수 6대 → 뚝섬 4대·서울숲 2대 | 필드 조회 실패로 배정/저장까지 미검증 |
| 토큰 없는 재설정 차단·정상 링크 | 통과 |
| PG 권한 | 일반 담당자 버튼·저장 거절 통과, 대표 관리자 저장은 필드 조회 실패 |

원본 결과 경로: `/var/folders/g3/s_2lj70j5wv5tzhwvvv37f140000gn/T/moduta-review7-browser`. 추가 백업: `/private/tmp/moduta-dialog-label-baseline-20261209-170426/browser-before`. 기존 변경/폰트의 해시와 diff도 같은 백업 폴더에 보존했습니다.

`scripts/review-browser-regression.cjs`는 설치된 Playwright를 사용해 독립 컨텍스트에서 위 흐름과 인증 오류·모바일·재고를 검증하도록 준비했습니다. 기존 Chrome 프로필을 사용하지 않습니다. 3107 서버가 없으면 이 작업 폴더의 Next 개발 서버를 시작하고 종료합니다. Playwright는 프로젝트 의존성으로 추가하지 않았습니다.

```sh
MODUTA_PLAYWRIGHT_PATH=/설치된/playwright/패키지/경로 node scripts/review-browser-regression.cjs
```

결과와 캡처는 기본적으로 `os.tmpdir()/moduta-review7-browser`에 저장합니다. 수정 후 재실행은 `MODUTA_QA_DIR=/private/tmp/moduta-review7-browser-label-fix`를 지정해 이전 결과를 보존합니다. `MODUTA_QA_URL`, `MODUTA_CHROME_PATH`로 URL·Chrome 경로를 지정할 수 있습니다. 새 실제 실행 결과가 생성되면 이 기록을 갱신해야 합니다.

## 기존 변경과 이번 변경의 구분

기존 Pretendard 작업은 그대로 두었습니다: `public/fonts`의 Noto 삭제 2개와 Pretendard 추가 2개, `src/app/(legacy)/access/layout.tsx`, 같은 폴더 `page.tsx`, `src/app/globals.css`, `src/components/operations/platform-monitoring.module.css`.

이번 리뷰 수정:

- 인증: `src/lib/mock-auth.ts`, 새 `auth-query.ts`, `PasswordForm.tsx`, `Recovery.tsx`, `(auth)` 아래 login/forgot-password/sent/reset-password/complete의 페이지 5개.
- 운영 공통: `action-dialog.tsx`, `workspace.tsx`, `workspace.module.css`, `operations-shell.tsx`, `operations-shell.module.css`, `admin-design.ts`, `admin-fixtures.json`, `workspace-store.ts`.
- 재배치: `seoul/redistribution`의 assignments/page/proposal-workspace/proposals/redistribution.module.css 5개.
- 새 목업 도우미: `dialog-validation.ts`, `exception-evidence.ts`, `fleet.ts`, `inventory-series.ts`, `mock-storage.ts`, `redistribution-store.ts`.
- 회귀 검사: `scripts/review-auth-regression.cjs`, `review-workspace-regression.cjs`, 브라우저용 `review-browser-regression.cjs`, `review-browser-auth.cjs`, `review-browser-redistribution.cjs`.
- 문서: `docs/figma-coverage.md`, `docs/qa/full-mockup/results.md`, 이 기록.

로그인 사진, 인증 지도 SVG, 운영 로고, 기본 비밀번호 `1234`, 임시 비밀번호와 입력 규칙은 유지했습니다. 차량 용량은 기존 차량 관리 목록 기준(01=8, 02=10, 03=8, 04=6, 05=8대)으로 통일했고 원래 제안의 시드 배정은 유지했습니다.

## 백엔드 협의가 필요한 부분

- 실제 예외 증빙 출처·누락 시 승인 절차·요금/이용 시간 보정 정책. `EX-1203-001`의 신고 시각 `12.03 08:14:26`은 이번에 명시한 **시연용 로컬 증빙**이며 실제 신고나 확정 정책이 아닙니다.
- 실제 대표 관리자 권한 코드·인증 응답, PG 키의 서버 보관·검증 방식.
- 서버의 제안 충돌 처리, 배정/작업 원자성·멱등성, 차량 배정 가능 상태 정책.
- 실제 지급 한도 정책과 시행 시각의 적용 방식.

이번 변경은 현재 목업의 데이터·화면 일관성만 수정했습니다. 실제 API, 서버 권한/정산 정책, 폴링 또는 백엔드 변경은 추가하지 않았습니다.

- macOS 로컬 최종 브라우저 회귀 검사: 24/24 통과. 성수역 6대 분할 배정과 새로고침 후 상태 유지 확인.
