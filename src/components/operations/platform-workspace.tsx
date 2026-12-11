"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { ArrowRight, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { screens, type Metric, type PanelModel, type Row } from "@/lib/admin-design";
import { cityNames, count, dailyLabels, healthData, numberFrom, outageSamples, overviewData, platformAsOf, platformMetrics, platformPanel, trafficData, type PlatformQuery } from "@/lib/platform-operations";
import { PlatformFilter } from "./platform-filter";
import { HealthRing, PlatformChart } from "./platform-charts";
import styles from "./platform-workspace.module.css";

function Status({ children }: { children: string }) {
  const normal = /^(정상|CLOSED|복구|.* 복구)$/.test(children);
  return <span className={styles.status} data-tone={normal ? "normal" : /^(OPEN|조치 중|실패 포함)$/.test(children) ? "danger" : "warning"}>{children}</span>;
}
function Card({ title, note, action, children, className = "" }: { title: string; note?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`${styles.card} ${className}`} aria-label={title}>
    <div className={styles.cardHead}><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{action}</div>{children}
  </section>;
}
function More({ href, children = "상세 보기" }: { href: string; children?: ReactNode }) {
  return <Link className={styles.more} href={href}>{children}<ChevronRight size={12}/></Link>;
}
function MetricStrip({ items, links = [] }: { items: Metric[]; links?: (string | undefined)[] }) {
  return <section className={styles.metricStrip} aria-label="주요 지표">{items.map((item, i) => {
    const content = <><span>{item.label}</span><strong data-warning={/대응|OPEN/.test(item.value)}>{item.value}</strong><small>{item.note}</small></>;
    return links[i] ? <Link href={links[i]!} key={item.label}>{content}</Link> : <div key={item.label}>{content}</div>;
  })}</section>;
}
function DataTable({ title, columns, rows }: { title: string; columns: string[]; rows: Row[] }) {
  return <Table aria-label={title} className={styles.table}>
    <TableHeader><TableRow>{columns.map(column => <TableHead key={column}>{column}</TableHead>)}</TableRow></TableHeader>
    <TableBody>{rows.map(row => <TableRow key={row.id}>{row.cells.map((cell, index) => <TableCell key={index}>{cell.tone || /^(OPEN|HALF_OPEN|CLOSED|정상|일부 지연|실패 포함|대응 중)$/.test(cell.text) ? <Status>{cell.text}</Status> : cell.text.includes("\n") ? <><strong>{cell.text.split("\n")[0]}</strong><small className={styles.cellNote}>{cell.text.split("\n")[1]}</small></> : cell.text}</TableCell>)}</TableRow>)}{!rows.length && <TableRow><TableCell colSpan={columns.length}>데이터 없음</TableCell></TableRow>}</TableBody>
  </Table>;
}
function TableCard({ panel, action, className, title = panel.heading, note = panel.note }: { panel: PanelModel; action?: ReactNode; className?: string; title?: string; note?: string }) {
  return <Card title={title} note={note} action={action} className={`${styles.tableCard} ${className ?? ""}`}><DataTable title={title} columns={(panel.columns ?? []).map(column => column.text.replace("소비자 Lag", "처리 대기 이벤트"))} rows={panel.rows ?? []}/>{panel.footer && <p className={styles.footnote}>{panel.footer}</p>}</Card>;
}
function RequestChart({ range = "15", service = "all" }: Pick<PlatformQuery, "range" | "service">) {
  const data = trafficData({ range, service });
  return <PlatformChart title={service === "payment" ? "결제 요청량" : "전체 요청량"} series={[{ name: "요청량", values: data.requestsSeries, color: "green" }]} labels={data.timeLabels} unit="RPS" ceiling={service === "payment" ? 12 : 70}/>;
}
function ResponseChart({ responseSeries, timeLabels }: Pick<ReturnType<typeof trafficData>, "responseSeries" | "timeLabels">) {
  return <PlatformChart title="응답시간 추이" series={[{ name: "P95", values: responseSeries, color: "blue" }]} labels={timeLabels} unit="ms" ceiling={320}/>;
}

function Overview() {
  const { traffic, health, cities, metrics } = overviewData();
  const incident = platformPanel("308:7453").rows ?? [];
  const circuit = platformMetrics("308:8846");
  const p95 = platformPanel("308:7290").facts ?? [];
  return <>
    <div className={styles.overviewGrid}>
      <section className={styles.incidentSummary} aria-label="현재 장애">
        <div><div className={styles.incidentMeta}><Status>대응 중</Status><span>INC-1207-02</span></div><h2>서울 이용권 결제 승인 지연</h2><p>PG 응답이 늦어져 이용권 구매 승인이 지연되고 있습니다.</p><Link href="/platform/incidents" className={styles.incidentLink}>장애 기록 보기 <ArrowRight size={14}/></Link></div>
        <div className={styles.recent}><h3>최근 장애 기록</h3>{incident.filter(row => row.cells[1].text === "PG 결제 승인").map(row => <Link href="/platform/incidents" key={row.id}><i/><time>{row.cells[0].text}</time><span>{row.cells[2].text}</span></Link>)}</div>
      </section>
      <Card title="도시별 헬스체크" action={<More href="/platform/health"/>}>
        <div className={styles.cityHealth}><HealthRing normal={health.normal} total={health.total}/><div><p>도시별 6개 서비스 · 10:30 기준</p>{(["seoul", "daejeon"] as const).map(city => {
          const data = healthData(city);
          return <Link key={city} href={`/platform/health?region=${city}`} data-warning={data.normal !== data.total}><span>{cityNames[city]}</span><strong>{data.normal} / {data.total} 정상 <ChevronRight size={12}/></strong></Link>;
        })}<p className={styles.currentMissing}><span>미수집 서비스</span><span>{platformPanel("308:7232").facts?.find(fact => fact.label === "미수집")?.value.replace("곳", "건") ?? "데이터 없음"}</span></p></div></div>
      </Card>
    </div>
    <MetricStrip items={metrics} links={["/platform/health", "/platform/traffic", "/platform/traffic", "/platform/traffic", "/platform/traffic"]}/>
    <div className={styles.overviewGrid}>
      <Card title="요청량 추이" note="서울 · 대전 전체 서비스 · 1분 평균 요청/초" action={<More href="/platform/traffic">평균 {traffic.average} RPS</More>} className={styles.chartCard}><Link href="/platform/traffic" className={styles.chartLink} aria-label="요청량 추이 트래픽 분석 보기"><RequestChart range="15" service="all"/></Link></Card>
      <Card title="서비스 응답시간" note="최근 15분 · P95가 높은 서비스 순" action={<More href="/platform/traffic">트래픽</More>} className={styles.chartCard}>
        <div className={styles.serviceBars}>{p95.map((fact, i) => <div key={fact.label}><span>{fact.label}</span><div><i style={{ width: `${numberFrom(fact.value) / Math.max(...p95.map(fact => numberFrom(fact.value))) * 95}%` }} data-warning={i === 0}/></div><strong data-warning={i === 0}>{fact.value}</strong></div>)}</div><p className={styles.footnote}>P95 · 전체 요청의 95%가 응답을 받은 시간</p>
      </Card>
    </div>
    <div className={styles.overviewGrid}>
      <Card title="도시별 운영 현황" note="대여 · 반납 서비스 가용률과 대여소 재고 · 예측 갱신 현황" action={<More href="/platform/uptime">운영시간 상세</More>}>
        <DataTable title="도시별 운영 현황" columns={["도시", "7일 가용률", "누적 정상시간", "재고 수집", "예측 생성", "지연 대여소", "재고 상태"]} rows={cities}/><p className={styles.footnote}>재고 수집은 5분, 수요 예측은 30분 주기입니다. 가용률은 최근 7일간 정상 응답한 시간의 비율입니다.</p>
      </Card>
      <Card title="외부 연동 보호" note="최근 15분 · 서킷 브레이커 작동 현황" action={<More href="/platform/circuit"/>}>
        <div className={styles.circuitSummary}>{circuit.slice(0, 2).map(metric => <div key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong></div>)}</div>
        <Link href="/platform/circuit" className={styles.connection}><Status>OPEN</Status><strong>서울 · 이용권 결제 승인</strong></Link><p className={styles.footnote}>최근 차단 전환 {incident.find(row => row.cells[2].text === "차단 재발")?.cells[0].text} · PG 응답시간 초과</p>
      </Card>
    </div>
  </>;
}

function Incident() {
  const traffic = trafficData({ range: "15", service: "payment" });
  return <>
    <MetricStrip items={platformMetrics("308:7349")} links={[undefined, undefined, "/platform/circuit", "/platform/circuit", "/platform/traffic?service=payment"]}/>
    <div className={styles.incidentGrid}>
      <Card title="결제 응답시간" note={`${traffic.responseStepMinutes}분 단위 · 결제 서비스 P95`} action={<strong className={styles.chartValue}>최대 {Math.max(...traffic.responseSeries)} ms</strong>} className={styles.chartCard}><ResponseChart responseSeries={traffic.responseSeries} timeLabels={traffic.timeLabels}/></Card>
      <Card title="현재 시민 영향" note="서울특별시 · 결제 서비스" className={styles.impact} action={<More href="/platform/circuit">서킷 상태</More>}><Status>조치 중</Status><h3>이용권 구매 승인이 지연되고 있습니다.</h3><p>{platformPanel("308:7445").paragraphs?.[1]?.text}</p></Card>
    </div>
    <TableCard panel={platformPanel("308:7453")} className={styles.historyTable}/>
  </>;
}
function Uptime() {
  return <>
    <MetricStrip items={platformMetrics("308:7486")} links={[undefined, undefined, undefined, "/platform/incidents"]}/>
    <div className={styles.uptimeGrid}>
      <Card title="일별 장애시간" note="대여·반납 서비스 · 일별 관측 구간 종료일" action={<strong className={styles.chartValue}>서울 {outageSamples.seoul.reduce((sum, value) => sum + value, 0)}분 / 대전 {outageSamples.daejeon.reduce((sum, value) => sum + value, 0)}분</strong>} className={styles.chartCard}><PlatformChart title="일별 장애시간" labels={dailyLabels} unit="분" ceiling={10} bars series={[{ name: "서울", values: outageSamples.seoul, color: "green" }, { name: "대전", values: outageSamples.daejeon, color: "blue" }]}/></Card>
      <Card title="최근 7일 가용률" note="정상 응답 시간 ÷ 조회 기간" className={styles.chartCard}><div className={styles.availability}>{(platformPanel("308:7268").rows ?? []).map(row => <div key={row.id}><div><strong>{row.cells[0].text}</strong><span>정상 {row.cells[2].text}</span><b>{row.cells[3].text}</b></div><div className={styles.track}><i style={{ width: row.cells[3].text }}/></div></div>)}</div></Card>
    </div>
    <Card title="누적 운영 기록" note="운영 개시부터 12.07 10:30까지 · 서비스가 새로 시작된 지역은 자체 시작일을 적용합니다." className={styles.uptimeRecords}><DataTable title="누적 운영 기록" columns={(platformPanel("308:7607").columns ?? []).map(column => column.text)} rows={platformPanel("308:7607").rows ?? []}/><p className={styles.accountingNote}><strong>집계 기준</strong>전체 경과시간 = 정상 + 장애 + 미수집. 지역 간 운영시간과 개별 서비스 운영시간은 합산하지 않습니다.</p></Card>
    <TableCard panel={platformPanel("308:7639")} className={styles.uptimeTable}/>
  </>;
}
function Health({ region, onRegion }: { region: PlatformQuery["region"]; onRegion: (region: PlatformQuery["region"]) => void }) {
  const data = healthData(region);
  const results = [{ label: "성공", value: data.success, color: "#4B7767" }, { label: "실패", value: data.failure, color: "#A47C4A" }, { label: "미수집", value: data.missing, color: "#A4AFA8" }];
  const tabs = <div className={styles.tabs} role="group" aria-label="검사 지자체">{(["all", "seoul", "daejeon"] as const).map(city => <Button key={city} onClick={() => onRegion(city)} aria-pressed={city === region}>{city === "all" ? "전체" : city === "seoul" ? "서울" : "대전"}</Button>)}</div>;
  return <>
    <MetricStrip items={data.metrics}/>
    <div className={styles.healthGrid}>
      <Card title="최근 7일 검사 결과" note="분모는 예정 검사 전체 · 작은 구간은 아래 횟수로 확인합니다." className={styles.chartCard}><div className={styles.healthTrack} aria-label="검사 결과 비율">{results.map(item => <span key={item.label} style={{ width: `${item.value / data.scheduled * 100}%`, background: item.color }}/>)}</div><div className={styles.resultList}>{results.map(item => <div key={item.label}><span><i style={{ background: item.color }}/>{item.label}</span><strong>{count(item.value)}회</strong><span>{(item.value / data.scheduled * 100).toFixed(3)}%</span></div>)}</div></Card>
      <Card title="일별 헬스체크 실패" note="1일 단위 · 각 구간은 10:30 KST에 종료" action={<strong className={styles.chartValue}>7일 합계 {count(data.failure)}회</strong>} className={styles.chartCard}><PlatformChart title="일별 헬스체크 실패" labels={dailyLabels} unit="회" ceiling={50} bars series={[{ name: "실패", values: data.dailyFailures, color: "amber" }]}/></Card>
    </div>
    <TableCard panel={{ ...platformPanel("308:7977"), rows: data.rows }} action={tabs}/>
  </>;
}
function Traffic({ query }: { query: PlatformQuery }) {
  const data = trafficData(query);
  return <>
    <MetricStrip items={data.metrics}/>
    <div className={styles.equalGrid}>
      <Card title={query.service === "payment" ? "결제 요청량" : "전체 요청량"} note={`${query.range === "60" ? "5분" : "1분"} 평균 RPS · 서울과 대전 합계`} action={<strong className={styles.chartValue}>최대 {Math.max(...data.requestsSeries)} RPS</strong>} className={styles.chartCard}><RequestChart {...query}/></Card>
      <Card title="응답시간 추이" note={`${query.service === "payment" ? "결제 서비스 P95" : "서비스별 P95 중 최댓값"} · ${data.responseStepMinutes}분 단위`} action={<strong className={styles.chartValue}>최대 {Math.max(...data.responseSeries)} ms</strong>} className={styles.chartCard}><ResponseChart responseSeries={data.responseSeries} timeLabels={data.timeLabels}/></Card>
    </div>
    <TableCard panel={{ ...platformPanel("308:8345"), rows: data.rows }} note={`조회 구간 ${data.interval} · ${query.service === "payment" ? "결제" : "전체 서비스"} · 요청량, 지연, 오류를 같은 기간으로 비교합니다.`}/>
  </>;
}
function Circuit() {
  const history = platformPanel("308:8964");
  // Count the existing events into the same three five-minute buckets.
  const buckets = [15, 20, 25].map(start => history.rows?.filter(row => { const minute = Number(row.cells[0].text.split(":")[1]); return minute >= start && minute < start + 5; }).length ?? 0);
  return <>
    <MetricStrip items={platformMetrics("308:8846")}/>
    <div className={styles.circuitGrid}>
      <Card title="구간별 차단 전환" note="5분 단위 · OPEN 진입 횟수" action={<strong className={styles.chartValue}>총 {buckets.reduce((sum, value) => sum + value, 0)}회</strong>} className={styles.chartCard}><PlatformChart title="구간별 차단 전환" bars labels={["10:15–10:20", "10:20–10:25", "10:25–10:30"]} unit="회" ceiling={2} series={[{ name: "차단 전환", values: buckets, color: "green" }]}/></Card>
      <TableCard panel={platformPanel("308:8941")} className={styles.chartCard}/>
    </div>
    <TableCard panel={history} className={styles.historyTable} action={<More href="/platform/incidents">장애 상세</More>}/>
  </>;
}

export function PlatformWorkspace({ screenId, query }: { screenId: string; query: PlatformQuery }) {
  const router = useRouter();
  const pathname = usePathname();
  const [automatic, setAutomatic] = useState(true);
  const [refreshCount, setRefreshCount] = useState(0);
  const [changingFilter, startFilterChange] = useTransition();
  const health = screenId === "308:7854", traffic = screenId === "308:8230";
  const weekly = health || screenId === "308:7486";
  const screen = screens.find(screen => screen.id === screenId)!;
  const descriptions: Record<string, string> = {
    "308:7134": "서울·대전의 대여·반납, 이용권 결제, 재배치 서비스 상태를 확인합니다.",
    "308:7349": "서울특별시 이용권 결제 승인 지연 · INC-1207-02",
    "308:7486": "서울과 대전의 누적 운영시간과 최근 7일 가용률을 비교합니다.",
    "308:7854": "도시별 6개 서비스의 현재 응답과 최근 7일 검사 결과입니다.",
    "308:8230": "선택한 기간의 요청량·응답시간·서버 오류를 서비스별로 비교합니다.",
    "308:8846": "결제 승인과 반납 확인 등 외부 연동의 차단·복구 상태를 확인합니다.",
  };
  function change(key: keyof PlatformQuery, value: string) {
    const params = new URLSearchParams(window.location.search);
    params.set(key, value);
    startFilterChange(() => router.push(`${pathname}?${params.toString()}`, { scroll: false }));
  }
  return <div className={styles.workspace} data-screen={screenId}>
    <div className={styles.pageHead}>
      <div><h1>{screenId === "308:7134" ? "운영 개요" : screen.title}</h1><p>{descriptions[screenId] ?? screen.subtitle}</p></div>
      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <PlatformFilter label="조회 기간" name="조회 기간" value={weekly ? "7" : traffic ? query.range : "15"} disabled={!traffic || changingFilter} options={weekly ? [{ value: "7", label: "최근 7일" }] : [{ value: "15", label: "최근 15분" }, { value: "60", label: "최근 1시간" }]} onChange={value => change("range", value)}/>
          <PlatformFilter label="지자체" name="지자체 선택" value={health ? query.region : "all"} disabled={!health || changingFilter} options={Object.entries(cityNames).map(([value, label]) => ({ value, label }))} onChange={value => change("region", value)}/>
          <PlatformFilter label="서비스" name="서비스 선택" value={traffic ? query.service : "all"} disabled={!traffic || changingFilter} options={[{ value: "all", label: "전체 서비스" }, { value: "payment", label: "결제" }]} onChange={value => change("service", value)}/>
          <Button className={styles.refresh} onClick={() => setRefreshCount(value => value + 1)}><RefreshCw size={13}/>새로고침</Button>
          <Button className={styles.auto} aria-pressed={automatic} onClick={() => setAutomatic(value => !value)} title="시연 데이터의 자동 갱신 선택 상태입니다. 실제 조회는 하지 않습니다."><span/>자동 갱신 {automatic ? "ON" : "OFF"}</Button>
        </div>
        <p className={styles.timestamp}>시연 데이터 · {automatic ? "30초 갱신 설정 (시연)" : "자동 갱신 OFF"}　·　{platformAsOf}</p>
        <span className={styles.srOnly} role="status">{refreshCount ? `${refreshCount}회 확인 · 시연 데이터를 다시 표시했습니다. 집계 기준 ${platformAsOf}` : ""}</span>
      </div>
    </div>
    <div className={styles.sections}>
      {screenId === "308:7134" && <Overview/>}
      {screenId === "308:7349" && <Incident/>}
      {screenId === "308:7486" && <Uptime/>}
      {health && <Health region={query.region} onRegion={value => change("region", value)}/>}
      {traffic && <Traffic query={query}/>}
      {screenId === "308:8846" && <Circuit/>}
    </div>
    <p className={styles.mobileDemo}>시연 데이터 · {platformAsOf}</p>
  </div>;
}
