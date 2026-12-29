import { local, object, validTenant } from "./access";
import { uuid7, type Command, type Params } from "./commands";
import { stationStates } from "./stations";

const own = { roles: local, region: "own" } as const;
const field = "/admin/field-ops";
const center = field + "/centers/:centerId";
const maintenance = "/admin/bike/maintenance-centers";
const departure = field + "/departure-times";
const registration = ["centerName", "address", "latitude", "longitude"];
const writes = [...registration, "useStatus", "changeReason", "expectedCenterVersion"];

const id = (v: unknown): v is string => typeof v === "string" && uuid7.test(v);
const empty = (v: unknown) => v == null || v === "";
const flag = (v: unknown) => empty(v) || [true, false, "true", "false"].includes(v as boolean | string);
const status = (v: unknown) => v === "ENABLED" || v === "DISABLED";
const text = (v: unknown) => typeof v === "string" && !!v.trim();
const page = ({ query }: Params, max: number) =>
  (empty(query?.cursor) || typeof query?.cursor === "string") &&
  (empty(query?.size) || (/^[1-9]\d*$/.test(String(query?.size)) && Number(query?.size) <= max));
const selected = ({ params }: Params) => id(params?.centerId);
const coordinate = (v: unknown, max: number) => typeof v === "number" && Math.abs(v) <= max && Number(v.toFixed(7)) === v;

function validCenter(body: Params["body"], update = false) {
  if (!body) return false;
  if (update && (!text(body.changeReason) || !Number.isSafeInteger(body.expectedCenterVersion) ||
      Number(body.expectedCenterVersion) < 1 || Object.keys(body).length < 3)) return false;
  const require = (key: string, valid: boolean) => (update && !(key in body)) || valid;
  return require("centerName", text(body.centerName)) && require("address", text(body.address)) &&
    require("latitude", coordinate(body.latitude, 90)) && require("longitude", coordinate(body.longitude, 180)) &&
    (!("useStatus" in body) || status(body.useStatus));
}

function regionCode(r: unknown): r is Region {
  return object(r) && typeof r.regionCode === "string" && (r.regionLevel === "DISTRICT" ? /^\d{5}$/.test(r.regionCode) :
    r.regionLevel === "DONG" && /^\d{10}$/.test(r.regionCode));
}

function selections(regions: unknown) {
  return Array.isArray(regions) && regions.every(r => regionCode(r) && Object.keys(r).length === 2) &&
    new Set(regions.map(r => r.regionCode)).size === regions.length;
}

export function validTimes(times: unknown): times is string[] {
  return Array.isArray(times) && times.length > 0 && new Set(times).size === times.length &&
    times.every(t => typeof t === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t));
}

export const fieldCommands: Record<string, Command> = {
  centerList: { ...own, method: "GET", path: field + "/centers", query: ["useStatus"],
    validate: ({ query }) => empty(query?.useStatus) || status(query?.useStatus) },
  centerDetail: { ...own, method: "GET", path: center, validate: selected },
  areaList: { ...own, method: "GET", path: field + "/admin-areas", query: ["isActive"],
    validate: ({ query }) => flag(query?.isActive) },
  regionReplace: { ...own, method: "PUT", path: center + "/regions", fields: ["regions"],
    validate: input => selected(input) && selections(input.body?.regions) },
  fieldDrivers: { ...own, method: "GET", path: field + "/drivers", query: ["centerId", "isWorking", "cursor", "size"],
    validate: input => page(input, 50) && flag(input.query?.isWorking) &&
      (empty(input.query?.centerId) || id(input.query?.centerId)) },
  driverCenter: { ...own, method: "PATCH", path: field + "/drivers/:driverId/center", fields: ["centerId"],
    validate: ({ body }) => id(body?.centerId) },
  departureTimes: { ...own, method: "GET", path: departure },
  departureReplace: { ...own, method: "PUT", path: departure, fields: ["departureTimes"],
    validate: ({ body }) => validTimes(body?.departureTimes) },
  maintenanceCenters: { ...own, method: "GET", path: maintenance, query: ["useStatus", "cursor", "size"],
    validate: input => page(input, 100) && (empty(input.query?.useStatus) || status(input.query?.useStatus)) },
  centerCreate: { ...own, method: "POST", path: maintenance, idempotent: true, fields: registration,
    validate: ({ body }) => validCenter(body) },
  centerUpdate: { ...own, method: "PATCH", path: maintenance + "/:centerId", fields: writes,
    validate: input => selected(input) && validCenter(input.body, true) },
};

export type Region = { regionCode: string; regionLevel: "DONG" | "DISTRICT" };
export type Area = {
  districtCode: string; districtName: string; adminDongCode: string; adminDongName: string;
  isActive: boolean; assignedCenterId: string | null; assignedLevel: Region["regionLevel"] | null;
};
export type Driver = {
  driverId: string; driverName: string; centerId: string | null; accountStatus: string; lockStatus: string;
  isWorking: boolean; normalLoad: number; brokenLoad: number; extraCapacity: number;
};
export type Center = {
  centerId: string; centerName: string; address: string; useStatus: "ENABLED" | "DISABLED";
  regionCount: number; stationCount: number; workingDriverCount: number; driverCount: number;
  normalLoad: number; brokenLoad: number; loadCapacity: number;
};
export type CenterDetail = Pick<Center, "centerId" | "centerName" | "address" | "useStatus"> & {
  latitude: number; longitude: number; regions: Region[];
  stations: { stationId: string; status: string; isTransferPending: boolean }[];
  drivers: Pick<Driver, "driverId" | "driverName" | "isWorking">[];
};

export function validCenters(centers: Center[]) {
  return centers.every(c => id(c?.centerId) && text(c.centerName) && status(c.useStatus) &&
    [c.workingDriverCount, c.normalLoad, c.brokenLoad, c.driverCount, c.stationCount,
      c.loadCapacity, c.regionCount].every(n => Number.isSafeInteger(n) && n >= 0)) &&
    new Set(centers.map(c => c.centerId)).size === centers.length;
}

export function validCenterDetail(center: CenterDetail, centerId: string, tenantId: string | null) {
  return validTenant(tenantId) && id(centerId) && center?.centerId === centerId && validCenter(center) &&
    status(center.useStatus) && Array.isArray(center.regions) && center.regions.every(regionCode) &&
    new Set(center.regions.map(r => r.regionCode)).size === center.regions.length &&
    Array.isArray(center.drivers) && center.drivers.every(d => id(d?.driverId) && text(d.driverName) && typeof d.isWorking === "boolean") &&
    Array.isArray(center.stations) && center.stations.every(s => typeof s?.stationId === "string" &&
      s.stationId.startsWith(tenantId + "-") && id(s.stationId.slice(4)) && Object.hasOwn(stationStates,s.status) &&
      typeof s.isTransferPending === "boolean");
}

// FOP-04 replaces the whole assignment. Do not drop damaged rows and submit a partial selection.
export function validActiveAreas(areas: Area[]) {
  return areas.every(a => a?.isActive === true && typeof a.districtCode === "string" && /^\d{5}$/.test(a.districtCode) &&
    typeof a.adminDongCode === "string" && /^\d{10}$/.test(a.adminDongCode) && text(a.adminDongName) && text(a.districtName) &&
    (a.assignedCenterId === null ? a.assignedLevel === null :
      id(a.assignedCenterId) && (a.assignedLevel === "DISTRICT" || a.assignedLevel === "DONG"))) &&
    new Set(areas.map(a => a.adminDongCode)).size === areas.length;
}

export const canMoveDriver = (driver: Driver) =>
  driver.accountStatus === "ACTIVE" && driver.lockStatus === "NORMAL" && driver.isWorking === false &&
  driver.normalLoad === 0 && driver.brokenLoad === 0;

// The station reference table, not a code prefix, determines each dong's district.
export function regionOptions(areas: Area[], centerId: string) {
  const options = new Map<string, Region & { name: string; district: string; blocked: boolean }>();
  for (const area of areas) {
    if (!area.isActive) continue;
    const { districtCode: district, adminDongCode: dong, districtName } = area;
    const other = !!area.assignedCenterId && area.assignedCenterId !== centerId;
    options.set(district, { regionLevel: "DISTRICT", regionCode: district, district, name: districtName + " 전체",
      blocked: other || !!options.get(district)?.blocked });
    options.set(dong, { regionLevel: "DONG", regionCode: dong, district, name: districtName + " " + area.adminDongName, blocked: other });
  }
  return options;
}

export function replaceRegions(options: ReturnType<typeof regionOptions>, codes: string[]) {
  const selected = new Set(codes);
  if (selected.size !== codes.length) throw new Error("중복된 권역을 해제해 주세요.");
  const regions = codes.map(code => {
    const entry = options.get(code);
    if (!entry || entry.blocked) throw new Error("비활성 또는 다른 센터에 배정된 권역을 해제해 주세요.");
    if (entry.regionLevel === "DONG" && selected.has(entry.district))
      throw new Error("자치구 전체와 그 안의 행정동을 함께 선택할 수 없습니다.");
    return { regionCode: entry.regionCode, regionLevel: entry.regionLevel };
  });
  return { regions };
}

export type MaintenanceCenter = Pick<CenterDetail, "centerId" | "centerName" | "address" | "useStatus" | "latitude" | "longitude"> & {
  tenantId: string; centerVersion: number;
};
export type Departures = { departureTimes: string[]; isConfigured: boolean; updatedBy: string | null; updatedAt: string | null };

export function validDepartures(value: Departures) {
  const times = value?.departureTimes;
  return Array.isArray(times) && (value.isConfigured === false
    ? !times.length && value.updatedAt === null && value.updatedBy === null
    : value.isConfigured === true && validTimes(times) && times.every((t,i) => !i || times[i-1] < t) &&
      text(value.updatedBy) && !!value.updatedAt && Number.isFinite(Date.parse(value.updatedAt)));
}

export function validMaintenanceCenter(value: unknown, tenantId: string | null): value is MaintenanceCenter {
  return object(value) && validTenant(tenantId) && value.tenantId === tenantId && id(value.centerId) &&
    validCenter(value) && status(value.useStatus) && Number.isSafeInteger(value.centerVersion) &&
    Number(value.centerVersion) >= 1;
}

export function centerInput(fields: Record<string,string>, previous?: MaintenanceCenter) {
  const { centerName, address, latitude, longitude, useStatus, changeReason } = fields;
  const next = { centerName, address, latitude: Number(latitude), longitude: Number(longitude) };
  if (!latitude || !longitude || !validCenter(next)) throw new Error("센터명, 주소와 좌표를 확인해 주세요. 좌표는 소수점 이하 일곱 자리까지 입력합니다.");
  if (!previous) return next;
  if (!validMaintenanceCenter(previous, previous.tenantId))
    throw new Error("센터 원장 정보를 확인할 수 없습니다. 목록을 다시 조회해 주세요.");
  const changes = Object.entries({...next, useStatus}).filter(([k,v]) => previous[k as keyof MaintenanceCenter] !== v);
  if (!changes.length) throw new Error("수정한 항목이 없습니다.");
  const input = { ...Object.fromEntries(changes), expectedCenterVersion:previous.centerVersion, changeReason };
  if (!validCenter(input,true)) throw new Error("변경 사유와 사용 상태를 확인해 주세요.");
  return input;
}

export function centerSaved(data: MaintenanceCenter, tenantId: string | null, fields: Record<string,unknown>, old?: MaintenanceCenter) {
  if (!validMaintenanceCenter(data, tenantId) || data.centerVersion !== (old?.centerVersion ?? 0) + 1 ||
      (old && (!validMaintenanceCenter(old, tenantId) || old.centerId !== data.centerId))) return false;
  const expected = { useStatus: "ENABLED", ...old, ...fields };
  return [...registration, "useStatus"].every(k => data[k as keyof MaintenanceCenter] === expected[k as keyof typeof expected]);
}

export function sameRegions(actual: Region[], expected: Region[]) {
  if (!Array.isArray(actual) || actual.length !== expected.length) return false;
  const keys = new Map(expected.map(r => [r.regionCode, r.regionLevel]));
  return actual.every(r => r && r.regionLevel === keys.get(r.regionCode) && keys.delete(r.regionCode));
}

// Contract tests only. Neither the registry nor production screens dispatch these until controllers exist.
export type PlannedStation = {
  stationId: string; availableCount: number | null; stockAsOf: string | null; minQty: number | null;
  targetQty: number | null; maxQty: number | null; direction: "DEPLOY" | "COLLECT" | "NONE" | null;
  appliedRule: "AI_TARGET" | "LEGACY_RULE" | "HOLD" | null;
};
export type Recovery = {
  bikeNo: string; locationType: "STATION" | "OUTSIDE"; stationId: string | null; reason: string;
  lastLatitude: number | null; lastLongitude: number | null; locationCheckedAt: string | null; reportId: string | null;
};
export type NotFoundRecord = {
  notFoundId: string; bikeNo: string; visitId: string; driverId: string; reportId: string | null;
  memo: string; reportedAt: string; status: "PROCESSING" | "REFLECTED" | "FAILED"; failCode: string | null;
};
export type FieldTask = {
  taskId: string; centerId: string; assignSeq: number;
  workType: "NORMAL_COLLECT" | "NORMAL_DEPLOY" | "BROKEN_RECOVER" | "CENTER_UNLOAD";
};
export type Intake = {
  intakeId: string; bikeNo: string; centerId: string; status: "CONFIRMED" | "PROCESSING" | "FAILED";
  pickupStep: "NONE" | "PENDING" | "CONFIRMED"; completedAt: string | null; failCode: string | null;
};
export type RepairResult = { submissionId: string; status: "COMPLETED" | "PARTIAL" | "REJECTED" | "PROCESSING" | "VERIFYING" };
export type WorkStats = Pick<Driver, "driverId" | "driverName" | "centerId"> & {
  collectedQty: number; deployedQty: number; recoveredCount: number; centerIntakeCount: number; relocationVisitCount: number;
};

export function singleAssignment(task: FieldTask, driver: Driver) {
  if (!id(task.taskId) || !id(driver.driverId) || !id(task.centerId) || driver.centerId !== task.centerId ||
      !driver.isWorking || driver.accountStatus !== "ACTIVE" || driver.lockStatus !== "NORMAL" ||
      !Number.isSafeInteger(task.assignSeq) || task.assignSeq < 0) return null;
  return { taskId: task.taskId, expectedAssignSeq: task.assignSeq, driverId: driver.driverId };
}

export function completedVisits(stats: WorkStats) {
  return Number.isSafeInteger(stats.relocationVisitCount) && stats.relocationVisitCount >= 0 ? stats.relocationVisitCount : null;
}

export function confirmedIntake(result: Intake, bikeNo: string, centerId: string) {
  return result.status === "CONFIRMED" && result.bikeNo === bikeNo && result.centerId === centerId &&
    id(result.intakeId) && !!result.completedAt && Number.isFinite(Date.parse(result.completedAt));
}

export function confirmedRepair(httpStatus: number, result: RepairResult, submissionId: string) {
  return httpStatus === 200 && result.status === "COMPLETED" && id(submissionId) && result.submissionId === submissionId;
}

// PRD-02 and FOP-07 refer to separate snapshots. Do not infer one from the other.
export type Forecast = {
  stationId: string; isTarget: boolean;
  saturationLevel: "SATURATED" | "NORMAL" | "SHORTAGE" | "UNAVAILABLE" | null;
  unavailableReason: "NO_VALID_STANDARD" | "NOT_IN_STANDARD" | "NO_STOCK" | null;
  direction: PlannedStation["direction"]; recommendedQty: number | null;
  forecasts: { horizonMin: number; expectedRent: number; expectedReturn: number; expectedStock: number }[] | null;
};

export function forecastStatus(stationId: string, row?: Forecast) {
  if (!row || row.stationId !== stationId) return "AI 예측 연동 준비 중";
  if (!row.isTarget) return "예측 대상 제외";
  if (!row.saturationLevel || row.saturationLevel === "UNAVAILABLE") return "예측 불가";
  return { SATURATED: "포화", NORMAL: "적정", SHORTAGE: "부족" }[row.saturationLevel];
}

export function relocationRule(row: PlannedStation) {
  if (row.appliedRule === "HOLD") return "판단 보류";
  if (row.appliedRule === "LEGACY_RULE") return "기존 재고 기준";
  if (row.appliedRule !== "AI_TARGET" || !row.direction) return "목표 미확인";
  return { COLLECT: "AI 수거", DEPLOY: "AI 배치", NONE: "이동 없음" }[row.direction];
}

export function lastOutsidePosition(row: Recovery) {
  const { lastLatitude: latitude, lastLongitude: longitude, locationCheckedAt: checkedAt } = row;
  if (row.locationType !== "OUTSIDE" || latitude == null || longitude == null ||
      !coordinate(latitude, 90) || !coordinate(longitude, 180) || !checkedAt || !Number.isFinite(Date.parse(checkedAt))) return null;
  return { latitude, longitude, checkedAt };
}
