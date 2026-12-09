"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Bike, CheckCircle2, ChevronLeft, ChevronRight, MapPin, Search, Truck, Users, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dialogFor, routeFor, screens, type Action, type DialogModel, type Fact, type PanelModel, type Row, type ScreenModel } from "@/lib/admin-design";
import { cityRegister } from "@/lib/city-tenants";
import { dialogValues, requiresSelectedRow, useWorkspaceStore } from "@/lib/workspace-store";
import { exceptionDialog, exceptionFacts } from "@/lib/exception-evidence";
import { inventorySeries } from "@/lib/inventory-series";
import { canEditPaymentSettings, readSession } from "@/lib/mock-auth";
import { ActionDialog } from "./action-dialog";
import { OperationTabs } from "./operation-tabs";
import styles from "./workspace.module.css";

export function StatusBadge({ children, tone }: { children: string; tone?: string }) {
  const inferred = /실패|OPEN$|도난|취소|부족|오류/.test(children) ? "red" : /대기|지연|중지|포화|HALF_OPEN/.test(children) ? "amber" : "green";
  return <span className={styles.badge} data-tone={tone ?? inferred}>{children}</span>;
}

export function FactsList({ facts }: { facts: Fact[] }) {
  return <dl className={styles.facts}>{facts.map((fact, index) => <div key={fact.label + index}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>;
}

export function TrendChart({ name, dark = false, hour = false, payment = false, region = "전체", station = "성수역 2번 출구" }: { name: string; dark?: boolean; hour?: boolean; payment?: boolean; region?: string; station?: string }) {
  const usage = /시간대별 대여/.test(name);
  const outage = /장애시간/.test(name);
  const circuit = /차단 전환/.test(name);
  const health = /헬스체크 실패/.test(name);
  const response = /응답시간/.test(name);
  const bars = usage || outage || circuit || health;
  const inventory = /재고/.test(name);
  const inventoryData = inventorySeries(station);
  const labels = inventory ? ["06시", "07시", "08시", "09시", "10시", "11시", "12시", "13시", "14시", "15시"] : usage ? ["00–04시", "04–08시", "08–12시", "12–16시", "16–20시", "20–24시"] : circuit ? ["10:15–10:20", "10:20–10:25", "10:25–10:30"] : bars ? ["12.01", "12.02", "12.03", "12.04", "12.05", "12.06", "12.07"] : hour ? ["09:30", "09:50", "10:10", "10:30"] : ["10:15", "10:20", "10:25", "10:30"];
  const failureSeoul = [8, 12, 16, 10, 19, 13, 34];
  const failureDaejeon = [3, 4, 6, 4, 11, 7, 13];
  const values = usage ? [110, 407, 271, 203, 309, 370] : circuit ? [1, 1, 2] : outage ? [0, 3, 0, 4, 2, 0, 9] : health ? region.includes("대전") ? failureDaejeon : region.includes("서울") ? failureSeoul : failureSeoul.map((value, index) => value + failureDaejeon[index]) : inventory ? inventoryData.samples : response ? [122, 130, 143, 139, 147, 160, 181, 175, 218, hour ? 306 : 286, 251, 232, 219, 188, 176] : payment ? [4, 5, 4, 6, 8, 7, 5, 9, 10, 8, 6, 5, 6, 7, 6] : [34, 33, 36, 38, 41, 45, 40, 43, 54, 61, 49, 41, 34, 32, 31];
  const secondary = usage ? [82, 369, 248, 227, 319, 406] : outage ? [1, 0, 0, 2, 0, 1, 3] : null;
  const max = usage ? 500 : circuit ? 2 : outage ? 10 : health ? 50 : inventory ? inventoryData.capacity : response ? 320 : payment ? 12 : 70;
  const plottedValues = hour && !bars && !inventory && !response ? values.map(value => Number((value * (payment ? .71 : 54 / 61)).toFixed(1))) : values;
  const points = plottedValues.map((value, index) => `${36 + index * 602 / (values.length - 1)},${155 - value / max * 125}`).join(" ");
  const color = health ? "#ffbe4a" : dark ? "#58dbab" : "#087a63";
  return <div className={styles.chart} data-dark={dark} data-usage={usage} role="img" aria-label={`${name}: ${plottedValues.join(", ")}${secondary ? ` / ${secondary.join(", ")}` : ""}`}>
    <svg viewBox="0 0 660 195" preserveAspectRatio="none" aria-hidden="true">
      {[0, 1, 2].map(index => <g key={index}><line x1="36" x2="638" y1={30 + index * 62.5} y2={30 + index * 62.5} stroke="currentColor" opacity=".16"/><text x="26" y={34 + index * 62.5} textAnchor="end">{max - index * max / 2}</text></g>)}
      {bars ? values.map((value, index) => <g key={index}><rect x={36 + (index + .5) * 602 / values.length - (secondary ? 18 : 9)} y={155 - value / max * 125} width="17" height={value / max * 125} rx="2" fill={color}/>{secondary && <rect x={36 + (index + .5) * 602 / values.length + 3} y={155 - secondary[index] / max * 125} width="17" height={secondary[index] / max * 125} rx="2" fill={dark ? "#a2d6ea" : "#82a9c7"}/>}</g>) : <>
        <polygon points={`36,155 ${points} 638,155`} fill={dark ? "#51e0ad" : "#087f67"} opacity=".1"/>
        <polyline points={points} fill="none" stroke={dark ? "#51e0ad" : "#087f67"} strokeWidth="2.5" strokeLinejoin="round"/>
        {inventory && <line x1="237" x2="237" y1="25" y2="155" stroke="#b07c32" strokeDasharray="4 4"/>}
      </>}
      {labels.map((label, index) => <text key={label} x={bars ? 36 + (index + .5) * 602 / labels.length : 36 + index * 602 / (labels.length - 1)} y="180" textAnchor={bars ? "middle" : index === 0 ? "start" : index === labels.length - 1 ? "end" : "middle"}>{label}</text>)}
    </svg>
    {secondary && <p className={styles.chartLegend}><span style={{ color }}>{usage ? "■ 대여" : "■ 서울"}</span><span style={{ color: dark ? "#a2d6ea" : "#82a9c7" }}>{usage ? "■ 반납" : "■ 대전"}</span></p>}
  </div>;
}

function Donut({ value = "11 / 12", title = "현재 정상" }: { value?: string; title?: string }) {
  const percent = value.includes("/") ? Number(value.split("/")[0]) / Number(value.split("/")[1]) * 100 : parseFloat(value);
  return <div className={styles.donut} style={{ background: `conic-gradient(#087f67 0 ${percent}%, #e49355 ${percent}% 100%)` }}><div><strong>{value}</strong><small>{title}</small></div></div>;
}

const darkCharts = new Set(["요청량 추이", "결제 응답시간", "일별 장애시간", "일별 헬스체크 실패", "전체 요청량", "응답시간 추이", "구간별 차단 전환"]);

function MetricCard({ panel }: { panel: PanelModel }) {
  const Icon = /대여소|예상/.test(panel.label ?? "") ? MapPin : /자전거|대여/.test(panel.label ?? "") ? Bike : /차량|작업/.test(panel.label ?? "") ? Truck : /정비/.test(panel.label ?? "") ? Wrench : Users;
  return <Card className={styles.metric} data-dark={panel.dark}><p>{panel.label}</p><strong>{panel.value}<small>{panel.unit}</small></strong>{panel.note && <span>{panel.note}</span>}{panel.dark !== undefined && <i><Icon size={19} strokeWidth={1.6}/></i>}</Card>;
}

function TablePanel({ panel, rows, selected, onSelect, onVisible, renderAction }: {
  panel: PanelModel; rows: Row[]; selected?: string; onSelect: (row: Row) => void;
  onVisible?: (row: Row | undefined) => void; renderAction: (action: Action, panel?: PanelModel) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const primaryStatus = panel.columns?.findIndex(column => /상태|결과/.test(column.text)) ?? -1;
  const statusIndex = primaryStatus >= 0 ? primaryStatus : panel.columns?.findIndex(column => /유형|연동 방식/.test(column.text)) ?? -1;
  const options = [...new Set(rows.map(row => row.cells[statusIndex]?.text).filter(Boolean))];
  const matching = rows.filter(row => row.cells.some(cell => cell.text.toLowerCase().includes(query.toLowerCase())) && (!filter || row.cells[statusIndex]?.text === filter));
  const hasSearch = Boolean(panel.controls?.length);
  const cityList = panel.id === cityRegister.id;
  const pageSize = cityList ? 5 : Math.max(panel.rows?.length ?? 5, 5);
  const current = Math.min(page, Math.max(0, Math.ceil(matching.length / pageSize) - 1));
  const visible = matching.slice(current * pageSize, (current + 1) * pageSize);

  function changePage(nextPage: number) {
    setPage(nextPage);
    onVisible?.(matching[nextPage * pageSize]);
  }

  function updateFilter(nextQuery: string, nextFilter: string) {
    setQuery(nextQuery); setFilter(nextFilter); setPage(0);
    onVisible?.(rows.find(row => row.cells.some(cell => cell.text.toLowerCase().includes(nextQuery.toLowerCase())) && (!nextFilter || row.cells[statusIndex]?.text === nextFilter)));
  }

  return <Card className={styles.panel} data-table="true" style={{ minHeight: panel.height }}>
    <div className={styles.panelHeading}><div><h2>{panel.heading}</h2>{panel.note && <p>{panel.note}</p>}</div><div className={styles.inlineActions}>{panel.actions.map(action => renderAction(action, panel))}</div></div>
    {hasSearch && <div className={styles.tableFilters}>
      <label className={styles.search}><Search size={15}/><Input type="search" aria-label={panel.controls?.find(control => control.kind === "search")?.label ?? "검색"} placeholder={panel.controls?.find(control => control.kind === "search")?.label ?? "검색"} value={query} onChange={event => updateFilter(event.target.value, filter)}/></label>
      {statusIndex >= 0 && <select aria-label={panel.heading + " 필터"} value={filter} onChange={event => updateFilter(query, event.target.value)}><option value="">{panel.controls?.find(control => control.kind === "select")?.label ?? "전체 보기"}</option>{options.map(option => <option key={option}>{option}</option>)}</select>}
    </div>}
    <Table className={styles.table} aria-label={panel.heading}>
      <TableHeader><TableRow>{panel.columns?.map(column => <TableHead key={column.text}>{column.text}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{visible.map(row => <TableRow key={row.id} data-selected={selected === row.id} onClick={() => onSelect(row)}>
        {row.cells.map((cell, index) => <TableCell key={index}>{index === 0 ? <button onClick={event => { event.stopPropagation(); onSelect(row); }} aria-pressed={selected === row.id}>{cell.text.split("\n").map((line, lineIndex) => lineIndex ? <small key={lineIndex}>{line}</small> : <span key={lineIndex}>{line}</span>)}</button> : cell.tone ? <StatusBadge tone={cell.tone}>{cell.text}</StatusBadge> : panel.columns?.[index]?.text === "거치율" ? <span className={styles.occupancy}><progress value={parseInt(cell.text)} max="100"/>{cell.text}</span> : cell.text}</TableCell>)}
      </TableRow>)}{visible.length === 0 && <TableRow><TableCell colSpan={panel.columns?.length} className={styles.empty}>검색 조건에 맞는 항목이 없습니다.</TableCell></TableRow>}</TableBody>
    </Table>
    {(panel.footer || hasSearch) && <div className={styles.pagination}><span>{cityList ? `참여 지자체 ${matching.length}곳 중 ${visible.length}곳` : query || filter || rows.length !== panel.rows?.length ? `전체 ${matching.length}건 중 ${matching.length ? current * pageSize + 1 : 0}–${current * pageSize + visible.length}건` : panel.footer}</span>
      {hasSearch && <div><button aria-label="이전 페이지" disabled={current === 0} onClick={() => changePage(current - 1)}><ChevronLeft size={14}/></button><strong>{current + 1}</strong><button aria-label="다음 페이지" disabled={(current + 1) * pageSize >= matching.length} onClick={() => changePage(current + 1)}><ChevronRight size={14}/></button></div>}
    </div>}
  </Card>;
}

export function WorkspaceScreen({ screen, toolbar, onAction, hour = false, payment = false }: {
  screen: ScreenModel; toolbar?: ReactNode; onAction?: (label: string, panel?: PanelModel) => boolean;
  hour?: boolean; payment?: boolean;
}) {
  const router = useRouter();
  const { state, save, error: storageError, reload } = useWorkspaceStore(screen.name === "작업 관리");
  const table = screen.panels.find(panel => panel.kind === "table");
  const detail = screen.panels.find(panel => panel.kind === "detail");
  const initial = table?.rows?.find(row => detail?.title?.includes(row.cells[0].text.split("\n")[0])) ?? table?.rows?.[0];
  const [selectedId, setSelectedId] = useState<string | undefined>(initial?.id);
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<DialogModel | null>(null);
  const [dialogValuesOverride, setDialogValuesOverride] = useState<Record<string, string>>({});
  const [dialogRow, setDialogRow] = useState<Row | undefined>();
  const [canEditPG, setCanEditPG] = useState(false);
  const [peek, setPeek] = useState<{ title: string; facts: Fact[] } | null>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const station = filters["성수역 2번 출구"] ?? "성수역 2번 출구";
  const tableRows = table ? state.rows[table.id] ?? table.rows ?? [] : [];
  const cityRows = state.rows[cityRegister.id] ?? cityRegister.rows ?? [];
  function cityMetric(label?: string) {
    if (label === "참여 지자체") return cityRows.length;
    const status = label === "운영 중지" ? "중지" : label;
    if (!["운영 중", "준비 중", "중지"].includes(status ?? "")) return undefined;
    return cityRows.filter(row => row.cells[3].text.replace("운영 중지", "중지") === status).length;
  }
  const selected = tableRows.find(row => row.id === selectedId);
  const banner = screen.panels.find(panel => panel.name === "서울 결제 장애 및 지자체 현황");
  const rows = new Map<number, PanelModel[]>();
  screen.panels.filter(panel => panel !== banner).forEach(panel => rows.set(panel.y, [...(rows.get(panel.y) ?? []), panel]));

  useEffect(() => {
    try { setCanEditPG(canEditPaymentSettings(readSession())); } catch { setCanEditPG(false); }
    const item = new URLSearchParams(window.location.search).get("item");
    if (!item) return;
    const row = table?.rows?.find(candidate => candidate.cells.some(cell => cell.text.includes(item)));
    if (row) setSelectedId(row.id);
    if (screen.name === "재고·예측 현황") setFilters({ "성수역 2번 출구": ["성수역 2번 출구", "뚝섬역 5번 출구", "서울숲 동문"].find(station => station.includes(item)) ?? item });
  }, [screen.name, table]);

  function filteredRows(panel: PanelModel) {
    return (state.rows[panel.id] ?? panel.rows ?? []).filter(row => Object.entries(filters).every(([label, value]) => {
      if (value.startsWith("전체") || /시간별|일별|최근|년|월/.test(value)) return true;
      if (/거래 유형/.test(label)) return row.cells.some(cell => cell.text === value);
      if (/대여소/.test(label)) return row.cells.some(cell => cell.text.includes(value));
      if (value === "미납 잔액 있음") return !row.cells.some(cell => /납부 완료|^0원$/.test(cell.text));
      return true;
    }));
  }

  function filterOptions(label: string) {
    if (/거래 유형/.test(label)) return [label, ...new Set(tableRows.map(row => row.cells[1]?.text).filter(Boolean))];
    if (/대여소|출구/.test(label)) return [...new Set([label, "전체 대여소", "성수역 2번 출구", "뚝섬역 5번 출구", "서울숲 동문", "왕십리역 광장", "금호역 1번 출구"])];
    if (label === "시간별") return ["시간별", "일별"];
    if (label === "최근 7일") return ["최근 7일", "오늘", "최근 30일"];
    if (label.includes("월")) return [label, "2026년 12월"];
    if (label.includes("미납")) return [label, "전체 이용자"];
    return [label];
  }

  function trigger(label: string, panel?: PanelModel) {
    if (onAction?.(label, panel)) return;
    const modal = dialogFor(label, screen.name);
    if (modal) {
      if (requiresSelectedRow(modal, table) && !selected) { setNotice("목록에서 변경할 항목을 먼저 선택해 주세요."); return; }
      if (modal.title === "PG 설정 변경" && !canEditPG) { setNotice("대표 관리자만 PG 설정을 변경할 수 있습니다."); return; }
      const contextual = modal.title === "예외 보정 검토" && selected ? exceptionDialog(modal, selected) : modal;
      setDialogRow(selected);
      const values = { ...Object.fromEntries((state.details[modal.id] ?? []).map(fact => [fact.label, fact.value])), ...dialogValues(contextual, table, selected) };
      if (modal.title === "작업 재배정" && selected) {
        const facts = state.details[selected.id] ?? (selected.id === initial?.id ? detail?.facts : []) ?? [];
        const currentPair = facts.find(fact => fact.label === "기사 / 차량")?.value;
        if (currentPair) values["새 기사 / 차량"] = currentPair;
        else delete values["새 기사 / 차량"];
      }
      setDialogValuesOverride(values);
      setDialog(contextual); return;
    }
    const destination = routeFor(label, screen.role);
    if (destination) { router.push(destination); return; }
    const special: Record<string, string> = {
      "상세 보기": panel?.name.includes("헬스") ? "/platform/health" : "/platform/circuit",
      "트래픽": "/platform/traffic", "서킷 상태": "/platform/circuit", "전체 작업": "/seoul/tasks",
      "신고 기록": "/seoul/reports", "작업 목록": "/seoul/tasks", "대여 기록": "/seoul/transactions",
    };
    const normalized = label.replace(/\s*[›〉]$/, "").trim();
    if (special[normalized]) router.push(special[normalized]);
    else setNotice(label + " 확인 완료");
  }

  function renderAction(action: Action, panel?: PanelModel) {
    const modal = dialogFor(action.label, screen.name);
    const disabled = modal && ((requiresSelectedRow(modal, table) && !selected) || (modal.title === "PG 설정 변경" && !canEditPG));
    return <Button key={action.id ?? action.label} aria-pressed={action.selected} disabled={Boolean(disabled)} variant={action.primary ? "default" : "outline"} className={action.primary ? styles.primary : styles.action} onClick={() => trigger(action.label, panel)}>{action.label}</Button>;
  }

  function select(row: Row, panel: PanelModel) {
    if (panel.id === table?.id && detail) { setSelectedId(row.id); return; }
    if (screen.role === "platform" && /운영시간|운영 기록|백엔드 서비스/.test(panel.name)) { router.push(`/platform/health?region=${row.cells[0].text.includes("대전") ? "daejeon" : "seoul"}`); return; }
    if (screen.role === "platform" && /차단|연동별|검사 현황/.test(panel.name) && row.cells.some(cell => /결제|OPEN|실패/.test(cell.text))) { router.push("/platform/incidents"); return; }
    if (screen.name === "현장 작업·스캔") { router.push("/seoul/bicycle-status"); return; }
    if (screen.name === "대여·반납 예외") { router.push(row.cells.some(cell => /잠금 해제/.test(cell.text)) ? "/seoul/unlock-correction" : "/seoul/return-correction"); return; }
    setSelectedId(row.id);
    setPeek({ title: row.cells[0].text, facts: panel.columns?.map((column, index) => ({ label: column.text, value: row.cells[index].text })) ?? [] });
  }

  function panelContent(panel: PanelModel): ReactNode {
    if (panel.name === "실시간 헬스체크") return <div className={styles.healthSummary}><Donut/><FactsList facts={[{ label: "정상", value: "11곳" }, { label: "실패", value: "1곳" }, { label: "미수집", value: "0곳" }]}/></div>;
    if (panel.name === "최근 7일 검사 결과") return <div className={styles.healthSummary}><Donut value={screen.name.includes("대전") ? "99.954%" : screen.name.includes("서울") ? "99.894%" : "99.924%"} title="성공률"/><FactsList facts={(screen.panels.find(item => item.kind === "metrics")?.items ?? []).slice(1, 4).map(item => ({ label: item.label.replace("7일 ", ""), value: item.value }))}/></div>;
    if (panel.kind === "chart" || /재고 추이|전체 요청량|결제 요청량|결제 응답시간/.test(panel.name)) return <><TrendChart name={panel.name} dark={darkCharts.has(panel.name)} hour={hour} payment={payment} region={screen.name} station={station}/>{panel.name === "재고 추이" && <p className={styles.paragraph}>{inventorySeries(station).description} · 목업 데이터</p>}</>;
    if (panel.name === "최근 7일 가용률") return <div className={styles.availability}>{[["서울", "정상 167시간 39분", "99.79%"], ["대전", "정상 167시간 53분", "99.93%"]].map(([city, time, rate]) => <div key={city}><strong>{city}</strong><small>{time}</small><b>{rate}</b><progress value={parseFloat(rate)} max={100}/></div>)}</div>;
    if (panel.name === "서비스별 P95") return <div className={styles.serviceBars}>{[["결제", 286], ["대여·반납", 214], ["인증·계정", 128], ["재배치 작업", 113]].map(([label, value]) => <div key={label}><span>{label}</span><progress value={Number(value)} max="300"/><b>{value} ms</b></div>)}<p>전체 6개 서비스 중 4개 표시</p></div>;
    if (panel.name === "서킷 브레이커" && screen.name === "운영진 대시보드") return <><div className={styles.smallMetrics}><div>차단 전환<strong>4회</strong></div><div>차단된 요청<strong>48건</strong></div></div><p className={styles.circuit}><StatusBadge>OPEN</StatusBadge> 서울 · 결제 승인</p><small>최근 차단 전환 10:28:42</small></>;
    if (panel.name === "결제대행사 연동 정보") {
      const saved = state.details["290:14631"] ?? [];
      return <div className={styles.pgFields}><StatusBadge>연결됨</StatusBadge>{[["결제대행사", "서울시 계약 PG"], ["연동 환경", "테스트"], ["가맹점 ID", "moduta_seoul_test"], ["인증 키", "•••• •••• •••• ••••"]].map(([label, fallback]) => <label key={label}>{label}<Input readOnly value={label === "인증 키" ? fallback : saved.find(fact => fact.label === label)?.value ?? fallback}/></label>)}<p>대표 관리자만 연결 정보를 변경할 수 있습니다.</p></div>;
    }
    if (panel.kind === "detail") {
      if (!table) return <><FactsList facts={panel.facts ?? []}/>{panel.paragraphs?.map(paragraph => <p className={styles.paragraph} key={paragraph.text}>{paragraph.text}</p>)}</>;
      if (!selected) return <p className={styles.empty}>목록에서 항목을 선택해 주세요.</p>;
      const sameAsDesign = selected.id === initial?.id;
      const savedFacts = state.details[selected.id];
      const edited = screen.name === "대여·반납 예외"
        ? savedFacts?.filter(fact => !/^(예외 번호|예외 유형|자전거 ID|신고 시각|실제 잠금 시각|확인 근거)$/.test(fact.label))
        : savedFacts;
      const originalFacts = screen.name === "대여·반납 예외" ? exceptionFacts(selected) : sameAsDesign ? panel.facts ?? [] : table?.columns?.slice(1).map((column, index) => ({ label: column.text, value: selected.cells[index + 1].text })) ?? [];
      const facts = edited ? [...originalFacts.filter(fact => !edited.some(change => change.label === fact.label)), ...edited] : originalFacts;
      const title = selected.cells[0].text.split("\n")[0];
      const subtitle = table.id === cityRegister.id ? selected.cells[1].text + "  ·  단위 테넌트"
        : sameAsDesign ? panel.subtitle || selected.cells[0].text.split("\n")[1] : selected.cells[0].text.split("\n")[1];
      const status = selected.cells.find(cell => cell.tone)?.text;
      return <>
        <h3 className={styles.detailTitle}>{sameAsDesign && !edited ? panel.title ?? title : title}</h3>
        <p className={styles.detailSubtitle}>{subtitle}</p>
        {status && <StatusBadge>{status}</StatusBadge>}
        {panel.name === "선택한 대여소 상세" && <div className={styles.rack}><div><span>대기 재고</span><b>{selected.cells[1].text}대</b></div><div className={styles.rackGrid}>{Array.from({ length: Number(selected.cells[1].text.split("/")[1]) || 24 }, (_, index) => <i key={index} data-filled={index < (parseInt(selected.cells[1].text) || 0)}/>)}</div><small>● 자전거　　○ 빈 거치대</small></div>}
        <FactsList facts={facts}/>
        {sameAsDesign && !edited && panel.paragraphs?.filter(paragraph => paragraph.text !== selected.cells[0].text.split("\n")[0]).map(paragraph => <p className={styles.paragraph} key={paragraph.text}>{paragraph.text}</p>)}
        {state.outcomes[selected.id] && <p className={styles.saved} role="status">{state.outcomes[selected.id]}</p>}
      </>;
    }
    return <>
      {panel.name === "최근 연결 결과" && <div className={styles.successBox}><CheckCircle2/><strong>연결 정상</strong><small>{state.outcomes["290:14651"] ? "방금 확인" : "2026.12.03 08:45"}</small></div>}
      {Boolean(panel.blocks?.length) && <div className={styles.blocks}>{panel.blocks?.map(block => <div key={block.name}><strong>{block.texts[0] ?? block.name}</strong>{block.texts.slice(1).map((text, index) => <span key={index}>{text}</span>)}</div>)}</div>}
      {Boolean(panel.facts?.length) && <FactsList facts={panel.facts ?? []}/>}
      {panel.paragraphs?.map(paragraph => <p className={styles.paragraph} style={{ fontSize: Math.min(paragraph.size, 23) }} key={paragraph.text}>{paragraph.text}</p>)}
    </>;
  }

  return <div className={styles.workspace} data-platform={screen.role === "platform"} data-screen-id={screen.id}>
    <header className={styles.heading}><div><h1>{screen.title}</h1><p>{screen.subtitle}</p></div><div className={styles.headingActions}>{screen.actions.filter(action => action.label !== "요청량 추이").map(action => renderAction(action))}</div></header>
    <OperationTabs/>
    {storageError && <div role="alert" className={styles.error}>{storageError} <Button variant="outline" onClick={reload}>다시 조회</Button></div>}
    {banner && <div className={styles.incidentBanner}><div><StatusBadge tone="amber">대응 중 1건</StatusBadge><h2>서울 이용권 결제 승인 지연</h2><p>10:28 감지　·　PG 응답시간 초과　<Button onClick={() => trigger("장애 기록 열기")}>장애 기록 보기 ›</Button></p></div><div className={styles.bannerRegions}><small>지자체 서비스 상태</small><p>• 서울특별시 <b>결제 지연</b></p><p>• 대전광역시 <b>정상</b></p></div></div>}
    {toolbar ?? (screen.filters.length > 0 && <div className={styles.filters}>{screen.filters.map(filter => <select key={filter.label} aria-label={filter.label} value={filters[filter.label] ?? filter.value} onChange={event => {
      const value = event.target.value;
      setFilters(previous => ({ ...previous, [filter.label]: value }));
      if (table && /거래 유형|대여소/.test(filter.label)) setSelectedId(tableRows.find(row => value.startsWith("전체") || row.cells.some(cell => cell.text.includes(value)))?.id);
    }}>{filterOptions(filter.label).map(option => <option key={option}>{option}</option>)}</select>)}</div>)}
    {Array.from(rows).sort(([first], [second]) => first - second).map(([position, panels]) => <div key={position} className={styles.panelRow} style={{ "--columns": panels.map(panel => `minmax(0, ${panel.width}fr)`).join(" ") } as CSSProperties}>
      {panels.map(panel => {
        if (panel.kind === "metric" && (table?.id === cityRegister.id || screen.name === "운영 상태 변경")) {
          const count = cityMetric(panel.label);
          if (count !== undefined) return <MetricCard key={panel.id} panel={{ ...panel, value: count + "곳" }}/>;
        }
        if (panel.kind === "metric") return <MetricCard key={panel.id} panel={panel.label === "처리 상태" && !table && (state.outcomes["290:15091"] || state.outcomes["290:15109"]) ? { ...panel, value: state.outcomes[screen.name.includes("반납") ? "290:15091" : "290:15109"] ?? panel.value } : panel}/>;
        if (panel.kind === "metrics") return <Card className={styles.metricStrip} key={panel.id} style={{ "--metric-columns": panel.items?.length ?? 5 } as CSSProperties}>{panel.items?.map(item => {
          const contents = <><p>{item.label}</p><strong>{item.value}</strong><small>{item.note}</small></>;
          return panel.actions.some(action => action.label === item.label) ? <button key={item.label} onClick={() => trigger(item.label, panel)}>{contents}</button> : <div key={item.label}>{contents}</div>;
        })}</Card>;
        if (panel.kind === "table") return <TablePanel key={panel.id} panel={panel} rows={filteredRows(panel)} selected={panel.id === table?.id ? selectedId : undefined} onSelect={row => select(row, panel)} onVisible={panel.id === table?.id ? row => setSelectedId(row?.id) : undefined} renderAction={renderAction}/>;
        const topActions = screen.role === "platform" ? panel.actions : [];
        const bottomActions = screen.role === "platform" ? [] : panel.actions;
        return <Card key={panel.id} className={styles.panel} data-dark={darkCharts.has(panel.name)} style={{ minHeight: panel.height }}>
          <div className={styles.panelHeading}><div><h2>{panel.heading}</h2>{panel.note && <p>{panel.name === "재고 추이" ? `${station} · 거치대 ${inventorySeries(station).capacity}개` : panel.note}</p>}</div><div className={styles.inlineActions}>{topActions.map(action => renderAction(action, panel))}</div></div>
          {panel.name === "재고 추이" && Object.values(filters).length > 0 && <p className={styles.filterSummary}>{Object.values(filters).join(" · ")}</p>}
          {panelContent(panel)}
          {bottomActions.length > 0 && <div className={styles.panelActions}>{bottomActions.map(action => renderAction(action, panel))}</div>}
        </Card>;
      })}
    </div>)}
    {notice && <div className={styles.toast} role="status">{notice}<button aria-label="알림 닫기" onClick={() => setNotice("")}>×</button></div>}
    {dialog && <ActionDialog model={dialog} initialValues={dialogValuesOverride} onClose={() => setDialog(null)} onConfirm={async values => { const outcome = await save(dialog, values, table, dialogRow); setNotice(dialog.title + " · " + outcome); }}/>}
    {peek && <ActionDialog model={{ id: "selected", title: peek.title, role: screen.role, note: "선택한 항목 상세", fields: [], facts: peek.facts, confirm: "확인" }} onClose={() => setPeek(null)} onConfirm={() => setPeek(null)}/>}
  </div>;
}

export function AdminWorkspace({ screenId }: { screenId: string }) {
  const screen = screens.find(candidate => candidate.id === screenId);
  return screen ? <WorkspaceScreen key={screen.id} screen={screen}/> : null;
}
