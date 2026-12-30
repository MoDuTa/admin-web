"use client";

import { useEffect, useRef, useState } from "react";
import { roles, validTenant, type Profile, type Role } from "@/lib/admin/access";
import { call, requestId, RequestError } from "@/lib/admin/client";
import { uuid7 } from "@/lib/admin/commands";
import { tenantActions, tenantForm, pastRecords, statuses, type ActivationRetry, type Comparison, type Tenant, type TenantDetail } from "@/lib/admin/tenants";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Credential, date, Dialog, Facts, uncertain, useMutation, usePages, useRead, values, type Issued } from "./AccountParts";
import { TenantReservations } from "./TenantReservations";
import { ActivationTools, TenantWorkspace } from "./TenantRequests";

const labels: Record<string, string> = {
  ...statuses, WAITING: "배포 대기", FAILED: "배포 실패", COMPLETED: "배포 완료", ISSUED: "발급 완료",
  NOT_ISSUED: "미발급", UNKNOWN: "결과 미확인", REGISTER: "등록", SUBMIT: "요청 제출", ACCEPT: "수락",
  REJECT: "반려", WITHDRAW: "요청 취소", INVALIDATE: "무효화", SCHEDULE: "예정 등록", REPLACE: "예정 교체",
  CANCEL: "예정 취소", APPLY: "상태 적용", EDIT: "정보 수정", CORRECT: "정정", NAME_ALERT: "명칭 알림",
  ISSUE: "계정 발급", PREPARE: "준비 전환", CLEANUP: "정리 완료", JOB_REQUEST: "인프라 요청",
  JOB_RESULT: "인프라 결과", ACK: "확인", SYSTEM: "시스템", ACTIVATE: "활성화", RESUME: "운영 재개",
};
const bounds = { southLatitude: "남쪽 위도", northLatitude: "북쪽 위도", westLongitude: "서쪽 경도", eastLongitude: "동쪽 경도" } as const;
const label = (code: string) => Object.hasOwn(labels, code) ? labels[code] : code;

type HistoryRow = {
  historyId: number; createdAt: string; actorRole: string; operationType: string;
  documentNo?: string; reason?: string; afterValue?: { result?: string };
};

function History({ profile, tenantId }: { profile: Profile; tenantId: string }) {
  const { data, feedback, controls } = usePages<HistoryRow>(profile, profile.tenantId ? "ownTenantHistory" : "tenantHistory", { tenantId });
  return <>
    <h3>작업 이력</h3>
    {feedback ?? (data?.length ? <Table>
      <TableHeader><TableRow><TableHead>일시</TableHead><TableHead>작업</TableHead><TableHead>처리 주체</TableHead>
        <TableHead>문서·사유</TableHead></TableRow></TableHeader>
      <TableBody>{data.map(item => <TableRow key={item.historyId}>
        <TableCell>{date(item.createdAt)}</TableCell><TableCell>{label(item.operationType)}</TableCell>
        <TableCell>{Object.hasOwn(roles, item.actorRole) ? roles[item.actorRole as Role] : label(item.actorRole)}</TableCell>
        <TableCell>{item.documentNo ?? item.reason ?? item.afterValue?.result ?? "—"}</TableCell>
      </TableRow>)}</TableBody>
    </Table> : <p className="muted">작업 이력이 없습니다.</p>)}
    {controls}
  </>;
}

function Representative({ profile, tenantId }: { profile: Profile; tenantId: string }) {
  const { data, feedback } = useRead<{ isIssued: boolean; loginId?: string; name?: string; tenantId: string }>(
    profile, "tenantMasterDetail", { params: { tenantId } });
  if (feedback) return feedback;
  if (data?.tenantId !== tenantId || typeof data.isIssued !== "boolean") return <p role="alert">대표 계정 정보를 확인할 수 없습니다.</p>;
  return data.isIssued ? <Facts items={{ "대표 관리자": data.name, "로그인 ID": data.loginId }} /> : <p>대표 계정이 아직 발급되지 않았습니다.</p>;
}

function Details({ profile, tenantId, edit, issue, submitting, setSubmitting, active = true, listChanged }: {
  active?: boolean; listChanged?: () => void; submitting?: boolean; setSubmitting: (busy: boolean) => void;
  profile: Profile; tenantId: string; edit?: (detail: TenantDetail) => void; issue?: (detail: TenantDetail) => void;
}) {
  const [tab, setTab] = useState<"overview" | "history" | "master" | "reservations">("overview");
  const reservations = tab === "reservations";
  const { data, feedback, refresh } = useRead<TenantDetail>(profile, profile.tenantId ? "ownTenant" : "tenantDetail",
    { params: { tenantId } }, false, active && !reservations);
  const [submitted, setSubmitted] = useState("");
  const [retry, setRetry] = useState<ActivationRetry>();
  useEffect(() => {
    // TNT-02 can confirm a pending request but cannot identify its idempotency key.
    if (retry && data?.tenantId === retry.args.params.tenantId && data.pendingRequest &&
        uuid7.test(data.pendingRequest.requestId)) setRetry(undefined);
  }, [data, retry]);
  const tabs = <div className="toolbar">
    <button disabled={submitting} aria-pressed={tab === "overview"} onClick={() => {
      if (tab !== "overview" && profile.tenantId) refresh();
      setTab("overview");
    }}>기본 정보</button>
    <button disabled={submitting} aria-pressed={reservations} onClick={() => setTab("reservations")}>운영 예약</button>
    <button disabled={submitting} aria-pressed={tab === "history"} onClick={() => setTab("history")}>작업 이력</button>
    {!profile.tenantId && <button disabled={submitting} aria-pressed={tab === "master"} onClick={() => setTab("master")}>대표 계정</button>}
    {!reservations && <button disabled={submitting} onClick={refresh}>새로고침</button>}
  </div>;
  if (reservations) return active && <div className="tenant-reservations">
    {tabs}
    <TenantReservations profile={profile} tenantId={tenantId} listChanged={listChanged} setSubmitting={setSubmitting} />
  </div>;
  if (feedback) return feedback;
  if (!data || data.tenantId !== tenantId || !data.mapBounds || !data.flags || !Array.isArray(data.availableActions)) {
    return <div className="toolbar"><p role="alert">지자체 정보를 확인할 수 없습니다.</p><button onClick={refresh}>다시 조회</button></div>;
  }
  const allowed = tenantActions(profile, data);
  const { mapBounds: map, registrationDocument: doc, pendingRequest, reservation, flags } = data;
  const flag = (name: string) => flags[name] === true ? "가능" : flags[name] === false ? "제한" : "미확인";
  return <>
    <h2>{data.tenantName} · {tenantId}</h2>
    {tabs}
    {tab === "history" ? <History profile={profile} tenantId={tenantId} />
      : tab === "master" ? <Representative profile={profile} tenantId={tenantId} /> : <>
        <Facts items={{ "공식 코드": data.officialCode, "등록 일시": date(data.registeredAt),
          "운영 상태": label(data.operationStatus), "변경 사유": data.statusReason,
          "배포 상태": label(data.deploymentStatus), "대표 계정": label(data.masterIssuanceStatus),
          "문서번호": doc?.documentNo, "접수일": doc?.receivedOn,
          "지도 위도": map.southLatitude + " ~ " + map.northLatitude, "지도 경도": map.westLongitude + " ~ " + map.eastLongitude,
          "대기 요청": pendingRequest && label(pendingRequest.requestType) + " · " + date(pendingRequest.submittedAt),
          "운영 예약": reservation && label(reservation.targetStatus) + " · " + date(reservation.effectiveAt),
          ...(data.deploymentJobId && { "배포 작업 번호": data.deploymentJobId }),
          ...(data.deploymentFailureReason && { "배포 실패 사유": data.deploymentFailureReason }) }} />
        <h3>운영 가능 업무</h3>
        <Facts items={{ "자산 등록": flag("isAssetRegistrationAllowed"), "계정 관리": flag("isAccountManageAllowed"),
          "정책 저장": flag("isPolicySaveAllowed"), "대여": flag("isRentalAllowed"),
          "이용권 구매": flag("isPurchaseAllowed"), "지도 표시": flag("isMapVisible"), "선택 목록": flag("isSelectable") }} />
        {profile.tenantId && <ActivationTools profile={profile} detail={data} submitted={submitted} refresh={refresh} setSubmitting={setSubmitting}
          retry={retry} setRetry={setRetry} onSubmitted={id => { setSubmitted(id); refresh(); }} />}
      </>}
    <div className="toolbar">
      {edit && allowed.edit && <button onClick={() => edit(data)}>정보 수정</button>}
      {issue && (allowed.issue || allowed.recheck) && <button className="primary" onClick={() => issue(data)}>
        {allowed.recheck ? "대표 계정 확인·재요청" : "대표 계정 발급"}</button>}
    </div>
  </>;
}

function IssueMaster({ profile, detail, close }: { profile: Profile; detail: TenantDetail; close: () => void }) {
  const { run, pending, error } = useMutation();
  const [result, setResult] = useState<Issued & { result: string }>();
  const [blocked, setBlocked] = useState(false);
  async function submit(managerName: string) {
    try {
      const { data, httpStatus } = await call<Issued & { result: string; masterIssuanceStatus: string }>(profile, "tenantIssue", {
        params: { tenantId: detail.tenantId }, body: { expectedVersion: detail.version, managerName },
      });
      if (httpStatus !== 200 || !data || !(data.result === "UNKNOWN" && data.masterIssuanceStatus === "UNKNOWN" ||
          (data.loginId && data.masterIssuanceStatus === "ISSUED" && ["CREATED", "EXISTING"].includes(data.result))))
        throw new Error("발급 결과를 확인할 수 없습니다.");
      if (data.result === "CREATED" && (typeof data.temporaryPassword !== "string" ||
          !data.temporaryPassword.trim() || !data.temporaryExpiresAt || !Number.isFinite(Date.parse(data.temporaryExpiresAt))))
        throw new Error("임시 비밀번호 발급 결과를 확인할 수 없습니다.");
      setResult(data.result === "EXISTING" ? { result: data.result, loginId: data.loginId } : data);
    } catch (e) {
      // Tenant may advance the version before Account rejects the issuance.
      if (uncertain(e) || (e instanceof RequestError &&
          (e.status === 409 || e.status === 403 || e.code === "TNT_MANAGER_NAME_REJECTED"))) setBlocked(true);
      throw e;
    }
  }
  return <Dialog title={detail.tenantName + " 대표 계정 발급"} pending={pending} onClose={close}>
    {result ? result.result === "UNKNOWN" ? <p role="alert">대표 발급 결과가 확인되지 않았습니다. 지자체 상세에서 최신 상태를 다시 조회해 주세요.</p>
      : <><p role="status">{result.result === "CREATED" ? "대표 계정을 발급했습니다." : "기존 대표 계정을 확인했습니다."}</p>
        <Credential data={result} /></> : <>
      <form onSubmit={e => {
        e.preventDefault();
        const { managerName } = values(e.currentTarget);
        if (!blocked) void run(() => submit(managerName));
      }}>
        <p className="muted">기존 대표 계정이 있으면 담당자 이름이 변경되지 않습니다.</p>
        <div className="toolbar"><label>대표 관리자 이름<input name="managerName" minLength={2} maxLength={30}
          pattern=".*\S.*\S.*" required disabled={pending || blocked} /></label>
          <button className="primary" disabled={pending || blocked}>{pending ? "처리 중…" : detail.masterIssuanceStatus === "UNKNOWN" ? "확인·재요청" : "발급"}</button></div>
      </form>
      {error && <p role="alert">{error}</p>}
      {blocked && <p>창을 닫고 지자체 상세에서 발급 상태를 확인해 주세요.</p>}
    </>}
  </Dialog>;
}

type Saved = { tenantId: string; isChanged?: boolean; isDeploymentRequested?: boolean };

function TenantForm({ profile, current, close, saved }: { profile: Profile; current?: TenantDetail; close: () => void; saved: (id: string) => void }) {
  const [review, setReview] = useState<{ body: ReturnType<typeof tenantForm>; comparison: Comparison; key: string }>();
  const [result, setResult] = useState<Saved>();
  const [unclear, setUnclear] = useState(false);
  const { run, pending, error } = useMutation();

  async function compare(fields: Record<string, string>) {
    const body = tenantForm(fields, current);
    const { data, httpStatus } = await call<Comparison>(profile, "tenantDuplicates", { body: {
      tenantName: body.tenantName, officialCode: body.officialCode, excludeTenantId: current?.tenantId,
    } });
    if (httpStatus !== 200) throw new Error("중복 확인 결과를 확인할 수 없습니다.");
    if (data?.result !== "BLOCKED" || !Array.isArray(data.matches)) pastRecords(data);
    setReview({ body, comparison: data, key: requestId() });
  }

  async function save() {
    if (!review || (current && unclear)) return;
    const confirmedPastTenantIds = pastRecords(review.comparison);
    const body = { ...review.body, confirmedPastTenantIds };
    try {
      const { data, httpStatus } = current
        ? await call<Saved>(profile, "tenantEdit", { params: { tenantId: current.tenantId }, body })
        : await call<Saved>(profile, "tenantCreate", { body, key: review.key });
      if (!validTenant(data?.tenantId) || (current
        ? httpStatus !== 200 || data.tenantId !== current.tenantId || typeof data.isChanged !== "boolean"
        : httpStatus !== 201 || typeof data.isDeploymentRequested !== "boolean")) {
        throw new Error("저장 결과를 확인할 수 없습니다.");
      }
      setResult(data);
      saved(data.tenantId);
    } catch (e) {
      if (uncertain(e)) setUnclear(true);
      else if (e instanceof RequestError && ["TNT_PAST_RECORD_CONFIRM_REQUIRED", "TNT_DUPLICATE_TENANT"].includes(e.code))
        setReview(undefined);
      else if (e instanceof RequestError && e.code === "TNT_VERSION_CONFLICT") setUnclear(true);
      throw e;
    }
  }

  const blocked = review?.comparison.result === "BLOCKED";
  const past = review?.comparison.result === "PAST_RECORD_ONLY";
  return <Dialog title={current ? current.tenantName + " 정보 수정" : "지자체 등록"} onClose={close} pending={pending}>
    {result ? <>
      <p role="status">{current ? result.isChanged ? "지자체 정보를 변경했습니다." : "변경 사항이 없습니다." :
        "지자체 번호 " + result.tenantId + "로 등록했습니다."}</p>
      {result.isDeploymentRequested === false && <p>배포 요청이 전달됐는지 확인할 수 없습니다. 등록은 유지되며 배포 완료 후 대표 계정을 발급할 수 있습니다.</p>}
    </> : <form onSubmit={e => {
      e.preventDefault();
      const fields = values(e.currentTarget);
      void run(() => review ? save() : compare(fields));
    }}>
      <fieldset disabled={pending || !!review}>
        <div className="fields">
          <label>지자체명<input name="tenantName" defaultValue={current?.tenantName} required /></label>
          <label>공식 지자체 코드<input name="officialCode" defaultValue={current?.officialCode}
            required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} placeholder="숫자 10자리" /></label>
          <label>공문 문서번호{current && " (선택)"}<input name="documentNo" required={!current} /></label>
          <label>공문 접수일{current && " (선택)"}<input name="receivedOn" type="date" required={!current} /></label>
        </div>
        <h3>지도 영역</h3>
        <div className="fields">{(Object.keys(bounds) as (keyof typeof bounds)[]).map(key =>
          <label key={key}>{bounds[key]}<input required name={key} inputMode="decimal" defaultValue={current?.mapBounds[key]} /></label>)}</div>
        {current && <label>변경 사유 (선택)<textarea name="reason" /></label>}
      </fieldset>
      {review && <>
        {review.comparison.matches.length > 0 && <Table>
          <TableHeader><TableRow><TableHead>번호</TableHead><TableHead>지자체명</TableHead>
            <TableHead>공식 코드</TableHead><TableHead>정리 완료</TableHead></TableRow></TableHeader>
          <TableBody>{review.comparison.matches.map(row => <TableRow key={row.tenantId}>
            <TableCell>{row.tenantId}</TableCell><TableCell>{row.tenantName}</TableCell>
            <TableCell>{row.officialCode}</TableCell><TableCell>{date(row.cleanupCompletedAt)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>}
        {blocked ? <p role="alert">정리되지 않은 기록과 중복되어 저장할 수 없습니다.</p>
          : past ? <label><span><input required type="checkbox" disabled={pending || unclear} /> 정리 완료된 모든 기록을 공문과 대조했습니다.</span></label>
          : <p role="status">일치하는 기록이 없습니다. 입력한 내용을 확인하고 저장해 주세요.</p>}
      </>}
      {error && <p role="alert">{error}</p>}
      {unclear && <p>{current ? "창을 닫고 최신 지자체 정보를 확인해 주세요." : "동일한 요청 번호로 등록 결과를 다시 확인할 수 있습니다."}</p>}
      <div className="toolbar">
        {review && !unclear && <button type="button" disabled={pending} onClick={() => setReview(undefined)}>다시 입력</button>}
        {!blocked && !(current && unclear) && <button className="primary" disabled={pending}>{pending ? "확인 중…" :
          !review ? "중복 확인" : unclear ? "동일 요청 재시도" : current ? "변경 저장" : "등록"}</button>}
      </div>
    </form>}
  </Dialog>;
}

function TenantIndex({ profile, active }: { profile: Profile; active: boolean }) {
  const { data, feedback, refresh, search, controls } = usePages<Tenant>(profile, "tenantList", undefined, active);
  const index = useRef<HTMLElement>(null);
  const [selected, select] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [edit, setEdit] = useState<TenantDetail | "new">();
  const [issue, setIssue] = useState<TenantDetail>();
  function close() {
    setEdit(undefined);
    setIssue(undefined);
    refresh();
  }
  return <>
    {active && edit && <TenantForm profile={profile} current={edit === "new" ? undefined : edit} close={close} saved={id => { select(id); refresh(); }} />}
    <section className="panel" ref={index}>
      <div className="toolbar"><h2 className="mr-auto">참여 지자체 목록</h2>
        {profile.roleCode === "CENTRAL_MASTER" && <button className="primary" onClick={() => setEdit("new")}>지자체 등록</button>}
      </div>
      {data && <dl className="page-totals" aria-label="현재 쪽 지자체 현황">
        <div><dt>현재 표시</dt><dd>{data.length}곳</dd></div>
        <div><dt>운영 중</dt><dd>{data.filter(row => row.operationStatus === "ACTIVE").length}곳</dd></div>
        <div><dt>등록 대기·준비</dt><dd>{data.filter(row => ["REGISTERED","READY"].includes(row.operationStatus)).length}곳</dd></div>
        <div><dt>운영 중지·종료</dt><dd>{data.filter(row => ["PAUSED","ENDED"].includes(row.operationStatus)).length}곳</dd></div>
      </dl>}
      <form onSubmit={e => { e.preventDefault(); search(e.currentTarget); }}>
        <div className="toolbar">
          <label>지자체 검색<input name="keyword" type="search" maxLength={50} placeholder="이름, 번호, 공식 코드" /></label>
          <label>운영 상태<select name="operationStatus"><option value="">전체</option>
            {Object.entries(statuses).map(([code, value]) => <option key={code} value={code}>{value}</option>)}</select></label>
          <label>요청 대기<select name="hasPendingRequest"><option value="">전체</option>
            <option value="true">있음</option><option value="false">없음</option></select></label>
          <button>조회</button>
        </div>
      </form>
      {feedback ?? (data?.length ? <Table>
        <TableHeader><TableRow><TableHead>번호</TableHead><TableHead>지자체명</TableHead><TableHead>공식 코드</TableHead>
          <TableHead>운영 상태</TableHead><TableHead>배포</TableHead><TableHead>대표 계정</TableHead><TableHead>요청 대기</TableHead>
        </TableRow></TableHeader>
        <TableBody>{data.map(row => <TableRow key={row.tenantId}>
          <TableCell>{row.tenantId}</TableCell><TableCell><button data-tenant={row.tenantId} disabled={!validTenant(row.tenantId)} onClick={() => select(row.tenantId)}>{row.tenantName}</button></TableCell>
          <TableCell>{row.officialCode}</TableCell><TableCell><span className="state-tag" data-state={row.operationStatus}>{label(row.operationStatus)}</span></TableCell>
          <TableCell>{label(row.deploymentStatus)}</TableCell><TableCell>{label(row.masterIssuanceStatus)}</TableCell>
          <TableCell>{row.hasPendingRequest == null ? "미확인" : row.hasPendingRequest ? "있음" : "없음"}</TableCell>
        </TableRow>)}</TableBody>
      </Table> : <p className="muted">조건에 맞는 지자체가 없습니다.</p>)}
      {controls}
      {active && selected && !edit && !issue && <Dialog title="참여 지자체 상세" pending={submitting} onClose={() => {
        select("");
        // The list is refreshed under the modal after a reservation change.
        requestAnimationFrame(() => (index.current?.querySelector<HTMLButtonElement>('button[data-tenant="' + selected + '"]')
          ?? index.current?.querySelector<HTMLInputElement>('input[name="keyword"]'))?.focus({ preventScroll: true }));
      }}>
        <Details key={selected} profile={profile} tenantId={selected} edit={setEdit} issue={setIssue}
          submitting={submitting} setSubmitting={setSubmitting} listChanged={refresh} />
      </Dialog>}
      {active && issue && <IssueMaster profile={profile} detail={issue} close={close} />}
    </section>
  </>;
}

export function TenantList({ profile }: { profile: Profile }) {
  return <TenantWorkspace profile={profile}>{active => <TenantIndex profile={profile} active={active} />}</TenantWorkspace>;
}

export function Preparation({ profile }: { profile: Profile }) {
  const [submitting, setSubmitting] = useState(false);
  const tenantId = profile.tenantId;
  if (!validTenant(tenantId)) return <p role="alert">소속 지자체를 확인할 수 없습니다.</p>;
  return <TenantWorkspace profile={profile} submitting={submitting}>{active =>
    <section className="panel">
      <Details key={tenantId} profile={profile} tenantId={tenantId} active={active || submitting}
        submitting={submitting} setSubmitting={setSubmitting} />
    </section>}
  </TenantWorkspace>;
}
