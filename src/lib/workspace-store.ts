"use client";

import { useCallback, useEffect, useState } from "react";
import { screens, type DialogModel, type Fact, type PanelModel, type Row } from "./admin-design";

import { cityName, cityRegister, registeredCityName } from "./city-tenants";
import { normalizeDialogValues } from "./dialog-validation";
import { assertExceptionEvidence, exceptionFacts } from "./exception-evidence";
import { canEditPaymentSettings, readSession } from "./mock-auth";
import { storageMessage, withOperationLock } from "./mock-storage";
import { recoverAssignedTasks, setProposalAssignmentLocked } from "./redistribution-store";
import { findVehicle, readFleet, resolveLegacyVehicle } from "./fleet";
import { drivers } from "@/app/(operations)/seoul/redistribution/proposals";

type WorkspaceState = { rows: Record<string, Row[]>; details: Record<string, Fact[]>; outcomes: Record<string, string> };
const empty: WorkspaceState = { rows: {}, details: {}, outcomes: {} };
const storageKey = "moduta.workspace.v2";

function migrateDistrictFixtures(state: WorkspaceState) {
  const oldDistricts = ["서울 성동구", "서울 마포구", "서울특별시 성동구", "서울특별시 마포구"];
  for (const screen of screens.filter(screen => screen.role === "national")) {
    for (const panel of screen.panels.filter(panel => panel.rows)) {
      const saved = state.rows[panel.id];
      if (!saved) continue;
      const defaults = new Map(panel.rows!.map(row => [row.id, row]));
      const rows: Row[] = [];
      for (const row of saved) {
        const seed = defaults.get(row.id);
        if (oldDistricts.includes(row.cells[0]?.text) && seed) {
          // A legacy district's edits cannot be attributed to a city-wide account.
          rows.push(seed);
          delete state.details[row.id];
          delete state.outcomes[row.id];
        } else if (panel.id !== cityRegister.id || cityName(row.cells[0].text)) {
          rows.push(row);
        }
      }
      if (panel.id === cityRegister.id) {
        const cities = new Map<string, Row>();
        for (const row of [...rows, ...panel.rows!]) {
          const name = cityName(row.cells[0].text);
          if (!name || cities.has(name)) continue;
          cities.set(name, { ...row, cells: [{ ...row.cells[0], text: name }, ...row.cells.slice(1)] });
        }
        state.rows[panel.id] = [...cities.values()];
        continue;
      }
      state.rows[panel.id] = rows;
    }
  }
  for (const facts of Object.values(state.details)) {
    for (const fact of facts) {
      if (["소속", "소속 테넌트"].includes(fact.label) && oldDistricts.includes(fact.value)) fact.value = "서울특별시";
      if (fact.label === "결제대행사" && fact.value === "성동구 계약 PG") fact.value = "서울시 계약 PG";
      if (fact.label === "가맹점 ID" && fact.value === "moduta_sd_test") fact.value = "moduta_seoul_test";
    }
  }
  return state;
}

function readState(): WorkspaceState {
  try {
    const current = localStorage.getItem(storageKey);
    const raw = current ?? localStorage.getItem("moduta.workspace.v1");
    if (raw === null) return structuredClone(empty);
    const saved = JSON.parse(raw);
    if (!saved?.rows || !saved?.details || !saved?.outcomes) throw new Error("Invalid workspace data");
    const state: WorkspaceState = current ? saved : migrateDistrictFixtures(saved);
    // Remove keys saved by earlier mock versions as well as excluding new ones.
    let removed = false;
    for (const [id, facts] of Object.entries(state.details)) {
      state.details[id] = facts.filter(fact => fact.label !== "인증 키");
      removed ||= state.details[id].length !== facts.length;
    }
    if (removed) {
      localStorage.setItem(storageKey, JSON.stringify(state));
      if (current === null) localStorage.setItem("moduta.workspace.v1", JSON.stringify(state));
    }
    // An inactive snapshot is best-effort cleanup, never a dependency of v2.
    if (current !== null) {
      try {
        const legacy = localStorage.getItem("moduta.workspace.v1");
        if (legacy !== null) {
          const old = JSON.parse(legacy);
          let cleaned = false;
          for (const [id, facts] of Object.entries(old?.details ?? {}) as [string, Fact[]][]) {
            old.details[id] = facts.filter(fact => fact.label !== "인증 키");
            cleaned ||= old.details[id].length !== facts.length;
          }
          if (cleaned) localStorage.setItem("moduta.workspace.v1", JSON.stringify(old));
        }
      } catch {
        // Discard unusable/unscrubbable inactive data if permitted, including raw keys.
        try { localStorage.removeItem("moduta.workspace.v1"); } catch { /* v2 remains usable. */ }
      }
    }
    return state;
  } catch { throw new Error(storageMessage); }
}

function persist(state: WorkspaceState) {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch { throw new Error(storageMessage); }
  window.dispatchEvent(new Event("moduta-workspace"));
}

export function recordAssignedTask(proposal: { id: string; reference: string; origin: string; quantity: number; target: string; taskType?: string; stops: { station: string; quantity: number }[] }, assignment: { driver: string; vehicle: string }) {
  const panel = screens.find(screen => screen.name === "작업 관리")?.panels.find(panel => panel.kind === "table");
  if (!panel) throw new Error("작업 관리 목록을 찾을 수 없습니다.");
  const next = structuredClone(readState());
  const rows = next.rows[panel.id] ?? structuredClone(panel.rows ?? []);
  const id = `assignment-${proposal.id}`;
  const pair = `${assignment.driver} · ${assignment.vehicle}`;
  const existing = rows.find(row => row.id === id);
  if (existing) {
    const facts = next.details[id] ?? [];
    if (existing.cells[2].text === assignment.driver && facts.filter(fact => fact.label === "기사 / 차량").length === 1
      && facts.find(fact => fact.label === "기사 / 차량")?.value === pair && !facts.some(fact => /^(새 기사 \/ 차량|배정 기사|배정 차량)$/.test(fact.label))
      && rows.filter(row => row.id === id).length === 1) return;
    // Repair a partially saved reassignment without resetting work progress.
    existing.cells[2] = { text: assignment.driver };
    next.rows[panel.id] = [existing, ...rows.filter(row => row.id !== id)];
    next.details[id] = [...facts.filter(fact => !/^(새 기사 \/ 차량|기사 \/ 차량|배정 기사|배정 차량)$/.test(fact.label)), { label: "기사 / 차량", value: pair }];
    persist(next);
    return;
  }
  const taskType = !proposal.taskType || proposal.taskType === "재배치" ? "대여소 재배치" : proposal.taskType;
  const reference = proposal.reference.startsWith("WK-") ? proposal.reference : proposal.reference.replace(/^RBL-/, "WK-");
  const row: Row = { id, cells: [{ text: reference }, { text: taskType }, { text: assignment.driver }, { text: "배정 완료", tone: "green" }] };
  next.rows[panel.id] = [row, ...rows.filter(item => item.id !== id)];
  next.details[id] = [{ label: "이동 경로", value: `${proposal.origin} ${proposal.quantity}대 → ${proposal.stops.map(stop => `${stop.station} ${stop.quantity}대`).join(" · ")}` }, { label: "기사 / 차량", value: pair }, { label: "완료 목표", value: proposal.target }, { label: "상차 / 하차", value: `0 / ${proposal.quantity}대` }];
  next.outcomes[id] = "배정 완료";
  persist(next);
}

export const isCreateAction = (model: DialogModel) => /등록|발급$|새 정책|새 약관|직접 생성/.test(model.title) && !/재발급/.test(model.title);
export const requiresSelectedRow = (model: DialogModel, panel?: PanelModel) => Boolean(panel?.rows && !isCreateAction(model) && model.title !== "지급 기준 수정");

function normalizeCompoundFields(values: Record<string, string>) {
  const result = { ...values };
  for (const [compound, labels] of [["약관명 / 버전", ["약관명", "버전"]], ["버전 / 정책명", ["버전", "정책명"]]] as const) {
    if (!(compound in result)) continue;
    const [first, ...rest] = result[compound].split("·").map(part => part.trim());
    if (!first || !rest.join("·")) throw new Error(`${labels.join("과 ")}을(를) ·로 구분해 입력해 주세요.`);
    result[labels[0]] = first;
    result[labels[1]] = rest.join(" · ");
    delete result[compound];
  }
  if (result["새 기사 / 차량"]) {
    result["기사 / 차량"] = result["새 기사 / 차량"];
    delete result["새 기사 / 차량"];
  }
  delete result["인증 키"];
  return result;
}

// Every write rereads the latest shared state inside the same cross-tab lock.
export async function saveWorkspace(model: DialogModel, input: Record<string, string>, panel?: PanelModel, selected?: Row) {
  return withOperationLock(() => {
    if (model.blockedReason) throw new Error(model.blockedReason);
    if (model.title === "PG 설정 변경" && !canEditPaymentSettings(readSession())) throw new Error("대표 관리자만 PG 설정을 변경할 수 있습니다.");
    const next = structuredClone(readState());
    const rows = panel?.rows ? structuredClone(next.rows[panel.id] ?? panel.rows) : [];
    const currentRow = selected && rows.find(row => row.id === selected.id);
    if (requiresSelectedRow(model, panel) && !currentRow) throw new Error("목록에서 변경할 항목을 먼저 선택해 주세요.");
    let values = normalizeCompoundFields(normalizeDialogValues(input));
    if (model.title === "예외 보정 검토") {
      if (!currentRow) throw new Error("보정할 예외를 선택해 주세요.");
      assertExceptionEvidence(currentRow);
      values = { "종료 사유": values["종료 사유"], ...Object.fromEntries(exceptionFacts(currentRow).map(fact => [fact.label, fact.value])) };
    }
    if (model.title === "테넌트 등록") {
      values = { ...values, 지자체명: registeredCityName(values["지자체명"] ?? "", next.rows[cityRegister.id] ?? cityRegister.rows ?? []) };
    }
    // Identity fields are selected by the row, never by editable form text.
    if (currentRow && panel?.columns) for (const label of ["선택 계정", "대상 계정", "테넌트", "작업 번호", "예외 번호"]) {
      if (!(label in values)) continue;
      const index = panel.columns.findIndex(column => columnMatches(column.text, label));
      if (index >= 0) values[label] = currentRow.cells[index].text;
    }
    if (model.title === "작업 재배정") {
      const selection = values["기사 / 차량"];
      const isIdSelection = selection.startsWith("[");
      const parts: unknown = isIdSelection ? JSON.parse(selection) : selection.split(" · ");
      if (!Array.isArray(parts) || !parts.every(part => typeof part === "string") || !drivers.includes(parts[0])) throw new Error("기사와 등록된 차량을 선택해 주세요.");
      const [driver, ...vehicleParts] = parts as string[];
      const vehicles = readFleet();
      const vehicle = isIdSelection ? findVehicle(vehicleParts[0], vehicles) : resolveLegacyVehicle(vehicleParts.join(" · "), vehicles);
      if (!vehicle) throw new Error("등록된 차량을 선택해 주세요.");
      const selectedAssignment = { driver, vehicle: vehicle.name, vehicleId: vehicle.id };
      const assignment = currentRow?.id.startsWith("assignment-")
        ? setProposalAssignmentLocked(currentRow.id.slice("assignment-".length), selectedAssignment) : selectedAssignment;
      values["기사 / 차량"] = `${assignment.driver} · ${assignment.vehicle}`;
    }
    const facts = Object.entries(values).map(([label, value]) => ({ label, value }));
    const creates = isCreateAction(model);
    const status = creates ? /테넌트/.test(model.title) ? "준비 중" : /대여소/.test(model.title) ? "승인 대기" : /자전거/.test(model.title) ? "미배치" : /계정/.test(model.title) ? "최초 로그인 대기" : /이용권/.test(model.title) ? "판매 예정" : /정책|약관/.test(model.title) ? "시행 예정" : "배정 대기" : /상태 변경|승인·제외|처리 결정/.test(model.title)
      ? values["변경할 상태"] ?? values["처리 유형"] ?? values["처리 결정"] ?? "확인 완료"
      : /취소/.test(model.title) ? "취소" : /보정|종료/.test(model.title) ? "처리 완료"
        : /재발급/.test(model.title) ? "최초 로그인 대기" : /배정/.test(model.title) ? "배정 완료"
          : /활성화|운영 재개/.test(model.title) ? "운영 중" : "저장 완료";
    if (model.title === "지급 기준 수정" && panel) {
      const amounts = values["단계별 지급량"].split(" / ");
      for (const row of rows) {
        const tier = ["낮음", "보통", "높음"].indexOf(row.cells[0].text);
        if (tier < 0) continue;
        row.cells[2] = { text: `${amounts[tier]}P` };
        const changes = [{ label: "1회 최대 지급", value: `${Math.max(...amounts.map(Number))}P` }, { label: "일일 한도", value: `${values["개인별 일일 한도"]}P` }];
        next.details[row.id] = [...(next.details[row.id] ?? []).filter(fact => !changes.some(change => change.label === fact.label)), ...changes];
      }
      next.rows[panel.id] = rows;
    } else if (panel?.rows && panel.columns) {
      const row: Row | undefined = creates ? { id: `mock-${crypto.randomUUID()}`, cells: panel.columns.map(() => ({ text: "—" })) } : currentRow;
      if (row) {
        panel.columns.forEach((column, columnIndex) => {
          const key = Object.keys(values).find(label => columnMatches(column.text, label));
          if (key) {
            let value = values[key];
            if (column.text === "대기 / 수용 규모") value = `${creates ? "0" : row.cells[columnIndex].text.split("/")[0].trim()} / ${value}`;
            if (column.text === "담당 기사" && key.includes("차량")) value = value.split(" · ")[0];
            row.cells[columnIndex] = { text: value };
          }
          if (/상태|결과/.test(column.text) && status !== "저장 완료" && model.title !== "테넌트 활성화") row.cells[columnIndex] = { text: status, tone: /중지|취소/.test(status) ? "red" : /대기|예정/.test(status) ? "amber" : "green" };
          if (creates && column.text === "테넌트 코드") row.cells[columnIndex] = { text: `TEN-${rows.length + 1}` };
          if (creates && /최근 접속|최종 확인/.test(column.text)) row.cells[columnIndex] = { text: "기록 없음" };
          if (creates && column.text === "거치율") row.cells[columnIndex] = { text: "0%" };
          if (creates && /작업 번호/.test(column.text)) row.cells[columnIndex] = { text: `WK-${Date.now().toString().slice(-8)}` };
        });
        if (creates) {
          if (row.cells[0].text === "—") row.cells[0] = { text: Object.values(values)[0] ?? model.title };
          rows.unshift(row);
        }
        next.rows[panel.id] = rows;
        next.details[row.id] = [...(next.details[row.id] ?? []).filter(fact => !(values["기사 / 차량"] && /^(새 기사 \/ 차량|기사 \/ 차량|배정 기사|배정 차량)$/.test(fact.label)) && !facts.some(change => change.label === fact.label)), ...facts];
        next.outcomes[row.id] = status;
      }
    }
    next.details[model.id] = facts;
    next.outcomes[model.id] = status;
    if (/테넌트 활성화|운영 재개/.test(model.title)) {
      for (const screen of screens.filter(screen => screen.role === "national")) for (const related of screen.panels.filter(panel => panel.kind === "table" && panel.columns?.[0].text === "지자체")) {
        const rows = structuredClone(next.rows[related.id] ?? related.rows ?? []);
        const row = rows.find(row => row.cells[0].text === values["테넌트"]);
        const statusIndex = related.columns?.findIndex(column => /^(운영 상태|현재 상태)$/.test(column.text)) ?? -1;
        if (row && statusIndex >= 0) { row.cells[statusIndex] = { text: "운영 중", tone: "green" }; next.rows[related.id] = rows; }
      }
    }
    persist(next);
    return status;
  });
}

export function useWorkspaceStore(recoverTasks = false) {
  const [state, setState] = useState<WorkspaceState>(empty);
  const [error, setError] = useState("");
  const read = useCallback(async () => {
    try { setState(await withOperationLock(readState)); setError(""); }
    catch (failure) { setError(failure instanceof Error ? failure.message : storageMessage); }
  }, []);
  const reload = useCallback(async () => {
    await read();
    if (recoverTasks) {
      try { await recoverAssignedTasks(recordAssignedTask); await read(); }
      catch (failure) { setError(failure instanceof Error ? failure.message : storageMessage); }
    }
  }, [read, recoverTasks]);
  useEffect(() => {
    void reload();
    // Notifications only refresh the view; recovery writes must not recurse.
    window.addEventListener("storage", read);
    window.addEventListener("moduta-workspace", read);
    return () => { window.removeEventListener("storage", read); window.removeEventListener("moduta-workspace", read); };
  }, [read, reload]);
  return { state, save: saveWorkspace, error, reload };
}

export function columnMatches(column: string, label: string) {
  if (column === label || column.includes(label)) return true;
  const equivalents: Record<string, string[]> = {
    "지자체": ["지자체명", "대상 지자체", "테넌트", "소속 테넌트"], "대여소": ["대여소명"], "담당자": ["담당자 이름"],
    "기사": ["기사 이름", "배정 기사"], "담당 기사": ["배정 기사", "기사 / 차량", "새 기사 / 차량"], "차량 번호": ["차량 식별 번호"],
    "자전거 ID": ["대상 자전거"], "판매가": ["판매가"], "가격": ["판매가"], "처리 상태": ["처리 결정"],
    "대기 / 수용 규모": ["거치 용량"], "적재 용량": ["최대 적재 용량"], "대표 계정": ["대상 계정"],
    "권한": ["부여 권한"], "연동 방식": ["연동 방식"], "배정 예산": ["배정 예산"],
    "계정 ID": ["선택 계정", "대상 계정"], "현재 위치": ["배치 예정 대여소"],
  };
  return equivalents[column]?.includes(label) ?? false;
}

export function dialogValues(model: DialogModel, panel?: PanelModel, row?: Row) {
  if (!row || !panel?.columns || /등록|계정 발급|새 정책|새 약관|직접 생성/.test(model.title)) return {};
  const values: Record<string, string> = {};
  for (const field of model.fields) {
    const index = panel.columns.findIndex(column => columnMatches(column.text, field.label));
    if (index >= 0) values[field.label] = field.label === "거치 용량" ? row.cells[index].text.split("/").at(-1)?.trim() ?? "24" : row.cells[index].text.split("\n")[0];
    if (field.label === "재발급 대상") values[field.label] = `${row.cells[0].text.split("\n")[0]} · ${row.cells[1]?.text}`;
  }
  return values;
}
