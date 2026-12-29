"use client";

import { useState } from "react";
import { call, requestId, RequestError } from "@/lib/admin/client";
import { confirmedClosure, confirmedStation, localBeacon, stationFields, stationStates, stockLabel,
  transitions, validDetail, type Beacon, type Station, type StationDetail } from "@/lib/admin/stations";
import { date, Dialog, Facts, uncertain, useMutation, useRead, values } from "./AccountParts";
import { unknownResult, type Editor } from "./AssetParts";

function StationInputs({ station }: { station?: StationDetail }) {
  return <>
    <div className="fields">
      <label>대여소 이름<input name="stationName" required defaultValue={station?.stationName}/></label>
      <label>주소<input name="address" required defaultValue={station?.address}/></label>
      <label>위도<input name="latitude" type="number" step="any" min="-90" max="90" required defaultValue={station?.latitude}/></label>
      <label>경도<input name="longitude" type="number" step="any" min="-180" max="180" required defaultValue={station?.longitude}/></label>
      <label>자치구 코드<input name="districtCode" required pattern="[0-9]{5}" placeholder="숫자 5자리" defaultValue={station?.districtCode}/></label>
      <label>행정동 코드<input name="adminDongCode" required pattern="[0-9]{10}" placeholder="숫자 10자리" defaultValue={station?.adminDongCode}/></label>
      <label>거치대 수<input name="rackCount" type="number" required min={1} max={2147483647} defaultValue={station?.rackCount}/></label>
      <label>운영시간 (선택)<input name="operatingHours" defaultValue={station?.operatingHours ?? ""}/></label>
      <label>휴무 안내 (선택)<input name="closedDays" defaultValue={station?.closedDays ?? ""}/></label>
    </div>
    {station && <label className="!block"><input type="checkbox" name="confirmedSameSite"/> 주소·좌표 변경 시 같은 현장임을 확인했습니다.</label>}
  </>;
}

export function StationDialog({ profile, station, close, saved, reload }: Editor & { station?: StationDetail; reload?: () => void }) {
  const [mode, setMode] = useState(station ? "detail" : "new");
  const { run, error, pending } = useMutation();
  const [recheck, setRecheck] = useState(false);
  const [retry, setRetry] = useState<{ key: string; body: Record<string, unknown> }>();
  const editing = mode === "new" || mode === "edit";
  const emergency = mode === "emergency";
  return <Dialog title={station?.stationName ?? "대여소 등록"} pending={pending} onClose={close}>
    {station && <>
      <Facts items={{ "상태": stationStates[station.status], "재고": stockLabel(station.inventory),
        "주소": station.address, "거치대": station.rackCount + "대", "위도 · 경도": station.latitude + ", " + station.longitude,
        "운영시간": station.operatingHours, "휴무": station.closedDays, "재고 반영": date(station.inventory?.appliedAt),
        "자치구 · 행정동": station.districtCode + " · " + station.adminDongCode, "대여소 번호": station.stationId }}/>
      <div className="toolbar">
        {["PAUSED", "OPERATING"].includes(station.status) &&
          <button disabled={pending || recheck} aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>정보 수정</button>}
        {transitions[station.status].map(status =>
          <button key={status} disabled={pending || recheck} aria-pressed={mode === status} onClick={() => setMode(status)}>{stationStates[status]}</button>)}
        {station.status === "OPERATING" && profile.roleCode === "TENANT_MASTER" &&
          <button disabled={pending || recheck} aria-pressed={emergency} onClick={() => setMode("emergency")}>긴급 중지</button>}
      </div>
    </>}
    {mode !== "detail" && <form key={mode} onSubmit={event => {
      event.preventDefault();
      const fields = values(event.currentTarget);
      run(async () => {
        if (station && !fields.reason) throw new Error("변경 사유를 입력해 주세요.");
        const command = !station ? "stationCreate" : editing ? "stationEdit" : emergency ? "stationEmergency" : "stationStatus";
        const body = retry?.body ?? (editing ? stationFields(fields, station) : {
          expectedStationVersion: station?.stationVersion, reason: fields.reason, status: emergency ? "PAUSED" : mode,
          ...(emergency ? { emergencyPause: true } : {}),
        });
        const key = station ? undefined : retry?.key ?? requestId();
        try {
          const result = await call<StationDetail>(profile, command, {
            body, params: station ? { stationId: station.stationId } : undefined, key,
          });
          if (!confirmedStation(result.httpStatus, result.data, profile.tenantId, body, station))
            throw new Error(unknownResult);
          saved(station ? "대여소 변경을 저장했습니다." : "대여소를 등록했습니다. " + result.data.stationId);
        } catch (failure) {
          if (failure instanceof RequestError && failure.code === "STN_VERSION_CONFLICT" || station && uncertain(failure)) {
            setRecheck(true);
            throw new Error("반영 여부와 최신 버전을 확인한 뒤 다시 변경해 주세요.");
          }
          if (key && uncertain(failure)) {
            setRetry({ key, body });
            throw new Error("등록 결과를 확인하지 못했습니다. 같은 요청 번호와 내용으로만 다시 시도할 수 있습니다.");
          }
          if (failure instanceof RequestError && failure.code === "STN_LAST_RETURN_STATION")
            throw new Error("관내 마지막 반납처입니다. 다른 운영 대여소에 비콘을 설치한 뒤 다시 확인하세요.");
          throw failure;
        }
      });
    }}>
      <fieldset disabled={pending || recheck || !!retry}>
        {editing && <StationInputs station={station}/>}
        {emergency && <p role="alert">마지막 반납처에만 적용됩니다. 지자체 운영 중지와 재개 신청 취소를 먼저 확인해 주세요.</p>}
        {mode === "CLOSED" && <p role="alert">폐쇄 후에는 수정하거나 다시 열 수 없습니다.</p>}
        {station && <label className="my-3">변경 사유<textarea name="reason" placeholder="주소나 좌표를 바꿀 때에는 현장 확인 근거도 입력하세요." required/></label>}
        {!retry && <button className="primary">{pending ? "저장 중" : !station ? "등록" : editing ? "변경 저장" : emergency ? "긴급 중지 확인" : stationStates[mode as Station["status"]] + " 확인"}</button>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {recheck && <button type="button" onClick={reload}>최신 상세 확인</button>}
      {retry && <button className="primary" disabled={pending}>동일 요청으로 다시 시도</button>}
    </form>}
  </Dialog>;
}

export function StationReader({ stationId, ...editor }: Editor & { stationId: string }) {
  const { data, feedback, refresh } = useRead<StationDetail>(editor.profile, "stationDetail", { params: { stationId } });
  if (!data || !validDetail(data, editor.profile.tenantId, stationId)) {
    return <Dialog title="대여소 상세" onClose={editor.close}>{feedback ??
      <><p role="alert">{unknownResult}</p><button onClick={refresh}>다시 시도</button></>}</Dialog>;
  }
  return <StationDialog {...editor} station={data} reload={refresh}/>;
}

export function BeaconDialog({ stationId, profile, close, saved, open }: Editor & { stationId: string; open: () => void }) {
  const [inspectionId, select] = useState("");
  const { data, feedback, refresh } = useRead<Beacon>(profile, "beaconDetail", { params: { stationId }, query: { inspectionId } });
  const { run, error, pending } = useMutation();
  const [recheck, setRecheck] = useState(false);
  const selected = data?.selectedInspection;
  return <Dialog title="설치 비콘·점검 내역" pending={pending} onClose={close}>
    {feedback ?? (data?.stationId !== stationId || !localBeacon(data, profile.tenantId) ? <p role="alert">{unknownResult}</p> : <>
      <Facts items={{ "대여소": data.stationName, "위도 · 경도": data.latitude + ", " + data.longitude }}/>
      <button disabled={pending} onClick={open}>대여소 상세</button>
      <h3>설치 비콘</h3>
      {data.beacons.length ? data.beacons.map(item =>
        <p key={item.beaconId}>{item.beaconId} · {date(item.installedAt)} 설치</p>) : "설치된 비콘이 없습니다."}
      <h3>미해결 점검</h3>
      {!data.openInspections.length && <p>미해결 점검이 없습니다.</p>}
      {data.openInspections.map(item => <div className="toolbar" key={item.inspectionId}>
        <p className="mr-auto">{item.evidenceSummary}<br/><span className="muted">{date(item.receivedAt)} 접수</span></p>
        <button disabled={pending} onClick={() => { select(item.inspectionId); setRecheck(false); refresh(); }} aria-pressed={item.inspectionId === inspectionId}>점검 결과 입력</button>
      </div>)}
      {inspectionId && (selected?.inspectionId !== inspectionId || !["OPEN", "CLOSED"].includes(selected.status)) &&
        <p role="alert">{unknownResult}</p>}
      {selected?.status === "CLOSED" && selected.inspectionId === inspectionId && <p role="status">이미 종료한 점검입니다. {date(selected.closedAt)}</p>}
      {inspectionId && selected?.status === "OPEN" && selected.inspectionId === inspectionId &&
        data.openInspections.some(item => item.inspectionId === inspectionId) && <form key={inspectionId} onSubmit={e => {
          e.preventDefault();
          const { resolution, memo } = values(e.currentTarget);
          run(async () => {
            if (!memo) throw new Error("처리 메모를 입력해 주세요.");
            try {
              const result = await call(profile, "inspectionClose", { body: { resolution, memo }, params: { inspectionId } });
              if (!confirmedClosure(result.httpStatus, result.data, inspectionId, resolution)) throw new Error(unknownResult);
              saved("비콘 점검을 종료했습니다.");
            } catch (failure) {
              if (failure instanceof RequestError && failure.code === "STN_INSPECTION_CLOSED" || uncertain(failure)) {
                setRecheck(true);
                throw new Error("점검 종료 여부를 다시 확인해 주세요.");
              }
              throw failure;
            }
          });
        }}>
          <fieldset className="fields" disabled={pending || recheck}>
            <label>점검 결과<select name="resolution" required defaultValue="">
              <option value="" disabled>선택</option><option value="NO_ISSUE">이상 없음</option><option value="OTHER">기타</option>
            </select></label>
            <label>처리 메모<input name="memo" required/></label>
            <button className="primary">점검 종료</button>
          </fieldset>
          {error && <p role="alert">{error}</p>}
          {recheck && <button type="button" onClick={() => { setRecheck(false); refresh(); }}>점검 다시 확인</button>}
        </form>}
    </>)}
  </Dialog>;
}
