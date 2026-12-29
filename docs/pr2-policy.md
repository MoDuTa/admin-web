# PR 2 약관·운영 정책·이용권

백엔드 `105c9fc`의 [정책 명세](https://github.com/MoDuTa/backend/blob/105c9fc/docs/policy/Policy_API명세서.md#L464-L1341), [Gateway 명세](https://github.com/MoDuTa/backend/blob/105c9fc/docs/gateway/Gateway_API명세서.md#L247-L249), [routes.yaml](https://github.com/MoDuTa/backend/blob/105c9fc/gateway/src/main/resources/routes.yaml#L629-L650)을 정책 서비스 구현과 대조했다. 기존 업무 명령 85개 중 이 영역은 8개를 재사용했고 이용권 검토·저장 2개를 추가했다. 로그인과 세션 확인은 공통 경로를 사용한다.

## 화면과 권한

| 화면 | 주소 | 허용 역할 | 동작 |
|---|---|---|---|
| C-21 · DC-05 플랫폼 약관 | `/national/terms` | CENTRAL_MASTER, CENTRAL_GENERAL | 목록·상세. 대표만 최초 등록, 예약 등록·추가·교체·취소 |
| L-32 · DL-13 운영 정책 | `/seoul/policies` | TENANT_MASTER, TENANT_GENERAL | 소속 지자체의 원문, 과금·환불, 도난·분실 기준, 월별 운영시간·휴무, 예약 변경 |
| L-33 · DL-14·26 이용권 상품 | `/seoul/policies?view=products` | TENANT_MASTER, TENANT_GENERAL | 시행 버전의 상품 집계·가격·시간, 버전별 구성, 상품 추가·변경·판매 중지 및 예약 관리 |

`/seoul`은 기존 지자체 업무 경로다. 실제 관할은 Gateway가 인증 정보에서 정한다. 브라우저에서 대상 지자체 번호를 받지 않고 정책 서비스로 `X-Tenant-ID`를 보내지 않는다. ROOT, ACCOUNT_OPERATOR, BILLING_OPERATOR는 이 영역에 접근할 수 없다. 지자체별 약관에 해당하는 원문은 LOCAL 버전의 `body`다. 별도 지자체 약관 API는 확인되지 않았다.

## 명령 대조

브라우저는 `POST /internal/admin/run`을 사용하고 Next 서버는 아래 외부 경로를 호출한다. 목록과 상세는 검토와 저장에서 사용하는 기준 버전의 출처다.

| API | 명령 | 외부 요청 | 구현 근거 |
|---|---|---|---|
| POL-06 | termsList | GET `/api/central/policy/terms-versions` | [DocumentController](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/api/document/DocumentController.java#L52-L106), RT-GWY-78 |
| POL-07 | termsDetail | GET `/api/central/policy/terms-versions/{versionId}` | 같은 Controller의 `{id}` 경로, RT-GWY-78 |
| POL-08 | termsReview | POST `/api/central/policy/terms-change-reviews` | 같은 Controller, RT-GWY-79 |
| POL-09 | termsSave | POST `/api/central/policy/terms-changes` | 같은 Controller, RT-GWY-79 |
| POL-10 | policyList | GET `/api/admin/policy/policy-versions` | [OperatingQueryController](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/api/operatingquery/OperatingQueryController.java#L29-L53), RT-GWY-77 |
| POL-11 | policyDetail | GET `/api/admin/policy/policy-versions/{versionId}` | 같은 Controller, RT-GWY-77 |
| POL-12 | policyReview | POST `/api/admin/policy/policy-change-reviews` | [OperatingChangeController](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/api/operating/OperatingChangeController.java#L18-L38), RT-GWY-77 |
| POL-13 | policySave | POST `/api/admin/policy/policy-changes` | 같은 Controller, RT-GWY-77 |
| POL-14 | productReview | POST `/api/admin/policy/product-change-reviews` | [ProductChangeController](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/api/operating/ProductChangeController.java#L18-L38), RT-GWY-77 |
| POL-15 | productSave | POST `/api/admin/policy/product-changes` | 같은 Controller, RT-GWY-77 |

## 처리 기준

- 목록은 `status`(ACTIVE·PLANNED·PAST·CANCELLED), `size`(1~100, 화면은 10), `cursor`만 사용한다. 서버의 시행 시각 내림차순과 `page.nextCursor`를 유지한다. 별도 키워드 검색과 정렬 조건은 제공되지 않는다. 상세 요청의 버전 번호와 예약 번호는 소문자 UUIDv7이다.
- [TermsChanges](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/terms/TermsChanges.java#L67-L139) 기준으로 최초 약관만 `baseVersionId`와 `baseChangeNo`를 null로 전송한다. 그 외에는 현재 시행 버전의 `versionId`와 상세 응답의 `lastChangeNo`를 사용한다. 예약 추가·교체·취소에는 `targetReservationId`가 필요하다. 약관 추가는 원래 원문 뒤에 입력 내용을 덧붙인다.
- 예약은 `effectiveAt`을 한국 시간으로 보내며 `changeKind`는 GENERAL 또는 ADVERSE다. 운영 준비 중인 지자체의 즉시 시행에는 두 필드를 보내지 않는다. 고지 기간과 정책 저장 가능 여부는 서버가 판정한다. 날짜가 같은 예약에 추가할 때 기존 시각의 초와 소수점 이하를 유지한다.
- [OperatingChange](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/operating/OperatingChange.java#L55-L209)에 따라 `directChangeItems`, `directChangeMonths`, `rule`을 구성한다. 기본 정책 조회에서는 과금 단위·요금·유예시간이 모두 null일 수 있으나 변경할 때는 모두 입력한다. 요금 상한 0원과 미설정, 휴무와 24시간 운영을 구분한다. 야간 운영 및 종료 시각 24:00을 허용한다.
- [ProductChanges](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/operating/ProductChanges.java#L13-L87)에 따라 `products`에 기존 상품을 포함한 전체 구성을 보낸다. 코드는 최대 40자, 이름은 최대 100자, 종류는 영문 대문자로 시작하는 64자 이내 업무 코드다. 가격은 0원 이상, 이용 분·유효 일수는 1 이상이다. 기존 상품은 STOPPED로 전환한다. 판매 중지와 가격 변경을 함께 제출할 수 없다. 즉시 시행은 현재 시행 버전과 비교한다. 예약은 교체 대상의 변경 후 가격을 초기 입력값으로만 사용한다. POL-14가 교체 대상을 제외하고 선행 예약을 반영해 시행 직전 구성을 판정한다. 목록만으로 이 구성을 확정할 수 없어 신규 예약·추가·교체는 웹에서 현재가나 예약가로 선차단하지 않는다. 예를 들어 현재 1,000원, 교체할 인상 예약이 1,500원이라면 다른 선행 변경이 없을 때 1,000원으로 중지한다. 판매 여부, 환불 기준과 선후 예약 간 충돌은 [OperatingSchedule](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/operating/OperatingSchedule.java#L127-L213)의 검토 결과를 따른다.
- 검토 응답이 HTTP 200이어도 `isSavable`, `conflicts`, `results`와 확인 대상 예약을 검사한다. `needsConfirmation`인 예약은 원문을 대조해 `followUps`로 다시 검토한다. [약관 재검토](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/terms/TermsChanges.java#L196-L220)에서 이미 답한 예약은 `needsConfirmation=false`가 된다. 고지 기간 부족 등 다른 충돌이 남아 있으면 입력한 원문·요약·시행 시각·변경 구분을 편집할 수 있게 유지한다. 다른 예약의 추가 확인도 함께 처리한다. 약관·운영 정책 모두 직접 변경 입력이 바뀌면 `followUps`를 비워 검토 대상을 다시 받는다. 이전 초안은 같은 편집 창의 예약 번호별로 보관한다. 최신 결과에 남은 확인 대상과 이미 답한 대상만 전송한다. 제외된 입력은 비활성화하고 다시 포함되면 내용을 복원해 사용자의 확인을 다시 받는다. `FOLLOW_UP_UNCONFIRMED`·`NOTICE_PERIOD_SHORT`가 남거나 검토 대상과 전송 목록이 어긋나면 저장하지 않는다. 검토 초기화나 창 닫기 시 후속 입력을 지운다.
- 저장은 검토한 본문을 그대로 사용하고 저장 요청에만 UUIDv7 `Idempotency-Key`를 붙인다. 동일 검토 결과의 저장 재시도는 처음 생성한 키를 유지한다. 응답의 문서·지자체·시행 방식과 예약별 처리 결과를 검토 결과에 일대일로 대조한다. 신규 등록은 검토 때 예약 번호가 없어도 된다. 저장할 때 예정 건에만 새 번호가 붙고 즉시 시행의 서버 시각은 달라질 수 있다. 기존 건은 예약 번호, 처리 결과, 시행 시각, 이전 버전을 대조하고 유지·취소·재계산은 버전 번호도 그대로여야 한다.
- [약관 변경](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/terms/TermsChanges.java#L132-L147)과 [지자체 정책·상품 변경](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/operating/OperatingChanges.java#L181-L214)은 `KEPT`에 변경 번호를 부여하지 않는다. 지자체의 교체는 두 단계, 나머지 변경은 한 단계 진행한다. 배열 순서와 무관하게 변경 번호와 마지막 순서를 확인한다. 결과가 누락·중복되거나 다른 예약이 섞이면 성공 표시를 보류하고 목록과 상세에서 반영 여부를 확인하도록 안내한다.
- 입력 오류 400, 관할·권한 거절 403, 버전 없음 404, 기준 변경·예약 충돌·저장 불가 409, 지자체 상태 확인 실패 503을 성공으로 처리하지 않는다. `POL_BASE_CHANGED`가 발생하면 창을 닫고 최신 버전을 다시 조회해야 한다. 저장 후 목록을 갱신하고 이용권 화면은 현재 상품 구성도 다시 조회한다.

## 저장 내용 확인

- [운영 정책·이용권 검토와 저장](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/operating/OperatingChanges.java#L256-L283)에서는 각 예약의 `body`와 `summary`를 공백과 줄바꿈까지 대조한다. `rule`은 과금 단위, 단위 요금, 유예시간, 상한, 도난·분실 시간, 환불 기한과 종류를 비교한다. 월별 운영시간은 [명세 1.3](https://github.com/MoDuTa/backend/blob/105c9fc/docs/policy/Policy_API명세서.md#L100-L131)에 따라 월 오름차순으로 휴무와 시작·종료 시각을 확인한다.
- `products`는 `productCode`로 연결한다. 순서만 바뀐 경우는 허용한다. 이름·종류·가격·이용 분·유효 일수·판매 상태가 다르거나 상품이 누락·추가·중복되면 확인을 보류한다. 숫자 문자열을 숫자로 바꾸지 않는다.
- [POL-08·09](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/terms/TermsChanges.java#L295-L317)는 약관 원문과 요약을 생략한다. 예약 처리 결과를 확인한 뒤 저장된 각 `versionId`로 [POL-07 관리자 상세](https://github.com/MoDuTa/backend/blob/105c9fc/services/policy/src/main/java/com/moduta/policy/application/document/ReadDocument.java#L35-L44)를 조회한다. 버전·예약 번호와 함께 검토 요청의 전체 원문·요약을 대조한다. 추가는 기존 원문을 포함하고 취소는 원래 버전과 비교한다. 후속 예약의 요약을 생략하면 기존 요약을 사용한다.
- 저장 확인에 실패하면 이미 반영됐을 가능성을 안내한다. 약관 상세 확인 단계에서 실패한 경우 **약관 상세 다시 확인**으로 조회만 반복한다. 불일치가 계속되면 창을 닫고 목록의 **조회**와 버전 상세에서 확인한다. 자동으로 저장을 재전송하지 않는다.

## 미지원 및 확인 항목

| 항목 | 확인 결과 |
|---|---|
| 판매 예정 상품 집계 | 상품 상태는 SELLING·STOPPED 두 가지이며 미래의 판매 예정 수를 제공하는 관리자 API가 없다. 해당 영역의 ‘예약별 확인’에서 PLANNED 목록을 조회하고 버전별 전체 구성을 확인한다. 공개 판매 상품 API를 관리자 조회에 사용하지 않는다. |
| 상품 종류·고지 기간 | [명세 7장](https://github.com/MoDuTa/backend/blob/105c9fc/docs/policy/Policy_API명세서.md#L2280-L2282)의 종류 코드 목록 및 최소 고지 기간은 협의 대상이다. 현재 구현에 맞춰 코드 형식을 검증하고 기간은 서버가 검토한다. |
| POL-21·22 이관 정책 비교·확정 | 명세와 RT-GWY-77에는 있으나 정책 서비스에 `/admin/policy/imports/latest`, `/admin/policy/import-confirmations`의 Controller가 없어 연동 준비 상태로 안내한다. |

## 검증

Node.js 22에서 `node --test scripts/tests/policy.test.cjs` 30건 통과. 신규 8건은 금액과 상품 구성, 운영 규칙, 월별 운영시간, 원문·요약, 약관 상세 재조회, 즉시·예약 시행을 검증했다. 기존 6건은 인상 예약 교체와 판매 중지, 선행 예약, 신규·교체 구분 및 후속 초안 선별과 충돌을 검사했다. 권한·관할, 경로와 멱등 키, 버전 상태·커서·기준 번호, 요금·환불·월별 운영시간, 상품 유효성, 예약 시각과 후속 확인을 검사했다. 기존 저장 응답 검사 4건은 신규·기존 예약의 대응, 누락·중복·순서 변경, 취소·유지·재계산의 버전 보존, 즉시 시행과 후속 예약 시각을 검증한다. 담당 파일 ESLint와 TypeScript 검사도 통과했다. 단위 검사는 외부 Gateway나 정책 서비스에 요청하지 않는다.

실제 Chrome과 모의 Gateway로 단일 서버와 공유 Redis 두 서버에서 상품 가격과 약관 요약이 달라지면 완료 안내가 나오지 않는 것을 확인했다. 약관 상세 재확인은 저장 요청을 반복하지 않으며, 예약 교체 가격 판정과 후속 예약 초안 복원도 통과했다. 정책 30건은 [전체 단위 검사 201건](admin-web-progress.md#pr-2-로컬-검사)에 포함된다. 실제 Gateway·Policy 통합은 미검증이다.
