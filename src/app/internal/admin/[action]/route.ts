import { NextRequest, NextResponse } from "next/server";
import { object } from "@/lib/admin/access";
import { ApiError, forbidden, invalid, localMode } from "@/lib/admin/gateway";
import { requestFor } from "@/lib/admin/commands";
import { registry } from "@/lib/admin/registry";
import { authorized, change, checkReady, cookie, current, login, logout, retryLogout, sessionProfile } from "@/lib/admin/session";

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

export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  const id = req.cookies.get(cookie)?.value ?? "";
  const origin = process.env.ADMIN_WEB_ORIGIN ?? "";
  const reply = (body: object, status = 200, handle?: string) => {
    const response = NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
    if (handle !== undefined) {
      response.cookies.set(cookie, handle, {
        path: "/", httpOnly: true, sameSite: "strict", secure: origin.startsWith("https:"),
        ...(handle ? {} : { maxAge: 0 }),
      });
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
      return reply(result.profile, 200, result.id);
    }
    if (action === "logout") {
      // A retry must never clear the cookie of a later, unrelated login.
      const retry = input.retry === true;
      const pendingCookie = cookie + "-logout";
      const target = retry ? req.cookies.get(pendingCookie)?.value ?? "" : id;
      const finish = (body: object, status: number, pending = false) => {
        const response = reply(body, status, retry ? undefined : "");
        if (pending || retry) {
          response.cookies.set(pendingCookie, pending ? target : "", {
            path: "/internal/admin/logout", httpOnly: true, sameSite: "strict", secure: origin.startsWith("https:"),
            ...(pending ? {} : { maxAge: 0 }),
          });
        }
        return response;
      };
      try {
        if (retry) await retryLogout(target);
        else await logout(target, input.context);
      } catch (e) {
        if (e instanceof ApiError && e.code === "ADMIN_CONTEXT") throw e;
        if (target && e instanceof ApiError && ["ADMIN_SESSION_STORE", "ADMIN_SESSION_CONFIG"].includes(e.code))
          return finish({ code: "ADMIN_LOGOUT_PENDING", message: "저장소 연결 후 로그아웃을 다시 시도해 주세요." }, 503, true);
        return finish({ code: "ADMIN_LOGOUT_UNCONFIRMED", message: "서버 로그아웃을 확인할 수 없습니다." }, 502);
      }
      return finish({ signedOut: true }, 200);
    }
    if (action === "password") {
      const result = await change(id, input);
      return result ? reply(result.profile, 200, result.id) : reply({ loginRequired: true }, 200, "");
    }
    if (action === "session") return reply(await sessionProfile(id, input.context));
    if (action === "ready") {
      if (Object.keys(input).some(name => name !== "context")) invalid();
      return reply(await checkReady(id, input.context));
    }
    if (action !== "run") invalid();
    const profile = await current(id);
    if (!profile) throw new ApiError(401, "ADMIN_EXPIRED");
    if (typeof input.command !== "string" || !Object.hasOwn(registry, input.command)) forbidden();
    const spec = requestFor(registry[input.command], profile, input);
    return reply(await authorized(id, input.context, spec));
  } catch (error) {
    const e = error instanceof ApiError ? error : new ApiError(500, "ADMIN_ERROR");
    const result = reply({ code: e.code, message: e.message, requestId: e.requestId, retryAfter: e.retryAfter }, e.status);
    if (e.retryAfter) result.headers.set("Retry-After", String(e.retryAfter));
    return result;
  }
}
