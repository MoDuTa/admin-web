"use client";

import { RegionalPanel } from "./RegionalPanel";

import { useEffect, useRef, useState } from "react";
import { validTenant, type Profile } from "@/lib/admin/access";
import { useSearchParams } from "next/navigation";
import type { Menu } from "@/lib/admin/navigation";
import { call, RequestError } from "@/lib/admin/client";
import {
  correctionMethods, decisions, methods, optionsFor, pendingNotice, reportBody, reportOutcome, siteResults, statuses, types,
  stationCheckNotice, stationComparison, stationNote, UnconfirmedCorrection, validReportPage, validDetail, sameTarget, reflectsReceipt, rejectReason, type ReportDetail, type ReportRow, type ReportReceipt,
} from "@/lib/admin/reports";
import { date, Dialog, Facts, useMutation, useRead, values } from "./AccountParts";

type Scope = { profile: Profile; tenantId: string };
type Result = ReturnType<typeof reportOutcome>;
const unknownResponse = "조회 결과를 확인할 수 없습니다. 다시 조회해 주세요.";
const closeReasons: Record<string, string> = {
  ADMIN: "관리자 종결", UNREGISTERED_BIKE: "미등록 자전거", INTAKE_REJECTED: "접수 거절",
  INTAKE_DONE: "정비센터 입고", LONG_UNRECOVERED: "장기 미회수", BREAKDOWN_CLEARED: "고장 사유 해제",
};
const labels = { RETURN_ISSUE: "반납 확인 실패", UNLOCK_FAIL: "잠금 해제 실패", BRAKE: "브레이크", PEDAL: "페달", LOCK: "잠금장치", OTHER: "기타 고장" };

function subtype(report: ReportRow) {
  return report.subType ? labels[report.subType as keyof typeof labels] ?? report.subType : types[report.reportType];
}

function Summary({ profile, tenantId }: Scope) {
  const { data, feedback, refresh } = useRead<{
    tenantId: string; receivedCount: number; inProgressCount: number; longPendingCount: number; countedAt: string;
  }>(profile, "reportSummary", { tenantId });
  return <section className="panel">
    <div className="toolbar"><h2 className="mr-auto">지자체 {tenantId} 미처리 현황</h2><button onClick={refresh}>집계 새로고침</button></div>
    {feedback ?? (data?.tenantId === tenantId && [data.receivedCount, data.inProgressCount, data.longPendingCount].every(n => Number.isSafeInteger(n) && n >= 0)
      ? <Facts items={{ "접수": data.receivedCount + "건", "처리 중": data.inProgressCount + "건",
        "장기 미처리": data.longPendingCount + "건", "집계 시각": date(data.countedAt) }}/>
      : <p role="alert">{unknownResponse}</p>)}
  </section>;
}

function DecisionFields({ report, decision }: { report: ReportDetail; decision: string }) {
  const choices = correctionMethods(report);
  const [method, setMethod] = useState(choices[0]);
  const [site, setSite] = useState("NO_CHANGE");
  const correcting = decision === "CORRECTION";
  const checking = decision === "SITE_CHECK";
  const returning = correcting && method === "RETURN_CORRECTION";
  return <>
    <div className="fields">
      {correcting && <label>처리 방식<select name="handlingMethod" value={method} required
        onChange={e => setMethod(e.target.value as keyof typeof methods)}>
        {choices.map(m => <option key={m} value={m}>{methods[m]}</option>)}
      </select></label>}
      {returning && <label>반납 대여소 번호<input name="returnStationId" maxLength={40} required/></label>}
      {checking && <label>현장 확인 결과<select name="siteResult" value={site} onChange={e => setSite(e.target.value)}>
        {Object.entries(siteResults).map(([key, text]) =>
          <option key={key} value={key} disabled={key !== "NO_CHANGE" && !report.bikeNo}>{text}</option>)}
      </select></label>}
      {checking && site === "RELOCATED" && <label>확인한 대여소 번호<input name="siteStationId" maxLength={40} required/></label>}
      {(checking || returning) && <label>현장 확인 시각 (한국 시간)
        <input type="datetime-local" name="siteCheckedAt" required={checking ? site !== "NO_CHANGE" : report.unlockTarget === "TEMP_LOCK"}/>
      </label>}
    </div>
    {(correcting || (checking && site !== "NO_CHANGE") || (decision === "NO_ISSUE" && report.reportType === "USAGE_RETURN")) &&
      <p className="muted">대여 서비스 연동 준비 중입니다. 처리 결정 제출 후 결과 확인이 지연될 수 있습니다.</p>}
    <label>내부 메모 (선택)<textarea rows={2} name="memo" maxLength={300}/></label>
  </>;
}

function ReportDialog({ profile, tenantId, reportId, close, updated, receipt, remember }: Scope & {
  reportId: string; close: () => void; updated: () => void;
  receipt?: ReportReceipt; remember: (next: ReportReceipt) => void;
}) {
  const central = profile.roleCode === "CENTRAL_MASTER";
  const prefix = central ? "endedReport" : "report";
  const args = { tenantId, params: { reportId } };
  const { data, refresh, feedback } = useRead<ReportDetail>(profile, prefix + "Detail", args);
  const { run, error, pending } = useMutation();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [decision, setDecision] = useState("REPLY");
  const [result, setResult] = useState<Result>();
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState("");
  const [hideError, setHideError] = useState(false);
  const reload = () => { setDecision("REPLY"); refresh(); setStale(false); setHideError(true); };
  if (!data || !validDetail(data, reportId, tenantId) || !reflectsReceipt(data, receipt)) {
    const comparison = data && stationComparison(data, reportId, tenantId, receipt);
    return <Dialog title="신고 상세" onClose={close} pending={pending}>
      {notice && <p role="alert">{notice}</p>}
      {feedback && result?.pendingId && <p role="status">{pendingNotice}</p>}
      {feedback ?? <>
        <p role="alert">{receipt?.returnStationId ? stationCheckNotice : unknownResponse}</p>
        {comparison && <div role="group" aria-label="반납 대여소 비교">
          <h3>반납 대여소 비교</h3>
          <Facts items={{
            "신고 번호": comparison.reportId, "결정 번호": comparison.decisionId,
            "최초 요청 대여소": comparison.requested, "결정 이력 대여소": comparison.history ?? "확인 불가",
            "수락 결과 대여소": comparison.rental ?? "확인 불가",
          }}/>
        </div>}
        <button onClick={reload}>다시 시도</button>
      </>}
    </Dialog>;
  }
  const awaiting = data.decisions.some(d => d.decisionStatus === "PENDING");
  const options = optionsFor(data);
  const replyOnly = decision === "REPLY";
  const required = replyOnly || decision === "NO_ISSUE" || decision === "ANSWERED";
  return <Dialog title={subtype(data) + " · " + statuses[data.status]} onClose={close} pending={pending}>
    {result && !result.pendingId && !data.decisions.some(item =>
      item.decisionId === result.receipt.decisionId && stationNote(item) === result.text) &&
      <p role={result.warning ? "alert" : "status"}>{result.text}</p>}
    {result?.replyWarning && <p role="alert">{result.replyWarning}</p>}
    {notice && <p role="alert">{notice}</p>}
    {awaiting && <p role="status">{pendingNotice}</p>}
    <Facts items={{ "신고 번호": reportId, "접수 시각": date(data.receivedAt), "자전거": data.bikeNo,
      "신고 위치": data.locationLat != null && data.locationLng != null ? data.locationLat + ", " + data.locationLng : null,
      "잠금 대여소": data.lockedStationId, "도난 보류": data.isTheftHold === true ? "보류 중" : data.isTheftHold === false ? "없음" : null,
      "대여 / 요청 번호": data.rentalId ?? data.rentRequestId,
      "잠금 해제 대상": data.unlockTarget === "TEMP_LOCK" ? "임시잠금" : data.unlockTarget === "RENT_REQUEST" ? "대여 시작" : null }}/>
    {data.reportType === "USAGE_RETURN" && <p className="muted">대여 상세 조회는 연동 준비 중입니다. 신고에 연결된 대여·요청 번호와 자전거를 확인하세요. 종료 시각과 요금은 대여 서비스에서 결정합니다.</p>}
    {data.closure && <p>종결 · {date(data.closure.closedAt)} · {Object.hasOwn(closeReasons, data.closure.closeReason) ? closeReasons[data.closure.closeReason] : data.closure.closeReason}</p>}
    <h3>신고 내용</h3><p className="whitespace-pre-wrap">{data.content || "내용 없음"}</p>
    {data.publicReply && <><h3>공개 답변 · {date(data.repliedAt)}</h3><p className="whitespace-pre-wrap">{data.publicReply}</p></>}
    <div className="toolbar"><h3 className="mr-auto">결정 이력</h3><button disabled={pending} onClick={() => { setNotice(""); setResult(undefined); reload(); }}>상세 새로고침</button></div>
    {data.decisions.length ? data.decisions.map(item => <div key={item.decisionId} className="mb-3">
      <strong>{decisions[item.decision]} · {{ PENDING: "결과 확인 중", ACCEPTED: "수락", REJECTED: "거절" }[item.decisionStatus]}</strong>
      <p className="muted">{date(item.decidedAt)} {item.rejectCode ? rejectReason(item.rejectCode) + " (" + item.rejectCode + ")" : item.rentalResult}</p>
      {item.handlingMethod === "RETURN_CORRECTION" && <p className="muted">
        요청 대여소 · {item.returnStationId}
        {stationNote(item) && <strong className="block">{stationNote(item)}</strong>}
      </p>}
      {(item.resultDetail?.rental || item.resultDetail?.fee) && <Facts items={{
        "대여 상태": item.resultDetail.rental?.status, "종료 시각": date(item.resultDetail.rental?.endedAt),
        "반납 대여소": item.resultDetail.rental?.returnStationId,
        "요금": item.resultDetail.fee?.feeAmount != null ? item.resultDetail.fee.feeAmount.toLocaleString("ko-KR") + "원 · " + item.resultDetail.fee.feeRevision + "차" : null,
      }}/>}
      {item.memo && <p>내부 메모 · {item.memo}</p>}
    </div>) : <p className="muted">결정 이력이 없습니다.</p>}
    {!(central && data.status === "CLOSED") && <form key={data.version} className="mt-4" onSubmit={event => {
      event.preventDefault();
      const fields = values(event.currentTarget);
      run(async () => {
        setResult(undefined);
        setHideError(false);
        setNotice("");
        const body = reportBody(data, fields, tenantId);
        if (!window.confirm(replyOnly ? "시민에게 답변을 공개할까요?" : "처리 결정을 제출할까요? 수락된 결정은 변경할 수 없습니다.")) return;
        try {
          const controller = new AbortController();
          request.current = controller;
          const { signal } = controller;
          const latest = await call<ReportDetail>(profile, prefix + "Detail", args, signal);
          if (signal.aborted) return;
          if (latest.httpStatus !== 200 || !sameTarget(data, latest.data, tenantId) || !reflectsReceipt(latest.data, receipt)) {
            setNotice("신고 내용이나 처리 상태가 변경되어 제출하지 않았습니다. 최신 상세를 확인해 주세요.");
            updated();
            reload();
            return;
          }
          const res = await call(profile, prefix + (replyOnly ? "Reply" : "Decision"), { ...args, body }, signal);
          if (signal.aborted) return;
          const outcome = reportOutcome(data, body, res.httpStatus, res.data, tenantId);
          setResult(outcome);
          // A reply can be edited while a decision is pending. Keep tracking both.
          remember(replyOnly ? { ...receipt, ...outcome.receipt } : outcome.receipt);
          updated();
          reload();
        } catch (failure) {
          if (failure instanceof UnconfirmedCorrection) {
            remember(failure.receipt);
            updated();
            reload();
            return;
          }
          if (failure instanceof RequestError && failure.status === 409) {
            setNotice(failure.code === "RPT_DECISION_IN_PROGRESS" ? "이전 결정의 결과 확인 중입니다. 결정 이력을 확인해 주세요." :
              "이미 처리됐거나 변경된 신고입니다. 최신 상세를 확인해 주세요.");
            updated();
            reload();
            return;
          }
          setStale(true);
          throw failure;
        }
      });
    }}>
      <fieldset disabled={pending || stale} className="grid gap-3">
        <label>처리 내용<select name="decision" value={decision} onChange={e => setDecision(e.target.value)}>
          <option value="REPLY">공개 답변만 저장</option>
          {options.map(code => <option key={code} value={code}>{decisions[code]}</option>)}
        </select></label>
        {!replyOnly && <DecisionFields key={decision} report={data} decision={decision}/>}
        <label>시민 공개 답변{!required && " (선택)"}<textarea rows={3} name="publicReply" maxLength={500}
          key={decision} defaultValue={replyOnly ? data.publicReply ?? "" : ""} required={required}/></label>
        <button className="primary">{pending ? "제출 중" : replyOnly ? "공개 답변 저장" : "처리 결정 제출"}</button>
      </fieldset>
      {error && !hideError && <p role="alert">{error}</p>}
      {stale && <button onClick={() => { updated(); reload(); }} type="button">최신 처리 결과 확인</button>}
    </form>}
  </Dialog>;
}

function ReportList({ profile, tenantId, updated, bikeNo = "" }: Scope & { updated?: () => void; bikeNo?: string }) {
  const ended = profile.roleCode === "CENTRAL_MASTER";
  const [filters, filter] = useState<Record<string, string>>(bikeNo ? { bikeNo } : {});
  const [periodError, setPeriodError] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [pages, setPages] = useState<string[]>([]);
  const [reportId, select] = useState("");
  // Keep the original decision across dialog reopens in this region only.
  const [receipts, setReceipts] = useState<Record<string, ReportReceipt>>({});
  const refreshButton = useRef<HTMLButtonElement>(null);
  const page = useRead<ReportRow[]>(profile, ended ? "endedReportList" : "reportList", {
    tenantId, query: { ...filters, size: 10, cursor: pages.at(-1) },
  }, true);
  const validPage = page.data && validReportPage(page.data, tenantId, filters);
  return <section className="panel">
    <h2>{ended ? "운영 종료 지자체 신고" : "신고 목록"}</h2>
    <form className="toolbar" key={formKey} onSubmit={e => {
      e.preventDefault();
      const fields = values(e.currentTarget);
      if (fields.receivedFrom && fields.receivedTo && fields.receivedFrom > fields.receivedTo) {
        setPeriodError(true);
        return;
      }
      setPeriodError(false); filter(fields); setPages([]); select(""); page.refresh();
    }}>
      <label>신고 유형<select name="reportType"><option value="">전체</option>
        {Object.entries(types).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
      <label>상태<select name="status"><option value="">전체</option>
        {Object.entries(statuses).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
      <label>접수 시작일<input type="date" name="receivedFrom"/></label>
      <label>접수 종료일<input type="date" name="receivedTo"/></label>
      <label>자전거 번호<input name="bikeNo" defaultValue={!formKey ? bikeNo : ""} pattern={tenantId + "-[0-9]{6}"} placeholder={tenantId + "-000001"}/></label>
      <label className="!block py-2"><input type="checkbox" name="isLongPending" value="true"/> 장기 미처리만</label>
      <button className="primary">조회</button>
      <button type="button" onClick={() => {
        setFormKey(k => k + 1); setPeriodError(false); filter({}); setPages([]); select(""); page.refresh();
      }}>초기화</button>
    </form>
    {periodError && <p role="alert">접수 종료일은 시작일 이후로 선택해 주세요.</p>}
    {page.feedback}
    {page.data && (!validPage ?
      <p role="alert">{unknownResponse}</p> :
      !page.data.length ? <p>조건에 맞는 신고가 없습니다.</p> : <div className="table-scroll">
        <table>
          <thead><tr><th>유형·상세</th><th>자전거</th><th>접수 시각</th><th>경과 시간</th><th>상태</th><th>처리 결정</th><th>답변</th></tr></thead>
          <tbody>{page.data.map(row => <tr key={row.reportId}>
            <td><button onClick={() => select(row.reportId)}>{subtype(row)}</button></td>
            <td>{row.bikeNo ?? "—"}</td><td>{date(row.receivedAt)}</td>
            <td>{row.elapsedMinutes}분 {row.isLongPending && <strong className="text-red-700">장기 미처리</strong>}</td>
            <td>{statuses[row.status]}</td><td>{row.finalDecision ? decisions[row.finalDecision] : "—"}</td>
            <td>{row.hasReply ? "등록" : "미등록"}</td>
          </tr>)}</tbody>
        </table>
      </div>)}
    <div className="toolbar">
      <button disabled={!page.data || !pages.length} onClick={() => setPages(pages.slice(0, -1))}>이전</button>
      <span>{pages.length + 1}쪽</span>
      <button disabled={!validPage || !page.next || pages.includes(page.next)} onClick={() => page.next && setPages([...pages, page.next])}>다음</button>
      <button ref={refreshButton} onClick={page.refresh}>새로고침</button>
    </div>
    {reportId && <ReportDialog key={reportId} {...{ profile, tenantId, reportId }} receipt={receipts[reportId]}
      remember={next => setReceipts(previous => ({ ...previous, [reportId]: next }))}
      close={() => {
        select("");
        // A refreshed table can replace the original trigger after a write.
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) refreshButton.current?.focus({ preventScroll: true });
        });
      }}
      updated={() => { page.refresh(); updated?.(); }}/>}
  </section>;
}

export function Reports({ profile }: { profile: Profile; menu: Menu }) {
  const search = useSearchParams();
  const bikeNo = search.get("bikeNo") ?? "";
  const [tenant, select] = useState("");
  const [showReports, show] = useState(false);
  const [attempt, refresh] = useState(0);
  if (profile.tenantId) {
    if (bikeNo && (!/^\d{3}-\d{6}$/.test(bikeNo) || !bikeNo.startsWith(profile.tenantId + "-")))
      return <p role="alert">소속 지자체의 자전거 번호를 확인해 주세요.</p>;
    const tenantId = profile.tenantId;
    return <RegionalPanel profile={profile} tenantId={tenantId}>
      {local => <ReportList key={bikeNo} profile={local} tenantId={tenantId} bikeNo={bikeNo}/>}
    </RegionalPanel>;
  }
  return <>
    <form className="panel" onSubmit={event => {
      event.preventDefault(); select(values(event.currentTarget).tenantId); refresh(n => n + 1);
    }}>
      <div className="toolbar">
        <label>지자체 번호<input name="tenantId" required inputMode="numeric" pattern="(?!000)[0-9]{3}"
          placeholder="001~999" onChange={() => { select(""); show(false); }}/></label>
        <button className="primary">현황 조회</button>
      </div>
      <p className="muted">지역 운영 종료가 확정되면 행안부 대표 관리자가 미종결 신고를 이어서 처리할 수 있습니다.</p>
    </form>
    {validTenant(tenant) && <RegionalPanel profile={profile} tenantId={tenant}>
      {local => <>
        <Summary key={attempt} profile={local} tenantId={tenant}/>
        {profile.roleCode === "CENTRAL_MASTER" && <>
          <button type="button" aria-pressed={showReports} onClick={() => show(!showReports)}>운영 종료 지자체 신고 조회</button>
          {showReports && <ReportList profile={local} tenantId={tenant} updated={() => refresh(n => n + 1)}/>}
        </>}
      </>}
    </RegionalPanel>}
  </>;
}
