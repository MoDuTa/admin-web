"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Navigation } from "lucide-react";
import { available, stationMarkers, stationStates, stockLabel, validDetail,
  type Station, type StationDetail } from "@/lib/admin/stations";
import { date, useRead } from "./AccountParts";
import { type Props, unknownResult } from "./AssetParts";

function Capacity({ profile, row }: Props & { row: Station }) {
  const { data, feedback } = useRead<StationDetail>(profile, "stationDetail", { params: { stationId: row.stationId } });
  if (feedback) return feedback;
  if (!data || !validDetail(data, profile.tenantId, row.stationId)) return <p role="alert">{unknownResult}</p>;
  const count = available(data.inventory);
  return <>
    <p>{data.address}</p>
    <h3>{stockLabel(data.inventory)} · 거치대 {data.rackCount}개</h3>
    {count !== null && data.status === "OPERATING" && (count >= data.rackCount || count === 0) &&
      <p className="state-tag" data-state="PENDING">{count ? "거치대 수 이상" : "대여 가능 자전거 없음"}</p>}
    <p className="muted">최근 반영 {date(data.inventory.appliedAt)}</p>
  </>;
}

export function StationMap({ rows, selected, profile, select, open }: Props & {
  rows: Station[]; selected: number; select: (index: number) => void; open: (id: string) => void;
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
  const current = rows[selected];
  const counts = rows.map(row => available(row.inventory)).filter(n => n !== null);
  const total = counts.length ? counts.reduce((sum, n) => sum + n, 0).toLocaleString("ko-KR") + "대" : "확인 불가";
  return <>
    <dl className="page-totals">
      <div><dt>표시 지점</dt><dd>{rows.length}곳</dd></div>
      <div><dt>재고 확인</dt><dd>{counts.length}곳</dd></div>
      <div><dt>확인된 대여 가능 수</dt><dd>{total}</dd></div>
      <div><dt>재고 0대</dt><dd>{counts.filter(n => n === 0).length}곳</dd></div>
    </dl>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(220px,1fr)]">
      <div>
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
      </div>
      <section className="min-w-0 rounded-xl border border-[#d8e3dc] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-lg">{current.stationName}</strong>
          <span className="state-tag" data-state={current.status === "OPERATING" ? "ACTIVE" : current.status}>{stationStates[current.status]}</span>
        </div>
        <p className="muted my-1 text-xs">{current.stationId}</p>
        <p className="muted mb-3">{current.latitude}, {current.longitude}</p>
        <Capacity profile={profile} row={current}/>
        <button className="primary mt-3" onClick={() => open(current.stationId)}>대여소 상세</button>
      </section>
    </div>
  </>;
}
