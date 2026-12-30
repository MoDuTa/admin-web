"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Profile } from "@/lib/admin/access";
import { call, RequestError } from "@/lib/admin/client";
import {
  budgetDelta, budgetMatches, budgetRequest, budgetResult, points, validAmount,
  type BudgetTarget, type BudgetRequest, type BudgetOverview,
} from "@/lib/admin/mileage-budget";
import { Dialog, Facts, uncertain, useMutation } from "./AccountParts";

function requestAmounts({ body }: BudgetRequest) {
  return "allocated" in body ? { before: body.expectedAllocated, after: body.allocated } :
    { before: body.expectedTotalBudget, after: body.totalBudget };
}

function existing(target: BudgetTarget) {
  if (!target.month) return target.annual.totalBudget;
  return target.month.tenants.find(row => row.tenantId === target.tenantId)?.allocated ?? null;
}

export function BudgetCheck({ request, data }: { request: BudgetRequest; data: BudgetOverview }) {
  const { before, after } = requestAmounts(request);
  const { body } = request;
  const month = "targetMonth" in body ? data.months.find(m => m.targetMonth === body.targetMonth) : undefined;
  const current = "tenantId" in body ? month?.tenants.find(row => row.tenantId === body.tenantId)?.allocated ?? null :
    data.annual.totalBudget;
  return <>
    <Facts items={{ "최초 확인 금액": points(before), "요청 금액": points(after), "최근 조회 금액": points(current),
      "현재 금액 대조": budgetMatches(request, data) ? "요청과 일치" : "요청과 다름" }}/>
    <p className="muted">현재 금액만으로는 누가 저장했는지 알 수 없습니다. 같은 요청을 자동으로 다시 보내지 않습니다.</p>
  </>;
}

type Props = {
  profile: Profile; target: BudgetTarget; name?: string; now: () => number;
  data?: BudgetOverview; feedback: ReactNode; refresh: () => void;
  remember: (request?: BudgetRequest) => void;
  ended: boolean; onEnded: (id: string) => void;
  close: (message?: string) => void;
};

export function BudgetEditor({ profile, target, name, now, data, feedback, refresh, remember, close, ended, onEnded }: Props) {
  const [baseline, setBaseline] = useState(target);
  const snapshot = { ...baseline, ended };
  const before = existing(snapshot);
  const [amount, setAmount] = useState(before ?? "");
  const [reason, setReason] = useState("");
  const [review, setReview] = useState(false);
  const [check, setCheck] = useState<{ request: BudgetRequest; blocked: boolean; unknown: boolean; message: string }>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [review, check]);
  const { annual, month, tenantId } = snapshot;
  const row = month?.tenants.find(item => item.tenantId === tenantId);
  const label = month ? "조정 후 배정 예산" : "변경 후 총예산";
  const title = month ? "당월 지자체 예산 조정" : before === null ? "연간 총예산 등록" : "연간 총예산 변경";
  const mutation = useMutation();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  let error = "";
  try { budgetRequest(snapshot, amount, reason, now()); }
  catch (e) { error = (e as Error).message; }

  function save() {
    void mutation.run(async () => {
      const request = budgetRequest(snapshot, amount, reason, now());
      const { signal } = controller.current = new AbortController();
      remember(request);
      try {
        const response = await call(profile, request.command, { body: request.body }, signal);
        if (signal.aborted) return;
        const result = budgetResult(request, response.data, response.httpStatus);
        remember();
        const message = "status" in result ?
          "배정 예산을 저장했습니다. " + (result.status === "NORMAL" ? "정상 적립" : "소진 · 적립 중단") +
            " 상태입니다. 대여소 대상 변경은 이후에 반영될 수 있습니다." :
          "총예산을 저장했습니다. " + (result.isAllocationStarted ?
            "당월 자동 배정이 시작됐습니다. 지자체별 저장 결과는 다시 조회해 주세요." : "최신 배정 현황을 확인해 주세요.");
        close(message);
      } catch (e) {
        if (signal.aborted) return;
        const unknown = uncertain(e);
        if (!unknown) remember();
        if (unknown || (e instanceof RequestError && (e.status === 409 || e.code === "MIL_TARGET_MONTH_INVALID"))) {
          const code = e instanceof RequestError ? e.code : "";
          if (code === "MIL_TENANT_ENDED" && tenantId) onEnded(tenantId);
          const blocked = code === "MIL_TENANT_ENDED" || code === "MIL_TARGET_MONTH_INVALID";
          setCheck({ request, unknown, blocked, message: unknown || !(e instanceof RequestError) ? "저장 결과 미확인" : e.message });
          refresh();
          return;
        }
        setReview(false);
        throw e;
      }
    });
  }

  function reconsider(latest: BudgetOverview) {
    // A new baseline is adopted only by an explicit decision on a fresh read.
    setBaseline({ ...snapshot, annual: latest.annual, month: latest.months.find(m => m.targetMonth === month?.targetMonth) });
    remember();
    setReview(false);
    setCheck(undefined);
  }
  return <Dialog title={title} onClose={() => close()} pending={mutation.pending}>
    <h3 tabIndex={-1} ref={heading}>{check ? "저장 결과 확인" : review ? "변경 전후 비교" : "예산 입력"}</h3>
    <Facts items={{
      ...(month ? { "대상 지자체": tenantId + " · " + (name ?? "이름 미확인"), "대상 연월": month.targetMonth,
        "기존 지급 총액": row ? points(row.paidTotal) : "조회 행 없음",
        "기존 적립 상태": !row?.status ? "미등록" : row.status === "NORMAL" ? "정상" : "소진 · 적립 중단" } :
        { "대상 회계연도": annual.fiscalYear + "년", "회계연도 남은 예산": points(annual.remainingBudget) }),
      [month ? "기존 배정 예산" : "기존 총예산"]: points(before),
      "미배정 남은 예산": points(annual.unallocatedRemaining, "미제공"),
    }}/>
    {check ? <>
      <p role="alert">{check.message}</p>
      {feedback}
      {data && <>
        <BudgetCheck request={check.request} data={data}/>
        <p>기존 변경 사유 · {reason.trim() || "없음"}</p>
        <div className="toolbar">
          <button onClick={refresh}>다시 조회</button>
          {check.unknown && <button onClick={() => { remember(); close(); }}>확인 종료</button>}
          {!check.blocked && !ended && !budgetMatches(check.request, data) &&
            <button className="primary" onClick={() => reconsider(data)}>다시 검토</button>}
        </div>
      </>}
    </> : <>
      <p className="muted">{month ?
        "증감분 대신 최종 배정 금액을 입력하세요. 조정 후 잔액에 따라 적립이 중단되거나 재개될 수 있습니다." :
        "기존 월 배정은 유지되고 다음 배정부터 반영됩니다. 총예산 미등록으로 건너뛴 당월 배정은 등록 시 시작될 수 있으며 지자체별 저장은 순차적으로 진행됩니다."}</p>
      {review ? <Facts items={{ [label]: points(amount), "변경 규모": budgetDelta(amount, before),
        "변경 사유": reason.trim() || "없음" }}/> : <>
        <label>{label}<input value={amount} inputMode="numeric" aria-describedby="budget-hint"
          aria-invalid={!!error} onChange={e => setAmount(e.target.value)}/></label>
        <div id="budget-hint" aria-live="polite">
          {validAmount(amount) && <strong>{points(amount)} · {budgetDelta(amount, before)}</strong>}
          {error && <p className="text-red-800">{error}</p>}
        </div>
        <label>변경 사유<textarea value={reason} maxLength={300} aria-describedby="budget-reason"
          onChange={e => setReason(e.target.value)}/></label>
        <span className="muted" id="budget-reason">선택 · {reason.length}/300자</span>
      </>}
      {mutation.error && <p role="alert">{mutation.error}</p>}
      {review && error && <p role="alert">{error}</p>}
      <div className="toolbar justify-end">
        {review ? <>
          <button disabled={mutation.pending} onClick={() => setReview(false)}>입력 수정</button>
          <button className="primary" disabled={mutation.pending || !!error} onClick={save}>
            {mutation.pending ? "저장 중…" : "저장"}</button>
        </> : <button className="primary" disabled={!!error} onClick={() => setReview(true)}>변경 내용 확인</button>}
      </div>
    </>}
  </Dialog>;
}
