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

### 현장 지도·재고

`/seoul/inventory`에서 소속 지자체의 재고를 네이버 도로 지도와 표로 확인합니다. [Dynamic Map 설정과 검증 방법](docs/pr4-naver-map.md)에 따라 `.env.local`의 `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID`에 공개 Client ID를 설정하고 localhost에서 실행하세요. 미설정·인증 실패·통신 장애 시에는 등록 좌표 분포도와 표를 사용할 수 있습니다. Client Secret은 사용하지 않습니다.

`GET /internal/map-config`가 Next 서버 실행 환경에서 공개 식별자 하나만 읽습니다. 설정 응답에는 `no-store`를 적용합니다. 이미지 빌드 시에는 값을 넣지 않습니다. 같은 이미지를 재사용할 때 컨테이너 실행 환경에서 설정하고 CloudFront에서 이 경로의 캐시를 끄세요. 배포 시에는 두 Pod에 같은 공개 설정을 주입하고 실제 관리자 웹 도메인을 NAVER Cloud Platform에 등록하세요.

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

브라우저의 인증·업무 요청은 같은 출처의 `POST /internal/admin/{login,logout,session,password,run,ready,staff-recovery}`로 보냅니다. Next가 Gateway 경로에 `/api`를 한 번 붙입니다. ACC-11은 보호 요청의 401 `GWY_TOKEN_EXPIRED`에만 서버가 실행합니다. 최초 변경 후 `/ready`에서 현재 소속의 `GET /api/admin/tenant/tenants/{tenantId}`를 즉시 확인하고 403 `GWY_READY_CHECK_PENDING`이면 약 10초 후 다시 확인합니다. 같은 소속 200에서 기존 세션을 유지합니다. 이 경로와 로그인·세션 응답은 캐시하지 않습니다.

배포 Redis 연결에는 TLS 1.2 이상과 서버 인증서·호스트 이름 검증을 사용합니다. [확정한 명령 권한](https://github.com/MoDuTa/backend/issues/212)은 `on ~admin-web:* -@all +get +set +del +eval`입니다. AES-256-GCM 키는 독립적인 32바이트 난수의 표준 Base64 44자로, 패딩을 포함하고 줄바꿈을 제외합니다. 두 Pod가 동시에 같은 버전을 사용해야 합니다. 키 변경 및 이전 키 영역에서 전환할 때 재로그인을 안내합니다. 토큰·비밀번호·키를 로그나 저장소에 넣지 마세요. 세션과 갱신 잠금은 한 키에서 절대 만료와 30초 갱신 기한을 지킵니다. Redis 장애는 이용을 차단합니다. 메모리 세션은 로컬 모드를 명시하고 Redis 설정이 없을 때만 사용합니다.

### 배포 전 전송 보호와 로그아웃 점검

내부 Gateway 주소의 HTTP 연결에는 애플리케이션 계층 암호화가 없습니다. 클러스터 DNS와 Redis TLS만으로는 Next와 Gateway 사이의 관리자 비밀번호 및 Bearer 토큰을 보호할 수 없습니다. 이 구간에 상호 인증과 전송 암호화가 적용되는지 인프라·Gateway 담당자와 검증한 뒤 로그인 트래픽을 허용하세요. [Gateway Service](https://github.com/MoDuTa/infra/blob/bc13212a0812a4f5f0062f5267e168aa02a22f93/kubernetes/common/gateway/service.yaml#L5-L13)는 HTTP 8080을 사용합니다. 저장소에서는 mTLS 등 동등한 전송 보호를 확인하지 못했습니다. 배포 전에 통신 상대 인증, 전송 암호화와 평문 우회 차단을 확인해야 합니다. 보호 수단이 없다면 Gateway의 TLS 지원과 호출 주소를 먼저 협의해야 합니다.

### 세션 유효성 확인

[백엔드 #271](https://github.com/MoDuTa/backend/issues/271)에서 2026-12-28에 확정한 `GET /api/me/gateway/sessions/current`를 Next 서버가 Bearer 인증으로 호출합니다. 초안의 `data.valid`는 `data.isValid`로 변경됐습니다. HTTP 200이고 `data.isValid === true`일 때만 기존 권한으로 접근을 허용합니다. 구형 응답, 잘못된 JSON·자료형, 200 이외의 2xx, 미배포 404와 일시 장애는 보호 화면을 차단하고 기존 세션으로 다시 확인하도록 안내합니다. Account 내부 API나 시민 전용 API로 우회하지 않습니다.

2026-12-28에 [백엔드 PR #278](https://github.com/MoDuTa/backend/pull/278)이 `develop`에 병합되어 #271이 종료됐습니다. 관리자 웹은 로컬 모의 Gateway와 Chrome에서 7개 역할, 구형 응답 차단 및 재확인, 세션 종료 감지를 검증했습니다. 실제 Gateway와 Account를 연결한 관리자 웹 검증은 아직 남아 있습니다. [검증 기록](docs/admin-web-progress.md#세션-유효성-및-예외-처리)을 참고하세요.

최초 진입과 새로고침은 서버에서 확인합니다. 이후 브라우저는 탭 복귀, 뒤로가기 캐시 복원, 활성 상태에서 60초마다 `POST /internal/admin/session`을 호출합니다. 비활성 탭에서는 주기 확인을 중단하고, 최근 업무 요청이 성공하면 다음 확인을 미룹니다. 준비 대기 중에는 소속 지자체 조회만 사용합니다. 세션이 만료된 서버 화면은 `GET /internal/admin/expired`를 거쳐 더 이상 유효하지 않은 쿠키만 정리합니다. 세션 확인의 성공·오류 응답 모두 `Cache-Control: no-store`를 적용합니다. 확인만으로 토큰을 교체하거나 세션 만료 시각을 연장하지 않습니다.

### 로그아웃과 장애 복구

- 새 로그인마다 임의 식별자로 구분된 HttpOnly 쿠키를 사용합니다. 기존 단일 쿠키 형식에서 전환할 때는 다시 로그인해야 합니다. HTTPS 환경에서는 Secure와 SameSite Strict를 적용합니다.
- 최초 비밀번호 변경 후 이전 세션의 승계 참조와 새 세션을 Redis에 함께 기록합니다. 변경 전 세션은 최대 60초 동안 직접 승계된 세션의 종료에만 사용할 수 있습니다. 먼저 로그아웃 요청이 기록되면 변경 담당 서버도 종료 처리를 이어받습니다.
- Redis가 응답하지 않으면 3.5초에 해당 명령을 실패시키고, 응답 대기 중 5초간 데이터가 없으면 연결을 폐기합니다. 다음 요청에서 다시 연결하고 AUTH를 수행합니다. 처리 중이던 명령은 자동 재전송하지 않습니다.
- 로그아웃을 접수하면 웹 접근과 갱신을 차단하고 AES-256-GCM으로 암호화한 종료 전용 기록을 남깁니다. 처리 서버의 권한은 최대 35초입니다. 담당 서버가 중단되면 유효한 재요청을 받은 다른 서버가 남은 시간 동안 종료를 이어받을 수 있습니다.
- 재시도는 최초 요청부터 **최대 60초**이며 세션 절대 만료나 승계 기한이 더 이르면 그 시각까지입니다. 재시도로 연장되지 않습니다. 로그인 화면에서 직접 다시 시도하세요. 저장소 장애 시에는 로그아웃 경로 전용 HttpOnly 복구 쿠키를 사용합니다. 응답 자체를 받지 못했다면 최초 탭의 컨텍스트와 원래 쿠키가 필요합니다. 주소의 프래그먼트만으로 다른 로그인 세션을 종료할 수 없습니다.
- ACC-12는 유효한 Access를 사용합니다. 만료되면 같은 세션의 현재 Refresh로 종료만 요청합니다. 전송 중 만료나 연결 실패 시 한 번만 재시도합니다. `ENDED`가 확인되지 않으면 기기나 서버에서 로그아웃이 끝났다고 안내하지 않습니다.
- Redis에 최초 요청을 기록하지 못하면 기존 세션이 만료되거나 Gateway가 거부할 때까지 남을 수 있습니다. 재요청이 없거나 복구 기한이 지나면 Account 종료를 보장할 수 없습니다.

## 관리자 업무 화면

| 업무 | 화면 | 요청·응답 및 권한 |
|---|---|---|
| 중앙·지자체·플랫폼 계정 및 배송기사 계정 | `/national/accounts`, `/seoul/accounts`, `/platform/accounts`, `/seoul/drivers` | [Account](docs/pr2-account.md) |
| 참여 지자체 등록, 대표 발급, 운영 준비, 활성화·재개 신청 및 처리 | `/national/tenants`, `/seoul/preparation` | [Tenant](docs/pr2-tenant.md) |
| 플랫폼 약관, 지자체 원문·요금·운영시간, 이용권 상품 | `/national/terms`, `/seoul/policies`, `/seoul/policies?view=products` | [Policy](docs/pr2-policy.md) |
| 지자체·행안부 자전거 조회, 자전거 등록과 단말 관리 | `/seoul/bicycles`, `/national/bicycles` | [Bike](docs/pr3-assets.md) |
| 대여소·비콘 점검과 네이버 도로 지도·재고 | `/seoul/stations`, `/seoul/beacons`, `/seoul/inventory` | [Station](docs/pr3-stations.md) |
| 현장 운영, 정비센터, 관할·기사 소속, 재배치 출발 시간 | `/seoul`, `/seoul/centers`, `/seoul/redistribution` | [FieldOps](docs/pr3-field-ops.md) |
| 지자체 신고·반납 보정, 행안부 미처리 집계와 인계 | `/seoul/reports`, `/national/reports` | [Report](docs/pr3-reports.md) |
| 운영진 시뮬레이터 상태와 이력 조회 | `/platform/simulator` | [Simulator](docs/pr3-assets.md) |

업무 화면은 정상 로그인 후 역할에 따라 표시됩니다. `/seoul`은 기존 화면 주소이며 실제 지자체는 세션에서 결정됩니다. 로그인한 이용자의 업무 권한과 입력을 확인한 다음 등록된 101개 명령만 `POST /internal/admin/run`에서 전달합니다. 변경 요청은 실제 서버에 반영될 수 있으므로 연동 검사에는 허가된 로컬 테스트 데이터만 사용하세요.

관리자 웹 `085bc77`과 백엔드 `a4b202e`까지 대조해 [업무 API 대조표](docs/pr3-api-coverage.md)에 기존 59개와 추가 42개 명령을 정리했습니다. 메서드와 경로 조합은 99개입니다. 대여소 정보·운영 상태·긴급 중지의 세 명령이 같은 PATCH를 사용합니다.

현장 지도는 지자체 전체 대여소를 순차 조회합니다. 이름·번호, 운영·재고 상태를 조회하면 지도와 목록, 요약 카드가 같은 결과를 표시합니다. 부분 집계 중에는 수신한 지점만 집계합니다. 묶음을 누르면 확대되고 같은 좌표는 순서대로 선택됩니다. 키보드로 마커와 묶음을 선택할 때는 Enter 또는 Space를 사용합니다. 선택한 지점의 주소·거치대 수와 재고 시각은 상세 조회로 확인합니다. 목록과 상세가 다르면 **목록 다시 조회**로 확인하세요. 대여소 관리의 전체 지도는 기존 좌표 분포도를 유지합니다.

### 지역 업무를 이용할 수 없을 때

- `404 GWY_TENANT_NOT_FOUND`면 지자체 번호를 확인하세요. `410 GWY_TENANT_REMOVED`는 지역 차단·철거에 공통으로 쓰이므로 두 상태를 추측하지 않습니다.
- 두 경우 모두 해당 화면의 추가 조회와 변경을 중단하고 이전 결과를 지웁니다. 로그인과 독립된 중앙 업무는 유지합니다. 중앙 관리자는 다른 지자체를 선택할 수 있습니다. 소속이 고정된 경우 운영 상태를 확인하세요.
- 변경 도중 중단됐다면 업무 재개 후 최신 결과를 먼저 확인하세요. 일반 404, 권한 오류, 통신 장애는 [별도로 처리](docs/pr3-api-coverage.md#지역-상태와-화면-처리)합니다.

### 처리 결과를 확인할 수 없을 때

- 성공 응답을 해석하지 못하거나 응답 전달이 끊겼을 때, 또는 `GWY_TENANT_MISMATCH`로 응답이 차단됐을 때 자동으로 다시 제출하지 않습니다. 소속이 다른 응답은 계속 차단합니다. 입력 오류와 명시적인 업무 거절은 사유를 확인하고 수정합니다.
- 계정 발급·교체·재발급은 대화상자에서 **처리 결과 확인**을 누릅니다. 창을 닫거나 다시 로그인한 경우 해당 목록의 **미확인 요청 확인**에서 이어갑니다. 같은 관리자·역할·소속만 조회할 수 있습니다. 교체·재발급은 대상 이름과 로그인 ID, 업무 종류, 요청 번호를 확인하세요. 대상 번호가 있는 요청에서 상세를 확인할 수 없으면 재제출할 수 없습니다. Account가 미접수를 확인한 경우에만 같은 번호로 처음과 동일한 입력을 제출합니다. [결과 확인과 제한](docs/pr2-account.md#미확인-요청-복구)
- 다른 탭에서 처리 중이면 잠시 후 결과를 다시 확인하세요. 완료를 확인한 요청은 마지막 제출부터 24시간 동안 번호와 만료 시각만 보관하여 같은 번호의 재제출을 차단합니다.
- 미접수 확인 후에는 원 요청을 보관한 채 별도 계정 업무를 진행할 수 있습니다. 같은 종류의 신규 발급과 같은 계정의 교체·재발급은 중복을 막습니다. 원 요청을 그만 추적하려면 마지막 제출 60초 후 **미접수 요청 종료 → 다시 조회하고 종료**를 선택하세요. 다시 미접수로 확인돼야 웹 복구가 종료됩니다. 서버 요청은 취소되지 않으므로 새 작업 전에 최신 상태를 확인하세요.
- 활성화·재개 신청은 이력 탭에서 돌아오거나 화면 안에서 새로고침해도 미확인 요청의 사유와 키를 유지합니다. 재시도 전 소속과 대기 요청을 다시 확인합니다. 브라우저 문서를 새로 불러온 경우에는 요청 목록부터 확인하세요.
- 약관·정책 검토에 충돌이 있어도 후속 예약 원문과 시각을 유지합니다. 시행일 등 직접 변경 내용을 수정하면 서버에 검토 대상을 다시 확인합니다. 제외된 초안은 보내지 않고 다시 대상이 되면 복원합니다. 저장 결과가 검토한 예약·원문·요약·운영 규칙·이용권 구성과 다르면 완료로 표시하지 않습니다.
- 약관은 저장 후 버전별 상세에서 원문과 요약을 대조합니다. **약관 상세 다시 확인**은 조회만 수행합니다. 저장 결과가 불확실하면 새 요청을 보내기 전에 창을 닫고 목록의 **조회**와 버전 상세에서 실제 반영 여부를 확인하세요.
- 이용권 판매 중지 시 시행 직전 가격을 입력하세요. 교체할 인상 예약의 가격은 기준에서 제외합니다. 선행 예약이 있을 수 있으므로 예약 변경의 최종 판정은 [POL-14 검토 결과](docs/pr2-policy.md)를 따릅니다.

- 자전거·대여소·센터 등록 결과가 불분명하면 대화상자에서 같은 입력과 요청 번호로 재확인합니다. 창을 닫은 후에는 등록 목록을 먼저 조회하세요.
- 사고 단말 차단 응답이 불분명하면 해당 창에서 **차단 결과 확인**을 누르세요. 원래 입력과 요청 번호를 유지합니다. 차단 확인 후 목록과 상세를 새로 읽습니다. 상세에 오류가 나면 차단을 다시 제출하지 말고 상세만 다시 조회하세요. 창을 닫았다면 최신 연결 상태부터 확인하세요.
- 센터 원장의 필수 정보가 빠진 행은 **다시 조회**로 확인하세요. 기사 소속을 저장하기 직전에 대상 센터와 기사의 최신 소속·업무·적재 상태를 확인합니다. 변경 또는 조회 오류가 있으면 저장을 중단합니다.
- 반납 보정은 최초 요청 대여소와 해당 결정 이력·수락 결과의 대여소를 비교합니다. 반납처가 일치하지 않으면 **반납 대여소 비교**에서 신고·결정 번호와 최초 요청, 결정 이력, 수락 결과의 대여소 번호를 확인하세요. 같은 결정인지 확인할 수 없으면 비교 정보가 표시되지 않습니다. **다시 시도**는 상세만 재조회하며 보정을 다시 제출하지 않습니다. 요금 차수만 있는 정정 접수와 반납처를 기록하지 않는 도난 전환 종료 건은 상세와 결정 이력을 확인할 수 있습니다. 두 경우 모두 반납처 확정 안내와 재결정은 제공하지 않습니다. 거절 시 서버 사유를 확인하세요. 결과 확인 중이면 서버가 기본적으로 결정 저장 후 약 10~20분 사이에 첫 정기 재확인을 시도합니다. 완료 시각은 보장되지 않습니다. **상세 새로고침**으로 이력을 확인할 수 있습니다.
- 반납 보정과 함께 보낸 공개 답변이 수락 응답과 다르거나 답변 시각을 확인할 수 없으면 **최신 공개 답변**을 확인해 주세요. 요금 정정 접수와 도난 전환의 반납처 안내는 결정 이력에 함께 남습니다. 답변을 보내지 않았거나 답변과 시각이 정상 확인된 경우에는 변경 경고가 표시되지 않습니다.

`npm run test:browser`는 업무·인증용 모의 Gateway와 임시 Next 서버를 실행합니다. 지도 반복 검사는 공개 식별자가 없는 대체 화면과 로컬 모의 SDK를 사용합니다. 이 검사는 실제 백엔드에 데이터를 등록하지 않습니다. 조회 실패·재시도, 소속 차단, 계정·지자체 발급, 활성화 신청과 처리, 약관·운영 정책·상품 검토 및 저장, 자산·지도·센터·기사 소속·출발 시간, 신고 처리와 시뮬레이터 조회를 확인합니다.

## 플랫폼 화면 확인

행안부와 지자체의 기존 목업 소스와 디자인 자산을 보존합니다. 현재 대여소와 이용 상태 이력, AI 예측, 재배치 작업 배정·회수·정비 등 관련 관리자 API가 준비되지 않은 기능은 준비 상태로 표시합니다. 미리보기 설정은 ROOT에만 적용합니다.

ROOT로 인증하면 `/platform`의 운영 개요와 `/platform/uptime`의 지자체별 운영시간을 볼 수 있습니다. 데이터 제공 전에는 카드와 차트 영역에 연동 준비 상태를 표시합니다. 기존 시연 화면은 두 원점이 루프백인 로컬 서버에서 `ADMIN_WEB_LOCAL_MODE=true`, `ADMIN_PLATFORM_PREVIEW=true`로 설정하고 재시작한 후 확인합니다. 로그인과 권한 검사는 동일합니다. 브라우저 검사에서는 격리된 모의 Gateway로 실제 계정 없이 두 표시 모드를 확인합니다.

## 검증

```bash
npm ci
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

[PR 3 로컬 검사](docs/admin-web-progress.md#pr-3-로컬-검사)에서 자동화 456건(단위 344건 포함), Chrome 단일 서버 65개 항목·공유 Redis 두 서버 68개 항목, 격리 Redis 14개 항목, linux/amd64 Docker 이미지의 비루트 기동·HTTP·정적 파일·OCI 검사가 통과했습니다. 실제 Chrome과 Next.js를 사용했고 업무 API는 로컬 모의 Gateway로 확인했습니다. 실제 백엔드와 연동한 검증은 남아 있습니다.

[PR #15 로컬 검사](docs/admin-web-progress.md#pr-2-로컬-검사)에서 단위 201건과 인증·플랫폼·작업 공간·CI 정책 112건이 통과했습니다. 별도로 Chrome 단일 서버 33개 항목, 공유 Redis 두 서버 36개 항목, 격리 Redis 14개 항목과 Docker 이미지 검사를 통과했습니다. Chrome은 모의 Gateway를 사용했으며 실제 Gateway·Account·Tenant·Policy 통합은 미검증입니다.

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
