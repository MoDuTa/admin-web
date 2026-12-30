import type { MapPoint } from "../map-grid";
import { available, hasCoordinates, type Station } from "./stations";

export const inventoryLabels = {
  CURRENT: "정상 반영", INITIAL: "등록 시점", DELAYED: "갱신 지연", READ_FAILED: "조회 실패", CLOSED: "집계 제외",
};

// Compare only fields shared by the list and detail contracts, in a stable order.
export function stationSnapshot(row: Station) {
  const { status, availableCount, stockChangedAt, appliedAt } = row.inventory;
  return JSON.stringify([row.stationId, row.stationName, row.status,
    hasCoordinates(row) ? [row.latitude, row.longitude] : null,
    status, availableCount, stockChangedAt, appliedAt]);
}

export function stockMatches(row: Station, filter: string) {
  const count = available(row.inventory);
  if (filter === "empty") return count === 0;
  if (filter === "unknown") return count === null;
  if (filter === "stock") return count !== null && count > 0;
  return !filter || row.inventory.status === filter;
}

export function inventoryMap(rows: Station[]) {
  let known = 0, empty = 0, total = 0;
  const points: MapPoint[] = [];
  for (const row of rows) {
    const count = available(row.inventory);
    if (count !== null) {
      known++;
      total += count;
      if (count === 0) empty++;
    }
    if (!hasCoordinates(row)) continue;
    const tone = row.status !== "OPERATING" ? "inactive" :
      count === null ? "unknown" : count === 0 ? "empty" : "stock";
    points.push({ id: row.stationId, latitude: row.latitude, longitude: row.longitude, tone, count });
  }
  return { points, known, empty, unknown: rows.length - known, total: known ? total : null };
}
