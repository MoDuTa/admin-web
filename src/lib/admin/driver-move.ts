import type { Profile } from "./access";
import { call } from "./client";
import { uuid7 } from "./commands";
import { canMoveDriver, validCenterDetail, type Center, type CenterDetail, type Driver } from "./field";

const changed = "기사의 소속 또는 업무 상태가 변경되었습니다. 최신 정보를 확인한 후 다시 진행해 주세요.";
const invalid = "최신 기사 정보를 확인할 수 없습니다.";

export function validDriver(row: Driver) {
  return typeof row?.driverId === "string" && uuid7.test(row.driverId) &&
    typeof row.driverName === "string" && !!row.driverName.trim() &&
    (row.centerId === null || (typeof row.centerId === "string" && uuid7.test(row.centerId))) &&
    ["ACTIVE", "STOPPING", "STOPPED"].includes(row.accountStatus) &&
    ["NORMAL", "STOP_PENDING"].includes(row.lockStatus) && typeof row.isWorking === "boolean" &&
    [row.normalLoad, row.brokenLoad, row.extraCapacity].every(n => Number.isSafeInteger(n) && n >= 0) &&
    row.extraCapacity === 15 - row.normalLoad - row.brokenLoad;
}

// FOP-05 has no driverId filter. Filtering by the old center or work status would hide a changed driver.
async function latestDriver(profile: Profile, driverId: string, signal: AbortSignal) {
  const size = 50;
  const cursors = new Set<string>();
  let cursor: string | undefined;
  while (true) {
    const { httpStatus, data, page } = await call<Driver[]>(profile, "fieldDrivers", { query: { size, cursor } }, signal);
    if (httpStatus !== 200 || !Array.isArray(data) || data.length > size || page?.size !== size ||
        !data.every(validDriver) || new Set(data.map(row => row.driverId)).size !== data.length) throw new Error(invalid);
    const next = page.nextCursor;
    if (next !== null && (typeof next !== "string" || !next.trim() || !data.length || cursors.has(next)))
      throw new Error(invalid);
    const driver = data.find(row => row.driverId === driverId);
    if (driver) return driver;
    if (next === null) throw new Error(invalid);
    cursors.add(next);
    cursor = next;
  }
}

export async function moveDriver(profile: Profile, original: Driver, target: Center, signal: AbortSignal) {
  if (!validDriver(original) || !canMoveDriver(original)) throw new Error(invalid);
  const { centerId } = target;
  if (centerId === original.centerId || target.useStatus !== "ENABLED") throw new Error("새 소속 센터를 확인해 주세요.");
  const center = await call<CenterDetail>(profile, "centerDetail", { params: { centerId } }, signal);
  if (center.httpStatus !== 200 || !validCenterDetail(center.data, centerId, profile.tenantId) ||
      center.data.useStatus !== "ENABLED" || center.data.centerName !== target.centerName)
    throw new Error("변경할 센터의 최신 정보를 확인해 주세요.");

  const { driverId } = original;
  const latest = await latestDriver(profile, driverId, signal);
  if (latest.centerId !== original.centerId || !canMoveDriver(latest)) throw new Error(changed);
  signal.throwIfAborted();
  const { httpStatus, data } = await call<{ driverId: string; centerId: string }>(
    profile, "driverCenter", { params: { driverId }, body: { centerId } }, signal);
  if (httpStatus !== 200 || data?.driverId !== driverId || data.centerId !== centerId)
    throw new Error("처리 결과를 확인할 수 없습니다. 다시 조회해 주세요.");
}
