import { home, type Profile } from "./access";
import type { Params } from "./commands";
import type { Payload } from "./gateway";

export class RequestError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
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
  const response = await fetch("/internal/admin/" + action, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Web": "1" },
    body: JSON.stringify(input), signal, cache: "no-store", redirect: "error",
  }).catch(() => { throw new RequestError("연결이 끊겼습니다. 다시 제출하기 전에 처리 결과를 확인해 주세요.", "NETWORK", 0); });
  const result = await response.json().catch(() => null);
  if (signal?.aborted) throw new RequestError("요청이 취소됐습니다.", "ABORTED", 0);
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
    throw new RequestError(message + retry + ref, result?.code, response.status);
  }
  if (action === "ready" && (response.status !== 200 || result.ready !== true || result.code))
    throw new RequestError("준비 상태 응답을 확인할 수 없습니다.", "ADMIN_RESPONSE", response.status);
  return result as T;
}

export function call<T = unknown>(profile: Profile, command: string, args: Params = {}, signal?: AbortSignal) {
  return submit<Payload & { data: T; httpStatus: number }>("run", { ...args, command, context: profile.context }, signal)
    .then(result => {
      window.dispatchEvent(new CustomEvent("moduta-verified", { detail: profile.context }));
      return result;
    });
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

export async function signOut(profile: Profile) {
  window.dispatchEvent(new Event("moduta-leaving"));
  let destination = "/login";
  try {
    await submit("logout", { context: profile.context });
  } catch (error) {
    destination = error instanceof RequestError && error.code === "ADMIN_LOGOUT_PENDING"
      ? "/login?notice=retry-logout#" + profile.context : error instanceof RequestError && error.code === "ADMIN_LOGOUT_UNCONFIRMED"
        ? "/login?notice=local-only" : "/login?notice=unconfirmed";
  }
  notifyTabs("logout", profile.context);
  window.location.replace(destination);
}

export function enter(profile: Profile | null) {
  window.dispatchEvent(new Event("moduta-leaving"));
  notifyTabs("login", profile?.context);
  window.location.replace(profile ? home(profile) : "/login?notice=changed");
}
