# PR 2 관리자와 배송기사 계정

백엔드 develop `9e1da74`의 `docs/account/Account_API명세서.md`, Account의 `api/admin`·`api/central`·`api/ops` 컨트롤러와 DTO·매퍼, `application/staff` 구현을 `gateway/src/main/resources/routes.yaml`과 대조했다. 기존 업무 코드의 계정 명령 31개를 재사용한다. 지자체 명령은 별도 등록하고, 지자체 상세의 대표 계정 조회는 Account가 제공하므로 31개에 한 번만 포함한다.

## 화면과 접근 범위

| 화면 ID 및 경로 | API-ACC 번호 | 조회와 변경 범위 |
|---|---|---|
| `290:9718` 행안부 `/national/accounts` | 43~45, 47~50 | CENTRAL_MASTER는 중앙 담당자·청구 운영 담당자·지자체 대표를 조회한다. 앞의 두 역할만 발급·중지·재개할 수 있다. 대표는 교체·재발급이 가능하다. CENTRAL_GENERAL은 지자체 대표만 조회한다. |
| `290:9187` 참여 지자체 `/national/tenants` | 46 | 중앙 두 역할 모두 지자체 대표 발급 여부를 조회한다. 대표 신규 발급은 지자체 API에서 처리한다. |
| L-34 `290:14021` 지자체 `/seoul/accounts` | 27~32, 41 | TENANT_MASTER는 소속 대표와 담당자를 조회하고 담당자만 변경한다. TENANT_GENERAL은 소속 대표만 조회한다. |
| L-35 `290:14258` 배송기사 `/seoul/drivers` | 33~39, 41 | TENANT_MASTER만 소속 기사 계정을 조회·변경한다. |
| 플랫폼 계정 `/platform/accounts` | 51~53, 65~70 | ROOT만 계정 운영 담당자를 조회·관리하고 중앙 대표를 발급·교체·재발급한다. 현행 `screenRoutes`에 별도 노드 ID가 없다. |

ACCOUNT_OPERATOR와 BILLING_OPERATOR는 위 계정 명령을 사용할 수 없다. 일반 세션만 허용한다. 지자체 관리자의 조회 범위는 Gateway가 전달하는 로그인 소속으로 결정한다. 목록에서 다른 소속이나 허용하지 않은 역할을 발견하면 표시를 차단한다. 소속이 없는 응답 형식은 아래 표와 같다. 지자체별 격리의 최종 판정은 서버의 `StaffScope`와 대상 계정 조회가 담당한다.

## 명령과 외부 경로

브라우저가 `POST /internal/admin/run`으로 명령을 보내면 서버가 아래 경로 앞에 `/api`를 한 번 붙인다. RT-GWY-69~73 모두 `CENTRAL`·`SESSION`이다. 화면에서 라우팅용 `X-Tenant-ID`나 별도 `Idempotency-Key`를 지정하지 않는다. RT-GWY-69와 71은 각각 지자체·중앙 관리자 조회, 70과 72는 각 대표 권한, 73은 ROOT 권한이다. 배송기사 조회도 70을 사용한다.

| 업무 | 지자체 `adminStaff` | 중앙 `centralStaff` | ROOT `opsStaff` |
|---|---|---|---|
| 기본 경로 | `/admin/account/admins` | `/central/account/admins` | `/ops/account/operators` |
| `Issue` POST 기본 경로 | 27 | 43 | 65 |
| `List` GET 기본 경로 | 28 | 44 | 66 |
| `Detail` GET `/{accountId}` | 29 | 45 | 67 |
| `Stop` POST `/{accountId}/stops` | 30 | 47 | 68 |
| `Resume` POST `/{accountId}/resumes` | 31 | 48 | 69 |
| `Reissue` POST `/{accountId}/reissues` | 32 | 49 | 70 |
| `Result` GET 발급·변경 결과 | 41 | 50 | 53 |

명령명은 열과 행을 합쳐 `adminStaffIssue`처럼 쓴다. 결과 조회는 기본 경로의 마지막 자원을 `staff-requests/{requestId}`로 바꾼다.

| API-ACC | 명령 | 메서드와 경로 | 요청 또는 응답의 차이 |
|---|---|---|---|
| 33 | `driverIssue` | POST `/admin/account/drivers` | 발급 입력에 `phone` 필수 |
| 34 | `driverList` | GET `/admin/account/drivers` | `STOPPING` 필터 추가 |
| 35 | `driverDetail` | GET `/admin/account/drivers/{driverId}` | `currentStopRequestId`, `lastStopRequest` 포함 |
| 36 | `driverStopResult` | GET `/admin/account/drivers/{driverId}/stop-result` | 요청 이력이 없으면 `data: null`. 있으면 `stopRequestId`, `requestedAt`, `status`, `stopReason`, `rejectReason`, `loadCount` |
| 37 | `driverEdit` | PATCH `/admin/account/drivers/{driverId}` | 바뀐 `name`·`phone`만 전송. 최소 하나가 필요하다. 응답은 `driverId`, `name`, `phone`, `status`, `accountVersion` |
| 38 | `driverResume` | POST `/admin/account/drivers/{driverId}/resumes` | 현재 중지 번호를 `stopRequestId`로 보낸다. 응답은 `driverId`, `status`, `resumedStopRequestId`, `accountVersion` |
| 39 | `driverReissue` | POST `/admin/account/drivers/{driverId}/reissues` | 재발급만 허용. 응답에는 이름을 포함하지 않는다. |
| 46 | `tenantMasterDetail` | GET `/central/account/tenant-masters/{tenantId}` | `tenantId`, `isIssued`, `accountId`, `loginId`, `name`. 미발급 시 뒤의 세 값은 null |
| 51 | `masterIssue` | POST `/ops/account/central-masters` | `name`만 전달. 중앙 대표의 유일성을 서버가 보장한다. 발급 요청 번호·결과 조회가 없다. |
| 52 | `masterReissue` | POST `/ops/account/central-masters/reissues` | 교체·재발급 결과 조회 시 대상 계정 번호 생략 |

## 조회 및 처리 규칙

- 목록은 이름 일부 `name` 1~30자, 아이디 앞부분 `loginId` 1~40자, `status` 사용 중·사용 중지를 지원한다. 중앙만 `roleCode`와 001~999의 `tenantId`를 검색할 수 있다. 정렬은 발급일과 계정 번호의 내림차순으로 고정된다. `size`는 1~100, 서버 기본 20, 화면 10이다. `page.nextCursor`를 다음 `cursor`로 보내고 검색 변경 시 이전 커서를 버린다. 표시 수와 상태별 수는 현재 페이지 기준이며 최초 변경 대기 수는 상태별 수와 겹칠 수 있다.
- 공통 목록 응답은 `accountId`, `loginId`, `name`, `roleCode`, `status`, `isChangeRequired`, `issuedAt`이다. 중앙 목록에만 `tenantId`가 있다. 상세는 `updatedAt`, `stopReason`, `temporaryExpiresAt`, 관리자 `stateVersion`을 포함한다. 지자체·중앙 관리자 상세는 `tenantId`도 제공한다. 기사는 목록과 상세 모두 `driverId`와 `phone`을 사용하며 `accountId`, `tenantId`, `roleCode`가 없다.
- 발급은 이름 2~30자와 UUIDv7 `issueRequestId`를 보낸다. 중앙은 `roleCode`를 CENTRAL_GENERAL 또는 BILLING_OPERATOR로 지정한다. 기사 연락처는 숫자 10~11자리다. 응답은 계정 번호, 로그인 ID, 이름, `temporaryPassword`, `temporaryExpiresAt`이 기본이다. 중앙 담당자는 역할도 반환한다. 51을 제외한 `result`는 ISSUED 또는 ALREADY_ISSUED다. 이미 발급한 요청에 비밀번호를 다시 표시하지 않는다. HTTP 200, 발급 대상·역할, 최초 발급의 임시 비밀번호와 만료 시각을 확인한다. 결과 조회가 NOT_RECEIVED여도 기존 계정 식별자가 있으면 재제출을 막는다.
- 관리자 중지·재개는 상세에서 받은 0 이상의 안전한 정수 `stateVersion`을 `expectedStateVersion`으로 보낸다. 응답의 `accountId`, `status`를 대조한 뒤 상세를 다시 읽는다. ADMIN 사유의 중지만 재개한다. 기사 중지 결과는 PENDING·CONFIRMED·RESTORED를 구분한다.
- 사용 중인 계정의 교체·재발급에는 UUIDv7 `changeRequestId`와 `reason` 5~200자가 필요하다. `action` REPLACE일 때만 `newName`을 넣는다. REISSUE는 이름을 생략한다. 청구 운영 담당자는 교체할 수 없고 계정 운영 담당자·기사는 `action`과 `newName` 모두 보내지 않는다. `result`는 DONE 또는 PROCESSING이다. `isPasswordWithheld`가 참이면 최신 자격을 확인하라는 안내를 표시한다. 임시 비밀번호는 발급·변경 응답에서만 일시적으로 표시한다.
- 발급·변경의 응답 유실 또는 처리 중에는 자동으로 다시 제출하지 않는다. 조회에는 `action` ISSUE_ADMIN·ISSUE_DRIVER·REISSUE·REPLACE를 사용한다. 교체·재발급은 중앙 대표를 제외하고 `targetAccountId`도 필요하다. 결과 조회의 DONE은 기사도 `accountId`로 반환하며 비밀번호를 제공하지 않는다. PROCESSING은 다시 조회하고 NOT_RECEIVED일 때만 처음 입력한 내용과 같은 번호로 수동 재제출한다. 결과 조회가 없는 명령은 응답 유실 시 창을 닫고 현황을 확인한다.
- 다른 소속·미존재는 `ACC_ACCOUNT_NOT_FOUND`, 버전·상태 충돌은 `ACC_STATE_VERSION_MISMATCH`·`ACC_STATE_NOT_ALLOWED`, 중지 충돌은 `ACC_STOP_REQUEST_MISMATCH`·`ACC_DRIVER_STOP_IN_PROGRESS`가 대표적이다. 운영 담당자 중지 시 `ACC_OPERATOR_ASSIGNMENT_REMAINS`, 중앙 대표 중복 시 `ACC_CENTRAL_MASTER_EXISTS`가 발생할 수 있다. 관리 가능 상태는 READY·ACTIVE·PAUSED이며 `ACC_TENANT_NOT_MANAGEABLE`·`ACC_TENANT_CHECK_UNAVAILABLE`을 성공 처리하지 않는다. 요청 번호 충돌·결과 미확인·세션 동기화 실패는 `ACC_REQUEST_CONFLICT`·`ACC_RESULT_UNCONFIRMED`·`ACC_SESSION_SYNC_FAILED`로 구분한다.

## 미확인 요청 복구

1. 정상 세션에서 발급·교체·재발급을 요청하면 Next 서버가 역할과 명령, 입력을 확인하고 Gateway 전송 전에 복구 기록을 남긴다. 중복 요청은 Redis의 기존 암호문과 비교해 차단한다. 성공 본문의 해석 실패, 통신 장애, 세션 종료, `GWY_TENANT_MISMATCH`로 결과가 차단된 경우 자동 재전송하지 않는다. 명시적 입력 거절은 기록을 정리한다.
2. 대화상자에서 **처리 결과 확인**을 선택한다. 창을 닫거나 재로그인했다면 해당 계정 목록의 **미확인 요청 확인**을 사용한다. Next 내부 `POST /internal/admin/staff-recovery`는 기존 세션·출처 검증 후 본인 요청 식별정보를 조회하거나 확인이 끝난 기록을 정리한다. 업무 결과는 기존 ACC-41·50·53을 `/internal/admin/run`으로 조회한다. 별도의 백엔드 API나 권한을 추가하지 않았다.
3. `PROCESSING`과 조회 장애에는 조회만 다시 한다. `NOT_RECEIVED`가 확인돼야 원 요청과 같은 번호·대상·작업·본문을 수동 제출할 수 있다. 대화상자에 원 요청이 남아 있으면 그대로 사용한다. 다시 열었다면 같은 값을 입력하고 서버가 입력 대조값을 검증한다. 다른 내용이나 동시 재제출은 Gateway 호출 전에 차단한다. 재제출 도중 다른 재발급과 충돌하면 `ACC_REISSUE_IN_PROGRESS`를 안내하고 원 번호로 다시 조회한다.
4. 발급·교체·재발급 성공이나 결과 조회 `DONE`을 검증하고 브라우저가 확인하면 복구 목록에서 제거한다. 미접수 종료와 마찬가지로 해당 번호와 기존 만료 시각만 남긴다. 다른 탭에서 그 번호로 결과를 다시 조회하거나 재제출하면 업무 API로 전달하기 전에 `409 ADMIN_STAFF_ENDED`로 차단한다. 별개의 신규 업무는 진행할 수 있다. 조회 API는 임시 비밀번호를 제공하지 않는다. ACC-51 최초 중앙 대표 발급, 중지·재개·기사 정보 변경은 동일한 요청 조회 계약이 없어 최신 상태를 조회한다.

### 미접수 확인 후 선택

- **계속 보관**을 선택하거나 창을 닫으면 원 번호를 유지한다. 미접수로 확인한 배송기사 발급과 별개의 관리자 발급, 서로 다른 대상의 교체·재발급은 분리한다. 대상 번호가 없는 신규 발급은 같은 종류끼리, 같은 계정의 교체와 재발급은 서로 차단한다. 미확인·처리 중·완료 확인 대기 건이 있는 동안에는 같은 조회 그룹의 새 발급·교체·재발급을 제한한다.
- 목록에서 복구하면 업무 종류와 요청 번호를 표시한다. 교체·재발급은 저장된 `targetId`로 상세를 새로 조회해 번호·소속·역할과 허용 작업을 확인한 뒤 이름과 로그인 ID를 표시한다. 삭제·권한 변경·응답 불일치 시 다른 계정으로 대체하지 않고 상세 재시도와 결과 조회를 제공한다. 신규 발급과 대상 번호가 없는 단일 중앙 대표 업무는 상세 조회에서 제외한다.
- **미접수 요청 종료**는 마지막 제출 60초 후부터 **다시 조회하고 종료**로 확인한다. Next 서버가 기존 ACC-41·50·53 중 해당 결과 API를 원 번호·작업·대상으로 다시 호출한다. `NOT_RECEIVED`일 때만 웹 복구를 끝내고 이전 탭에서 재제출할 수 없도록 번호와 기존 기한만 남긴다. 처리 중·완료·조회 실패에는 종료하지 않는다. 동시 조회와 종료는 Redis 기존 값 비교로 경합을 막는다.
- 60초는 웹의 재확인 대기 기준이다. S4·S6에는 시간 경과에 의한 취소나 미접수 확정 규칙이 없다. 종료 후에도 서버에서 늦게 처리될 수 있어 새 번호로 다시 작업하기 전 계정 상태를 대조한다. 늦은 접수의 원천 차단이나 취소 보장이 필요하면 Account와 별도 합의한다.

### 장시간 처리와 여러 탭의 동시 요청

[Account S4·S6](https://github.com/MoDuTa/backend/blob/e0255b6188605cab9b9299dfe78fe60262613d4d/docs/account/Account_기능명세서.md)와 [결과 조회 구현](https://github.com/MoDuTa/backend/blob/e0255b6188605cab9b9299dfe78fe60262613d4d/services/account/src/main/java/com/moduta/account/application/staff/FindStaffRequest.java)을 대조했다.

- Gateway는 한 번에 최대 15초를 허용한다. 최초 업무 호출, 토큰 만료 시 한 번의 갱신과 업무 재시도에 다른 요청의 갱신 대기 및 Redis 처리 시간이 더해진다. 전체 처리가 60초 안에 끝난다는 보장은 없다.
- 제출과 결과 조회 전에 60초 동안 해당 업무를 처리 중으로 기록한다. 요청이 계속되면 20초마다 직전에 저장한 Redis 암호문과 대조해 처리 기한만 갱신한다. 처리 중인 다른 탭의 조회에는 `409 ADMIN_STAFF_PENDING`을 반환한다. 업무나 토큰 갱신 API를 주기적으로 호출하지 않는다.
- 처리가 끝나면 예약한 갱신을 중단하고 진행 중인 저장을 기다린 뒤 결과를 반영한다. 갱신 실패, 처리 기한 경과, 세션 또는 복구 기한 만료 시 추가 갱신을 멈춘다. 서버 중단 후에는 마지막 처리 기한이 지나면 원 번호로 결과를 조회한다. 시간의 경과만으로 미접수를 확정하지 않는다.
- 서버 실행이 일시 중단된 사이 다른 탭이 조회할 수 있다. 정상 완료를 저장할 때 버전 충돌이 나면 최신 기록을 한 번 다시 읽는다. 같은 요청 번호와 같은 제출 시도에서만 검증된 완료를 반영한다. 같은 번호라도 사용자가 다시 제출한 작업, 이미 종료된 기록, 다른 진행 중인 작업을 덮어쓰지 않는다. 늦은 조회도 변경된 버전에 기록할 수 없다.
- 완료 응답을 검증할 수 없거나 저장소에서 결과를 확정할 수 없으면 성공 표시를 보류한다. 목록에서 **미확인 요청 확인**을 열고 결과를 재조회한다. 명시적인 입력 거절과 미확인 상태의 구분은 유지한다.

### 보관 범위

- 로그인 성공 시 고정 로그인 ID·역할·소속으로 서버에서만 사용하는 HMAC을 만든다. 세션은 기존 기준으로 만료하고, 복구 기록은 인증에 사용하지 않는다. 같은 결과 조회 API를 공유하는 지자체 담당자·기사 또는 플랫폼 운영 담당자·중앙 대표는 원 번호별로 기록을 구분한다. 기존 단건 형식도 읽는다. 각 건의 보관 기한을 따로 적용하며 Redis 키는 마지막 기한에 만료한다.
- `admin-web:staff:*`에 요청 번호, 업무 구분, 필요한 대상 번호, 입력 HMAC, 제출 시도 식별자, 처리 상태와 기한을 AES-256-GCM으로 암호화한다. 이름·연락처·사유 원문, 토큰, 비밀번호는 복구 기록과 브라우저 저장소에 남기지 않는다. 공통 Redis 명령과 ACL은 그대로 사용한다.
- 관리자 웹 보관 기간은 마지막 제출부터 24시간으로 정했다. 조회·처리 기한 갱신·완료 확인으로 연장하지 않는다. 종료 기록은 `requestId`와 `until` 두 필드만 보관한다. 만료된 번호는 읽을 때 제외하고 다음 기록 저장 때 제거한다. 마지막 기한에 Redis 키도 만료된다. 처리 도중 서버가 종료되면 최대 60초 후 결과 조회로 복구한다. 이 시간은 Account 보관 계약과 별개이며 운영 전 협의한다. 키 만료·유실·암호화 키 교체 또는 단일 로컬 서버 재시작으로 기록이 사라지면 자동 복구가 불가능하다. 기존 계정 상태와 원 요청을 별도로 대조해야 한다. 배포 전 세션에 소유자 정보가 없으면 재로그인한다.

## 연동 보류 및 검증

- API-ACC-40 `POST /admin/account/drivers/{driverId}/stops`는 명세와 RT-GWY-70의 와일드카드에 포함되지만 확인한 Account 컨트롤러에 매핑이 없다. 신규 중지 요청은 준비 중으로 안내한다. 이미 접수된 요청의 결과 조회와 확정된 관리자 중지의 재개는 지원한다.
- 관리자 일반 정보 수정용 PATCH와 기사 소속 센터 지정 필드는 확인되지 않았다. 허용되는 관리자 교체와 기사 이름·연락처 변경만 제공한다. API-ACC-42 이용자 최소 정보 조회는 계정 관리 범위에서 제외한다.
- `node --test scripts/tests/accounts.test.cjs` 16건과 `node --test scripts/tests/staff-recovery.test.cjs` 15건, 계정 파일 ESLint, `tsc --noEmit --incremental false`를 통과했다. 31개 명령의 메서드·경로와 역할 7개, 제한 세션, 지자체 혼합, 입력 및 상태 검증을 로컬에서 확인했다. 추가로 `auth-boundary.test.cjs`에서 응답 오류 구분, 재로그인·권한 격리, 중복 재제출 방지, 입력 거절과 응답 유실, 완료 후 모순 응답을 5건으로 검사했다. 신규 검사에서 대상 권한과 소속, 독립 업무, 원문 일치, 지연 완료, 종료와 재조회 경합, 재발급 충돌을 다뤘다. 이번 회귀 검사 9건은 두 탭의 완료·중복 제출, 원래 만료 기한, 시계 제어를 통한 60초 초과 처리, 엇갈린 미접수와 완료 응답, 저장 실패, 새로운 시도 및 명시적 종료 후 지연 성공을 검증했다. 실제 Gateway·Account는 아직 연동 검증하지 않았다.
- 실제 Chrome에서 단일 서버와 Redis를 공유하는 Next 서버 두 대로 390px·1440px의 두 탭을 검사했다. 처리 중 조회 차단, 완료한 번호의 재제출 차단과 별도 발급을 확인했다. 격리 Redis 7.2.16 검사 14개 항목에서 60초를 넘긴 처리의 기한 갱신과 프로세스 강제 종료 후 다른 서버의 재조회도 통과했다. 업무 응답은 모의 Gateway를 사용했다.
