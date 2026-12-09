# PR #7 최신 리뷰 로컬 반영

- 리뷰: [6256655315](https://github.com/MoDuTa/admin-web/pull/7#pullrequestreview-6256655315), Major 1건·Minor 4건과 이전 마장 스레드 1건.
- 작업 시작 HEAD: `e3c5cbba8824eaccd0c3d6c029bef7be5624a72e`, 브랜치 `mockup/admin-web`. 시작 시 미커밋·스테이징 변경 없음.
- 프론트 목업만 수정. 기존 Pretendard, 인증 이미지, 계정 기본값, API/CI 설정 유지. 스테이징·커밋·푸시·리뷰 답글·Resolve 없음.

## 항목별 결과

| 항목 | 구현 상태 | 실제 검사와 한계 |
| --- | --- | --- |
| Major: 배정 확인 내용과 저장 내용 불일치 | 수정 | 창을 열 때 복제한 제안을 전달. 저장 잠금 안에서 ID·출발지·총수량·하차지/순서/수량을 비교하고 변경 시 배정·작업 쓰기 전 거절. 수량 6→10, 총수량 유지 경로/순서/분할 변경, 잠금 대기 중 변경 단위 검사 통과. 기존 정상 배정·부분 저장/복구 한 건 검사도 통과. 실제 두 탭 신규 검사는 실행 차단 |
| Minor: 차량 이름의 `·` | 수정 | 상세 차량 선택과 배정 창은 ID를 값으로, 이름·용량을 표시. 재배정 선택도 기사와 차량 ID를 값으로 사용. 이름 기반 이전 저장값은 별도 호환 처리. `성동 · 예비 06호` 12대 등록·배정·복구·재배정, 13대 적재 거절 단위 검사 통과. 새 브라우저 등록 시나리오는 실행 차단 |
| Minor: 정상 v2 + 손상 v1 | 수정 | 활성 저장값부터 검사. 비활성 v1 파싱/정리 실패는 v2를 막지 않으며 가능한 경우 해당 오래된 값 삭제. 정상 v2 보존·추가 저장, v1 읽기/쓰기/삭제 실패, 활성 저장값 손상 시 거절 검사 통과. 기존 PG 키 제거 검사 유지·통과 |
| Minor: 비밀번호 저장 후 세션 실패 안내 | 수정 | 비밀번호 쓰기 실패와 이후 세션/토큰 정리 실패를 별도 오류로 구분. 계정 재조회 결과와 무관하게 제출 오류 표시. 저장 완료 후 실패에는 폼을 숨기고 새 비밀번호 로그인 링크 제공. 최초 변경·재설정·실패 후 새 비밀번호 로그인 단위 검사 통과. 화면 오류 유지 검사는 브라우저 실행 차단 |
| Minor: 재고의 상속 속성 조회 | 수정 | `Object.hasOwn`으로 등록된 대여소 키만 조회. 미등록·`__proto__`·`constructor`·`toString`·`hasOwnProperty`는 합계 반환 검사 통과. 성수/뚝섬 표본·설명 유지 검사 통과 |
| 이전 미해결: 마장 경로·성동 03호 | 기존 수정으로 충족 | 기준 커밋 브라우저 07번 통과 기록 확인. 현재 운영 단위 검사에서 수량 수정 후 마장/용답 경로 유지 확인. 기존 브라우저 시나리오 유지 및 ID 값/표시명 검사 반영. 이번 변경 후 실제 브라우저 재확인은 실행 차단 |

## 이번에 실제 실행한 검증

실행 환경은 **Node v26.5.1**입니다. 설치된 Node 22가 없으며 공식 배포 다운로드도 `Could not resolve host: nodejs.org`로 실패했습니다. 따라서 Node 22 검증 완료로 표시하지 않습니다.

| 검사 | 결과 |
| --- | --- |
| `npm run lint` | 통과 |
| `npx --no-install tsc --noEmit` | 통과 |
| `npm run build` | 통과, Next.js 15.5.29 / 16개 경로 |
| `node scripts/review-auth-regression.cjs` | 19/19 통과: 기존 15 + 신규 4 |
| `node scripts/review-workspace-regression.cjs` | 30/30 통과: 기존 21 + 신규 9 |
| 브라우저 기존 24 + 신규 8 | 실행 시도 후 서버 준비에서 `listen EPERM 127.0.0.1:3107`, 시나리오 0건 실행 |

단위 검사는 실제 저장 함수를 실행하지만 저장소·잠금은 대역입니다. 두 브라우저 탭이나 실제 폼 렌더링 통과로 보고하지 않습니다. 이번 변경에서 별도의 의존성 설치나 잠금 파일 변경은 하지 않았습니다.

지난 커밋의 **브라우저 24/24**는 기준 기록입니다: `/private/tmp/moduta-review7-browser-navigation-fix/results.json`. 이번 실행 시도 기록은 `/private/tmp/moduta-review7-latest-browser`이며 기준 기록을 덮어쓰지 않았습니다.

기존 24개 시나리오/timeout을 유지했습니다. 차량 value가 ID로 바뀐 검사에는 ID를 확인하고 선택된 옵션의 표시명·용량도 확인하도록 맞췄습니다. 새 `review-browser-latest.cjs`의 8건은 뒤에 실행되며 이름 앞에 `latest:`를 붙였습니다.

1. 배정 창을 연 뒤 다른 탭에서 6→10대로 수정: 저장 차단 → 재확인 배정 → 새로고침.
2. 배정 창을 연 뒤 다른 탭에서 총수량은 6대로 유지하며 경로 변경: 같은 흐름 검사. 기존의 **수정 창 → 다른 탭 배정** 시나리오와 별개.
3. `성동 · 예비 06호` 등록 → ID 선택 → 배정·용량·새로고침 유지.
4. 정상 v2 + 손상 v1 → 계정 발급·기존 데이터 보존.
5. 정상 v2 + 비활성 v1 정리 실패 → 같은 저장·보존 검사.
6. 최초 변경의 세션 활성화 실패 → 저장 안내 유지·폼 숨김·새 비밀번호 로그인.
7. 재설정의 로그아웃 실패 → 저장 안내 유지·폼 숨김·새 비밀번호 로그인.
8. 미등록/상속 대여소 쿼리 → 전체 차트 표본·설명.

## Mac 재실행

팀 기준 검증은 Node 22를 활성화한 터미널에서 실행하고 `node --version`을 함께 확인합니다. 브라우저 스크립트는 격리된 Chrome 컨텍스트를 사용하며 3107 테스트 서버가 없으면 이 작업 폴더의 서버를 실행합니다. 총 32개이며 1–24번은 기준 시나리오, 25–32번은 최신 리뷰 추가 검사입니다.

```sh
cd '/Users/yusung/LG CNS/FinalProject/Develop/FrontEnd/admin-web-mockup'
node --version
npm run lint
npx --no-install tsc --noEmit
npm run build
node scripts/review-auth-regression.cjs
node scripts/review-workspace-regression.cjs
MODUTA_QA_DIR='/private/tmp/moduta-review7-latest-mac' \
MODUTA_PLAYWRIGHT_PATH='/Users/yusung/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright' \
node scripts/review-browser-regression.cjs
```

## 변경 파일

- 배정/차량: `src/lib/redistribution-store.ts`, `src/lib/fleet.ts`, `src/app/(operations)/seoul/redistribution/assignments.ts`, 같은 폴더 `proposal-workspace.tsx`, `src/components/operations/action-dialog.tsx`.
- 저장/인증/재고: `src/lib/workspace-store.ts`, `src/lib/mock-auth.ts`, `src/components/auth/PasswordForm.tsx`, `src/lib/inventory-series.ts`.
- 회귀: `scripts/review-auth-regression.cjs`, `review-workspace-regression.cjs`, `review-browser-redistribution.cjs`, `review-browser-regression.cjs`, 새 `review-browser-latest.cjs`.
- 문서: 이 문서와 기존 `results.md`의 최신 기록 링크.
