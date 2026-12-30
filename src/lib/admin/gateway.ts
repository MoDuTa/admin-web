import { validReservationTime } from "./tenant-reservations";
import { regionMessage } from "./region";
import { object, validTenant } from "./access";

export const GATEWAY_TIMEOUT_MS = 15_000;

const messages: Record<string, string> = {
  ACC_LOGIN_FAILED: "관리자 ID 또는 비밀번호를 확인해 주세요.",
  ACC_ACCOUNT_STOPPED: "사용이 중지된 계정입니다. 상위 관리자에게 문의해 주세요.",
  ACC_TEMP_PASSWORD_EXPIRED: "임시 비밀번호가 만료됐습니다. 상위 관리자에게 재발급을 요청해 주세요.",
  ACC_TENANT_TERMINATED: "운영이 종료된 지자체입니다.",
  ACC_PASSWORD_MISMATCH: "현재 비밀번호를 확인해 주세요.",
  ACC_PASSWORD_SAME: "현재 비밀번호 및 로그인 ID와 다른 비밀번호를 입력해 주세요.",
  ACC_CREDENTIAL_CHANGED: "계정 정보가 변경됐습니다. 다시 로그인해 주세요.",
  ACC_SESSION_NOT_ISSUED: "세션 발급을 확인할 수 없습니다. 다시 로그인해 주세요.",
  GWY_AUTH_REQUIRED: "로그인 인증을 확인할 수 없습니다. 다시 로그인해 주세요.",
  GWY_SESSION_ENDED: "다른 기기에서 로그인했거나 세션이 종료됐습니다. 다시 로그인해 주세요.",
  GWY_FORBIDDEN: "접근 권한이 없습니다.",
  GWY_SESSION_CHECK_UNAVAILABLE: "로그인 상태를 확인할 수 없습니다. 잠시 후 다시 확인해 주세요.",
  GWY_LIMIT_UNAVAILABLE: "로그인 요청 한도를 확인할 수 없습니다. 운영 담당자에게 문의해 주세요.",
  GWY_READY_CHECK_PENDING: "지자체 준비 확인을 기다리고 있습니다.",
  GWY_TENANT_MISMATCH: "요청한 지자체와 업무 대상이 일치하지 않습니다.",
  GWY_ROUTE_NOT_FOUND: "요청한 업무 경로를 찾을 수 없습니다. 운영 담당자에게 문의해 주세요.",
  GWY_UPSTREAM_UNAVAILABLE: "일시적으로 업무 서비스에 연결할 수 없습니다. 잠시 후 다시 확인해 주세요.",
  GWY_UPSTREAM_TIMEOUT: "업무 서비스 응답이 지연되고 있습니다. 다시 제출하기 전에 처리 결과를 확인해 주세요.",
  ADMIN_SESSION_CONFIG: "공유 세션 저장소의 연결 설정을 확인해 주세요.",
  ADMIN_SESSION_STORE: "세션 저장소 연결을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  ADMIN_CONFIG: "Gateway 연결 설정을 확인해 주세요.",
  ADMIN_VIEWER_ADDRESS: "로그인 요청의 접속 주소를 확인할 수 없습니다. 운영 담당자에게 문의해 주세요.",
  ADMIN_RESPONSE: "서버 응답을 확인할 수 없습니다. 처리 결과를 다시 조회해 주세요.",
  ADMIN_NETWORK: "Gateway와 연결할 수 없습니다. 잠시 후 다시 확인해 주세요.",
  ADMIN_TIMEOUT: "응답 시간이 초과됐습니다. 다시 제출하기 전에 처리 결과를 확인해 주세요.",
  ADMIN_EXPIRED: "로그인 시간이 만료됐습니다. 다시 로그인해 주세요.",
  ADMIN_STAFF_WAIT: "마지막 제출에서 60초가 지난 후 다시 확인해 주세요.",
  ADMIN_STAFF_CHANGED: "처리 상태가 달라졌습니다. 요청을 종료하지 않았습니다. 결과를 다시 확인해 주세요.",
  ADMIN_STAFF_ENDED: "이미 종료한 요청입니다. 창을 닫고 최신 계정 정보를 확인해 주세요.",
  ADMIN_STAFF_PENDING: "미확인 요청이 있습니다. 처리 결과를 먼저 확인해 주세요.",
  ADMIN_STAFF_INPUT: "처음 제출한 내용과 다릅니다. 기존 입력을 확인해 주세요.",
  ADMIN_STAFF_LOGIN: "요청 내역을 확인하려면 다시 로그인해 주세요.",
  ADMIN_CONTEXT: "로그인 정보가 변경됐습니다. 다시 접속해 주세요.",
};

function paymentError(code: string, status: number) {
  switch (code) {
    case "PAY_PERIOD_INVALID": return "시작일과 종료일을 포함해 조회 기간을 12개월 이내로 설정해 주세요.";
    case "PAY_INVALID_INPUT": return "거래 내역의 조회 조건을 확인해 주세요.";
    case "PAY_CURSOR_INVALID": return "거래 내역의 페이지 정보가 유효하지 않습니다. 첫 페이지부터 다시 조회해 주세요.";
    case "PAY_SERVICE_UNAVAILABLE":
      return status === 503 ? "결제 서비스를 일시적으로 이용할 수 없습니다. 잠시 후 다시 시도해 주세요." : undefined;
  }
}

const mileageErrors: Record<string, string> = {
  MIL_PERIOD_INVALID: "같은 회계연도 안에서 시작 연월과 종료 연월을 확인해 주세요.",
  MIL_RULE_RANGE_INVALID: "지급 기준과 한도 순서 및 허용 범위를 확인해 주세요.",
  MIL_RULE_CHANGED: "다른 관리자가 지급 기준을 먼저 변경했습니다. 최신 기준과 이력을 확인해 주세요.",
  MIL_BUDGET_AMOUNT_INVALID: "금액은 0 이상의 정수로 입력해 주세요.",
  MIL_TARGET_MONTH_INVALID: "한국 시간 기준 당월만 조정할 수 있습니다. 현재 월을 다시 조회해 주세요.",
  MIL_FISCAL_YEAR_INVALID: "올해 또는 이후 회계연도의 총예산만 등록·변경할 수 있습니다.",
  MIL_TENANT_ENDED: "운영이 종료된 지자체의 예산은 조정할 수 없습니다.",
  MIL_BUDGET_BELOW_PAID: "이미 지급한 금액보다 적게 배정할 수 없습니다. 최신 지급 총액을 확인해 주세요.",
  MIL_BUDGET_NOT_READY: "지자체 정보나 월 배정이 아직 준비되지 않았습니다. 잠시 후 다시 조회해 주세요.",
  MIL_UNALLOCATED_EXCEEDED: "미배정 남은 예산이 부족합니다. 최신 잔액을 다시 조회해 주세요.",
  MIL_BUDGET_CHANGED: "다른 관리자가 예산을 먼저 변경했습니다. 변경 전후 금액을 다시 확인해 주세요.",
};

function mileageError(code: string, read: boolean) {
  if (code === "MIL_INVALID_REQUEST") return read ? "마일리지 조회 조건을 확인해 주세요." : "저장할 입력값을 확인해 주세요.";
  if (code === "MIL_FORBIDDEN") return read ? "마일리지 조회 권한이 없습니다." : "마일리지 변경 권한이 없습니다.";
  return Object.hasOwn(mileageErrors, code) ? mileageErrors[code] : undefined;
}

const reservationErrors: Record<string, string> = {
  TNT_DOCUMENT_REQUIRED: "공문 문서번호와 접수일을 입력해 주세요.",
  TNT_CONFIRM_TEXT_MISMATCH: "확인 문구에 대상 지자체 번호를 정확히 입력해 주세요.",
  TNT_EFFECTIVE_AT_TOO_EARLY: "적용 시각이 너무 이릅니다. 시각을 다시 지정해 주세요.",
  TNT_RESERVATION_CONFLICT: "유효한 예약이 이미 있거나 대상 예약이 변경됐습니다.",
  TNT_RESERVATION_ALREADY_DUE: "적용 예정 시각이 지났습니다. 최신 운영 상태를 확인해 주세요.",
  TNT_VERSION_CONFLICT: "다른 관리자가 먼저 변경했거나 지자체 정보가 갱신됐습니다.",
  TNT_STATUS_NOT_ALLOWED: "현재 운영 상태에서는 이 작업을 할 수 없습니다.",
  TNT_TENANT_SCOPE_DENIED: "소속 지자체의 운영 정보만 확인할 수 있습니다.",
  TNT_FORBIDDEN: "이 지자체의 예약을 변경할 권한이 없습니다.",
};

function tenantReadError(code: string, history: boolean) {
  if (code === "TNT_INVALID_INPUT") return history
    ? "작업 이력 조회 조건을 확인하고 첫 페이지부터 다시 조회해 주세요."
    : "조회할 지자체 번호를 확인하고 최신 정보를 다시 조회해 주세요.";
  if (code === "TNT_TENANT_SCOPE_DENIED") return "소속 지자체의 운영 정보만 조회할 수 있습니다.";
  if (code === "TNT_FORBIDDEN") return "이 지자체의 운영 정보를 조회할 권한이 없습니다.";
  if (code === "TNT_TENANT_NOT_FOUND") return "지자체를 찾을 수 없습니다. 대상을 확인하고 다시 조회해 주세요.";
}

function reservationError(code: string, path: string) {
  if (code !== "TNT_INVALID_INPUT") return Object.hasOwn(reservationErrors, code) ? reservationErrors[code] : undefined;
  if (path.endsWith("/cancellations")) return "취소할 예약과 취소 사유를 확인해 주세요.";
  if (path.endsWith("/replacements")) return "교체할 예약과 새 적용 시각, 교체 사유를 확인해 주세요.";
  return "예약 사유와 적용 시각 등 입력 내용을 확인해 주세요.";
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, detail?: string,
              readonly requestId?: string, readonly retryAfter?: number, readonly earliestEffectiveAt?: string) {
    super(messages[code] ?? detail ?? ({
      400: "입력값을 확인해 주세요.", 401: "다시 로그인해 주세요.",
      403: "이 작업을 수행할 권한이 없습니다.", 404: "대상을 찾을 수 없습니다.",
      409: "상태가 변경됐습니다. 다시 조회해 주세요.", 429: "요청이 많습니다. 잠시 후 다시 시도해 주세요.",
    } as Record<number, string>)[status] ?? "요청을 처리할 수 없습니다. 처리 결과를 확인해 주세요.");
  }
}

export function invalid(): never { throw new ApiError(400, "ADMIN_INVALID"); }
export function malformed(): never { throw new ApiError(502, "ADMIN_RESPONSE"); }
export function forbidden(): never { throw new ApiError(403, "ADMIN_FORBIDDEN"); }

export type RequestSpec = {
  path: string;
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  tenantId?: string;
  // A central lookup may be filtered by tenant without a routing header.
  filterTenant?: string;
  key?: string;
  viewer?: string;
};
export type Payload = { httpStatus: number; data: unknown; page?: { nextCursor?: string | null; size?: number }; [k: string]: unknown };

function loopbackOrigin(value: string | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.origin === value && /^https?:$/.test(url.protocol) && url.port !== "0" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch { return false; }
}

// Standalone browser tests also run production builds. An explicit opt-in and
// two loopback origins keep test behavior away from the internal Gateway.
export function localMode(): boolean {
  return typeof window === "undefined" && process.env.ADMIN_WEB_LOCAL_MODE === "true" &&
    loopbackOrigin(process.env.MODUTA_GATEWAY_URL) && loopbackOrigin(process.env.ADMIN_WEB_ORIGIN);
}

function gatewayOrigin() {
  if (typeof window === "undefined") {
    const value = process.env.MODUTA_GATEWAY_URL;
    if (value && localMode()) return value;
    if (process.env.ADMIN_WEB_LOCAL_MODE !== "true" && value === "http://gateway.central:8080") return value;
  }
  throw new ApiError(503, "ADMIN_CONFIG");
}

function validViewerAddress(value: string): boolean {
  const parts = /^(\[[a-fA-F0-9:.]+\]|[a-fA-F0-9:.]+):([1-9]\d{0,4})$/.exec(value);
  if (!parts || Number(parts[2]) > 65535) return false;
  const host = parts[1];
  if (!host.includes(":")) {
    return /^\d+\.\d+\.\d+\.\d+$/.test(host) &&
      host.split(".").every(part => Number(part) <= 255 && String(Number(part)) === part);
  }
  try {
    // The URL parser validates the IPv6 literal, including compressed forms.
    const literal = host.startsWith("[") ? host : "[" + host + "]";
    return new URL("http://" + literal).hostname.startsWith("[");
  } catch { return false; }
}

function loginAddress(viewer?: string) {
  // Enable only behind an edge that replaces the header and blocks direct ingress.
  if (process.env.TRUST_CLOUDFRONT_VIEWER_ADDRESS === "true") {
    if (viewer && validViewerAddress(viewer)) return viewer;
  } else if (localMode()) {
    return "127.0.0.1:3000";
  }
  throw new ApiError(503, "ADMIN_VIEWER_ADDRESS");
}

export async function gateway(spec: RequestSpec, token?: string, timeoutMs = GATEWAY_TIMEOUT_MS): Promise<Payload> {
  const origin = gatewayOrigin();
  const { path, body, method, tenantId, key, viewer } = spec;
  if (!/^\/[a-z0-9_/-]+(?:\?.*)?$/i.test(path) || path.includes("//") || /^\/api(?:[/?]|$)/i.test(path)) invalid();
  const headers = new Headers({ Accept: "application/json" });
  if (token) headers.set("Authorization", "Bearer " + token);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (tenantId !== undefined) {
    if (!validTenant(tenantId)) invalid();
    headers.set("X-Tenant-ID", tenantId);
  }
  if (key) headers.set("Idempotency-Key", key);
  if (path === "/account/logins/admin") {
    headers.set("CloudFront-Viewer-Address", loginAddress(viewer));
  }
  const signal = AbortSignal.timeout(Math.min(GATEWAY_TIMEOUT_MS, timeoutMs));
  try {
    const response = await fetch(origin + "/api" + path, {
      method, headers, body: JSON.stringify(body), signal, cache: "no-store", redirect: "error",
    });
    const raw = await response.text();
    let result: unknown;
    try { result = JSON.parse(raw); } catch { if (response.ok) malformed(); }
    const route = path.split("?")[0];
    const detailRead = method === "GET" && /^\/(?:admin|central)\/tenant\/tenants\/\d{3}$/.test(route);
    const historyRead = method === "GET" && /^\/(?:admin|central)\/tenant\/tenants\/\d{3}\/operation-histories$/.test(route);
    if (!response.ok) {
      const err = object(result) ? result : {};
      const code = typeof err.code === "string" && /^[A-Z0-9_]{2,80}$/.test(err.code) ? err.code : "ADMIN_HTTP";
      const detail = response.status < 500 && typeof err.message === "string" && code !== "ADMIN_HTTP"
        ? err.message.slice(0, 240) : undefined;
      const id = typeof err.requestId === "string" && /^[\w-]{1,80}$/.test(err.requestId) ? err.requestId : undefined;
      const retry = Number(response.headers.get("Retry-After"));
      const regional = regionMessage(response.status, code, !!tenantId && path.startsWith("/central/"));
      const reservation = method === "POST" &&
        /^\/(?:admin|central)\/tenant\/tenants\/\d{3}\/(?:pause|end)-reservations(?:\/|$)/.test(route);
      const earliest = reservation && code === "TNT_EFFECTIVE_AT_TOO_EARLY" && response.status === 409 &&
        object(err.details) && validReservationTime(err.details.earliestEffectiveAt) ? err.details.earliestEffectiveAt : undefined;
      const safeMessage = route.startsWith("/central/mileage/") ? mileageError(code, method === "GET")
        : route.startsWith("/admin/payment/") ? paymentError(code, response.status)
        : detailRead || historyRead ? tenantReadError(code, historyRead)
        : reservation ? reservationError(code, route) : detail;
      throw new ApiError(response.status, code, regional ?? safeMessage, id,
        Number.isSafeInteger(retry) && retry > 0 ? retry : undefined, earliest);
    }
    if (!object(result) || !Object.hasOwn(result, "data") || result.code) malformed();
    if ((detailRead || historyRead) && response.status !== 200) malformed();
    // Use server time for the UI countdown boundary. Only Tenant determines actual application.
    return { ...result, data: result.data, httpStatus: response.status, ...(detailRead && { readAt: Date.now() }) };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw signal.aborted ? new ApiError(504, "ADMIN_TIMEOUT") : new ApiError(502, "ADMIN_NETWORK");
  }
}
