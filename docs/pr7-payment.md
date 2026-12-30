# 지자체 거래 내역 · 결제와 환불

[이슈 #29](https://github.com/MoDuTa/admin-web/issues/29) · [WBS 3.2.5.3.1](https://docs.google.com/spreadsheets/d/1yUGJnFqO4EH9ueCh_frofyI9596Es-UPathFRgeWup4/edit?gid=822044532#gid=822044532&range=B226:C226) · [L-14 화면설계서](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=1206-15003) · [역할별 화면](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11996)

관리자 웹 [653272a](https://github.com/MoDuTa/admin-web/commit/653272a29f31bbefecedf7c59e0a455d46e83454)에서 시작했다. [백엔드 #430](https://github.com/MoDuTa/backend/issues/430)과 [병합 PR #438](https://github.com/MoDuTa/backend/pull/438), [Payment API·기능명세·ERD](https://github.com/MoDuTa/backend/tree/6718a6ed201266ffab1f2ef322d7d9dd567f2649/docs/payment), [서비스 코드](https://github.com/MoDuTa/backend/tree/6718a6ed201266ffab1f2ef322d7d9dd567f2649/services/payment/src/main/java/com/moduta/payment) 및 통합 테스트 소스를 대조했다. [후속 변경](https://github.com/MoDuTa/backend/compare/6718a6ed201266ffab1f2ef322d7d9dd567f2649...a9fa8e8c53c53684b619fe7b6eeb8ecc17d9a5ec)에서도 관리자 조회 계약은 같다.

## 화면과 권한

기존 `/seoul/transactions`에서 **거래 내역**을 연다. 첫 화면은 최근 7일 결제 내역이다. L-14의 결제·환불 탭과 쪽당 10건을 적용했다. 거래를 선택하면 목록에서 받은 항목으로 상세 대화상자를 연다. 전체 번호와 정밀한 시각을 확인하고 거래 번호를 복사할 수 있다. 결제 상세의 **회원 번호 복사**는 전체 `userId`만 복사한다. 다른 거래를 열면 이전 복사 안내가 사라진다. 복사가 제한된 브라우저에서는 번호를 직접 선택한다. 대화상자를 닫으면 선택한 행으로 돌아간다.

| 탭 | 업무 명령 | Gateway 요청 | 조회 기준 |
|---|---|---|---|
| 결제 내역 | `paymentList` | `GET /api/admin/payment/payments` (API-PAY-04) | 생성 시각 최신순. 결제 상태와 원 업무 종류로 필터링 |
| 환불 내역 | `refundList` | `GET /api/admin/payment/refunds` (API-PAY-05) | 접수 시각 최신순. 원 결제 번호·항목 번호 제공 |

- 일반 세션의 `TENANT_MASTER`와 `TENANT_GENERAL`만 두 조회를 사용한다. `CENTRAL_MASTER`, `CENTRAL_GENERAL`, `ROOT`, `ACCOUNT_OPERATOR`, `BILLING_OPERATOR`에는 메뉴와 업무 명령을 열지 않는다. 직접 접근 시 기존 역할별 시작 화면으로 이동한다.
- 브라우저는 `POST /internal/admin/run`으로 요청한다. BFF가 역할과 허용 필드를 검사하고 기존 Gateway 클라이언트가 `/api`를 한 번 붙인다. [RT-GWY-25](https://github.com/MoDuTa/backend/blob/6718a6ed201266ffab1f2ef322d7d9dd567f2649/gateway/src/main/resources/routes.yaml#L201-L207)는 중앙 서비스다. `tenantId` 쿼리나 지역 라우팅용 `X-Tenant-ID`를 보내지 않는다. Gateway가 확인한 `X-User-Tenant-ID`를 Payment의 `AdminPaymentController`와 두 조회 저장소가 사용한다.
- 기존 115개 명령에 조회 2개를 추가해 총 117개다. 고유 메서드·경로 조합은 113개에서 115개로 늘었다. 대표는 60개에서 62개, 담당자는 41개에서 43개가 됐다. 나머지 역할의 명령 수는 같다.

## 기간과 페이지

- `from`과 `to`는 한국 날짜 `YYYY-MM-DD`로 둘 다 필수다. [QueryPeriod.ofDates](https://github.com/MoDuTa/backend/blob/6718a6ed201266ffab1f2ef322d7d9dd567f2649/services/payment/src/main/java/com/moduta/payment/domain/QueryPeriod.java#L30-L37)와 같이 시작일은 종료일에서 12개월을 뺀 날짜의 다음 날부터 허용한다. 2028-02-29까지 조회한다면 2027-03-01이 최초 허용일이다. 종료일 다음 날 0시는 제외한다.
- 오늘, 최근 7일, 최근 30일은 오늘을 포함한다. 이번 달은 1일부터 오늘까지다. 탭을 바꾸면 기간을 유지하고 상세·커서·결제 필터를 비운다. 조건을 편집하면 기존 결과를 숨기고 조회 시 첫 쪽부터 시작한다. 초기화하면 최근 7일로 돌아간다.
- 컨트롤러 기본 `size`는 20이고 허용 범위는 1~100이다. 화면은 `size=10`을 명시한다. 첫 요청은 `cursor`를 생략하고 같은 조건의 `page.nextCursor`만 다음 요청에 보낸다. 마지막은 null이다. 이전 쪽은 사용한 커서 이력으로 조회한다.
- `ListTenantPayments`와 `ListTenantRefunds`는 소속과 조건을 커서에 대조한다. 서버의 생성·접수 시각 및 동률 식별자 내림차순을 유지한다. 공통 조회 훅의 요청 키와 취소 처리를 이용해 지연된 응답을 제외한다. 세션·역할·소속 변경 시 화면 상태를 새로 만들며 거래를 브라우저 저장소에 보관하지 않는다.

## 응답과 오류

- 결제 상태는 `PENDING`, `APPROVING`, `SUCCEEDED`, `FAILED`, `CANCELED`, `EXPIRED`다. 이용권 구매(`PASS_PURCHASE`)는 이용권 1개, 미납 결제(`ARREARS_PAYMENT`)는 미납 항목 1개 이상이다. 결제 대기·승인 중이면 종료 시각은 null이다.
- 환불은 `PROCESSING`, `COMPLETED`, `FAILED`다. 완료 상태에만 완료 시각이 있다. 환불 쿼리는 날짜·커서·크기만 받는다. 원 결제 번호가 같은 서로 다른 환불을 구분한다.
- 금액과 카드 결제·취소액은 원, 마일리지 사용·복구액은 P로 표시한다. 각 금액은 JSON 정수다. 총액은 양수이고 카드와 마일리지의 합과 같아야 한다. 모의 거래는 응답의 `isMock`으로 표시한다. 현재 계약상 카드분이 양수이면 모의 거래다. 승인 성공과 모의 여부는 별도다.
- HTTP 200, 필수 필드, 정수 범위, 상태, KST 시각, 중복·순서, 요청 조건, `page.size`와 `page.nextCursor`를 검사한다. 계약 필드만 전달한다. 비정상 응답은 `ADMIN_RESPONSE`로 처리하고 빈 배열만 조회 결과 없음으로 안내한다.
- `PAY_PERIOD_INVALID`는 기간을, `PAY_INVALID_INPUT`은 조건을 확인하도록 안내한다. `PAY_CURSOR_INVALID`이면 **처음으로**를 눌러 커서 없이 다시 조회한다. 결제·환불 조회에서 [503 `PAY_SERVICE_UNAVAILABLE`](https://github.com/MoDuTa/backend/blob/cfc039a28b374fecf80bc7b81eeb90d778a79791/docs/payment/Payment_API명세서.md#L1506)을 받으면 일시 장애를 알린다. 자동으로 재요청하지 않고 사용자가 **다시 시도**를 누르면 같은 조건으로 조회한다. 오류 원문을 노출하지 않는다. 권한 거절과 일시 장애 시 이전 행을 표시하지 않는다. 세션 종료, 만료 시 갱신과 준비 대기는 기존 공통 처리를 따른다.

## 로컬 검증

| 구분 | 결과 |
|---|---|
| 실행 환경 | Node.js 22, `npm ci`, ESLint, TypeScript, Next.js 프로덕션 빌드 통과 |
| 자동화 | 단위 479건, 인증 19건, 플랫폼 30건, 작업 공간 30건, CI 정책 33건으로 총 591건 통과 |
| 단위 중 재실행 | Payment·Gateway 40건, 마일리지 44건, 지자체·예약·정책·업무 84건, 지도 22건. 장애 안내와 기존 오류 처리에 대한 회귀 검사 2건은 단위 검사에 포함한다. |
| Chrome·모의 Gateway | 단일 Next 서버 113항목, 공유 Redis와 Next 서버 두 대 116항목 통과. 각 구성에 거래 내역 12항목 포함 |
| 기타 | 격리 Redis 7.2 통합 14항목, 지도 런타임 설정, `PREPARE_ECR=false`로 linux/amd64 이미지 빌드·비루트 standalone·HTTP 200·OCI 무결성 확인 |

`npm run test:browser`에서 거래 내역을 함께 검증한다. 실제 Chrome에서 1440px·390px, 두 지자체 테스트 계정(007·008) 전환, 접근 차단, 조회 지연·재시도와 상세 키보드 조작을 확인했다. 테스트용 클립보드로 40자 회원 번호 전체 복사, 거절 안내와 다른 상세를 열 때의 상태 초기화를 확인했다. 두 탭에서 Payment 일시 장애와 수동 재시도 후 목록 복구도 확인했다. 캡처는 `PR7_CAPTURE_DIR`에 저장소 밖의 기존 디렉터리를 지정한다.

## 남은 연동과 협의

실제 Gateway·Payment와 지자체 테스트 계정을 함께 사용할 수 있는 로컬 환경은 확인되지 않았다. 실제 소속별 조회와 커서 연속성, 상태별 직렬화는 통합 검증이 남아 있다.

[F-PAY-04](https://github.com/MoDuTa/backend/blob/cfc039a28b374fecf80bc7b81eeb90d778a79791/docs/payment/Payment_기능명세서.md#L504)에 따라 결제 내역에는 회원 번호만 표시한다. 가린 이름 조회는 미납 현황(F-BIL-09) 개발 범위다. [API-BIL-11](https://github.com/MoDuTa/backend/pull/519)에서 `userId`로 조회한 이용자 확인값을 API-ACC-42에 전달한다. 해당 지자체에 이용권 구매와 미납 이력이 모두 없으면 이름을 확인할 수 없다.

전체 건수·합계는 제공되지 않아 표시하지 않는다. 대여·반납 내역, 미납 조회·징수, 결제·취소·환불 처리, PG 설정, 통계·정산과 [마일리지 이관 집계 #28](https://github.com/MoDuTa/admin-web/issues/28)은 별도 범위다.
