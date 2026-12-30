"use client";

import { roles, type Profile, type Role } from "@/lib/admin/access";
import { tenantHistoryRow, type TenantHistoryRow } from "@/lib/admin/tenant-history";
import { statuses } from "@/lib/admin/tenants";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePages } from "./AccountParts";

export const roleName = (role?: string) => role && Object.hasOwn(roles, role) ? roles[role as Role] : role === "SYSTEM" ? "시스템" : "—";
export const instant = (time: string) => new Date(time).toLocaleString("ko-KR", {
  timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "medium", hour12: false,
}) + (time.match(/\.\d+/)?.[0].replace(/0+$/, "").replace(/^\.$/, "") ?? "") + " KST";

function Change({ row }: { row: TenantHistoryRow }) {
  const { operationType, reservationNo, changeNo, before, after } = row;
  const replace = operationType === "REPLACE";
  const number = replace ? "새 예약" : operationType === "CANCEL" ? "기존 예약" : "예약";
  return <>
    <strong>{row.title}</strong>
    {(reservationNo || changeNo) && <div className="history-numbers">
      {reservationNo && <span>{number} {reservationNo}</span>}
      {changeNo && <span>변경 {changeNo}</span>}
    </div>}
    {before?.effectiveAt && <p><span>기존 적용 예정 시각</span> <time dateTime={before.effectiveAt}>{instant(before.effectiveAt)}</time></p>}
    {after?.effectiveAt && <p><span>{replace ? "새 적용 예정 시각" : "적용 예정 시각"}</span> <time dateTime={after.effectiveAt}>{instant(after.effectiveAt)}</time></p>}
    {before?.operationStatus && <p>적용 전 · {statuses[before.operationStatus]}</p>}
    {after?.operationStatus && <p>적용 후 · {statuses[after.operationStatus]}</p>}
  </>;
}

export function useTenantHistory(profile: Profile, tenantId: string) {
  const page = usePages<unknown>(profile, profile.tenantId ? "ownTenantHistory" : "tenantHistory", { tenantId });
  const rows = page.data?.map(item => tenantHistoryRow(item, tenantId)).filter(row => row !== undefined);
  return { ...page, rows };
}

export function TenantHistory({ history }: { history: ReturnType<typeof useTenantHistory> }) {
  const { rows, data, controls, feedback, restart, failed } = history;
  return <>
    <h3>작업 이력</h3>
    {feedback ?? <>
      {data && rows && rows.length < data.length && <p role="alert">일부 작업 이력을 확인할 수 없습니다. 다시 조회해 주세요.</p>}
      {rows?.length ? <Table className="tenant-history">
        <TableHeader><TableRow>
          <TableHead>처리 시각 · 주체</TableHead><TableHead>작업 및 적용 내역</TableHead><TableHead>사유 · 공문</TableHead>
        </TableRow></TableHeader>
        <TableBody>{rows.map(row => <TableRow key={row.historyId}>
          <TableCell>
            {row.createdAt ? <time dateTime={row.createdAt}>{instant(row.createdAt)}</time> : "—"}
            <p className="muted">{roleName(row.actorRole)}</p>
          </TableCell>
          <TableCell><Change row={row} /></TableCell>
          <TableCell>
            {row.reason && <p>{row.reason}</p>}
            {row.documentNo && <p>{row.documentNo}</p>}
            {row.receivedOn && <p className="muted">{row.receivedOn} 접수</p>}
            {!row.reason && !row.documentNo && !row.receivedOn && (row.result ?? "—")}
          </TableCell>
        </TableRow>)}</TableBody>
      </Table> : !data?.length && <p className="muted">작업 이력이 없습니다.</p>}
    </>}
    {failed && <button onClick={restart}>처음부터 다시 조회</button>}
    {controls}
  </>;
}
