"use client";

import { RegionalPanel } from "./RegionalPanel";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { object, validTenant } from "@/lib/admin/access";
import { uuid7 } from "@/lib/admin/commands";
import { call } from "@/lib/admin/client";
import { bikeStates, bikeTypes, deviceFields, reasons, bikeRow, bikeDetail, blockReflected, rentalSummary, type Bike } from "@/lib/admin/bikes";
import { date, Dialog, Facts, uncertain, useRead, values } from "./AccountParts";
import { unknownResult, useWrite, type Editor, type Props } from "./AssetParts";

function Options({ choices }: { choices: Record<string, string> }) {
  return Object.entries(choices).map(([code, label]) => <option key={code} value={code}>{label}</option>);
}

function BikeCreate({ profile, saved, close }: Editor) {
  const { send, run, pending, error } = useWrite(profile);
  const [unconfirmed, setUnconfirmed] = useState("");
  return <Dialog title="자전거 등록" onClose={close} pending={pending}>
    <p className="muted">등록하면 자전거 번호가 발급됩니다. 상세에서 단말을 연결하고 거치 스캔을 완료해야 대여소 재고에 반영됩니다.</p>
    <form className="toolbar" onSubmit={e => {
      e.preventDefault();
      const bikeType = unconfirmed || values(e.currentTarget).bikeType;
      run(async () => {
        try {
          const data = await send("bikeCreate", { bikeType }, undefined, true);
          if (typeof data.bikeNo !== "string" || !data.bikeNo.startsWith(profile.tenantId + "-") ||
              !/^\d{3}-(?!000000)\d{6}$/.test(data.bikeNo) || typeof data.bikeId !== "string" || !uuid7.test(data.bikeId)) throw new Error(unknownResult);
          saved(data.bikeNo + " 자전거를 등록했습니다.");
        } catch (cause) {
          if (uncertain(cause)) setUnconfirmed(bikeType);
          throw cause;
        }
      });
    }}>
      <label>자전거 종류<select name="bikeType" disabled={pending || !!unconfirmed}>{Object.values(bikeTypes).map(type =>
        <option key={type}>{type}</option>)}</select></label>
      <button className="primary" disabled={pending}>{unconfirmed ? "등록 결과 확인" : "등록"}</button>
    </form>
    {unconfirmed && <p>같은 요청 번호로 등록 결과를 확인하세요. 창을 닫은 경우 새로 등록하기 전에 목록을 확인하세요.</p>}
    {error && <p role="alert">{error}</p>}
  </Dialog>;
}

function bindingLabel(state: string) {
  return state === "CURRENT" ? "현재" : state === "PREVIOUS" ? "이전" : "재사용 보류";
}

function BikeDialog({ profile, tenant, bikeNo, close, saved, reload }: Editor & {
  tenant: string; bikeNo: string; reload: () => void;
}) {
  const central = !profile.tenantId;
  const { data, feedback, refresh } = useRead(profile, central ? "centralBikeDetail" : "bikeDetail",
    { tenantId: tenant, params: { bikeRef: bikeNo } });
  const { send, run, error, pending, retryBlock } = useWrite(profile);
  const [mode, setMode] = useState("");
  const [blocked, setBlocked] = useState<{ bindingId: string; label: string }>();
  const receipt = blocked && <p role="status">{bikeNo} 사고 단말을 차단했습니다. 대상은 {blocked.label}입니다.</p>;
  if (!bikeDetail(data, tenant, bikeNo, central) || (blocked && !blockReflected(data, blocked.bindingId))) {
    return <Dialog title="자전거 상세" onClose={close}>
      {receipt}
      {blocked && <p>최신 연결 상태를 다시 조회합니다. 차단 요청은 다시 보내지 않습니다.</p>}
      {feedback ?? <>
        <p role="alert">{blocked ? "최신 상세에서 차단 반영을 확인할 수 없습니다." : unknownResult}</p>
        <button onClick={refresh}>다시 조회</button>
      </>}
    </Dialog>;
  }
  const nextType = data.bikeType === "STANDARD" ? "ELECTRIC" : "STANDARD";
  const bound = data.currentBindingId;
  const replacementHint = data.replaceableAt && Date.parse(data.replaceableAt) > new Date().getTime();
  return <Dialog title={bikeNo + " 상세"} onClose={close} pending={pending}>
    {receipt}
    <Facts items={{ "운영 상태": bikeStates[data.operationStatus], "지자체": tenant,
      ...(!central && data.bikeType && { "종류": bikeTypes[data.bikeType], "현재 연결 번호": bound ?? "미연결",
        "일반 재교체 가능 시각": date(data.replaceableAt) }) }}/>
    {blocked && <>
      <h3>차단 후 연결 상태</h3>
      {data.blockableBindings.length ? <ul>{data.blockableBindings.map(item =>
        <li key={item.bindingId}>{bindingLabel(item.keyState)} · {item.deviceId ?? item.bindingId}
          {item.expiresAt && " · 만료 " + date(item.expiresAt)}</li>)}</ul>
        : <p>현재·이전 및 재사용 보류 중인 연결이 없습니다.</p>}
    </>}
    <h3>대여 현황</h3>
    <Facts items={rentalSummary()}/>
    <p className="muted">자산의 운영 상태와 대여 이용 상태는 별도로 관리합니다.</p>
    {!central && <Link className="font-semibold text-emerald-800 underline" href={"/seoul/reports?bikeNo=" + bikeNo}>이 자전거의 신고 조회</Link>}
    <h3>미해결 사유</h3>
    {!data.reasons.length && <p>미해결 사유가 없습니다.</p>}
    {data.reasons.map((item, i) => <p key={i}>{typeof item === "string" ? reasons[item] ?? item :
      [reasons[item.reasonType] ?? item.reasonType, date(item.assignedAt), item.basisId].filter(Boolean).join(" · ")}</p>)}
    {!central && <fieldset disabled={pending}>
      <fieldset className="toolbar" disabled={!!retryBlock}>
        <button onClick={() => setMode("type")} aria-pressed={mode === "type"}>종류 변경</button>
        <button onClick={() => setMode("bind")} aria-pressed={mode === "bind"}>{bound ? "단말 교체" : "단말 연결"}</button>
        {!!data.blockableBindings.length && <button onClick={() => setMode("block")} aria-pressed={mode === "block"}>사고 단말 차단</button>}
      </fieldset>
      {mode && <form key={mode} onSubmit={e => {
        e.preventDefault();
        const fields = values(e.currentTarget);
        run(async () => {
          if (mode === "type") {
            if (!fields.changeReason) throw new Error("수정 사유를 입력해 주세요.");
            const result = await send("bikeType", { expectedBikeType: data.bikeType, bikeType: bikeTypes[nextType],
              changeReason: fields.changeReason }, { bikeRef: bikeNo });
            if (result.bikeNo !== bikeNo || result.bikeType !== nextType || typeof result.changed !== "boolean") throw new Error(unknownResult);
            saved(bikeNo + " · " + bikeTypes[nextType] + " 자전거로 확인했습니다.");
          } else if (mode === "bind") {
            const result = await send("bikeBind", deviceFields(bound, fields), { bikeNo }, true);
            if (result.bikeNo !== bikeNo || result.status !== "SAVED") throw new Error(unknownResult);
            saved(bikeNo + " 단말 연결을 저장했습니다.");
          } else {
            const body = retryBlock ?? { bindingId: fields.bindingId, incidentKind: fields.incidentKind };
            const target = data.blockableBindings.find(item => item.bindingId === body.bindingId);
            if (!target) throw new Error("차단할 연결을 확인해 주세요.");
            await send("bikeBlock", body, { bikeNo }, true);
            setBlocked({ bindingId: target.bindingId, label: target.deviceId ?? target.bindingId });
            setMode("");
            refresh();
            reload();
          }
        });
      }}>
        {mode === "type" ? <>
          <p>{bikeTypes[nextType]} 자전거로 변경합니다.</p>
          <label>수정 사유<input name="changeReason" required/></label>
        </> : mode === "bind" ? <>
          <p className="muted">연결 저장 후 단말 반영이 끝나야 가동할 수 있습니다. 응답이 없으면 입력을 바꾸지 않고 다시 확인하세요.</p>
          <div className="fields">
            <label>새 단말 번호<input name="deviceId" required maxLength={40}/></label>
            <label>단말 공개키<input name="devicePublicKey" required minLength={44} maxLength={44} placeholder="Base64 44자"/></label>
            {bound && <>
              <label>교체 구분<select name="changeKind" required defaultValue=""><option value="" disabled>교체 사유 선택</option><option value="REPLACE" disabled={!!replacementHint}>일반</option>
                <option value="LOST">분실</option><option value="STOLEN">탈취</option></select></label>
              <p className="muted">분실·탈취 교체는 사고 단말을 영구 차단합니다.</p>
              <label>교체 사유<input name="changeReason" required/></label>
            </>}
          </div>
          <label className="!block"><input name="configured" type="checkbox" required/> 새 단말에 {bikeNo} 번호를 설정했습니다.</label>
        </> : <fieldset disabled={!!retryBlock}>
          <p role="alert">선택한 연결은 영구 차단됩니다. 현재 연결을 차단하면 이전 단말도 함께 사용할 수 없게 됩니다.</p>
          <label>차단 대상<select name="bindingId" defaultValue="" required><option value="" disabled>연결 선택</option>
            {data.blockableBindings.map(item => <option key={item.bindingId} value={item.bindingId}>
              {item.deviceId ?? item.bindingId} · {bindingLabel(item.keyState)} · {date(item.boundAt)}
            </option>)}</select></label>
          <label>사고 구분<select name="incidentKind" required defaultValue=""><option value="" disabled>선택</option>
            <option value="LOST">분실</option><option value="STOLEN">탈취</option></select></label>
          <label className="!block"><input type="checkbox" required/> 차단할 단말과 영구 차단에 따른 영향을 확인했습니다.</label>
        </fieldset>}
        {error && <p role="alert">{error}</p>}
        {retryBlock && !pending && <p>차단 결과가 확인되지 않았습니다. 같은 요청 번호로 결과를 확인하세요.</p>}
        <button className="primary mt-3">{retryBlock ? "차단 결과 확인" : mode === "block" ? "영구 차단" : "저장"}</button>
      </form>}
    </fieldset>}
  </Dialog>;
}

type Result = { rows: Bike[]; next?: string | null; counts?: number[] } | { error: string };

function Results({ profile, tenant, filters, open }: Props & {
  tenant: string; filters: Record<string, string>; open: (target: string) => void;
}) {
  const [pages, setPages] = useState<string[]>([]);
  const [result, setResult] = useState<Result>();
  const central = !profile.tenantId;
  useEffect(() => {
    const controller = new AbortController();
    call<Bike[]>(profile, central ? "centralBikeList" : "bikeList",
      { tenantId: tenant, query: { ...filters, cursor: pages.at(-1), size: 20 } }, controller.signal)
      .then(({ data, page, counts, httpStatus }) => {
        if (controller.signal.aborted) return;
        if (httpStatus !== 200 || !Array.isArray(data) || !page ||
            !(page.nextCursor === null || (typeof page.nextCursor === "string" && page.nextCursor && !pages.includes(page.nextCursor))) ||
            data.some(item => !bikeRow(item, tenant, central))) throw new Error(unknownResult);
        const summary = !central && object(counts) ? [counts.active, counts.inspection, counts.deviceCheck] : null;
        const valid = summary?.every((n): n is number => Number.isSafeInteger(n) && Number(n) >= 0);
        setResult({ rows: data, next: page.nextCursor, counts: valid ? summary : undefined });
      }).catch(e => {
        if (!controller.signal.aborted) setResult({ error: e.message });
      });
    return () => controller.abort();
  }, [profile, central, tenant, filters, pages]);
  function move(next: string[]) { setResult(undefined); setPages(next); }
  if (!result) return <p role="status">조회 중입니다.</p>;
  if ("error" in result) return <div className="toolbar"><p role="alert">{result.error}</p>
    <button onClick={() => move([...pages])}>다시 시도</button></div>;
  return <>
    {!central && (result.counts ?
      <dl className="page-totals" aria-label="검색 결과 상태별 대수">
        {["검색 결과", "운영", "점검", "단말 확인 필요"].map((label,i) =>
          <div key={label}><dt>{label}</dt><dd>{(i ? result.counts![i-1] : result.counts!.reduce((sum,n) => sum+n,0)).toLocaleString("ko-KR")}대</dd></div>)}
      </dl> : <p className="muted">상태별 총계를 확인할 수 없습니다.</p>)}
    {result.rows.length ? <div className="table-scroll"><table>
      <thead><tr><th>자전거 번호</th>{!central && <th>종류</th>}<th>운영 상태</th><th>미해결 사유</th></tr></thead>
      <tbody>{result.rows.map(row => <tr key={row.bikeNo}>
        <td><button onClick={() => open(row.bikeNo)}>{row.bikeNo}</button></td>
        {!central && <td>{row.bikeType && bikeTypes[row.bikeType]}</td>}
        <td>{bikeStates[row.operationStatus]}</td>
        <td>{row.reasons.map(item => typeof item === "string" ? item : item.reasonType).map(code => reasons[code] ?? code).join(", ") || "—"}</td>
      </tr>)}</tbody>
    </table></div> : <p>조건에 맞는 자전거가 없습니다.</p>}
    <div className="toolbar">
      <button disabled={!pages.length} onClick={() => move(pages.slice(0, -1))}>이전</button>
      {pages.length + 1}쪽
      <button disabled={!result.next} onClick={() => result.next && move([...pages, result.next])}>다음</button>
      <button onClick={() => move([...pages])}>새로고침</button>
    </div>
  </>;
}

export function Bikes({ profile }: Props) {
  if (!profile.tenantId) return <BikeScreen profile={profile}/>;
  return <RegionalPanel profile={profile} tenantId={profile.tenantId}>
    {local => <BikeScreen profile={local}/>}
  </RegionalPanel>;
}

function BikeScreen({ profile }: Props) {
  const [draftTenant, setDraftTenant] = useState("");
  const [tenant, setTenant] = useState(profile.tenantId ?? "");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [attempt, retry] = useState(0);
  const [target, select] = useState("");
  const [message, setMessage] = useState("");
  const close = () => select("");
  const reload = () => { setMessage(""); retry(n => n + 1); };
  const editor = { profile, close, reload, saved: (text: string) => { setMessage(text); close(); retry(n => n + 1); } };
  return <section className="panel">
    <h2>자전거 목록</h2>
    <form className="toolbar" onReset={() => {
      setDraftTenant(""); setTenant(profile.tenantId ?? ""); setFilters({}); setMessage(""); retry(n => n+1);
    }} onSubmit={e => {
      e.preventDefault();
      const input = values(e.currentTarget);
      setTenant(profile.tenantId ?? input.tenantId);
      delete input.tenantId;
      setFilters(input);
      retry(n => n + 1);
      setMessage("");
    }}>
      {!profile.tenantId && <label>지자체 번호<input name="tenantId" required pattern="(?!000)[0-9]{3}"
        value={draftTenant} onChange={event => {
          setDraftTenant(event.target.value);
          setTenant("");
          setFilters({});
          setMessage("");
          close();
        }} placeholder="001~999"/></label>}
      <Fragment key={draftTenant}>
        <label>자전거 번호<input name="bikeNo" maxLength={10} pattern="[0-9\-]{1,10}" placeholder="번호 일부"/></label>
        {profile.tenantId && <label>종류<select name="bikeType"><option value="">전체</option><Options choices={bikeTypes}/></select></label>}
        <label>운영 상태<select name="operationStatus"><option value="">전체</option><Options choices={bikeStates}/></select></label>
        <label>미해결 사유<select name="reasonType"><option value="">전체</option><Options choices={reasons}/></select></label>
      </Fragment>
      <button>조회</button><button type="reset">초기화</button>
      {profile.tenantId && <button type="button" className="primary ml-auto" onClick={() => select("new")}>자전거 등록</button>}
    </form>
    {message && <p role="status">{message}</p>}
    {!validTenant(tenant) ? <p>조회할 지자체 번호를 입력해 주세요.</p> :
      profile.tenantId ? <>
        <Results key={attempt} profile={profile} tenant={tenant} filters={filters} open={select}/>
        {target === "new" ? <BikeCreate {...editor}/> : target && <BikeDialog key={target} {...editor} tenant={tenant} bikeNo={target}/>}
      </> : <RegionalPanel profile={profile} tenantId={tenant}>
        {local => <>
          <Results key={attempt} profile={local} tenant={tenant} filters={filters} open={select}/>
          {target && <BikeDialog key={target} {...editor} profile={local} tenant={tenant} bikeNo={target}/>}
        </>}
      </RegionalPanel>}
  </section>;
}
