"use client";

import { Preparation, TenantList } from "./Tenants";
import { tenantCommands } from "@/lib/admin/tenants";
import { useEffect, useState } from "react";
import { roles, type Profile } from "@/lib/admin/access";
import { call, requestId, RequestError, submit } from "@/lib/admin/client";
import { uuid7 } from "@/lib/admin/commands";
import {
  accountCommands, sameStaffTarget, staffActions, staffReceipt, staffReceiptResult, staffRecoveryTarget, staffRequest, validCredentialResult, visibleStaff,
  type StaffHistory, type Staff, type StaffAction, type StaffGroup, type StaffPending,
} from "@/lib/admin/accounts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Credential, date, Dialog, Facts, uncertain, useMutation, useRead, values, type Issued,
} from "./AccountParts";

const status = { ACTIVE: "사용 중", STOPPED: "사용 중지", STOPPING: "중지 처리 중" };
const actions = { Issue: "계정 발급", Replace: "담당자 교체", Reissue: "임시 비밀번호 재발급",
  Stop: "계정 중지", Resume: "사용 재개", Edit: "기사 정보 수정" };
const groups = {
  "/national/accounts": "centralStaff", "/platform/accounts": "opsStaff",
  "/seoul/accounts": "adminStaff", "/seoul/drivers": "driver",
} as const;
type Edit = { group: StaffGroup; action: StaffAction; target?: Staff; recovery?: StaffPending };
type Result = Issued & { result?: string; status?: string; accountId?: string; driverId?: string; isPasswordWithheld?: boolean };
type Submission = ReturnType<typeof staffRequest>;
type Selection = { id: string; tenantId: string | null };

function StaffForm({ profile, edit, onClose, refresh }: {
  profile: Profile; edit: Edit; onClose: () => void; refresh: () => void;
}) {
  const { group, action, target, recovery } = edit;
  const issue = action === "Issue";
  const replace = action === "Replace";
  const driver = group === "driver";
  const { pending, run, error } = useMutation();
  const [submission, setSubmission] = useState<Submission>();
  const [canResend, setCanResend] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ended, setEnded] = useState(false);
  const [result, setResult] = useState<Result>();
  const [blocked, setBlocked] = useState(false);
  const [notice, setNotice] = useState("");

  const targetId = target?.driverId ?? target?.accountId ?? recovery?.targetId;
  const receipt = submission?.check ?? (recovery && staffReceipt(recovery));
  // ACC-52 targets the single central master without an account ID.
  const needsDetail = !!recovery && !issue && group !== "master";
  const lookupId = needsDetail ? recovery.targetId : undefined;
  const detail = useRead<Staff>(profile, group + "Detail", {
    params: { [driver ? "driverId" : "accountId"]: lookupId ?? "" },
  }, false, !!lookupId && uuid7.test(lookupId) && !result && !ended);
  const restored = needsDetail && staffRecoveryTarget(profile, recovery, detail.data) ? detail.data : undefined;
  const canRetryTarget = !needsDetail || !!restored;
  const reenter = recovery && !submission && canResend && canRetryTarget;
  const list = group === "master" ? "opsStaff" : group;

  async function complete(data: Result, confirm?: string) {
    if (confirm) {
      try {
        await submit("staff-recovery", { context: profile.context, group: list, confirm });
      } catch {
        setNotice("처리 결과는 확인됐지만 기록 정리에 실패했습니다. 목록에서 다시 확인해 주세요.");
      }
    }
    setResult(data);
    setSubmission(undefined);
  }

  async function save(request: Submission) {
    setNotice("");
    setCanResend(false);
    const { command, args, check } = request;
    try {
      const { data, httpStatus } = await call<Result>(profile, command, args);
      const id = driver ? data?.driverId : data?.accountId;
      if (httpStatus !== 200 || typeof id !== "string" || !uuid7.test(id) || (targetId && targetId !== id)) {
        throw new Error("변경된 계정 번호를 확인할 수 없습니다.");
      }
      if (data.result === "PROCESSING" && check && !issue) {
        setSubmission(request);
        setNotice("처리 중입니다. 잠시 후 결과를 다시 확인해 주세요.");
        return;
      }
      if (action === "Stop" || action === "Resume" || action === "Edit") {
        const expected = action === "Stop" ? "STOPPED" : action === "Resume" ? "ACTIVE" : target?.status;
        if (!data?.status || data.status !== expected) throw new Error("변경된 상태를 다시 확인해 주세요.");
      } else if (!validCredentialResult(group, action, data, args.body.roleCode)) {
        throw new Error("발급 결과를 확인할 수 없습니다.");
      }
      await complete(data, check?.args.params?.requestId);
    } catch (e) {
      if (e instanceof RequestError && e.code === "ADMIN_STAFF_INPUT") {
        setCanResend(true);
      } else if (e instanceof RequestError && (e.code === "ADMIN_STAFF_PENDING" || e.code === "ADMIN_STAFF_ENDED")) {
        setBlocked(true);
      } else if (uncertain(e) || (receipt && e instanceof RequestError && e.code === "ACC_REISSUE_IN_PROGRESS")) {
        setNotice("처리 결과를 확인하지 못했습니다. 새 요청을 보내기 전에 결과를 다시 확인해 주세요.");
        if (check) setSubmission(request);
        else setBlocked(true);
      } else if (receipt) {
        setSubmission(undefined);
        setBlocked(true);
      }
      throw e;
    }
  }

  async function checkResult() {
    if (!receipt) return;
    setNotice("");
    setCanResend(false);
    const { data, httpStatus } = await call(profile, receipt.command, receipt.args).catch(error => {
      if (error instanceof RequestError && error.code === "ADMIN_STAFF_ENDED") setBlocked(true);
      if (error instanceof RequestError && error.code === "ADMIN_STAFF_PENDING")
        throw new Error("다른 창에서 요청을 처리하고 있습니다. 잠시 후 결과를 다시 확인해 주세요.");
      throw error;
    });
    const lookup = staffReceiptResult(httpStatus, data, targetId);
    if (lookup.result === "DONE") {
      await complete(lookup, receipt.args.params?.requestId);
    } else if (lookup.result === "NOT_RECEIVED") {
      setNotice(submission ? "접수 내역이 없습니다. 처음 입력한 내용과 요청 번호로 다시 제출할 수 있습니다." :
        "접수 내역이 없습니다. 처음과 같은 내용을 입력해 주세요. 기존 요청 번호로만 제출됩니다.");
      setCanResend(true);
    } else setNotice("처리 중입니다. 잠시 후 다시 확인해 주세요.");
  }

  async function endRecovery() {
    if (!receipt || !canResend || !confirmEnd) return;
    setNotice("");
    try {
      await submit("staff-recovery", { context: profile.context, group: list, end: receipt.args.params?.requestId });
      setEnded(true);
      setSubmission(undefined);
    } catch (error) {
      if (error instanceof RequestError && error.code === "ADMIN_STAFF_ENDED") setBlocked(true);
      if (!(error instanceof RequestError && error.code === "ADMIN_STAFF_WAIT")) setCanResend(false);
      throw error;
    } finally {
      setConfirmEnd(false);
    }
  }

  const title = (group === "master" ? "중앙 대표 " : "") + actions[action];
  return <Dialog title={title} pending={pending} onClose={() => {
    if (receipt || blocked || result || ended) refresh();
    onClose();
  }}>
    {confirmEnd && <div className="grid gap-3">
        <p>미접수 상태를 다시 확인하고 이 요청을 복구 목록에서 지울까요?</p>
        <p className="break-all">요청 번호 {receipt?.args.params?.requestId}</p>
        <p>종료하면 같은 번호로 다시 제출할 수 없습니다. 서버 요청을 취소하는 기능이 아니므로 새 작업 전 계정 상태를 확인해 주세요.</p>
        <div className="toolbar">
          <button disabled={pending} onClick={() => setConfirmEnd(false)}>계속 보관</button>
          <button disabled={pending} onClick={() => run(endRecovery)}>다시 조회하고 종료</button>
        </div>
    </div>}
    {ended ? <p role="status">미접수를 다시 확인해 관리자 웹에서 복구를 종료했습니다. 서버 요청을 취소한 것은 아닙니다.</p> :
      result ? <>
      {notice && <p role="alert">{notice}</p>}
      <p role="status">{result.result === "ALREADY_ISSUED" ? "이미 발급된 계정입니다." : title + " 처리가 완료됐습니다."}</p>
      {result.isPasswordWithheld ? <p role="alert">임시 비밀번호를 제공할 수 없습니다. 최신 변경 내역을 확인한 뒤 필요한 경우에만 재발급해 주세요.</p> :
        (issue || replace || action === "Reissue") && result.loginId &&
          <Credential data={result.result === "ALREADY_ISSUED" ? { loginId: result.loginId } : result} />}
    </> : <div className={confirmEnd ? "hidden" : "contents"}>
      {target && <Facts items={{ "처리 대상": target.name, "로그인 ID": target.loginId }} />}
      {needsDetail && (restored ?
        <Facts items={{ "처리 대상": restored.name, "로그인 ID": restored.loginId }} /> :
        <>
          {detail.feedback ?? <div className="toolbar">
            <p role="alert">요청 대상과 일치하는 계정을 확인할 수 없습니다.</p>
            <button onClick={detail.refresh}>다시 시도</button>
          </div>}
          <p className="muted">계정이 삭제되었거나 권한이 바뀐 경우에는 결과만 확인할 수 있습니다.</p>
        </>)}
      {(!receipt || submission || reenter) && <form onSubmit={e => {
        e.preventDefault();
        if (blocked || confirmEnd || (receipt && !reenter)) return;
        const fields = values(e.currentTarget);
        const original = target ?? restored;
        void run(() => save(staffRequest(group, action, original, fields, recovery?.requestId ?? requestId())));
      }}>
        <fieldset disabled={pending || (!!receipt && !reenter) || blocked} className="grid gap-4">
          {issue && group === "centralStaff" && <label>발급 권한<select name="roleCode">
            <option value="CENTRAL_GENERAL">행안부 담당자</option><option value="BILLING_OPERATOR">청구 운영 담당자</option>
          </select></label>}
          {(issue || replace || action === "Edit") && <label>{replace ? "새 담당자 이름" : "이름"}
            <input name="name" autoComplete="off" required minLength={2} maxLength={30} placeholder="이름 2~30자"
              defaultValue={action === "Edit" ? target?.name : ""} /></label>}
          {driver && (issue || action === "Edit") && <label>연락처<input name="phone" required type="tel"
            autoComplete="off" pattern="[0-9]{10,11}" title="숫자 10~11자리" maxLength={11} placeholder="숫자 10~11자리" defaultValue={target?.phone} /></label>}
          {(replace || action === "Reissue") && <label>사유<input name="reason" required minLength={5}
            maxLength={200} placeholder="5~200자" /></label>}
          {action === "Stop" && <p>이 계정의 사용을 중지합니다. 처리 대상을 확인해 주세요.</p>}
          {action === "Resume" && <p>이 계정으로 다시 로그인할 수 있도록 사용을 재개합니다.</p>}
          {(replace || action === "Reissue") && <p className="muted">현재 로그인 세션을 종료합니다. 새 임시 비밀번호는 이 화면에서 한 번만 확인할 수 있습니다.</p>}
          {(!receipt || reenter) && !blocked && <button className="primary" disabled={pending}>
            {pending ? "처리 중…" : reenter ? "같은 요청으로 다시 제출" : title}</button>}
        </fieldset>
      </form>}
      {error && <p role="alert">{error}</p>}
      {notice && (!canResend || canRetryTarget) && <p role="status">{notice}</p>}
      {blocked && <p>창을 닫고 최신 계정 정보와 미확인 요청을 확인해 주세요.</p>}
      {receipt && !blocked && <div className="toolbar"><span className="muted break-all">요청 번호 {receipt.args.params?.requestId}</span>
        {canResend && submission && canRetryTarget &&
          <button disabled={pending} onClick={() => run(() => save(submission))}>같은 요청으로 다시 제출</button>}
        <button disabled={pending} onClick={() => run(checkResult)}>처리 결과 확인</button>
        {canResend && <button disabled={pending} onClick={() => setConfirmEnd(true)}>미접수 요청 종료</button>}
      </div>}
      {canResend && !blocked && <p className="muted">다른 계정 업무는 이 창을 닫고 진행할 수 있습니다. 마지막 제출 60초 후부터 미접수를 다시 확인해 복구를 종료할 수 있습니다.</p>}
    </div>}
  </Dialog>;
}

const reasons: Record<string, string> = {
  ADMIN: "관리자 중지", TERMINATED: "지자체 운영 종료", ON_DUTY: "업무 중", LOADED: "자전거 적재 중", OTHER_LOCK: "다른 중지 요청이 진행 중",
};
const stopStatus: Record<string, string> = { PENDING: "처리 중", CONFIRMED: "중지 확정", RESTORED: "거절 후 원복" };

function StopResult({ profile, driverId }: { profile: Profile; driverId: string }) {
  const { data, feedback } = useRead<{
    status: string; requestedAt: string; rejectReason?: string; stopReason?: string; loadCount?: number;
  } | null>(
    profile, "driverStopResult", { params: { driverId } });
  if (feedback) return feedback;
  if (data === null) return <p className="muted">중지 요청이 없습니다.</p>;
  if (!data || !Object.hasOwn(stopStatus, data.status)) return <p role="alert">중지 결과를 확인할 수 없습니다.</p>;
  return <Facts items={{ "요청 시각": date(data.requestedAt), "결과": stopStatus[data.status],
    ...(data.stopReason && { "중지 사유": reasons[data.stopReason] }),
    ...(data.rejectReason && { "거절 사유": reasons[data.rejectReason] }),
    ...(data.loadCount != null && { "적재 대수": data.loadCount }) }} />;
}

function StaffDetail({ profile, group, id, tenantId, close, edit, locked }: {
  profile: Profile; group: StaffGroup; locked: boolean; id: string; tenantId: string | null; close: () => void; edit: (edit: Edit) => void;
}) {
  const driver = group === "driver";
  const { data, feedback, refresh } = useRead<Staff>(profile, group + "Detail", {
    params: { [driver ? "driverId" : "accountId"]: id },
  });
  const [showStop, setShowStop] = useState(false);
  if (feedback || !visibleStaff(profile, group, data, true) || (data.driverId ?? data.accountId) !== id ||
      (group === "centralStaff" && (data.tenantId ?? null) !== tenantId)) {
    return <Dialog title="계정 상세" onClose={close}>{feedback ?? <>
      <p role="alert">계정 정보를 확인할 수 없습니다.</p><button onClick={refresh}>다시 시도</button>
    </>}</Dialog>;
  }
  const allowed = staffActions(profile, data);
  const button = (action: StaffAction) =>
    <button disabled={locked && (action === "Reissue" || action === "Replace")} onClick={() => edit({ group, target: data, action })}>{actions[action]}</button>;
  return <Dialog title="계정 상세" onClose={close}>
    <Facts items={{ "이름": data.name, "로그인 ID": data.loginId, "권한": data.roleCode ? roles[data.roleCode] : "배송기사",
      "계정 상태": status[data.status], "발급 일시": date(data.issuedAt), "수정 일시": date(data.updatedAt),
      ...(data.stopReason && { "중지 사유": reasons[data.stopReason] }),
      "비밀번호": data.isChangeRequired ? "최초 변경 필요" : "변경 완료",
      ...(data.tenantId && { "소속 지자체 번호": data.tenantId }), ...(driver && { "연락처": data.phone }),
      ...(data.temporaryExpiresAt && { "임시 비밀번호 만료": date(data.temporaryExpiresAt) }) }} />
    <div className="toolbar">
      {allowed.edit && button("Edit")}{allowed.reissue && button("Reissue")}{allowed.replace && button("Replace")}
      {allowed.stop && button("Stop")}{allowed.resume && button("Resume")}
      {driver && <button onClick={() => setShowStop(!showStop)}>중지 요청 결과</button>}
    </div>
    {showStop && <StopResult profile={profile} driverId={id} />}
    {driver && <p className="muted">기사 계정의 신규 중지 요청은 연동 준비 중입니다.</p>}
    {data.status === "STOPPED" && data.stopReason === "ADMIN" && <p className="muted">사용을 재개한 후 임시 비밀번호를 재발급할 수 있습니다.</p>}
  </Dialog>;
}

function StaffList({ profile, group }: { profile: Profile; group: StaffGroup }) {
  const [edit, setEdit] = useState<Edit>();
  const [selected, select] = useState<Selection>();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [pages, setPages] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(n => n + 1);
  function search(fields: Record<string, string>) {
    setFilters(fields);
    setPages([]);
    refresh();
  }
  const driver = group === "driver";
  const canIssue = accountCommands[group + "Issue"].roles.includes(profile.roleCode);
  const [history, setHistory] = useState<{ revision: number; data?: StaffHistory; error?: string }>();
  useEffect(() => {
    if (!canIssue || edit) return;
    const controller = new AbortController();
    submit<StaffHistory>("staff-recovery", { group, context: profile.context }, controller.signal)
      .then(data => {
        if (!controller.signal.aborted) setHistory({ revision, data });
      })
      .catch(e => {
        if (!controller.signal.aborted) setHistory({ revision, error: e.message });
      });
    return () => controller.abort();
  }, [profile.context, group, canIssue, revision, edit]);
  const prior = history?.revision === revision ? history : undefined;
  const records = prior?.data;
  const recoveries = records?.pending ? [records.pending, ...records.others ?? []] : [];
  const locked = (resource: StaffGroup, targetId?: string) => canIssue && (!records ||
    recoveries.some(row => !records.absent?.includes(row.requestId) || sameStaffTarget(row, resource, targetId)));
  const heading = group === "opsStaff" ? "계정 운영 담당자" : driver ? "기사" : "담당자";
  return <section className="panel">
    <div className="toolbar"><h2 className="mr-auto">{heading} 목록</h2>
      {group === "opsStaff" && <>
        <button disabled={locked("master")} onClick={() => setEdit({ group: "master", action: "Issue" })}>중앙 대표 계정 발급</button>
        <button disabled={locked("master")} onClick={() => setEdit({ group: "master", action: "Reissue" })}>중앙 대표 비밀번호 재발급</button>
        <button disabled={locked("master")} onClick={() => setEdit({ group: "master", action: "Replace" })}>중앙 대표 교체</button>
      </>}
      {canIssue && <button className="primary" disabled={locked(group)} onClick={() => setEdit({ group, action: "Issue" })}>{heading} 계정 발급</button>}
    </div>
    {prior?.error && <div className="toolbar"><p role="alert">{prior.error}</p>
      <button onClick={refresh}>요청 내역 다시 확인</button></div>}
    {recoveries.map(recovery => <div className="toolbar" key={recovery.requestId}>
      <p role="status">{recovery.group === "driver" ? "배송기사" : recovery.group === "master" ? "중앙 대표" : "관리자"} {actions[recovery.action]}
        {records?.absent?.includes(recovery.requestId) ? " · 미접수 확인" : " 결과를 확인해 주세요."}</p>
      {recoveries.length > 1 && <span className="muted break-all">{recovery.requestId}</span>}
      <button onClick={() => setEdit({ group: recovery.group, action: recovery.action, recovery })}>미확인 요청 확인</button>
    </div>)}
    <p className="muted">{driver ? "배송기사의 연락처와 계정 상태를 확인합니다." : "담당자 권한과 계정 상태를 확인합니다."}</p>
    {!canIssue && <p className="muted">지자체 대표 관리자 계정만 조회할 수 있습니다.</p>}
    <form onReset={() => search({})} onSubmit={e => {
      e.preventDefault();
      search(values(e.currentTarget));
    }}>
      <div className="toolbar">
        {group === "centralStaff" && <label>지자체 번호<input name="tenantId" pattern="(?!000)[0-9]{3}" maxLength={3}
          placeholder="3자리" inputMode="numeric" title="001~999 사이의 번호를 입력해 주세요." /></label>}
        <label>이름<input name="name" type="search" maxLength={30} placeholder="이름 일부" /></label>
        <label>로그인 ID<input name="loginId" type="search" maxLength={40} placeholder="ID 앞부분" /></label>
        <label>계정 상태<select name="status"><option value="">전체</option>
          <option value="ACTIVE">사용 중</option><option value="STOPPED">사용 중지</option>
          {driver && <option value="STOPPING">중지 처리 중</option>}</select></label>
        {group === "centralStaff" && canIssue && <label>권한<select name="roleCode"><option value="">전체</option>
          <option value="CENTRAL_GENERAL">행안부 담당자</option><option value="TENANT_MASTER">지자체 대표 관리자</option>
          <option value="BILLING_OPERATOR">청구 운영 담당자</option></select></label>}
        <button type="submit">조회</button><button type="reset">초기화</button>
      </div>
    </form>
    <StaffResults key={revision} {...{ profile, group, filters, pages, setPages, select }} />
    {edit ? <StaffForm profile={profile} edit={edit} onClose={() => setEdit(undefined)} refresh={refresh} /> :
      selected && <StaffDetail profile={profile} locked={locked(group, selected.id)} group={group} {...selected} close={() => select(undefined)} edit={setEdit} />}
  </section>;
}

function StaffResults({ profile, group, filters, pages, setPages, select }: {
  profile: Profile; group: StaffGroup; filters: Record<string, string>; pages: string[];
  setPages: (value: string[]) => void; select: (item: Selection) => void;
}) {
  const { data, feedback, refresh, next } = useRead<Staff[]>(profile, group + "List",
    { query: { ...filters, size: 10, cursor: pages.at(-1) } }, true);
  const driver = group === "driver";
  if (data?.some(row => !visibleStaff(profile, group, row) || (filters.tenantId && row.tenantId !== filters.tenantId))) {
    return <div className="toolbar"><p role="alert">조회 범위에 맞는 계정 정보를 확인할 수 없습니다.</p>
      <button onClick={refresh}>다시 시도</button></div>;
  }
  return <>
    {!feedback && data && <dl className="page-totals" aria-label="현재 페이지의 계정 현황">
      <div><dt>현재 표시</dt><dd>{data.length}명</dd></div>
      <div><dt>사용 중</dt><dd>{data.filter(row => row.status === "ACTIVE").length}명</dd></div>
      <div><dt>최초 변경 대기</dt><dd>{data.filter(row => row.isChangeRequired).length}명</dd></div>
      <div><dt>사용 중지</dt><dd>{data.filter(row => row.status === "STOPPED").length}명</dd></div>
    </dl>}
    {feedback ?? (data?.length ? <Table>
      <TableHeader><TableRow><TableHead>로그인 ID</TableHead><TableHead>이름</TableHead>
        <TableHead>{driver ? "연락처" : "권한"}</TableHead><TableHead>상태</TableHead>
        <TableHead>비밀번호</TableHead><TableHead aria-sort="descending">발급 일시 ↓</TableHead>
      </TableRow></TableHeader>
      <TableBody>{data.map(row => {
        const id = driver ? row.driverId : row.accountId;
        return <TableRow key={id}>
          <TableCell><button disabled={!id} onClick={() => id && select({ id, tenantId: row.tenantId ?? null })}>{row.loginId}</button></TableCell>
          <TableCell>{row.name}</TableCell><TableCell>{driver ? row.phone : row.roleCode ? roles[row.roleCode] : "—"}
            {row.tenantId && " · " + row.tenantId}</TableCell>
          <TableCell><span className="state-tag" data-state={row.status}>{status[row.status]}</span></TableCell>
          <TableCell>{row.isChangeRequired ? "최초 변경 필요" : "변경 완료"}</TableCell>
          <TableCell>{date(row.issuedAt)}</TableCell>
        </TableRow>;
      })}</TableBody>
    </Table> : <p className="muted">조건에 맞는 계정이 없습니다.</p>)}
    <div className="toolbar pages">
      <button disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>이전</button>
      <span>{pages.length + 1}쪽</span>
      <button disabled={!next} onClick={() => next && setPages([...pages, next])}>다음</button>
      <button onClick={refresh}>새로고침</button>
    </div>
  </>;
}

export function Accounts({ profile, path }: { profile: Profile; path: string }) {
  if (profile.sessionType !== "NORMAL") return null;
  if (path === "/national/tenants" && tenantCommands.tenantList.roles.includes(profile.roleCode))
    return <TenantList key={profile.context} profile={profile} />;
  if (path === "/seoul/preparation" && tenantCommands.ownTenant.roles.includes(profile.roleCode))
    return <Preparation key={profile.context} profile={profile} />;
  const group = groups[path as keyof typeof groups];
  if (!group || !accountCommands[group + "List"].roles.includes(profile.roleCode)) return null;
  return <StaffList key={profile.context + group} profile={profile} group={group} />;
}
