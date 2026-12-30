import { home, recoverySeconds, type Profile } from "./access";
import type { RegionalRequests } from "./region";
import type { Params } from "./commands";
import type { Payload } from "./gateway";

export class RequestError extends Error {
  constructor(message: string, readonly code: string, readonly status: number, readonly earliestEffectiveAt?: string) {
    super(message);
  }
}

const sessionChannel = "moduta-session";

export async function submit<T>(action: string, input: object, signal?: AbortSignal): Promise<T> {
  const send = () => post<T>(action, input, signal);
  // These responses replace the same HttpOnly cookie across all tabs.
  if (action === "login" || action === "password" || action === "logout") {
    let started = false;
    try {
      if (typeof navigator !== "undefined" && navigator.locks) {
        return await navigator.locks.request(sessionChannel, () => {
          started = true;
          return send();
        });
      }
    } catch (error) {
      // A browser may deny the lock. Never replay a request that already ran.
      if (started) throw error;
    }
  }
  return send();
}

async function post<T>(action: string, input: object, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Admin-Web": "1" };
  // Calculate the remaining window after acquiring the Web Lock. Browser and
  // server clocks may differ, so the server bounds this duration independently.
  if (action === "logout" && "logoutUntil" in input && typeof input.logoutUntil === "number") {
    const remaining = input.logoutUntil - Date.now();
    if (remaining <= 0) throw new RequestError("로그아웃 재시도 기한이 지났습니다.", "ADMIN_LOGOUT_INVALID", 409);
    headers["X-Admin-Logout-Remaining-Ms"] = String(remaining);
  }
  const response = await fetch("/internal/admin/" + action, {
    method: "POST", headers,
    body: JSON.stringify(input), signal, cache: "no-store", redirect: "error",
  }).catch(() => { throw new RequestError("연결이 끊겼습니다. 다시 제출하기 전에 처리 결과를 확인해 주세요.", "NETWORK", 0); });
  const result = await response.json().catch(() => null);
  if (signal?.aborted) throw new RequestError("요청이 취소됐습니다.", "ABORTED", 0);
  if (action === "logout" && result === null) {
    throw new RequestError("로그아웃 응답을 받지 못했습니다.", "NETWORK", 0);
  }
  if (!result || !response.ok) {
    const message = result?.message ?? "서버 응답을 확인할 수 없습니다.";
    const retry = result?.retryAfter ? " " + result.retryAfter + "초 뒤에 다시 시도해 주세요." : "";
    const ref = result?.requestId ? " (요청 번호 " + result.requestId + ")" : "";
    if (action !== "login" && action !== "logout" && (response.status === 401 || result?.code === "ADMIN_CONTEXT")) {
      window.dispatchEvent?.(new Event("moduta-leaving"));
      if (response.status === 401 && "context" in input && typeof input.context === "string")
        notifyTabs("logout", input.context);
      window.location.replace(result?.code === "GWY_AUTH_REQUIRED" ? "/login?notice=auth" : "/login?notice=expired");
    }
    throw new RequestError(message + retry + ref, result?.code, response.status, result?.earliestEffectiveAt);
  }
  if (action === "ready" && (response.status !== 200 || result.ready !== true || result.code))
    throw new RequestError("준비 상태 응답을 확인할 수 없습니다.", "ADMIN_RESPONSE", response.status);
  return result as T;
}

type BusinessProfile = Profile & { region?: RegionalRequests };

export async function call<T = unknown>(profile: BusinessProfile, command: string, args: Params = {}, signal?: AbortSignal) {
  const { context, region } = profile;
  const send = (active?: AbortSignal) =>
    submit<Payload & { data: T; httpStatus: number }>("run", { ...args, command, context }, active);
  if (region && region.tenantId !== (args.tenantId ?? profile.tenantId))
    throw new RequestError("조회 중인 지자체와 업무 대상이 다릅니다.", "GWY_TENANT_MISMATCH", 403);
  const result = await (region ? region.run(args.body !== undefined, signal, send) : send(signal));
  window.dispatchEvent(new CustomEvent("moduta-verified", { detail: context }));
  return result;
}

export function requestId() {
  const time = Date.now().toString(16).padStart(12, "0");
  return time.slice(0, 8) + "-" + time.slice(8) + "-7" + crypto.randomUUID().slice(15);
}

function openChannel() {
  try { return new BroadcastChannel(sessionChannel); }
  catch { return undefined; }
}

export function watchSession(context: string, changed: () => void) {
  const channel = openChannel();
  if (channel) channel.onmessage = ({ data }) => {
    if (data?.type === "logout" ? data.context === context : data?.context !== context) changed();
  };
  return channel;
}

function notifyTabs(type: "login" | "logout", context?: string) {
  const channel = openChannel();
  try { channel?.postMessage({ type, context }); }
  catch { /* A restricted browser can still verify its session on return. */ }
  finally { channel?.close(); }
}

const recoveryWindow = recoverySeconds * 1000;
type LogoutTarget = { context: string; logoutUntil: number } | { retry: true; retryContext: string };
export type LogoutRecovery = "network" | "ticket";

// Fragments contain only a public tab context and, for an interrupted request,
// its original deadline. The server must authenticate the matching cookie.
export function logoutTarget(mode: LogoutRecovery, fragment: string): LogoutTarget | undefined {
  if (mode === "ticket") {
    if (/^#[a-f0-9]{32}$/.test(fragment)) return { retry: true, retryContext: fragment.slice(1) };
    return;
  }
  const match = /^#([a-f0-9]{32})\.(\d{1,13})$/.exec(fragment);
  if (!match) return;
  const logoutUntil = Number(match[2]);
  const now = Date.now();
  if (logoutUntil > now && logoutUntil <= now + recoveryWindow) return { context: match[1], logoutUntil };
}

export async function logoutDestination(target: LogoutTarget) {
  const context = "retry" in target ? target.retryContext : target.context;
  const ticket = "/login?notice=retry-logout#" + context;
  try {
    const response = await submit<{ signedOut: boolean }>("logout", target);
    if (response.signedOut === true) return "/login";
  } catch (error) {
    if (error instanceof RequestError && error.code === "ADMIN_LOGOUT_PENDING") return ticket;
    if (!(error instanceof RequestError) || error.status !== 0) return "/login?notice=unconfirmed";
  }
  // A missing response cannot establish that a recovery cookie was issued.
  if ("retry" in target) return ticket;
  return "/login?notice=logout-network#" + context + "." + target.logoutUntil;
}

export async function signOut(profile: Profile) {
  const logoutUntil = Math.min(profile.expiresAt, Date.now() + recoveryWindow);
  window.dispatchEvent(new Event("moduta-leaving"));
  const destination = await logoutDestination({ context: profile.context, logoutUntil });
  notifyTabs("logout", profile.context);
  window.location.replace(destination);
}

export function enter(profile: Profile | null) {
  window.dispatchEvent(new Event("moduta-leaving"));
  notifyTabs("login", profile?.context);
  window.location.replace(profile ? home(profile) : "/login?notice=changed");
}
