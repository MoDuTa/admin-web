# 플랫폼 서비스 모니터링

밝은 서비스 모니터링은 전체 관리자 웹 목업에 포함된 `/platform` 화면입니다. 기존 6개 메뉴·상단 경로·플랫폼 하위 화면을 재사용합니다.

## Figma 원본

- [서울 기본 · 648:2641](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/Moduta?node-id=648-2641)
- [서울 10:28 선택 · 648:2642](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/Moduta?node-id=648-2642)
- [대전 정상 · 648:2643](https://www.figma.com/design/vqjKqOv2iUqpNH5wKeMMOR/Moduta?node-id=648-2643)

세 프레임은 같은 컴포넌트의 도시·시각 선택 상태입니다. 밝은 회녹색 배경에 낮은 상태 알림, 결제 성능 3종, 도시 비교, 장애 정보, 장애 기록을 표시합니다. 좁은 화면은 카드를 한 열로 배치합니다.

| 상태 | 요청량 req/s | P95 ms | 타임아웃률 % |
| --- | ---: | ---: | ---: |
| 서울 10:30 기본 | 5.1 | 840 | 1.6 |
| 서울 10:28 감지 시각 | 5.3 | 590 | 1.1 |
| 대전 10:30 정상 | 3.2 | 182 | 0.0 |

요청량·P95·PG 타임아웃률, 선택점, 장애 상세는 `src/lib/platform-monitoring.ts`의 동일한 타입 정의된 1분 집계를 읽습니다. 두 도시 각각 10:15~10:30 KST의 16개 표본이 있습니다. 마지막 집계는 10:30 KST로 고정되고 500ms / 1.0%는 시연 기준입니다. API·폴링·WebSocket은 추가하지 않았습니다.

감지 시각 버튼·10:28 장애 기록·차트의 시각을 누르면 같은 선택을 사용합니다. 현재 시각으로 돌아가거나 도시를 전환하면 최신 집계로 돌아갑니다. 도시 비교표는 두 도시의 현재 상태를 계속 비교합니다.

[전체 실행 방법과 계정](../README.md), [실제 브라우저 캡처와 화면 검증](qa/platform-monitoring/results.md), [전체 공유 브랜치 검증](qa/full-mockup/results.md)을 참고하세요.
