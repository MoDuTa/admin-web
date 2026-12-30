import { local, object, validTenant } from "./access";
import { uuid7, type Command, type Params } from "./commands";
import type { Payload } from "./gateway";

const own = { roles: local, region: "own" } as const;
const paging = ["cursor", "size"];
const stations = "/admin/station/stations";
const station = stations + "/:stationId";
const details = ["stationName", "address", "latitude", "longitude", "districtCode", "adminDongCode",
  "rackCount", "operatingHours", "closedDays"];
const change = ["expectedStationVersion", "reason"];

export const stationStates = {
  WAIT_INSTALL: "설치 대기", OPERATING: "운영", PAUSED: "일시 중지", CLOSED: "폐쇄",
};
type Status = keyof typeof stationStates;
export const transitions: Record<Status, Status[]> = {
  WAIT_INSTALL: ["CLOSED"], OPERATING: ["PAUSED", "CLOSED"], PAUSED: ["OPERATING", "CLOSED"], CLOSED: [],
};

export type Position = { stationId: string; stationName: string; latitude: number; longitude: number };
export type Station = Position & {
  status: Status;
  inventory: {
    status: "INITIAL" | "CURRENT" | "DELAYED" | "READ_FAILED" | "CLOSED";
    availableCount: number | null; stockChangedAt: string | null; appliedAt: string | null;
  };
};
export type StationDetail = Station & {
  stationVersion: number; address: string; districtCode: string; adminDongCode: string;
  rackCount: number; operatingHours: string | null; closedDays: string | null;
};
type Closure = { inspectionId: string; status: string; resolution: string | null; closedAt: string | null };
export type Beacon = Position & {
  beacons: { beaconId: string; installedAt: string }[];
  openInspections: { inspectionId: string; status: "OPEN"; evidenceSummary: string; receivedAt: string }[];
  selectedInspection?: Closure | null;
};

const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const positive = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;
const coordinate = (value: unknown, max: number) => typeof value === "number" && Math.abs(value) <= max;
const timestamp = (value: unknown) => text(value) && Number.isFinite(Date.parse(value));
const stationId = (id: unknown): id is string =>
  typeof id === "string" && validTenant(id.slice(0, 3)) && id[3] === "-" && uuid7.test(id.slice(4));

function validPage({ query = {} }: Params) {
  return (query.cursor == null || text(query.cursor)) &&
    (query.size == null || /^(?:[1-9]\d?|100)$/.test(String(query.size))) &&
    (query.status == null || query.status === "" || Object.hasOwn(stationStates, String(query.status)));
}

function validInformation(body: Record<string, unknown>, editing: boolean) {
  const location = ["address", "latitude", "longitude"].some(key => key in body);
  const codes = location || "districtCode" in body || "adminDongCode" in body;
  if (!details.some(key => key in body) || (editing && (location ? body.confirmedSameSite !== true : "confirmedSameSite" in body)))
    return false;
  return (editing && !("stationName" in body) || text(body.stationName)) &&
    (editing && !("address" in body) || text(body.address)) &&
    (editing && !("latitude" in body) || coordinate(body.latitude, 90)) &&
    (editing && !("longitude" in body) || coordinate(body.longitude, 180)) &&
    (editing && !codes || text(body.districtCode) && /^\d{5}$/.test(body.districtCode) &&
      text(body.adminDongCode) && /^\d{10}$/.test(body.adminDongCode)) &&
    (editing && !("rackCount" in body) || positive(body.rackCount) && Number(body.rackCount) <= 2147483647) &&
    [body.operatingHours, body.closedDays].every(v => v == null || typeof v === "string");
}

const validChange = ({ params, body }: Params) =>
  stationId(params?.stationId) && positive(body?.expectedStationVersion) && text(body?.reason);

export const stationCommands: Record<string, Command> = {
  stationList: { ...own, method: "GET", path: stations, query: [...paging, "status"], validate: validPage },
  stationDetail: { ...own, method: "GET", path: station, validate: input => stationId(input.params?.stationId) },
  stationCreate: { ...own, method: "POST", path: stations, fields: details, idempotent: true,
    validate: ({ body }) => !!body && validInformation(body, false) },
  stationEdit: { ...own, method: "PATCH", path: station, fields: [...change, ...details, "confirmedSameSite"],
    validate: input => validChange(input) && !!input.body && validInformation(input.body, true) },
  stationStatus: { ...own, method: "PATCH", path: station, fields: [...change, "status"],
    validate: input => validChange(input) && ["OPERATING", "PAUSED", "CLOSED"].includes(String(input.body?.status)) && text(input.body?.status) },
  stationEmergency: { ...own, roles: ["TENANT_MASTER"], method: "PATCH", path: station,
    fields: [...change, "status", "emergencyPause"],
    validate: input => validChange(input) && input.body?.status === "PAUSED" && input.body.emergencyPause === true },
  beaconList: { ...own, method: "GET", path: "/admin/station/beacon-installations", query: paging, validate: validPage },
  beaconDetail: { ...own, method: "GET", path: station + "/beacon-installations", query: ["inspectionId"],
    validate: ({ params, query }) => stationId(params?.stationId) &&
      (query?.inspectionId == null || query.inspectionId === "" || text(query.inspectionId) && uuid7.test(query.inspectionId)) },
  inspectionClose: { ...own, method: "POST", path: "/admin/station/inspections/:inspectionId/closures",
    fields: ["resolution", "memo"], validate: ({ params, body }) => uuid7.test(params?.inspectionId ?? "") &&
      (body?.resolution === "NO_ISSUE" || body?.resolution === "OTHER") && text(body.memo) },
};

function localIdentity(row: Position, tenantId: string | null) {
  return validTenant(tenantId) && stationId(row?.stationId) && row.stationId.startsWith(tenantId + "-") &&
    text(row.stationName);
}

export function hasCoordinates(row: Position) {
  return coordinate(row.latitude, 90) && coordinate(row.longitude, 180);
}

export function localStation(row: Position, tenantId: string | null) {
  return localIdentity(row, tenantId) && hasCoordinates(row);
}

export function localBeacon(row: Beacon, tenantId: string | null) {
  return localStation(row, tenantId) && Array.isArray(row.beacons) && Array.isArray(row.openInspections)
    && row.beacons.every(item => text(item?.beaconId) && item.beaconId.startsWith(tenantId + "-") &&
      /^\d{3}-\S{1,36}$/.test(item.beaconId) && timestamp(item.installedAt))
    && row.openInspections.every(item => text(item?.inspectionId) && uuid7.test(item.inspectionId) &&
      text(item.evidenceSummary) && item.status === "OPEN" && timestamp(item.receivedAt));
}

export function validStation(row: Station, tenantId: string | null) {
  return validInventoryRow(row, tenantId) && hasCoordinates(row);
}

// Inventory can still be read in the table if a coordinate cannot be plotted.
export function validInventoryRow(row: Station, tenantId: string | null) {
  if (!localIdentity(row, tenantId) || !text(row.status) || !Object.hasOwn(stationStates, row.status)) return false;
  const stock = row.inventory;
  if (!stock || (row.status === "CLOSED") !== (stock.status === "CLOSED")) return false;
  if (stock.status === "INITIAL") return stock.availableCount === 0 && stock.stockChangedAt === null && timestamp(stock.appliedAt);
  if (stock.status === "CURRENT") return available(stock) !== null && timestamp(stock.stockChangedAt) && timestamp(stock.appliedAt);
  return stock.availableCount === null && stock.stockChangedAt === null &&
    (stock.status === "DELAYED" ? stock.appliedAt === null || timestamp(stock.appliedAt) :
      (stock.status === "CLOSED" || stock.status === "READ_FAILED") && stock.appliedAt === null);
}

export function validDetail(row: StationDetail, tenantId: string | null, id: string) {
  return validStation(row, tenantId) && row.stationId === id && positive(row.stationVersion) &&
    validInformation(row, false) && "operatingHours" in row && "closedDays" in row;
}

export function confirmedStation(code: number, data: unknown, tenant: string | null, body: Record<string, unknown>, previous?: StationDetail) {
  if (!object(data) || !stationId(data.stationId) || !data.stationId.startsWith(tenant + "-")) return false;
  if (!previous) return code === 201 && data.status === "WAIT_INSTALL" && data.stationVersion === 1;
  const row = data as StationDetail;
  if (code !== 200 || !validDetail(row, tenant, previous.stationId)) return false;
  // Only persisted station info and status affect the version, not live inventory.
  const changed = row.status !== previous.status || details.some(key => data[key] !== previous[key as keyof StationDetail]);
  return row.stationVersion === previous.stationVersion + (changed ? 1 : 0) &&
    row.status === (body.status ?? previous.status) &&
    details.every(key => {
      const value = Object.hasOwn(body, key) ? body[key] : previous[key as keyof StationDetail];
      // StationInfo persists at seven decimal places.
      return (key === "latitude" || key === "longitude") && typeof value === "number" ?
        Math.abs(row[key] - value) <= 0.000000050001 : data[key] === value;
    });
}

export function confirmedClosure(code: number, data: unknown, id: string, resolution: string) {
  return code === 200 && object(data) && data.inspectionId === id && data.status === "CLOSED" &&
    data.resolution === resolution && timestamp(data.closedAt);
}
export function stockLabel(stock: Station["inventory"]) {
  if (stock?.status === "DELAYED") return "갱신 지연";
  if (stock?.status === "CLOSED") return "집계 제외";
  if (stock?.status === "READ_FAILED") return "조회 실패 · 재조회 필요";
  if (available(stock) === null) return "확인 불가";
  return stock.availableCount + (stock.status === "INITIAL" ? "대 (등록 시점)" : "대");
}

export function stationFields(fields: Record<string, string>, previous?: StationDetail) {
  const input = {
    stationName: fields.stationName, address: fields.address, latitude: Number(fields.latitude), longitude: Number(fields.longitude),
    districtCode: fields.districtCode, adminDongCode: fields.adminDongCode, rackCount: Number(fields.rackCount),
    operatingHours: fields.operatingHours || null, closedDays: fields.closedDays || null,
  };
  if (!input.stationName || !input.address || !fields.latitude || !fields.longitude ||
      !Number.isFinite(input.latitude) || Math.abs(input.latitude) > 90 ||
      !Number.isFinite(input.longitude) || Math.abs(input.longitude) > 180 ||
      !/^\d{5}$/.test(input.districtCode) || !/^\d{10}$/.test(input.adminDongCode) ||
      !Number.isSafeInteger(input.rackCount) || input.rackCount < 1)
    throw new Error("대여소 정보와 행정구역 코드를 확인해 주세요.");
  if (!previous) return input;
  if (!fields.reason) throw new Error("변경 사유를 입력해 주세요.");
  const changed = Object.fromEntries(Object.entries(input).filter(([key, value]) =>
    previous[key as keyof StationDetail] !== value));
  if (!Object.keys(changed).length) throw new Error("변경한 값이 없습니다.");
  const moved = "address" in changed || "latitude" in changed || "longitude" in changed;
  if (moved && !fields.confirmedSameSite) throw new Error("주소·좌표 정정 시 같은 현장인지 확인해 주세요.");
  if (moved || "districtCode" in changed || "adminDongCode" in changed) {
    changed.districtCode = input.districtCode;
    changed.adminDongCode = input.adminDongCode;
  }
  return { ...changed, ...(moved ? { confirmedSameSite: true } : {}),
    expectedStationVersion: previous.stationVersion, reason: fields.reason };
}

export function available(stock: Station["inventory"]) {
  if ((stock?.status === "CURRENT" || stock?.status === "INITIAL") && Number.isSafeInteger(stock.availableCount)
    && stock.availableCount !== null && stock.availableCount >= 0) return stock.availableCount;
  return null;
}

// STN-04/08 only accept a cursor and size (and, for STN-04, status).
// Never send a client-side name or installation filter to Station.
export async function collectStations<T extends Position>(
  load: (cursor?: string) => Promise<Payload>,
  accept: (row: T) => boolean,
  signal: AbortSignal,
  progress: (rows: T[]) => void,
) {
  const sites = new Map<string, T>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let lastDisplay = -Infinity;
  let pending = false;
  try {
    while (!signal.aborted) {
      const { httpStatus, data, page } = await load(cursor);
      if (signal.aborted) return;
      if (httpStatus !== 200 || !Array.isArray(data) || !data.every(accept) || page?.size !== 100 ||
        data.length > page.size || page.nextCursor !== null && (!text(page.nextCursor) || cursors.has(page.nextCursor)))
        throw new Error("대여소 목록 또는 다음 페이지 정보를 확인할 수 없습니다.");
      for (const row of data) sites.set(row.stationId, row);
      pending = true;
      if (page.nextCursor === null) return Array.from(sites.values());
      if (Date.now() - lastDisplay >= 120) {
        progress(Array.from(sites.values()));
        lastDisplay = Date.now();
        pending = false;
      }
      cursor = page.nextCursor;
      cursors.add(cursor);
    }
  } catch (error) {
    // A later cursor can fail before the next throttled display. Keep valid
    // pages, including replacements of previously displayed stations.
    if (pending && !signal.aborted) progress(Array.from(sites.values()));
    throw error;
  }
}

// Local equirectangular projection, 2:1 viewport. Work stays linear and
// rendering is bounded by the visible cells even for overlapping locations.
export function stationMarkers(rows: Station[], columns: number) {
  if (!rows.length) return [];
  let left = 180, right = -180, south = 90, north = -90;
  for (const { latitude, longitude } of rows) {
    left = Math.min(left, longitude);
    right = Math.max(right, longitude);
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
  }
  const middle = (north + south) / 2;
  const cosine = Math.cos(middle * Math.PI / 180);
  const scale = Math.max((right - left) * cosine / 80, (north - south) / 34, 0.00001);
  const cells = new Map<string, { x: number; y: number; indexes: number[] }>();
  // A 32px marker can overlap its neighbour across a 45px grid boundary.
  const markerWidth = 100 * 32 / (45 * columns);
  rows.forEach((row, index) => {
    const x = 50 + (row.longitude - (right + left) / 2) * cosine / scale;
    const y = 50 - (row.latitude - middle) * 2 / scale;
    const col = Math.floor(x * columns / 100);
    const band = Math.floor(y * columns / 200);
    const key = col + "/" + band;
    let cell = cells.get(key);
    for (let i = col - 1; !cell && i <= col + 1; i++) {
      for (let j = band - 1; !cell && j <= band + 1; j++) {
        const nearby = cells.get(i + "/" + j);
        if (nearby && Math.abs(x - nearby.x) < markerWidth && Math.abs(y - nearby.y) < 2 * markerWidth)
          cell = nearby;
      }
    }
    if (cell) cell.indexes.push(index);
    else cells.set(key, { x, y, indexes: [index] });
  });
  return Array.from(cells.values());
}
