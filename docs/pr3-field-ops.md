# PR 3 현장 운영·센터·기사 소속·재배치

## 화면과 권한

[관리자 웹 develop 085bc77](https://github.com/MoDuTa/admin-web/commit/085bc77aad0869738c1ef89d6a1e7b4024a007bb)을 기준으로 [백엔드 develop 563b67b9](https://github.com/MoDuTa/backend/tree/563b67b93c5e062016de16c781121e3799e74be3)의 [FieldOps 명세](https://github.com/MoDuTa/backend/blob/563b67b9/docs/field-ops/FieldOps_API명세서.md), [Bike 명세](https://github.com/MoDuTa/backend/blob/563b67b9/docs/bike/Bike_API명세서.md), [Gateway 경로](https://github.com/MoDuTa/backend/blob/563b67b9/gateway/src/main/resources/routes.yaml)와 실제 Controller를 대조했다. 화면 번호는 관리자 설계 기준이며 [기존 화면 대조표](figma-coverage.md)의 센터·차량 화면은 현재 메뉴의 센터·기사 관할에서 제공한다.

| 화면 | 실제 경로 | 제공 범위 |
|---|---|---|
| L-16 현장 운영 · 290:11223 | `/seoul` | FOP-01의 센터별 관할·기사·적재 현황과 FOP-41 출발 시간. 기사 수는 소속 센터 기준이며 전체 계정 수가 아니다. |
| L-31 정비센터 관리 · 290:13610, DL-12 등록·DL-25 수정 | `/seoul/centers` | 센터 등록·수정과 상세, 담당 구·동 교체, 관할 대여소, 기사 목록·소속 변경 |
| L-25 재배치 제안 · 290:12499, L-26 작업 관리 · 290:12689 | `/seoul/redistribution` | 재배치 출발 시간 조회·설정. 기사별 작업 배정 등은 연동 준비 상태 |
| L-27 분실·도난·정비 · 290:12965 | `/seoul/redistribution`의 현장 작업 | 회수·입고·정비 제출의 연동 상태 안내. 신고는 [신고·회수](pr3-reports.md)에서 관리 |

모두 일반 세션의 `TENANT_MASTER`와 `TENANT_GENERAL`에게 허용한다. 지자체는 서버가 세션에서 읽은 소속으로 고정하며 URL의 지역명을 사용하지 않는다. 기사 계정 발급·정보 수정은 기존 [계정 업무](pr2-account.md)에서만 처리한다. 현장 기사 소속 변경은 일반 담당자도 허용되며 기사 계정 관리 권한을 추가하지 않는다.

## 연동한 명령

보존한 FieldOps 6개 명령의 메서드와 경로를 재사용하고 입력·응답 검사를 보강했다. 출발 시간 2개와 정비센터 원장 3개를 더해 총 11개다. 표의 항목은 지역 서비스 Controller와 관리자 화면 구현을 확인했다. 검증은 로컬 모의 Gateway 기반이며 실제 서비스 연동은 미검증이다.

| API | 메서드와 Gateway 외부 경로 | 명령 및 처리 |
|---|---|---|
| BIK-10 | GET `/api/admin/bike/maintenance-centers` | `maintenanceCenters` 사용 상태 필터, 이름·번호순 커서 목록. 크기 1~100 |
| BIK-11 | POST `/api/admin/bike/maintenance-centers` | `centerCreate` 센터명·주소·위도·경도. UUIDv7 멱등 키와 HTTP 201, 초기 버전 1 확인 |
| BIK-12 | PATCH `/api/admin/bike/maintenance-centers/{centerId}` | `centerUpdate` 실제 수정한 필드와 변경 사유, 이전 버전. HTTP 200과 변경된 버전 확인 |
| FOP-01 | GET `/api/admin/field-ops/centers` | `centerList` 전체 운영 요약, 단일 페이지 |
| FOP-02 | GET `/api/admin/field-ops/centers/{centerId}` | `centerDetail` 센터 좌표·권역·기사·대여소·이관 대기 |
| FOP-03 | GET `/api/admin/field-ops/admin-areas` | `areaList` 활성 행정구역과 배정 현황, 단일 페이지 |
| FOP-04 | PUT `/api/admin/field-ops/centers/{centerId}/regions` | `regionReplace` 선택한 전체 권역으로 교체. 이관 대기·예정 방문 해제 결과 표시 |
| FOP-05 | GET `/api/admin/field-ops/drivers` | `fieldDrivers` 센터·업무 중 여부, 기사 번호순 커서 목록. 크기 1~50 |
| FOP-06 | PATCH `/api/admin/field-ops/drivers/{driverId}/center` | `driverCenter` 새 소속 센터만 전송하고 기사와 센터 번호 확인 |
| FOP-41 | GET `/api/admin/field-ops/departure-times` | `departureTimes` 등록 전 빈 목록과 마지막 변경 시각 구분 |
| FOP-42 | PUT `/api/admin/field-ops/departure-times` | `departureReplace` 지자체 전체 출발 시간 교체. 한국 시간 HH:mm, 한 개 이상, 중복 불허 |

- [BIK-10~12 구현](https://github.com/MoDuTa/backend/pull/253)에서 정비센터 원장을 변경한다. 좌표는 소수 일곱 자리까지 허용한다. 등록 결과가 불분명하면 같은 대화상자에서 같은 키와 입력으로만 재확인한다. 수정 충돌 `BIK_CENTER_CONFLICT` 시 최신 센터를 다시 조회한다. FieldOps의 EV-BIK-02 사본은 늦게 도착할 수 있다.
- [센터 관할과 소속](https://github.com/MoDuTa/backend/pull/74)에서 FOP-01의 센터 번호가 중복되거나 집계값이 잘못되면 현황 표시와 기사 소속 변경을 중단한다. FOP-02의 센터 번호·권역·기사·관할 대여소를 확인하고 다른 지자체의 대여소가 섞이면 편집을 막는다. 관할 대여소를 펼칠 때 중복 번호를 제거하고 5곳씩 STN-05로 이름·좌표·재고를 조회한다. 대여소 좌표는 자전거 위치를 나타내지 않는다.
- 권역 변경은 FOP-04로 전체 목록을 교체한다. 행정동의 상위 구는 FOP-03 응답의 매핑을 따른다. 활성 행정구역 응답에 중복·형식 오류가 있거나 다음 페이지가 남으면 저장을 막고 재조회를 안내한다. 정상 조회 후 사용자가 모든 선택을 해제하고 확인한 경우에만 빈 목록을 보낸다.
- 권역 저장과 [출발 시간 변경](https://github.com/MoDuTa/backend/pull/288) 직전에 기존 상태를 다시 읽는다. 다른 사용자의 변경을 발견하면 덮어쓰지 않고 재확인을 안내한다. `FOP_REGION_DUPLICATED` 등 서버 판정에 따르며, 두 API 모두 조건부 버전 입력이 없어 조회와 저장 사이의 동시 변경 방지까지 필요하면 백엔드 협의가 필요하다.
- 기사 계정이 활성이고 잠금이 없으며 업무 중이 아니고 정상·고장 적재가 모두 0일 때 다른 사용 중 센터를 선택할 수 있다. 진행 중 스캔과 보류 적재는 서버의 `FOP_DRIVER_BUSY` 판정을 따른다. 결과가 불분명하면 다시 조회한다.

## 센터 원장과 기사 소속 변경 전 확인

- [원장 행 검증](../src/lib/admin/field.ts)은 BIK-10의 UUIDv7 센터 번호, 세션과 일치하는 소속, 공백이 아닌 센터명·주소, 좌표 범위와 정밀도, `ENABLED` 또는 `DISABLED` 상태, 양의 정수 버전을 요구한다. 불완전한 행은 상태를 추측하지 않고 **다시 조회**를 표시한다. 해당 행에 상세·수정 버튼을 제공하지 않으며 함께 조회된 정상 센터의 수정은 유지한다.
- BIK-11 등록 기본 상태는 서버가 정한다. BIK-12는 기존 버전과 변경 사유 및 바뀐 값만 보낸다. 사용 중지 센터의 주소만 바꾸면 `useStatus`를 전송하지 않고, 변경 응답에서도 사용 중지 상태와 증가한 버전을 확인한다.
- [기사 변경 처리](../src/lib/admin/driver-move.ts)는 수정창을 열 때의 기사 정보를 유지한다. 저장 시 FOP-02로 선택 센터의 상세·번호·이름·사용 가능 상태를 검증한다. 이어 [FOP-05 목록](https://github.com/MoDuTa/backend/blob/563b67b/services/field-ops/src/main/java/com/moduta/fieldops/application/admin/ListDrivers.java)을 `size=50`으로 조회한다. 기사 번호 검색은 제공되지 않는다. 소속·업무 변경을 가리지 않도록 필터를 제외하고 직전 커서를 따라 정확히 같은 `driverId`를 찾는다.
- 기존 소속(미배정 포함)이 달라지거나 계정·잠금·업무 상태, 정상·고장 적재, 추가 회수 가능량을 확인할 수 없으면 변경을 중단한다. 조회 실패, 기사 누락, 손상된 응답과 반복 커서에서도 PATCH를 보내지 않는다. 정상일 때만 FOP-06으로 새 `centerId`를 보내고 응답의 기사·센터 번호가 일치하면 기사 목록과 센터 현황을 갱신한다.
- [AssignDriver](https://github.com/MoDuTa/backend/blob/563b67b/services/field-ops/src/main/java/com/moduta/fieldops/application/admin/AssignDriver.java)는 행 잠금 후 활동·적재 등을 검증하지만 기존 소속을 조건으로 받지 않는다. 마지막 조회와 변경 사이에 다른 관리자가 저장할 수 있다. 이 구간까지 보호하려면 백엔드에서 미배정까지 포함한 기대 소속 또는 버전과 실제 값을 같은 트랜잭션에서 대조하는 계약이 필요하다. 현재 요청에 임의 필드를 넣지 않았다.

## 명세와 실제 Controller의 차이

[FieldOpsAdminController](https://github.com/MoDuTa/backend/blob/563b67b9/services/field-ops/src/main/java/com/moduta/fieldops/api/admin/FieldOpsAdminController.java)는 01~06·41·42만 제공한다. Bike의 [CenterController](https://github.com/MoDuTa/backend/blob/563b67b9/services/bike/src/main/java/com/moduta/bike/api/admin/CenterController.java)는 10~12만 처리한다. 아래 경로는 Gateway의 RT-GWY-43·52에 포함되지만 실제 관리자용 매핑이 없어 명령으로 등록하지 않았다. 명세상의 작업을 실제로 수행하거나 성공으로 모의 표시하지 않는다.

| API | 명세상 경로 | 대기 중인 기능과 적용 조건 |
|---|---|---|
| FOP-07 | GET `/api/admin/field-ops/dashboard` | 기준 시각, 재고 최소·적정·최대, AI 적용 여부. Prediction 내부 API를 직접 호출하지 않는다. |
| FOP-08 | GET `/api/admin/field-ops/routes` | 기사별 경로·방문·작업 상세 및 미배정 사유 |
| FOP-09·10 | GET `/api/admin/field-ops/recovery-targets`, GET `/api/admin/field-ops/not-found-reports` | 고장·신고 회수 대상과 미발견 이력 |
| FOP-11 | POST `/api/admin/field-ops/reassignments` | 한 작업의 번호, 배정 순서와 동일 센터 업무 중 기사 번호. 일괄 배정 제외 |
| FOP-12 | POST `/api/admin/field-ops/outside-recoveries` | 대여소 밖 수동 회수 배정 |
| FOP-13 | POST `/api/admin/field-ops/offline-intakes` | 자전거·센터·증빙, 동일 멱등 키. 처리 중에는 완료로 표시하지 않는다. |
| FOP-17·18 | GET `/api/admin/field-ops/work-stats`, GET `/api/admin/field-ops/work-records` | 기사별 완료 재배치는 `relocationVisitCount`만 사용한다. 작업별 완료·취소 건수와 절감 효과를 생성하지 않는다. |
| BIK-08·21 | GET `/api/admin/bike/repair-tasks`, GET `/api/admin/bike/repair-tasks/{intakeId}` | 정비 목록·입고별 진행 조회 |
| BIK-09 | POST `/api/admin/bike/repair-tasks/{intakeId}/submissions` | 동일 제출 번호로 정비 완료를 확인한다. HTTP 202·부분 해결·거절을 완료 처리하지 않는다. 수동 재투입은 제외한다. |

| 백엔드 PR | develop 반영 상태와 관리자 웹 영향 |
|---|---|
| [Rental #363](https://github.com/MoDuTa/backend/pull/363) | 병합. RNT-34~39는 같은 지역의 FieldOps·Bike가 현장 스캔, 입고·정비 결과를 반영하고 현황을 조회하는 내부 API다. 관리자 웹에서 직접 호출하지 않는다. |
| [FieldOps #372](https://github.com/MoDuTa/backend/pull/372) | 미병합. FOP-30~32는 배송기사 앱의 회수 스캔·센터 입고·미발견 보고다. 관리자 단건 배정 FOP-11과 오프라인 입고 FOP-13은 별도 구현을 기다린다. |
| [Bike #389](https://github.com/MoDuTa/backend/pull/389) | 미병합. 센터 정비 완료 제출과 입고번호별 결과 재조회를 다룬다. 병합 후 BIK-08·09·21 각각의 관리자 경로, 부분 해결, 응답 유실 후 동일 제출 조회를 확인한다. |

[Prediction #323](https://github.com/MoDuTa/backend/pull/323)은 재고·이용 기록과 대여소 사본을 다룬다. [PRD-02~04](https://github.com/MoDuTa/backend/blob/563b67b9/docs/prediction/Prediction_API명세서.md)는 각각 지자체, 행안부, ROOT가 쓰는 GET `/api/admin/prediction/stations`, `/api/central/prediction/stations`, `/api/ops/prediction/stations`다. 세 Controller는 확인되지 않았다. L-15의 [좌표 기반 분포도](pr3-stations.md)에서 연동 준비를 안내하고 PRD-02 계약 검사로 예측 제외와 불가, 포화·적정·부족을 구분했다. 현재 재고로 임의의 예측 단계를 정하지 않는다. FOP-07의 배정 판단과 PRD-02의 예측 단계도 따로 처리한다. [#377](https://github.com/MoDuTa/backend/pull/377)은 기사 위치 전송 보호 관련 문서 변경이다. 이 화면은 기사 위치를 수집하지 않는다.

## 지역 업무 중단

[Gateway #374](https://github.com/MoDuTa/backend/pull/374)의 검증 기준과 [지역 경로 구현](https://github.com/MoDuTa/backend/blob/563b67b9/gateway/src/main/java/com/moduta/gateway/route/Destinations.java)을 따른다. `ACTIVE`에서는 평소대로 처리한다. `404 GWY_TENANT_NOT_FOUND`이면 지자체 정보 확인을, `410 GWY_TENANT_REMOVED`이면 소속 지자체 운영 상태 확인을 안내한다. `BLOCKED`와 `REMOVED`는 같은 410을 반환하므로 구분해 표시하지 않는다.

두 오류에서 해당 화면의 목록·상세와 편집창을 닫고 진행 중인 조회를 취소한다. 늦게 도착한 결과를 무시하고 추가 조회와 변경을 중단한다. 저장 중이면 이용 재개 후 최신 상태를 먼저 확인하도록 안내한다. 로그인은 유지하며 경로·대상 404, 권한·소속·준비 상태 403, 일시 장애와 시간 초과는 [별도로 처리한다](pr3-assets.md#gateway-오류-구분).

## 검증

- `scripts/tests/field.test.cjs` 22건(기존 19건과 원장 검증 3건), `scripts/tests/driver-move.test.cjs` 20건을 통과했다. `scripts/centers-browser.cjs`에서 원장 이상 행의 수정 제한과 정상 행 주소 수정, 재조회 후 복구를 검사한다. 기사 변경 전 실패 시 PATCH 0회, 정상 중복 클릭 시 1회도 확인한다.
- `scripts/field-browser.cjs`는 1440px 지자체 대표와 390px 일반 담당자로 서로 다른 지자체를 확인한다. 센터 등록·수정, 권역 저장과 대여소 참조, 잘못된 행정구역 응답 시 저장 차단과 재조회 후 배정 유지, 기사 소속 변경, 출발 시간 저장과 준비 상태를 검사한다. 모의 Gateway 실행 결과는 [진행 기록](admin-web-progress.md)에 기록한다.
- 실제 Gateway 지역 전환과 운영 AWS 검증은 남아 있다. 서비스 연동 시 EV-BIK-02 사본 도착 지연, STN-18 관할표, 동시 저장 충돌, 기사 업무 시작 경합 및 출발 시간 설정 후 재계산을 확인한다.
