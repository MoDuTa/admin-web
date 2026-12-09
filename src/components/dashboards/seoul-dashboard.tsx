import Link from "next/link";
import { DashboardHeading, DataTable, Facts, Metrics, Panel, Status } from "./dashboard-parts";
import { DetailButton } from "./detail-button";
import { OperationTabs } from "@/components/operations/operation-tabs";
import { routeFor } from "@/lib/admin-design";
import styles from "./dashboard.module.css";

const metrics = [
  ["대기 자전거", "468대", "관내 운영 대여소 32곳"], ["해제 결과 대기", "3건", "대기 재고에 포함 · 최대 30초 확보"],
  ["예측 위험 대여소", "5곳", "60분 내 부족 3곳 · 포화 2곳"], ["처리 대기", "6건", "현장 작업 4건 · 대여 보정 2건"],
] as const;
const stations = [
  { name: "성수역", stock: "19 / 20대", pending: "1건", halfHour: "20대", hour: "20대", risk: "포화 예상", tone: "amber" },
  { name: "뚝섬역", stock: "3 / 18대", pending: "1건", halfHour: "1대", hour: "0대", risk: "부족 예상", tone: "red" },
  { name: "서울숲", stock: "2 / 16대", pending: "0건", halfHour: "1대", hour: "0대", risk: "부족 예상", tone: "red" },
] as const;
const pins = [
  { label: "성수역 · 포화", x: 82, y: 49, tone: "amber" }, { label: "뚝섬역 · 부족", x: 281, y: 116, tone: "red" },
  { label: "서울숲 · 부족", x: 457, y: 50, tone: "red" }, { label: "성수 공원 · 여유", x: 438, y: 154, tone: "mint" },
];
const corrections = [
  { badge: "반납 보정", tone: "red", title: "실제 잠금 기록 확인", subtitle: "신고 접수 08:49",
    rows: [["신고 번호", "RP-1207-16"], ["대상 자전거", "SD-B0391"], ["실제 잠금", "08:41 · 뚝섬역 대여소"], ["운영 대여소 비콘", "미인식 · 정상 반납 미확정"]] },
  { badge: "해제 실패", tone: "blue", title: "임시잠금 해제 신고 검토", subtitle: "신고 접수 08:54",
    rows: [["신고 번호", "RP-1207-18"], ["대상 자전거", "SD-B0528"], ["해제 결과", "08:52 · 잠금 해제 결과 실패"], ["시민 신고 시각", "08:54"]] },
] as const;

function TaskSummary({ badge, tone, title, subtitle }: {
  badge: string; tone: "amber" | "red" | "blue"; title: string; subtitle: string;
}) {
  return <><Status tone={tone}>{badge}</Status><span className={styles.taskText}><strong>{title}</strong><small>{subtitle}</small></span><span aria-hidden="true" className={styles.chevron}>›</span></>;
}

export default function SeoulDashboard() {
  return (
    <div className={styles.dashboard}>
      <DashboardHeading title="서울시 현장 운영">서울시 대여소의 재고와 1시간 뒤 위험을 확인하고 현장 작업을 배정하세요.</DashboardHeading>
      <OperationTabs/>
      <Metrics items={metrics} />
      <div className={styles.mapGrid}>
        <Panel title="대여소 위험 지도" note="성동구 주요 대여소 · 09:00 갱신" className={styles.mapPanel}>
          <figure className={styles.map} aria-label="대여소 위험 지도">
            <div aria-hidden="true" className={styles.mapPhoto} />
            {pins.map((pin) => <div key={pin.label} className={`${styles.pin} ${styles[pin.tone]}`} style={{ left: `${100 * pin.x / 640}%`, top: `${100 * pin.y / 230}%` }}><i /><span>{pin.label}</span></div>)}
            <figcaption>대여소 배치 예시</figcaption>
          </figure>
        </Panel>
        <Panel title="지금 처리할 일" note="우선순위순 · 성동구 권역" className={styles.taskPanel}>
          <div className={styles.tasks}>
            <Link className={styles.task} aria-label="뚝섬역·서울숲 6대 배차" href={routeFor("뚝섬역·서울숲 6대 배차", "local")!}><TaskSummary badge="재배치" tone="amber" title="뚝섬역·서울숲 6대 배차" subtitle="권장 완료 09:40" /></Link>
            {corrections.map((task) => <DetailButton key={task.title} title={task.title} className={styles.task} trigger={<TaskSummary {...task} />}><Facts rows={task.rows} /></DetailButton>)}
          </div>
        </Panel>
      </div>
      <Panel title="대여소별 재고와 예측" note="대기 상태만 현재 재고에 포함합니다." className={styles.inventory}
        action={<DetailButton title="재고·예측 전체"><Facts rows={stations.map(({ name, hour, risk }) => [name, `60분 뒤 ${hour} · ${risk}`])} /></DetailButton>}>
        <DataTable title="대여소별 재고와 예측" columns={["대여소", "현재 / 수용", "해제 결과 대기", "30분 뒤", "60분 뒤", "반납 가능", "60분 위험"]} widths={[18, 14.9, 14.2, 11.3, 11.3, 11.7, 18.6]}
          rows={stations.map((s) => ({ name: s.name, cells: [s.stock, s.pending, s.halfHour, s.hour, "가능", <Status key="risk" tone={s.tone}>{s.risk}</Status>] }))} />
      </Panel>
    </div>
  );
}
