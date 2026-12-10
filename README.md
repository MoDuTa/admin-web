# 모두타 관리자 웹 목업

`mockup/admin-web`은 현재 로컬에서 시연하는 행안부·지자체·플랫폼 운영진의 클릭형 목업 전체를 공유하는 브랜치입니다. Next.js App Router, TypeScript, Tailwind CSS와 기존 UI 컴포넌트를 사용합니다. 실제 API·메일 서버·백엔드 환경 변수 없이 실행됩니다.

## 로컬 실행

Node.js 22 (`.nvmrc`)에서 실행합니다.

```bash
git clone --branch mockup/admin-web https://github.com/MoDuTa/admin-web.git
cd admin-web
npm ci
npm run dev
```

[http://localhost:3000/login](http://localhost:3000/login)을 엽니다. 이미 저장소가 있다면 `git fetch origin` 후 `git switch mockup/admin-web`으로 전환합니다.

```bash
npm run lint
npm run build
npm run start
```

개발 출력은 `.next-dev`, 프로덕션 빌드 출력은 `.next`입니다. Webpack 기반 `next build`와 원격 develop의 standalone·Docker·CI 설정을 함께 사용합니다.

## 테스트 계정

| 역할 | 로그인 ID | 비밀번호 | 소속 | 첫 화면 |
| --- | --- | --- | --- | --- |
| 행안부 관리자 | `central.ops` | `1234` | 행정안전부 | `/national` |
| 지자체 관리자 | `sd.operator` | `1234` | 서울특별시 | `/seoul` |
| 플랫폼 운영진 | `platform.ops` | `1234` | 모두타 운영센터 | `/platform` |

ID로 역할과 소속을 판단합니다. 최초 비밀번호 변경용 계정은 `central.first`, `sd.admin`, `platform.first`이고 임시 비밀번호는 `Temp!2026`입니다. 변경 완료 후 각 역할의 첫 화면으로 이동합니다. 비밀번호 변경 규칙은 기존 목업 그대로입니다.

업무 이메일은 계정 ID 뒤에 `@moduta.example`을 붙입니다. 비밀번호 재설정은 **비밀번호를 잊으셨나요? → 링크 요청 → 메일 발송 안내의 모의 링크 → 새 비밀번호 → 저장 완료**로 시연합니다. 실제 메일은 발송하지 않습니다.

로그인은 탭의 sessionStorage, 비밀번호 변경·등록·배정은 브라우저의 localStorage에 저장됩니다. 기존에 비밀번호를 바꾼 계정은 변경한 값을 사용합니다. 초기 데이터로 시연하려면 새 비공개 브라우징 세션을 사용하세요. `localhost`와 `127.0.0.1`은 서로 다른 저장소를 사용합니다. 개인 브라우저 저장소는 브랜치에 포함되지 않습니다.

## 전체 목업 범위와 대표 흐름

- **공통 인증:** 역할별 로그인, 최초 변경, 재설정 전체 과정. 로그인은 한강 자전거 사진, 비밀번호 화면은 로고가 포함된 지도 SVG를 사용합니다.
- **행안부:** 전국 운영 현황, 참여 지자체, 이용 통계, 데이터 연동, 마일리지 예산·지급 기준, 약관. 도시 단위 테넌트 등록·연동 준비·활성화·상태 변경·대표 계정 재발급과 7개 고정 메뉴를 포함합니다.
- **지자체:** 현장 운영, 재고·이용·정산, 재배치·작업·신고·보정, 자산·정책, 권한·계정과 5개 고정 메뉴를 포함합니다.
- **플랫폼:** 밝은 서비스 모니터링, 운영시간, 헬스체크, 트래픽 분석, 서킷 브레이커, 장애 이력과 기존 6개 메뉴를 포함합니다.
- **공통 작업:** 표의 행 선택·상세·검색·필터·탭·등록·수정·배정. ActionDialog의 배경 스크롤 잠금, 가운데 폼 스크롤, 닫기 후 위치·포커스 복원을 포함합니다.
- **기존 출입 관리 예시:** `/access`에 보존했습니다.

행안부는 **참여 지자체 → 테넌트 등록**에서 새 도시를 입력해 목록·상세를 확인합니다. 등록 직후 상태는 기존 목업의 **준비 중**을 유지합니다.

지자체는 **서울시 현장 운영 → 지금 처리할 일의 뚝섬역·서울숲 6대 배차 → 기사·차량 배정**에서 **서준호 / 성동 02호**를 선택합니다. 성수역 상차 6대, 뚝섬역 하차 4대, 서울숲 하차 2대가 목록·상세·작업 관리에 반영되고 새로고침 뒤에도 유지됩니다.

플랫폼은 `/platform`에서 **서울 기본 → 감지 시각 보기(10:28) → 현재 시각으로 → 대전 → 서울**을 누릅니다. 수치·차트 선택선과 점·오른쪽 정보·장애 기록이 함께 바뀝니다. [모니터링 시안·데이터 설명](docs/platform-monitoring.md)을 참고하세요. 헬스체크의 도시 선택, 트래픽 분석의 기간·서비스 전환도 포함합니다.

## 코드·자산과 검증 기록

| 위치 | 내용 |
| --- | --- |
| `src/app/(auth)/`, `src/components/auth/` | 인증 화면과 공통 이미지 패널 |
| `src/app/(operations)/`, `src/components/dashboards/` | 세 역할의 전체 라우트와 대시보드 |
| `src/components/operations/` | 운영 셸, 탭, 표·상세, 공통 대화상자, 모니터링 |
| `src/lib/` | 전체 Figma fixture, 역할·라우트 매핑, 도시 테넌트, 목업 계정·저장소·시계열 |
| `public/auth/riverside-bicycle.jpg` | 로그인 왼쪽 사진 |
| `public/moduta-auth-map.svg` | 비밀번호 화면의 지도와 로고 |
| `public/brand/moduta-transparent.svg` | 운영 화면의 투명 로고 |
| `public/fonts/` | 로컬 한글 폰트와 라이선스 |

[Figma 프레임별 구현 대조표](docs/figma-coverage.md), [전체 목업 검증 기록](docs/qa/full-mockup/results.md), [밝은 플랫폼 화면 캡처](docs/qa/platform-monitoring/results.md)를 제공합니다. 과거 인증 검증은 `docs/qa/2026-12-08/`에 날짜별로 보존합니다.

빌드 산출물, node_modules, .DS_Store, 환경 변수·비밀값과 개인 편집기 변경은 공유 변경에 포함하지 않습니다.

## 협업과 검증

이 변경의 기준은 [공통 협업 규칙 개정본](https://github.com/MoDuTa/.github/blob/0f73a1af1716771f4b8ea62055ce777ae361db1b/CONTRIBUTING.md)입니다

- 작업 브랜치 예시: `feat/rental`, `fix/12-return-status`. WBS 번호는 필수가 아닙니다
- PR 제목 예시: `feat: 대여 기능 추가`, `fix(auth): 만료 처리 수정`
- 작업 중 커밋 메시지는 강제 검사하지 않으며, Squash 최종 커밋에는 PR 제목을 사용합니다
- 이슈는 PR 본문에서 연결하고, WBS·Jira 링크는 필요한 경우 참고 정보로 적습니다

### 규칙 전환 순서

[공통 규칙 PR #1](https://github.com/MoDuTa/.github/pull/1)을 먼저 승인·머지한 다음 이 저장소의 전환 PR을 반영합니다

공통 문서가 아직 머지되지 않은 검토 단계에서도 위 개정본을 기준으로 합니다. 기존 공통 문서의 WBS 필수·대괄호 PR 제목·중간 커밋 형식 강제 안내 대신, 이 절의 새 규칙을 적용합니다. 전환 PR이 반영되지 않은 다른 브랜치의 검사는 자동으로 바뀌지 않습니다
