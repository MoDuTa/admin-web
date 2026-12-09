import { DashboardHeading, DataTable, Facts, Metrics, Panel } from "@/components/dashboards/dashboard-parts";
import { DetailButton } from "@/components/dashboards/detail-button";
import styles from "@/components/dashboards/dashboard.module.css";

const metrics = [
  ["참여 지자체", "3곳", "운영 2곳 · 준비 1곳 · 중지 0곳"],
  ["월 대여", "128,420건", "최초 잠금 해제 성공 기준"],
  ["실제 이용자", "41,820명", "전국 지역 간 중복 제거"],
  ["마일리지 사용", "278만 P", "월 적립 324만 P"],
] as const;

const regions = [
  { name: "서울", cells: ["320곳", "106,420건", "35,430명", "360 / 106,780", "72 / 58건", "138시간"] },
  { name: "대전", cells: ["80곳", "22,000건", "7,090명", "94 / 22,094", "19 / 14건", "42시간"] },
];
const budget = [
  ["배정 / 누적 집행", "2,000만 P / 1,460만 P"], ["예산 잔여 / 소진율", "540만 P / 73%"],
  ["실수납 / 환불", "4,260만 원 / 65만 원"], ["순수납", "4,195만 원"], ["월말 미납", "81만 원 · 123건"],
];
const effects = [
  ["추천 대여소 반납", "680건 → 824건"], ["부족·포화 지속 시간", "76시간 → 61시간"],
  ["기사 재배치 작업", "54회 → 49회"], ["지급 포인트", "18.6만 P → 22.1만 P"],
];

export default function NationalPage() {
  return (
    <div className={styles.dashboard}>
      <DashboardHeading title="전국 운영 현황">지자체별 시민 이용과 서비스 품질, 마일리지 집행을 같은 기간으로 비교하세요.</DashboardHeading>
      <Metrics items={metrics} />
      <Panel title="지역별 이용과 품질" note="11월 1일~30일 · 대여 건수에는 임시잠금 해제를 포함하지 않습니다." className={styles.quality}
        action={<DetailButton title="지역 상세 통계"><Facts rows={regions.map(({ name, cells }) => [name, `${cells[1]} · 실이용자 ${cells[2]}`])} /></DetailButton>}>
        <DataTable title="지역별 이용과 품질" columns={["지역", "운영 대여소", "대여 건수", "실이용자", "해제 실패 / 시도", "반납 신고 / 인정", "부족·포화 시간"]}
          widths={[12, 11.8, 13.6, 12.1, 16.7, 16.6, 17.2]} rows={regions} />
      </Panel>
      <div className={styles.lowerGrid}>
        <Panel title="마일리지 예산과 월 수납" note="전국 집계 · 마일리지는 P, 수납·환불은 원" className={styles.budget}>
          <Facts rows={budget} /><DetailButton title="마일리지 예산"><Facts rows={budget.slice(0, 2)} /></DetailButton>
        </Panel>
        <Panel title="추천 반납과 재배치 효과" note="성동구 대여소 12곳 · 10월과 11월 평일 07–10시 비교" className={styles.effect}>
          <Facts rows={effects} /><p className={styles.caption}>같은 대상·시간대의 관측값으로 월별 변화를 비교합니다.</p>
        </Panel>
      </div>
    </div>
  );
}
