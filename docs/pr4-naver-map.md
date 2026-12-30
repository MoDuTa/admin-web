# PR 4 · 현장 지도와 재고

## 사용 방법

지자체 대표와 담당자는 **현장 지도·재고**(`/seoul/inventory`)에서 이름이나 대여소 번호의 일부, 운영 상태, 재고 상태를 조합해 조회할 수 있다. **전체 보기**는 현재 검색 결과의 범위로 돌아간다. **초기화**는 검색 조건을 지우고 소속 지자체의 모든 지점을 다시 표시한다. **목록만 보기**에서도 조회한 지점을 그대로 사용할 수 있다.

- 숫자는 대여 가능한 자전거 수다. 녹색은 1대 이상, 주황색 0은 실제 0대, 회색 물음표는 수량 미확인이다. 비운영 지점은 정사각형 일시정지 기호로 구분한다.
- 파란색의 ‘곳’은 대여소 개수다. 누르면 확대된다. 같은 좌표이거나 최대 확대에서도 겹치면 누를 때마다 다음 지점을 선택한다. 선택 지점 또는 그 지점이 속한 묶음을 테두리로 강조한다. 마커 버튼은 이름·운영 상태·수량, 묶음은 개수·동작을 읽어 준다. Tab으로 이동해 Enter 또는 Space로 선택한다.
- 목록의 대여소 이름을 누르면 해당 위치로 이동한다. 마커를 누르면 해당 목록 페이지와 상세 정보가 함께 바뀐다. **선택 지점**으로 돌아가거나 **대여소 상세**와 표 아래 **재배치 현황**으로 이동할 수 있다.
- [역할별 화면](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11791)과 [화면설계서 L-15](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=1206-15173)의 메뉴, 요약 카드, 지점 선택 흐름을 참고했다. 운영 기준이 없는 부족·포화, AI 예측과 경로는 계산하지 않는다.

## 설정과 배포

1. NAVER Cloud Platform의 Maps에서 기존 애플리케이션 `moduta-admin-web`의 Dynamic Map 사용 여부와 Web 서비스 URL을 확인한다. [발급 안내](https://navermaps.github.io/maps.js.ncp/docs/tutorial-1-Getting-Client-ID.html)와 [인증 오류 점검](https://guide.ncloud-docs.com/docs/application-maps-troubleshoot)을 참고한다. 로컬 등록 주소는 `http://localhost`이다. 주소 등록 시 포트와 화면 경로는 제외한다.
2. 로컬 `.env.local`에 `NEXT_PUBLIC_NAVER_MAP_CLIENT_ID`를 설정하고 Next 서버를 다시 시작한다. `ADMIN_WEB_ORIGIN`을 실제 접속 원점과 일치시킨다. 예를 들어 로컬 3000번 서버에서는 `http://localhost:3000`으로 접속한다. 실제 값을 커밋하거나 요청 URL을 로그·캡처에 남기지 않는다. Client Secret은 필요 없다.
3. 브라우저용 공개 식별자는 지도 진입 시 `GET /internal/map-config`로만 전달한다. 응답은 `{ clientId: string | null }`이고 `no-store`를 사용한다. [Next.js 15 환경 변수](https://nextjs.org/docs/15/app/guides/environment-variables)의 빌드 시 치환을 피하기 위해 동적 Route Handler에서 실행 시점의 환경 객체를 읽는다. 인증·업무 정보는 이 응답에 포함하지 않는다.
4. CI와 Docker 빌드에는 식별자가 필요 없다. `.dockerignore`의 `.env*`와 `**/.env*`가 로컬 환경 파일을 제외한다. 기존 standalone 이미지를 그대로 사용하고 배포 시 EKS 두 Pod에 같은 공개 설정을 주입한다. `/internal/map-config`는 Next로 전달하고 CloudFront 캐시 대상에서 제외한다. 배포 전 실제로 접속하는 CloudFront 또는 사용자 도메인의 HTTPS 주소를 등록하고 해당 도메인에서 인증과 타일 표시를 확인한다. 조직 CSP나 네트워크 제한이 있으면 공식 SDK와 실제 타일 전송에 필요한 출처를 확인한다. 저장소의 보호 설정과 배포 구성은 변경하지 않았다.

## API와 격리

[백엔드 develop 4c748ca](https://github.com/MoDuTa/backend/tree/4c748ca0e4369158c46dc1a59739fd2be0be652c)의 [Station 기능](https://github.com/MoDuTa/backend/blob/4c748ca/docs/station/Station_기능명세서.md), [Station API](https://github.com/MoDuTa/backend/blob/4c748ca/docs/station/Station_API명세서.md), [컨트롤러·DTO](https://github.com/MoDuTa/backend/tree/4c748ca/services/station/src/main/java/com/moduta/station/api/admin), [조회 구현](https://github.com/MoDuTa/backend/tree/4c748ca/services/station/src/main/java/com/moduta/station/application/station), [Gateway RT-GWY-55](https://github.com/MoDuTa/backend/blob/4c748ca/gateway/src/main/resources/routes.yaml#L440-L446)를 대조했다. [26462e9 이후 변경](https://github.com/MoDuTa/backend/compare/26462e9f4b7a509870f97d4f9ae98adcd33ac54b...4c748ca0e4369158c46dc1a59739fd2be0be652c)에서 철거 전 인수 검증 결과를 Tenant가 조회하는 내부 RNT-55가 추가됐다. 지도에 사용하는 관리자 조회와 재고 계약은 유지됐다.

| 요청 | 사용 기준 |
|---|---|
| STN-04 `GET /api/admin/station/stations` | `size=100`으로 시작한다. `status`나 검색어를 붙이지 않고 동일 조건으로 `nextCursor`가 null일 때까지 순회한다. 중복 번호는 나중에 받은 값으로 갱신한다. |
| STN-05 `GET /api/admin/station/stations/{stationId}` | 선택한 한 지점의 상세에서 주소·거치대 수·상태와 시각을 확인한다. 이전 선택의 요청을 취소하고 소속·번호 일치를 검증한다. 후속 페이지에서 선택 지점 정보가 바뀌면 상세를 갱신한다. 목록과 상세가 다르면 각각의 값을 유지하고 목록 재조회를 안내한다. |

- 기존 `POST /internal/admin/run`과 세션의 소속을 사용한다. `TENANT_MASTER`와 `TENANT_GENERAL`만 소속 범위를 조회한다. `/seoul`이라는 경로는 위치를 결정하지 않는다. 계정·지역별 화면 수명과 요청 취소는 `RegionalPanel`과 `useRead`가 관리한다. 지도 객체는 전역에 보관하지 않는다.
- [Rental 재고 반영](https://github.com/MoDuTa/backend/blob/4c748ca/docs/rental/Rent_API명세서.md)과 Station의 `StationInventoryView`를 기준으로 `CURRENT`와 `INITIAL`의 유효 재고만 합산한다. `DELAYED`·`READ_FAILED`·`CLOSED`는 미확인으로 집계하고 수량이 전부 미확인이면 합계를 ‘확인 불가’로 표시한다. 거치대 수 초과를 허용한다. 재고 기준 `stockChangedAt`과 최근 반영 `appliedAt`을 구분한다. [FieldOps](https://github.com/MoDuTa/backend/blob/4c748ca/docs/field-ops/FieldOps_API명세서.md)의 작업 판단 시점 사본과 비콘용 STN-08은 사용하지 않는다.
- 요약은 검색에 맞는 수신 지점 기준이다. 조회 중이거나 후속 페이지가 실패하면 부분 집계로 표시한다. 늦게 받은 정상 페이지도 보존하고 반복 커서는 차단한다. 타 관할 번호나 유효하지 않은 재고가 포함된 페이지는 거부한다. 좌표만 유효하지 않은 경우 표·집계는 유지하고 지도에서 제외한다. 목록의 401·403은 기존 결과를 비운다. 지역 중단 및 세션 종료는 기존 차단·화면 종료 처리를 따른다.

## 지도 수명과 장애 처리

- `naver-loader.ts`가 브라우저에서만 [NAVER Maps v3 비동기 로드](https://navermaps.github.io/maps.js.ncp/docs/tutorial-2-Getting-Started.html)를 수행한다. `https://oapi.map.naver.com/openapi/v3/maps.js`에 `ncpKeyId`와 `callback`을 지정한다. 설정 조회와 스크립트 준비를 포함해 10초까지 기다린다. 동시 초기화는 같은 Promise를 사용하고 콜백 직후 생성자 공개가 지연되면 원래 제한 시간 안에서 최대 1초 더 확인한다.
- `NaverMap.tsx`와 `naver-map.ts`가 지도 생성, 첫 타일 로드 12초 제한, 크기 변경과 해제를 관리한다. SDK가 내부 크기를 바꾸므로 ResizeObserver는 바깥 표시 영역을 관찰한다. 이탈 시 관찰자·예약 프레임·이벤트·마커·지도 객체를 정리한다. SDK 로고와 저작권 표시는 유지한다.
- `inventory-map.ts`가 표시용 점만 만든다. 마커의 [HTML 아이콘](https://navermaps.github.io/maps.js.ncp/docs/naver.maps.Marker.html)은 버튼 요소를 사용한다. 대여소 이름은 접근성 속성으로 지정한다. `map-grid.ts`가 위도 순으로 색인을 만들고 [지도 범위](https://navermaps.github.io/maps.js.ncp/docs/naver.maps.Map.html) 안의 점만 [화면 픽셀](https://navermaps.github.io/maps.js.ncp/docs/naver.maps.MapSystemProjection.html)로 변환한다. 52px 격자와 이웃 칸에서 가까운 지점을 묶는다. 이동 종료 시 기존 대표 지점의 마커를 재사용하고 변경된 표시와 진입·이탈한 지점만 반영한다. 지도 이동으로 Station을 다시 조회하지 않는다. 마지막 페이지가 도착하거나 부분 실패하면 수신한 지점에 맞게 범위를 조정하되, 사용자가 이동하거나 확대한 경우 그 범위를 유지한다. 검색 조건 변경이나 전체 보기는 범위를 다시 맞춘다.
- 미설정, 인증 실패, 연결 오류, 시간 초과, 초기화 오류가 발생하면 사유와 **지도 다시 시도**를 표시한다. 기존 등록 좌표 분포도, 표, 필터, 상세 조회를 유지한다. 일시적인 지도 오류와 업무 조회 실패의 재시도는 각각 독립적이다. 실제 기기의 인터넷 연결이 끊긴 동안은 수신한 데이터만 사용할 수 있다.

## 2026-12-30 검증

### Chrome과 실제 NAVER SDK

공개 식별자 없이 Next.js 15.5.29 standalone을 빌드했다. 실제 지도 시험에만 서버 실행 시 기존 로컬 공개 설정을 전달했다. 등록된 `http://localhost`에서 실제 도로 배경, 저작권 표시와 마커를 확인했다. 인증 오류나 페이지 예외는 없었다. 인증·업무 데이터는 모의 Gateway를 사용했다.

- 같은 `/seoul/inventory`에서 서울 대표와 대전 담당자에게 각각 26개, 3개의 관할 지점에 맞춘 초기 범위를 표시했다. 대전에서는 키보드로 0대 지점을 선택하고 상세 주소를 확인했다.
- 1440·1280·390px에서 표시 영역과 SDK 크기가 각각 757×490, 634×459, 324×403px로 일치했다. 마커와 목록 선택, 이름·재고 필터, 묶음 확대, 드래그, 확대·축소와 전체 보기를 확인했다.
- 메뉴를 나갔다가 다시 들어온 동일 문서에서 SDK는 한 번 로드됐다. 목록으로 선택한 지점과 지도 중심의 가로·세로 차이는 각각 4px 미만이었다. 새로고침과 로그아웃도 확인했다.
- SDK 요청을 차단했을 때 대체 분포도와 상세 조회를 확인했다. 인증 거절·시간 초과·지연된 생성자 준비는 모의 시험으로 확인했다.

### Docker 실행 설정

`PREPARE_ECR=false`로 기존 `ci/images.py`와 Dockerfile을 사용했다. 공개 식별자 없이 빌드한 linux/amd64 이미지 하나에서 테스트 식별자 두 종류와 미설정을 각각 실행했다. 모든 경우에 비루트 standalone, HTTP 200, `/internal/map-config`의 `no-store`와 단일 `clientId` 필드를 확인했다. 각 실행에서 해당 설정값 또는 null을 반환했고 다른 서버 설정은 응답에 노출되지 않았다. 미설정 컨테이너에 로컬 모의 Gateway를 연결해 Chrome에서 SDK를 호출하지 않고 좌표 분포도, 표와 상세를 사용하는 흐름을 확인했다. OCI 무결성 검사도 통과했다.

### 모의 SDK와 대용량 조회

로컬 Chrome 1440×1000, 지도 757×478px, 실제 Next 서버와 모의 Gateway·선형 투영 SDK에서 합성 좌표를 사용했다. 각 조건을 한 번씩 실행했다. 시간은 문서 탐색 시작부터 첫 행, 첫 마커, 전체 요약이 DOM에 표시될 때까지의 ms다. 실제 타일 속도와 운영망 지연은 측정하지 않았다.

| 관할 규모 | STN-04 요청 | 페이지당 추가 지연 | 첫 행 | 첫 마커 | 전체 집계 | 확대 11 / 13 / 15 / 17 이동 전 마커 |
|---|---:|---:|---:|---:|---:|---|
| 서울 2,799 | 28 | 0 | 52.3 | 68.7 | 168.3 | 54 / 70 / 25 / 1 |
| 서울 2,799 | 28 | 60 | 145.8 | 166.0 | 1,969.4 | 54 / 70 / 25 / 1 |
| 대전 1,000 | 10 | 0 | 46.2 | 64.8 | 106.0 | 20 / 117 / 30 / 2 |
| 대전 1,000 | 10 | 60 | 103.1 | 118.7 | 700.8 | 20 / 117 / 30 / 2 |
| 대량 25,000 | 250 | 0 | 42.4 | 62.0 | 824.7 | 60 / 117 / 70 / 12 |
| 대량 25,000 | 250 | 60 | 106.0 | 114.6 | 17,165.8 | 60 / 117 / 70 / 12 |

- 확대 수준 변경은 3.8~33.7ms, 이동은 32.3~34.1ms가 걸렸다. `idle` 이후 두 번째 애니메이션 프레임까지 관찰했다. 조건별 24회 연속 이동 중 최대 프레임 간격은 16.8ms였고 50ms를 넘긴 경우는 없었다.
- 처음 선택한 지점의 STN-05는 1회였다. 이동·확대에 따른 목록·상세 추가 요청은 없었다. 목록으로 세 번 전환하고 그 사이 두 번 재진입하면 상세 2회만 추가됐다. SDK 로드는 1회였고 화면을 나갈 때마다 남은 모의 지도 리스너와 마커는 모두 0개였다.
- 서울 14번째, 대전 5번째, 대량 125번째 페이지에서 503을 반환했을 때 각각 1,300·400·12,400곳을 부분 집계로 유지했다. 재시도 후 모든 지점을 복구했다.
- 250페이지를 순차 조회하면 페이지마다 60ms를 기다리는 시간만 15초다. 현 계약에서 `size=100`을 유지한다. 대규모 관할의 목표 응답 시간과 지도 범위 조회 또는 변경분 조회 지원 여부는 백엔드와 협의한다.

[전체 검사 집계](admin-web-progress.md)에서 Chrome과 Redis는 자동화 합계와 분리했다. `npm test`에는 25,000개 지점의 투영·그룹화 검사가 포함된다. `npm run test:browser`는 로컬 모의 SDK로 일반 동작과 오류·정리 경로를 검사한다.

실제 Gateway·Station·Rental의 소속 제한과 재고 반영 시각, 배포 도메인의 인증·타일, CloudFront 캐시와 EKS 설정은 배포 전 확인이 필요하다. WBS 3.2.4.4.1 중 대여소별 AI 예측 연결은 별도 작업이다.
