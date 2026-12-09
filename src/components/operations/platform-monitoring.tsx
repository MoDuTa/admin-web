"use client";

import { useState, type CSSProperties } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  demonstrationThresholds, latestMinute, metricValue, monitoringCities, monitoringMinutes, monitoringView,
  type CityMonitoring, type MetricKey, type MonitoringCity, type MonitoringMinute, type PaymentSample, type ServiceStatus,
} from "@/lib/platform-monitoring";
import styles from "./platform-monitoring.module.css";

const metrics: { key: MetricKey; label: string; unit: string; color: string; maximum: number; topLabel: string; threshold?: number }[] = [
  { key: "requests", label: "요청량", unit: "req/s", color: "#008b70", maximum: 8, topLabel: "8" },
  { key: "p95", label: "응답시간 P95", unit: "ms", color: "#6958a9", maximum: 1000, topLabel: "1k", threshold: demonstrationThresholds.p95 },
  { key: "timeouts", label: "PG 타임아웃률", unit: "%", color: "#af5b17", maximum: 3, topLabel: "3%", threshold: demonstrationThresholds.timeouts },
];
const xFor = (time: MonitoringMinute) => monitoringMinutes.indexOf(time) / (monitoringMinutes.length - 1) * 100;

function Status({ value }: { value: ServiceStatus }) {
  return <span className={styles.status} data-status={value}>{value}</span>;
}

function PaymentCharts({ city, sample, selectedTime, incidentTime, onSelect }: {
  city: CityMonitoring; sample: PaymentSample; selectedTime: MonitoringMinute | null;
  incidentTime?: MonitoringMinute; onSelect: (time: MonitoringMinute) => void;
}) {
  const guideTime = selectedTime ?? incidentTime;
  return <Card className={`${styles.card} ${styles.performance}`} aria-labelledby="payment-heading">
    <div className={styles.cardHeading}>
      <div><h2 id="payment-heading">결제 성능</h2><p>{city.name}　/　이용권 결제 승인</p></div>
      <span className={styles.range}>최근 15분 · 1분 집계</span>
    </div>
    <div className={styles.chartRows}>
      {metrics.map(metric => {
        const yFor = (value: number) => 68 - value / metric.maximum * 60;
        const points = city.samples.map(point => `${xFor(point.time) * 5.5},${yFor(point[metric.key])}`).join(" ");
        const value = metricValue(metric.key, sample[metric.key]);
        return <div key={metric.key} className={styles.metricRow} style={{ "--metric-color": metric.color } as CSSProperties}>
          <dl className={styles.metricValue}><dt>{metric.label}</dt><dd><strong>{value}</strong><span>{metric.unit}</span></dd></dl>
          <div className={styles.chart}>
            <span className={styles.scaleTop}>{metric.topLabel}</span><span className={styles.scaleBottom}>0</span>
            <div className={styles.plot}>
              <svg viewBox="-4 0 558 76" preserveAspectRatio="none" role="img" aria-label={`${city.name} ${metric.label}, 10:15–10:30 KST. ${sample.time}: ${value} ${metric.unit}${selectedTime ? ", 선택 시각 기준선 표시" : ""}`}>
                <line x1="0" x2="550" y1="8" y2="8" className={styles.gridLine}/>
                <line x1="0" x2="550" y1="68" y2="68" className={styles.gridLine}/>
                <polygon points={`0,68 ${points} 550,68`} fill={metric.color} opacity=".1"/>
                {metric.threshold !== undefined && <line x1="0" x2="550" y1={yFor(metric.threshold)} y2={yFor(metric.threshold)} className={styles.threshold}><title>{`시연 기준 ${metric.threshold} ${metric.unit}`}</title></line>}
                <polyline points={points} fill="none" stroke={metric.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
                {guideTime && <line data-selection-guide={Boolean(selectedTime)} x1={xFor(guideTime) * 5.5} x2={xFor(guideTime) * 5.5} y1="5" y2="68" className={styles.timeGuide} opacity={selectedTime ? 1 : .35}/>}
              </svg>
              <span className={styles.latestPoint} aria-hidden="true" style={{ left: `${554 / 558 * 100}%`, top: yFor(city.samples[city.samples.length - 1][metric.key]) }}/>
              {selectedTime && <span className={styles.selectedPoint} data-selected-point aria-hidden="true" style={{ left: `${(xFor(selectedTime) * 5.5 + 4) / 558 * 100}%`, top: yFor(sample[metric.key]) }}/>}
              {incidentTime && <button className={styles.chartTarget} style={{ left: `${xFor(incidentTime)}%` }} aria-label={`${metric.label} 차트에서 ${incidentTime} 장애 선택`} onClick={() => onSelect(incidentTime)}><span className="sr-only">감지 시각 보기</span></button>}
            </div>
          </div>
        </div>;
      })}
      <div className={styles.axis} aria-label="공통 시간축 KST">
        <div>{["10:15", "10:20", "10:25", "10:30"].map(time => <span key={time}>{time}</span>)}</div>
        {selectedTime && <span className={styles.selectedTime} style={{ left: `calc(var(--metric-width) + var(--axis-space) + (100% - var(--metric-width) - var(--axis-space) - 6px) * ${xFor(selectedTime) / 100})` }}>{selectedTime}</span>}
      </div>
    </div>
    <div className={styles.chartFooter}>
      <span>시연 기준　P95 {demonstrationThresholds.p95} ms · 타임아웃률 {demonstrationThresholds.timeouts.toFixed(1)}%</span>
      {incidentTime && <span className={styles.eventLegend}>{selectedTime ? `${selectedTime} 선택 시점의 수치` : `${incidentTime} 장애 감지`}</span>}
    </div>
  </Card>;
}

export function PlatformMonitoring() {
  const [cityId, setCityId] = useState<MonitoringCity>("seoul");
  const [selectedTime, setSelectedTime] = useState<MonitoringMinute | null>(null);
  const { city, sample, currentIncident, incident } = monitoringView(cityId, selectedTime);
  const elapsedMinutes = currentIncident ? monitoringMinutes.indexOf(latestMinute) - monitoringMinutes.indexOf(currentIncident.time) : 0;

  function selectCity(nextCity: MonitoringCity) {
    setCityId(nextCity);
    setSelectedTime(null);
  }

  return <div className={styles.monitoring} data-city={cityId} data-selected-time={selectedTime ?? "current"}>
    <header className={styles.heading}>
      <div><h1>서비스 모니터링</h1><p>도시별 서비스 상태와 결제 장애의 영향을 확인합니다.</p></div>
      <div className={styles.controls}>
        <p className={styles.metadata}><span>목업 데이터</span> · 마지막 집계 {latestMinute} KST</p>
        <div className={styles.cityPicker} role="group" aria-label="차트에 표시할 도시">
          {Object.values(monitoringCities).map(option => <Button key={option.id} variant="ghost" aria-pressed={cityId === option.id} onClick={() => selectCity(option.id)}>{option.name}</Button>)}
        </div>
      </div>
    </header>

    <section className={styles.alert} data-healthy={!currentIncident} aria-label="선택 도시의 현재 상태">
      <span className={styles.badge} data-healthy={!currentIncident}>{currentIncident ? "지연" : "정상"}</span>
      <h2>{currentIncident ? `${city.shortName} ${currentIncident.event}` : `${city.shortName} 결제 서비스 정상`}</h2>
      <p>{currentIncident ? `${currentIncident.time} 감지　·　${currentIncident.cause}　·　${elapsedMinutes}분 경과` : "최근 15분간 기준 초과 없음"}</p>
      {currentIncident ? <Button variant="outline" className={styles.alertAction} onClick={() => setSelectedTime(selectedTime ? null : currentIncident.time)}>
        {selectedTime ? "현재 시각으로" : "감지 시각 보기"}<ChevronRight size={14}/>
      </Button> : <span className={styles.healthyNote}>{city.name} 기준</span>}
    </section>

    <div className={styles.dashboardGrid}>
      <PaymentCharts city={city} sample={sample} selectedTime={selectedTime} incidentTime={currentIncident?.time} onSelect={setSelectedTime}/>
      <div className={styles.sideCards}>
        <Card className={`${styles.card} ${styles.cityCard}`} aria-labelledby="city-heading">
          <div className={styles.cardHeading}><h2 id="city-heading">도시별 서비스 상태</h2><time>{latestMinute}</time></div>
          <Table className={styles.cityTable} aria-label="도시별 서비스 상태">
            <TableHeader><TableRow><TableHead>도시</TableHead><TableHead>대여</TableHead><TableHead>반납</TableHead><TableHead>결제</TableHead></TableRow></TableHeader>
            <TableBody>{Object.values(monitoringCities).map(option => <TableRow key={option.id} data-selected={cityId === option.id} onClick={() => selectCity(option.id)}>
              <TableCell><button type="button" onClick={event => { event.stopPropagation(); selectCity(option.id); }} aria-pressed={cityId === option.id} aria-label={`${option.name} 서비스 상태 선택`}>{option.name}</button></TableCell>
              <TableCell><Status value={option.services.rental}/></TableCell><TableCell><Status value={option.services.returns}/></TableCell><TableCell><Status value={option.services.payment}/></TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </Card>
        <Card className={`${styles.card} ${styles.incidentCard}`} aria-labelledby="incident-heading">
          <div className={styles.cardHeading}><h2 id="incident-heading">{incident ? selectedTime ? "선택한 장애" : "현재 장애" : `${city.shortName} 결제 상태`}</h2><span className={styles.badge} data-healthy={!incident || incident.impact === "정상"}>{incident?.status ?? "정상"}</span></div>
          <h3 data-healthy={!incident}>{incident?.title ?? "최근 15분간 감지된 장애 없음"}</h3>
          <dl className={styles.facts}>
            <div><dt>영향 도시</dt><dd>{city.name}</dd></div>
            {incident ? <>
              <div><dt>감지 시각</dt><dd>{incident.time} KST</dd></div>
              <div><dt>{selectedTime ? incident.service === "결제 승인" ? "감지 당시 P95" : "선택 시각 결제 P95" : "최근 P95"}</dt><dd data-warning={sample.p95 > demonstrationThresholds.p95}>{sample.p95} ms</dd></div>
            </> : <>
              <div><dt>현재 응답시간</dt><dd>{sample.p95} ms</dd></div>
              <div><dt>현재 타임아웃률</dt><dd>{sample.timeouts.toFixed(1)}%</dd></div>
            </>}
          </dl>
        </Card>
      </div>
    </div>

    <Card className={`${styles.card} ${styles.history}`} aria-labelledby="history-heading">
      <div className={styles.historyHeading}><h2 id="history-heading">장애 기록</h2><p>{city.name} · 최근 15분</p></div>
      <Table className={styles.historyTable} aria-label="장애 기록">
        <TableHeader><TableRow>{["시각 (KST)", "도시", "이벤트", "서비스", "영향", "처리 상태"].map(label => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{city.incidents.map(event => <TableRow key={event.id} data-selected={selectedTime === event.time} onClick={() => setSelectedTime(event.time)}>
          <TableCell><button type="button" onClick={e => { e.stopPropagation(); setSelectedTime(event.time); }} aria-pressed={selectedTime === event.time} aria-label={`${event.time} ${event.event} 선택`}>{event.time}</button></TableCell>
          <TableCell>{city.name}</TableCell><TableCell className={styles.eventTitle}>{event.event}</TableCell><TableCell>{event.service}</TableCell><TableCell><Status value={event.impact}/></TableCell><TableCell><span className={styles.badge} data-healthy={event.impact === "정상"}>{event.status}</span></TableCell>
        </TableRow>)}</TableBody>
      </Table>
      {city.incidents.length === 0 && <p className={styles.empty}><span/>선택한 기간에 감지된 장애가 없습니다.</p>}
      <div className={styles.historyFooter}><span>{city.incidents.length ? `총 ${city.incidents.length}건` : "10:15–10:30 KST"}</span><span>{city.incidents.length ? selectedTime ? `선택한 이벤트　${selectedTime} KST` : `마지막 집계　${latestMinute} KST` : ""}</span></div>
    </Card>
    <p className="sr-only" role="status" aria-live="polite">{city.name} {sample.time} KST, 요청량 {sample.requests.toFixed(1)} req/s, P95 {sample.p95} ms, 타임아웃률 {sample.timeouts.toFixed(1)}%. {selectedTime ? "선택 시각" : "마지막 집계"}.</p>
  </div>;
}
