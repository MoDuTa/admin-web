"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Bike, CircleCheck, CircleHelp, CircleMinus, MapPin, Navigation } from "lucide-react";
import { NaverMap } from "@/components/NaverMap";
import { inventoryLabels, inventoryMap, stationSnapshot } from "@/lib/admin/inventory-map";
import { hasCoordinates, available, stationMarkers, stationStates, stockLabel, validDetail,
  type Station, type StationDetail } from "@/lib/admin/stations";
import { date, useRead } from "./AccountParts";
import { type Props, unknownResult } from "./AssetParts";

function InventoryLegend() {
  return <div className="map-legend">
    <span data-tone="stock">재고</span><span data-tone="empty">0대</span>
    <span data-tone="unknown">미확인</span><span data-tone="inactive">비운영</span>
    <span data-tone="cluster">묶음</span>
  </div>;
}

function Distribution({ rows, selected, select }: {
  rows: Station[]; selected: number; select: (index: number) => void;
}) {
  const map = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(7);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setColumns(Math.max(3, Math.floor(entry.contentRect.width / 45)));
    });
    observer.observe(map.current!);
    return () => observer.disconnect();
  }, []);
  const markers = useMemo(() => stationMarkers(rows, columns), [rows, columns]);
  return <>
    <div ref={map} className="relative aspect-[2/1] rounded-xl border border-[#cadfd5] bg-[#eff7f1]"
      role="group" aria-label="대여소 좌표 지도" style={{ backgroundSize: "8% 16%",
        backgroundImage: "linear-gradient(#dbe9e1 1px, transparent 1px),linear-gradient(90deg,#dbe9e1 1px,transparent 1px)" }}>
      <span className="muted absolute right-2 top-1 flex items-center gap-1 text-xs"><Navigation size={12} className="-rotate-45"/>북</span>
      {markers.map(({ x, y, indexes }) => {
        const active = indexes.includes(selected);
        const row = rows[active ? selected : indexes[0]];
        const count = available(row.inventory);
        const group = indexes.length > 1;
        const label = group ? "인접 대여소 " + indexes.length + "곳 · 다음 지점 선택" :
          row.stationName + " · " + stockLabel(row.inventory);
        return <button key={indexes[0]} className="absolute grid place-items-center" aria-pressed={active}
          aria-label={label} title={label} onClick={() => select(indexes[(indexes.indexOf(selected) + 1) % indexes.length])}
          style={{ top: y + "%", left: x + "%", transform: "translate(-50%,-50%)",
            minHeight: 32, height: 32, minWidth: 32, padding: "0 4px", borderRadius: "50%", fontSize: 12,
            zIndex: active ? 1 : undefined, boxShadow: active ? "0 0 0 4px #075c4d32" : "0 2px 5px #052a2120",
            border: "2px solid " + (group ? "#236da7" : count === null ? "#7a8e84" : count === 0 ? "#d96032" : "#128061") }}>
          {group ? indexes.length : <MapPin size={16}/>}
        </button>;
      })}
    </div>
    <p className="muted mt-2 text-xs">등록 좌표 기준 · 주황은 0대, 회색은 수량 미확인입니다. 파란 숫자를 누르면 인접 지점을 차례로 선택합니다.</p>
  </>;
}

function StationInfo({ profile, row, open, refreshList }: Props & {
  row: Station; open: (id: string) => void; refreshList: () => void;
}) {
  const { data, feedback, refresh } = useRead<StationDetail>(profile, "stationDetail", { params: { stationId: row.stationId } });
  const detail = data && validDetail(data, profile.tenantId, row.stationId) ? data : null;
  const current = detail ?? row;
  const count = available(current.inventory);
  return <section className="map-info" aria-label="선택한 대여소">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-semibold text-[#075c4d]">선택한 대여소</span>
      <span className="state-tag" data-state={current.status === "OPERATING" ? "ACTIVE" : current.status}>
        {stationStates[current.status]}
      </span>
    </div>
    <strong className="mt-3 block text-xl tracking-tight">{current.stationName}</strong>
    <p className="muted mt-1 break-all text-xs">{current.stationId}</p>
    {feedback ?? (detail ? <>
      <p className="mt-3 flex items-start gap-1"><MapPin className="mt-1 shrink-0" size={15}/>{detail.address}</p>
      <h3>{stockLabel(detail.inventory)} · 거치대 {detail.rackCount}개</h3>
      {count !== null && detail.status === "OPERATING" && (count >= detail.rackCount || count === 0) &&
        <span className="state-tag" data-state="PENDING">{count ? "거치대 수 이상" : "대여 가능 자전거 없음"}</span>}
      <dl>
        <div><dt>재고 상태</dt><dd>{inventoryLabels[detail.inventory.status]}</dd></div>
        <div><dt>재고 기준</dt><dd>{date(detail.inventory.stockChangedAt)}</dd></div>
        <div><dt>{detail.inventory.status === "DELAYED" ? "마지막 정상 반영" : "최근 반영"}</dt><dd>{date(detail.inventory.appliedAt)}</dd></div>
        <div><dt>위도 · 경도</dt><dd>{detail.latitude}, {detail.longitude}</dd></div>
      </dl>
      {stationSnapshot(detail) !== stationSnapshot(row) && <div role="status">
        목록과 상세 정보가 다릅니다. 지도와 집계는 목록 기준입니다.
        <button onClick={refreshList}>목록 다시 조회</button>
      </div>}
      {detail.inventory.status === "READ_FAILED" && <button onClick={refresh}>재고 재조회</button>}
    </> : <div role="alert">{unknownResult} <button onClick={refresh}>상세 재조회</button></div>)}
    <button className="primary" onClick={() => open(row.stationId)}>대여소 상세</button>
  </section>;
}

export function StationMap({ rows, selected, profile, select, open, focus, inventory, complete, loading, filter, refreshList }: Props & {
  rows: Station[]; selected: number; select: (index: number) => void; open: (id: string) => void;
  focus: { id: string } | null; inventory: boolean; complete: boolean; loading: boolean;
  filter: { keyword: string; status: string; stock: string }; refreshList: () => void;
}) {
  const current = rows[selected];
  const { points, known, unknown, empty, total } = useMemo(() => inventoryMap(rows), [rows]);
  const locations = useMemo(() => rows.filter(hasCoordinates), [rows]);
  const positions = useMemo(() => new Map(rows.map((row, index) => [row.stationId, index])), [rows]);
  const choose = (id: string) => {
    const index = positions.get(id);
    if (index !== undefined) select(index);
  };
  const label = (id: string) => {
    const row = rows[positions.get(id)!];
    return [row.stationName, stationStates[row.status], stockLabel(row.inventory)].join(" · ");
  };
  const filtered = !!(filter.keyword || filter.status || filter.stock);
  const distribution = <Distribution rows={locations} selected={locations.indexOf(current)}
    select={index => choose(locations[index].stationId)}/>;
  const number = (n: number) => n.toLocaleString("ko-KR");

  return <>
    <p className="muted text-sm">
      {!complete && "부분 집계 · 수신한 지점 중 "}
      {filtered ? "검색 조건에 맞는 대여소 기준" : complete ? "관할 전체 대여소 기준" : "관할 대여소 기준"}
    </p>
    <dl className="page-totals inventory-totals">
      <div><dt><Bike/>확인된 재고 합계</dt><dd>{total !== null ? number(total) + "대" : "확인 불가"}</dd></div>
      <div><dt><MapPin/>조회 대여소</dt><dd>{number(rows.length)}곳</dd></div>
      <div><dt><CircleCheck/>재고 확인</dt><dd>{number(known)}곳</dd></div>
      <div><dt><CircleMinus/>재고 0대</dt><dd>{number(empty)}곳</dd></div>
      <div><dt><CircleHelp/>재고 미확인</dt><dd>{number(unknown)}곳</dd></div>
    </dl>
    {locations.length < rows.length &&
      <p role="alert">좌표를 확인할 수 없는 {rows.length - locations.length}곳은 목록과 집계에만 포함했습니다.</p>}
    <div className="inventory-layout">
      <div className="min-w-0">
        {!locations.length ? <p className="muted">지도에 표시할 좌표가 없습니다.</p> : inventory ?
          <NaverMap points={points} selectedId={current.stationId} select={choose}
            label={label} legend={<InventoryLegend/>} focus={focus} loading={loading} search={filter} fallback={distribution}/> : distribution}
      </div>
      <StationInfo key={stationSnapshot(current)} profile={profile} row={current} open={open} refreshList={refreshList}/>
    </div>
  </>;
}
