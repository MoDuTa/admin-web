import { NextRequest, NextResponse } from "next/server";
import { object } from "@/lib/admin/access";
import { ApiError, forbidden, invalid, localMode } from "@/lib/admin/gateway";
import { requestFor } from "@/lib/admin/commands";
import { registry } from "@/lib/admin/registry";
import { authorized, change, checkReady, localProfile, login, logout, sessionProfile } from "@/lib/admin/session";
import { cookieName, sessionContext, sessionId } from "@/lib/admin/session-cookie";
import { logoutTicket, readLogoutTicket, recoverySeconds } from "@/lib/admin/session-store";

export const runtime = "nodejs";

const maxBytes = 1024 * 1024;

async function readInput(req: NextRequest): Promise<unknown> {
  if (Number(req.headers.get("content-length")) > maxBytes) throw new ApiError(413, "ADMIN_SIZE");
  const reader = req.body?.getReader();
  if (!reader) invalid();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new ApiError(413, "ADMIN_SIZE");
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    invalid();
  } finally {
    reader.releaseLock();
  }
}

function cookieOptions() {
  return { path: "/", httpOnly: true, sameSite: "strict" as const,
    secure: process.env.ADMIN_WEB_ORIGIN?.startsWith("https:") ?? true };
}

const logoutPath = "/internal/admin/logout";
const successorCookie = (id: string) => "moduta-admin-link-" + sessionContext(id);

function expire(response: NextResponse, id: string) {
  if (!id) return;
  response.cookies.set(cookieName(id), "", { ...cookieOptions(), maxAge: 0 });
  response.cookies.set(successorCookie(id), "", { ...cookieOptions(), path: logoutPath, maxAge: 0 });
}

type Params = { params: Promise<{ action: string }> };

// Server Components cannot expire cookies. Check again after the redirect:
// the browser might already have logged in as a different administrator.
export async function GET(req: NextRequest, { params }: Params) {
  if ((await params).action !== "expired") return new NextResponse(null, { status: 405 });
  const reason = req.nextUrl.searchParams.get("reason") === "auth" ? "auth" : "expired";
  const response = new NextResponse(null, { status: 303,
    headers: { Location: "/login?notice=" + reason, "Cache-Control": "private, no-store" } });
  const id = sessionId(req.cookies);
  try {
    if (id && !await localProfile(id)) expire(response, id);
  } catch { /* Never delete a cookie if the store cannot be checked. */ }
  return response;
}

export async function POST(req: NextRequest, { params }: Params) {
  const { action } = await params;
  const id = sessionId(req.cookies);
  const origin = process.env.ADMIN_WEB_ORIGIN ?? "";
  const reply = (body: object, status = 200, handle?: string) => {
    const response = NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
    if (handle !== undefined) {
      expire(response, id);
      if (handle) response.cookies.set(cookieName(handle), handle, cookieOptions());
    }
    return response;
  };

  try {
    if (!localMode() && (!origin.startsWith("https://") || URL.parse(origin)?.origin !== origin))
      throw new ApiError(503, "ADMIN_CONFIG");
    if (req.headers.get("origin") !== origin || req.headers.get("x-admin-web") !== "1" ||
        req.headers.get("content-type")?.split(";")[0] !== "application/json") forbidden();
    const input = await readInput(req);
    if (!object(input)) invalid();

    if (action === "login") {
      const result = await login(id, input, req.headers.get("cloudfront-viewer-address") ?? undefined);
      const response = reply(result.profile, 200, result.id);
      // Concurrent logins without browser locks can leave ambiguous cookies.
      if (req.cookies.has("moduta-admin"))
        response.cookies.set("moduta-admin", "", { ...cookieOptions(), maxAge: 0 });
      for (const item of req.cookies.getAll()) {
        if (item.name === cookieName(item.value)) expire(response, item.value);
      }
      return response;
    }
    if (action === "logout") {
      const retry = input.retry === true;
      const options = { ...cookieOptions(), path: logoutPath };
      // A tab selects its own sealed recovery ticket. The selector itself has
      // no authority, and the authenticated context must match it exactly.
      const context = retry ? input.retryContext : input.context;
      if (typeof context !== "string" || !/^[a-f0-9]{32}$/.test(context)) throw new ApiError(409, "ADMIN_CONTEXT");
      const pendingCookie = "moduta-admin-logout-" + context;
      const target = retry ? readLogoutTicket("recovery", req.cookies.get(pendingCookie)?.value ?? "")
        : { id, context };
      if (target.context !== context) throw new ApiError(409, "ADMIN_CONTEXT");

      const finish = (body: object, status: number) => {
        const response = reply(body, status);
        if (retry) response.cookies.set(pendingCookie, "", { ...options, maxAge: 0 });
        else expire(response, target.id);
        return response;
      };
      try {
        await logout(target.id, target.context);
      } catch (e) {
        if (e instanceof ApiError && e.code === "ADMIN_CONTEXT") throw e;
        if (target.id && e instanceof ApiError && ["ADMIN_SESSION_STORE", "ADMIN_SESSION_CONFIG"].includes(e.code)) {
          // No Redis comparison was possible. Never adopt the identity of
          // the new cookie when an older tab initiated this request.
          let expires = Date.now() + recoverySeconds * 1000;
          if (!retry && sessionContext(target.id) !== context) {
            // Only ACC-20 may bind the previous tab to a successor cookie.
            // A fresh independent login never receives this proof.
            const proof = req.cookies.get(successorCookie(target.id));
            if (!proof) throw new ApiError(409, "ADMIN_CONTEXT");
            const link = readLogoutTicket("successor", proof.value);
            if (link.id !== target.id || link.context !== context) throw new ApiError(409, "ADMIN_CONTEXT");
            expires = Math.min(expires, link.expires);
          }
          const response = reply({ code: "ADMIN_LOGOUT_PENDING", message: "저장소 연결 후 로그아웃을 다시 시도해 주세요." }, 503);
          if (!retry) {
            const ticket = logoutTicket("recovery", target.id, context, expires);
            expire(response, target.id);
            response.cookies.set(pendingCookie, ticket, {
              ...options, maxAge: Math.ceil((expires - Date.now()) / 1000),
            });
          }
          return response;
        }
        return finish({ code: "ADMIN_LOGOUT_UNCONFIRMED", message: "기기 로그아웃 완료, 서버 종료 미확인" }, 502);
      }
      return finish({ signedOut: true }, 200);
    }
    if (action === "password") {
      const result = await change(id, input);
      if (!result) return reply({ loginRequired: true }, 200, "");
      const response = reply(result.profile, 200, result.id);
      const link = logoutTicket("successor", result.id, sessionContext(id), result.previousUntil);
      response.cookies.set(successorCookie(result.id), link, {
        ...cookieOptions(), path: logoutPath, maxAge: Math.ceil((result.previousUntil - Date.now()) / 1000),
      });
      return response;
    }
    if (action === "session") return reply(await sessionProfile(id, input.context));
    if (action === "ready") {
      if (Object.keys(input).some(name => name !== "context")) invalid();
      return reply(await checkReady(id, input.context));
    }
    if (action !== "run") invalid();
    const profile = await localProfile(id);
    if (!profile) throw new ApiError(401, "ADMIN_EXPIRED");
    if (typeof input.command !== "string" || !Object.hasOwn(registry, input.command)) forbidden();
    const verified = await sessionProfile(id, input.context);
    const spec = requestFor(registry[input.command], verified, input);
    return reply(await authorized(id, input.context, spec));
  } catch (error) {
    const e = error instanceof ApiError ? error : new ApiError(500, "ADMIN_ERROR");
    const result = reply({ code: e.code, message: e.message, requestId: e.requestId, retryAfter: e.retryAfter }, e.status);
    if (e.status === 401 && ["ADMIN_EXPIRED", "GWY_SESSION_ENDED", "GWY_AUTH_REQUIRED"].includes(e.code) && action !== "login") expire(result, id);
    if (e.retryAfter) result.headers.set("Retry-After", String(e.retryAfter));
    return result;
  }
}
