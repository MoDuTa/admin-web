# PR 5 지자체 운영 중지·종료 예약

[PR #15의 참여 지자체·개통 관리](pr2-tenant.md)에 [WBS 3.2.3.3.2 개통 심사와 운영 상태 변경 구성](https://docs.google.com/spreadsheets/d/1yUGJnFqO4EH9ueCh_frofyI9596Es-UPathFRgeWup4/edit?gid=822044532#gid=822044532&range=B194:C194) 중 운영 예약 관리를 연결한다. 기준은 [관리자 웹 62aedd3](https://github.com/MoDuTa/admin-web/commit/62aedd317ef07b748a136254004824267881e478)과 [백엔드 develop be97355](https://github.com/MoDuTa/backend/tree/be973555cc93996de865e8001d300f603d920030)이다. 이후 [백엔드 a6ed5c6](https://github.com/MoDuTa/backend/commit/a6ed5c63198befb4616612c53108f43309682f92)의 분산 추적 문서 변경까지 확인했다. 예약 계약과 구현에는 변경이 없다.

**운영 중인 지자체에 중지를 예약해도 현재 상태는 운영 중이다.** 지자체 상세의 `operationStatus`와 `appliedNo`는 실제 적용 상태를 나타낸다. `reservation.targetStatus`와 `reservation.effectiveAt`은 앞으로 적용할 상태와 시각이다. `latestChangeNo`는 예약 등록·교체·취소 때도 올라간다. 정보 수정 등의 충돌 검사용 `version`은 별도 값이다.

## 화면과 권한

| 역할 | 조회 | 중지 예약 | 종료 예약 |
|---|---|---|---|
| `CENTRAL_MASTER` | 참여 지자체 상세·이력 | 등록, 행안부·지자체 등록 건 교체·취소 | 등록·교체·취소 |
| `CENTRAL_GENERAL` | 참여 지자체 상세·이력 | 불가 | 불가 |
| `TENANT_MASTER` | 소속 지자체 상세·이력 | 소속에 등록, 소속 지자체 대표가 등록한 건 교체·취소 | 불가 |
| `TENANT_GENERAL` | 소속 지자체 상세·이력 | 불가 | 불가 |
| `ROOT`, `ACCOUNT_OPERATOR`, `BILLING_OPERATOR` | 예약 업무 접근 불가 | 불가 | 불가 |

행안부는 `/national/tenants`에서 대상 지자체를 선택한다. 지자체는 `/seoul/preparation`에서 로그인한 계정의 소속만 사용한다. 일반 세션에서 역할, 관할, 현재 상태, 유효한 예약과 최신 상세의 `availableActions`를 함께 대조한다. 서버가 허용한 동작을 확인할 수 없으면 변경을 제한한다.

- **중지**는 `ACTIVE`일 때만 가능하다. **종료**는 `REGISTERED`, `READY`, `ACTIVE`, `PAUSED`에서 행안부 대표만 가능하다. `ENDED`는 추가 예약을 허용하지 않는다.
- 지자체당 `RESERVED`는 최대 한 건이다. 같은 종류를 바꿀 때는 교체 API를 한 번 호출한다. 다른 종류로 바꾸려면 관리자가 기존 예약을 명시적으로 취소한 뒤 별도로 등록한다.
- [상세 조회 구현](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/application/tenant/InspectTenant.java)은 예약과 작업 이력을 대조해 변경 권한을 계산한다. 예약의 `requestedBy`는 계정 번호다. 이 값으로 역할을 추정하지 않는다. `registrationDocument`는 지자체 최초 등록 공문이다. 예약의 등록 주체와 공문은 [작업 이력](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/application/tenant/ListTenantHistory.java)에서 해당 예약 번호의 `SCHEDULE` 또는 `REPLACE` 행을 확인한다. 현재 예약 번호와 이력의 `reservationNo`·`changeNo`가 같아야 한다. 등록 내역의 대상 상태와 예정 시각이 있으면 함께 대조한다. 일치하는 행을 찾으면 해당 세션·지자체·예약의 역할과 공문 번호·접수일만 화면에서 보관한다. 이력 쪽을 바꾸거나 커서 오류가 발생해도 유지하며, 확인 전에는 다른 쪽을 자동으로 탐색하지 않는다. 예약 교체·취소·적용이나 지자체·계정 전환, 패널 종료 시 이전 정보는 제거한다. 표시 정보는 권한 판단에 쓰지 않는다.

## 변경 API 9개

브라우저는 `POST /internal/admin/run`으로 기존 Next.js 업무 명령을 호출한다. 아래 경로는 Next.js 서버에서 Gateway로 보내는 외부 경로다. 명령에는 서비스 경로를 등록하고 Gateway 호출 시 `/api`를 한 번 붙인다. Tenant는 중앙 서비스이므로 지역 라우팅용 `X-Tenant-ID`를 보내지 않는다.

| API-TNT | 업무 명령 | 상세의 허용 동작 | POST 경로 | 성공 |
|---|---|---|---|---|
| 09 | `ownSchedulePause` | `SCHEDULE_PAUSE` | `/api/admin/tenant/tenants/{tenantId}/pause-reservations` | 201 |
| 10 | `ownReplacePause` | `REPLACE_PAUSE` | `/api/admin/tenant/tenants/{tenantId}/pause-reservations/{reservationNo}/replacements` | 201 |
| 11 | `ownCancelPause` | `CANCEL_PAUSE` | `/api/admin/tenant/tenants/{tenantId}/pause-reservations/{reservationNo}/cancellations` | 200 |
| 23 | `tenantSchedulePause` | `SCHEDULE_PAUSE` | `/api/central/tenant/tenants/{tenantId}/pause-reservations` | 201 |
| 24 | `tenantReplacePause` | `REPLACE_PAUSE` | `/api/central/tenant/tenants/{tenantId}/pause-reservations/{reservationNo}/replacements` | 201 |
| 25 | `tenantCancelPause` | `CANCEL_PAUSE` | `/api/central/tenant/tenants/{tenantId}/pause-reservations/{reservationNo}/cancellations` | 200 |
| 26 | `tenantScheduleEnd` | `SCHEDULE_END` | `/api/central/tenant/tenants/{tenantId}/end-reservations` | 201 |
| 27 | `tenantReplaceEnd` | `REPLACE_END` | `/api/central/tenant/tenants/{tenantId}/end-reservations/{reservationNo}/replacements` | 201 |
| 28 | `tenantCancelEnd` | `CANCEL_END` | `/api/central/tenant/tenants/{tenantId}/end-reservations/{reservationNo}/cancellations` | 200 |

[Gateway API 명세](https://github.com/MoDuTa/backend/blob/be97355/docs/gateway/Gateway_API명세서.md#L710-L736)와 [실제 경로 설정](https://github.com/MoDuTa/backend/blob/be97355/gateway/src/main/resources/routes.yaml#L467-L494)에서 지자체 조회·변경은 RT-GWY-59·60, 중앙 조회·변경은 RT-GWY-61·62에 대응한다. 지자체는 TNT-02·03, 행안부는 TNT-14·15·16으로 기존 상세·작업 이력과 참여 지자체 목록을 확인한다.

## 제출과 적용 시각

[컨트롤러](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/api/central/StatusReservationController.java), [요청 변환](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/api/central/ReservationMapper.java), [중지](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/application/tenant/ManagePauseReservation.java)·[종료](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/application/tenant/ManageEndReservation.java) 처리와 [공통 변경 로직](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/application/tenant/StatusReservations.java)을 대조했다.

- `tenantId`는 000을 제외한 세 자리 문자열이다. 교체·취소의 `reservationNo`는 같은 지자체의 현재 예약 번호를 경로에 넣는다. 두 값 모두 본문에 중복하지 않는다.
- 모든 작업에 최신 상세의 `version`을 양의 JSON 정수 `expectedVersion`으로 보내고 빈칸으로만 이루어지지 않은 `reason`을 포함한다. 예약에 `Idempotency-Key`를 사용하지 않는다.
- 행안부의 여섯 작업에는 공문 문서번호 `documentNo`와 접수일 `receivedOn`(`YYYY-MM-DD`)이 필수다. 지자체 요청에서는 둘 다 제외한다. 사유와 문서번호는 [ERD](https://github.com/MoDuTa/backend/blob/be97355/docs/tenant/Tenant_ERD.md#L365-L439)의 `text`이며 이 API에 별도 최대 글자 수가 명시돼 있지 않다.
- 종료 등록·교체·취소에는 관리자가 대상 지자체 번호를 직접 입력한다. `confirmText`는 앞자리 0을 포함해 경로의 번호와 같아야 한다. 중지에는 보내지 않는다.
- 등록·교체에서 가장 빠른 시각을 선택하면 `effectiveAt`을 생략한다. 서버가 접수 시각에 [최소 대기 설정](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/resources/application.yaml#L6)을 더한다. 현재 기본값은 30초다. 직접 지정 시 한국 날짜와 시간을 초 단위까지 입력하고 `+09:00` 오프셋으로 전송한다. 취소에서는 적용 시각을 보내지 않는다.
- 직접 지정한 시각은 서버의 최초 가능 시각과 같거나 그 이후여야 한다. 매 제출마다 접수 기준이 달라지므로 이전 오류에 표시된 시각으로 다시 제출하면 너무 이를 수 있다. 기존 예약의 교체·취소는 기존 적용 시각 전에 서버 저장까지 끝나야 한다.

기한 안내는 상세를 읽은 관리자 웹 서버 시각과 탭 안의 경과 시간을 사용한다. 백그라운드에서는 타이머를 멈추고 복귀 시 다시 계산한다. 적용 예정 시각이 지나면 변경을 제한한다. **운영 상태 새로고침**으로 실제 적용 여부를 확인한다. 최종 접수 기준은 Tenant 서버 시각이다.

## 예약의 영향과 작업 이력

[PR #21](https://github.com/MoDuTa/admin-web/pull/21) 리뷰 반영 시 [백엔드 75415f3](https://github.com/MoDuTa/backend/tree/75415f3c617ebc60e2a25cb3f4c00de7a2791dd1)의 F-TNT-05·06·08, [R-TNT-01](https://github.com/MoDuTa/backend/blob/75415f3/docs/tenant/Tenant_기능명세서.md#L184-L200), R-TNT-08과 C-10을 대조했다.

- 등록·교체 확정 전과 현재 예약에 영향을 표시한다. 유효한 예약의 적용 시각부터 새 대여와 이용권 구매가 제한된다. 실제 상태 반영이 늦어도 제한 기준은 같다. 반납·미납 결제·환불은 계속할 수 있다.
- 운영 중지 후에는 지자체 대표의 재개 요청과 행안부의 수락이 필요하다. 운영 종료는 재개할 수 없고 정책 저장과 계정 관리가 제한된다. 자산 등록은 종료 예정 시각부터 제한된다. 취소 화면에서는 해당 예약의 취소와 현재 상태 유지를 안내한다.

기본 작업 이력과 운영 예약 탭은 [API-TNT-03·16](https://github.com/MoDuTa/backend/blob/75415f3/docs/tenant/Tenant_API명세서.md#L448-L465)의 같은 항목을 사용한다. `createdAt`은 **처리 시각**으로, `effectiveAt`은 **적용 예정 시각**으로 한국 시간(KST)에 맞춰 표시한다.

| 작업 | 종류와 시각의 출처 | 예약 번호의 의미 |
|---|---|---|
| `SCHEDULE` | `afterValue.targetStatus`, `afterValue.effectiveAt` | 등록한 예약 |
| `REPLACE` | `beforeValue`와 `afterValue`의 대상과 적용 예정 시각 | 새 예약. 교체 전 번호는 이 행에 없다 |
| `CANCEL` | `beforeValue.targetStatus`, `beforeValue.effectiveAt` | 취소한 기존 예약 |
| `APPLY` | `beforeValue.operationStatus`, `afterValue.operationStatus` | 적용한 예약 |

[예약 변경 구현](https://github.com/MoDuTa/backend/blob/75415f3/services/tenant/src/main/java/com/moduta/tenant/application/tenant/StatusReservations.java#L171-L185)은 요약에 대상 상태와 시각만 담는다. [예약 적용 구현](https://github.com/MoDuTa/backend/blob/75415f3/services/tenant/src/main/java/com/moduta/tenant/application/tenant/ApplyStatusReservations.java#L71-L84)은 실제 적용 시각을 별도 `status_history`에 기록한다. 작업 이력에 없는 시각이나 이전 번호를 다른 값에서 계산하지 않는다. 일부 필드가 없어도 확인 가능한 작업과 다른 행을 계속 보여 준다.

## 결과 대조와 재확인

[예정 처리 응답](https://github.com/MoDuTa/backend/blob/be97355/docs/tenant/Tenant_API명세서.md#obj-reservation-result)에서 `data.tenantId`는 요청 대상, `operationStatus`와 `appliedNo`는 변경 전 상태와 일치해야 한다. `version`과 `latestChangeNo`는 각각 1씩 증가한다. 중지의 `reservation.targetStatus`는 `PAUSED`, 종료는 `ENDED`다.

| 작업 | 응답의 예약 | 이전 예약과의 관계 |
|---|---|---|
| 등록 | `RESERVED`, 새 예약 번호는 새 최신 변경 번호 | `previousReservationNo`, `closedReservationNo`, `closedChangeNo`는 null |
| 교체 | `RESERVED`, 새 예약 번호는 새 최신 변경 번호 | `previousReservationNo`와 `closedReservationNo`는 기존 번호, 새 예약의 `closedChangeNo`는 null. 기존 건은 `REPLACED` |
| 취소 | `CANCELLED`, 취소한 예약의 번호와 시각·사유·요청자·이전 예약 번호 유지 | `closedReservationNo`는 취소 대상 번호, 예약의 `closedChangeNo`는 새 최신 변경 번호. 취소 사유는 작업 이력에서 확인 |

예약 후 준비 상태 전환 등 다른 변경이 있을 수 있다. 기존 예약 번호와 현재 최신 변경 번호가 항상 같다고 가정하지 않는다. 적용 예정 시각은 서버가 확정한 값을 사용한다. [적용 스케줄러](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/infra/scheduler/StatusReservationScheduler.java)가 실행을 마친 뒤 1초 간격으로 대상 예약을 찾고 [F-TNT-19](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/application/tenant/ApplyStatusReservations.java)가 유효한 건을 `APPLIED`로 바꾼다. 종료가 적용되면 대기 중인 활성화·재개 요청은 무효가 된다. 실제 상태는 상세와 `APPLY` 이력으로 확인한다. 웹은 시계만 보고 상태를 바꾸거나 내부 적용 API를 호출하지 않는다.

응답 유실·시간 초과·잘못된 응답은 **처리 결과 확인 필요**로 구분한다. 자동 재전송 없이 최신 상세와 이력에서 변경 번호, 예약 번호, 작업 종류와 시각을 확인한다. 다른 관리자의 작업도 같은 상태를 만들 수 있어 결과 상태만으로 본인 요청 성공을 확정하지 않는다. 정상 변경 응답을 대조한 뒤 상세 조회만 실패한 경우에는 변경 결과를 유지하고 조회를 다시 시도한다.

접수 후 상세의 버전이 같다면 예약 번호·시각·사유·요청자 등도 저장 결과와 일치해야 한다. 이전 버전이거나 같은 버전에서 결과가 다르면 추가 변경을 막고 재조회를 안내한다. 적용이나 다른 작업으로 버전과 변경 번호가 더 올라갈 수 있으므로 접수 당시 결과와 현재 상세는 따로 표시한다.

응답을 기다리는 동안 현재 탭의 `sessionStorage`에 세션 구분값과 지자체별로 요청 전 버전(`expectedVersion`), 최신 변경 번호(`latestChangeNo`), 기존 예약 번호만 기록한다. 여러 번 다시 조회해도 최초 기준을 유지한다. 예를 들어 요청 전 최신 변경 번호가 6이고 현재 8이라면 변경 7·8의 종류와 처리 주체, 적용 예정 시각을 확인한다. 이전 탭에서 변경 번호를 보관하지 않았다면 미확인으로 표시한다. 번호 증가만으로 요청 성공을 확정하지 않는다. 공문과 사유는 저장하지 않는다. 결과를 확인할 수 없으면 상세와 비어 있지 않은 작업 이력을 다시 읽고 관리자가 **조회 결과 확인**을 눌러야 추가 작업을 할 수 있다. 저장소를 사용할 수 없는 환경에서는 열린 패널에서만 이 안내가 유지된다. 탭 사이의 동시 변경은 서버의 버전·예약 번호 검사를 따른다.

## 오류별 안내 기준

[공통 응답 규격](https://github.com/MoDuTa/backend/blob/be97355/docs/공통_API·DB규격.md#L180-L208)과 [Tenant 오류 코드](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/main/java/com/moduta/tenant/domain/TenantError.java)를 기준으로 한국어 안내를 표시한다. 서버 내부 예외 문구는 표시하지 않는다.

| HTTP | 코드 | 확인할 내용 |
|---|---|---|
| 400 | `TNT_INVALID_INPUT` 상세 조회 | 지자체 번호 확인 및 재조회 |
| 400 | `TNT_INVALID_INPUT` 작업 이력 | 조회 조건 확인. **처음부터 다시 조회**로 커서를 비우고 첫 쪽으로 이동 |
| 400 | `TNT_INVALID_INPUT` 예약 변경 | 등록·교체 시 사유와 적용 시각, 취소 시 대상과 취소 사유 확인 |
| 400 | `TNT_DOCUMENT_REQUIRED` | 행안부 공문 문서번호와 접수일 |
| 400 | `TNT_CONFIRM_TEXT_MISMATCH` | 앞자리 0을 포함한 종료 대상 지자체 번호 |
| 403 | `TNT_TENANT_SCOPE_DENIED`, `TNT_FORBIDDEN` | 로그인한 계정의 소속과 작업 권한 |
| 404 | `TNT_TENANT_NOT_FOUND` | 대상 지자체를 다시 조회 |
| 409 | `TNT_EFFECTIVE_AT_TOO_EARLY` | `details.earliestEffectiveAt`에 따라 입력 시각을 수정하고 직접 재제출. 교체 거절 시 기존 예약은 유지 |
| 409 | `TNT_RESERVATION_CONFLICT` | 이미 예약이 있거나 종류·번호가 변경돼 최신 상세 확인 필요 |
| 409 | `TNT_RESERVATION_ALREADY_DUE` | 적용 시각이 지난 기존 예약의 변경을 중단하고 실제 상태 확인 |
| 409 | `TNT_VERSION_CONFLICT`, `TNT_STATUS_NOT_ALLOWED` | 다른 관리자의 변경 또는 현재 운영 상태를 다시 확인 |

## 로컬 검증 결과

[이슈 #20](https://github.com/MoDuTa/admin-web/issues/20) 기준으로 `npm ci`, `npm run lint`, `npx --no-install tsc --noEmit`, `npm run build`가 통과했다.

- `npm test` 410건과 인증 19건, 플랫폼 30건, 작업 공간 30건, CI 정책 33건을 합쳐 **522건**이 통과했다. 리뷰 반영으로 추가한 20건은 [이력](../scripts/tests/tenant-history.test.cjs) 11건, [예약 비교와 등록 정보](../scripts/tests/tenant-reservations.test.cjs) 3건, [Gateway 오류 처리](../scripts/tests/gateway.test.cjs) 6건이다. 지자체 등록·개통 및 정책 등을 다시 실행한 99건은 중복 집계하지 않았다.
- 실제 Chrome에서 모의 Gateway로 단일 서버 87건, 공유 Redis와 Next.js 서버 2대 구성 90건을 통과했다. [예약 시나리오](../scripts/tenant-reservations-browser.cjs) 16건씩을 포함한다. 응답을 잃은 뒤 다른 관리자가 교체·취소한 사례, 변경 번호 유지와 증가, 일부 이력 누락, 페이지 이동과 늦게 도착한 응답, 커서 초기화 및 동일 번호의 다른 지자체도 검증했다. 1440·1280·390px에서 권한과 관할, 교체·취소, 최소 대기 오류와 입력 유지, 충돌, 응답 유실, 접수 후 조회 실패, 시각 도래와 적용 재조회, 로그아웃·계정 전환을 확인했다. 기존 지도 검사는 모의 SDK와 대체 화면으로 실행했다.
- 기존 격리 Redis 통합 검사 14건을 통과했다. `PREPARE_ECR=false`로 `ci/images.py`에서 linux/amd64 이미지 빌드, `node` 사용자로 standalone 실행, `GET /` 200 및 OCI 검증을 마쳤다.

## 통합 검증과 운영 협의

[기능명세 R-TNT-08](https://github.com/MoDuTa/backend/blob/be97355/docs/tenant/Tenant_기능명세서.md#L272-L280)과 [서버 통합 테스트 코드](https://github.com/MoDuTa/backend/blob/be97355/services/tenant/src/test/java/com/moduta/tenant/StatusReservationIntegrationTest.java)를 대조했다. 최소 대기 30초와 행안부의 지자체 등록 중지 예약 변경 권한은 현재 구현·시험 기준이다. 배포 전 실제 설정값과 [운영 협의안](https://github.com/MoDuTa/backend/blob/be97355/docs/tenant/Tenant_API명세서.md#L3088)을 확인한다.

격리된 Gateway·Tenant에서 실제 역할별 허용 동작, 최소 대기 오류 시각 전달, 두 관리자의 동시 제출, 적용 시각 경계의 교체·취소, 적용 후 상세와 이력 갱신을 확인해야 한다. 실제 지자체 중단·종료와 배포·철거, Kafka 직접 발행은 관리자 웹 검사 범위에서 제외한다.
