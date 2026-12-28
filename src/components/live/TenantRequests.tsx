"use client";

import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { type Profile } from "@/lib/admin/access";
import { call, requestId, RequestError } from "@/lib/admin/client";
import { uuid7 } from "@/lib/admin/commands";
import {
  canRetryActivation, decisionResult, requestStates, requestTypes, submission, validActivation, validCheck,
  type Activation, type ActivationDetail, type ActivationRetry, type Decision, type Readiness, type TenantDetail,
} from "@/lib/admin/tenants";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { date, Dialog, Facts, uncertain, useMutation, usePages, useRead, values } from "./AccountParts";

const checkLabels: Record<string, string> = {
  OPERATION_POLICY: "운영 정책", PASS_PRODUCT: "판매 이용권", STATION: "반납 대여소",
  BIKE: "대여 가능 대여소", DRIVER: "활동 배송기사", MIGRATION_READY: "이관 준비",
  MET: "충족", NOT_MET: "미충족", UNKNOWN: "확인 불가", NOT_APPLICABLE: "적용 제외",
  NONE: "", PREPARE_AND_RECHECK: "준비 후 다시 점검", CHECK_LINK_AND_RECHECK: "연동 상태 확인 후 다시 점검",
  NO_ACTIVE_POLICY: "시행 중인 정책 없음", PASS_COUNT_OUT_OF_RANGE: "판매 이용권 1~20개 필요",
  NO_BEACON_STATION: "비콘 설치 대여소 없음", NO_RENTABLE_STATION: "대여 가능 대여소 없음",
  NO_ACTIVE_DRIVER: "활동 중인 배송기사 없음", NO_RESPONSE: "응답 없음", NO_LEGACY_SERVICE: "기존 서비스 없음",
  IMPORT_MISSING: "이관 자료 미수신", IMPORT_PENDING: "최신 이관 정책 확정 필요", IMPORT_UNKNOWN: "최신 이관 정책의 확정 여부 확인 불가",
  TARGET_UNKNOWN: "이관 대상 확인 불가", ROSTER_ONLY: "계정 사전 등록 완료, 종료 확정본 대기 중",
  REGISTERING: "계정 등록 중", ALL_VERIFIED: "검증 완료", PASS: "통과", SKIPPED: "생략", NOT_TARGET: "대상 아님",
};
const label = (code: string) => Object.hasOwn(checkLabels, code) ? checkLabels[code] : code;

function Check({ result }: { result: Readiness }) {
  return <>
    <h3>{requestTypes[result.requestType]} 점검 · {result.isPassed ? "통과" : "미통과"}</h3>
    <p className="muted">{date(result.checkedAt)} 기준</p>
    <Table>
      <TableHeader><TableRow><TableHead>점검 항목</TableHead><TableHead>결과</TableHead>
        <TableHead>수량</TableHead><TableHead>사유 및 다음 조치</TableHead></TableRow></TableHeader>
      <TableBody>{result.items.map(item => <TableRow key={item.itemCode}>
        <TableCell>{label(item.itemCode)}</TableCell><TableCell>{label(item.result)}</TableCell>
        <TableCell>{item.measuredCount ?? "—"}</TableCell>
        <TableCell className="whitespace-normal">{[item.reasonCode && label(item.reasonCode), label(item.nextAction)]
          .filter(Boolean).join(" · ") || "—"}</TableCell>
      </TableRow>)}</TableBody>
    </Table>
  </>;
}

// Only the request number is included in the URL. The server rechecks scope on every read.
function view(requests: boolean, id?: string, replace = false) {
  const url = new URL(window.location.href);
  if (requests) url.searchParams.set("view", "activation");
  else url.searchParams.delete("view");
  if (id) url.searchParams.set("requestId", id);
  else url.searchParams.delete("requestId");
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
}

export function ActivationTools({ profile, detail, submitted, onSubmitted, refresh, setSubmitting, retry, setRetry }: {
  setSubmitting: (busy: boolean) => void;
  retry?: ActivationRetry; setRetry: (request?: ActivationRetry) => void;
  profile: Profile; detail: TenantDetail; submitted: string; onSubmitted: (id: string) => void; refresh: () => void;
}) {
  const {run, pending, error} = useMutation();
  const [check, setCheck] = useState<Readiness>();
  const [reason, setReason] = useState("");
  const [stale, setStale] = useState(false);
  const [notSubmitted, setNotSubmitted] = useState(false);
  const params = { tenantId: detail.tenantId };
  const type = detail.operationStatus === "READY" ? "ACTIVATE" : detail.operationStatus === "PAUSED" ? "RESUME" : null;
  const waiting = detail.pendingRequest?.requestId;
  if (waiting && waiting === submitted && type) return <div className="toolbar">
    <p role="status">{requestTypes[type]} 요청이 접수되었습니다.</p>
    <button onClick={() => view(true, submitted)}>접수한 요청 상세</button>
  </div>;
  if (waiting && uuid7.test(waiting)) return <button onClick={() => view(true, waiting)}>대기 요청 상세</button>;
  if (!type || profile.roleCode !== "TENANT_MASTER" || profile.tenantId !== detail.tenantId ||
      !detail.availableActions?.includes("PRECHECK") || detail.pendingRequest) return null;
  if (retry && !canRetryActivation(profile, detail, retry))
    return <p role="alert">이전 요청의 처리 상태를 확인할 수 없습니다. 지자체 정보와 요청 목록을 다시 확인해 주세요.</p>;
  const canSubmit = detail.availableActions.includes("SUBMIT_REQUEST") && detail.pendingRequest === null;
  const requestType = type;
  const title = requestTypes[requestType];

  async function inspect() {
    setCheck(undefined);
    setNotSubmitted(false);
    const {data, httpStatus} = await call(profile, "ownReadiness", {params});
    if (httpStatus !== 200 || !validCheck(data, requestType)) throw new Error("점검 결과가 올바르지 않습니다. 지자체 정보를 다시 조회해 주세요.");
    setCheck(data);
  }
  async function submit() {
    if (!retry && !reason.trim()) throw new Error("요청 사유를 입력해 주세요.");
    const request = retry ?? { requestType, args: { params, body:{reason:reason.trim()}, key:requestId() } };
    setSubmitting(true);
    try {
      if (retry) {
        const latest = await call<TenantDetail>(profile, "ownTenant", {params});
        if (latest.httpStatus !== 200 || !canRetryActivation(profile, latest.data, retry)) {
          if (latest.httpStatus === 200 && latest.data?.tenantId === detail.tenantId &&
              latest.data.pendingRequest && uuid7.test(latest.data.pendingRequest.requestId)) setRetry();
          refresh();
          return;
        }
      }
      const {data, httpStatus} = await call(profile, "ownActivationSubmit", request.args);
      const result = submission(data, httpStatus, requestType);
      setCheck(result.check);
      setNotSubmitted(!result.requestId);
      setRetry();
      if (result.requestId) onSubmitted(result.requestId);
    } catch (e) {
      if (uncertain(e)) setRetry(request);
      else if (e instanceof RequestError && e.status === 409) setStale(true);
      throw e;
    } finally {
      setSubmitting(false);
    }
  }
  return <section className="mt-4 grid gap-3">
    <div className="toolbar">
      <h3 className="mr-auto">{title} 요청</h3>
      <button disabled={pending || !!retry || stale} onClick={() => void run(inspect)}>사전 점검</button>
    </div>
    {notSubmitted && <p role="alert">제출 시 점검을 통과하지 못해 요청이 접수되지 않았습니다. 미충족 사유를 확인하고 다시 사전 점검해 주세요.</p>}
    {check && <Check result={check} />}
    {(check?.isPassed || retry) && canSubmit && !stale && <form onSubmit={e => {
      e.preventDefault();
      void run(submit);
    }} className="grid gap-3">
      <label>요청 사유<textarea required disabled={pending || !!retry} value={retry?.args.body.reason ?? reason} onChange={e => setReason(e.target.value)} /></label>
      <p className="muted">제출할 때 다시 점검합니다. 모든 항목을 통과해야 요청이 접수됩니다.</p>
      {retry && <p>처리 여부가 확인되지 않았습니다. 재시도 시 대기 요청이 없으면 같은 사유와 요청 번호로 제출합니다.</p>}
      <div className="toolbar"><button className="primary" disabled={pending}>{retry ? "동일 요청 재시도" : "요청 제출"}</button></div>
    </form>}
    {pending && <p role="status">점검 중입니다.</p>}
    {error && <p role="alert">{error}</p>}
    {stale && <button onClick={refresh}>최신 상태 확인</button>}
  </section>;
}

const decisions = { activationAccept: "수락", activationReject: "반려", ownActivationCancel: "요청 취소" };
function RequestDialog({profile, id, close, changed}: {
  profile: Profile; id: string; close: () => void; changed: () => void;
}) {
  const {data, feedback, refresh} = useRead<ActivationDetail>(profile, profile.tenantId ? "ownActivationDetail" : "activationDetail",
    {params:{requestId:id}});
  const [action, setAction] = useState<Decision>();
  const [notice, setNotice] = useState("");
  const [missed, setMissed] = useState<Readiness>();
  const [stale, setStale] = useState(false);
  const {run, error, pending} = useMutation();
  const valid = data && validActivation(data, profile.tenantId) && data.requestId === id && data.submittedCheck &&
    (!data.currentCheck || validCheck(data.currentCheck, data.requestType));
  const options: Decision[] = [];
  if (valid && data.status === "PENDING" && !stale) {
    if (profile.roleCode === "TENANT_MASTER") options.push("ownActivationCancel");
    if (profile.roleCode === "CENTRAL_MASTER") {
      if (data.currentCheck) options.push("activationAccept");
      options.push("activationReject");
    }
  }
  async function decide(row: ActivationDetail, command: Decision, fields: Record<string,string>) {
    if (!options.includes(command)) return;
    const {documentNo, receivedOn, rejectReason} = fields;
    if (!!documentNo !== !!receivedOn) throw new Error("수락 공문 문서번호와 접수일을 함께 입력해 주세요.");
    const body = command === "activationAccept" ? (documentNo ? {documentNo, receivedOn} : {})
      : command === "activationReject" ? (rejectReason ? {rejectReason} : {}) : undefined;
    try {
      const {data: result, httpStatus} = await call(profile, command, {params:{requestId:id}, body});
      const failed = decisionResult(command, row, result, httpStatus);
      setMissed(failed);
      setAction(undefined);
      setNotice(failed ? "다시 점검한 결과 미통과하여 요청이 대기로 유지됩니다." : decisions[command] + " 처리가 완료되었습니다.");
      if (!failed) { refresh(); changed(); }
    } catch (e) {
      if (uncertain(e) || (e instanceof RequestError && e.status === 409)) setStale(true);
      throw e;
    }
  }
  const submitted = data?.submittedCheck;
  const latest = missed ?? data?.currentCheck;
  return <Dialog title="활성화·재개 요청 상세" onClose={close} pending={pending}>
    {notice && <p role="status">{notice}</p>}
    {feedback ?? (valid && submitted ? <>
      <Facts items={{"지자체":data.tenantName + " · " + data.tenantId, "요청 종류":requestTypes[data.requestType],
        "처리 상태":requestStates[data.status], "요청 사유":data.reason, "제출자":data.submittedBy,
        "제출 일시":date(data.submittedAt), "처리자":data.handledBy, "처리 일시":date(data.handledAt),
        ...(data.rejectReason && {"반려 사유":data.rejectReason}),
        ...(data.acceptanceDocument && {"수락 문서번호":data.acceptanceDocument.documentNo, "접수일":data.acceptanceDocument.receivedOn}) }} />
      <h3>제출 당시 점검</h3>
      <Facts items={{"운영 정책":submitted.isPolicyReady ? "준비 완료" : "미충족", "판매 이용권":submitted.passCount,
        "반납 대여소":submitted.returnStationCount, "대여 가능 대여소":submitted.rentableStationCount,
        "활동 배송기사":submitted.driverCount, "이관 점검":label(submitted.migrationCheck),
        ...(submitted.migrationReason && {"이관 사유":label(submitted.migrationReason)}),
        ...(submitted.policySourceRevision && {"정책 차수":submitted.policySourceRevision, "이관 확정 버전":submitted.importVersionId}),
        ...(data.acceptedCheck && {"수락 당시 이관":label(data.acceptedCheck.migrationCheck),
          "수락 당시 정책 차수":data.acceptedCheck.policySourceRevision, "수락 당시 이관 버전":data.acceptedCheck.importVersionId})}} />
      {latest && <Check result={latest} />}
      {!action && <div className="toolbar">{options.map(command => <button key={command} onClick={() => setAction(command)}>
        {decisions[command]}</button>)}</div>}
      {action && !stale && <form className="grid gap-3" onSubmit={e => {
        e.preventDefault();
        const fields = values(e.currentTarget);
        void run(() => decide(data, action, fields));
      }}>
        {action === "activationAccept" && <>
          <p>수락 시 운영 조건을 다시 확인하고 통과하면 즉시 운영을 시작합니다.</p>
          <div className="fields"><label>수락 문서번호 (선택)<input disabled={pending} name="documentNo" /></label>
            <label>접수일 (선택)<input disabled={pending} type="date" name="receivedOn" /></label></div>
        </>}
        {action === "activationReject" && <label>반려 사유 (선택)<textarea name="rejectReason" disabled={pending} /></label>}
        {action === "ownActivationCancel" && <p>제출한 요청을 취소하시겠습니까?</p>}
        <div className="toolbar"><button type="button" disabled={pending} onClick={() => setAction(undefined)}>돌아가기</button>
          <button className="primary" disabled={pending}>{pending ? "처리 중…" : decisions[action] + " 확인"}</button></div>
      </form>}
    </> : <p role="alert">요청 정보를 확인할 수 없습니다.</p>)}
    {error && action && <p role="alert">{error}</p>}
    {!pending && !feedback && <div className="toolbar"><button onClick={() => {
      setAction(undefined); setMissed(undefined); setStale(false); setNotice(""); refresh(); changed();
    }}>최신 상태 확인</button></div>}
  </Dialog>;
}

function RequestList({profile, selected, active}: {profile: Profile; selected: string; active: boolean}) {
  const {data, feedback, search, controls, refresh} = usePages<Activation>(profile,
    profile.tenantId ? "ownActivationList" : "activationList", undefined, active);
  return <section className="panel">
    <h2>활성화·재개 요청 목록</h2>
    <form onSubmit={e => { e.preventDefault(); search(e.currentTarget); }} className="toolbar">
      {!profile.tenantId && <label>지자체 번호<input name="tenantId" maxLength={3} inputMode="numeric" pattern="(?!000)[0-9]{3}" placeholder="3자리" /></label>}
      <label>요청 종류<select name="requestType"><option value="">전체</option>
        {Object.entries(requestTypes).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
      <label>처리 상태<select name="status"><option value="">전체</option>
        {Object.entries(requestStates).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
      <button>조회</button>
    </form>
    {feedback ?? (!data?.every(row => validActivation(row, profile.tenantId))
      ? <p role="alert">요청 목록을 확인할 수 없습니다.</p> : data.length ? <Table>
      <TableHeader><TableRow><TableHead>지자체</TableHead><TableHead>요청 종류</TableHead><TableHead>처리 상태</TableHead>
        <TableHead>제출 일시</TableHead><TableHead>처리 일시</TableHead><TableHead>상세</TableHead></TableRow></TableHeader>
      <TableBody>{data.map(row => <TableRow key={row.requestId}>
        <TableCell>{row.tenantName} · {row.tenantId}</TableCell><TableCell>{requestTypes[row.requestType]}</TableCell>
        <TableCell><span className="state-tag" data-state={row.status}>{requestStates[row.status]}</span></TableCell><TableCell>{date(row.submittedAt)}</TableCell>
        <TableCell>{date(row.handledAt)}</TableCell><TableCell><button onClick={() => view(true, row.requestId)}>상세</button></TableCell>
      </TableRow>)}</TableBody>
    </Table> : <p className="muted">조건에 맞는 요청이 없습니다.</p>)}
    {controls}
    {uuid7.test(selected) && <RequestDialog profile={profile} id={selected} key={selected}
      close={() => view(true, undefined, true)} changed={refresh} />}
  </section>;
}

export function TenantWorkspace({profile, children, submitting = false}: {
  profile: Profile; children: (active: boolean) => ReactNode; submitting?: boolean;
}) {
  const query = useSearchParams();
  const active = query.get("view") === "activation";
  return <>
    <div className="toolbar">
      <button aria-pressed={!active} onClick={() => { if (active) view(false); }}>{profile.tenantId ? "운영 준비 현황" : "참여 지자체"}</button>
      <button disabled={submitting} aria-pressed={active} onClick={() => { if (!active) view(true); }}>활성화·재개 요청</button>
    </div>
    <div hidden={active}>{children(!active)}</div>
    <div hidden={!active}>
      <RequestList profile={profile} selected={active ? query.get("requestId") ?? "" : ""} active={active} />
    </div>
  </>;
}
