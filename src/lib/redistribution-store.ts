import { drivers, proposals, type Assignment, type Proposal } from "@/app/(operations)/seoul/redistribution/proposals";
import { findVehicle, readFleet, resolveLegacyVehicle, type Vehicle } from "./fleet";
import { storageMessage, withOperationLock } from "./mock-storage";

export const proposalsStorageKey = "moduta.proposals.v1";
export const assignmentStoragePrefix = "moduta:seoul:assignment:";
export const redistributionEvent = "moduta-assignment";

export type RedistributionState = {
  proposals: Proposal[];
  assignments: Record<string, Assignment>;
  fleet: Vehicle[];
};
type RecordTask = (proposal: Proposal, assignment: Assignment) => void;
type NewProposal = { origin: string; destination: string; quantity: string | number; taskType: string };
type ProposalEdit = { origin: string; destination: string; quantity: string | number };

function readJSON(key: string): unknown {
  try {
    const value = localStorage.getItem(key);
    return value === null ? null : JSON.parse(value);
  } catch {
    throw new Error(storageMessage);
  }
}

function writeJSON(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { throw new Error(storageMessage); }
}

function notify() {
  window.dispatchEvent(new Event(redistributionEvent));
}

export function bicycleQuantity(input: string | number): number {
  const normalized = String(input).trim().replace(/\s*대$/, "").trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(normalized)) {
    throw new Error("자전거 수량은 1대 이상의 정수로 입력해 주세요.");
  }
  const value = Number(normalized.replaceAll(",", ""));
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error("자전거 수량은 1대 이상의 정수로 입력해 주세요.");
  return value;
}

function normalizeAssignment(input: unknown, vehicles = readFleet()): Assignment {
  if (!input || typeof input !== "object" || !("driver" in input) || !("vehicle" in input)
    || typeof input.driver !== "string" || typeof input.vehicle !== "string" || !drivers.includes(input.driver)) {
    throw new Error("저장된 기사·차량 정보를 확인할 수 없습니다. 다시 조회해 주세요.");
  }
  const vehicleId = "vehicleId" in input && typeof input.vehicleId === "string" ? input.vehicleId : undefined;
  const knownVehicle = vehicleId ? findVehicle(vehicleId, vehicles) ?? findVehicle(vehicleId)
    : resolveLegacyVehicle(input.vehicle, vehicles) ?? resolveLegacyVehicle(input.vehicle);
  if (!knownVehicle) throw new Error("등록된 차량을 선택해 주세요.");
  const vehicle = findVehicle(knownVehicle.id, vehicles) ?? knownVehicle;
  return { driver: input.driver, vehicle: vehicle.name, vehicleId: vehicle.id };
}

function isProposal(value: unknown): value is Proposal {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Proposal>;
  return typeof item.id === "string" && Boolean(item.id) && typeof item.reference === "string"
    && typeof item.origin === "string" && Boolean(item.origin.trim()) && typeof item.target === "string"
    && typeof item.quantity === "number" && Number.isSafeInteger(item.quantity) && item.quantity > 0
    && Array.isArray(item.stops) && item.stops.length > 0
    && item.stops.every(stop => stop && typeof stop.station === "string" && Boolean(stop.station.trim())
      && Number.isSafeInteger(stop.quantity) && stop.quantity > 0)
    && item.stops.reduce((sum, stop) => sum + stop.quantity, 0) === item.quantity;
}

export function readProposals(): Proposal[] {
  const saved = readJSON(proposalsStorageKey);
  if (saved === null) return structuredClone(proposals);
  if (!Array.isArray(saved) || !saved.every(isProposal) || new Set(saved.map(item => item.id)).size !== saved.length) {
    throw new Error("저장된 제안 목록을 읽을 수 없습니다. 저장소를 확인한 뒤 다시 조회해 주세요.");
  }
  // Old mock proposals predate taskType. Preserve all their other fields.
  return saved.map(proposal => ({ ...proposal, taskType: typeof proposal.taskType === "string" && proposal.taskType.trim() ? proposal.taskType : "대여소 재배치" }));
}

function readAssignment(proposal: Proposal, vehicles = readFleet()): Assignment | undefined {
  const saved = readJSON(assignmentStoragePrefix + proposal.id);
  // A reassignment takes precedence over the immutable seed assignment.
  const current = saved ?? proposal.assignment;
  return current ? normalizeAssignment(current, vehicles) : undefined;
}

export function readRedistributionState(): RedistributionState {
  const current = readProposals();
  const fleet = readFleet();
  const assignments: Record<string, Assignment> = {};
  for (const proposal of current) {
    const assignment = readAssignment(proposal, fleet);
    if (assignment) assignments[proposal.id] = assignment;
  }
  return { proposals: current, assignments, fleet };
}

export function proposalPage(items: Proposal[], id: string | undefined, pageSize: number): number {
  return Math.max(0, Math.floor(items.findIndex(proposal => proposal.id === id) / pageSize));
}

export async function createProposal(input: NewProposal): Promise<Proposal> {
  const origin = input.origin.trim();
  const destination = input.destination.trim();
  const quantity = bicycleQuantity(input.quantity);
  const taskType = input.taskType.trim();
  if (!origin || !destination) throw new Error("출발 / 도착 대여소를 모두 입력해 주세요.");
  if (!["재배치", "회수", "재투입"].includes(taskType)) throw new Error("작업 유형을 선택해 주세요.");
  return withOperationLock(() => {
    const current = readProposals();
    const id = crypto.randomUUID();
    const proposal: Proposal = {
      id, reference: `WK-${Date.now()}-${id.slice(0, 6)}`, origin, quantity,
      stops: [{ station: destination, quantity }], target: "10:00", taskType,
    };
    writeJSON(proposalsStorageKey, [proposal, ...current]);
    notify();
    return proposal;
  });
}

export async function editProposal(id: string, input: ProposalEdit, expected?: Proposal): Promise<void> {
  const quantity = bicycleQuantity(input.quantity);
  const origin = input.origin.trim();
  const destination = input.destination.trim();
  if (!origin || !destination) throw new Error("출발 / 도착 대여소를 모두 입력해 주세요.");
  return withOperationLock(() => {
    const current = readProposals();
    const proposal = current.find(item => item.id === id);
    if (!proposal) throw new Error("수정할 제안이 없습니다. 목록을 다시 조회해 주세요.");
    if (readAssignment(proposal)) throw new Error("이미 배정이 완료된 제안입니다. 수량과 경로를 변경할 수 없습니다.");
    const editable = (item: Proposal) => JSON.stringify([item.origin, item.quantity, item.stops, item.target, item.taskType]);
    if (expected && editable(proposal) !== editable(expected)) {
      throw new Error("다른 탭에서 이 제안을 수정했습니다. 창을 닫고 최신 제안을 확인한 뒤 다시 시도해 주세요.");
    }
    if (quantity < proposal.stops.length) throw new Error("각 하차지에는 1대 이상 배정해야 합니다.");
    let remaining = quantity;
    const stops = proposal.stops.map(stop => ({ ...stop }));
    for (let index = 1; index < stops.length; index++) {
      stops[index].quantity = Math.min(stops[index].quantity, remaining - (stops.length - index));
      remaining -= stops[index].quantity;
    }
    stops[0] = { station: destination, quantity: remaining };
    const next = { ...proposal, origin, quantity, stops };
    writeJSON(proposalsStorageKey, current.map(item => item.id === id ? next : item));
    notify();
  });
}

function validateCapacity(proposal: Proposal, assignment: Assignment) {
  const vehicle = findVehicle(assignment.vehicleId ?? assignment.vehicle, readFleet())!;
  if (proposal.quantity > vehicle.capacity) throw new Error(`선택한 차량에는 최대 ${vehicle.capacity}대를 실을 수 있습니다.`);
}

/** Caller must hold withOperationLock; this helper never acquires a nested lock. */
export function setProposalAssignmentLocked(id: string, input: Assignment): Assignment {
  const proposal = readProposals().find(item => item.id === id);
  if (!proposal) throw new Error("배정할 제안이 없습니다. 목록을 다시 조회해 주세요.");
  const assignment = normalizeAssignment(input);
  validateCapacity(proposal, assignment);
  writeJSON(assignmentStoragePrefix + id, assignment);
  notify();
  return assignment;
}

function recordTaskOrThrow(proposal: Proposal, assignment: Assignment, recordTask: RecordTask) {
  try { recordTask(proposal, assignment); }
  catch {
    throw new Error("배정은 저장되었지만 작업 기록을 저장하지 못했습니다. 저장소 접근을 허용한 뒤 다시 시도하면 같은 배정으로 작업을 복구합니다.");
  }
}

export async function assignProposal(id: string, input: Assignment, recordTask: RecordTask, expected: Proposal): Promise<Assignment> {
  return withOperationLock(() => {
    const proposal = readProposals().find(item => item.id === id);
    if (!proposal) throw new Error("배정할 제안이 없습니다. 목록을 다시 조회해 주세요.");
    const route = (item: Proposal) => JSON.stringify([item.id, item.origin, item.quantity, item.stops.map(stop => [stop.station, stop.quantity])]);
    if (!expected || route(proposal) !== route(expected)) {
      throw new Error("다른 탭에서 제안의 경로 또는 수량을 변경했습니다. 창을 닫고 최신 제안을 확인한 뒤 다시 배정해 주세요.");
    }
    const existing = readAssignment(proposal);
    const assignment = existing ?? setProposalAssignmentLocked(id, input);
    // A previous attempt may have saved the assignment but failed to save its
    // task. Always retry the idempotent task upsert, including existing assignments.
    recordTaskOrThrow(proposal, assignment, recordTask);
    return assignment;
  });
}

export async function recoverAssignedTasks(recordTask: RecordTask): Promise<void> {
  return withOperationLock(() => {
    for (const proposal of readProposals()) {
      const persisted = readJSON(assignmentStoragePrefix + proposal.id);
      if (!persisted) continue;
      recordTaskOrThrow(proposal, normalizeAssignment(persisted), recordTask);
    }
  });
}
