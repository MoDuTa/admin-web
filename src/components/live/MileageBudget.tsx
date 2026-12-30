"use client";

import { useEffect, useRef, useState } from "react";
import { object, validTenant, type Profile } from "@/lib/admin/access";
import { call } from "@/lib/admin/client";
import { statuses, type Tenant } from "@/lib/admin/tenants";
import {
  exhaustion, isDeficit, kstMonth, points, validBudgetQuery, validBudgetRequest,
  type BudgetMonth, type BudgetOverview, type BudgetQuery, type BudgetRequest, type BudgetTarget, type TenantBudget,
} from "@/lib/admin/mileage-budget";
import { date, useRead } from "./AccountParts";
import { BalanceWarning, BudgetCheck, BudgetEditor } from "./BudgetEditor";

type Directory = Map<string, Pick<Tenant, "tenantName" | "operationStatus">>;

// MIL-03 does not return names or tenants without a ledger entry. Use the existing paged directory.
function useDirectory(profile: Profile) {
  const [directory, setDirectory] = useState<Directory>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      const rows: Directory = new Map();
      let cursor: string | undefined;
      do {
        const { data, page, httpStatus } = await call(profile, "tenantList", { query: { size: 100, cursor } }, signal);
        if (signal.aborted) return;
        if (httpStatus !== 200 || !Array.isArray(data) || !page ||
            !(page.nextCursor === null || (page.nextCursor && typeof page.nextCursor === "string" && data.length)))
          throw new Error();
        for (const item of data) {
          if (!object(item) || !validTenant(item.tenantId) || rows.has(item.tenantId) ||
              typeof item.tenantName !== "string" || !item.tenantName.trim() ||
              typeof item.operationStatus !== "string" || !Object.hasOwn(statuses, item.operationStatus)) throw new Error();
          rows.set(item.tenantId, { tenantName: item.tenantName, operationStatus: item.operationStatus });
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      setDirectory(rows);
    }
    void read().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [profile, attempt]);
  return { directory, failed, reload() { setFailed(false); retry(n => n + 1); } };
}

function period(month: string, tenantId?: string): BudgetQuery {
  return { fromMonth: month, toMonth: month, tenantId };
}

function restore(key: string) {
  try {
    const record = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (validBudgetRequest(record)) return record;
  } catch { /* Storage may be unavailable. */ }
}

function BudgetFilters({ initial, directory, apply, current }: {
  initial: BudgetQuery; directory?: Directory; apply: (query: BudgetQuery) => void; current: () => string;
}) {
  const [query, setQuery] = useState(initial);
  const [year, setYear] = useState(initial.fromMonth.slice(0, 4));
  const invalid = !validBudgetQuery(query) || query.fromMonth.slice(0, 4) !== year;
  function select(next: BudgetQuery) {
    setYear(next.fromMonth.slice(0, 4));
    setQuery(next);
    apply(next);
  }
  return <form className="toolbar budget-filters" onSubmit={e => { e.preventDefault(); if (!invalid) apply(query); }}>
    <label>회계연도<input type="number" min="1000" max="9999" value={year} aria-describedby="budget-period"
      onChange={e => {
        const y = e.target.value;
        setYear(y);
        if (/^[1-9]\d{3}$/.test(y)) setQuery({ ...query, fromMonth: y + "-01", toMonth: y + "-12" });
      }}/></label>
    <label>시작 연월<input type="month" value={query.fromMonth} aria-describedby="budget-period"
      onChange={e => setQuery({ ...query, fromMonth: e.target.value })}/></label>
    <label>종료 연월<input type="month" value={query.toMonth} aria-describedby="budget-period"
      onChange={e => setQuery({ ...query, toMonth: e.target.value })}/></label>
    <label>지자체<select value={query.tenantId ?? ""} disabled={!directory}
      onChange={e => setQuery({ ...query, tenantId: e.target.value || undefined })}>
      <option value="">전체 지자체</option>
      {query.tenantId && !directory?.has(query.tenantId) && <option value={query.tenantId}>{query.tenantId}</option>}
      {directory && [...directory].map(([id, tenant]) =>
        <option key={id} value={id}>{id} · {tenant.tenantName}</option>)}
    </select></label>
    <button className="primary" disabled={invalid}>조회</button>
    <button type="button" onClick={() => select(period(current(), query.tenantId))}>현재 월</button>
    <button type="button" onClick={() => select(period(current()))}>초기화</button>
    <span id="budget-period" className="basis-full text-sm text-red-800" aria-live="polite">{invalid &&
      "선택한 회계연도 안에서 시작 연월이 종료 연월보다 늦지 않도록 지정해 주세요."}</span>
  </form>;
}

function Nationwide({ months }: { months: BudgetMonth[] }) {
  return <div className="panel">
    <h2>전국 월별 예산 집행 현황</h2>
    <p className="muted">지자체 선택과 관계없이 전국 합계를 표시합니다. 잠재 지급액은 실제 지급액에 포함되지 않습니다.</p>
    <div className="table-scroll">
      <table aria-label="전국 월별 예산 집행 현황">
        <thead><tr><th>대상 연월</th><th>월 배정 계획</th>
          {["전국 한도", "배정 예산", "지급 총액", "사용 총액", "잠재 지급액"].map(label =>
            <th key={label} className="points">{label}</th>)}</tr></thead>
        <tbody>{months.map(m => <tr key={m.targetMonth}>
          <td>{m.targetMonth}</td>
          <td>{m.planStatus === "PLANNED" ? "계획 수립" : m.planStatus === "NO_BUDGET" ? "총예산 미등록" : "계획 미생성"}</td>
          {[m.nationalLimit, m.allocated, m.paidTotal, m.usedTotal, m.potentialTotal].map((v, i) =>
            <td key={i} className="points">{points(v, "—")}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}

function pendingAllocation(row: TenantBudget) {
  return row.allocated === null && row.plannedAmount !== null;
}

function TenantTable({ data, directory, query, current, edit, ended }: {
  data: BudgetOverview; directory?: Directory; query: BudgetQuery; current: string; ended: ReadonlySet<string>; edit?: (target: BudgetTarget) => void;
}) {
  const [page, setPage] = useState(0);
  const { annual, months } = data;
  const rows = months.flatMap(month => month.tenants.map(row => ({ month, row })));
  const limit = 15;
  const tenant = query.tenantId;
  const selected = tenant ? tenant + " · " + (directory?.get(tenant)?.tenantName ?? "이름 미확인") : "전체 지자체";
  const thisMonth = months.find(m => m.targetMonth === current);
  function action(month: BudgetMonth, id: string, row?: TenantBudget) {
    if (!edit || month.targetMonth !== current) return null;
    if (ended.has(id) || directory?.get(id)?.operationStatus === "ENDED") return "운영 종료";
    if (month.planStatus !== "PLANNED" || annual.unallocatedRemaining === null) return "배정 준비 전";
    if (row && pendingAllocation(row)) return null;
    return <button onClick={() => edit({ annual, month, tenantId: id })}>
      {row?.allocated == null ? "최초 배정" : "조정"}</button>;
  }
  return <div className="panel">
    <h2>지자체별 예산 · {selected}</h2>
    <p className="muted">소진율은 지급 총액 ÷ 배정 예산 × 100입니다. 배정액이 없거나 0P이면 — 로 표시합니다.</p>
    {edit && thisMonth && !tenant && <p className="muted">목록에 없는 지자체는 위에서 해당 지자체를 선택해 조회한 뒤 최초 배정할 수 있습니다.</p>}
    {tenant && thisMonth && !thisMonth.tenants.length &&
      <div className="toolbar"><span>{current} 배정 내역 없음</span>{action(thisMonth, tenant)}</div>}
    {rows.length === 0 ? <p className="mt-4">선택 기간에 해당하는 지자체 내역이 없습니다.</p> :
      <div className="table-scroll">
        <table className="budget-tenants" aria-label="지자체별 예산 및 소진율">
          <thead><tr>
            <th>지자체 / 연월</th><th>적립 상태 / 마지막 소진</th>
            {["배정 예산", "소진율", "지급 총액", "사용 총액", "잠재 지급액", "계획 배정액"].map(label =>
              <th key={label} className="points">{label}</th>)}
            {edit && <th>관리</th>}
          </tr></thead>
          <tbody>{rows.slice(page * limit, (page + 1) * limit).map(({ month, row }) =>
            <tr key={month.targetMonth + row.tenantId}>
              <td><strong>{directory?.get(row.tenantId)?.tenantName ?? "이름 미확인"}</strong>
                <small>{row.tenantId} · {month.targetMonth}</small></td>
              <td><span className="state-tag" data-state={row.status === "EXHAUSTED" ? "STOPPED" : row.status ? "ACTIVE" : "PENDING"}>
                {row.status === "EXHAUSTED" ? "소진 · 적립 중단" : row.status ? "정상" :
                  pendingAllocation(row) ? (month.targetMonth === current ? "자동 배정 저장 중" : "계획 후 미배정") : "미등록"}</span>
                <small>{date(row.exhaustedAt)}</small></td>
              <td className="points">{points(row.allocated)}
                <small>{row.allocType === "AUTO" ? "자동 배정" : row.allocType ? "직접 조정" : "—"}</small></td>
              <td className="points font-semibold">{exhaustion(row.exhaustionRate)}</td>
              {[row.paidTotal, row.usedTotal, row.potentialTotal, row.plannedAmount].map((v, i) =>
                <td key={i} className="points">{points(v, "—")}</td>)}
              {edit && <td>{action(month, row.tenantId, row)}</td>}
            </tr>)}</tbody>
        </table>
      </div>}
    {rows.length > limit && <div className="toolbar pages">
      <button disabled={!page} onClick={() => setPage(page - 1)}>이전</button>
      {page + 1} / {Math.ceil(rows.length / limit)}쪽
      <button disabled={(page + 1) * limit >= rows.length} onClick={() => setPage(page + 1)}>다음</button>
    </div>}
  </div>;
}

export function MileageBudget({ profile, currentMonth }: { profile: Profile; currentMonth: string }) {
  const key = "mileage:" + profile.context + ":budget";
  const master = profile.roleCode === "CENTRAL_MASTER";
  const { directory, failed, reload } = useDirectory(profile);
  const [query, setQuery] = useState(() => period(currentMonth));
  const [pending, setPending] = useState(() => master ? restore(key) : undefined);
  const [checking, setChecking] = useState(false);
  const [ended, setEnded] = useState<ReadonlySet<string>>(new Set());
  const notice = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<BudgetTarget>();
  const [message, setMessage] = useState("");
  const { data, clock, failed: readFailed, feedback, refresh } = useRead<BudgetOverview>(profile, "mileageBudgets", { query });
  const current = () => kstMonth(clock?.());
  const annual = data?.annual;
  const writable = master && !pending;
  useEffect(() => {
    if (!target && (message || pending)) notice.current?.focus();
  }, [target, message, pending]);
  function remember(request?: BudgetRequest) {
    setPending(request);
    setChecking(false);
    try {
      // Keep free text in the active form only. Recovery never replays a stored request.
      if (request) sessionStorage.setItem(key, JSON.stringify({ ...request, body: { ...request.body, changeReason: null } }));
      else sessionStorage.removeItem(key);
    } catch { /* The in-memory copy is still available on this page. */ }
  }
  function select(next: BudgetQuery, check = false) {
    setChecking(check);
    setMessage("");
    setQuery(next);
    refresh();
  }
  function edit(value: BudgetTarget) {
    setMessage("");
    setTarget(value);
  }
  return <>
    <p className="muted">회계연도 예산과 월별 마일리지 지급·사용 현황을 확인합니다. 모든 금액은 포인트(P) 기준입니다.</p>
    <BudgetFilters key={JSON.stringify(query)} initial={query} directory={directory} apply={select} current={current}/>
    {failed && <div role="alert">지자체 목록을 불러오지 못했습니다. <button onClick={reload}>목록 다시 조회</button></div>}
    {message && <div role="status" tabIndex={-1} ref={notice}>{message}</div>}
    {feedback}
    {(data || readFailed) && pending && !target && <div role="alert" tabIndex={-1} ref={notice}>
      <strong>저장 결과 미확인</strong>
      <p>{"tenantId" in pending.body ? pending.body.targetMonth + " · 지자체 " + pending.body.tenantId :
        pending.body.fiscalYear + "년 총예산"}의 반영 여부를 확인해 주세요.</p>
      {checking && data ? <>
        <BudgetCheck request={pending} data={data} failed={readFailed}/>
        <button onClick={() => remember()}>확인 종료</button>
      </> : <button onClick={() => {
        const body = pending.body;
        select("targetMonth" in body ? period(body.targetMonth, body.tenantId) : period(body.fiscalYear + "-01"), true);
      }}>결과 확인</button>}
    </div>}
    {data && annual && <>
      <div className="toolbar">
        <h2 className="mr-auto">{annual.fiscalYear}년 전국 예산</h2>
        <button onClick={() => { reload(); refresh(); }}>새로고침</button>
        {writable && annual.fiscalYear >= Number(current().slice(0, 4)) && annual.fiscalYear <= 2999 &&
          <button className="primary" onClick={() => edit({ annual })}>{annual.totalBudget === null ? "총예산 등록" : "총예산 변경"}</button>}
      </div>
      <div className="mileage-stats">
        <div><span>연간 총예산</span><strong>{points(annual.totalBudget)}</strong></div>
        <div><span>회계연도 남은 예산</span><strong>{points(annual.remainingBudget)}</strong></div>
        <div><span>미배정 남은 예산</span>
          <strong className={isDeficit(annual.unallocatedRemaining) ? "text-red-800" : undefined}>
            {points(annual.unallocatedRemaining, "미제공")}</strong></div>
        <div><span>적립분 소멸 총액</span><strong>{points(annual.expiredEarnedTotal)}</strong></div>
      </div>
      <BalanceWarning value={annual.unallocatedRemaining}/>
      <p className="muted">연간 잔액은 총예산에서 연간 지급액을 빼고 소멸액을 더한 금액입니다. 미배정 잔액은 올해 추가 배정할 수 있는 금액입니다.</p>
      <p className="muted">최초 등록 {date(annual.registeredAt)} · 최종 변경 {date(annual.changedAt)} · 조회 기간 {query.fromMonth} ~ {query.toMonth}</p>
      <Nationwide months={data.months}/>
      <TenantTable data={data} directory={directory} query={query} current={current()} ended={ended} edit={writable ? edit : undefined}/>
    </>}
    {target && <BudgetEditor profile={profile} target={target} name={directory?.get(target.tenantId ?? "")?.tenantName}
      ended={directory?.get(target.tenantId ?? "")?.operationStatus === "ENDED"}
      onEnded={id => setEnded(previous => new Set(previous).add(id))}
      now={clock ?? Date.now} data={data} failed={readFailed} feedback={feedback} remember={remember} refresh={refresh}
      close={message => {
        setTarget(undefined);
        if (message) { setMessage(message); refresh(); }
      }}/>}
  </>;
}
