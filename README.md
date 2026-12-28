# 모두타 관리자 웹

행정안전부, 지자체, 플랫폼 운영진을 위한 Next.js 관리자 웹입니다. 지원 범위, API 번호, 미구현 항목과 검증 이력은 [관리자 웹 개발 기록](docs/admin-web-progress.md)에 정리했습니다.

## 로컬 실행

Node.js 22(`.nvmrc`)와 접근 가능한 Gateway, 관리자 계정이 필요합니다. 환경 파일이 없을 때 예시를 복사하고 실제 환경에 맞게 값을 설정합니다.

```bash
npm ci
cp -n .env.example .env.local
npm run dev
```

[관리자 로그인](http://localhost:3000/login)에서 발급받은 관리자 ID로 접속합니다. 인증에 실패하면 오류가 표시됩니다. 기존 시연 계정과 브라우저에 저장한 비밀번호는 사용하지 않습니다.

## 배포 및 세션 설정

아래 값은 Next 서버의 실행 시점에 전달합니다. 브라우저 환경 변수와 Docker 빌드 인자에는 넣지 않습니다.

| 서버 환경 변수 | 로컬 | 배포 환경 |
| --- | --- | --- |
| `ADMIN_WEB_LOCAL_MODE` | 예시 파일은 `true`이며 두 주소 모두 루프백이어야 합니다. | 생략 또는 `false` |
| `ADMIN_PLATFORM_PREVIEW` | 기본 false. 로컬 모드에서만 true 허용 | 생략 또는 false |
| `MODUTA_GATEWAY_URL` | `http://127.0.0.1:8080` | `http://gateway.central:8080` 필수. 경로·끝 슬래시 제외 |
| `ADMIN_WEB_ORIGIN` | `http://localhost:3000` | 사용자 브라우저의 HTTPS 원점 필수. 끝 슬래시 제외 |
| `TRUST_CLOUDFRONT_VIEWER_ADDRESS` | 기본 `false`로 루프백 모의 주소 사용 | 기본 `false`이면 로그인 차단. CloudFront 덮어쓰기와 직접 접근 차단, Gateway 신뢰 조건 합의 후에만 `true` |
| `ADMIN_SESSION_REDIS_URL` | 단일 프로세스는 공란, 로컬 공유 시험은 격리한 `redis://127.0.0.1:6379/0` | 미설정 |
| `ADMIN_SESSION_REDIS_HOST`, `ADMIN_SESSION_REDIS_PORT` | 로컬 URL과 혼용 금지 | 공통 ElastiCache 쓰기 DNS 필수, 포트 기본 6379 |
| `ADMIN_SESSION_REDIS_USERNAME` | 로컬 URL과 혼용 금지 | 전용 ACL 사용자 필수. default 사용 금지 |
| `ADMIN_SESSION_REDIS_PASSWORD`, `ADMIN_SESSION_ENCRYPTION_KEY` | 로컬 Redis도 암호화 키 필요 | Vault `moduta/demo/admin-web.central`에서 Secret으로 각각 주입. 두 Pod 동일 값 |

브라우저는 같은 출처의 `POST /internal/admin/{login,logout,session,password,run,ready}`만 호출합니다. Next가 Gateway 경로에 `/api`를 한 번 붙입니다. ACC-11은 보호 요청의 401 `GWY_TOKEN_EXPIRED`에만 서버가 실행합니다. 최초 변경 후 `/ready`에서 현재 소속의 `GET /api/admin/tenant/tenants/{tenantId}`를 즉시 확인하고 403 `GWY_READY_CHECK_PENDING`이면 약 10초 후 다시 확인합니다. 같은 소속 200에서 기존 세션을 유지합니다. 이 경로와 로그인·세션 응답은 캐시하지 않습니다.

배포 시 TLS 1.2 이상과 서버 인증서·호스트 이름 검증을 사용합니다. ACL 제안은 `on ~admin-web:* -@all +get +set +del +eval`입니다. AES-256-GCM 키는 독립적인 32바이트 난수의 표준 Base64 44자로, 패딩을 포함하고 줄바꿈을 제외합니다. 두 Pod가 동시에 같은 버전을 사용해야 합니다. 키 변경 및 이전 키 영역에서 전환할 때 재로그인을 안내합니다. 토큰·비밀번호·키를 로그나 저장소에 넣지 마세요. 세션과 갱신 잠금은 한 키에서 절대 만료와 30초 갱신 기한을 지킵니다. Redis 장애는 이용을 차단합니다. 메모리 세션은 로컬 모드를 명시하고 Redis 설정이 없을 때만 사용합니다.

### 배포 전 전송 보호와 로그아웃 점검

내부 Gateway 주소의 HTTP 연결에는 애플리케이션 계층 암호화가 없습니다. 클러스터 DNS와 Redis TLS만으로는 Next와 Gateway 사이의 관리자 비밀번호 및 Bearer 토큰을 보호할 수 없습니다. 이 구간에 상호 인증과 전송 암호화가 적용되는지 인프라·Gateway 담당자와 검증한 뒤 로그인 트래픽을 허용하세요. 투명한 mTLS 같은 보호 수단이 없다면 Gateway의 TLS 지원과 호출 주소를 먼저 협의해야 합니다.

최초 변경 도중 로그아웃이 시작되면 변경 결과를 기다려 새로 발급된 자격까지 종료합니다. 변경 전 식별자는 최대 60초 동안 로그아웃 요청을 새 세션으로 연결하는 용도로만 남습니다. 저장소 장애로 삭제를 확인하지 못한 경우 로그인 쿠키를 지우고, 로그아웃 경로 전용 HttpOnly 쿠키에 이전 임의 식별자를 보관합니다. 로그인 화면에서 복구 후 다시 종료할 수 있습니다. 재시도 전까지 서버의 이전 레코드는 남아 있을 수 있으며, 레코드만 사라진 경우에는 Account 종료를 확인했다고 표시하지 않습니다.

## 플랫폼 화면 확인

ROOT로 인증하면 `/platform`의 운영 개요와 `/platform/uptime`의 지자체별 운영시간을 볼 수 있습니다. 데이터 제공 전에는 카드와 차트 영역에 연동 준비 상태를 표시합니다. 기존 시연 화면은 두 원점이 루프백인 로컬 서버에서 `ADMIN_WEB_LOCAL_MODE=true`, `ADMIN_PLATFORM_PREVIEW=true`로 설정하고 재시작한 후 확인합니다. 로그인과 권한 검사는 동일합니다. 브라우저 검사에서는 격리된 모의 Gateway로 실제 계정 없이 두 표시 모드를 확인합니다.

## 검증

```bash
npm run lint
npx --no-install tsc --noEmit
npm test
node --test scripts/review-auth-regression.cjs scripts/platform-monitoring-regression.cjs
node scripts/review-workspace-regression.cjs
python3 -B ci/checks.py
npm run build
npm run test:browser
sh scripts/check-session-redis.sh
```

Python 검사는 3.11 이상을 사용합니다. 브라우저 검사는 설치된 Chrome, 빌드된 standalone 서버와 테스트 전용 로컬 HTTP Gateway를 사용합니다. 격리된 테스트용 Redis 주소를 `ADMIN_SESSION_REDIS_URL=redis://127.0.0.1:포트`로 주고 실행하면 두 Next 서버 사이의 갱신과 로그아웃도 확인합니다. Redis 검사는 Docker에서 호스트 포트 없이 임시 Redis 7.2와 Node 22를 띄워 ACL, 만료, 암호화, 동시 갱신, 연결 단절과 프로세스 강제 종료를 확인합니다. 실제 Gateway·ElastiCache·CloudFront 검증은 별도입니다. 개발 출력은 `.next-dev`, 프로덕션 출력은 `.next`입니다.

기존 디자인과 시연 기록은 [Figma 대조표](docs/figma-coverage.md), [기존 목업 검증](docs/qa/full-mockup/results.md), [모니터링 시안](docs/platform-monitoring.md)에 있습니다. 과거 화면의 시연 절차는 현재 API 연동 결과와 구분합니다. 공통 이미지와 한글 글꼴은 `public/auth/`, `public/brand/`, `public/moduta-auth-map.svg`, `public/fonts/`를 사용합니다.

## 협업과 검증

이 변경의 기준은 [공통 협업 규칙 개정본](https://github.com/MoDuTa/.github/blob/0f73a1af1716771f4b8ea62055ce777ae361db1b/CONTRIBUTING.md)입니다

- 작업 브랜치 예시: `feat/rental`, `fix/12-return-status`. WBS 번호는 필수가 아닙니다
- PR 제목 예시: `feat: 대여 기능 추가`, `fix(auth): 만료 처리 수정`
- 작업 중 커밋 메시지는 강제 검사하지 않으며, Squash 최종 커밋에는 PR 제목을 사용합니다
- 이슈는 PR 본문에서 연결하고, WBS·Jira 링크는 필요한 경우 참고 정보로 적습니다

### 규칙 전환 순서

[공통 규칙 PR #1](https://github.com/MoDuTa/.github/pull/1)을 먼저 승인·머지한 다음 이 저장소의 전환 PR을 반영합니다

공통 문서가 아직 머지되지 않은 검토 단계에서도 위 개정본을 기준으로 합니다. 기존 공통 문서의 WBS 필수·대괄호 PR 제목·중간 커밋 형식 강제 안내 대신, 이 절의 새 규칙을 적용합니다. 전환 PR이 반영되지 않은 다른 브랜치의 검사는 자동으로 바뀌지 않습니다
