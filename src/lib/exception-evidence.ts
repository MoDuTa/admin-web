import type { DialogModel, Fact, Row } from "./admin-design";

type Evidence = { type: string; bicycle: string; reportedAt: string; lockedAt?: string; proof: string };
// Per-case demonstration evidence, not an operational settlement policy.
const evidence: Record<string, Evidence> = {
  "EX-1203-002": { type: "반납 확인 실패", bicycle: "SD-B0412", reportedAt: "12.03 08:23:10", lockedAt: "12.03 08:19:12", proof: "잠금 기록 · 거치 사진 1장" },
  "EX-1203-001": { type: "임시잠금 해제 실패", bicycle: "SD-B0273", reportedAt: "12.03 08:14:26", proof: "임시잠금 해제 실패 신고 · 현장 사진 1장 (목업)" },
};

export function exceptionEvidence(row: Row) {
  const record = evidence[row.cells[0]?.text];
  return record?.type === row.cells[1]?.text && record.bicycle === row.cells[2]?.text ? record : undefined;
}

export function assertExceptionEvidence(row: Row) {
  const record = exceptionEvidence(row);
  const time = record?.type === "임시잠금 해제 실패" ? record.reportedAt : record?.lockedAt;
  if (!time || !record?.proof) throw new Error("이 건의 필수 증빙이 없습니다. 증빙 확인 전에는 보정을 확정할 수 없습니다.");
  return record;
}

export function exceptionFacts(row: Row): Fact[] {
  const record = exceptionEvidence(row);
  return [
    { label: "예외 번호", value: row.cells[0]?.text ?? "" },
    { label: "예외 유형", value: row.cells[1]?.text ?? "" },
    { label: "자전거 ID", value: row.cells[2]?.text ?? "" },
    { label: "신고 시각", value: record?.reportedAt ?? "증빙 없음" },
    ...(row.cells[1]?.text === "반납 확인 실패" ? [{ label: "실제 잠금 시각", value: record?.lockedAt ?? "증빙 없음" }] : []),
    { label: "확인 근거", value: record?.proof ?? "증빙 없음" },
  ];
}

export function exceptionDialog(model: DialogModel, row: Row): DialogModel {
  let blockedReason: string | undefined;
  try { assertExceptionEvidence(row); } catch (error) { blockedReason = (error as Error).message; }
  const unlock = row.cells[1]?.text === "임시잠금 해제 실패";
  return {
    ...model, note: `${row.cells[0].text} · ${row.cells[1].text}. ${unlock ? "해당 신고 시각" : "실제 잠금 시각"}과 증빙을 확인합니다.`,
    fields: [{ label: "종료 사유", value: unlock ? "관리자 해제 실패 보정" : "관리자 반납 보정", placeholder: false }],
    facts: exceptionFacts(row), blockedReason,
  };
}
