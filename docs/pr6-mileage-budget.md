# 행안부 마일리지 지급 기준과 예산 관리

[이슈 #26](https://github.com/MoDuTa/admin-web/issues/26) · [WBS 3.2.3.3.3](https://docs.google.com/spreadsheets/d/1yUGJnFqO4EH9ueCh_frofyI9596Es-UPathFRgeWup4/edit?gid=822044532) · [지급 기준](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10244) · [예산](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10358) · [화면설계서 C-05](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=1206-13318) · [C-06](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=1206-13475)

관리자 웹 [75aec8d](https://github.com/MoDuTa/admin-web/tree/75aec8d957d197680ace2899b5925611e7814089)에 추가했다. 백엔드 기준은 [`8cb0b91c30a010108da94164d44f3de5ad039667`](https://github.com/MoDuTa/backend/tree/8cb0b91c30a010108da94164d44f3de5ad039667)다. [기능·API·ERD](https://github.com/MoDuTa/backend/tree/8cb0b91c30a010108da94164d44f3de5ad039667/docs/mileage), [Gateway 명세](https://github.com/MoDuTa/backend/tree/8cb0b91c30a010108da94164d44f3de5ad039667/docs/gateway)와 [라우팅](https://github.com/MoDuTa/backend/blob/8cb0b91c30a010108da94164d44f3de5ad039667/gateway/src/main/resources/routes.yaml), [서비스 구현](https://github.com/MoDuTa/backend/tree/8cb0b91c30a010108da94164d44f3de5ad039667/services/mileage/src/main/java/com/moduta/mileage)과 [통합 테스트 소스](https://github.com/MoDuTa/backend/tree/8cb0b91c30a010108da94164d44f3de5ad039667/services/mileage/src/test/java/com/moduta/mileage)를 대조했다.

## 경로와 권한

브라우저는 `POST /internal/admin/run`을 사용한다. BFF는 정상 세션, 역할, 명령별 필드와 입력을 검사한다. Gateway에는 표의 경로 앞에 `/api`를 한 번 붙인다. 중앙 서비스 경로에 지자체 라우팅 헤더를 추가하지 않는다. 5개 모두 HTTP 200과 요청에 맞는 응답을 확인한다. 영수증 발급이나 임의의 멱등 키를 추가하지 않는다.

| API | 명령 | 서비스 메서드와 경로 | 요청과 확인 기준 |
|---|---|---|---|
| MIL-01 | `mileageRules` | GET `/central/mileage/rules` | `size`, `cursor`로 현재 기준과 이력, 다음 커서를 받는다. |
| MIL-02 | `mileageRulesSave` | PUT `/central/mileage/rules` | 다섯 수치, `changeReason`과 `expectedRuleId`를 보낸다. 새 번호와 수치·사유를 확인한다. |
| MIL-03 | `mileageBudgets` | GET `/central/mileage/budgets` | `fromMonth`, `toMonth`, 선택한 `tenantId`로 연간·월간·지자체 행을 조회한다. |
| MIL-04 | `mileageBudgetAdjust` | PUT `/central/mileage/budgets` | `tenantId`, `targetMonth`, `allocated`, `expectedAllocated`, `changeReason`. 대상과 최종 금액, 배정 유형과 적립 상태를 확인한다. |
| MIL-05 | `mileageAnnualSave` | PUT `/central/mileage/annual-budgets` | `fiscalYear`, `totalBudget`, `expectedTotalBudget`, `changeReason`. 연도와 금액, 등록·변경 구분과 배정 시작 여부를 확인한다. |

RT-GWY-31에 따라 `CENTRAL_MASTER`와 `CENTRAL_GENERAL`이 두 화면을 조회한다. RT-GWY-32의 변경 3건은 대표 관리자만 실행한다. `TENANT_MASTER`, `TENANT_GENERAL`, `ROOT`, `ACCOUNT_OPERATOR`, `BILLING_OPERATOR`는 메뉴, 직접 진입과 업무 요청 모두 제한한다. 기존 역할별 명령에 영향을 주지 않는다. 기존 110개 명령·108개 고유 메서드와 경로 조합이 각각 115개·113개가 된다.

## 지급 기준과 이력

`/national/mileage-rules`에서 F-MIL-01의 현재 기준과 `rule_seq` 내림차순 이력을 본다. `CentralPayoutRuleController`와 `GetPayoutRules` 기준으로 한 쪽은 기본 20개, 최대 50개다. 첫 쪽에 현재 기준이 포함되므로 추가 행을 만들지 않는다. 다음 쪽은 응답의 커서를 그대로 사용하고 이전 쪽은 방문한 커서로 되돌아간다. 변경자 정보는 저장소에 있으나 응답 DTO에는 없어 표시하지 않는다.

- `1 ≤ minPayout ≤ maxPayout ≤ rideLimit ≤ dailyLimit ≤ monthlyLimit ≤ 2,147,483,647`을 정수로 검사한다. 단위는 P다. 변경 사유는 각 저장에서 선택 사항이며 최대 300자다.
- 수치가 같으면 중복 이력 생성을 막는다. 다른 경우 검토한 번호를 보내고 `UpdatePayoutRule`이 잠금 후 현재 번호를 대조한다. 저장된 시각부터 이후 대상 판정(F-MIL-05)과 적립(F-MIL-06)에 적용한다. 기존 내역은 그대로 유지된다. 목업의 지급 단계나 임의 적용일은 전송하지 않는다.

## 집계와 상태 해석

`/national/budget`의 초기 범위는 한국 시각 기준 당월이다. 회계연도를 바꾸면 해당 연도 1~12월을 선택한다. 같은 해의 시작·종료 월을 포함해 조회한다. 중앙 지자체 목록 `tenantList`의 커서를 따라 이름과 운영 상태를 얻는다. 상세 API를 지자체마다 호출하지 않는다. 지자체 번호는 앞자리 0을 보존한다. Mileage의 세 자리 형식 검사에 기존 Tenant 유효 범위 001~999를 함께 적용한다.

| 범위 | 화면에서 읽는 값 |
|---|---|
| 연간 전국 | `annual.remainingBudget`은 총예산 − 연간 지급 총액 + 적립분 소멸 총액이다. 일부 조회 월로 추산하지 않는다. `unallocatedRemaining`은 올해 남은 예산에서 당월 배정 잔액과 아직 저장되지 않은 계획액을 제외한 값이다. null은 미제공이다. |
| 월별 전국 | `GetBudgetOverview`가 지자체 필터 적용 전 집계한 `months`의 전국 한도·배정·지급·사용·잠재 지급액을 표시한다. 잠재액은 별도다. |
| 월별 지자체 | `tenants`에만 필터를 적용한다. 15행 단위 화면 이동에 서버 커서나 크기를 전송하지 않는다. 사용 총액은 환불로 음수가 될 수 있다. |
| 소진율 | 지급 총액 ÷ 배정 예산 × 100을 소수 첫째 자리로 반올림한 서버 `exhaustionRate`를 표시한다. 0.0%와 계산할 수 없는 — 를 구분한다. |

예산은 Java long 범위의 10진수 문자열이다. 금액 비교·증감과 표시에서만 BigInt를 사용하고 JSON에는 문자열을 넣는다. 미등록 null과 등록된 `"0"`을 구분한다. 전국 이관 미사용 잔액(`migratedUnusedTotal`)과 원 지자체별 이관·소멸 누계(`migrationTotals`)는 [후속 이슈 #28](https://github.com/MoDuTa/admin-web/issues/28)의 범위로, 이번 화면에 포함하지 않았다.

### 미배정 잔액 부족

[백엔드 예산 계산](https://github.com/MoDuTa/backend/blob/0b7cd5ea10086d7f02bfea78606ac91c73171d4e/services/mileage/src/main/java/com/moduta/mileage/domain/budget/BudgetLedgerRepositoryImpl.java#L60-L79)은 미배정 잔액을 계산할 때 0을 하한으로 두지 않는다. 개별 월의 지급액이 배정액 이하여도 연간 잔액과 당월 미집행액 간의 차이는 별도 값이다. 월 계획 수립 뒤 이전 월 지급이 반영되면 차이가 줄어들 수 있다. 실제 월 경계에서 음수가 발생하는지는 통합 검증이 필요하다.

- MIL-03·05의 `unallocatedRemaining`은 부호 있는 long 정수 문자열 또는 null이고 MIL-04는 null을 허용하지 않는다. 음수이면 `-200,000P`처럼 표시하고 부족 안내를 함께 보여 준다. 재조회에서 정상으로 돌아오면 경고를 지운다. 기존 `usedTotal` 외의 다른 금액과 입력·기대 금액의 음수 제한은 유지한다.
- 미배정 잔액이 -200,000P라면 지자체 배정액을 최소 200,000P 줄이되 이미 지급한 금액 이상으로 유지하거나, 연간 총예산을 최소 200,000P 늘릴 수 있다. MIL-04의 증감액 상한과 MIL-05의 변경 후 잔액 조건을 적용하며 최종 판단은 서버가 한다.

## 변경과 재확인

저장 거절 또는 응답 유실 후 MIL-03을 다시 호출한다. **다시 조회**는 같은 회계연도·대상 연월·지자체의 최신 잔액·총예산·배정액·지급액만 갱신한다. 최초 요청의 `expectedAllocated` 또는 `expectedTotalBudget`과 요청 금액은 보존한다. 조회 중이거나 실패하면 지난 금액을 최신값으로 표시하지 않는다. 조회 실패 시 재시도할 수 있고, 지연된 이전 응답은 반영하지 않는다.

**다시 검토**는 입력한 금액과 사유를 유지하고 최신 기준으로 증감액, 지급 하한과 미배정 한도를 다시 계산한다. 자동 배정 저장 대기, 대상 불일치, 변경 기간 경과나 운영 종료 시 재검토로 넘어가지 않는다. 검토 후 별도로 저장을 선택해야 요청한다.

- `AdjustTenantMonthBudget`은 KST 당월에 한해 최종 배정 금액을 저장한다. 입력값이 지급액과 같거나 증액분이 미배정 잔액과 같으면 허용한다. 최초 배정은 기대값 null이다. 월 계획이 있고 지자체 행이 없는 신규 대상도 선택 조회 후 최초 배정할 수 있다. 계획액만 있고 저장되지 않은 지자체는 기다린다. 운영 종료 시 재제출을 차단한다.
- 배정 후 `NORMAL`과 `EXHAUSTED` 모두 저장 성공일 수 있다. 잔액이 최소 지급액 미만이면 적립이 중단되고 증액으로 재개될 수 있다. 사용·결제 가능 여부나 대여소 재판정 완료 여부는 추정하지 않는다.
- `UpsertAnnualBudget`은 올해 이후의 정수 연도(구현상 2000~2999)를 받는다. 신규 등록은 기대값 null이다. 기존 월 배정은 유지되고 이후 배정부터 반영된다. 올해 미등록으로 건너뛴 `NO_BUDGET` 계획은 등록과 함께 `PLANNED`로 전환될 수 있다. `isAllocationStarted`는 시작 신호다. F-MIL-10의 `RunMonthlyBudgetAllocation`과 `SavePlannedTenantBudgets`는 계획 수립과 지자체별 저장을 나눠 처리한다. 새로고침으로 반영 결과를 확인한다.
- 저장 중 중복 클릭을 막는다. 버전·금액 충돌은 원래 입력을 유지하고 최신 조회 결과를 보여 준다. 새 기준은 사용자가 다시 검토할 때만 채택한다. 응답 유실·시간 초과·성공 응답 불일치 시 자동 재제출하지 않는다. MIL-02는 MIL-01의 현재 기준과 이력, MIL-04·05는 MIL-03의 대상 금액을 다시 확인한다. 같은 금액을 저장한 주체나 중간 변경 후 원상 복귀는 금액 비교로 판별할 수 없다.
- 같은 탭과 로그인에서 재진입할 수 있도록 요청 전 기준 번호 또는 기대 금액, 대상과 요청 수치를 세션 저장소에 기록한다. 변경 사유 원문은 기록하지 않는다. 저장소 사용이 제한된 브라우저에서는 현재 화면에서만 복구할 수 있다. 로그아웃·계정 전환 시 해당 세션의 기록을 지운다. 저장 응답을 확인한 뒤 재조회만 실패하면 성공 안내를 유지하고 조회를 재시도한다.

| HTTP | Mileage 오류 | 대응 |
|---|---|---|
| 400 | `MIL_INVALID_REQUEST`, `MIL_RULE_RANGE_INVALID`, `MIL_PERIOD_INVALID`, `MIL_BUDGET_AMOUNT_INVALID`, `MIL_TARGET_MONTH_INVALID`, `MIL_FISCAL_YEAR_INVALID` | 조회 조건과 저장값을 구분해 안내하고 월·연도 경계를 재확인한다. |
| 403 | `MIL_FORBIDDEN` | 해당 조회·변경을 거절한다. 세션 오류는 기존 공통 처리를 따른다. |
| 409 | `MIL_RULE_CHANGED`, `MIL_BUDGET_CHANGED` | 현재 기준이나 예산을 재조회한 뒤 다시 검토한다. |
| 409 | `MIL_TENANT_ENDED`, `MIL_BUDGET_NOT_READY` | 종료와 준비 중을 구분한다. 준비 중은 상태 사본 누락, 총예산·월 계획 미생성, 계획 저장 대기를 포함한다. |
| 409 | `MIL_BUDGET_BELOW_PAID`, `MIL_UNALLOCATED_EXCEEDED` | 지급액 하한과 미배정 잔액을 다시 확인한다. 메시지에서 금액을 추출하지 않는다. |

## 로컬 검증 결과

| 검사 | 결과 |
|---|---|
| 설치·정적 검사·빌드 | Node 22, `npm ci`, ESLint, `tsc --noEmit`, Next.js 프로덕션 빌드 통과. 기존 잠금 파일을 유지했고 설치 경고는 보통 5건·높음 1건·심각 1건이다. |
| 단위·회귀·정책 | 단위 456건(기존 410건, 지급 기준 12건·예산 32건·Gateway 및 BFF 2건 추가), 인증 19건, 플랫폼 30건, 작업 공간 30건, CI 정책 33건으로 총 568건 통과 |
| 단위 중 별도 재실행 | 마일리지 44건(기존 33건과 리뷰 회귀 11건), 지자체·예약·정책·Gateway·업무 101건, 지도 22건은 위 단위 집계에 이미 포함된다. |
| 실제 Chrome + 모의 Gateway | 단일 Next 서버 101항목, 공유 Redis와 Next 서버 2대 104항목 통과. 각 구성에서 마일리지 14항목을 포함한다. |
| Redis·컨테이너 | 격리 Redis 7.2 통합 14항목, `PREPARE_ECR=false`로 linux/amd64 이미지·비루트 standalone·HTTP 200·OCI 검사 통과 |
| 지도·화면 | 기존 지도 런타임 설정 유무에 따라 `/internal/map-config`의 200과 no-store 확인. 지도 회귀는 로컬 SDK 모의 환경에서 실행했다. 1440·1280·390px, 대화상자 키보드·포커스·스크롤, 기존 화면과 409 후 1,200,000P → 200,000P 재조회, -200,000P 전환과 복구를 확인했다. |

`npm run test:browser`에서 마일리지 검사를 함께 실행한다. 캡처를 저장하려면 `PR6_CAPTURE_DIR`에 미리 만든 저장소 외부 디렉터리의 절대 경로를 지정한다.

## 후속 통합 검증

실제 Gateway·Tenant·Mileage를 함께 사용할 수 있는 승인된 격리 환경은 확인되지 않았다. 운영 예산·지급 기준을 변경하지 않았다. 후속 통합에서는 실제 커서·nullable 필드 직렬화와 상태 사본 반영 지연, DB 잠금 경합, 월말 전환, 자동 배정 중 재시작 및 대여소 재판정을 확인한다. 실제 마일리지 지급, Kafka 이벤트와 소비 결과도 별도 검증 대상이다.
