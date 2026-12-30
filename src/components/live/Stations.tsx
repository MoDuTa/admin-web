"use client";

import { RegionalPanel } from "./RegionalPanel";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Menu } from "@/lib/admin/navigation";
import { forecastStatus } from "@/lib/admin/field";
import { call, RequestError } from "@/lib/admin/client";
import { inventoryLabels, stockMatches } from "@/lib/admin/inventory-map";
import { collectStations, hasCoordinates, validInventoryRow, localBeacon, stationStates, stockLabel, validStation,
  type Station, type Beacon, type Position } from "@/lib/admin/stations";
import { date, usePages, values } from "./AccountParts";
import { type Props, unknownResult } from "./AssetParts";
import { BeaconDialog, StationDialog, StationReader } from "./StationForms";
import { StationMap } from "./StationMap";

function useDirectory<T extends Position>(profile: Props["profile"], command: string, active: boolean,
  valid: (row: T, tenantId: string | null) => boolean) {
  const [attempt, retry] = useState(0);
  const [result, set] = useState<{ rows: T[]; finished?: boolean; error?: string }>({ rows: [] });
  useEffect(() => {
    set({ rows: [] });
    if (!active) return;
    const controller = new AbortController();
    collectStations<T>(
      cursor => call(profile, command, { query: { size: 100, cursor } }, controller.signal),
      row => valid(row, profile.tenantId), controller.signal, rows => set({ rows }),
    ).then(rows => {
      if (rows && !controller.signal.aborted) set({ rows, finished: true });
    }).catch(error => {
      if (controller.signal.aborted) return;
      const denied = error instanceof RequestError && [401, 403].includes(error.status);
      set(prev => ({ rows: denied ? [] : prev.rows, error: error instanceof Error ? error.message : unknownResult }));
    });
    return () => controller.abort();
  }, [profile, command, valid, attempt, active]);
  const refresh = () => retry(n => n + 1);
  const feedback = result.error ? <div className="toolbar">
    <p role="alert">전체 목록을 불러오지 못했습니다. 현재 {result.rows.length}곳만 확인했습니다. {result.error}</p>
    <button onClick={refresh}>다시 시도</button>
  </div> : !result.finished ? <p role="status">전체 대여소 조회 중 · {result.rows.length}곳 수신</p> : null;
  return { rows: result.rows, attempt, finished: result.finished, loading: !result.finished && !result.error, feedback, refresh };
}

const pageSize = 10;
function Pager({ total, first, go, refresh }: { total: number; first: number; go: (n: number) => void; refresh: () => void }) {
  return <div className="toolbar pages">
    <button disabled={!first} onClick={() => go(first - pageSize)}>이전</button>
    <span>{first / pageSize + 1}쪽</span>
    <button disabled={first + pageSize >= total} onClick={() => go(first + pageSize)}>다음</button>
    <button onClick={refresh}>새로고침</button>
  </div>;
}

function matches(row: Position, keyword: string) {
  const key = keyword.toLowerCase();
  return row.stationName.toLowerCase().includes(key) || row.stationId.toLowerCase().includes(key);
}

function Directory({ profile, inventory }: Props & { inventory: boolean }) {
  const [map, showMap] = useState(inventory);
  const [filter, setFilter] = useState({ keyword: "", status: "", stock: "" });
  const [target, open] = useState("");
  const [message, notify] = useState("");
  const [selection, select] = useState<{ id: string; attempt: number } | null>(null);
  // STN-04 has no keyword parameter. Search all pages rather than the current ten rows.
  const full = inventory || map || !!filter.keyword;
  const page = usePages<Station>(profile, "stationList", undefined, !full);
  const directory = useDirectory(profile, "stationList", full, inventory ? validInventoryRow : validStation);
  const rows = useMemo(() => full
    ? directory.rows.filter(row => (!filter.status || row.status === filter.status) &&
      stockMatches(row, filter.stock) && matches(row, filter.keyword))
    : page.data ?? [], [full, filter, directory.rows, page.data]);
  const selected = Math.max(0, rows.findIndex(row => row.stationId === selection?.id));
  const first = Math.floor(selected / pageSize) * pageSize;
  // Preserve the selected row across a reload, without replaying a previous
  // click when its station reappears on a later page.
  const focus = selection?.attempt === directory.attempt && selection.id === rows[selected]?.stationId ? selection : null;
  const go = (index: number) => select({ id: rows[index].stationId, attempt: directory.attempt });
  const close = () => open("");
  const editor = { profile, close, saved: (text: string) => {
    notify(text);
    close();
    if (full) directory.refresh();
    else page.refresh();
  } };
  const search = (form: HTMLFormElement, nextMap = map) => {
    const { status, stock = "" } = values(form);
    const keyword = form.querySelector<HTMLInputElement>('input[type="search"]')!.value.trim();
    showMap(nextMap);
    select(null);
    setFilter({ keyword, status, stock });
    notify("");
    // Only the status and the opaque cursor are accepted by the server.
    if (!inventory && !nextMap && !keyword) page.search(form);
  };
  return <section className="panel">
    <form className={inventory ? "toolbar map-filters" : "toolbar"} onSubmit={e => { e.preventDefault(); search(e.currentTarget); }}>
      <label>대여소명·번호<input type="search" placeholder="이름 또는 번호 일부"/></label>
      <label>운영 상태<select name="status"><option value="">전체</option>
        {Object.entries(stationStates).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select></label>
      {inventory && <label>재고 상태<select name="stock">
        <option value="">전체</option><option value="stock">1대 이상</option>
        <option value="empty">0대</option><option value="unknown">미확인</option>
        {Object.entries(inventoryLabels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select></label>}
      <button className={inventory ? "primary" : undefined}>조회</button>
      <button type="button" onClick={e => { const form = e.currentTarget.form!; form.reset(); search(form); }}>초기화</button>
      <button type="button" aria-pressed={map} onClick={e => inventory ? showMap(!map) : search(e.currentTarget.form!, !map)}>{map ? "목록만 보기" : "전체 지도"}</button>
      {!inventory && <button className="primary ml-auto" type="button" onClick={() => open("new")}>대여소 등록</button>}
    </form>
    {message && <p role="status">{message}</p>}
    {full ? directory.feedback : page.feedback}
    {!full && rows.some(row => !validStation(row, profile.tenantId) || filter.status && row.status !== filter.status) ?
      <p role="alert">{unknownResult}</p> :
      rows.length > 0 ? <>
        {map && <StationMap profile={profile} rows={rows} selected={selected} focus={focus}
          select={go} open={open} inventory={inventory} complete={!!directory.finished}
          loading={directory.loading} filter={filter} refreshList={directory.refresh}/>}
        <div className="table-scroll"><table>
          <thead><tr><th>대여소</th><th>운영 상태</th><th>대여 가능</th><th>재고 반영</th><th>위도 · 경도</th></tr></thead>
          <tbody>{rows.slice(first, first + pageSize).map((row, index) => <tr key={row.stationId}
            className={map && first + index === selected ? "bg-emerald-50" : ""}>
            <td><button onClick={() => map ? go(first + index) : open(row.stationId)}
              aria-pressed={map ? first + index === selected : undefined}>{row.stationName}</button>
              <div className="muted mt-1 max-w-60 text-xs">{row.stationId}</div></td>
            <td>{stationStates[row.status]}</td><td>{stockLabel(row.inventory)}</td>
            <td>{row.inventory.status === "DELAYED" && row.inventory.appliedAt && "마지막 정상 반영 "}{date(row.inventory.appliedAt)}</td><td>{hasCoordinates(row) ? row.latitude + ", " + row.longitude : "좌표 확인 필요"}</td>
          </tr>)}</tbody>
        </table></div></> : (full ? directory.finished : page.data) && <p>{inventory && !directory.rows.length
          ? "등록된 대여소가 없습니다." : "조건에 맞는 대여소가 없습니다."}</p>}
    {full ? <Pager total={rows.length} first={first} go={go} refresh={directory.refresh}/> : page.controls}
    {inventory && <p className="muted">{forecastStatus(rows[selected]?.stationId)} · <Link className="underline" href="/seoul/redistribution">재배치 현황</Link></p>}
    {target === "new" ? <StationDialog {...editor}/> : target && <StationReader {...editor} stationId={target}/>}
  </section>;
}

function Beacons({ profile }: Props) {
  const directory = useDirectory(profile, "beaconList", true, localBeacon);
  const [filter, setFilter] = useState<Record<string, string>>({});
  const [target, open] = useState("");
  const [detail, showDetail] = useState(false);
  const [message, notify] = useState("");
  const [offset, setOffset] = useState(0);
  const rows = directory.rows.filter((row: Beacon) =>
    (!filter.install || (filter.install === "installed") === !!row.beacons.length) &&
    (!filter.check || (filter.check === "open") === !!row.openInspections.length) &&
    matches(row, filter.keyword ?? ""));
  const first = offset < rows.length ? offset : 0;
  const close = () => { open(""); showDetail(false); };
  const editor = { profile, close, stationId: target, saved: (text: string) => {
    notify(text);
    close();
    directory.refresh();
  } };
  return <section className="panel">
    <h2>대여소별 설치 현황</h2>
    <form className="toolbar" onSubmit={e => {
      e.preventDefault(); setOffset(0); setFilter(values(e.currentTarget)); notify("");
    }} onReset={() => { setFilter({}); setOffset(0); notify(""); }}>
      <label>대여소명·번호<input type="search" name="keyword"/></label>
      <label>설치 상태<select name="install"><option value="">전체</option><option value="installed">설치</option>
        <option value="none">미설치</option></select></label>
      <label>점검 상태<select name="check"><option value="">전체</option><option value="open">미해결 있음</option>
        <option value="none">미해결 없음</option></select></label>
      <button>조회</button><button type="reset">초기화</button>
    </form>
    {message && <p role="status">{message}</p>}
    {directory.feedback}
    {rows.length > 0 ? <div className="table-scroll"><table>
      <thead><tr><th>대여소</th><th>설치된 비콘</th><th>미해결 점검</th></tr></thead>
      <tbody>{rows.slice(first, first + pageSize).map(row => <tr key={row.stationId}>
        <td><button onClick={() => open(row.stationId)}>{row.stationName}</button>
          <div className="muted mt-1 max-w-60 text-xs">{row.stationId}</div></td>
        <td>{row.beacons.length}개</td><td>{row.openInspections.length}건</td>
      </tr>)}</tbody>
    </table></div> : directory.finished && <p>조건에 맞는 대여소가 없습니다.</p>}
    <Pager total={rows.length} first={first} go={setOffset} refresh={directory.refresh}/>
    {target && (detail ? <StationReader {...editor}/> : <BeaconDialog {...editor} open={() => showDetail(true)}/>)}
  </section>;
}

export function Stations({ profile, menu }: Props & { menu: Menu }) {
  if (!profile.tenantId) return null;
  return <RegionalPanel profile={profile} tenantId={profile.tenantId}>
    {local => <StationScreen profile={local} menu={menu}/>}
  </RegionalPanel>;
}

function StationScreen({ profile, menu }: Props & { menu: Menu }) {
  return menu.path === "/seoul/beacons" ? <Beacons profile={profile}/> :
    <Directory key={menu.path} profile={profile} inventory={menu.path === "/seoul/inventory"}/>;
}
