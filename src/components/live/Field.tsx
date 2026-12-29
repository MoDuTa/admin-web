"use client";

import { RegionalPanel } from "./RegionalPanel";

import type { Menu } from "@/lib/admin/navigation";
import { CenterRecords } from "./FieldCenters";
import { DeparturePanel, FieldPending } from "./FieldSchedule";
import { validStation, stockLabel, type StationDetail } from "@/lib/admin/stations";
import { useEffect, useRef, useState } from "react";
import { moveDriver, validDriver } from "@/lib/admin/driver-move";
import type { Profile } from "@/lib/admin/access";
import { call, RequestError } from "@/lib/admin/client";
import {
  canMoveDriver, regionOptions, replaceRegions, sameRegions, validActiveAreas, validCenterDetail, validCenters,
  type Area, type Center, type CenterDetail, type Driver,
} from "@/lib/admin/field";
import { Dialog, Facts, useMutation, usePages, useRead, values } from "./AccountParts";

type Props = { profile: Profile };
type Editor = Props & { close: () => void; saved: (message: string) => void };
const unknownResponse = "처리 결과를 확인할 수 없습니다. 다시 조회해 주세요.";

function StationName({ profile, stationId }: Props & { stationId: string }) {
  const lookup = useRead<StationDetail>(profile, "stationDetail", { params: { stationId } });
  const row = lookup.data;
  return <div className="break-all">{lookup.feedback || (row && row.stationId === stationId && validStation(row, profile.tenantId)
    ? <>{row.stationName} · {stockLabel(row.inventory)} · {row.latitude}, {row.longitude}</>
    : <span role="alert">대여소 응답을 확인해 주세요.</span>)}
    <p className="muted">{stationId}</p></div>;
}

// FOP-02 supplies IDs only. Resolve visible stations once per dialog.
function CenterStations({profile, stations}: Props & {stations: CenterDetail["stations"]}) {
  const [limit, setLimit] = useState(0);
  const unique = Array.from(new Map(stations.map(s => [s.stationId, s])).values());
  return <details onToggle={e => { if (e.currentTarget.open && !limit) setLimit(5); }}>
    <summary className="cursor-pointer font-semibold">관할 대여소 {unique.length}곳</summary>
    <ul className="grid gap-2 py-2">{unique.slice(0, limit).map(s => <li key={s.stationId}>
      {s.isTransferPending && <span className="state-tag" data-state="PENDING">이관 대기</span>}
      <StationName profile={profile} stationId={s.stationId}/>
    </li>)}</ul>
    {limit > 0 && limit < unique.length && <button onClick={() => setLimit(n => n + 5)}>대여소 더 보기</button>}
  </details>;
}

function Regions({ profile, centerId, close, saved }: Editor & { centerId: string }) {
  const detail = useRead<CenterDetail>(profile, "centerDetail", { params: { centerId } });
  const areas = useRead<Area[]>(profile, "areaList", { query: { isActive: true } }, true);
  const mutation = useMutation();
  const center = detail.data;
  const [conflict, setConflict] = useState(false);
  if (!center || !validCenterDetail(center, centerId, profile.tenantId)) {
    return <Dialog title="센터 상세" onClose={close}>{detail.feedback ?? <p role="alert">{unknownResponse}</p>}</Dialog>;
  }
  const confirmedAreas = areas.next === null && areas.data && validActiveAreas(areas.data) ? areas.data : undefined;
  const options = regionOptions(confirmedAreas ?? [], centerId);
  const old = center.regions.map(region => region.regionCode).sort();
  const obsolete = old.filter(code => !options.has(code));
  return <Dialog title={center.centerName} onClose={close} pending={mutation.pending}>
    <Facts items={{ "주소": center.address, "위도 · 경도": center.latitude + ", " + center.longitude,
      "소속 기사": center.drivers.map(d => d.driverName + (d.isWorking ? " (업무 중)" : "")).join(", ") || "없음",
    }}/>
    <CenterStations profile={profile} stations={center.stations}/>
    <div className="toolbar">
      <button disabled={mutation.pending} onClick={() => { detail.refresh(); areas.refresh(); setConflict(false); }}>권역 다시 조회</button>
      {conflict && <p role="alert">최신 배정 상태를 다시 조회한 뒤 변경해 주세요.</p>}
    </div>
    <h3>담당 권역 {old.length}곳</h3>
    <p>{old.map(code => options.get(code)?.name ?? code).join(", ") || "배정된 권역이 없습니다."}</p>
    {areas.feedback}
    {areas.data && !confirmedAreas && <p role="alert">권역 전체를 확인할 수 없습니다. 다시 조회하세요.</p>}
    {conflict && mutation.error && <p role="alert">{mutation.error}</p>}
    {center.useStatus === "ENABLED" && confirmedAreas && !conflict && (options.size > 0 || !!old.length) && <form onSubmit={event => {
      event.preventDefault();
      const codes = new FormData(event.currentTarget).getAll("region").map(String).sort();
      mutation.run(async () => {
        const body = replaceRegions(options, codes);
        if (codes.join() === old.join()) throw new Error("변경한 권역이 없습니다.");
        if (!window.confirm(center.centerName + (codes.length ? "의 권역 전체를 선택한 " + codes.length + "곳으로 변경할까요?" : "의 담당 권역을 모두 해제할까요?"))) return;
        try {
          const latest = await call<CenterDetail>(profile, "centerDetail", { params: { centerId } });
          if (latest.httpStatus !== 200 || !validCenterDetail(latest.data, centerId, profile.tenantId) ||
              latest.data.useStatus !== "ENABLED" || !sameRegions(latest.data.regions, center.regions))
            throw new Error("센터의 담당 권역이 변경되었습니다.");
          const { httpStatus, data } = await call<{ centerId: string; regions: CenterDetail["regions"]; stationCount: number;
            transferPendingStationIds: string[]; releasedVisitCount: number }>(profile, "regionReplace", { params: { centerId }, body });
          if (httpStatus !== 200 || data?.centerId !== centerId || !sameRegions(data.regions, body.regions) ||
              !Array.isArray(data.transferPendingStationIds) || data.transferPendingStationIds.some(id => !id?.startsWith(profile.tenantId + "-")) ||
              !Number.isSafeInteger(data.stationCount) || data.stationCount < 0 ||
              !Number.isSafeInteger(data.releasedVisitCount) || data.releasedVisitCount < 0) throw new Error(unknownResponse);
          saved("권역을 변경했습니다. 관할 대여소 " + data.stationCount + "곳 · 이관 대기 " +
            data.transferPendingStationIds.length + "곳 · 예정 방문 해제 " + data.releasedVisitCount + "건");
        } catch (e) {
          setConflict(true);
          if (e instanceof RequestError && e.code === "FOP_REGION_DUPLICATED")
            throw new Error("이미 배정됐거나 겹치는 권역이 있습니다.");
          throw e;
        }
      });
    }}>
      <fieldset disabled={mutation.pending}>
        <h3>권역 변경</h3>
        <p className="muted">자치구 전체 또는 개별 행정동을 선택하세요. 선택하지 않은 기존 권역은 해제됩니다.</p>
        {!!obsolete.length && <p role="alert">현재 기준표에 없어 해제되는 권역입니다. {obsolete.join(", ")}</p>}
        <div className="my-3 grid max-h-60 gap-2 overflow-auto">
          {Array.from(options.values(), entry => <label className="!block" key={entry.regionCode}>
            <input type="checkbox" name="region" value={entry.regionCode} disabled={entry.blocked}
              defaultChecked={old.includes(entry.regionCode)}/> {entry.name}{entry.blocked && " (타 센터 배정)"}
          </label>)}
        </div>
        {mutation.error && <p role="alert">{mutation.error}</p>}
        <button className="primary">담당 권역 저장</button>
      </fieldset>
    </form>}
    {confirmedAreas && !options.size && <p>배정 가능한 행정구역이 없습니다.</p>}
  </Dialog>;
}

function DriverEditor({ profile, driver, centers, close, saved }: Editor & { driver: Driver; centers: Center[] }) {
  const { run, pending, error } = useMutation();
  const [recheck, setRecheck] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const choices = centers.filter(c => c.useStatus === "ENABLED" && c.centerId !== driver.centerId);
  return <Dialog title={driver.driverName + " 기사 소속 변경"} onClose={close} pending={pending}>
    <form onSubmit={event => {
      event.preventDefault();
      const { centerId } = values(event.currentTarget);
      run(async () => {
        const target = choices.find(c => c.centerId === centerId);
        if (!target) throw new Error("기사와 소속 센터를 다시 확인해 주세요.");
        const controller = new AbortController();
        request.current = controller;
        try {
          await moveDriver(profile, driver, target, controller.signal);
        } catch (e) {
          if (controller.signal.aborted) return;
          setRecheck(true);
          if (e instanceof RequestError && ["FOP_DRIVER_BUSY", "FOP_DRIVER_NOT_ASSIGNABLE"].includes(e.code))
            throw new Error("현재 기사 상태에서는 소속을 변경할 수 없습니다.");
          throw e;
        }
        if (!controller.signal.aborted) saved("기사의 소속 센터를 저장했습니다.");
      });
    }}>
      <fieldset disabled={pending || recheck} className="toolbar">
        <label>새 소속 센터<select name="centerId" required>
          <option value="">센터 선택</option>
          {choices.map(c => <option key={c.centerId} value={c.centerId}>{c.centerName}</option>)}
        </select></label>
        <button className="primary" disabled={!choices.length || !canMoveDriver(driver)}>소속 저장</button>
      </fieldset>
      {!choices.length && <p>변경 가능한 센터가 없습니다.</p>}
      {error && <p role="alert">{error}{recheck && " 창을 닫고 기사 목록과 센터 현황을 새로고침하세요."}</p>}
    </form>
  </Dialog>;
}

function Centers({ profile, overview = false }: Props & {overview?: boolean}) {
  const centers = useRead<Center[]>(profile, "centerList", {}, true);
  const drivers = usePages<Driver>(profile, "fieldDrivers", undefined, !overview);
  const [centerId, select] = useState("");
  const [driver, choose] = useState<Driver>();
  const [notice, notify] = useState("");
  const close = () => { select(""); choose(undefined); };
  const saved = (message: string) => { close(); notify(message); centers.refresh(); drivers.refresh(); };
  const summary = centers.next === null && centers.data && validCenters(centers.data) ? centers.data : undefined;
  const names = new Map(summary?.map(c => [c.centerId, c.centerName]));
  const total = (key: "workingDriverCount"|"normalLoad"|"brokenLoad") =>
    summary?.reduce((sum,c) => sum + c[key],0);
  return <>
    {notice && <p role="status">{notice}</p>}
    {!overview && <CenterRecords profile={profile} changed={saved}/>}
    {overview && summary && <dl className="page-totals">
      <div><dt>사용 중인 센터</dt><dd>{summary.filter(c => c.useStatus === "ENABLED").length}곳</dd></div>
      <div><dt>업무 중인 기사</dt><dd>{total("workingDriverCount")}명</dd></div>
      <div><dt>정상 적재</dt><dd>{total("normalLoad")}대</dd></div>
      <div><dt>고장 적재</dt><dd>{total("brokenLoad")}대</dd></div>
    </dl>}
    <section className="panel" aria-label="센터별 관할 현황">
      <div className="toolbar"><h2 className="mr-auto">센터별 관할 현황</h2><button onClick={centers.refresh}>센터 새로고침</button></div>
      {centers.feedback}
      {centers.data && !summary && <p role="alert">센터별 현황을 확인할 수 없습니다. 다시 조회하세요.</p>}
      {summary && (!summary.length ? <p>등록한 센터가 없습니다.</p> :
        <div className="table-scroll"><table>
          <thead><tr><th>정비센터</th><th>상태</th><th>권역</th><th>대여소</th><th>업무 중 / 전체 기사</th><th>정상 / 고장 적재</th><th>적재 한도</th></tr></thead>
          <tbody>{summary.map(c => <tr key={c.centerId}>
            <td><button onClick={() => select(c.centerId)}>{c.centerName}</button></td>
            <td>{c.useStatus === "ENABLED" ? "사용 중" : "사용 중지"}</td><td>{c.regionCount}곳</td><td>{c.stationCount}곳</td>
            <td>{c.workingDriverCount} / {c.driverCount}명</td><td>{c.normalLoad} / {c.brokenLoad}대</td><td>{c.loadCapacity}대</td>
          </tr>)}</tbody>
        </table></div>)}
      <p className="muted">정비센터 변경 내용이 관할 현황에 반영되기까지 시간이 걸릴 수 있습니다.</p>
    </section>
    {!overview && <section className="panel" aria-label="기사 소속 관리">
      <h2>기사 소속 관리</h2>
      <p className="muted">업무와 적재를 마친 기사만 소속 센터를 변경할 수 있습니다.</p>
      <form className="toolbar" onSubmit={event => { event.preventDefault(); drivers.search(event.currentTarget); notify(""); }}>
        <label>소속 센터<select name="centerId"><option value="">전체 센터</option>
          {summary?.map(c => <option key={c.centerId} value={c.centerId}>{c.centerName}</option>)}</select></label>
        <label>업무 상태<select name="isWorking"><option value="">전체</option><option value="true">업무 중</option><option value="false">비활성</option></select></label>
        <button className="primary">조회</button>
        <button type="button" onClick={e => { const f = e.currentTarget.form!; f.reset(); drivers.search(f); }}>초기화</button>
      </form>
      {drivers.feedback}
      {drivers.data && (!drivers.data.length ? <p>조건에 맞는 기사가 없습니다.</p> :
        <div className="table-scroll"><table>
          <thead><tr><th>기사</th><th>소속 센터</th><th>상태</th><th>정상 / 고장 적재</th><th>추가 회수 가능</th><th>센터 배정</th></tr></thead>
          <tbody>{drivers.data.map((d, index) => !validDriver(d)
            ? <tr key={"invalid-" + index}><td colSpan={6} role="alert">기사 정보를 확인할 수 없습니다. 목록을 새로고침하세요.</td></tr>
            : <tr key={d.driverId}>
            <td>{d.driverName}</td><td>{d.centerId ? names.get(d.centerId) ?? d.centerId : "미배정"}</td>
            <td>{d.accountStatus !== "ACTIVE" || d.lockStatus !== "NORMAL" ? "중지 또는 중지 처리 중" : d.isWorking ? "업무 중" : "비활성"}</td>
            <td>{d.normalLoad} / {d.brokenLoad}대</td><td>{d.extraCapacity}대</td>
            <td><button disabled={!summary?.length || !canMoveDriver(d)} onClick={() => choose({ ...d })}>소속 변경</button></td>
          </tr>)}</tbody>
        </table></div>)}
      {drivers.controls}
    </section>}
    {centerId && <Regions {...{ profile, centerId, close, saved }}/>}
    {driver && summary && <DriverEditor {...{ profile, driver, centers: summary, close, saved }}/>}
  </>;
}

export function Field({ profile, menu }: Props & { menu: Menu }) {
  if (!profile.tenantId) return null;
  return <RegionalPanel profile={profile} tenantId={profile.tenantId}>
    {local => <FieldScreen profile={local} menu={menu}/>}
  </RegionalPanel>;
}

function FieldScreen({ profile, menu }: Props & { menu: Menu }) {
  if (menu.path === "/seoul/centers") return <Centers profile={profile}/>;
  const overview = menu.path === "/seoul";
  return <>
    {overview && <Centers profile={profile} overview/>}
    <DeparturePanel profile={profile} overview={overview}/>
    {!overview && <FieldPending/>}
  </>;
}
