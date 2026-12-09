import { storageMessage } from "./mock-storage";

export type Vehicle = Readonly<{ id: string; name: string; capacity: number }>;

/** Shared by vehicle management, assignment choices, and load validation. */
export const fleet: readonly Vehicle[] = [
  { id: "VEH-SD01", name: "성동 01호", capacity: 8 },
  { id: "VEH-SD02", name: "성동 02호", capacity: 10 },
  { id: "VEH-SD03", name: "성동 03호", capacity: 8 },
  { id: "VEH-SD04", name: "성동 04호", capacity: 6 },
  { id: "VEH-SD05", name: "성동 05호", capacity: 8 },
];

const vehicleRowIds = ["290:13687", "290:13695", "290:13702", "290:13709", "290:13716"];
export const fleetWorkspaceKey = "moduta.workspace.v2";

/** Read saved vehicle edits without importing the workspace store (no cycle).
 *  Consumers rendering choices may use fleet as a fallback; writes must surface
 *  a failure instead of validating against a potentially stale capacity. */
export function readFleet(): Vehicle[] {
  if (typeof window === "undefined") return [...fleet];
  try {
    const saved = JSON.parse(localStorage.getItem(fleetWorkspaceKey) ?? localStorage.getItem("moduta.workspace.v1") ?? "null");
    const rows: { id: string; cells: { text: string }[] }[] | undefined = saved?.rows?.["290:13674"];
    if (!rows) return [...fleet];
    if (!Array.isArray(rows)) throw new Error(storageMessage);
    const readVehicleRow = (row: { id: string; cells: { text: string }[] }, id: string): Vehicle => {
      const name = row.cells?.[0]?.text?.trim();
      const capacityText = row.cells?.[2]?.text?.trim().replace(/\s*대$/, "").trim() ?? "";
      if (!name || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(capacityText)) throw new Error(storageMessage);
      const capacity = Number(capacityText.replaceAll(",", ""));
      if (!Number.isSafeInteger(capacity) || capacity <= 0) throw new Error(storageMessage);
      return { id, name, capacity };
    };
    const current = fleet.map((vehicle, index) => {
      const row = rows.find(row => row.id === vehicle.id || row.id === vehicleRowIds[index]);
      if (!row) return vehicle;
      return readVehicleRow(row, vehicle.id);
    });
    for (const row of rows) {
      if (vehicleRowIds.includes(row.id) || fleet.some(vehicle => vehicle.id === row.id)) continue;
      if (typeof row.id !== "string" || !row.id || current.some(vehicle => vehicle.id === row.id)) throw new Error(storageMessage);
      current.push(readVehicleRow(row, row.id));
    }
    return current;
  } catch { throw new Error(storageMessage); }
}

export function vehicleLabel(vehicle: Vehicle): string {
  return `${vehicle.name} · 용량 ${vehicle.capacity}대`;
}

export function findVehicle(id: string, vehicles: readonly Vehicle[] = fleet): Vehicle | undefined {
  return vehicles.find(vehicle => vehicle.id === id);
}

/** Compatibility for stored assignments from before vehicle IDs were introduced. */
export function resolveLegacyVehicle(input: string, vehicles: readonly Vehicle[] = fleet): Vehicle | undefined {
  const value = input.trim();
  return findVehicle(value, vehicles) ?? vehicles.find(vehicle => vehicle.name === value)
    ?? vehicles.find(vehicle => vehicle.name === value.replace(/ · 용량 \d+대$/, ""));
}
