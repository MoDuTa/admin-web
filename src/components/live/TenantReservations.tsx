"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock, CalendarX2, RefreshCw } from "lucide-react";
import { roles, type Profile, type Role } from "@/lib/admin/access";
import { call, RequestError } from "@/lib/admin/client";
import { statuses, type TenantDetail } from "@/lib/admin/tenants";
import {
  matchesReservationRead, reservationActions, reservationRequest, reservationResult, validReservationState, validReservationTime,
  type ReservationAction, type ReservationResult,
} from "@/lib/admin/tenant-reservations";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Facts, uncertain, useMutation, usePages, useRead } from "./AccountParts";

type Props = {
  profile: Profile; tenantId: string; listChanged?: () => void; setSubmitting: (busy: boolean) => void;
};
type RecordRow = {
  historyId: number; operationType: string; actorRole: string; createdAt: string; changeNo?: number;
  reservationNo?: number; documentNo?: string; receivedOn?: string; reason?: string;
};
type Outcome =
  | { kind: "success"; message: string; result: ReservationResult }
  | { kind: "unknown"; version: number; number?: number }
  | { kind: "conflict"; message: string };

const events: Record<string, string> = {
  REGISTER: "지자체 등록", PREPARE: "준비 전환", ACCEPT: "요청 수락", REJECT: "요청 반려",
  SUBMIT: "요청 제출", WITHDRAW: "요청 취소", INVALIDATE: "요청 무효화", EDIT: "정보 수정",
  SCHEDULE: "예약 등록", REPLACE: "예약 교체", CANCEL: "예약 취소", APPLY: "상태 적용",
  ISSUE: "계정 발급", CLEANUP: "정리 완료", JOB_REQUEST: "인프라 요청", JOB_RESULT: "인프라 결과",
};
const targetName = (action: ReservationAction) => action.endsWith("_END") ? "운영 종료" : "운영 중지";
const verb = (action: ReservationAction) => action.startsWith("SCHEDULE") ? "등록" : action.startsWith("REPLACE") ? "교체" : "취소";
const actionTitle = (action: ReservationAction) => targetName(action) + " 예약 " + verb(action);
const roleName = (role: string) => Object.hasOwn(roles, role) ? roles[role as Role] : role === "SYSTEM" ? "시스템" : "—";
const instant = (time: string) => new Date(time).toLocaleString("ko-KR", {
  timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "medium", hour12: false,
}) + (time.match(/\.\d+/)?.[0].replace(/0+$/, "").replace(/^\.$/, "") ?? "") + " KST";

// Keep only the version and old reservation number in this session's tab.
// A lost reply cannot be attributed to the current user by reading a newer version.
function readPending(key: string): Outcome | undefined {
  try {
    const entry = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (entry?.kind === "unknown" && Number.isSafeInteger(entry.version) &&
        (entry.number === undefined || Number.isSafeInteger(entry.number))) return entry;
  } catch { /* Storage can be disabled. The open panel still holds the outcome. */ }
}

function remember(key: string, value?: Outcome) {
  try {
    if (value?.kind === "unknown") sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch { /* The backend also checks the expected version and reservation number. */ }
}

export function TenantReservations(props: Props) {
  const key = "tenant-reservation:" + props.profile.context + ":" + props.tenantId;
  const [outcome, setOutcome] = useState(() => readPending(key));
  const [revision, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  function refresh() {
    reload(n => n + 1);
    props.listChanged?.();
  }
  function completed(next?: Outcome) {
    remember(key, next);
    setOutcome(next);
    if (next) refresh();
  }
  return <>
    <div className="toolbar">
      <h2 className="mr-auto">{props.profile.tenantId ? "운영 중지 예약" : "운영 중지·종료 예약"}</h2>
      <button disabled={busy} onClick={refresh}><RefreshCw size={15} aria-hidden/>운영 상태 새로고침</button>
    </div>
    {outcome?.kind === "success" && <div role="status">
      <strong>{outcome.message}</strong>
      <p>예약 번호 {outcome.result.reservation.reservationNo} · 변경 번호 {outcome.result.latestChangeNo}
        {outcome.result.reservation.status === "RESERVED" && " · 접수 당시 적용 예정 " + instant(outcome.result.reservation.effectiveAt)}</p>
    </div>}
    {outcome?.kind === "conflict" && <p role="alert">{outcome.message} 최신 상세와 작업 이력을 확인해 주세요.</p>}
    {outcome?.kind === "unknown" && <div role="alert">
      <strong>처리 결과 확인 필요</strong>
      <p>요청 전 버전 {outcome.version} · {outcome.number ? "예약 번호 " + outcome.number : "기존 예약 없음"}</p>
      <p>다른 관리자의 변경일 수 있습니다. 최신 운영 상태와 작업 이력을 대조한 후 다음 작업을 진행해 주세요.</p>
    </div>}
    <ReservationView key={revision} {...props} outcome={outcome} completed={completed} storageKey={key}
      setSubmitting={value => { setBusy(value); props.setSubmitting(value); }} />
  </>;
}

type ViewProps = Props & { outcome?: Outcome; completed: (outcome?: Outcome) => void; storageKey: string };

function useDue(effectiveAt?: string, clock?: () => number) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (!effectiveAt || !clock) return;
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const delay = Date.parse(effectiveAt) - clock();
      setPast(delay <= 0);
      if (delay > 0) timer = setTimeout(update, Math.min(delay, 2_147_483_647));
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [effectiveAt, clock]);
  return past;
}

function ReservationView({ profile, tenantId, outcome, completed, setSubmitting, storageKey }: ViewProps) {
  const local = !!profile.tenantId;
  const { data, feedback, clock } = useRead<TenantDetail>(profile, local ? "ownTenant" : "tenantDetail", { params: { tenantId } });
  const history = usePages<RecordRow>(profile, local ? "ownTenantHistory" : "tenantHistory", { tenantId });
  const [action, choose] = useState<ReservationAction>();
  const controls = useRef<HTMLDivElement>(null);
  const due = useDue(data && validReservationState(data) ? data.reservation?.effectiveAt : undefined, clock);
  if (feedback) return <>{outcome?.kind === "success" && <p>처리는 완료됐습니다. 아래는 최신 상세 조회 결과입니다.</p>}{feedback}</>;
  if (!data || data.tenantId !== tenantId || typeof data.tenantName !== "string" || !data.tenantName.trim() ||
      !validReservationState(data) || !Array.isArray(data.availableActions) || !clock ||
      (outcome?.kind === "success" && !matchesReservationRead(data, outcome.result)) ||
      (outcome?.kind === "unknown" && data.version < outcome.version)) {
    return <p role="alert">최신 운영 정보를 확인할 수 없습니다. 운영 상태를 새로고침해 주세요.</p>;
  }
  const current = data.reservation;
  const rows = history.data?.every(item => Number.isSafeInteger(item.historyId) && validReservationTime(item.createdAt) &&
    typeof item.operationType === "string" && typeof item.actorRole === "string" &&
    (item.documentNo == null || typeof item.documentNo === "string") && (item.reason == null || typeof item.reason === "string") &&
    (item.receivedOn == null || typeof item.receivedOn === "string") &&
    (item.changeNo == null || Number.isSafeInteger(item.changeNo)) &&
    (item.reservationNo == null || Number.isSafeInteger(item.reservationNo))) ? history.data : undefined;
  const source = current && rows?.find(item => item.reservationNo === current.reservationNo &&
    item.changeNo === current.reservationNo && ["SCHEDULE", "REPLACE"].includes(item.operationType));
  const blocked = local && source?.actorRole === "CENTRAL_MASTER";
  const actions = due || blocked || outcome?.kind === "unknown" ? [] : reservationActions(profile, data, clock());
  const readonly = profile.roleCode.endsWith("_GENERAL");

  return <>
    <header className="reservation-header">
      <h3>{data.tenantName} · {tenantId}</h3>
      <span>현재 상태 <span className="state-tag" data-state={data.operationStatus}>{statuses[data.operationStatus as keyof typeof statuses]}</span></span>
      <span>현재 적용 번호 <b>{data.appliedNo}</b></span><span>최신 변경 번호 <b>{data.latestChangeNo}</b></span>
    </header>
    <div className="reservation-layout">
      <section className="reservation-card" aria-label="예약 현황">
        <h3><CalendarClock size={18} aria-hidden/>예약 현황</h3>
        {current ? <>
          <dl className="reservation-facts">
            <div><dt>예정 상태</dt><dd><span className="state-tag" data-state={current.targetStatus}>
              {current.targetStatus === "ENDED" ? "운영 종료" : "운영 중지"} 예정</span></dd></div>
            <div><dt>예약 번호</dt><dd>{current.reservationNo} · 예약됨</dd></div>
            {current.previousReservationNo && <div><dt>이전 예약</dt><dd>{current.previousReservationNo}</dd></div>}
            <div><dt>적용 시각</dt><dd>{instant(current.effectiveAt)}</dd></div>
            <div><dt>예약 사유</dt><dd>{current.reason}</dd></div>
            {source && <div><dt>등록 주체</dt><dd>{roleName(source.actorRole)}</dd></div>}
            {source?.documentNo && <div><dt>공문</dt><dd>{source.documentNo} · {source.receivedOn} 접수</dd></div>}
          </dl>
          {due ? <p role="alert">적용 예정 시각이 지났습니다. 운영 상태를 새로고침해 실제 적용 여부를 확인해 주세요.</p>
            : <p className="muted">적용 전까지 현재 상태가 유지됩니다. 다른 종류를 예약하려면 기존 예약을 먼저 취소해 주세요.</p>}
        </> : <p className="muted">등록된 예약이 없습니다.</p>}
        {data.operationStatus === "ENDED" ? <p className="muted">운영이 종료된 지자체입니다.</p>
          : readonly ? <p className="muted">조회 전용 계정입니다. 예약을 변경할 권한이 없습니다.</p>
          : blocked && !due ?
            <p className="muted">행안부가 등록한 예약은 소속 지자체에서 변경할 수 없습니다. 현재 변경 가능한 작업이 없습니다.</p>
          : !actions.length && outcome?.kind !== "unknown" && !due && <p className="muted">현재 변경 가능한 작업이 없습니다.</p>}
        {!action && <div className="toolbar" ref={controls}>
          {actions.map(name => <button key={name} data-operation={name} className={name.endsWith("_END") ? "reservation-end" : ""}
            onClick={() => { completed(); choose(name); }}>{actionTitle(name)}</button>)}
        </div>}
        {current?.targetStatus === "PAUSED" && <p className="muted">중지 후 재개는 지자체 대표가 요청하고 행안부가 수락합니다.</p>}
      </section>
      {action ? <ReservationForm action={action} profile={profile} row={data} clock={clock}
        expired={!actions.includes(action)} storageKey={storageKey} completed={completed} setSubmitting={setSubmitting}
        back={() => {
          choose(undefined);
          requestAnimationFrame(() => controls.current?.querySelector<HTMLButtonElement>('[data-operation="' + action + '"]')?.focus());
        }} /> :
        <section className="reservation-card" aria-label="운영 예약 작업 이력">
          <h3>작업 이력</h3>
          {history.feedback ?? (!rows ? <p role="alert">작업 이력을 확인할 수 없습니다. 다시 조회해 주세요.</p> : rows.length ?
            <Table>
              <TableHeader><TableRow>{["시각 (KST)", "작업", "처리 주체", "예약 번호", "사유", "공문"].map(t => <TableHead key={t}>{t}</TableHead>)}</TableRow></TableHeader>
              <TableBody>{rows.map(row => <TableRow key={row.historyId}>
                <TableCell>{instant(row.createdAt).replace(" KST", "")}</TableCell>
                <TableCell>{Object.hasOwn(events, row.operationType) ? events[row.operationType] : "기타 변경"}</TableCell>
                <TableCell>{roleName(row.actorRole)}</TableCell>
                <TableCell>{row.reservationNo ?? "—"}{row.changeNo && <p className="muted">변경 {row.changeNo}</p>}</TableCell><TableCell>{row.reason ?? "—"}</TableCell>
                <TableCell>{row.documentNo ?? "—"}{row.receivedOn && <p>{row.receivedOn} 접수</p>}</TableCell>
              </TableRow>)}</TableBody>
            </Table> : <p className="muted">작업 이력이 없습니다.</p>)}
          {history.controls}
          {outcome?.kind === "unknown" && rows && (rows.length
            ? <button className="primary" onClick={() => completed()}>조회 결과 확인</button>
            : <p role="alert">작업 이력을 다시 조회한 뒤 처리 결과를 확인해 주세요.</p>)}
        </section>}
    </div>
  </>;
}

type FormProps = Pick<ViewProps, "profile" | "storageKey" | "completed" | "setSubmitting"> & {
  row: TenantDetail; action: ReservationAction; back: () => void; clock: () => number; expired: boolean;
};

function ReservationForm({ profile, row, action, back, clock, expired, storageKey, completed, setSubmitting }: FormProps) {
  const [manual, setManual] = useState(false);
  const [review, setReview] = useState<ReturnType<typeof reservationRequest>>();
  const [message, setMessage] = useState("");
  const { run, pending } = useMutation();
  const heading = useRef<HTMLHeadingElement>(null);
  const writing = useRef<AbortController | null>(null);
  const ending = action.endsWith("_END");
  const cancel = action.startsWith("CANCEL");
  const central = profile.roleCode === "CENTRAL_MASTER";
  const alertId = "reservation-input-error";
  const fieldHelp = message ? alertId : undefined;

  useEffect(() => { heading.current?.focus(); }, [review]);
  useEffect(() => {
    const abort = () => writing.current?.abort();
    window.addEventListener("moduta-leaving", abort);
    return () => {
      window.removeEventListener("moduta-leaving", abort);
      abort();
    };
  }, []);

  function prepare(form: HTMLFormElement) {
    setMessage("");
    try {
      const fields = Object.fromEntries(new FormData(form)) as Record<string, string>;
      if (manual && !fields.effectiveAt) throw new Error("직접 지정할 적용 시각을 입력해 주세요.");
      setReview(reservationRequest(profile, row, action, fields, clock()));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "입력 내용을 확인해 주세요.");
    }
  }

  async function save() {
    if (!review || expired) return;
    if (!reservationActions(profile, row, clock()).includes(action)) {
      setMessage("적용 예정 시각이 지났습니다. 운영 상태를 새로고침해 주세요.");
      return;
    }
    const { command, params, body } = review;
    const marker: Outcome = { kind: "unknown", version: row.version, number: row.reservation?.reservationNo };
    const controller = new AbortController();
    writing.current = controller;
    setSubmitting(true);
    remember(storageKey, marker);
    try {
      const { data, httpStatus } = await call(profile, command, { params, body }, controller.signal);
      if (controller.signal.aborted) return;
      const result = reservationResult(row, action, body, data, httpStatus);
      completed({ kind: "success", result, message: targetName(action) + " 예약을 " + verb(action) + "했습니다." });
    } catch (e) {
      if (controller.signal.aborted) return;
      if (!(e instanceof RequestError) || uncertain(e)) {
        completed(marker);
      } else if (e.code === "TNT_EFFECTIVE_AT_TOO_EARLY" || e.status === 400) {
        remember(storageKey);
        const earliest = validReservationTime(e.earliestEffectiveAt)
          ? " 가장 빠른 적용 시각은 " + instant(e.earliestEffectiveAt) + "입니다. 다시 접수하는 시각에 따라 달라질 수 있습니다." : "";
        setMessage(e.message + earliest + (row.reservation ? " 기존 예약은 유지됩니다." : ""));
        setReview(undefined);
      } else {
        completed({ kind: "conflict", message: e.message });
      }
    } finally {
      writing.current = null;
      setSubmitting(false);
    }
  }

  return <section className="reservation-card" aria-label="운영 예약 변경">
    <h3 tabIndex={-1} ref={heading}>{ending ? <CalendarX2 size={18} aria-hidden/> : <CalendarClock size={18} aria-hidden/>}
      {actionTitle(action)}{review && " 확인"}</h3>
    <p className="muted">대상 지자체 · <strong>{row.tenantName} ({row.tenantId})</strong></p>
    {ending && <p className="reservation-warning">{cancel ? "운영 종료 예정을 취소합니다." :
      "종료가 적용되면 대기 중인 활성화·재개 요청은 무효가 됩니다. 적용 전까지만 교체하거나 취소할 수 있습니다."}</p>}
    <form onSubmit={e => {
      e.preventDefault();
      if (expired || pending) return;
      if (!review) prepare(e.currentTarget);
      else void run(save);
    }}>
      <fieldset hidden={!!review} disabled={pending || expired || !!review}>
        {!cancel && <>
          <fieldset className="reservation-time">
            <legend>적용 시각 · 한국 시간</legend>
            <label><input type="radio" name="timing" checked={!manual} onChange={() => setManual(false)} />가능한 가장 빠른 시각</label>
            <label><input type="radio" name="timing" checked={manual} onChange={() => setManual(true)} />직접 지정</label>
          </fieldset>
          {manual && <label>적용 예정 시각 (KST)<input name="effectiveAt" type="datetime-local" step="1" required
            aria-describedby={fieldHelp}/></label>}
          <p className="muted">서버 접수 후 최소 대기 시간이 있습니다. 기본 30초이며 실제 적용 시각은 서버가 결정합니다.</p>
        </>}
        {central && <div className="fields">
          <label>공문 문서번호<input name="documentNo" required aria-describedby={fieldHelp} placeholder="접수한 공문의 문서번호" /></label>
          <label>공문 접수일<input name="receivedOn" required type="date" aria-describedby={fieldHelp}/></label>
        </div>}
        <label>{verb(action)} 사유<textarea name="reason" required rows={2} aria-describedby={fieldHelp}
          placeholder="운영 이력에 남길 사유를 입력하세요."/></label>
        {ending && <label>확인 문구 · 지자체 번호 {row.tenantId} 입력
          <input name="confirmText" autoComplete="off" inputMode="numeric" required aria-describedby={fieldHelp} /></label>}
      </fieldset>
      {review && <>
        <Facts items={{
          "처리 내용": actionTitle(action),
          ...(row.reservation && { "기존 예약 번호": row.reservation.reservationNo, "기존 적용 시각": instant(row.reservation.effectiveAt),
            "기존 사유": row.reservation.reason }),
          ...(!cancel && { "새 적용 시각": typeof review.body.effectiveAt === "string" ? instant(review.body.effectiveAt) : "서버가 정하는 가장 빠른 시각" }),
          [verb(action) + " 사유"]: String(review.body.reason),
          ...(central && { "공문 문서번호": String(review.body.documentNo), "공문 접수일": String(review.body.receivedOn) }),
          ...(ending && { "확인 문구": String(review.body.confirmText) }),
        }} />
        <p className="muted">확정하면 예약이 변경됩니다. 실제 운영 상태는 적용 결과를 조회해 확인하세요.</p>
      </>}
      {message && <p role="alert" id={alertId}>{message}</p>}
      {expired && <p role="alert">예약을 변경할 수 없습니다. 운영 상태를 새로고침해 주세요.</p>}
      <div className="toolbar">
        <button type="button" onClick={back} disabled={pending}>돌아가기</button>
        {review && <button type="button" disabled={pending || expired} onClick={() => setReview(undefined)}>다시 입력</button>}
        <button className={ending && review ? "reservation-end confirm" : "primary"} disabled={pending || expired} type="submit">
          {pending ? "예약 처리 중…" : review ? verb(action) + " 확정" : "예약 내용 확인"}
        </button>
      </div>
    </form>
  </section>;
}
