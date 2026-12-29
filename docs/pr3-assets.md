# PR 3 자전거·단말·비콘과 시뮬레이터

[업무 명령 집계와 검증 기준](pr3-api-coverage.md) · [대여소·지도·비콘](pr3-stations.md) · [센터·정비](pr3-field-ops.md) · [신고·반납 보정](pr3-reports.md)

관리자 웹 [develop 085bc77](https://github.com/MoDuTa/admin-web/commit/085bc77aad0869738c1ef89d6a1e7b4024a007bb)과 백엔드 [develop 563b67b9](https://github.com/MoDuTa/backend/tree/563b67b93c5e062016de16c781121e3799e74be3)를 기준으로 한다. [이전 대조 이후 변경](https://github.com/MoDuTa/backend/compare/5a5ebedf2b979fc3c79334b30a59417d4d59eee2...563b67b93c5e062016de16c781121e3799e74be3)에서 자전거·단말·시뮬레이터의 관리자 경로는 그대로 유지됐다.

## 화면과 접근 범위

| 설계 화면 | 웹 경로 | 역할과 허용 범위 |
|---|---|---|
| L-30 [자전거 관리](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-13469), DL-11 등록, DL-24 수정 | `/seoul/bicycles` | TENANT_MASTER·TENANT_GENERAL이 소속 지역의 자전거를 관리한다. L-19 상태와 이력은 아래 Rental 의존성을 따른다. |
| 지역별 자전거 조회 · BIK-05·06 | `/national/bicycles` | CENTRAL_MASTER·CENTRAL_GENERAL이 지자체를 지정해 운영 상태와 사유를 조회한다. 지자체를 바꾸면 결과와 상세를 초기화한다. |
| L-29 대여소 관리, 재고·예측 현황, F-STN-04 비콘 점검 | `/seoul/stations`, `/seoul/inventory`, `/seoul/beacons` | 지자체 두 역할이 조회·관리한다. 긴급 중지는 대표만 가능하다. [STN-04~10 경로와 처리 기준](pr3-stations.md)을 따른다. |
| P-18 업무 점검 · 04-5 시뮬레이터 조회 | `/platform/simulator` | ROOT 일반 세션만 조회한다. 플랫폼 계정·청구 담당자와 지자체·행안부 역할에는 메뉴와 명령 권한이 없다. |

공통 표와 대화상자, Pretendard, 로고, 메뉴·경로, 모바일 레이아웃을 재사용했다. 지자체 경로의 이름은 지역 판정에 쓰지 않는다. BFF가 로그인 소속과 입력 및 응답의 지역을 대조한다. 중앙 관리자가 조회해도 Bike는 지역 서비스다. 시뮬레이터 조회는 중앙 서비스이며 `tenantId`는 검색 조건으로만 전달한다.

## 자산 관리

[BIK 명세](https://github.com/MoDuTa/backend/blob/563b67b9/docs/bike/Bike_API명세서.md), [기능 명세](https://github.com/MoDuTa/backend/blob/563b67b9/docs/bike/Bike_기능명세서.md), [Gateway RT-GWY-52·53](https://github.com/MoDuTa/backend/blob/563b67b9/gateway/src/main/resources/routes.yaml), Bike 서비스의 요청·조회 모델과 Controller를 대조했다. 아래 8개는 웹과 서버 매핑이 있으며 로컬 모의 Gateway 및 단위 검사로 확인했다. 실제 서비스와 단말 연동은 미검증이다.

| API | Method와 Gateway 경로 | 명령 | 서버와 화면 동작 |
|---|---|---|---|
| BIK-01 | POST `/api/admin/bike/bikes` | `bikeCreate` | AdminBikeController. 종류 한 건, HTTP 201과 발급 ID·소속 번호 대조 |
| BIK-02 | GET `/api/admin/bike/bikes` | `bikeList` | 종류·상태·미해결 사유·번호 검색, 상태별 대수와 커서 |
| BIK-03 | GET `/api/admin/bike/bikes/{bikeRef}` | `bikeDetail` | 사유·근거와 발생 시각, 현재 연결 번호, 교체 가능 시각, 차단 가능한 연결 |
| BIK-04 | PATCH `/api/admin/bike/bikes/{bikeRef}` | `bikeType` | 현재 종류 코드와 변경할 한글 종류, 변경 사유를 전송하고 결과 대조 |
| BIK-05 | GET `/api/central/bike/bikes` | `centralBikeList` | CentralBikeController. 번호·상태·사유 필터, 종류 비공개 |
| BIK-06 | GET `/api/central/bike/bikes/{bikeRef}` | `centralBikeDetail` | 선택 지역의 자전거 번호, 운영 상태와 사유 코드만 표시 |
| BIK-07 | POST `/api/admin/bike/bikes/{bikeNo}/device-bindings` | `bikeBind` | DeviceController. 최초 연결과 일반·분실·탈취 교체 구분. 대상과 SAVED 확인 |
| BIK-20 | POST `/api/admin/bike/bikes/{bikeNo}/device-blocks` | `bikeBlock` | 대상 연결과 분실·탈취 구분, 확정 시각을 확인한다. 영구 차단 전 확인 필수 |

- 목록 20행씩, 요청 크기 1~100. 커서·응답 형식·소속 불일치를 정상 목록으로 표시하지 않는다. 자산 운영 상태 ACTIVE·INSPECTION·DEVICE_CHECK와 대여 이용 상태를 구분한다.
- 단말 차단 후보의 `keyState`는 문자열로 확인한다. 배열 등 잘못된 값이 들어오면 해당 상세에서 차단을 진행할 수 없다.
- 등록·단말 연결·차단은 UUIDv7 멱등 키를 사용한다. 요청 중에는 재제출을 막는다. 등록 결과를 확인할 수 없을 때는 종류를 고정하고 같은 대화상자에서 같은 키로 확인한다. 단말 변경 재시도는 대상과 입력을 유지한다. 창을 닫거나 새로고침하면 키가 유지되지 않으므로 목록·상세를 먼저 확인한다.
- 연결은 설정 완료 확인 및 32바이트 공개키를 표준 Base64로 받는다. 교체 시 기존 연결 번호와 사유가 필요하다. 일반 교체 제한 시각과 영구 차단의 영향을 안내한다. 장치 설정 완료·실제 대여 가능 여부는 별도로 확인한다. [지역 간 단말 이전 기준 #268](https://github.com/MoDuTa/backend/pull/268)과 [자전거 일괄 등록 #329](https://github.com/MoDuTa/backend/pull/329)의 내부 작업은 별도다.
- 고장 관련 신고는 자전거 번호로 RPT-04를 검색한다. 자전거의 센터 변경, 임의로 만든 GPS 경로와 전체 정비·스캔 이력은 제공하지 않는다.

### 사고 단말 차단과 결과 확인

[환우님 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082217162)과 [CodeRabbit 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082104855)은 같은 문제다. 기존 화면에서 분실 A와 탈취 B의 결과가 모두 미확인일 때 A를 다시 제출하면 처음과 다른 키가 발급됐다. [DeviceController](https://github.com/MoDuTa/backend/blob/563b67b9/services/bike/src/main/java/com/moduta/bike/api/admin/DeviceController.java)와 [BlockBikeDevice](https://github.com/MoDuTa/backend/blob/563b67b9/services/bike/src/main/java/com/moduta/bike/application/BlockBikeDevice.java)는 관리자·지역·요청 키를 기준으로 자전거 번호, 연결 번호와 사고 구분이 일치해야 최초 결과를 복원한다.

- 동일 단말에 두 사고가 접수되는 상황을 피하려고 최초 차단 요청 하나만 대화상자에서 유지한다. 응답 유실·불완전한 응답·일시 장애 시 입력과 다른 변경을 잠근다. **차단 결과 확인**은 기존 본문과 같은 UUIDv7 키로 BIK-20을 수동 재시도한다. 다른 대상이나 사고 구분으로 바꿔 전송할 수 없다.
- HTTP 200에서 대상 연결 번호, 사고 구분과 처리 시각을 확인하면 요청 키를 정리한다. 계약에 명시된 400·403·404·409 업무 거절도 미확인 상태를 해제한다. 연결 충돌의 경우 창을 닫고 최신 상세를 다시 확인해야 한다. 새 업무는 별도의 키를 발급한다. 창을 닫으면 이 기록은 사라진다.
- [한일님 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082230912)에 따라 차단 성공 시 상세창을 유지하고 BIK-02 목록과 같은 자전거의 BIK-03 상세를 갱신한다. 서버가 반환한 현재·이전·재사용 보류 연결과 만료 시각을 표시한다. 현재 단말을 차단하면 유효한 이전 연결은 원래 만료 시각까지 HELD가 될 수 있다. 서버 처리 시점의 상태를 화면에서 추정하지 않는다.
- 상세 조회가 실패하거나 차단한 연결이 다시 노출되면 차단 성공 안내를 유지하면서 최신 상세만 재조회하도록 한다. BIK-20을 자동 재전송하지 않는다. 다른 자전거를 열면 이전 조회가 새 상세에 반영되지 않는다. 차단 성공은 Rental의 사본 반영 완료를 보장하지 않는다.

## Gateway 오류 구분

[백엔드 #374](https://github.com/MoDuTa/backend/pull/374)의 지역 경로 검증 기준이 병합됐다. [Gateway 구현](https://github.com/MoDuTa/backend/blob/563b67b9/gateway/src/main/java/com/moduta/gateway/route/Destinations.java)과 동일하게 HTTP 상태와 오류 코드를 함께 확인한다. `ACTIVE` 지역은 기존 경로로 처리한다.

| 응답 | 화면 처리 |
|---|---|
| `404 GWY_TENANT_NOT_FOUND` | 지자체 정보 확인을 안내하고 해당 지역 업무를 중단한다. |
| `410 GWY_TENANT_REMOVED` | `BLOCKED`와 `REMOVED` 모두 같은 이용 불가 안내를 표시한다. 행안부는 다른 지자체를 선택할 수 있고 소속 관리자는 운영 상태를 확인하도록 안내한다. |
| `404 GWY_ROUTE_NOT_FOUND` 또는 업무 데이터 404 | 경로 오류와 개별 대상 누락을 구분하고 지역 전체를 차단하지 않는다. |
| `403 GWY_FORBIDDEN`·`GWY_TENANT_MISMATCH`·`GWY_READY_CHECK_PENDING` | 권한 거절·소속 불일치·지자체 준비 확인 대기를 구분한다. |
| 503·504 또는 네트워크 오류 | 일시 장애와 응답 지연을 지역 상태와 구분한다. 변경 결과가 불확실하면 재제출 전 결과 확인을 안내한다. |

지역 미등록·이용 불가가 확인되면 해당 지역 화면의 조회를 취소하고 이전 데이터와 변경 버튼을 제거한다. 지연 응답을 무시하며 같은 화면에서 자동 재시도하지 않는다. 로그인, 행안부의 지역 선택과 독립된 중앙 업무는 유지한다. 시민용 이용 내역 경로로 전환하지 않는다.

## Rental 및 일괄 자산 연동 대기

[Rental 명세](https://github.com/MoDuTa/backend/blob/563b67b9/docs/rental/Rent_API명세서.md)와 [Integration 명세](https://github.com/MoDuTa/backend/blob/563b67b9/docs/integration/Integration_API명세서.md)에 아래 GET이 있다. Gateway 경로는 있으나 지역 서비스의 해당 관리자 Controller가 확인되지 않아 명령을 등록하지 않았다. `BikeUsage`와 `UsageHistory` 타입, 이력·상태 표시의 계약 검사와 준비 안내를 두었다.

| API | 외부 경로 | 남은 확인 |
|---|---|---|
| RNT-15 | `/api/admin/rental/bikes` · `/api/central/rental/bikes` | 현재 대여소, 대여 이용 상태, 최종 신호 시각의 지역·번호 대조 |
| RNT-16 | `/api/admin/rental/bikes/{bikeNo}/usage-histories` · `/api/central/rental/bikes/{bikeNo}/usage-histories` | 최근 변경순 1년 이력, 이용 상태와 대여소 변경 중심 |
| ITG-01 | `/api/admin/integration/asset-results` | 지자체 대표의 일괄 검증 결과. 관리자용 Controller 미확인. 내부 자산 통지와 별개 |

- [Rental #363](https://github.com/MoDuTa/backend/pull/363)은 병합됐다. RNT-34~39는 FieldOps와 Bike의 내부 현장 작업 반영·현황 조회용이다. RNT-15·16의 이용 상태와 변경 이력은 해당 관리자 경로가 구현될 때까지 준비 상태를 유지한다.
- [Station #393](https://github.com/MoDuTa/backend/pull/393)은 미병합이다. STN-11~13은 Integration이 대여소·비콘을 묶음으로 등록하고 미등록 행을 재개하거나 결과를 조회하는 내부 경로다.
- [Integration #395](https://github.com/MoDuTa/backend/pull/395)는 미병합이다. 자산 반영과 실패 행 재개, Prediction용 공개 번호 조회 ITG-11을 다룬다. 관리자용 ITG-01과 이관·예외 관리 ITG-02~06·09는 별도로 Controller와 권한을 확인해야 한다.
- 배송기사 앱 [#372](https://github.com/MoDuTa/backend/pull/372)와 센터 정비 [#389](https://github.com/MoDuTa/backend/pull/389) 모두 미병합이다. [현장 운영 문서](pr3-field-ops.md)에 정비 목록·제출·결과 조회 대기 항목을 구분했다.

## ROOT 시뮬레이터

[SIM 명세](https://github.com/MoDuTa/backend/blob/563b67b9/docs/simulator/Simulator_API명세서.md)와 OpsStatusController, RT-GWY-49의 GET을 사용한다. 다섯 조회 모두 웹과 백엔드 매핑을 확인했다. 시연용 실제 장치나 결제 서비스를 실행하지 않았다.

| API | Method와 Gateway 경로 | 명령 | 조건 |
|---|---|---|---|
| SIM-07 | GET `/api/ops/simulator/devices` | `simulatorDevices` | 지자체·대여소·자전거 중 하나 이상. 위치·잠금·세션·미전송·장애와 단말 상세 |
| SIM-08 | GET `/api/ops/simulator/beacons` | `simulatorBeacons` | 지자체나 대여소 필수. 가상 비콘 상태와 이상 재현 |
| SIM-09 | GET `/api/ops/simulator/readiness` | `simulatorReadiness` | 연결·대기 수, 설정 유무, 사본 대조와 결제 이상 상태 |
| SIM-10 | GET `/api/ops/simulator/mock-transactions` | `simulatorTransactions` | 결제 또는 환불 번호 한 개. 원 결제와 취소 연결을 확인한다. |
| SIM-11 | GET `/api/ops/simulator/console-actions` | `simulatorActions` | 자전거·대상 종류·대상 번호, 초기화 시 전체 조작 첫 페이지 |

단말·비콘·조작 기록은 10행씩 커서를 사용한다. 조회 조건과 응답이 다르면 재조회를 안내한다. [모의 거래 입력 #340](https://github.com/MoDuTa/backend/pull/340)과 [단말 이동·잠금 #269](https://github.com/MoDuTa/backend/pull/269)을 참고했다. 키 적재·공통 설정·배치·이동 명령 SIM-01~05는 조회 범위에서 제외했고, SIM-06 이상 재현의 Controller는 확인되지 않았다.

## 검증

- 단말 연결 상태의 잘못된 자료형을 거절하는 회귀 검사를 포함해 `scripts/tests/bikes.test.cjs` 13건과 `scripts/tests/simulator.test.cjs` 11건을 통과했다. 공통 지역 오류와 지연 응답은 `scripts/tests/region.test.cjs`에서 검증한다.
- `scripts/assets-browser.cjs`는 지자체 두 곳과 중앙 조회 전환, 등록·종류 변경·단말 연결·차단, ROOT 데스크톱·모바일 다섯 조회를 검사한다. 1440px·390px에서 차단 중복 클릭, 결과 미확인 후 입력 고정과 최초 키 재사용, 최신 상세 실패·지연 및 재조회, 보류 단말의 별도 차단과 자전거 전환도 검사한다. `scripts/region-browser.cjs`는 자전거 등록 중 410이 발생했을 때 재제출 방지와 로그인 유지를 확인한다. 모의 Gateway 결과는 [전체 검증 기록](admin-web-progress.md)에 남긴다.
- 실제 Gateway·지역 서비스·운영 AWS·단말 검증은 남아 있다. 실연동 시 관리자 권한과 필터, 지역 상태 전환과 라우팅, 발급 키 재처리, 기존 단말 교체 조건, 사본 지연과 상태 전이를 확인한다. 대여소 표시는 현재 좌표 기반 분포도이며 실제 도로 배경 지도 연동은 후속 PR에서 다룬다.
