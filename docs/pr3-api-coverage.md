# PR 3 업무 명령·API 대조표

## 기준과 범위

- 관리자 웹 [#13](https://github.com/MoDuTa/admin-web/pull/13), [#15](https://github.com/MoDuTa/admin-web/pull/15) 병합 후 [develop 085bc77](https://github.com/MoDuTa/admin-web/commit/085bc77aad0869738c1ef89d6a1e7b4024a007bb)을 기준으로 한다. `admin-web-api`의 85개 명령 중 48개는 PR 2에 재사용했다. 나머지 37개를 도메인별로 선별하고 PR 2에서 추가한 11개와 기존 세션 처리를 유지했다.
- [백엔드 982f034](https://github.com/MoDuTa/backend/tree/982f034ba64666aad26598bfbe979b1e4e6752de)에서 API·기능 명세, Gateway, Controller·DTO와 관련 서비스·테스트를 대조했다. 이전 [develop 5a5ebed](https://github.com/MoDuTa/backend/tree/5a5ebedf2b979fc3c79334b30a59417d4d59eee2)까지의 [차이](https://github.com/MoDuTa/backend/compare/982f034ba64666aad26598bfbe979b1e4e6752de...5a5ebedf2b979fc3c79334b30a59417d4d59eee2)는 회원 이관 #346·365와 기사 위치 전송 문서 #377이다. 이번 업무의 외부 요청과 응답 계약에는 변화가 없다.
- [역할별 화면](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9074)과 [화면설계서 v0.1](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=1206-4109)의 화면, 대화상자, 설명 및 API 목록을 참고했다. 실제 메뉴는 [navigation.ts](../src/lib/admin/navigation.ts)가 결정한다. 자산 상태·이력은 자전거 상세, 반납·해제 실패 보정은 신고 상세, 출발 시간은 재배치 화면에 모았다.
- 화면에서 `POST /internal/admin/run`으로 전달한 명령을 [registry.ts](../src/lib/admin/registry.ts)와 [commands.ts](../src/lib/admin/commands.ts)로 검사한다. Gateway로 보낼 때만 외부 접두어 `/api`를 한 번 붙인다. 이번 집계에서 인증·세션·준비 확인 전용 경로는 제외했다.

## 백엔드 변경 대조

작업 시작 시점 [develop 2abea69](https://github.com/MoDuTa/backend/tree/2abea69d9f24ae0d4e189f7e0577ab8c5461dfea)의 [이전 기준 이후 변경 8건](https://github.com/MoDuTa/backend/compare/5a5ebedf2b979fc3c79334b30a59417d4d59eee2...2abea69d9f24ae0d4e189f7e0577ab8c5461dfea)을 대조했다. 이 차이로 PR 3의 관리자 명령이 더 늘지는 않았다.

- [#363](https://github.com/MoDuTa/backend/pull/363)은 Rental 내부 현장 처리·조회 RNT-34~39다. 내부 경로를 브라우저나 관리자 서버에서 호출하지 않는다.
- [#374](https://github.com/MoDuTa/backend/pull/374)는 지역 배포·철거와 경로 검증 기준을 다룬다. [Gateway 경로](https://github.com/MoDuTa/backend/blob/2abea69/gateway/src/main/resources/routes.yaml), `GatewayRouting`, `Destinations`, `GatewayFailure` 및 관련 테스트와 대조해 아래 오류 처리를 추가했다. 지역별 실제 배포 여부는 미확인이다.
- Account #400은 담당자 조회 색인, #385는 청구 담당자 상태 목록이다. #409는 배송기사 로그인, #410은 시민 비밀번호 재설정이다. #366은 이용권 구매·발급·내 이용권 조회, #371은 마일리지 적립 대조·마감 결과다. 이 변경으로 자산·현장·신고 권한을 확대하지 않았다.
- [#372](https://github.com/MoDuTa/backend/pull/372) 기사 회수·입고·미발견, [#389](https://github.com/MoDuTa/backend/pull/389) 정비 완료 제출, [#393](https://github.com/MoDuTa/backend/pull/393) 대여소·비콘 일괄 등록, [#395](https://github.com/MoDuTa/backend/pull/395) 자산 반영·실패 행 재개는 확인 시 미병합이다. 병합 후에도 관리자용 Controller와 Gateway 허용 경로를 각각 확인한다.

검증 중 [#352](https://github.com/MoDuTa/backend/pull/352)가 병합돼 [develop a6c5676](https://github.com/MoDuTa/backend/compare/2abea69d9f24ae0d4e189f7e0577ab8c5461dfea...a6c567666926643e055b50d196b8122a31cadf8a)까지 총 9건을 확인했다. 대여 요청·단말 증거 관련 명세와 DB 설명 변경으로, 추가된 관리자 Controller나 RNT-14~16·30·33 계약 변경은 없다. 위 미병합 4건은 같은 시점에 모두 열려 있었다.

### PR #17 리뷰 시점

[백엔드 563b67b](https://github.com/MoDuTa/backend/compare/a6c567666926643e055b50d196b8122a31cadf8a...563b67b93c5e062016de16c781121e3799e74be3)까지 재확인했다. 추가된 [#433](https://github.com/MoDuTa/backend/pull/433)은 1년이 지난 대여와 조회 기간에 대한 명세 변경이다. 검증 중 병합된 [#422](https://github.com/MoDuTa/backend/pull/422)까지 [추가 대조](https://github.com/MoDuTa/backend/compare/563b67b93c5e062016de16c781121e3799e74be3...6aea49e671869fae00e6939b7b50f5c2b56aa1fd)했다. 이관 회원 보관·파기 기준은 아래 관리자 계약을 변경하지 않는다. [후속 변경 f663cf9까지](https://github.com/MoDuTa/backend/compare/6aea49e671869fae00e6939b7b50f5c2b56aa1fd...f663cf9442912a81b787b347f07008f013eb08e3) Account·Mileage와 철거 전 이용 내역 인수 관련 변경을 확인했다. 리뷰 대상인 자산·현장 운영·신고의 계약은 유지된다. [a4b202e까지](https://github.com/MoDuTa/backend/compare/f663cf9442912a81b787b347f07008f013eb08e3...a4b202e4fbb4bf89061140d519cb8849ea8ad63b)의 시민 신고 접수 시 잠근 대여소 검증, Bike 내부 이벤트, 이관 도구 변경도 관리자 요청 경로와 응답 계약에 영향이 없다. 이번 수정은 기존 관리자 명령을 재사용하며 101개 명령과 메서드·경로 조합 99개를 유지한다.

| 기존 API | 이번 검증 기준 |
|---|---|
| [BIK-20·03](pr3-assets.md) | 미확인 차단은 입력 고정 후 동일 키로 확인한다. 성공 시 목록과 동일 자전거 상세를 갱신한다. |
| [BIK-10~12, FOP-02·05·06](pr3-field-ops.md) | 불완전한 센터 원장 수정 차단, 저장 직전 대상 센터와 기사 상태 재확인. 조회와 PATCH 사이의 경쟁은 조건부 변경 계약이 필요하다. |
| [RPT-05·06·09·10](pr3-reports.md) | 최초 요청·결정 이력·수락 결과의 반납 대여소 대조. 요금 차수만 있는 정정 접수와 도난 전환 종료의 반납처 미기록을 구분하고, 서버의 정기 재확인과 관리자의 수동 조회를 구분한다. |

## 지역 상태와 화면 처리

| Gateway 결과 | 관리자 웹 처리 |
|---|---|
| ACTIVE 정상 응답 | 요청한 소속·선택 지자체의 업무를 계속한다. |
| 404 `GWY_TENANT_NOT_FOUND` | 지자체 정보를 확인하도록 안내한다. |
| 410 `GWY_TENANT_REMOVED` | BLOCKED와 REMOVED를 구분하지 않는다. 중앙 담당자는 다른 지자체를 선택할 수 있다. 소속이 고정된 담당자는 운영 상태를 확인한다. |
| 404 `GWY_ROUTE_NOT_FOUND`, 업무 데이터 404 | 경로 오류와 대상 누락을 구별한다. 지자체 전체를 차단하지 않는다. |
| 403 접근 거절·지자체 불일치·준비 대기 | 기존 권한·데이터 격리·준비 확인 규칙을 유지한다. |
| 503·504, 통신 장애 | 일시 오류로 처리한다. 지역 철거로 판정하거나 변경 요청을 자동 재전송하지 않는다. |

[지역 요청 처리](../src/lib/admin/region.ts)와 [화면 경계](../src/components/live/RegionalPanel.tsx)는 위 지자체 404·410의 상태 코드와 오류 코드가 모두 맞으면 해당 화면의 요청을 중단한다. 커서, 목록, 상세와 변경 폼을 함께 정리하고 지연 응답은 무시한다. 이미 보낸 변경의 서버 반영 여부는 알 수 없으므로 재제출 전 최신 상태를 확인하도록 안내한다. 다른 지자체를 조회하면 새 요청으로 시작한다. 실패 상태를 로그인 세션에 기록하지 않으며 독립된 중앙 업무는 계속 사용할 수 있다.

행안부 신고도 RT-GWY-36~38 중 해당 경로의 지역 라우팅과 권한을 따른다. 운영 종료 확정과 실제 지역 경로 차단을 구분한다. RT-GWY-06·14의 시민 이용 이력 전환을 적용하거나 지역 오류에서 중앙용 URL로 우회하지 않는다.

## 명령과 고유 API

명령은 레지스트리의 키 하나다. API는 HTTP 메서드와 경로 템플릿 조합 하나다. 쿼리, ID 실값과 역할은 건수를 늘리지 않는다. 아래 영역별 링크에서 **화면 ID·경로, 요청별 API ID·메서드·외부 경로, 권한과 응답 기준**을 확인할 수 있다.

| 영역 | PR 2 유지 | 후속 37개 재사용 | 이번 신규 | 누적 명령 | 고유 API |
|---|---:|---:|---:|---:|---:|
| [계정](pr2-account.md) | 31 | 0 | 0 | 31 | 31 |
| [지자체](pr2-tenant.md) | 18 | 0 | 0 | 18 | 18 |
| [약관·정책·이용권](pr2-policy.md) | 10 | 0 | 0 | 10 | 10 |
| [자전거·단말 BIK-01~07·20](pr3-assets.md) | 0 | 8 | 0 | 8 | 8 |
| [대여소 STN-04~07](pr3-stations.md) | 0 | 6 | 0 | 6 | 4 |
| [비콘·점검 STN-08~10](pr3-stations.md) | 0 | 3 | 0 | 3 | 3 |
| [센터·권역·기사·출발 FOP-01~06·41·42, BIK-10~12](pr3-field-ops.md) | 0 | 6 | 5 | 11 | 11 |
| [신고·보정 RPT-04~12](pr3-reports.md) | 0 | 9 | 0 | 9 | 9 |
| [운영진 SIM-07~11](pr3-assets.md) | 0 | 5 | 0 | 5 | 5 |
| 합계 | 59 | 37 | 5 | 101 | 99 |

- PR 3에서 늘어난 명령은 42개, 추가된 고유 API는 40개다. STN-06의 `stationEdit`, `stationStatus`, `stationEmergency` 세 명령은 같은 PATCH를 사용하고 허용 필드와 권한이 다르다. 메서드까지 무시하고 경로 문자열만 세면 PR 2가 52개, PR 3 추가분이 34개로 전체 86개다.
- 보존본의 37개 모두 이름·역할·지역·메서드·경로·필드·쿼리·멱등 키 구성이 유지됐다. `reportSummary` 1개는 명령 정의를 그대로 쓰고 나머지 36개는 입력 검사를 추가했다. 경로 변경·다른 API로 대체·등록 제외·Controller 대기는 보존 명령 중 각각 0개다. 새로 등록한 명령은 `maintenanceCenters`, `centerCreate`, `centerUpdate`, `departureTimes`, `departureReplace`다.
- STN-04의 위경도·재고와 커서를 이용해 기존 단일 페이지 분포도를 전체 지점까지 확장했다. STN-08은 비콘 화면 전용이다. BIK-04는 기대 종류 코드와 변경할 한글 종류를 구별한다. RPT-06·10은 HTTP 상태와 처리 결과를 함께 대조한다. 202 확인 중에는 성공 안내와 중복 제출을 막는다.
- 위 추가분은 모두 관리자용 Controller와 웹 호출부를 확인했다. 의존 서비스까지 동작하는지는 별도 확인이 필요하다. 모의 Gateway 시나리오와 단위 검사로 검증했으며 모든 권한·분기의 실제 서버 호출을 의미하지 않는다. 실행 결과는 [진행 기록](admin-web-progress.md)에 있다.

## 정상 세션의 역할별 명령

| 역할 | PR 2 | 추가 | 누적 | 추가 메뉴와 제약 |
|---|---:|---:|---:|---|
| TENANT_MASTER | 27 | 30 | 57 | 소속 자산·현장·신고, 대여소 긴급 중지 |
| TENANT_GENERAL | 12 | 29 | 41 | 같은 지역 업무에서 긴급 중지는 제외. 소속 변경과 기사 계정 업무를 구분 |
| CENTRAL_MASTER | 23 | 7 | 30 | 지역별 자전거·미처리 집계, 운영 종료 확정 지자체의 신고 인계 |
| CENTRAL_GENERAL | 10 | 3 | 13 | 지역별 자전거·미처리 집계 조회 |
| ROOT | 9 | 5 | 14 | 시뮬레이터 조회. 일반 지자체 업무는 불가 |
| ACCOUNT_OPERATOR | 0 | 0 | 0 | 기존 업무 점검 화면 유지 |
| BILLING_OPERATOR | 0 | 0 | 0 | 기존 업무 점검 화면 유지 |

최초 비밀번호 변경 및 준비 확인 대기 세션은 모든 업무 명령에서 차단한다. `/seoul`은 화면 경로다. 소속 지자체와 중앙의 선택 지역을 다르게 처리하며 지자체 응답이 일치하지 않으면 표시하지 않는다. 인증 실패나 업무 오류를 시연 성공으로 전환하지 않는다.

## 실제 연동 대기와 담당 서비스

| 담당 | 확인된 상태 | 후속 검증과 협의 |
|---|---|---|
| Gateway·Account·Tenant | 로그인·제한 세션·역할과 기사의 계정 관리는 기존 구조다. | 실제 7개 역할, 두 지역, 권한 거절과 세션 종료, 기사 계정 정지 직후 소속 변경, 운영 종료 지역 인계를 확인한다. |
| Station·Bike | 자산·점검·센터 Controller는 있다. BIK-08·09·21 정비 조회와 결과 제출은 매핑을 확인하지 못했다. | 현장 설치·비콘 점검, 마지막 반납처 제한, 재고 지연, 센터와 단말 사본 반영 및 버전 충돌 확인. 승인·임의 재투입은 제외했다. |
| FieldOps | FOP-01~06·41·42를 사용한다. FOP-07~13·17·18은 [준비 상태](pr3-field-ops.md)다. | 작업 한 건씩 배정, 재배정 순서, 입고·회수와 미발견, 기사별 완료 방문 수, 권역·시간의 동시 변경 계약을 확인한다. |
| Rental·Report | RPT-04~12는 구현돼 있다. RNT-14~16 및 RNT-30·33 수신 매핑 미확인. | 대여 정보 재확인, 1년 이력, 보정 대기 후 확정과 요금 반영을 확인한다. [#363](https://github.com/MoDuTa/backend/pull/363)은 지역 내부 RNT-34~39, [#372](https://github.com/MoDuTa/backend/pull/372)는 기사 스캔·입고·미발견 범위다. #363은 병합됐고 #372는 열려 있다. 관리자 API는 별도다. |
| Prediction·Mileage | [#323](https://github.com/MoDuTa/backend/pull/323) 재고 수집이 병합됐다. PRD-02~04 외부 조회 매핑은 미확인이다. | 목표 누락과 지연, 적용 시각, 지급 정책을 구분한다. 시민용 포화도·마일리지 대상 조회는 호출하지 않는다. 별도 마일리지 예산·지급 관리 화면은 후속이다. |
| Integration | 자산 등록 통지는 내부용이다. [#331](https://github.com/MoDuTa/backend/pull/331)은 후속 작업 처리다. | ITG-01 등 관리자용 결과·예외 매핑 제공 후 대조한다. 대량 이관 및 CSV 실행은 이번 화면에서 제공하지 않는다. |
| Simulator | ROOT용 5개 GET을 연결했다. | 승인된 시연 환경에서만 사본·결제·로그 결과를 대조한다. 키 적재·배치·이동·이상 재현은 실행하지 않았다. |

실제 서비스 실행 환경과 승인된 계정이 없어 실연동은 미검증이다. 백엔드의 내부·시민·기사 전용 API를 우회 호출하지 않는다. 전국 통계, 결제·정산, 실시간 플랫폼 지표, 운영 중지·종료 예약, 대규모 이관은 후속 범위다. 재배치 절감 효과는 기존 제외 결정을 유지한다.
