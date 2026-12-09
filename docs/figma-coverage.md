# Figma 구현 대조표

기준: [관리자 웹 · 역할별 화면](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9074), 2026-12-08 조회.

행안부 290:9075, 지자체 290:11221, 플랫폼 운영진 308:7132의 하위 프레임을 먼저 목록화했습니다. 화면·대화상자·인증·필터 상태 107개와 공통 구성요소 40개를 분리했습니다. ‘이전 운영진 시안’과 ‘이전 운영진 시안 · 모니터링 초안’은 포함하지 않았습니다.

39개 운영 URL에 기본 화면을 연결하고 헬스체크·트래픽의 변형과 5개 선택 메뉴는 같은 화면의 상태로 구현했습니다. 작업 대화상자는 40개, 공통 인증은 역할별 6단계(총 18프레임)를 재사용합니다. 아래 표는 프레임의 진입 경로 대조이며 모든 프레임에 대해 픽셀 비교를 통과했다는 의미는 아닙니다.

## 구현 방식과 검증

- 기존 App Router, TypeScript, Tailwind, shadcn의 Button/Input/Card/Table, Lucide를 재사용했습니다. 화면을 이미지로 붙이지 않고 DOM 입력란·표·버튼·SVG 차트로 구성했습니다.
- 운영 사이드바에서만 배경 #E6EFEA, 글자 #344F46, 선택 #075C4D/흰색을 적용했습니다. 인증 영역은 기존 원본 이미지와 프레임의 배치·색상을 사용합니다.
- 세 섹션 전체 메타데이터와 94개 상세 디자인 컨텍스트를 확인했습니다. Figma 조회 한도 때문에 나머지 13개는 전체 메타데이터와 공통 프레임을 대조해 구현했습니다. 표의 값·차트 눈금·막대 데이터는 원본을 옮겼고 연속 시계열의 선은 시연용 수치로 재구성했습니다.
- 182개 메뉴 링크, 131개 탭 링크, 80개 작업 버튼 및 40개 대화상자 도달 경로를 코드로 대조했습니다. 누락 경로 0개입니다.
- Chrome에서 세 역할 로그인, 첫 화면, 행 선택, 테넌트 등록, 성수 6대→뚝섬 4대·서울숲 2대 배정, 목록·상세 상태 동기화, 새로고침 유지, 작업 관리 반영, 트래픽 1시간/결제 전환을 확인했습니다.
- 인증 화면의 최초 변경 진입, 모의 메일 요청·안내·새 비밀번호 진입을 브라우저에서 확인했습니다. 비밀번호 저장과 기존·재사용 토큰 거부는 별도의 격리 저장소에서 실행 검증했습니다.
- `npm run lint`, `npm run build`를 실행했습니다. 브라우저 검증은 기존 3000번 개발 서버를 사용했습니다.

## 행안부 관리자

| 구분 | Figma 프레임 | 이름 | 구현 경로 / 상태 |
| --- | --- | --- | --- |
| 화면 | [290:9077](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9077) | 전국 운영 현황 | /national |
| 화면 | [290:9187](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9187) | 테넌트 목록·등록 | /national/tenants |
| 화면 | [290:9332](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9332) | 연동 방식별 준비 | /national/preparation |
| 화면 | [290:9462](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9462) | 설정 검증·활성화 | /national/activation |
| 화면 | [290:9590](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9590) | 운영 상태 변경 | /national/status |
| 화면 | [290:9718](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9718) | 대표 계정 재발급 | /national/accounts |
| 화면 | [290:9847](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9847) | 연동 모니터링 | /national/integration |
| 화면 | [290:9992](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-9992) | 집계 통계 | /national/statistics |
| 화면 | [290:10115](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10115) | 플랫폼 약관 관리 | /national/terms |
| 화면 | [290:10244](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10244) | 마일리지 지급 기준 | /national/mileage-rules |
| 화면 | [290:10358](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10358) | 마일리지 예산 | /national/budget |
| 대화상자 | [290:10486](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10486) | 테넌트 등록 | /national/tenants → 테넌트 등록 |
| 대화상자 | [290:10506](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10506) | 테넌트 활성화 | /national/activation → 테넌트 활성화 |
| 대화상자 | [290:10526](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10526) | 운영 재개 | /national/status → 운영 재개 |
| 대화상자 | [290:10546](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10546) | 대표 계정 재발급 확인 | /national/accounts → 대표 계정 재발급 |
| 대화상자 | [290:10566](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10566) | 새 약관 버전 | /national/terms → 새 약관 버전 |
| 대화상자 | [290:10586](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10586) | 지급 기준 수정 | /national/mileage-rules → 지급 기준 수정 |
| 대화상자 | [290:10606](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10606) | 기간별 예산 설정 | /national/budget → 기간별 예산 설정 |
| 대화상자 | [290:10626](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10626) | 데이터셋 제출 | /national/preparation → 데이터셋 제출 |
| 대화상자 | [290:10646](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10646) | 공공 API 수집 확인 | /national/preparation → 공공 API 수집 확인 |
| 인증 | [290:10667](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10667) | 행안부 계정 로그인 | /login?id=central.ops |
| 인증 | [290:10710](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10710) | 최초 비밀번호 변경 | /first-password (임시 계정 로그인 후) |
| 인증 | [290:10723](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10723) | 비밀번호 재설정 링크 요청 | /forgot-password?id=central.ops |
| 인증 | [290:10736](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10736) | 재설정 메일 발송 안내 | /forgot-password/sent?id=central.ops&token=… (실제 목업 요청 후 발급된 토큰 필요) |
| 인증 | [290:10747](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10747) | 비밀번호 재설정 · 새 비밀번호 입력 | /reset-password?token=… (모의 메일 링크) |
| 인증 | [290:10758](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-10758) | 비밀번호 재설정 · 저장 완료 | /reset-password/complete?id=central.ops |

## 지자체 관리자

| 구분 | Figma 프레임 | 이름 | 구현 경로 / 상태 |
| --- | --- | --- | --- |
| 화면 | [290:11223](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11223) | 서울시 현장 운영 | /seoul |
| 화면 | [290:11349](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11349) | 자전거 상태 | /seoul/bicycle-status |
| 화면 | [290:11471](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11471) | 현장 작업·스캔 | /seoul/scans |
| 화면 | [290:11598](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11598) | 반납 확인 실패 보정 | /seoul/return-correction |
| 화면 | [290:11694](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11694) | 임시잠금 해제 실패 보정 | /seoul/unlock-correction |
| 화면 | [290:11791](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11791) | 재고·예측 현황 | /seoul/inventory |
| 화면 | [290:11996](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-11996) | 거래 내역 | /seoul/transactions |
| 화면 | [290:12174](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-12174) | 운영 통계 | /seoul/statistics |
| 화면 | [290:12346](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-12346) | 이용자·미납·정산 | /seoul/settlements |
| 화면 | [290:12499](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-12499) | 재배치 제안 | /seoul/redistribution |
| 화면 | [290:12689](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-12689) | 작업 관리 | /seoul/tasks |
| 화면 | [290:12829](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-12829) | 신고·회수 | /seoul/reports |
| 화면 | [290:12965](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-12965) | 분실·도난·정비 | /seoul/maintenance |
| 화면 | [290:13104](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-13104) | 대여·반납 예외 | /seoul/exceptions |
| 화면 | [290:13243](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-13243) | 대여소 관리 | /seoul/stations |
| 화면 | [290:13469](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-13469) | 자전거 관리 | /seoul/bicycles |
| 화면 | [290:13610](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-13610) | 정비센터·차량 관리 | /seoul/vehicles |
| 화면 | [290:13750](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-13750) | 운영 정책 | /seoul/policies |
| 화면 | [290:13884](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-13884) | 이용권 관리 | /seoul/passes |
| 화면 | [290:14021](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14021) | 담당자 계정 관리 | /seoul/accounts |
| 화면 | [290:14258](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14258) | 기사 계정 관리 | /seoul/drivers |
| 화면 | [290:14397](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14397) | PG 결제 설정 | /seoul/payments |
| 대화상자 | [290:14511](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14511) | 담당자 계정 발급 | /seoul/accounts → 담당자 계정 발급 |
| 대화상자 | [290:14531](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14531) | 기사 계정 발급 | /seoul/drivers → 기사 계정 발급 |
| 대화상자 | [290:14551](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14551) | 담당자 임시 비밀번호 재발급 | /seoul/accounts → 임시 비밀번호 재발급 |
| 대화상자 | [290:14571](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14571) | 담당자 계정 상태 변경 | /seoul/accounts → 계정 사용 중지 |
| 대화상자 | [290:14591](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14591) | 기사 임시 비밀번호 재발급 | /seoul/drivers → 임시 비밀번호 재발급 |
| 대화상자 | [290:14611](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14611) | 기사 계정 상태 변경 | /seoul/drivers → 계정 상태 변경 |
| 대화상자 | [290:14631](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14631) | PG 설정 변경 | /seoul/payments → 설정 변경 |
| 대화상자 | [290:14651](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14651) | PG 연결 테스트 | /seoul/payments → 연결 테스트 |
| 대화상자 | [290:14671](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14671) | 대여소 등록 | /seoul/stations → 대여소 등록 |
| 대화상자 | [290:14691](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14691) | 대여소 정보 수정 | /seoul/stations → 대여소 정보 수정 |
| 대화상자 | [290:14711](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14711) | 자전거 등록 | /seoul/bicycles → 자전거 등록 |
| 대화상자 | [290:14731](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14731) | 센터·차량 등록 | /seoul/vehicles → 센터·차량 등록 |
| 대화상자 | [290:14751](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14751) | 새 정책 버전 | /seoul/policies → 새 정책 버전 |
| 대화상자 | [290:14771](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14771) | 이용권 등록 | /seoul/passes → 이용권 등록 |
| 대화상자 | [290:14791](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14791) | 제안 수정 | /seoul/redistribution → 제안 수정 |
| 대화상자 | [290:14811](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14811) | 기사·차량 배정 | /seoul/redistribution → 기사·차량 배정 |
| 대화상자 | [290:14831](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14831) | 작업 직접 생성 | /seoul/redistribution → 작업 직접 생성<br>/seoul/tasks → 작업 직접 생성 |
| 대화상자 | [290:14851](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14851) | 작업 재배정 | /seoul/tasks → 배정 변경 |
| 대화상자 | [290:14871](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14871) | 작업 취소 | /seoul/tasks → 작업 취소 |
| 대화상자 | [290:14891](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14891) | 회수 배정 | /seoul/reports → 회수 배정 |
| 대화상자 | [290:14911](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14911) | 배치 작업 배정 | /seoul/maintenance → 대여소 재투입 |
| 대화상자 | [290:14931](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14931) | 예외 보정 검토 | /seoul/exceptions → 예외 보정 검토 |
| 대화상자 | [290:14951](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14951) | 대여소 승인·제외 | /seoul/stations → 승인·제외 |
| 대화상자 | [290:14971](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14971) | 자전거 정보 수정 | /seoul/bicycles → 자전거 정보 수정 |
| 대화상자 | [290:14991](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-14991) | 센터·차량 정보 수정 | /seoul/vehicles → 센터·차량 정보 수정 |
| 대화상자 | [290:15011](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15011) | 이용권 변경 | /seoul/passes → 이용권 변경 |
| 대화상자 | [290:15031](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15031) | 회수 대상 확인 | /seoul/maintenance → 발견 처리 |
| 대화상자 | [290:15051](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15051) | 신고 처리 결정 | /seoul/reports → 신고 처리 결정 |
| 대화상자 | [290:15071](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15071) | 보정 없이 종료 | /seoul/exceptions → 보정 없이 종료 |
| 대화상자 | [290:15091](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15091) | 반납 보정 검토 · RP-1207-16 | /seoul/return-correction → 반납 보정 검토 |
| 대화상자 | [290:15109](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15109) | 해제 실패 보정 검토 · RP-1207-18 | /seoul/unlock-correction → 해제 실패 보정 검토 |
| 인증 | [290:15128](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15128) | 지자체 계정 로그인 | /login?id=sd.admin |
| 인증 | [290:15171](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15171) | 최초 비밀번호 변경 | /first-password (임시 계정 로그인 후) |
| 인증 | [290:15184](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15184) | 비밀번호 재설정 링크 요청 | /forgot-password?id=sd.admin |
| 인증 | [290:15197](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15197) | 재설정 메일 발송 안내 | /forgot-password/sent?id=sd.admin&token=… (실제 목업 요청 후 발급된 토큰 필요) |
| 인증 | [290:15208](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15208) | 비밀번호 재설정 · 새 비밀번호 입력 | /reset-password?token=… (모의 메일 링크) |
| 인증 | [290:15219](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=290-15219) | 비밀번호 재설정 · 저장 완료 | /reset-password/complete?id=sd.admin |

## 플랫폼 운영진

| 구분 | Figma 프레임 | 이름 | 구현 경로 / 상태 |
| --- | --- | --- | --- |
| 화면 | [648:2641](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/Moduta?node-id=648-2641) | 밝은 서비스 모니터링 · 서울 기본 | /platform |
| 상태 변형 | [648:2642](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/Moduta?node-id=648-2642) | 서울 10:28 장애 선택 | /platform → 감지 시각 보기 또는 장애 기록 10:28 |
| 상태 변형 | [648:2643](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/Moduta?node-id=648-2643) | 대전 정상 | /platform → 대전광역시 |
| 화면 | [308:7349](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-7349) | 장애 및 복구 상세 | /platform/incidents |
| 화면 | [308:7486](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-7486) | 지자체별 운영시간 | /platform/uptime |
| 상태 변형 | [308:7666](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-7666) | 헬스체크 | /platform/health?region=all |
| 상태 변형 | [308:7854](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-7854) | 헬스체크 · 서울 | /platform/health?region=seoul |
| 상태 변형 | [308:8042](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-8042) | 헬스체크 · 대전 | /platform/health?region=daejeon |
| 화면 | [308:8230](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-8230) | 트래픽 분석 | /platform/traffic |
| 상태 변형 | [308:8404](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-8404) | 트래픽 분석 · 결제 15분 | /platform/traffic?range=15&service=payment |
| 상태 변형 | [308:8538](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-8538) | 트래픽 분석 · 전체 1시간 | /platform/traffic?range=60&service=all |
| 상태 변형 | [308:8712](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-8712) | 트래픽 분석 · 결제 1시간 | /platform/traffic?range=60&service=payment |
| 화면 | [308:8846](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-8846) | 서킷 브레이커 | /platform/circuit |
| 상태 변형 | [308:9004](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9004) | 지자체 선택 · 헬스체크 | /platform/health → 지자체 선택 |
| 상태 변형 | [308:9012](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9012) | 조회 기간 · rangeAll | /platform/traffic?service=all → 조회 기간 |
| 상태 변형 | [308:9018](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9018) | 조회 기간 · rangePG | /platform/traffic?service=payment → 조회 기간 |
| 상태 변형 | [308:9024](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9024) | 서비스 선택 · svc15 | /platform/traffic?range=15 → 서비스 선택 |
| 상태 변형 | [308:9030](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9030) | 서비스 선택 · svc60 | /platform/traffic?range=60 → 서비스 선택 |
| 인증 | [308:9037](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9037) | 플랫폼 운영진 계정 로그인 | /login?id=platform.ops |
| 인증 | [308:9080](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9080) | 최초 비밀번호 변경 | /first-password (임시 계정 로그인 후) |
| 인증 | [308:9093](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9093) | 비밀번호 재설정 링크 요청 | /forgot-password?id=platform.ops |
| 인증 | [308:9106](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9106) | 재설정 메일 발송 안내 | /forgot-password/sent?id=platform.ops&token=… (실제 목업 요청 후 발급된 토큰 필요) |
| 인증 | [308:9117](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9117) | 비밀번호 재설정 · 새 비밀번호 입력 | /reset-password?token=… (모의 메일 링크) |
| 인증 | [308:9128](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/?node-id=308-9128) | 비밀번호 재설정 · 저장 완료 | /reset-password/complete?id=platform.ops |

## 파일 위치

- `src/lib/admin-fixtures.json`: 원본 화면 문구, 표 열·행, 상세 항목, 대화상자 필드.
- `src/lib/admin-design.ts`: 프레임 ID와 URL, 버튼과 대화상자 연결.
- `src/components/operations/workspace.tsx`: 기본 화면·탭·표·상세.
- `src/components/operations/platform-workspace.tsx`: 지역·기간·서비스 상태 변형.
- `src/components/operations/action-dialog.tsx`: 입력 검증·포커스·확인·닫기.
- `src/lib/workspace-store.ts`: 등록·수정·상태 변경과 작업 저장.
- `src/app/(operations)/seoul/redistribution/`: 다중 하차 경로와 배정 저장.
- `src/components/auth/`, `src/lib/mock-auth.ts`: 공통 인증 6단계와 역할별 목업 계정.
