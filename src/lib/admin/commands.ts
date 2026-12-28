import { object, validTenant, type Profile, type Role } from "./access";
import { forbidden, invalid, type RequestSpec } from "./gateway";

export type Command = {
  roles: readonly Role[];
  method: RequestSpec["method"];
  path: string;
  region?: "own" | "select";
  query?: readonly string[];
  fields?: readonly string[];
  idempotent?: boolean;
  validate?: (input: Params) => boolean;
};
export type Params = {
  params?: Record<string, string>;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: Record<string, unknown>;
  tenantId?: string;
  key?: string;
};
export const uuid7 = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function tenantSafe(value: unknown, id: string): boolean {
  if (Array.isArray(value)) return value.every(entry => tenantSafe(entry, id));
  if (!object(value)) return true;
  return Object.entries(value).every(([key, item]) => {
    if (/tenantId$/i.test(key)) return item === id;
    if (typeof item === "string" && /^(?:stationId|returnStationId|siteStationId|lockedStationId|bikeRef|bikeNo|beaconId)$/.test(key)
        && /^\d{3}-/.test(item)) return item.startsWith(id + "-");
    return tenantSafe(item, id);
  });
}

export function requestFor(command: Command | undefined, profile: Profile, input: Record<string, unknown>): RequestSpec {
  if (!command || profile.sessionType !== "NORMAL" || !command.roles.includes(profile.roleCode)) forbidden();

  const { params = {}, query = {}, body, key } = input;
  if (!object(params) || !object(query)) invalid();
  if (Object.keys(input).some(name => !["command", "context", "params", "query", "body", "key", "tenantId"].includes(name))) invalid();
  const placeholders = command.path.split("/").filter(part => part.startsWith(":")).map(part => part.slice(1));
  if (Object.keys(params).some(name => !placeholders.includes(name))) invalid();
  const tenantId = command.region === "own" ? profile.tenantId : command.region === "select" ? input.tenantId : undefined;
  if (command.region && !validTenant(tenantId)) invalid();
  if (input.tenantId !== undefined && input.tenantId !== tenantId) forbidden();
  const filterTenant = command.path.includes(":tenantId") ? params.tenantId :
    command.query?.includes("tenantId") && query.tenantId !== "" ? query.tenantId : undefined;
  if (filterTenant !== undefined && !validTenant(filterTenant)) invalid();
  const scope = profile.tenantId ?? tenantId ?? filterTenant;
  if (validTenant(scope) && !tenantSafe(input, scope)) forbidden();
  if (validTenant(scope) && object(body)) {
    for (const key of ["returnStationId", "siteStationId"]) {
      const station = body[key];
      if (station !== undefined && (typeof station !== "string" || !station.startsWith(scope + "-") ||
          !uuid7.test(station.slice(4)))) invalid();
    }
  }
  const path = command.path.replace(/:([a-zA-Z0-9_]+)/g, (_, name) => {
    const value = params[name];
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) invalid();
    if (["accountId", "driverId", "requestId"].includes(name) && !uuid7.test(value)) invalid();
    return value;
  });
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (!command.query?.includes(name)) invalid();
    if (value == null || value === "") continue;
    if (!["number", "string", "boolean"].includes(typeof value)) invalid();
    search.set(name, String(value));
  }
  if (command.fields ? !object(body) || Object.keys(body).some(k => !command.fields?.includes(k)) : body !== undefined) invalid();
  if (command.idempotent && (typeof key !== "string" || !uuid7.test(key))) invalid();
  if (!command.idempotent && key !== undefined) invalid();
  if (command.validate && !command.validate(input as Params)) invalid();
  return { method: command.method, path: path + (search.size ? "?" + search : ""), body,
    tenantId: typeof tenantId === "string" ? tenantId : undefined,
    ...(validTenant(filterTenant) && { filterTenant }),
    key: command.idempotent ? String(key) : undefined };
}
