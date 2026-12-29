"use client";

import { useState } from "react";
import type { Profile } from "@/lib/admin/access";
import { call, requestId, RequestError } from "@/lib/admin/client";
import { centerInput, centerSaved, validMaintenanceCenter, type MaintenanceCenter } from "@/lib/admin/field";
import { Dialog, Facts, uncertain, useMutation, usePages, values } from "./AccountParts";

type Props = { profile: Profile };
type EditorProps = Props & { previous?: MaintenanceCenter; close: () => void; saved: (message: string) => void };
type Registration = { body: Record<string,unknown>; key: string };

function CenterEditor({ profile, previous, close, saved }: EditorProps) {
  const [retry, setRetry] = useState<Registration>();
  const [review, setReview] = useState<Record<string,unknown>>();
  const [stale, setStale] = useState(false);
  const { run, pending, error } = useMutation();
  const title = previous ? "정비센터 수정" : "정비센터 등록";

  function save(body: Record<string,unknown>) {
    run(async () => {
      const registration = retry ?? { body, key: requestId() };
      try {
        const { httpStatus, data } = previous
          ? await call<MaintenanceCenter>(profile, "centerUpdate", { params: { centerId: previous.centerId }, body })
          : await call<MaintenanceCenter>(profile, "centerCreate", registration);
        if (httpStatus !== (previous ? 200 : 201) || !centerSaved(data, profile.tenantId, body, previous))
          throw new Error("저장 결과를 확인할 수 없습니다.");
        saved(data.centerName + (previous ? " 정보를 수정했습니다." : " 등록을 확인했습니다.") +
          " 권역과 기사 관리에 반영되기까지 시간이 걸릴 수 있습니다.");
      } catch (e) {
        if (previous && e instanceof RequestError && e.code === "BIK_CENTER_CONFLICT") {
          setStale(true);
          throw new Error("다른 관리자가 먼저 변경했습니다. 창을 닫고 목록을 새로고침해 주세요.");
        }
        if (uncertain(e)) {
          if (!previous) setRetry(registration);
          else setStale(true);
          throw new Error("반영 여부를 확인할 수 없습니다. " + (previous
            ? "창을 닫고 센터 목록에서 최신 버전을 다시 확인하세요." : "같은 등록 번호와 입력으로 다시 확인하거나 센터 목록을 조회하세요."));
        }
        if (!retry) setReview(undefined);
        throw e;
      }
    });
  }

  return <Dialog title={title} onClose={close} pending={pending}>
    <form onSubmit={e => {
      e.preventDefault();
      const fields = values(e.currentTarget);
      run(async () => setReview(centerInput(fields, previous)));
    }}>
      <fieldset className="fields" disabled={pending || !!review}>
        <label>센터명<input required name="centerName" defaultValue={previous?.centerName}/></label>
        <label>주소<input required name="address" defaultValue={previous?.address}/></label>
        <label>위도<input required type="number" step="0.0000001" name="latitude" min="-90" max="90" defaultValue={previous?.latitude}/></label>
        <label>경도<input required type="number" step="0.0000001" name="longitude" min="-180" max="180" defaultValue={previous?.longitude}/></label>
        {previous && <>
          <label>사용 상태<select name="useStatus" defaultValue={previous.useStatus}>
            <option value="ENABLED">사용 중</option><option value="DISABLED">사용 중지</option>
          </select></label>
          <label>변경 사유<input name="changeReason" required/></label>
        </>}
      </fieldset>
      {!review && <button className="primary" disabled={pending}>입력 확인</button>}
    </form>
    {review && !stale && <>
      <p>{retry ? "입력한 내용으로 등록 결과를 다시 확인합니다." : "위 내용으로 " + title + "을 진행할까요?"}</p>
      <div className="toolbar">
        {!retry && <button disabled={pending} onClick={() => setReview(undefined)}>다시 작성</button>}
        <button disabled={pending} className="primary" onClick={() => save(review)}>
          {retry ? "등록 결과 확인" : previous ? "수정 확정" : "등록 확정"}
        </button>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
  </Dialog>;
}

export function CenterRecords({ profile, changed }: Props & { changed: (message: string) => void }) {
  const records = usePages<unknown>(profile, "maintenanceCenters");
  const [editor, edit] = useState<MaintenanceCenter | "new">();
  const [selected, select] = useState<MaintenanceCenter>();
  const close = () => { edit(undefined); select(undefined); };
  return <section className="panel" aria-label="정비센터 관리">
    <div className="toolbar">
      <h2 className="mr-auto">정비센터 관리</h2>
      <button className="primary" onClick={() => edit("new")}>정비센터 등록</button>
    </div>
    <form className="toolbar" onSubmit={e => { e.preventDefault(); records.search(e.currentTarget); }}>
      <label>센터 상태<select name="useStatus"><option value="">전체</option>
        <option value="ENABLED">사용 중</option><option value="DISABLED">사용 중지</option></select></label>
      <button>조회</button><button type="button" onClick={e => { const f = e.currentTarget.form!; f.reset(); records.search(f); }}>초기화</button>
    </form>
    {records.feedback}
    {records.data && (!records.data.length ? <p>조건에 맞는 센터가 없습니다.</p> :
      <div className="table-scroll"><table>
        <thead><tr><th>센터명</th><th>주소</th><th>사용 상태</th><th>버전</th><th>정보 변경</th></tr></thead>
        <tbody>{records.data.map((c, index) => validMaintenanceCenter(c, profile.tenantId) ? <tr key={c.centerId}>
          <td><button onClick={() => select(c)}>{c.centerName}</button></td><td>{c.address}</td>
          <td><span className="state-tag" data-state={c.useStatus === "ENABLED" ? "ACTIVE" : "STOPPED"}>{c.useStatus === "ENABLED" ? "사용 중" : "사용 중지"}</span></td>
          <td>{c.centerVersion}</td><td><button onClick={() => edit(c)}>수정</button></td>
        </tr> : <tr key={"incomplete-" + index}>
          <td colSpan={4}>센터 정보 확인 불가 · 필수 정보가 누락되었거나 잘못되었습니다.</td>
          <td><button type="button" onClick={records.refresh}>다시 조회</button></td>
        </tr>)}</tbody>
      </table></div>)}
    {records.controls}
    {selected && <Dialog title={selected.centerName} onClose={close}>
      <Facts items={{ "센터 번호": selected.centerId, "주소": selected.address, "위도": selected.latitude, "경도": selected.longitude,
        "사용 상태": selected.useStatus === "ENABLED" ? "사용 중" : "사용 중지", "버전": selected.centerVersion }}/>
    </Dialog>}
    {editor && <CenterEditor profile={profile} previous={editor === "new" ? undefined : editor} close={close}
      saved={message => { close(); records.refresh(); changed(message); }}/>}
  </section>;
}
