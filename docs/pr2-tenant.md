# PR 2 참여 지자체와 운영 준비

백엔드 develop `9cbc3f0`의 [Tenant API 명세](https://github.com/MoDuTa/backend/blob/9cbc3f0/docs/tenant/Tenant_API명세서.md#L46-L72), [Gateway 경로](https://github.com/MoDuTa/backend/blob/9cbc3f0/gateway/src/main/resources/routes.yaml#L467-L494), [관리자 Controller](https://github.com/MoDuTa/backend/tree/9cbc3f0/services/tenant/src/main/java/com/moduta/tenant/api/central)를 대조했다. 기존 업무 명령 85개 중 지자체 관련 9개를 재사용했다. [이슈 #199](https://github.com/MoDuTa/backend/issues/199)와 [병합된 PR #260](https://github.com/MoDuTa/backend/pull/260)에서 추가된 활성화·재개 9개를 연동해 Tenant 명령은 총 18개다.

## 화면과 권한

| 화면 | 경로 | 조회 | 변경 |
|---|---|---|---|
| C-07 참여 지자체 | `/national/tenants` | 중앙 대표·담당자 목록, 상세, 작업 이력 | 중앙 대표의 중복 대조, 등록, 정보 수정 |
| C-11 대표 계정 | 지자체 상세의 대표 계정 탭 | 중앙 대표·담당자의 API-ACC-46 조회 | 중앙 대표의 API-TNT-18 발급·재확인 |
| C-08 요청 목록 | `/national/tenants?view=activation` | 중앙 대표·담당자의 전체 또는 지자체별 요청 | 상세로 이동 |
| C-09 요청 상세 · DC-02 활성화 확인 | 요청 목록의 상세 대화상자 | 제출 당시 점검과 현재 점검, 처리 결과 | 중앙 대표만 대기 요청 수락·반려 |
| L-36 운영 준비·활성화 신청 | `/seoul/preparation` 및 `?view=activation` | 지자체 대표·담당자의 소속 정보, 이력, 요청 목록·상세 | 소속 대표만 사전 점검, 제출, 취소 |

중앙 역할은 `CENTRAL_MASTER`·`CENTRAL_GENERAL`, 지자체 역할은 `TENANT_MASTER`·`TENANT_GENERAL`이다. 일반 세션에서만 처리하며 플랫폼 세 역할에는 명령을 허용하지 않는다. `/seoul`은 기존 화면 주소다. 해당 지역 번호는 로그인 프로필에서 읽고 요청과 응답의 소속을 확인한다. Gateway가 중앙 서비스로 보내는 RT-GWY-59~62는 `X-Tenant-ID` 헤더를 쓰지 않는다. 로그인 직후 준비 대기 상태에서는 기존 전용 경로로 API-TNT-02만 확인한다.

## 명령 대조

브라우저의 `POST /internal/admin/run` 요청을 Next 서버에서 아래 Gateway 경로로 변환한다. 표의 `{id}`는 000을 제외한 세 자리 지자체 번호이며 `{requestId}`는 UUIDv7이다.

| API-TNT | 명령 | 외부 메서드와 경로 | 입력·처리 기준 |
|---|---|---|---|
| 02 | `ownTenant` | `GET /api/admin/tenant/tenants/{id}` | 소속 상세와 `availableActions` |
| 03 | `ownTenantHistory` | `GET /api/admin/tenant/tenants/{id}/operation-histories` | 최신 작업부터 조회 |
| 04 | `ownReadiness` | `POST /api/admin/tenant/tenants/{id}/readiness-checks` | 본문 없이 현재 운영 상태로 점검 |
| 05 | `ownActivationSubmit` | `POST /api/admin/tenant/tenants/{id}/activation-requests` | `reason` 필수, 멱등키 사용. 201 `SUBMITTED`와 200 `NOT_PASSED` 구분 |
| 06 | `ownActivationCancel` | `POST /api/admin/tenant/activation-requests/{requestId}/cancellations` | 본문 없이 대기 요청 취소, `CANCELLED` 확인 |
| 07 | `ownActivationList` | `GET /api/admin/tenant/activation-requests` | 소속 요청의 `status`·`requestType` 필터 |
| 08 | `ownActivationDetail` | `GET /api/admin/tenant/activation-requests/{requestId}` | 소속과 요청 번호 대조 |
| 12 | `tenantDuplicates` | `POST /api/central/tenant/duplicate-checks` | 지자체명·공식 코드 대조. 수정 시 `excludeTenantId`로 본인 제외 |
| 13 | `tenantCreate` | `POST /api/central/tenant/tenants` | 이름·공식 코드 10자리·지도 경계·공문 번호와 접수일, 필요 시 과거 번호 목록. 멱등키 사용, 201 확인 |
| 14 | `tenantList` | `GET /api/central/tenant/tenants` | `operationStatus`·`hasPendingRequest`·`keyword` 필터 |
| 15 | `tenantDetail` | `GET /api/central/tenant/tenants/{id}` | 상세 상태, 사용 가능 업무, 지도 경계와 작업 권한 |
| 16 | `tenantHistory` | `GET /api/central/tenant/tenants/{id}/operation-histories` | 작업 종류·시각·주체·문서·사유 |
| 17 | `tenantEdit` | `PATCH /api/central/tenant/tenants/{id}` | `expectedVersion` 대조, 선택 공문은 번호·접수일 동시 입력. `isChanged`로 실제 변경 구분 |
| 18 | `tenantIssue` | `POST /api/central/tenant/tenants/{id}/master-issuances` | `expectedVersion`·`managerName`. `CREATED`·`EXISTING`·`UNKNOWN` 구분 |
| 19 | `activationList` | `GET /api/central/tenant/activation-requests` | `tenantId`·`status`·`requestType` 필터 |
| 20 | `activationDetail` | `GET /api/central/tenant/activation-requests/{requestId}` | 제출·수락 당시 근거와 현재 점검 구분 |
| 21 | `activationAccept` | `POST /api/central/tenant/activation-requests/{requestId}/acceptances` | 선택 공문 `documentNo`·`receivedOn`은 함께 입력. 200 `ACCEPTED`와 `NOT_PASSED` 구분 |
| 22 | `activationReject` | `POST /api/central/tenant/activation-requests/{requestId}/rejections` | 선택 `rejectReason`, `REJECTED` 확인 |

대표 관리자 조회는 [API-ACC-46](https://github.com/MoDuTa/backend/blob/9cbc3f0/docs/account/Account_API명세서.md#L2450-L2467)의 `GET /api/central/account/tenant-masters/{id}`이며 계정 명령에 한 번만 집계한다. API-ACC-55는 Tenant 내부 호출이다.

## 처리 기준과 남은 확인

- 목록은 `size=10`과 응답 `page.nextCursor`를 사용한다. 서버 기본값은 20이고 허용 범위는 1~100이다. 지자체 번호 오름차순, 작업 이력 번호 내림차순, 요청은 대기 우선 후 제출 일시와 요청 번호 오름차순이다. 검색을 바꾸면 첫 쪽으로 돌아간다. 요약 숫자는 현재 표시한 쪽의 건수다.
- 중복 결과가 `BLOCKED`면 저장을 막는다. `PAST_RECORD_ONLY`는 정리가 끝난 모든 기록을 공문과 대조하면 `confirmedPastTenantIds`를 보낸다. 버전 충돌이나 이미 처리된 요청은 최신 상태를 조회한다. 등록·제출의 결과가 불분명할 때는 동일한 본문과 멱등키로만 재시도한다.
- [등록 구현](https://github.com/MoDuTa/backend/blob/9cbc3f0/services/tenant/src/main/java/com/moduta/tenant/application/tenant/RegisterTenant.java#L75-L84)은 아웃박스에 남긴 직후 `isDeploymentRequested=false`를 반환한다. 등록은 유지하고 전달 여부 미확인을 안내한다. 배포 완료 후 대표 발급이 가능하다. 이 필드의 향후 유지 여부는 명세 7장의 협의 항목이다.
- `READY`는 최초 활성화 6개, `PAUSED`는 이관 준비를 제외한 재개 5개 항목을 확인한다. 제출 때와 수락 때 모두 서버가 다시 점검한다. 수락이 미통과하면 대기를 유지한다. `TNT_STATUS_CHANGED`·`TNT_REQUEST_ALREADY_HANDLED`는 다시 조회한 뒤 처리한다.
- [운영 중지·종료 예약](pr5-tenant-reservations.md)은 기존 상세에서 API-TNT-09~11·23~28로 등록·교체·취소한다. `availableActions`와 역할을 모두 확인하고 최신 `expectedVersion`과 교체·취소 대상 예약 번호를 사용한다. 행안부는 공문을 제출하고 종료 관련 작업은 지자체 번호도 직접 입력한다. 예약에는 멱등키가 없다. 결과가 불확실하면 재전송하지 않고 상세와 이력을 다시 확인한다.
- 기본 작업 이력과 운영 예약에서 중지·종료, 작업 처리 시각, 교체 전후 적용 예정 시각을 구분한다. 조회 조건이나 커서 오류가 나면 첫 쪽부터 다시 볼 수 있다. 예약 현황에서 확인한 등록 주체와 공문은 이력 쪽 이동 중에도 유지한다. 응답 유실 시 요청 전후 최신 변경 번호와 해당 이력을 대조한다.

## 최종 검토에서 확인한 예외

- [대표 발급 처리](https://github.com/MoDuTa/backend/blob/2ec0d464a40e8e8d9f8eebf0c8087fa134136f37/services/tenant/src/main/java/com/moduta/tenant/application/tenant/RequestMaster.java)는 Account 호출 전 발급 상태를 UNKNOWN으로 기록한다. 이름이 거절돼도 버전이 바뀔 수 있다. 잘못된 버전으로 재전송하지 않도록 발급 창을 닫고 최신 상세를 확인한 뒤 새로 발급하도록 안내한다.
- [백엔드 #242](https://github.com/MoDuTa/backend/issues/242)는 확인 시점에 열려 있다. 프론트는 정책 차수를 자체 비교하지 않는다. 제출·수락의 HTTP 200 `NOT_PASSED`에서 `check.items`의 `IMPORT_PENDING` 또는 `IMPORT_UNKNOWN` 사유와 서버가 지정한 다음 조치를 표시한다. 제출 미통과는 미접수이며 수락 미통과는 기존 요청이 대기 상태로 남는다. 최신 상태 조회 자체는 수락을 요청하지 않는다.
- 제출 중에는 작업 이력·새로고침·요청 탭 전환을 막는다. Chrome에서 발급 거절 후 버전 갱신, 제출 직전 정책 미확정, 수락 직전 정책 확인 불가, 동일 요청의 재조회 후 수동 수락을 모의 응답으로 검증한다.

## 활성화·재개 요청의 결과를 확인할 수 없을 때

- [API-TNT-05](https://github.com/MoDuTa/backend/blob/9cbc3f0d28d5528854f376fc4f8090c16da34557/docs/tenant/Tenant_API명세서.md#L554-L588)와 [제출 구현](https://github.com/MoDuTa/backend/blob/9cbc3f0d28d5528854f376fc4f8090c16da34557/services/tenant/src/main/java/com/moduta/tenant/application/tenant/RequestActivation.java)을 대조했다. 같은 키와 같은 요청에 대해서는 확정된 201 응답이 재사용된다. 200 `NOT_PASSED`는 요청을 만들지 않으며 확정 응답으로 저장되지 않는다.
- 응답 유실, 성공 본문 파싱 실패, `GWY_TENANT_MISMATCH` 등 처리 결과가 불분명하면 소속 지자체, 요청 종류, 원래 사유와 멱등키를 운영 준비 화면의 메모리에 유지한다. 입력을 잠그고 자동 제출하지 않는다. 기본 정보와 작업 이력, 요청 목록을 오가거나 화면 안의 새로고침을 눌러도 유지된다. 페이지를 완전히 다시 불러오거나 로그인 세션을 바꾸면 초기화되므로 요청 목록에서 상태를 먼저 확인한다.
- 기본 정보로 복귀하거나 사용자가 동일 요청 재시도를 선택하면 API-TNT-02로 최신 상태를 조회한다. 정상 세션의 같은 소속 대표에게 해당 요청 종류와 제출 권한이 유효하고 `pendingRequest`가 명시적으로 null인 경우에만 원래 본문과 멱등키를 재전송한다. 조회 실패나 응답의 소속 불일치 시 제출을 차단한다.
- 대기 요청이 확인되면 추가 제출 없이 해당 상세로 안내한다. 상세 조회만으로 원래 멱등키와의 일치는 증명할 수 없으므로 본인 제출 성공으로 단정하지 않는다. 대기 요청이 확인되거나 제출 응답으로 접수 또는 미통과가 확정되면 재시도 정보를 지운다.

## 검증

`scripts/tests/tenants.test.cjs`는 기존 12건과 신규 2건으로 역할, 소속, 입력, 멱등키, 응답과 상태, 미확인 사유 복원과 재시도 조건을 검증한다. `scripts/tenant-browser.cjs`는 실제 Chrome과 Next 서버에서 모의 Gateway를 사용해 등록·수정·이력·발급, 모바일 사전 점검, 제출 중복 클릭, 취소, 반려, 수락 미통과와 재점검, 탭 전환 후 동일 본문·키 유지, 201 본문 파싱 실패, 이미 대기 중인 요청의 중복 제출 차단을 확인한다. 실제 Gateway·Tenant·Account 및 인프라 배포 결과는 승인된 연동 환경에서 별도 검증이 필요하다.
