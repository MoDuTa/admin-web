"use client";

import { useEffect, useState } from "react";
import { screens, type DialogModel, type Fact, type PanelModel, type Row } from "./admin-design";

import { cityName, cityRegister, registeredCityName } from "./city-tenants";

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
    const saved = JSON.parse(current ?? localStorage.getItem("moduta.workspace.v1") ?? "null");
    if (!saved?.rows || !saved?.details || !saved?.outcomes) return empty;
    return current ? saved : migrateDistrictFixtures(saved);
  } catch { return empty; }
}

function persist(state: WorkspaceState) {
  localStorage.setItem(storageKey, JSON.stringify(state));
  window.dispatchEvent(new Event("moduta-workspace"));
}

export function recordAssignedTask(proposal: { id: string; reference: string; origin: string; quantity: number; target: string; stops: { station: string; quantity: number }[] }, assignment: { driver: string; vehicle: string }) {
  const panel = screens.find(screen => screen.name === "작업 관리")?.panels.find(panel => panel.kind === "table");
  if (!panel) return;
  const next = structuredClone(readState());
  const rows = next.rows[panel.id] ?? structuredClone(panel.rows ?? []);
  const id = `assignment-${proposal.id}`;
  const row: Row = { id, cells: [{ text: `WK-${proposal.reference.replace(/^RBL-/, "")}` }, { text: "대여소 재배치" }, { text: assignment.driver }, { text: "배정 완료", tone: "green" }] };
  next.rows[panel.id] = [row, ...rows.filter(item => item.id !== id)];
  next.details[id] = [{ label: "이동 경로", value: `${proposal.origin} ${proposal.quantity}대 → ${proposal.stops.map(stop => `${stop.station} ${stop.quantity}대`).join(" · ")}` }, { label: "기사 / 차량", value: `${assignment.driver} · ${assignment.vehicle}` }, { label: "완료 목표", value: proposal.target }, { label: "상차 / 하차", value: `0 / ${proposal.quantity}대` }];
  next.outcomes[id] = "배정 완료";
  persist(next);
}

export function useWorkspaceStore() {
  const [state, setState] = useState<WorkspaceState>(empty);
  useEffect(() => {
    const update = () => setState(readState());
    update();
    window.addEventListener("storage", update);
    window.addEventListener("moduta-workspace", update);
    return () => { window.removeEventListener("storage", update); window.removeEventListener("moduta-workspace", update); };
  }, []);

  function save(model: DialogModel, values: Record<string, string>, panel?: PanelModel, selected?: Row) {
    const next = structuredClone(readState());
    if (model.title === "테넌트 등록") {
      const rows = next.rows[cityRegister.id] ?? cityRegister.rows ?? [];
      values = { ...values, 지자체명: registeredCityName(values["지자체명"] ?? "", rows) };
    }
    const facts = Object.entries(values).map(([label, value]) => ({ label, value }));
    const creates = /등록|발급$|새 정책|새 약관|직접 생성/.test(model.title) && !/재발급/.test(model.title);
    const status = creates ? /테넌트/.test(model.title) ? "준비 중" : /대여소/.test(model.title) ? "승인 대기" : /자전거/.test(model.title) ? "미배치" : /계정/.test(model.title) ? "최초 로그인 대기" : /이용권/.test(model.title) ? "판매 예정" : /정책|약관/.test(model.title) ? "시행 예정" : "배정 대기" : /상태 변경|승인·제외|처리 결정/.test(model.title)
      ? values["변경할 상태"] ?? values["처리 유형"] ?? values["처리 결정"] ?? "확인 완료"
      : /취소/.test(model.title) ? "취소" : /보정|종료/.test(model.title) ? "처리 완료"
        : /재발급/.test(model.title) ? "최초 로그인 대기" : /배정/.test(model.title) ? "배정 완료"
          : /활성화|운영 재개/.test(model.title) ? "운영 중" : "저장 완료";
    if (panel?.rows && panel.columns) {
      const rows = structuredClone(next.rows[panel.id] ?? panel.rows);
      const index = selected ? rows.findIndex(row => row.id === selected.id) : 0;
      const row: Row | undefined = creates ? { id: `mock-${crypto.randomUUID()}`, cells: panel.columns.map(() => ({ text: "—" })) } : rows[index];
      if (row) {
        panel.columns.forEach((column, columnIndex) => {
          const key = Object.keys(values).find(label => columnMatches(column.text, label));
          if (key) {
            let value = values[key];
            if (column.text === "대기 / 수용 규모") value = `${creates ? "0" : row.cells[columnIndex].text.split("/")[0].trim()} / ${parseInt(value)}`;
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
        next.details[row.id] = [...(next.details[row.id] ?? []).filter(fact => !facts.some(change => change.label === fact.label)), ...facts];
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
    setState(next);
    return status;
  }
  return { state, save };
}

export function columnMatches(column: string, label: string) {
  if (column === label || column.includes(label)) return true;
  const equivalents: Record<string, string[]> = {
    "지자체": ["지자체명", "대상 지자체", "테넌트", "소속 테넌트"], "대여소": ["대여소명"], "담당자": ["담당자 이름"],
    "기사": ["기사 이름", "배정 기사"], "담당 기사": ["배정 기사", "새 기사 / 차량"], "차량 번호": ["차량 식별 번호"],
    "자전거 ID": ["대상 자전거"], "판매가": ["판매가"], "가격": ["판매가"], "처리 상태": ["처리 결정"],
    "대기 / 수용 규모": ["거치 용량"], "적재 용량": ["최대 적재 용량"], "대표 계정": ["대상 계정"],
    "권한": ["부여 권한"], "연동 방식": ["연동 방식"], "배정 예산": ["배정 예산"],
    "계정 ID": ["선택 계정", "대상 계정"], "현재 위치": ["배치 예정 대여소"],
    "약관명": ["약관명 / 버전"], "버전": ["버전 / 정책명"], "정책명": ["버전 / 정책명"],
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
