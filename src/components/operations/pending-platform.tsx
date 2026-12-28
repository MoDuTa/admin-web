import Link from "next/link";
import { ChevronRight, Clock3 } from "lucide-react";
import styles from "./platform-workspace.module.css";

function PendingCard({ title, href, detail }: { title: string; href?: string; detail: string }) {
  return <section className={styles.card} aria-label={title}>
    <div className={styles.cardHead}>
      <h2>{title}</h2>
      {href && <Link className={styles.more} href={href}>상세 보기<ChevronRight size={12}/></Link>}
    </div>
    <div className={styles.emptyMetric}><Clock3 size={23} aria-hidden="true"/><p>{detail}</p></div>
  </section>;
}

export function PendingPlatform({ screenId, title }: { screenId: string; title: string }) {
  return <div className={styles.workspace} data-screen={screenId}>
    <div className={styles.pageHead}>
      <div><h1>{title}</h1><p>모니터링 연동 준비 중입니다. 아직 운영 데이터를 조회할 수 없습니다.</p></div>
    </div>
    <div className={styles.sections}>
      {screenId === "308:7134" ? <>
        <div className={styles.overviewGrid}>
          <PendingCard title="현재 장애" href="/platform/incidents" detail="장애 발생 및 복구 정보를 기다리고 있습니다."/>
          <PendingCard title="도시별 헬스체크" href="/platform/health" detail="도시별 서비스 상태가 수집되면 표시합니다."/>
        </div>
        <div className={styles.overviewGrid}>
          <PendingCard title="지자체별 운영시간" href="/platform/uptime" detail="누적 운영시간과 가용률 집계를 기다리고 있습니다."/>
          <PendingCard title="요청량 추이" href="/platform/traffic" detail="요청량과 응답시간이 수집되면 표시합니다."/>
        </div>
      </> : screenId === "308:7486" ?
        <PendingCard title="일별 장애시간" detail="일별 장애시간이 집계되면 지자체별 차트를 표시합니다."/> :
        <PendingCard title="조회 상태" detail="데이터 제공 경로를 연결한 뒤 조회할 수 있습니다."/>}
    </div>
  </div>;
}
