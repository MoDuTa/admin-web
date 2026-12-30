"use client";

import { useState, type KeyboardEvent } from "react";
import { Copy } from "lucide-react";
import type { Profile } from "@/lib/admin/access";
import {
  items, paymentStatuses, periodError, quickPeriod, refundStatuses, sources, type Payment, type Refund,
} from "@/lib/admin/payment";
import { Dialog, Facts, useRead } from "./AccountParts";
import { instant } from "./TenantHistory";

type Entry = Payment | Refund;
type Period = { from: string; to: string };
type Filters = Period & { status?: string; sourceType?: string };
type Tab = "paymentList" | "refundList";
const tabs = { paymentList: "결제 내역", refundList: "환불 내역" };
const presets = ["오늘", "최근 7일", "최근 30일", "이번 달"] as const;
const size = 10;
const won = (value: number) => value.toLocaleString("ko-KR") + "원";
const points = (value: number) => value.toLocaleString("ko-KR") + "P";
const listTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "medium", hour12: false,
});

function time(value: string | null, compact = false) {
  return value ? <time dateTime={value}>{compact ? listTime.format(new Date(value)) : instant(value)}</time> : "—";
}

function Status({ entry }: { entry: Entry }) {
  const state = entry.status === "SUCCEEDED" || entry.status === "COMPLETED" ? "ACTIVE" :
    entry.status === "FAILED" ? "REJECTED" :
    entry.status === "CANCELED" || entry.status === "EXPIRED" ? undefined : "PENDING";
  return <span className="state-tag" data-state={state}>
    {"refundId" in entry ? refundStatuses[entry.status] : paymentStatuses[entry.status]}
  </span>;
}

// Keep the distinguishing suffix visible without changing the full text for assistive technology.
function NumberPreview({ value, muted }: { value: string; muted?: boolean }) {
  return <div className={muted ? "transaction-number muted" : "transaction-number"} title={value}>
    <span>{value.slice(0, -8)}</span>{value.slice(-8)}
  </div>;
}

function Identifier({ label, value }: { label: string; value: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("복사했습니다.");
    } catch {
      setMessage("복사할 수 없습니다. 번호를 직접 선택해 주세요.");
    }
  }
  return <div className="transaction-id">
    <span className="select-all">{value}</span>
    <button type="button" onClick={copy} aria-label={label + " 복사"}><Copy size={15} aria-hidden/>복사</button>
    <span aria-live="polite">{message}</span>
  </div>;
}

function Details({ entry, close }: { entry: Entry; close: () => void }) {
  const common = { "상태": <Status entry={entry}/>, "거래 구분": entry.isMock ? "모의 거래" : "일반 거래" };
  return <Dialog title={"refundId" in entry ? "환불 상세" : "결제 상세"} onClose={close}>
    <Facts items={"refundId" in entry ? {
      "환불 번호": <Identifier label="환불 번호" value={entry.refundId}/>,
      "원 결제 번호": <Identifier label="원 결제 번호" value={entry.paymentId}/>,
      "원 결제 항목 번호": <Identifier label="원 결제 항목 번호" value={entry.paymentItemId}/>,
      "환불 금액": won(entry.amount), "카드 취소액": won(entry.cardCancelAmount),
      "마일리지 복구액": points(entry.mileageRestoreAmount), ...common,
      "환불 접수 시각": time(entry.acceptedAt), "완료 시각": time(entry.completedAt),
    } : {
      "결제 번호": <Identifier label="결제 번호" value={entry.paymentId}/>,
      "회원 번호": <Identifier label="회원 번호" value={entry.userId}/>,
      "원 업무 종류": sources[entry.sourceType], "항목 종류": items[entry.itemType],
      "항목 수": entry.itemCount.toLocaleString("ko-KR") + "건", "결제 금액": won(entry.amount),
      "카드 결제액": won(entry.cardAmount), "마일리지 사용액": points(entry.mileageAmount), ...common,
      "결제 생성 시각": time(entry.createdAt), "종료 시각": time(entry.closedAt),
    }}/>
  </Dialog>;
}

function Transactions({ entries, tab }: { entries: Entry[]; tab: Tab }) {
  const [selected, select] = useState<Entry>();
  const headers = tab === "paymentList"
    ? ["생성 / 종료 시각", "결제 번호 / 회원 번호", "원 업무 / 항목", "결제 금액", "카드 결제 / 마일리지 사용"]
    : ["접수 / 완료 시각", "환불 번호 / 원 결제 번호", "원 결제 항목 번호", "환불 금액", "카드 취소 / 마일리지 복구"];
  return <>
    <div className="table-scroll">
      <table className="transactions" aria-label={tabs[tab]}>
        <thead><tr>
          {headers.map((label, i) => <th scope="col" className={i >= 3 ? "points" : undefined} key={label}>{label}</th>)}
          <th scope="col">상태 / 구분</th><th scope="col">상세</th>
        </tr></thead>
        <tbody>{entries.map(entry => {
          const refund = "refundId" in entry;
          const id = refund ? entry.refundId : entry.paymentId;
          const secondary = refund ? entry.paymentId : entry.userId;
          return <tr key={id} onClick={event => {
            event.currentTarget.querySelector("button")?.focus({ preventScroll: true });
            select(entry);
          }}>
            <td data-label={headers[0]}>
              <div>{time(refund ? entry.acceptedAt : entry.createdAt, true)}</div>
              <div className="muted">{time(refund ? entry.completedAt : entry.closedAt, true)}</div>
            </td>
            <td data-label={headers[1]}>
              <NumberPreview value={id}/>
              <NumberPreview value={secondary} muted/>
            </td>
            <td data-label={headers[2]}>{refund ?
              <NumberPreview value={entry.paymentItemId}/> :
              <>{sources[entry.sourceType]}<div className="muted">{items[entry.itemType]} · {entry.itemCount.toLocaleString("ko-KR")}건</div></>}
            </td>
            <td data-label={headers[3]} className="points"><strong>{won(entry.amount)}</strong></td>
            <td data-label={headers[4]} className="points">
              <div>{won(refund ? entry.cardCancelAmount : entry.cardAmount)}</div>
              <div className="muted">{points(refund ? entry.mileageRestoreAmount : entry.mileageAmount)}</div>
            </td>
            <td data-label="상태 / 구분"><Status entry={entry}/>
              <div className={entry.isMock ? "text-amber-900 font-semibold" : "muted"}>{entry.isMock ? "모의 거래" : "일반 거래"}</div>
            </td>
            <td><button type="button" aria-haspopup="dialog">상세 보기</button></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {selected && <Details key={"refundId" in selected ? selected.refundId : selected.paymentId}
      entry={selected} close={() => select(undefined)}/>}
  </>;
}

function History({ profile, initial }: { profile: Profile; initial: Period }) {
  const [tab, setTab] = useState<Tab>("paymentList");
  const [filters, setFilters] = useState<Filters>(initial);
  const [preset, setPreset] = useState<typeof presets[number] | undefined>("최근 7일");
  const [editing, setEditing] = useState(false);
  const [pages, setPages] = useState<string[]>([]);
  const { from, to, status, sourceType } = filters;
  const invalid = periodError(from, to);
  const active = !invalid && !editing;
  const { data, next, failed, feedback, refresh } = useRead<Entry[]>(profile, tab, {
    query: { from, to, ...(tab === "paymentList" && { status, sourceType }), cursor: pages.at(-1), size },
  }, true, active);

  function change(patch: Partial<Filters>) {
    setEditing(true);
    setPages([]);
    setFilters({ ...filters, ...patch });
    if (patch.from !== undefined || patch.to !== undefined) setPreset(undefined);
  }
  function apply(nextFilters: Filters) {
    setFilters(nextFilters);
    setPages([]);
    setEditing(false);
    refresh();
  }
  function choose(nextTab: Tab) {
    if (tab === nextTab) return;
    setTab(nextTab);
    apply({ from, to });
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>) {
    let target: Tab;
    if (event.key === "Home") target = "paymentList";
    else if (event.key === "End") target = "refundList";
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") target = tab === "paymentList" ? "refundList" : "paymentList";
    else return;
    event.preventDefault();
    document.getElementById(target)?.focus();
    choose(target);
  }
  return <div className="payment-history">
    <p className="muted">소속 지자체의 결제와 환불을 조회합니다. 거래를 선택하면 전체 번호와 상세 정보를 확인할 수 있습니다.</p>
    <div className="toolbar" role="tablist" aria-label="거래 내역">
      {(["paymentList", "refundList"] as const).map(key =>
        <button key={key} id={key} role="tab" aria-selected={tab === key} tabIndex={tab === key ? 0 : -1}
          aria-controls="transaction-panel" className={tab === key ? "primary" : undefined}
          onKeyDown={keyboard} onClick={() => choose(key)}>{tabs[key]}</button>)}
    </div>
    <div role="tabpanel" id="transaction-panel" aria-labelledby={tab}>
      <form className="panel" noValidate onSubmit={e => { e.preventDefault(); if (!invalid) apply(filters); }}>
        <div className="toolbar" role="group" aria-label="빠른 기간 선택">
          {presets.map(label => <button key={label} type="button" aria-pressed={preset === label} onClick={() => {
            setPreset(label);
            apply({ ...filters, ...quickPeriod(label) });
          }}>{label}</button>)}
          <span className="muted">한국 시간 기준 · 종료일 포함 최대 12개월</span>
        </div>
        <div className="toolbar">
          <label>시작일<input type="date" required value={from} onChange={e => change({ from: e.target.value })}
            aria-invalid={!!invalid} aria-describedby="payment-period"/></label>
          <label>종료일<input type="date" required value={to} onChange={e => change({ to: e.target.value })}
            aria-invalid={!!invalid} aria-describedby="payment-period"/></label>
          {tab === "paymentList" && <>
            <label>결제 상태<select aria-label="결제 상태" value={status ?? ""} onChange={e => change({ status: e.target.value || undefined })}>
              <option value="">전체</option>
              {Object.entries(paymentStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>원 업무 종류<select aria-label="원 업무 종류" value={sourceType ?? ""} onChange={e => change({ sourceType: e.target.value || undefined })}>
              <option value="">전체</option>
              {Object.entries(sources).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          </>}
          <button className="primary" disabled={!!invalid}>조회</button>
          <button type="button" onClick={() => { setPreset("최근 7일"); apply(quickPeriod("최근 7일")); }}>초기화</button>
        </div>
        <p id="payment-period" className="text-red-800" aria-live="polite">{invalid}</p>
      </form>
      <div className="panel">
        <div className="toolbar">
          <h2 className="mr-auto">{tabs[tab]}</h2>
          <span className="muted">{tab === "paymentList" ? "결제 생성" : "환불 접수"} 시각 최신순 · {size}건씩</span>
        </div>
        {active ? <>
          {feedback}
          {data && (data.length ? <Transactions entries={data} tab={tab}/> :
            <p className="muted">조회 조건에 맞는 거래가 없습니다.</p>)}
          {(data || failed) && <div className="toolbar pages">
            {pages.length > 0 && <button onClick={() => apply(filters)}>처음으로</button>}
            <button disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>이전</button>
            <span>{pages.length + 1}쪽</span>
            <button disabled={!next} onClick={() => next && setPages([...pages, next])}>다음</button>
          </div>}
        </> : <p className="muted">조회 조건을 확인한 뒤 조회를 선택해 주세요.</p>}
      </div>
    </div>
  </div>;
}

export function PaymentHistory({ profile, initial }: { profile: Profile; initial: Period }) {
  return <History key={[profile.context, profile.tenantId, profile.roleCode].join("/")} profile={profile} initial={initial}/>;
}
