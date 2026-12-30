# 관리자 웹 업무·인증·플랫폼 개발 기록

실행 환경과 로컬 검사 명령은 [README](../README.md)에 정리했다.

## PR 7 지자체 거래 내역 · 2026-12-30

[이슈 #29](https://github.com/MoDuTa/admin-web/issues/29) · [WBS 3.2.5.3.1](https://docs.google.com/spreadsheets/d/1yUGJnFqO4EH9ueCh_frofyI9596Es-UPathFRgeWup4/edit?gid=822044532#gid=822044532&range=B226:C226)의 결제·환불 조회를 연결했다. [API 대조와 검증 상세](pr7-payment.md)는 관리자 웹 `653272a` 및 백엔드 `6718a6e`를 기준으로 하며 이후 `a9fa8e8`까지 계약 변경이 없음을 확인했다.

- L-14 거래 내역(`/seoul/transactions`)에서 지자체 대표·담당자만 API-PAY-04·05로 소속 거래를 조회한다. 업무 명령은 115개에서 117개, 고유 메서드·경로 조합은 113개에서 115개가 됐다.
- 한국 시간 종료일 포함 12개월, 결제 전용 상태·원 업무 필터와 이전·다음 쪽, 목록 기반 상세 및 번호 복사를 제공한다. 원·P와 모의 거래를 구분한다. 잘못된 응답은 차단하고 재시도와 첫 쪽 복귀를 제공한다.
- [PR #30 리뷰](https://github.com/MoDuTa/admin-web/pull/30#pullrequestreview-6556458343) 반영 후 단위 479건과 인증·플랫폼·작업 공간·CI 정책 112건을 합쳐 591건이 통과했다. 실제 Chrome과 모의 Gateway 단일 서버 113항목·공유 Redis 두 서버 116항목, 격리 Redis 14항목, 지도 런타임 설정과 Docker 이미지 검사가 통과했다.
- 실제 Gateway·Payment 연동은 미검증이다. 결제 상세에서 회원 번호를 복사할 수 있다. 가린 이름 조회는 미납 현황 개발 시 API-BIL-11과 API-ACC-42로 처리한다. 미납·정산, 거래 실행, 마일리지 이관 집계는 포함하지 않았다.

## PR #27 예산 저장 거절 후 재조회와 음수 잔액 · 2026-12-30

[리뷰](https://github.com/MoDuTa/admin-web/pull/27#pullrequestreview-6555612448)의 두 사례를 관리자 웹 `852c996`에서 재현했다. 백엔드 `0b7cd5e`의 예산 명세·구현을 대조했고, 이후 `d5666d5`의 현장 운영 변경은 이 계약에 영향이 없다.

- 409 이후 **다시 조회**한 잔액이 200,000P여도 편집 창에는 1,200,000P가 남았다. 결과 화면에서 최초 요청과 최신 금액을 분리했다. 실패하거나 대상이 다르면 최신 금액을 보여 주지 않는다. **다시 검토**에서만 기준과 한도를 갱신하고 입력값과 사유를 유지한다.
- MIL-03~05에서 음수 미배정 잔액으로 502가 발생했다. 부호와 정밀도를 보존하고 잔액 부족을 안내한다. 입력·기대 금액 검증은 유지한다. 이관 집계 표시는 [별도 이슈 #28](https://github.com/MoDuTa/admin-web/issues/28)로 분리했다.
- [회귀 11건 추가 후 로컬 검사](pr6-mileage-budget.md#로컬-검증-결과)에서 단위 456건을 포함한 자동화 568건, 모의 Gateway와 실제 Chrome 단일 101항목·공유 Redis 두 서버 104항목, 격리 Redis 14항목, 지도 런타임 설정 및 Docker 검사가 통과했다. 실제 Gateway·Tenant·Mileage 연동과 월 경계 경합은 미검증이다.

## PR 6 행안부 마일리지 지급 기준·예산 · 2026-12-30

[이슈 #26](https://github.com/MoDuTa/admin-web/issues/26) · [WBS 3.2.3.3.3](https://docs.google.com/spreadsheets/d/1yUGJnFqO4EH9ueCh_frofyI9596Es-UPathFRgeWup4/edit?gid=822044532)에서 기존 #15의 플랫폼 약관에 이어 마일리지 기준과 예산을 연결했다. [명세 대조와 로컬 검증](pr6-mileage-budget.md)은 관리자 웹 `75aec8d`와 백엔드 `8cb0b91`을 기준으로 한다.

- `/national/mileage-rules`와 `/national/budget`은 중앙 대표·담당자에게 제공한다. 대표만 변경을 검토하고 저장할 수 있다. API-MIL-01~05로 110개 명령이 115개, 고유 메서드와 경로 조합이 108개에서 113개가 됐다.
- 지급 기준 이력의 커서와 현재 번호를 보존한다. 예산은 연간, 전국 월별, 지자체별 집계와 당월·연간 변경을 구분한다. 미등록·0P, 음수 사용액과 큰 정수 문자열을 보존한다. 자동 배정 저장 중, 최초 배정과 적립 중단을 구분한다.
- 충돌 시 입력을 유지하고 재검토한다. 저장 결과가 불명확하면 제출 당시 기준과 최신 조회 결과를 대조한다. 세션 변경 시 이전 결과 확인 기록을 정리한다.
- 단위 445건(신규 35건), 인증·플랫폼·작업 공간·CI 정책 112건으로 총 557건을 통과했다. 실제 Chrome과 모의 Gateway 단일 서버 96항목·공유 Redis 두 서버 99항목, 격리 Redis 14항목, 지도 런타임 설정과 Docker의 비루트 실행·HTTP 200·OCI 검사를 통과했다.
- 실제 Gateway·Tenant·Mileage, 월말 DB 경합, 자동 배정과 대여소 재판정, 적립 및 Kafka 처리는 통합 검증이 남아 있다.

## PR 5 지자체 운영 중지·종료 예약 · 2026-12-30

[이슈 #20](https://github.com/MoDuTa/admin-web/issues/20) · [WBS 3.2.3.3.2](https://docs.google.com/spreadsheets/d/1yUGJnFqO4EH9ueCh_frofyI9596Es-UPathFRgeWup4/edit?gid=822044532#gid=822044532&range=B194:C194) 중 지자체 상세에 **운영 예약**을 추가했다. [계약과 검증 상세](pr5-tenant-reservations.md)에 관리자 웹 `62aedd3`, 백엔드 `be97355` 및 이후 `75415f3`까지 확인한 내용을 기록했다. 기존 101개 명령에 API-TNT-09~11·23~28을 더해 110개 명령, 고유 HTTP 메서드·경로 108개다.

행안부 대표는 중지·종료를, 지자체 대표는 소속의 중지를 예약한다. 중앙에서 등록한 예약은 지자체에서 바꿀 수 없다. 역할과 상세의 `availableActions`, 예약 번호·버전·현재 상태를 대조한다. 가장 빠른 시각은 서버에 맡기고 직접 입력 시 KST로 전송한다. 접수와 적용을 구분하고 응답 유실 시 재전송 없이 상세와 이력을 다시 확인한다.

[PR #21](https://github.com/MoDuTa/admin-web/pull/21)의 한일 님·규성 님 리뷰 5건을 반영했다. 작업 이력과 예약 탭에서 중지·종료, 처리 시각, 교체 전후 적용 예정 시각을 구분한다. 등록 주체와 공문은 현재 예약과 일치하는 이력에서 확인한 뒤 페이지 이동 중에도 유지한다. 상세·이력과 변경 오류를 구분하고 커서를 초기화할 수 있다. 확정 전에 중지·종료의 영향과 재개 가능 여부를 안내한다. 응답 유실 시 요청 전 최신 변경 번호를 보존해 재조회한 이력과 비교한다. 변경 번호 증가만으로 성공을 판정하지 않는다.

| 구분 | 통과 | 범위 |
|---|---:|---|
| 단위 | 410 | 기존 390건, 이력 11건, 요청 전 정보·등록 이력 3건, Gateway 6건 |
| 인증·플랫폼·작업 공간·CI 정책 | 112 | 19 + 30 + 30 + 33 |
| 자동화 합계 | **522** | Tenant·Gateway·업무·정책 재검사 99건은 단위에 포함 |
| Chrome 단일 / 공유 Redis와 Next.js 서버 2대 | 87 / 90 | 각 구성에 예약 16건 포함(리뷰 반영 후 7건 추가). 모의 Gateway, 지도 SDK 대역과 대체 화면, 관리자 7역할 |
| 격리 Redis | 14 | 기존 세션·계정 복구 통합 검사 |

`npm ci`, ESLint, TypeScript, Next.js 프로덕션 빌드, `PREPARE_ECR=false`의 linux/amd64 Docker 빌드·비루트 standalone 실행·HTTP 200·OCI 무결성 검사를 통과했다. 패키지는 변경하지 않았다. 실제 Gateway·Tenant 통합, 실제 스케줄러 적용과 운영 설정은 확인이 남았다. 실제 지자체 변경이나 인프라 작업은 수행하지 않았다.

## PR 4 현장 지도·재고 · 2026-12-30

[이슈 #18](https://github.com/MoDuTa/admin-web/issues/18) · [WBS 3.2.4.4.1](https://docs.google.com/spreadsheets/d/1yUGJnFqO4EH9ueCh_frofyI9596Es-UPathFRgeWup4/edit?gid=822044532#gid=822044532&range=B213:C213) 중 현장 지도와 재고를 연결했다. [백엔드 4c748ca](https://github.com/MoDuTa/backend/tree/4c748ca0e4369158c46dc1a59739fd2be0be652c)와 대조해 기존 STN-04·05, 업무 명령 101개와 관리자 역할 7개를 유지했다. 지자체 대표·담당자만 소속 지자체의 지도를 조회한다.

[구현과 검증 상세](pr4-naver-map.md)에 지도 실행 방법, 검색·필터·목록·상세 연동과 대체 분포도를 정리했다. 키보드로 마커를 선택할 수 있고 수동으로 이동한 지도의 범위를 유지한다. 부분 조회와 최종 집계를 구분하고 선택 지점의 목록과 상세가 다르면 재조회를 안내한다.

| 구분 | 통과 | 범위 |
|---|---:|---|
| 단위 | 366 | 기존 344건과 로더 9건, 격자·묶음 5건, 재고·설정·부분 수신 8건 |
| 인증·플랫폼·작업 공간·CI 정책 | 112 | 19 + 30 + 30 + 33 |
| 자동화 합계 | **478** | 대여소·지도 재실행 38건은 단위에 포함 |
| Chrome 단일 / 공유 Redis와 Next 서버 2개 | 71 / 74 | 모의 Gateway, 모의 지도·대체 화면, 7개 역할 |
| 격리 Redis 7.2.16 | 14 | ACL·만료·동시 갱신·세션 및 계정 복구 |

Node 22.24.0에서 `npm ci`, ESLint, TypeScript, Next.js 프로덕션 빌드를 통과했다. `npm audit`과 `npm audit --omit=dev`에서 기존 경고 7건(Moderate 5, High 1, Critical 1)을 확인했다. 패키지와 잠금 파일은 그대로다. `PREPARE_ECR=false`로 `ci/images.py`의 linux/amd64 비루트 standalone 실행, HTTP 200, OCI 무결성 검사를 통과했다. 같은 이미지에서 실행 시점 지도 설정 두 종류와 미설정 시 대체 화면을 확인했다.

실제 NAVER SDK와 모의 Gateway로 localhost Chrome 1440·1280·390px에서 서울·대전 도로 지도, 검색·선택, 이탈·복귀와 새로고침을 확인했다. 1,000·2,799·25,000개 합성 지점의 성능 시험은 모의 SDK에서만 실행했다. 실제 Gateway·Station·Rental과 EKS·CloudFront 통합 검증, AI 예측 연결은 남아 있다.

## PR 3 자산·현장 운영 · 2026-12-29

[관리자 웹 #15](https://github.com/MoDuTa/admin-web/pull/15) 병합 후 깨끗한 `admin-web-pr1`에서 `origin/develop`의 [085bc77](https://github.com/MoDuTa/admin-web/commit/085bc77aad0869738c1ef89d6a1e7b4024a007bb)을 기준으로 `feat/admin-assets-field-operations`를 시작했다. 기존 작업 트리와 분리 패치는 보존했다. 인증, Redis, 계정, 지자체와 정책 처리 코드는 유지했다.

[API 대조표](pr3-api-coverage.md)에 [백엔드 2abea69](https://github.com/MoDuTa/backend/tree/2abea69d9f24ae0d4e189f7e0577ab8c5461dfea)까지 확인한 변경, 관리자 7개 역할, 실제 구현 여부와 협의할 항목을 기록했다. 기존 59개 명령을 유지했다. 보존했던 후속 37개 중 1개는 동일한 명령 정의를 재사용하고 36개는 요청 검증을 보강했다. BIK-10~12, FOP-41·42를 더해 추가 42개, 누적 101개 명령이다. STN-06 중복을 빼면 메서드와 경로 기준 99개다.

| 영역 | 구현과 확인 결과 | 서비스 연동 대기 |
|---|---|---|
| [자전거·단말](pr3-assets.md) | 지자체 등록·종류·연결·차단, 지역별 중앙 조회, 응답 미확인 시 동일 키로 등록 확인 | RNT-15·16 현재 이용 상태·대여소와 1년 이력 |
| [대여소·비콘](pr3-stations.md) | 등록과 버전 대조, 상태 변경, 전체 커서와 좌표·재고, 설치 조회 및 점검 종료 | 현장 설치 전환, 재고 사본과 실제 지자체별 관할 |
| [센터·현장 운영](pr3-field-ops.md) | 현장 요약, 원장 변경, 권역 교체·소속 변경과 출발 시간 | FOP-07~13·17·18, BIK-08·09·21, PRD-02~04. #363은 내부용으로 병합됐고 #372는 기사 앱 범위로 미병합이다. |
| [신고·반납 보정](pr3-reports.md) | 자전거 번호로 연결, 최신 상세 재확인, 공개 답변과 수락·거절·대기 구분 | RNT-14 대여 상세, RNT-30·33 보정 판정과 결과 반영 |
| [시뮬레이터](pr3-assets.md) | ROOT 전용 5개 조회, 필터와 결제·취소 대상 대조 | 운영 시뮬레이션 미실행. 실제 환경의 조회 데이터 대조 필요 |

[이슈 #16](https://github.com/MoDuTa/admin-web/issues/16)에서 `5a5ebed` 이후 작업 시작 시점까지 병합된 8건을 확인했다. 검증 중 추가된 [백엔드 a6c5676](https://github.com/MoDuTa/backend/commit/a6c567666926643e055b50d196b8122a31cadf8a)까지 총 9건을 대조했다. #352의 대여 증거 처리는 이 화면의 관리자용 계약을 바꾸지 않는다. #374 기준으로 404 지역 미등록과 410 지역 이용 불가 시 해당 업무의 조회·변경·지연 응답을 차단하고 로그인과 중앙 업무를 유지한다. 대여소 변경 버전·마커, 자전거 응답 형태, 센터 집계·권역 누락, 신고 답변·보정 대여소와 오래된 처리 결과도 대조한다. 현재 좌표 분포도에는 도로 배경이 없다. 네이버 지도는 후속 PR 범위다.

### PR #17 리뷰 반영

[기존 HEAD 31df205](https://github.com/MoDuTa/admin-web/commit/31df2057bb4b62784e56d44ecd296b2326042ab4)에서 [백엔드 563b67b](https://github.com/MoDuTa/backend/tree/563b67b93c5e062016de16c781121e3799e74be3)의 문서·Controller·서비스·테스트를 대조했다. 추가 병합된 [백엔드 6aea49e](https://github.com/MoDuTa/backend/commit/6aea49e671869fae00e6939b7b50f5c2b56aa1fd)는 이관 회원 보관·파기 정책 문서 변경이며 이번 계약에 영향이 없다. 인라인 7건과 종합 의견을 다음 여섯 가지로 통합했다.

| 의견 | 재현한 문제와 반영 사항 |
|---|---|
| [한일님](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082230902), [예림님](https://github.com/MoDuTa/admin-web/pull/17#pullrequestreview-6540507384), [창일님](https://github.com/MoDuTa/admin-web/pull/17#pullrequestreview-6540584584) | 다른 관리자가 소속을 바꿔도 기사 목록 재조회 없이 PATCH가 실행됐다. 대상 센터와 기사를 다시 읽고 불일치·실패 시 저장을 차단한다. [잔여 동시성](pr3-field-ops.md#센터-원장과-기사-소속-변경-전-확인) |
| [한일님](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082230908), 창일님 | A로 요청 후 동일한 결정 이력과 최종 결과가 모두 B인 경우를 재현했다. 202 이후 최초 반납처와 같은 결정의 처리 방식·이력·수락 결과를 비교한다. |
| [환우님](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082217162), [CodeRabbit](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082104855) | A → B → A에서 최초 키가 교체됐다. 미확인 차단 중 B 제출을 제한하고 최초 A의 입력과 키로만 재확인한다. |
| [환우님](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082217170), [CodeRabbit](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082104862) | 상태 누락 시 주소 수정에 사용 상태가 추가됐다. 센터 필수값을 행별로 확인하고 불완전한 행의 수정창을 차단한다. |
| [한일님 선택 의견](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082230912) | 차단 직후 목록 요청 1회, 상세 요청 0회로 창이 닫혔다. 이제 차단 성공을 유지하며 목록과 상세를 각각 갱신한다. 상세 재시도는 조회만 한다. |
| [규성님 선택 의견](https://github.com/MoDuTa/admin-web/pull/17#pullrequestreview-6540446023) | 확인 중 안내에서 자동 재확인 시점을 알 수 없었다. 첫 정기 확인까지 기본 약 10~20분이 걸릴 수 있음을 알리고 수동 새로고침을 안내한다. |

[CodeRabbit 재검토](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082572251)에서 지적한 반납처 불일치 화면은 기존 빌드에서 비교값 5개가 모두 누락됐다. 검증된 동일 신고·결정에 한해 최초 요청, 이력과 수락 결과를 읽기 전용으로 표시한다. 기존 Chrome 불일치 시나리오에 창 재열기, 비교값 검증, 다른 신고 및 정상화 이후 비교 정보 제거 검사를 포함했다. [백엔드 후속 변경](https://github.com/MoDuTa/backend/compare/6aea49e671869fae00e6939b7b50f5c2b56aa1fd...f663cf9442912a81b787b347f07008f013eb08e3)은 Account·Mileage와 철거 전 인수 검증에 관한 변경으로 이번 여섯 항목의 계약에 영향이 없다.

[한일님](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082619021)과 [규성님](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082605658)이 재검토에서 짚은 정정 접수와 도난 전환 종료를 [별도 조건](pr3-reports.md#반납-보정-확인과-대기-안내)으로 검증한다. 정상 상세가 차단되는 문제를 재현하고 응답·이력·재진입 검사를 추가했다. [환우님](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082603986)의 읽기 전용 비교 제안은 CodeRabbit 의견과 함께 반영했다. Chrome 신고 시나리오에 두 예외와 지자체 종료 신고 답변 수정, 중앙 종료 신고 조회 전용 조건을 포함했다.

[환우님 후속 리뷰](https://github.com/MoDuTa/admin-web/pull/17#discussion_r5082821196)에서 지적한 공개 답변 변경 경고 누락을 기존 `40aa588`에서 재현했다. 새 단위 테스트 9건 중 4건이 실패했고 Chrome에서는 변경 경고가 0개였다. [백엔드 Report 통합 테스트](https://github.com/MoDuTa/backend/blob/f6f7982c9553802cf8210752889b063071258b20/services/report/src/test/java/com/moduta/report/api/admin/AdminReportIntegrationTest.java#L717-L794)와 명세·구현을 대조해 반납처 안내와 최신 답변 경고를 분리했다. 수정 후 신고 단위 44건이 통과했다. 이 검사는 전체 단위 검사에 포함한다.

### PR 3 로컬 검사

Node 22.24.0과 Python 3.11 환경에서 격리된 소스 사본으로 실행했다. 명령별 시나리오를 따로 실행한 결과는 합산하지 않는다.

| 구분 | 통과 | 내용 |
|---|---:|---|
| 기존 단위 | 201 | 기존 업무·권한 기준을 별도로 유지하고 누적 명령 검사를 추가 |
| PR 3 최초 제출 단위 | 90 | 자전거 8, 대여소·비콘 16, 센터·현장 19, 신고 19, 시뮬레이터 11, 지역 상태 17 |
| PR #17 리뷰 추가 단위 | 44 | 단말 5, 정비센터 원장 3, 기사 소속 20, 신고 16(비교 정보 2건, 수락 예외 5건 포함) |
| 공개 답변 후속 단위 | 9 | 두 예외의 답변 변경·일치·미제출·응답 누락 및 잘못된 결정·반납처 차단 |
| 인증·플랫폼·작업 공간·CI 정책 | 112 | 19 + 30 + 30 + 33 |
| 자동화 합계 | **456** | 기존 447건 + D-RPT-26 회귀 9건, 단위 344건 |
| Chrome 단일 / 공유 Redis | 65 / 68 | 각각의 PASS 항목. 같은 화면 검사를 두 환경에서 실행하므로 합산하지 않음 |
| 격리 Redis 7.2.16 | 14 | 실제 ACL, 암호화·절대 만료, 동시 갱신, 장애·종료 복구, 계정 업무 처리 |

- `npm ci`, ESLint, TypeScript, 전체 테스트와 Next.js 15.5.29 프로덕션 빌드를 통과했다. 설치 시 의존성 경고 7건(Moderate 5, High 1, Critical 1)이 남아 있다. 패키지와 잠금 파일은 변경하지 않았다.
- `PREPARE_ECR=false`로 `ci/images.py`의 linux/amd64 프로덕션 빌드·HTTP·OCI 검사를 통과했다. 로컬 사본의 레이블에는 각 검증 전 HEAD `31df205`, `1f0e958`, `df36c4c`, `40aa588`을 사용했다. 별도 실행에서 standalone `node server.js`의 실제 UID 1000, 루프백 GET / 200, Next 정적 리소스 14개와 공개 파일 14개 응답 및 공개 파일 내용, 이미지 내 로컬 설정 제외를 확인했다. ECR 발행은 하지 않았다.
- 전체 `npm audit`와 `npm audit --omit=dev`는 각각 동일한 7건을 보고했다. 개발 의존성 제외 후에도 shadcn의 execa → [cross-spawn 7.0.6](https://github.com/advisories/GHSA-w3gc-668g-rf8f)과 Next의 [PostCSS 8.4.31](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp)이 남는다. Windows 명령 실행 관련 경고는 Linux 서버와 사용 조건이 다르다. 이미지에는 베이스의 npm용 cross-spawn과 별도 Next 번들, Next 하위 PostCSS가 존재한다. Next 번들의 cross-spawn 버전은 미확인이다. 별도 변경으로 cross-spawn 7.1.1 이상, PostCSS 8.5.23 이상을 포함하는 호환 조합부터 검증한다. Moderate는 Next·shadcn·ts-morph·@ts-morph/common·minimatch이며 Next 16 메이저 변경은 이번에 적용하지 않았다.
- 지역 전환 신규 검사에서 Next 라우트 알림용 빈 요소를 업무 경고로 집계하던 문제를 바로잡았다. 업무 경고 및 이전 지자체 안내 문구가 남지 않는지 모두 확인했다. 1440px에서 410·404 이후 새 지자체와 중앙 계정 조회, 390px에서 커서 도중 중단과 변경 미확인 안내를 검증했다.
- 초기 Chrome 전체 검사에서 현장 운영 화면의 두 요청이 끝나기 전에 세션 오류를 주입하던 순서 문제를 확인했다. 센터 현황과 출발 시간 로딩을 기다리고 Redis 복구 후 대여소 빈 목록도 확인하도록 수정했다. 네트워크와 콘솔 오류 검사를 유지한 채 두 구성 모두 통과했다.
- 1440px와 390px에서 모의 서울·대전 데이터 구분, 지도 중간 실패와 재조회, 목록·마커 연동, 등록·변경·점검, 기사 소속, 반납 보정 200 수락·거절과 202 대기, 운영진 조회 및 기존 인증·계정·정책 시나리오를 확인했다.
- 실제 Chrome·Next.js와 격리 Redis를 사용했다. Gateway와 업무 서비스는 로컬 모의 응답을 사용했다. 미구현 API의 계약 검사는 서버 연동 실적에서 제외한다. 승인된 로컬 백엔드와 테스트 계정이 없어 실제 Gateway·업무 서비스 조합, 배포 경로, 실제 단말과 사본 반영은 미검증이다.
- 리뷰 보완으로 Chrome 각 구성에 기사·센터 4개, 단말 4개, 지자체·중앙 신고 3개와 공개 답변 확인 3개를 추가했다. 지자체 대표(1440px)·일반 담당자(390px)·중앙 대표(1440px)로 반납처 안내와 경고의 중복 여부, 최신 답변, 재조회·재진입과 보정 요청 횟수를 확인했다. 지연 응답 검사는 응답 본문 수신을 마친 뒤 화면 반영만 지연한다. 네트워크 실패와 콘솔 오류 검사를 유지했다.
- 최초 제출 당시 `git diff --check`와 미추적 신규 파일 33개의 개별 공백 검사도 통과했다. 리뷰 반영 시 새 파일은 기사 변경 처리, 기사 변경 단위 검사, 센터 브라우저 검사 3개다. 기존 파일과 신규 파일을 모두 포함해 작업 폴더의 내용이 검증 사본과 일치하는지 확인했다.

### PR 3 변경 파일

| 위치 | 수정 | 신규 |
|---|---|---|
| 루트·문서 | `README.md`, `docs/admin-web-progress.md` | `docs/pr3-api-coverage.md`, `pr3-assets.md`, `pr3-stations.md`, `pr3-field-ops.md`, `pr3-reports.md` |
| `src/lib/admin` | `navigation.ts`, `registry.ts`, `client.ts`, `gateway.ts` | `region.ts`, `bikes.ts`, `stations.ts`, `field.ts`, `driver-move.ts`, `reports.ts`, `simulator.ts` |
| `src/components/live` | `Screen.tsx` | `RegionalPanel.tsx`, `AssetParts.tsx`, `Bikes.tsx`, `Stations.tsx`, `StationForms.tsx`, `StationMap.tsx`, `Field.tsx`, `FieldCenters.tsx`, `FieldSchedule.tsx`, `Reports.tsx`, `Simulator.tsx` |
| `scripts` | `admin-browser.cjs`, `business-browser.cjs` | `assets-browser.cjs`, `stations-browser.cjs`, `field-browser.cjs`, `centers-browser.cjs`, `reports-browser.cjs`, `region-browser.cjs` |
| `scripts/tests` | `business.test.cjs` | `bikes.test.cjs`, `stations.test.cjs`, `field.test.cjs`, `driver-move.test.cjs`, `reports.test.cjs`, `simulator.test.cjs`, `region.test.cjs` |

## PR 2 업무 화면 · 2026-12-28

[관리자 웹 #13](https://github.com/MoDuTa/admin-web/pull/13)이 병합된 `origin/develop`의 `480393b`에서 `feat/admin-accounts-tenants-policy`를 시작했다. 기존 `admin-web-api`의 명령, 입력 폼, 표, 대화상자, 단위 검사를 업무별로 옮겼다. 보존 패치의 인증·Redis·현장 운영 구현은 적용하지 않았다. 기존 `/internal/admin/run`과 로그인 세션을 사용한다.

백엔드 [develop 소스](https://github.com/MoDuTa/backend/tree/91f52d4afc81a3b493afb80d2f31aacb610817dc)에서 Account·Tenant·Policy 명세, Java Controller와 DTO, [Gateway 규칙](https://github.com/MoDuTa/backend/blob/91f52d4afc81a3b493afb80d2f31aacb610817dc/gateway/src/main/resources/routes.yaml), [공통 규격](https://github.com/MoDuTa/backend/blob/91f52d4afc81a3b493afb80d2f31aacb610817dc/docs/공통_API·DB규격.md)을 대조했다. 최초 PR 작성 전 [추가 변경 2ec0d46](https://github.com/MoDuTa/backend/compare/91f52d4afc81a3b493afb80d2f31aacb610817dc...2ec0d464a40e8e8d9f8eebf0c8087fa134136f37)는 이관·알림·현장 운영·대여 범위로, 이번 59개 요청의 경로와 구현은 동일하다. [#271](https://github.com/MoDuTa/backend/issues/271)은 [#278](https://github.com/MoDuTa/backend/pull/278)로 병합됐으며 Gateway의 HTTP 200 및 `data.isValid === true` 처리가 기존 웹과 일치한다.

### PR #15 리뷰 반영

[종합 리뷰](https://github.com/MoDuTa/admin-web/pull/15#pullrequestreview-6527194046)의 인라인 4건과 구조 관련 의견 1건을 확인했다. 기준 커밋 `655ab59`의 Chrome 검사에서 계정 응답 손상 후 결과 확인 불가, 이력 탭 전환 후 재시도 버튼 소실, 검토 충돌 후 후속 입력 소실을 재현했다.

- [계정](pr2-account.md#미확인-요청-복구)에서 HTTP 200·201 해석 실패와 응답 소속 불일치를 확정 거절과 구분한다. 로그인 계정·역할·소속별로 복구 기록을 분리한다. 미확인 요청은 다시 로그인한 뒤에도 조회하며 미접수 확인 후 같은 입력과 번호로만 수동 재제출한다.
- [활성화·재개](pr2-tenant.md)에서 요청 사유와 멱등키를 상위 화면에 둔다. 이력에서 돌아오거나 재시도할 때 최신 소속과 대기 요청을 대조한다. 별도의 정책 차수 판정은 추가하지 않았다.
- [약관과 운영 정책](pr2-policy.md) 검토 충돌이 나도 원문과 시행 시각을 유지한다. 신규 예약과 기존 예약을 구분하고 검토한 결과를 저장 응답에 순서와 무관하게 하나씩 대조한다. 불일치 시 완료 표시를 막고 목록과 상세에서 재확인을 안내한다.
- [백엔드 develop](https://github.com/MoDuTa/backend/tree/9cbc3f0d28d5528854f376fc4f8090c16da34557)에서 59개 업무 명령의 컨트롤러 20개와 Gateway 경로 규칙이 기존 대조본과 일치했다. [정책 #301](https://github.com/MoDuTa/backend/pull/301)의 지자체 종료 처리는 검토·저장 계약을 바꾸지 않았다. 이후 [6ab92b3](https://github.com/MoDuTa/backend/commit/6ab92b3db97a1c988abbaf99cdbca5c88f5907a5)의 시뮬레이터 변경은 이번 범위에 영향이 없다. #242·#259는 열려 있다. 실제 서비스 통합과 복구 기록 보관 기간은 별도 확인한다.

### PR #15 팀원 리뷰 반영 · 2026-12-29

[문한일님](https://github.com/MoDuTa/admin-web/pull/15#pullrequestreview-6527576228)과 [규성님](https://github.com/MoDuTa/admin-web/pull/15#pullrequestreview-6527645838)의 의견 6건을 네 가지로 통합했다. `3201c24`에서 신규 검사로 문제를 재현했다. [백엔드 develop](https://github.com/MoDuTa/backend/tree/9e1da74815e7ea8eb870cb79eb8a9b8b309394fd)의 59개 명령에 대응하는 컨트롤러 20개와 Gateway 경로 파일은 직전 대조본과 동일했다.

| 재현 결과 | 반영한 기준 |
|---|---|
| 1,500원 인상 예약을 1,000원 판매 중지로 교체할 때 웹에서 거절 | 즉시 시행만 현재가와 비교한다. 예약은 교체 대상을 빼고 선행 예약을 반영하는 POL-14의 판정을 따른다. |
| 배송기사 발급 미접수 확인 후 별개 관리자 발급에 409 | [계정 복구](pr2-account.md#미접수-확인-후-선택)를 원 번호별로 구분한다. 기존 입력과 번호로만 재제출한다. 마지막 제출 60초 후 명시적 종료 시 재조회해 미접수일 때만 웹 복구를 끝낸다. |
| 시행일을 늦춰 대상에서 빠진 약관·운영 정책 초안을 계속 전송 | [정책 검토](pr2-policy.md)에서 현재 확인 대상과 초안을 분리한다. 대상 복귀 시 원문·시각을 복원해 재확인한다. |
| 요청 번호만 표시해 교체·재발급 대상 식별 불가 | 기존 상세 조회로 대상 번호·소속과 권한을 확인한 뒤 이름과 로그인 ID를 표시한다. 불일치 시 재제출을 막는다. |

60초는 웹의 안전 대기 시간이다. Account의 늦은 접수 차단·서버 취소 보장과 실서비스 복구 보관 기한은 별도 협의가 필요하다. 실제 Gateway·Account·Tenant·Policy 통합은 미검증이다.

### PR #15 정책 저장 내용 대조 · 로컬 검증

[저장 응답 검토 의견](https://github.com/MoDuTa/admin-web/pull/15#discussion_r5080447819)을 `d5fc19f`에서 재현했다. 1,000원으로 검토한 이용권이 저장 응답에서 1,000,000원으로 바뀌어도 완료로 인정했다. 수정 전 신규 검사 7건이 실패했다.

[백엔드 105c9fc](https://github.com/MoDuTa/backend/tree/105c9fcdb684a71164d570f892f9659fd77db415)의 Policy 명세와 구현을 대조했다. 운영 정책·이용권의 예약별 원문, 요약, 중첩 규칙, 상품 구성을 검사한다. 약관은 저장된 버전의 POL-07 상세에서 원문과 요약을 확인한다. [저장 내용 확인](pr2-policy.md#저장-내용-확인)에 재조회 절차를 기록했다.

- 기존 184건과 정책 신규 8건을 합쳐 단위 검사 192건 통과. 이 중 정책은 기존 22건과 신규 8건을 합쳐 30건이다.
- ESLint, TypeScript와 Next.js 프로덕션 빌드 통과. 로컬 Chrome과 모의 Gateway에서 상품 가격 불일치, 약관 상세의 요약 불일치와 저장 재전송 없는 재조회, 기존 후속 초안 복원을 확인했다. 실제 Gateway·Policy 연동은 미검증이다.

### PR #15 계정 처리와 여러 탭의 결과 확인 · 2026-12-29

- [완료 후 재제출](https://github.com/MoDuTa/admin-web/pull/15#discussion_r5080447827)을 막기 위해 완료 확인 시 기존 기한과 요청 번호만 남긴다. 다른 탭의 동일 번호는 차단하고 별도 업무는 허용한다.
- [장시간 요청](https://github.com/MoDuTa/admin-web/pull/15#discussion_r5080447832)은 20초마다 Redis의 기존 값과 대조해 60초 처리 기한을 갱신한다. 제출 시도와 버전을 확인하므로 늦은 응답이 새 제출이나 종료된 기록을 덮어쓸 수 없다. 결과가 불확실하면 원 번호로 조회한다.
- [계정 복구](pr2-account.md#장시간-처리와-여러-탭의-동시-요청) 신규 9건을 포함해 복구 단위 검사 15건을 통과했다. 기존 24시간 보관 기한, 인증·역할·소속 제한과 59개 업무 명령은 유지했다.

### 업무 명령 대조

기존 명령의 이름·메서드·경로가 같은 경우를 재사용으로 집계했다. 요청의 경로 변수명 차이는 실제 URL 위치를 기준으로 대조했다. 59개 모두 명세와 서비스 매핑이 있고 동일한 역할로 Gateway 규칙에 등록돼 있다. 허용되는 대상 계정, 운영 상태와 업무별 변경 조건은 백엔드가 최종 판정한다.

| 영역과 상세 대조표 | 기존 85개 중 재사용 | 신규 | 현재 | 주요 구현 근거 |
|---|---:|---:|---:|---|
| [계정](pr2-account.md) | 31 | 0 | 31 | [#139](https://github.com/MoDuTa/backend/issues/139) · [#143](https://github.com/MoDuTa/backend/pull/143) |
| [지자체](pr2-tenant.md) | 9 | 9 | 18 | [#199](https://github.com/MoDuTa/backend/issues/199) · [#260](https://github.com/MoDuTa/backend/pull/260) |
| [약관·정책·상품](pr2-policy.md) | 8 | 2 | 10 | [#97](https://github.com/MoDuTa/backend/pull/97) · [#144](https://github.com/MoDuTa/backend/pull/144) · [#200](https://github.com/MoDuTa/backend/issues/200) · [#203](https://github.com/MoDuTa/backend/pull/203) |
| 합계 | 48 | 11 | 59 | 신규 TNT-04~08·19~22와 POL-14·15 |

PR 2 당시 보존한 후속 명령은 37개다. 자전거 8, 대여소 6, 비콘 2, 점검 종료 1, 신고 9, 센터·관할·기사 배정 6, 시뮬레이터 5개다. [PR 3 대조 결과](pr3-api-coverage.md)에 관할 배정과 재사용 내역을 기록했다.

### 화면과 역할

[Figma 역할별 화면](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9074)과 [화면설계서 v0.1](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=1206-4109)을 참고했다. 기존 운영 셸, Pretendard, 로고, 표와 업무 폼을 재사용했다. 등록·수정·상세는 기존 경로에서 대화상자로 열며 설계서의 검토 표시는 렌더링하지 않는다.

| 화면 | 경로 | API 번호 | 권한 |
|---|---|---|---|
| 중앙 계정 · C-11, DC-04 | `/national/accounts` | ACC-43~45·47~50 | 중앙 대표는 대상별 발급·변경, 담당자는 지자체 대표 조회 |
| 지자체 계정 · L-34, DL-01·03·04 | `/seoul/accounts` | ACC-27~32·41 | 소속 대표는 담당자 관리, 담당자는 소속 대표 조회 |
| 배송기사 · L-35, DL-02·05·06 | `/seoul/drivers` | ACC-33~39·41 | 지자체 대표만 조회·발급·수정·재개·재발급 |
| 플랫폼 계정 | `/platform/accounts` | ACC-51~53·65~70 | ROOT만 중앙 대표와 계정 운영 담당자 관리 |
| 지자체 · C-07·11, DC-01 | `/national/tenants` | TNT-12~18, ACC-46 | 중앙 두 역할 조회, 대표만 중복 확인·등록·정보 수정·대표 발급 |
| 신청 · L-36 | `/seoul/preparation`, `?view=activation` | TNT-02~08 | 소속 두 역할 조회, 대표만 점검·제출·취소 |
| 처리 · C-08·09, DC-02·03 | `/national/tenants?view=activation` | TNT-19~22 | 중앙 두 역할 조회, 대표만 수락·반려 |
| 플랫폼 약관 · C-21, DC-05 | `/national/terms` | POL-06~09 | 중앙 두 역할 조회, 대표만 검토·저장 |
| 지자체 정책과 원문 · L-32, DL-13 | `/seoul/policies` | POL-10~13 | 소속 대표·담당자 조회·변경 |
| 이용권 · L-33, DL-14·26 | `/seoul/policies?view=products` | POL-10·11·14·15 | 소속 대표·담당자 상품 구성 조회·변경 |

- 정상 세션에서 허용하는 명령 수는 CENTRAL_MASTER 23개, CENTRAL_GENERAL 10개, TENANT_MASTER 27개, TENANT_GENERAL 12개, ROOT 9개다. ACCOUNT_OPERATOR와 BILLING_OPERATOR에게는 PR 2 업무 메뉴나 명령을 허용하지 않는다. Gateway가 허용하는 수동 확인·탈퇴 재확인(RT-GWY-74·82), 본인 청구 건(RT-GWY-21) 등은 이 59개 경로에 포함되지 않는다.
- `/seoul`은 기존 지자체 화면 주소다. 로그인 소속과 요청·응답의 지자체 번호를 대조한다. 이 세 서비스는 중앙 서비스이므로 임의 지역 헤더를 붙이지 않는다. 브라우저에서 서비스 주소·메서드·역할을 지정할 수 없다. 기존 서버 전용 `MODUTA_GATEWAY_URL=http://gateway.central:8080`에 `/api`를 한 번 붙인다.
- 목록은 제공되는 필터, 서버 고정 순서, 커서와 화면당 10건을 사용한다. 목록 수치는 현재 쪽 기준이다. 업무 요청 실패 시 오류와 재시도 방법을 표시하며 모의 데이터는 검사 스크립트에서만 제공한다.

### 미구현 및 협의

| 항목 | 상태 및 다음 확인 |
|---|---|
| ACC-40, TNT-09~11·23~28, POL-21·22 | 명세에 있으나 Controller 미확인. 배송기사 신규 중지, C-10 운영 중지·종료 예약, 이관 정책 비교·확정은 준비 상태로 유지한다. |
| TNT-13 | 현 구현의 `isDeploymentRequested=false`는 등록 후 전달 여부 미확인으로 처리한다. 실제 배포 결과와 대표 발급 가능 상태를 확인해야 한다. |
| 활성화·재개 | [#242](https://github.com/MoDuTa/backend/issues/242)의 정책 차수 변경 중 수락 방지와 [#259](https://github.com/MoDuTa/backend/issues/259)의 배포·중단 규칙은 후속 확인한다. |
| 이용권 | 상품 종류 코드와 최소 고지 기간은 협의 대상이다. 판매 예정 건수 API가 없어 예정 버전별 상품 구성을 조회한다. |
| 실제 통합 | 승인된 로컬 테스트 계정과 Gateway·Account·Tenant·Policy 실행 환경이 없어 실제 서비스 통합은 미검증이다. 발급 응답 유실, 다른 지자체 접근 거절, 배포 후 대표 발급, 정책 변경과 활성화·재개 경합, 상품 예약 적용을 우선 검증한다. |

### PR 2 로컬 검사

2026-12-29에 Node.js 22.24.0과 `npm ci`로 설치한 격리된 복사본에서 검사했다. 실제 Gateway·Account·Tenant·Policy 통합은 미검증이다. 각 명령은 [README](../README.md#검증)에 있다.

| 검사 | 결과 |
|---|---|
| ESLint, TypeScript, Next.js 프로덕션 빌드 | 통과. 브라우저 정적 파일에서 내부 Gateway 주소와 서버 전용 설정 표식 미검출 |
| 단위 테스트 | 201건 통과. 기존 184건과 정책 신규 8건·계정 복구 신규 9건 |
| 인증·플랫폼·작업 공간·CI 정책 | 각각 19·30·30·33건 통과. 단위 검사를 포함해 총 313건 통과. Chrome과 Redis 검사는 별도 집계 |
| 실제 Chrome + Next 서버 + 로컬 모의 Gateway | 단일 서버 33개 항목, Redis 공유 두 서버 36개 항목 통과. 7개 역할, 390px·데스크톱, 조회·상세·커서, 오류·재시도, 다른 소속 차단, 중복 제출, 기사 수정, 지자체 등록·수정·대표 발급, 활성화 점검·제출·취소·반려·재점검·수락, 약관·요금·이용권 검토와 저장 확인. 미확인 계정 요청의 창 닫기·재로그인·동일 역할의 다른 계정 격리·같은 원문 재제출, 활성화 탭 복원과 접수 중복 차단, 정책 충돌 후 원문·시각 유지 및 저장 불일치도 검사했다. 두 탭에서 처리 중 조회와 완료 후 재제출을 차단하고 별도 발급은 허용했다. 약관 상세만 재조회하는 흐름도 확인했다. |
| 격리된 Redis 7.2.16 | 14개 항목 통과. ACL, 세션 암호화·절대 만료, 동시 갱신, 장애와 프로세스 종료, 로그아웃 복구 통과. 별도 업무 기록의 암호화, 절대 기한, 재로그인, 완료 번호 보존, 60초 초과 처리와 서버 강제 종료 후 복구도 검사했다. |
| `PREPARE_ECR=false` + `python3 -B ci/images.py` | Linux amd64 프로덕션 이미지의 standalone 실행, 비루트 node 사용자, `GET /` HTTP 200과 OCI 무결성 검사 통과. 로컬 이미지에 검사 시작 시점의 HEAD를 표시했다. |
| 변경 검사 | `git diff --check` 및 새 파일 공백 검사 통과. 패키지·잠금 파일은 그대로 유지했다. `npm ci`가 보고한 기존 의존성 취약점 7건은 별도 검토 대상이다. |

### 의존성 확인

`npm audit`과 `npm audit --omit=dev`에서 같은 7건이 보고됐다. Critical 1건, High 1건, Moderate 5건이며 개발 의존성만으로 추가된 항목은 없다. develop과 `package.json`·`package-lock.json`이 같으며 이번 변경에서 패키지를 갱신하지 않았다.

- [cross-spawn](https://github.com/advisories/GHSA-w3gc-668g-rf8f) 7.0.6은 shadcn의 execa 경로에 있다. Windows 프로세스 실행 관련 문제이며 배포 이미지는 Linux다. standalone에는 Next 내장 복사본도 있으므로 해당 버전은 별도로 확인해야 한다. 7.x 의존성은 7.1.1 이상을 검토한다.
- [PostCSS](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp) 8.4.31은 Next 15.5.29 하위에 있고 standalone에도 포함된다. 외부 CSS 및 소스맵 처리에 영향을 줄 수 있다. 업무 화면은 이용자 제공 CSS를 변환하지 않는다. 8.5.23 이상을 사용하는 조합을 검증한다. npm이 제시한 Next 16.5.3은 메이저 변경이어서 별도 호환성 검사가 필요하다.

## 인증과 접근 제어

| 기능 | 요청 | 화면과 세션 동작 |
|---|---|---|
| 관리자 로그인 | API-ACC-09 | 역할 홈, 최초 비밀번호 변경, 지자체 준비 대기를 구분한다. 인증 실패 시 오류를 표시한다. |
| 최초 비밀번호 변경 | API-ACC-20 | CHANGED의 새 세션을 사용한다. CHANGED_LOGIN_REQUIRED가 명시된 경우 로그인으로 이동한다. |
| 준비 확인 | API-TNT-02 | 대기 중인 지자체 대표의 소속 번호로만 조회한다. 403 GWY_READY_CHECK_PENDING이면 약 10초 뒤 재조회한다. 같은 소속 200이면 현 세션을 유지해 현장 운영 홈으로 이동한다. |
| 만료 시 갱신 | API-ACC-11 | 401 GWY_TOKEN_EXPIRED일 때만 토큰을 한 번 교체하고 원 요청을 한 번 재시도한다. |
| 로그아웃 | API-ACC-12 | 웹 접근과 갱신을 먼저 차단한다. 종료 전용 기록으로 처리하며 Account 종료 미확인을 별도로 안내한다. |

중앙·지자체·플랫폼 관리자 7종은 서버에서 같은 역할 목록으로 메뉴와 직접 URL을 제한한다. 최초 변경과 준비 대기 중에는 보호 업무를 거부한다. `/internal/admin/run`은 등록된 업무 명령의 역할·필드·지자체 범위를 검사한다. 브라우저의 요청만으로 역할, 소속과 대상 서비스 경로를 정할 수 없다.

Redis의 암호화된 레코드는 웹 세션 공유와 갱신 잠금에 사용한다. 보호 API의 최종 인증과 권한 판단은 Account와 Gateway가 담당한다. 정상 경합은 새 자격을 기다리고 응답이 유실되거나 30초 기한이 지나면 기존 Refresh Token을 다시 보내지 않는다. 갱신 기한은 세션 절대 만료를 넘지 않는다.

브라우저에서 로그인·로그아웃·최초 변경이 겹치면 Web Locks를 지원하는 환경에서 탭 간에 순서대로 처리한다. 지원하지 않는 환경에서도 컨텍스트와 서버 세션을 확인한다. 로그인과 최초 변경 폼은 기본 제출 시에도 POST를 사용한다.

## 세션 유효성 및 예외 처리

[Gateway #271](https://github.com/MoDuTa/backend/issues/271)에서 2026-12-28에 `GET /api/me/gateway/sessions/current`와 HTTP 200 `{"data":{"isValid":true}}`를 확정했다. 초안의 `data.valid`를 `data.isValid`로 변경했다. 브라우저는 기존 `POST /internal/admin/session`을 사용한다. Next 서버의 `session.ts`가 `/me/gateway/sessions/current`를 지정하고 공통 호출기가 `/api`를 한 번 붙여 Bearer 인증으로 요청한다. 성공·오류 응답은 모두 `Cache-Control: no-store`를 적용한다. 세션 판정은 Gateway가 담당하며 웹에서 Account Redis, 시민 전용 ACC-21, 내부 ACC-57에 직접 접근하지 않는다.

- 지원 역할은 ROOT, ACCOUNT_OPERATOR, BILLING_OPERATOR, CENTRAL_MASTER, CENTRAL_GENERAL, TENANT_MASTER, TENANT_GENERAL이다. 시민과 배송기사는 로그인 응답을 받아도 관리자 세션을 만들지 않는다.
- 일반 보호 화면과 최초 변경 화면은 서버 렌더링부터 검증한다. 레이아웃과 페이지는 한 렌더링의 결과를 공유한다. 같은 서버에서 같은 로그인·컨텍스트로 진행 중인 확인만 합치며, 완료된 허용 결과를 다음 요청에 사용하지 않는다.
- 새로고침, 탭 복귀, 뒤로가기 캐시 복원 시 확인하고 활성 화면은 60초 간격으로 확인한다. 같은 컨텍스트의 업무 요청이 성공하면 다음 확인 시각을 다시 잡는다. 화면을 숨기거나 비밀번호 변경을 시작하면 진행하던 확인을 취소한다.
- 준비 대기 화면은 일반 접근을 허용하지 않는다. 제한된 대기 정보만 반환하며 TNT-02만 약 10초 간격으로 호출한다. 다른 지자체 요청과 캐시된 결과로 승격할 수 없다.

| Gateway 응답 | 웹 처리 |
|---|---|
| 200 및 `data.isValid === true` | 기존 권한 범위에서만 계속한다. 확인만으로 토큰과 세션 절대 만료를 바꾸지 않는다. |
| 구형 `valid`만 있는 응답, `isValid` 누락·거짓·잘못된 자료형, 잘못된 JSON, 200 이외의 2xx | 웹에서 502 `ADMIN_RESPONSE`로 처리한다. 보호 화면을 차단하고 기존 세션으로 재확인을 안내한다. |
| 401 GWY_SESSION_ENDED | 다른 기기 로그인·로그아웃·계정 중지로 끝난 해당 세션과 쿠키만 정리하고 로그인 화면에 세션 종료를 안내한다. |
| 401 GWY_AUTH_REQUIRED | 해당 세션을 정리하고 재인증을 안내한다. 두 401 모두 갱신하지 않는다. |
| 401 GWY_TOKEN_EXPIRED | 기존 30초 갱신 잠금으로 ACC-11에 한 번 요청하고 원래 요청을 한 번 재시도한다. |
| 403 GWY_PASSWORD_CHANGE_REQUIRED 또는 GWY_READY_CHECK_PENDING | 최초 변경 또는 소속 지자체 대표의 준비 대기로 제한한다. |
| 403 GWY_FORBIDDEN | 권한 없음 안내와 접근 차단을 유지한다. |
| 503 GWY_SESSION_CHECK_UNAVAILABLE, 404, 네트워크 오류, 기타 5xx | 기존 세션은 보존한다. 관리자 정보와 메뉴를 제거하고 다시 확인할 수 있도록 안내한다. |

### 2026-12-28 세션 확인 검증

- [백엔드 PR #278](https://github.com/MoDuTa/backend/pull/278)이 `develop`에 병합돼 [#271](https://github.com/MoDuTa/backend/issues/271)이 종료됐다. 병합 커밋 `5317615`에서 [API-GWY-01](https://github.com/MoDuTa/backend/blob/53176150afb4a4d019ce56494f3868b2b2187d4d/docs/gateway/Gateway_API명세서.md#L287-L301), [RT-GWY-89](https://github.com/MoDuTa/backend/blob/53176150afb4a4d019ce56494f3868b2b2187d4d/gateway/src/main/resources/routes.yaml#L726-L732), [GatewayRouting](https://github.com/MoDuTa/backend/blob/53176150afb4a4d019ce56494f3868b2b2187d4d/gateway/src/main/java/com/moduta/gateway/route/GatewayRouting.java#L74-L91)의 경로·권한·응답을 대조했다. 관리자 웹과 실제 Gateway·Account 간 연동은 미검증이다.
- 모의 응답으로 7개 역할의 정상 처리, 비정상 응답 차단 및 재확인, 기존 세션과 절대 만료 유지, 401·403·503 분기를 확인했다. 로컬에서 단위 117건, 인증 회귀 19건, 플랫폼 회귀 30건, 작업 공간 회귀 30건과 CI 정책 검사 33건이 통과했다.
- 로컬 Next 서버와 HTTP 모의 Gateway로 Chrome 검사를 통과했다. 두 브라우저 컨텍스트에서 같은 계정으로 로그인해 이전 세션 종료를 확인했다. 계정 중지와 외부 로그아웃은 모의 Gateway에서 세션을 종료해 401 처리와 쿠키 정리를 확인했다. 활성 60초, 비활성 중 중단, 복귀 시 확인과 최초 변경 후 TNT-02만 약 10초 간격으로 호출하는 동작도 확인했다.

### PR #13 로그아웃 복구

- ACC-20은 Redis Lua에서 이전 암호문의 버전과 새 키의 부재를 먼저 확인한다. 이전 세션의 종료 전용 참조와 새 세션을 각각 `SET PXAT`로 함께 저장한다. 응답이 유실되면 같은 승계 대상과 원래 컨텍스트인지 다시 읽어 확인한다. ACC-20을 반복하지 않는다.
- 비밀번호 변경 중 로그아웃 요청이 먼저 기록되면 일반 조회와 갱신을 차단한다. 새 자격은 종료에만 쓰며 변경 담당 서버도 처리를 이어받는다. 변경 자체가 실패하면 기존 자격으로 종료를 시도한다. 동시 요청에 종료 확인을 전달할 때는 토큰을 제거한 확인 기록만 잠시 남긴다.
- ACC-12 호출 전 암호화된 종료 기록에 소유자를 지정한다. 처리 기한은 Gateway 호출 15초씩 최대 두 번에 여유 5초를 더한 최대 35초다. 처음부터 최대 60초인 복구 기한과 세션 절대 만료를 넘지 않는다. 35초에 다른 서버가 인계하면 남은 시간은 최대 25초다. 이전 소유자는 뒤늦은 응답으로 새 기록을 변경하지 못한다.
- 전송 중 Access가 만료되고 `NOT_CURRENT`가 오면 같은 세션의 현재 Refresh로 종료만 한 번 다시 요청한다. 이미 종료된 세션인지 자격 검증 실패인지 구분할 수 없는 `NOT_CURRENT`는 성공으로 처리하지 않는다. `ADMIN_LOGOUT_UNCONFIRMED`와 로그인 화면에 같은 안내를 표시한다.
- 저장소 장애로 최초 요청을 보류할 때는 종료 대상과 컨텍스트를 암호화한 HttpOnly 쿠키를 사용한다. 503 응답의 쿠키만 적용되고 본문이 유실된 경우에도 같은 컨텍스트의 복구 티켓을 우선 확인한다. 헤더도 받지 못한 경우에는 원래 쿠키와 컨텍스트를 대조한다. 브라우저는 잠금 대기 후 남은 시간을 보내며 서버가 복구 기한을 제한한다. 직접 승계 증명과 복구 티켓은 각각 최대 60초이며 최초 기한을 연장하지 않는다. 이전 버전의 5분 티켓은 사용할 수 없다.
- 요청이 Redis에 기록되기 전에 서버가 중단되거나 저장소가 계속 응답하지 않는 경우, 유효한 재요청이 없는 경우, 복구 기한 또는 원래 자격이 만료된 경우에는 Account 종료를 보장할 수 없다. 최초 차단을 기록하지 못한 경우 기존 웹 세션도 만료나 Gateway 거부 전까지 남을 수 있다. Account와 Redis 사이에서 한 요청이 실제 처리됐는지는 응답 유실만으로 판정할 수 없다.

[공통 Redis 구성](https://github.com/MoDuTa/infra/blob/bc13212a0812a4f5f0062f5267e168aa02a22f93/terraform/modules/redis/main.tf#L22-L43)은 클러스터 모드가 꺼진 단일 Primary를 전제로 한다. 두 키는 `admin-web:*` 범위이며 기존 GET·SET·DEL·EVAL 권한을 유지한다. 클러스터 모드로 바뀌면 두 키가 같은 슬롯에 있는지 확인해야 한다. 응답이 끊긴 연결은 5초 후 폐기하고 인증 오류와 연결 장애를 구분한다.

격리된 Redis 7.2.16과 모의 Gateway에서 두 키 EVAL의 충돌·버전 불일치, 각각의 만료 시각, 암호화 저장 및 응답 유실 후 복구를 확인했다. 로그아웃 담당 프로세스를 강제 종료한 뒤 35초가 지나면 한 요청만 종료 처리를 이어받았다. 60초 후에는 재시도가 거절됐고 다른 로그인은 유지됐다.

### 검증 환경

로컬 HTTP 모의 Gateway와 실제 Next 서버·Chrome으로 7개 역할, 종료 및 제한 상태, 404·503·응답 지연·형식 오류, 활성 및 비활성 탭, 동일 세션의 준비 전환을 검사한다. 60초 타이머는 Chrome 가상 시계로 진행하고 뒤로가기 캐시는 복원 이벤트로 재현한다. 공유 모드에서는 격리한 Redis와 Next 서버 두 개로 갱신 경합과 장애 복구를 확인한다. Redis 연결 프록시는 테스트 프로세스 안에서만 작동한다.

확정 응답을 사용하는 모의 Gateway로 단일 서버와 Redis를 공유하는 독립 Next 서버 두 대에서 각각 Chrome 검사를 통과했다. 두 환경 모두 세션 교체를 감지했고 동시 만료 요청은 한 번만 갱신했다. 공유 환경에서는 Redis 단절 중 보호 경로 8개의 장애 안내와 정상 복귀, 503 본문 유실 후 복구 쿠키를 이용한 로그아웃을 확인했다.

실제 연동 환경에서 API-GWY-01 배포 여부와 #199·#214의 준비 상태 전파를 확인한 뒤, 관리자 웹에서 같은 계정의 두 기기 로그인과 세션 종료, 최초 변경 후 준비 전환을 검증한다. 배포 로그인 허용 전에는 내부 HTTP 구간의 전송 보호와 CloudFront 신뢰 조건을 인프라·백엔드 담당자와 확인해야 한다.

## 플랫폼 화면과 회귀 검사

행안부와 지자체 목업 소스와 디자인 자산은 유지한다. 계정·지자체·정책 화면은 업무 API를 사용하고 나머지 미연동 항목은 준비 상태로 표시한다. ROOT 플랫폼만 로컬 미리보기를 지원한다.

운영 개요와 지자체별 운영시간이 일반 업무 안내로 대체되면서 기존 화면 연결이 끊겼다. 공통 서버 컴포넌트에서 세션과 역할을 먼저 확인하고 ROOT에게 기존 화면과 메뉴를 연결한다. 실제 데이터 연결 전에는 준비 상태가 기본이다. 격리된 로컬 미리보기에서만 기존 시연 데이터를 사용한다.

| 기존 검사 항목 | 현재 검사 방법 |
|---|---|
| `/platform` · 308:7134 | 실제 App Router 페이지와 서버 가드를 거쳐 미리보기의 PlatformWorkspace, 화면 ID, 운영 개요 제목, 현재 장애와 도시별 헬스체크의 순서·링크를 검사한다. Chrome에서 두 카드가 같은 줄인지 확인한다. |
| `/platform/uptime` · 308:7486 | 같은 경로로 제목과 일별 장애시간 차트, 밝은 색상, SVG 막대 14개를 확인한다. |
| 나머지 23건 | 기존 집계·시계열, 필터, 메뉴, 화면 상태별 React 출력, 서킷 이벤트 검사를 유지한다. |
| 추가 검증 | 기본 화면의 가짜 수치 부재, 미인증·타 역할 차단, 기존 메뉴와 지역·기간·서비스 필터, 새로고침·뒤로가기·종료 후 재접근을 확인한다. |

페이지 최상위가 곧바로 차트 컴포넌트라는 가정은 인증을 수행하는 Screen을 먼저 호출하도록 변경했다. 인증 후 미리보기 컴포넌트와 원래의 화면 식별자 및 마크업을 함께 검사한다. 단순히 컴포넌트만 직접 렌더링하는 검사는 별도로 유지한다.

## 배포 전 확인

- 실 Gateway에서 관리자 로그인, 최초 변경, 같은 세션의 준비 전환, 지자체 격리와 세션 종료를 다시 확인한다. 준비 상태 전파는 [Tenant #199](https://github.com/MoDuTa/backend/issues/199), [Account #214](https://github.com/MoDuTa/backend/issues/214), [Gateway #215](https://github.com/MoDuTa/backend/pull/215)를 참고한다.
- [Redis #212](https://github.com/MoDuTa/backend/issues/212)와 [비밀값 #89](https://github.com/MoDuTa/backend/issues/89)에 맞춰 전용 사용자와 최소 권한, TLS 인증서, 두 Pod의 동일 키 주입을 확인한다.
- [Gateway Service](https://github.com/MoDuTa/infra/blob/bc13212a0812a4f5f0062f5267e168aa02a22f93/kubernetes/common/gateway/service.yaml#L5-L13)의 HTTP 8080 구간에서 비밀번호와 Bearer 토큰을 보호할 mTLS 또는 동등한 구성, 상대 인증 및 평문 우회 차단을 인프라·Gateway 담당자와 확인한다. 실제 적용 여부는 미확인이다.
- CloudFront에서 브라우저가 임의로 보낸 Viewer Address가 덮어써지거나 거부되는지, 원본 직접 접근 차단과 IP·로그인 ID별 요청 한도, 캐시 비활성화를 확인한다. Gateway 신뢰 조건 합의 전에는 배포 로그인 차단을 유지한다.
- Chrome 자동화는 실제 Next 서버와 모의 Gateway를 사용한다. Redis 검사는 별도 Docker 네트워크에서 실행하고 지정한 일회용 인스턴스만 사용한다.
