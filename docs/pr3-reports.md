# PR 3 신고·회수 및 반납 보정

[관리자 웹 기준 커밋 085bc77](https://github.com/MoDuTa/admin-web/commit/085bc77aad0869738c1ef89d6a1e7b4024a007bb)에서 시작한 PR 3 변경을 [backend develop 563b67b](https://github.com/MoDuTa/backend/tree/563b67b93c5e062016de16c781121e3799e74be3)와 대조했다. [화면 설계 대조표](figma-coverage.md)를 참고했다. `admin-web-api`의 신고 명령 9개를 기존 `ops.ts`에서 선별했다. 이름·메서드·경로·권한은 유지하고 명령 입력, 상태 전이, 응답과 재조회 검증을 보강했다. [Report API](https://github.com/MoDuTa/backend/blob/563b67b/docs/report/Report_API명세서.md), [기능 명세](https://github.com/MoDuTa/backend/blob/563b67b/docs/report/Report_기능명세서.md), [Rental API](https://github.com/MoDuTa/backend/blob/563b67b/docs/rental/Rent_API명세서.md#api-rnt-14), [Gateway 경로](https://github.com/MoDuTa/backend/blob/563b67b/gateway/src/main/resources/routes.yaml)를 대조했다.

## 화면과 권한

| 화면 ID·이름 | 실제 경로 | 접근 범위 |
|---|---|---|
| L-20 신고·회수 · 290:12829, DL-28 신고 처리 결정 · 290:15051 | `/seoul/reports` → 신고 상세 | 소속 지자체 TENANT_MASTER·TENANT_GENERAL |
| L-23 반납 확인 실패 · 290:11598, L-24 임시잠금 해제 실패 · 290:11694, DL-30·31 보정 검토 | 위 상세에서 이용·반납 보정 선택 | 동일. 처리 전 신고의 대여·요청 번호와 자전거를 확인한다 |
| 지역별 신고 현황 · 별도 설계 ID 미확인 | `/national/reports` | CENTRAL_MASTER·CENTRAL_GENERAL은 선택 지자체의 미처리 집계를 확인한다. 운영 종료 확정 지역의 개별 신고는 CENTRAL_MASTER만 조회하며 미종결 건만 변경한다 |

ROOT·ACCOUNT_OPERATOR·BILLING_OPERATOR는 접근할 수 없다. 업무 요청은 공통 `POST /internal/admin/run`으로 보내고 Next가 인증·역할과 관할을 확인한다. 지역 요청의 `X-Tenant-ID`는 로그인 소속 또는 중앙 관리자가 선택한 지자체다. 중앙용 경로도 해당 지역의 Report 서비스에 전달된다.

## 지자체 상태와 중앙 관리자 경로

- [Gateway 지역 경로 기준](https://github.com/MoDuTa/backend/blob/563b67b/docs/gateway/Gateway_API명세서.md#gateway-checks)과 [#374](https://github.com/MoDuTa/backend/pull/374)에 따라 지역 경로가 `ACTIVE`이면 해당 지역의 Report가 운영 종료 확정 여부와 처리 권한을 판정한다. 운영 종료 확정과 Gateway의 지역 경로 차단은 별도 단계다.
- 행안부 대표가 종료 지역을 선택한 경우에만 개별 신고 인계 경로(RT-GWY-37)를 사용한다. 미처리 집계(RT-GWY-38)는 행안부 일반 관리자도 조회할 수 있다. 둘 다 요청에 지정한 지역의 서비스가 필요하다. 시민 이용 내역 전환 규칙(RT-GWY-06·14)은 적용하지 않는다.
- 410 `GWY_TENANT_REMOVED`는 `BLOCKED`와 `REMOVED`를 구별하지 않고 지역 업무 이용 불가로 안내한다. 404 `GWY_TENANT_NOT_FOUND`는 지자체 번호 확인을 안내한다. 두 경우 모두 해당 지역의 집계·목록·상세와 처리 버튼을 내리고 진행 중인 요청과 후속 조회를 중단한다. 변경 요청 중이면 처리 결과 미확인을 안내한다.
- 로그인과 중앙의 지자체 선택기는 유지한다. 다른 지자체를 선택하면 이전 응답을 폐기하고 새로 조회한다. 신고 자체의 404, `GWY_ROUTE_NOT_FOUND`, 403 권한·관할 오류, 503·504는 위 두 지역 오류로 처리하지 않는다.

## API 대응

| ID | Gateway 외부 경로 | 웹 명령 | 실제 서버 구현 |
|---|---|---|---|
| RPT-04 | GET `/api/admin/report/reports` | reportList | AdminReportController |
| RPT-05 | GET `/api/admin/report/reports/{reportId}` | reportDetail | 동일 |
| RPT-06 | POST `/api/admin/report/reports/{reportId}/decisions` | reportDecision | 동일. Rental 의존 결정은 아래 제한 참조 |
| RPT-07 | PUT `/api/admin/report/reports/{reportId}/reply` | reportReply | 동일 |
| RPT-08 | GET `/api/central/report/reports` | endedReportList | CentralReportController |
| RPT-09 | GET `/api/central/report/reports/{reportId}` | endedReportDetail | 동일 |
| RPT-10 | POST `/api/central/report/reports/{reportId}/decisions` | endedReportDecision | 동일. Rental 의존 결정은 아래 제한 참조 |
| RPT-11 | PUT `/api/central/report/reports/{reportId}/reply` | endedReportReply | 동일 |
| RPT-12 | GET `/api/central/report/unprocessed-summary` | reportSummary | 동일 |
| RNT-14 | GET `/api/admin/rental/rentals/{rentalId}`, GET `/api/central/rental/rentals/{rentalId}` | 상세 조회 준비 안내 및 별도 타입·계약 검사. 실행 명령 미등록 | RT-GWY-08·10에 경로가 있으나 지역 Rental 컨트롤러 미확인 |

- RT-GWY-36·37·38과 `ListAdminReports`, `GetAdminReport`, `DecideReport`, `SaveReportReply`, `AdminReportIntegrationTest`를 대조했다. 신고 유형·상태·한국 접수일·자전거 번호·장기 미처리를 필터로 사용한다. 서버의 접수 시각과 신고 번호 순서로 반환한 커서를 유지하며 한 번에 10건을 요청한다. 백엔드 허용 범위는 1~50건이다. 접수일은 한국 시간 기준으로 시작일 0시부터 종료일 다음 날 0시 직전까지 포함한다. 같은 페이지에 중복 번호가 있거나 검색 조건을 벗어난 신고가 섞이면 목록을 표시하지 않고 다음 페이지 이동을 차단한다.
- `?bikeNo=007-000123`으로 진입하면 소속과 번호를 검증하고 RPT-04를 그 번호로 조회한다. `relatedId`는 신고 번호로 해석하지 않는다. 고장의 `OTHER`를 표시한다.
- 공개 답변은 1~500자, 내부 메모는 300자 이하다. 답변 완료·이상 없음에는 공개 답변이 필수다. 같은 답변이면 변경 없음으로 표시한다. 지자체의 종료 신고는 답변 수정이 가능하다.
- 제출 직전 RPT-05 또는 09를 다시 읽고 버전, 결정 번호와 상태, 자전거, 대여·요청 식별자, 잠금 대상, 신고 원문·위치·도난 보류, 공개 답변과 답변 시각을 대조한다. 경과 시간과 장기 미처리 표시만 바뀌면 계속 진행한다. 조회 중 화면을 이탈하면 변경 요청을 보내지 않는다. 충돌이나 이미 수락된 결정은 덮어쓰지 않고 다시 조회한다. 처리 중에는 제출을 막는다. 웹이 별도 멱등 키를 발급하지 않는다. Report가 결정 이력 번호로 Rental에 확인한다.
- 반납 보정은 소속 지자체 대여소 번호가 필수다. 임시잠금 해제 실패 시 종료 후 점검 또는 현장 확인 시각을 포함한 반납 보정을 선택한다. 대여 시작 시 해제 실패는 요금 없이 종료 또는 반납 보정을 선택한다. 수락 응답과 재조회한 결정 이력은 아래 기준에 따라 최초 요청과 대조한다. 종료 시각·요금은 서버의 처리 이력에서 제공된 값만 표시한다.
- HTTP 200 `ACCEPTED`에서 `FIXED`와 `FIX_ACCEPTED`를 구분한다. 200 `REJECTED`는 `rejectCode` 사유를 안내하고, 202 `PENDING`은 같은 결정 번호에서 수락 또는 거절이 확인되기 전까지 재결정을 제한한다. 409 및 불확실한 결과는 원본을 자동 제출하지 않고 최신 상세로 확인한다.
- 결정·답변 저장 후 상세가 처리 응답보다 이전 버전이거나 응답의 결정 번호가 누락되면 입력 폼 대신 재조회 안내를 표시한다. 이미 확정된 수락·거절과 다른 이력도 차단한다. 202 직후 같은 결정이 수락·거절로 바뀌면 최신 이력을 표시한다.
- Rental 확인 중에 다른 관리자가 저장한 최신 공개 답변은 Report가 유지한다(D-RPT-26). [저장 조건](https://github.com/MoDuTa/backend/blob/f6f7982c9553802cf8210752889b063071258b20/services/report/src/main/java/com/moduta/report/domain/report/ReportRepositoryCustomImpl.java#L438-L460)과 [결정 응답](https://github.com/MoDuTa/backend/blob/f6f7982c9553802cf8210752889b063071258b20/services/report/src/main/java/com/moduta/report/application/decision/DecideReport.java#L515-L530)의 `publicReply`·`repliedAt`을 대조했다.
- [환우님 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082821196)을 반영해 반납 보정에 공개 답변을 함께 제출한 경우 수락 응답의 답변이 다르거나 누락됐거나 답변 시각이 유효하지 않으면 최신 답변 확인 경고를 한 번 표시한다. 요금 차수만 있는 정정 접수와 도난 전환 종료의 반납처 안내는 결정 이력에 그대로 표시한다. 답변을 보내지 않았거나 답변이 일치하고 시각도 유효하면 변경 경고를 표시하지 않는다.
- 상세 새로고침이나 재진입 시 최신 공개 답변과 결정 이력은 계속 조회할 수 있다. 직전 제출에 대한 경고는 사라지며 저장을 다시 요청하지 않는다.

## 반납 보정 확인과 대기 안내

[한일님 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082230908)에 따라 RPT-06·10에서 `RETURN_CORRECTION`을 제출할 때 최초 `returnStationId`를 신고 번호·버전·결정 번호·결정 유형·처리 방식·상태와 함께 기억한다. 같은 지자체의 신고 목록에서 상세를 닫았다 열거나 대기 중 공개 답변을 변경해도 이 기준이 유지된다. 다른 신고의 접수 정보는 사용하지 않는다. 메모·답변 원문을 접수 정보에 넣거나 브라우저 저장소에 기록하지 않는다. 목록 화면을 벗어나거나 지자체를 전환하면 정보가 사라지므로 이후에는 서버 이력의 일관성만 확인할 수 있다.

| 확인 단계 | 대조와 안내 |
|---|---|
| 202 `PENDING` | RPT-05·09에서 같은 결정 이력을 찾고 결정 유형·처리 방식과 반납 대여소를 최초 요청과 대조한다. 결과를 기다리는 동안 새 처리를 제출할 수 없다. |
| 200 수락 또는 대기 후 수락 | 일반 반납 보정은 최초 요청, 해당 이력의 `returnStationId`, `resultDetail.rental.returnStationId`가 모두 같아야 한다. 같은 결정 번호라도 두 응답 값이 모두 다른 대여소라면 완료 표시와 재제출을 막고 다시 조회하도록 안내한다. 아래 두 경우를 제외한 필수값 누락도 동일하게 처리한다. |
| 정정 접수 · 반납처 미확인 | [한일님 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082619021)과 Report 통합 테스트를 반영했다. `FIX_ACCEPTED`에 대여 객체가 없고 유효한 `fee.feeRevision`이 있으면 요금 정정 접수로 안내한다(D-RPT-21). |
| 도난 전환 · 반납처 미기록 | [규성님 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082605658)과 Rental F-RNT-07 A1-2, D-RNT-84 및 ERD를 반영했다. 수락된 `FIXED` 또는 `FIX_ACCEPTED`에서 대여가 `ENDED`, 종료 사유가 `THEFT_CONVERTED`이고 반납처가 명시적 null이면 상세를 유지한다. 필드가 누락되거나 다른 번호가 오면 허용하지 않는다. |
| 거절 | 제출한 반납 대여소와 결정 이력을 비교한다. 거절 응답의 현재 대여 상태는 기존 반납처를 포함할 수 있다. 거절 사유와 최신 상태를 확인한 다음 필요할 때 새 결정을 제출한다. |

두 예외에서도 결정 이력의 반납처는 필수이며 최초 요청이 있으면 반드시 일치해야 한다. 반납처 확인 완료로 표시하거나 보정을 반복하지 않는다. 종료 신고의 상세·결정 이력을 다시 열 수 있고 지자체는 공개 답변을 저장할 수 있다. 중앙 관리자는 종료 건을 조회만 한다. API-RNT-30 실제 연동은 미검증이다.

[환우님](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082603986)과 [CodeRabbit 후속 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082572251)에 따라 반납처 불일치 시 **반납 대여소 비교**에서 신고·결정 번호와 최초 요청, 결정 이력, 수락 결과의 대여소 번호만 읽기 전용으로 제공한다. 없는 반납처는 ‘확인 불가’로 표시한다. 같은 관할·신고·결정, 버전과 처리 방식이 확인되지 않거나 식별자 형식이 잘못되면 비교 정보를 숨긴다. 원문·내부 메모와 입력 폼은 표시하지 않는다. **다시 시도**는 상세 조회만 실행한다.

[규성님 의견](https://github.com/MoDuTa/admin-web/pull/17#pullrequestreview-6540446023)에 따라 서버의 자동 확인과 화면의 수동 조회를 구분했다. [결정 처리](https://github.com/MoDuTa/backend/blob/563b67b/services/report/src/main/java/com/moduta/report/application/decision/DecideReport.java)는 결과를 받지 못하면 같은 결정 번호로 즉시 한 번 더 확인한다. 그래도 결과가 불명확하면 202로 답한다. [스케줄러](https://github.com/MoDuTa/backend/blob/563b67b/services/report/src/main/java/com/moduta/report/infra/scheduler/TheftHoldRealertScheduler.java)는 기본 설정에서 한국 시간 기준 10분마다 [결정 재확인](https://github.com/MoDuTa/backend/blob/563b67b/services/report/src/main/java/com/moduta/report/application/alert/RecheckPendingDecisions.java)을 실행한다. [10분 경과 기준](https://github.com/MoDuTa/backend/blob/563b67b/services/report/src/main/java/com/moduta/report/application/alert/RecheckPendingIntakes.java)은 결정 시각에 적용된다. 따라서 첫 정기 재확인까지 약 10~20분이 걸릴 수 있다. 연동 장애가 계속되거나 운영 설정이 달라지면 더 늦어질 수 있다.

관리자는 **상세 새로고침**으로 결정 이력을 읽는다. 웹이 주기적으로 조회하거나 보정을 자동 재전송하지 않는다. 수락 또는 거절을 확인하면 대기 안내를 지운다.

## 검증과 남은 연동

`scripts/tests/reports.test.cjs`에서 역할·관할, 접수일 경계, 응답과 요청 대조, 상태 충돌, 변경된 답변, 지연된 상세를 검사한다. `scripts/reports-browser.cjs`는 모의 Gateway에서 390px·1440px, 지자체 두 곳, 행안부 일반·대표 권한, 공개 답변 등록·수정, 회수 결정과 반납 보정 수락·거절·확인 중 시나리오를 검사한다. 회수 필요 결정 직후 오래된 상세가 도착하면 재제출 없이 다시 조회하는 흐름도 포함한다. 추가 시나리오는 대기 중 공개 답변, 다른 대여소로 일치한 잘못된 이력·결과 차단, 다른 신고 열기와 기존 신고 재확인, 수동 조회 후 수락·거절 안내 전환을 다룬다. `scripts/region-browser.cjs`는 집계 중 410, 미등록 지자체 404, 정상 지자체 전환과 중앙 계정 메뉴 유지를 검사한다. [통합 검사 기록](admin-web-progress.md)에 실행 결과를 구분한다. 배포 환경의 Gateway 상태별 동작과 실제 Report·Rental 통합, 운영 종료 확정 후 인계는 미검증이다.

RNT-14 명세는 잠금 기록이나 증거가 없어도 제출을 허용한다. 현재 RPT 상세의 연결 정보를 다시 확인하며 독립적인 실시간 대여 내역 대조는 준비 중이다. Report의 RentalClient가 사용하는 RNT-30·33은 지역 Rental 수신 구현이 확인되지 않았다. 공개 결정 요청 및 결과 처리 화면은 제공하되 실제 보정 확정과 요금 조정은 백엔드 연동 후 확인해야 한다. 관리자 웹은 Rental 내부 API와 시민 전용 API를 호출하지 않는다.

관련 변경은 [고장 기타 #24](https://github.com/MoDuTa/backend/pull/24), [보정 판정 #93](https://github.com/MoDuTa/backend/pull/93), [관리자 신고 #170](https://github.com/MoDuTa/backend/pull/170), [회수와 종결 #183](https://github.com/MoDuTa/backend/pull/183), [지자체 종료 #227](https://github.com/MoDuTa/backend/pull/227)이다. [현장 작업 #363](https://github.com/MoDuTa/backend/pull/363)은 develop에 병합됐다. RNT-34~39는 서비스 간 현장 작업 반영·현황 조회용이다. 지역 Rental의 관리자용 RNT-14~16과 Report 연계용 RNT-30·33의 수신 구현은 이 변경에 포함되지 않아 웹 명령을 추가하지 않았다.
