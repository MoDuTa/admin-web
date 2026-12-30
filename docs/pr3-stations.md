# PR 3 대여소·현장 지도·비콘

[관리자 웹 기준 커밋 085bc77](https://github.com/MoDuTa/admin-web/commit/085bc77aad0869738c1ef89d6a1e7b4024a007bb)에서 시작한 PR 3 변경을 [backend develop a6c5676](https://github.com/MoDuTa/backend/tree/a6c567666926643e055b50d196b8122a31cadf8a)와 대조했다. [Station API 명세](https://github.com/MoDuTa/backend/blob/a6c5676/docs/station/Station_API명세서.md), [기능 명세](https://github.com/MoDuTa/backend/blob/a6c5676/docs/station/Station_기능명세서.md), [관리자 컨트롤러와 DTO](https://github.com/MoDuTa/backend/tree/a6c5676/services/station/src/main/java/com/moduta/station/api/admin), [서비스](https://github.com/MoDuTa/backend/tree/a6c5676/services/station/src/main/java/com/moduta/station/application)와 [통합 테스트](https://github.com/MoDuTa/backend/tree/a6c5676/services/station/src/test/java/com/moduta/station/application)를 대조했다.

## 화면과 권한

| 설계 화면 | 브라우저 경로 | 기능 |
|---|---|---|
| L-29 대여소 관리 · DL-09 등록 · DL-10 수정 | `/seoul/stations` | 목록과 커서 이동, 번호·이름 검색, 상태 필터, 상세·등록·정보 수정·상태 변경, 전체 지도 전환 |
| L-15 [290:11791 재고·예측 현황](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11791) | `/seoul/inventory` | 소속 지역 [네이버 도로 지도](pr4-naver-map.md)와 대체 분포도, 목록 선택 연동, 재고와 선택 지점 거치대 수, 재배치 화면 이동 |
| F-STN-04 비콘 점검 | `/seoul/beacons` | 설치·미해결 점검 필터, 설치 내역과 대여소 상세, 개별 점검 종료 |

세 화면은 지자체 대표와 담당자에게만 표시한다. [RT-GWY-55](https://github.com/MoDuTa/backend/blob/a6c5676/gateway/src/main/resources/routes.yaml#L440-L446)는 지역 서비스로 전달한다. Next가 인증 세션으로 확인한 소속만 `X-Tenant-ID`로 지정한다. 서울 경로를 사용하더라도 다른 지역의 대여소·비콘은 표시하지 않는다. 관할 대표만 긴급 중지를 실행할 수 있다. 승인·제외 대화상자 DL-23과 시민용 STN-01~03, 내부 일괄 등록·설치 매핑 API는 사용하지 않는다.

## 지역 경로와 요청 중단

[Gateway 경로 검증 기준](https://github.com/MoDuTa/backend/blob/a6c5676/docs/gateway/Gateway_API명세서.md#gateway-checks)과 [#374](https://github.com/MoDuTa/backend/pull/374)를 따른다. `ACTIVE`이면 소속 지역 경로를 사용한다. 410 `GWY_TENANT_REMOVED`이면 `BLOCKED`와 `REMOVED`를 추정하지 않고 소속 지자체의 운영 상태 확인을 안내한다. 404 `GWY_TENANT_NOT_FOUND`이면 지자체 정보 확인을 안내한다.

두 오류가 발생하면 해당 화면의 지도·목록·상세와 변경 버튼을 내리고 다음 커서 요청을 중단한다. 늦게 도착한 페이지도 반영하지 않는다. 변경 도중 중단되면 결과를 알 수 없으므로 지역 업무 재개 후 최신 상태부터 확인한다. 로그인은 유지하며 다른 지자체나 중앙 경로로 자동 전환하지 않는다. 일반 대여소 404, `GWY_ROUTE_NOT_FOUND`, 403 권한·관할 오류, 503·504와 네트워크 오류에는 이 지역 중단 규칙을 적용하지 않는다.

## 보존 명령과 외부 API 대조

기존 9개 명령의 이름·경로·대상 역할을 유지하고 입력과 응답 검증을 보강했다. STN-06의 정보 수정, 상태 변경, 긴급 중지는 동일 경로에서 요청 필드와 권한을 나누므로 고유 API는 7개다. 모든 행에서 컨트롤러와 웹 화면을 확인했다. 실제 Gateway·Station 연동은 미검증이다.

| API | Method와 Gateway 외부 경로 | 명령 | 입력 및 확인 기준 |
|---|---|---|---|
| STN-04 | GET `/api/admin/station/stations` | stationList | status, cursor, size와 200 목록의 stationId, stationName, 좌표, status, inventory |
| STN-05 | GET `/api/admin/station/stations/{stationId}` | stationDetail | 해당 지역 UUIDv7 대여소 번호, 상세 정보, rackCount, stationVersion |
| STN-06 | PATCH `/api/admin/station/stations/{stationId}` | stationEdit, stationStatus, stationEmergency | 현재 버전과 사유, 변경 정보 또는 상태. 200 상세의 번호·버전·반영값 대조 |
| STN-07 | POST `/api/admin/station/stations` | stationCreate | 이름·주소·좌표·5자리 자치구 및 10자리 행정동 코드·거치대 수, 선택 운영시간과 휴무. 201·WAIT_INSTALL·버전 1 확인 |
| STN-08 | GET `/api/admin/station/beacon-installations` | beaconList | cursor, size로 설치 비콘과 미해결 점검을 조회 |
| STN-09 | GET `/api/admin/station/stations/{stationId}/beacon-installations` | beaconDetail | 점검 선택 시 inspectionId를 전달하고 해당 번호가 열린 상태인지 재확인 |
| STN-10 | POST `/api/admin/station/inspections/{inspectionId}/closures` | inspectionClose | NO_ISSUE 또는 OTHER와 필수 메모. 200·대상 번호·CLOSED·선택 결과·종료 시각 대조 후 목록 갱신 |

관련 변경은 [#37 등록·수정](https://github.com/MoDuTa/backend/pull/37), [#49 목록 좌표](https://github.com/MoDuTa/backend/pull/49), [#191 점검](https://github.com/MoDuTa/backend/pull/191), [#196 동시성](https://github.com/MoDuTa/backend/pull/196)에 있다.

[대여소·비콘 일괄 등록 #393](https://github.com/MoDuTa/backend/pull/393)은 PR 3 대조 시점 이후 병합됐다. [PR 4 대조 결과](pr4-naver-map.md)에서도 STN-04·05 계약은 동일하다. STN-11~13은 Integration이 호출하는 묶음 접수·미등록 행 재개·결과 조회용 내부 API다. 관리자 웹은 STN-07 개별 등록을 유지한다. [Rental 현장 작업 #363](https://github.com/MoDuTa/backend/pull/363)은 병합됐지만 내부 RNT-34~39를 지도나 재고 조회에 직접 사용하지 않는다.

## 지도와 재고

- 일반 대여소 목록은 한 번에 10개씩 서버 커서로 이동한다. 지도와 이름·번호 검색은 STN-04의 상태 필터를 생략하고 size 100을 유지하며 다음 커서가 null일 때까지 조회한다. STN-08도 이름·설치·점검 검색을 지원하지 않아 수신한 전체 목록에서 조건을 적용한다.
- 중복 번호는 나중에 수신한 지점으로 갱신한다. 받는 동안 수신 건수를 표시한다. 관할 밖 번호와 잘못된 상태나 점검 번호가 섞인 페이지를 거부한다. 좌표 누락·범위 초과 시 대여소 관리와 비콘은 기존대로 페이지를 거부한다. L-15에서는 관할·상태·재고가 유효하면 목록에 좌표 확인 필요를 표시하고 해당 마커만 제외한다. 반복 커서, 잘못된 응답, 일시적인 중간 페이지 실패가 발생하면 부분 목록임을 알리고 다시 시도할 수 있다. 화면 이탈과 재조회 때 진행 중인 요청을 취소한다.
- L-15는 네이버 도로 지도에서 검색과 재고 필터, 범위 초기화와 선택 지점 이동을 지원한다. 대여소 관리와 지도 장애 시에는 기존 좌표 분포도를 사용한다. 화면 크기에 따라 가까운 마커를 묶고 격자 경계 양쪽에서 겹치는 지점도 한 버튼으로 순회한다. 표와 지도에서 같은 번호를 선택하며 상세 조회는 선택 지점에 한정한다. 후속 페이지에서 같은 대여소의 정보가 바뀌면 선택 지점의 상세를 다시 확인한다. 조회 시점 차이로 상세와 목록이 다르면 각각의 값을 유지하고 목록 재조회를 안내한다. 부분 조회가 끝나도 사용자가 직접 이동하거나 확대한 지도는 유지한다.
- 재고는 Station에 반영된 Rental 사본이다. CURRENT와 등록 직후 INITIAL만 합산하고 DELAYED, READ_FAILED, CLOSED를 0대로 간주하지 않는다. STN-04에는 거치대 수가 없어 선택한 지점의 STN-05에서 확인한다. 수량이 거치대 수를 넘을 수 있다. 실제 0대와 거치대 수 이상은 해당 시점의 비교다. AI 부족·포화 예측은 관리자용 컨트롤러 확인 전까지 준비 중으로 표시한다.

## 변경 및 점검

- 대여소 등록 결과를 확인하지 못하면 같은 대화상자에서 같은 입력과 멱등 키로만 수동 재시도할 수 있다. 대화상자를 닫으면 요청 정보를 따로 보관하지 않으므로 새로 제출하기 전에 목록과 상세를 조회해야 한다.
- STN-06 응답은 요청한 변경값과 나머지 원래 필드를 대조한다. 저장된 정보나 운영 상태가 바뀌면 버전이 1 증가해야 한다. 좌표를 소수점 이하 7자리로 반올림한 뒤 기존 값과 같거나 재고만 갱신되면 버전을 유지한다.
- 위치 정정은 같은 현장 확인과 두 행정구역 코드가 필요하다. 미설치 지점은 폐쇄만 가능하고 폐쇄 후 재개는 불가능하다. 버전 충돌이나 변경 결과 미확인은 최신 상세를 다시 읽고 수동으로 판단한다. 마지막 반납처는 일반 중지·폐쇄가 제한되며 긴급 중지 전 운영 중지 확정 등은 Station이 최종 검증한다.
- 비콘 점검은 자동 교체 전용 REPLACED를 전송하지 않는다. 이미 종료됐거나 응답이 불확실하면 다시 조회한다. 현재 설치 장치와 미해결 목록만 제공하므로 전체 점검 이력을 임의 생성하지 않는다.

## 로컬 검증과 실제 연동 대기

- `scripts/tests/stations.test.cjs`에서 관할·권한, 좌표·재고·상태, 버전과 반올림, 점검 종료 대상, 중복 지점, 조회 중단, 격자 경계 및 25,000개 지점의 마커 수 제한을 검사한다.
- `scripts/stations-browser.cjs`는 모의 Gateway와 Chrome에서 390px·1440px 등록 재시도, 버전 충돌, 상태 변경, 일부 페이지 실패와 복구, 마커·목록 선택, 지자체 격리와 점검 종료를 다룬다. `scripts/region-browser.cjs`는 전체 지도 조회 중 다음 페이지에서 410을 받거나 등록 중 410을 받는 시나리오를 검사한다.
- [진행 기록](admin-web-progress.md)에 실제 실행 결과를 구분한다. 배포 Gateway의 지역 상태 전환, Station의 등록·변경·점검 종료, Rental 재고 사본의 갱신과 지연은 실제 서비스 통합 검증이 남아 있다.
