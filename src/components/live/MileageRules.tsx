"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Profile } from "@/lib/admin/access";
import { call, RequestError } from "@/lib/admin/client";
import {
  limits, reviewRule, ruleCheck, ruleDraft, ruleLabels, validRuleSave,
  type PayoutRule, type PayoutRules, type RuleCheck,
} from "@/lib/admin/mileage-rules";
import { Dialog, uncertain, useMutation, useRead } from "./AccountParts";
import { instant } from "./TenantHistory";

const points = (value: number) => value.toLocaleString("ko-KR") + "P";

function pendingRule(key: string) {
  try { return ruleCheck(JSON.parse(sessionStorage.getItem(key) ?? "null")); }
  catch { return undefined; }
}

function remember(key: string, check: RuleCheck, clear = false) {
  try {
    const record = JSON.stringify(check);
    if (!clear) sessionStorage.setItem(key, record);
    else if (sessionStorage.getItem(key) === record) sessionStorage.removeItem(key);
  } catch { /* An open screen can still show the pending result without browser storage. */ }
}

export function MileageRules({ profile }: { profile: Profile }) {
  const master = profile.roleCode === "CENTRAL_MASTER";
  const key = "mileage:" + profile.context + ":rules";
  const [pending, setPending] = useState(() => pendingRule(key));
  const [saved, setSaved] = useState<PayoutRule>();
  const [editing, setEditing] = useState<PayoutRule>();
  const [pages, setPages] = useState<string[]>([]);
  const { data, next, failed, feedback, refresh } = useRead<PayoutRules>(profile, "mileageRules", {
    query: { size: 20, cursor: pages.at(-1) },
  });
  function restart() {
    setPages([]);
    refresh();
  }
  function finish(result?: PayoutRule, check?: RuleCheck) {
    setSaved(result);
    setPending(check);
    setEditing(undefined);
    restart();
  }
  return <>
    <div className="toolbar">
      <p className="muted mr-auto">전국 대여소의 지급 기준과 대여·반납 시 적립 한도를 관리합니다.</p>
      {master && <button className="primary aria-disabled:opacity-55" aria-disabled={!data || !!pending} onClick={() => {
        if (data && !pending) { setSaved(undefined); setEditing(data.current); }
      }}>지급 기준 변경</button>}
    </div>
    {saved && <p role="status">지급 기준을 저장했습니다. 적용 시각 {instant(saved.effectiveAt)}</p>}
    {feedback}
    {pending && (data || failed) && <div role="alert">
      <strong>저장 결과 확인 필요</strong>
      <p>변경 전 기준 번호 {pending.expectedRuleId}</p>
      <p>요청한 금액 · {limits.map(key => ruleLabels[key] + " " + points(pending[key])).join(" · ")}</p>
      <p>다른 관리자가 변경했을 수 있습니다. 현재 지급 기준과 변경 이력을 확인한 후 계속해 주세요.</p>
      <button disabled={!data} onClick={() => { remember(key, pending, true); setPending(undefined); }}>확인 후 계속</button>
    </div>}
    {data && <>
      <h2>현재 지급 기준</h2>
      <div className="mileage-stats">
        {limits.map(key => <div key={key}><span>{ruleLabels[key]}</span><strong>{points(data.current[key])}</strong></div>)}
      </div>
      <p className="muted">적용 시각 {instant(data.current.effectiveAt)} · 변경 사유 {data.current.changeReason ?? "미입력"}</p>
      {pending && <p>현재 기준 번호 {data.current.ruleId}</p>}
      <div className="panel">
        <div className="toolbar">
          <h2 className="mr-auto">변경 이력</h2>
          <button onClick={restart}>새로고침</button>
        </div>
        {data.history.length ? <div className="table-scroll">
          <table aria-label="지급 기준 변경 이력">
            <thead><tr>
              <th>적용 시각</th>{limits.map(key => <th key={key} className="points">{ruleLabels[key]}</th>)}<th>변경 사유</th>
            </tr></thead>
            <tbody>{data.history.map(row => <tr key={row.ruleId}>
              <td><time className="whitespace-nowrap" dateTime={row.effectiveAt}>{instant(row.effectiveAt)}</time>
                {row.ruleId === data.current.ruleId && <div><span className="state-tag" data-state="ACTIVE">현재 적용</span></div>}
              </td>
              {limits.map(key => <td className="points" key={key}>{points(row[key])}</td>)}
              <td className="min-w-32">{row.changeReason ?? "—"}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p>변경 이력이 없습니다.</p>}
        <div className="toolbar pages">
          <button disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>이전</button>
          <span>{pages.length + 1}쪽</span>
          <button disabled={!next || pages.includes(next)} onClick={() => next && setPages([...pages, next])}>다음</button>
        </div>
      </div>
    </>}
    {!data && pages.length > 0 && <button onClick={restart}>처음부터 다시 조회</button>}
    {editing && <RuleDialog profile={profile} initial={editing} current={data?.current} feedback={feedback}
      storageKey={key} onClose={() => setEditing(undefined)} onConflict={restart} onFinish={finish}/>}
  </>;
}

function RuleDialog({ profile, initial, current, feedback, storageKey, onClose, onConflict, onFinish }: {
  profile: Profile; initial: PayoutRule; current?: PayoutRule; feedback: ReactNode; storageKey: string;
  onClose: () => void; onConflict: () => void; onFinish: (result?: PayoutRule, check?: RuleCheck) => void;
}) {
  const [draft, setDraft] = useState(() => ruleDraft(initial));
  const [review, setReview] = useState<PayoutRule>();
  const [conflict, setConflict] = useState(false);
  const { pending, run, error } = useMutation();
  const { body, unchanged, errors } = reviewRule(draft, review ?? current);
  const heading = useRef<HTMLHeadingElement>(null);
  const inflight = useRef<AbortController | null>(null);
  useEffect(() => () => inflight.current?.abort(), []);
  useEffect(() => { heading.current?.focus(); }, [review]);

  async function save() {
    if (!review || !body) return;
    const check = ruleCheck(body)!;
    remember(storageKey, check);
    const { signal } = inflight.current = new AbortController();
    try {
      const { data, httpStatus } = await call(profile, "mileageRulesSave", { body }, signal);
      if (signal.aborted) return;
      if (httpStatus !== 200 || !validRuleSave(data, body)) throw new Error();
      remember(storageKey, check, true);
      onFinish(data);
    } catch (e) {
      if (signal.aborted) return;
      if (uncertain(e)) return onFinish(undefined, check);
      remember(storageKey, check, true);
      setReview(undefined);
      if (e instanceof RequestError && e.code === "MIL_RULE_CHANGED") {
        setConflict(true);
        onConflict();
        return;
      }
      throw e;
    }
  }
  return <Dialog title="지급 기준 변경" onClose={onClose} pending={pending}>
    <h3 ref={heading} tabIndex={-1}>{review ? "변경 전후 비교" : "지급 기준 입력"}</h3>
    {conflict && <p role="alert">다른 관리자가 먼저 변경했습니다. 입력 내용을 유지했습니다. 최신 지급 기준과 다시 비교해 주세요.</p>}
    {error && !review && <p role="alert">{error}</p>}
    {feedback}
    {review && body ? <>
      <div className="table-scroll">
        <table aria-label="지급 기준 변경 전후 비교">
          <thead><tr><th>항목</th><th className="points">기존 기준</th><th className="points">변경 기준</th></tr></thead>
          <tbody>{limits.map(key => <tr key={key}>
            <td>{ruleLabels[key]}</td>
            <td className="points">{points(review[key])}</td>
            <td className="points">{body[key] === review[key] ? points(body[key]) :
              <strong className="text-emerald-800">변경 · {points(body[key])}</strong>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>변경 사유 · {body.changeReason ?? "미입력"}</p>
      <p className="muted">저장 시각부터 이후 대여소 판정과 마일리지 적립에 적용합니다. 기존 적립 내역은 유지됩니다.</p>
      <div className="toolbar justify-end">
        <button disabled={pending} onClick={() => setReview(undefined)}>다시 수정</button>
        <button disabled={pending} className="primary" onClick={() => run(save)}>{pending ? "저장 중…" : "저장"}</button>
      </div>
    </> : <>
      <p className="muted">1P부터 순서대로 같거나 큰 금액을 입력해 주세요. 1회 한도는 대여와 반납 적립액을 합산합니다.</p>
      <div className="fields">
        {limits.map(key => <div key={key}>
          <label>{ruleLabels[key]} (P)
            <input name={key} inputMode="numeric" value={draft[key]} aria-invalid={!!errors[key]}
              aria-describedby={errors[key] ? key + "-error" : undefined}
              onChange={event => setDraft({ ...draft, [key]: event.target.value })}/>
          </label>
          {errors[key] && <small id={key + "-error"} className="text-red-800">{errors[key]}</small>}
          {conflict && current && <small className="muted">현재 {points(current[key])}</small>}
        </div>)}
      </div>
      <label>변경 사유 (선택 · 최대 300자)
        <textarea name="changeReason" value={draft.changeReason} maxLength={300} rows={3}
          aria-invalid={!!errors.changeReason} aria-describedby={errors.changeReason ? "reason-error" : undefined}
          onChange={event => setDraft({ ...draft, changeReason: event.target.value })}/>
      </label>
      {errors.changeReason && <small id="reason-error" className="text-red-800">{errors.changeReason}</small>}
      <div className="toolbar justify-end">
        {unchanged && <span className="muted">현재 지급 기준과 같습니다.</span>}
        <button disabled={!body || pending} className="primary" onClick={() => setReview(current)}>변경 내용 검토</button>
      </div>
    </>}
  </Dialog>;
}
