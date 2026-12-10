"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { screens, type Metric, type ScreenModel } from "@/lib/admin-design";
import { WorkspaceScreen } from "./workspace";
import styles from "./workspace.module.css";

const hourlyTraffic = [
  ["인증·계정", "28,500건", "7.9", "139 ms", "26건", "0.09%", "해당 없음"],
  ["대여·반납", "53,220건", "14.8", "226 ms", "95건", "0.18%", "반납 이벤트 18건"],
  ["결제", "18,480건", "5.1", "306 ms", "40건", "0.22%", "결제 이벤트 6건"],
  ["마일리지", "15,000건", "4.2", "108 ms", "18건", "0.12%", "해당 없음"],
  ["재배치 작업", "11,100건", "3.1", "121 ms", "14건", "0.13%", "해당 없음"],
  ["수요 예측", "6,900건", "1.9", "91 ms", "9건", "0.13%", "해당 없음"],
];

function metrics(values: string[], notes: string[], labels: string[]): Metric[] {
  return values.map((value, index) => ({ label: labels[index], value, note: notes[index] }));
}

function buildVariant(screenId: string, region: string, range: string, service: string) {
  const base = screens.find(screen => screen.id === (screenId === "308:7854" && region === "대전광역시" ? "308:8042" : screenId));
  if (!base) return null;
  const model = structuredClone(base);
  const strip = model.panels.find(panel => panel.kind === "metrics");
  if (screenId === "308:7854") {
    const table = model.panels.find(panel => panel.kind === "table");
    if (table) table.actions = ["전체", "서울", "대전"].map(label => ({ label, selected: region.startsWith(label) }));
  }
  if (screenId === "308:7854" && region === "전체 지자체") {
    model.id = "308:7666";
    model.name = "헬스체크";
    if (strip) strip.items = metrics(["11 / 12", "241,736회", "160회", "24회", "241,920회"], ["10:30:00 기준 · 30초 간격", "예정 검사 대비 99.924%", "응답 실패 또는 제한시간 초과", "관측 결과 미도착", "대상 12개 × 20,160회"], ["현재 정상", "7일 성공", "7일 실패", "7일 미수집", "예정 검사"]);
    const seoul = base.panels.find(panel => panel.kind === "table");
    const daejeon = screens.find(screen => screen.id === "308:8042")?.panels.find(panel => panel.kind === "table");
    const table = model.panels.find(panel => panel.kind === "table");
    if (table && seoul && daejeon) {
      table.rows = seoul.rows?.map((row, index) => ({ ...row, cells: row.cells.map((cell, column) => column === 1 ? { text: "서울 · 대전" } : column === 2 && cell.text === "실패" ? { text: "실패 포함", tone: "amber" } : column >= 3 && column <= 5 ? { text: (parseInt(cell.text.replace(/,/g, "")) + parseInt(daejeon.rows?.[index].cells[column].text.replace(/,/g, "") ?? "0")).toLocaleString() + "회" } : cell) }));
    }
  }
  if (screenId === "308:8230") {
    const hour = range === "최근 1시간";
    const payment = service === "결제";
    model.id = hour ? payment ? "308:8712" : "308:8538" : payment ? "308:8404" : "308:8230";
    const table = model.panels.find(panel => panel.kind === "table");
    if (table) {
      if (hour) table.rows = hourlyTraffic.map((row, index) => ({ id: "hour-" + index, cells: row.map(text => ({ text })) }));
      if (payment) table.rows = table.rows?.filter(row => row.cells[0].text === "결제");
      table.note = `조회 구간 ${hour ? "09:30" : "10:15"}–10:30 · ${service}`;
    }
    if (strip && (hour || payment)) strip.items = metrics(
      hour ? payment ? ["18,480건", "5.1 RPS", "306 ms", "40건", "6건"] : ["133,200건", "37.0 RPS", "306 ms", "202건", "24건"] : ["5,760건", "6.4 RPS", "286 ms", "8건", "6건"],
      ["응답 코드 전체", hour ? payment ? "18,480건 ÷ 3,600초" : "133,200건 ÷ 3,600초" : "5,760건 ÷ 900초", "결제 서비스", hour ? payment ? "오류율 0.22%" : "오류율 0.15%" : "오류율 0.14%", payment ? "결제 이벤트 6건" : "반납 18건 · 결제 6건"],
      ["총 요청", "평균 요청량", "서비스 최대 P95", "HTTP 5xx", "Kafka Lag"],
    );
    model.panels.forEach(panel => {
      if (panel.name === "전체 요청량") { panel.heading = payment ? "결제 요청량" : "전체 요청량"; panel.note = `${hour ? "5분" : "1분"} 평균 RPS · 서울과 대전 합계`; }
      if (panel.name === "응답시간 추이") panel.note = `${service} · ${hour ? "5분" : "1분"} 단위 P95`;
    });
  }
  return model;
}

export function PlatformWorkspace({ screenId }: { screenId: string }) {
  const [region, setRegion] = useState("전체 지자체");
  const [range, setRange] = useState("최근 15분");
  const [service, setService] = useState("전체 서비스");
  const [lastUpdated, setLastUpdated] = useState("10:30:00");
  const [automatic, setAutomatic] = useState(true);
  const health = screenId === "308:7854";
  const traffic = screenId === "308:8230";
  const weekly = health || screenId === "308:7486";

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("region") === "daejeon") setRegion("대전광역시");
    if (query.get("region") === "seoul") setRegion("서울특별시");
    if (query.get("range") === "60") setRange("최근 1시간");
    if (query.get("service") === "payment") setService("결제");
  }, [screenId]);

  function refresh() { setLastUpdated(new Date().toLocaleTimeString("ko-KR", { hour12: false })); }

  useEffect(() => {
    if (!automatic) return;
    const timer = window.setInterval(() => setLastUpdated(new Date().toLocaleTimeString("ko-KR", { hour12: false })), 30_000);
    return () => clearInterval(timer);
  }, [automatic]);

  function change(kind: "region" | "range" | "service", value: string) {
    if (kind === "region") setRegion(value);
    if (kind === "range") setRange(value);
    if (kind === "service") setService(value);
    const url = new URL(window.location.href);
    url.searchParams.set(kind, kind === "region" ? value === "대전광역시" ? "daejeon" : value === "서울특별시" ? "seoul" : "all" : kind === "range" ? value === "최근 1시간" ? "60" : "15" : value === "결제" ? "payment" : "all");
    window.history.replaceState(window.history.state, "", url);
  }

  const screen = buildVariant(screenId, region, range, service) as ScreenModel | null;
  if (!screen) return null;
  const toolbar = <div className={styles.filters}>
    <span>조회 조건</span>
    <label>기간　{traffic ? <select aria-label="조회 기간" value={range} onChange={event => change("range", event.target.value)}><option>최근 15분</option><option>최근 1시간</option></select> : <b>{weekly ? "최근 7일" : range}</b>}</label>
    <label>지자체　{health ? <select aria-label="지자체 선택" value={region} onChange={event => change("region", event.target.value)}><option>전체 지자체</option><option>서울특별시</option><option>대전광역시</option></select> : <b>전체 지자체</b>}</label>
    <label>서비스　{traffic ? <select aria-label="서비스 선택" value={service} onChange={event => change("service", event.target.value)}><option>전체 서비스</option><option>결제</option></select> : <b>전체 서비스</b>}</label>
    <label style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 5 }}><input type="checkbox" checked={automatic} onChange={event => setAutomatic(event.target.checked)} style={{ height: 14 }}/>자동 갱신 · 30초 주기</label>
    <Button className={styles.primary} onClick={refresh}><RefreshCw size={15}/>새로고침</Button><span aria-live="polite" style={{ fontWeight: 400, fontSize: 10 }}>갱신 {lastUpdated}</span>
  </div>;
  return <WorkspaceScreen screen={screen} toolbar={toolbar} hour={range === "최근 1시간"} payment={service === "결제"} onAction={label => {
    if (health && ["전체", "서울", "대전"].includes(label)) { change("region", label === "전체" ? "전체 지자체" : label === "서울" ? "서울특별시" : "대전광역시"); return true; }
    return false;
  }}/>;
}
