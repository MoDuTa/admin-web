"use client";

import { createContext, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { home, type Profile } from "@/lib/admin/access";
import { RequestError, submit, watchSession } from "@/lib/admin/client";
import { ReportSessionProblem, SessionProblem } from "./SessionProblem";

// ACC-20 invalidates the old session before its replacement cookie arrives.
export const PauseSessionChecks = createContext<(() => () => void) | null>(null);

// Keep form edits during a normal tab switch. Hide them synchronously before
// the browser snapshots a page, then verify the HttpOnly session on return.
export function SessionBoundary({ profile, children }: { profile: Profile; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<"forbidden" | "unavailable" | null>(null);
  const [serverForbidden, reportServerProblem] = useState<boolean>();
  const [leaving, setLeaving] = useState(false);
  const checks = useRef<{ paused: boolean; pending?: AbortController; verify?: () => Promise<void> }>({ paused: false });
  const pause = useCallback(() => {
    const state = checks.current;
    state.paused = true;
    state.pending?.abort();
    state.pending = undefined;
    return () => {
      state.paused = false;
      void state.verify?.();
    };
  }, []);

  useEffect(() => {
    if (serverForbidden !== undefined) return;
    let stopped = false;
    let frozen = false;
    let interval: number | undefined;
    const state = checks.current;
    function schedule() {
      clearInterval(interval);
      if (!stopped && !document.hidden && !frozen && !state.paused) {
        interval = window.setInterval(verify, 60_000);
      }
    }
    function verified(event: Event) {
      if ((event as CustomEvent).detail === profile.context) schedule();
    }
    function cover() {
      clearInterval(interval);
      state.pending?.abort();
      state.pending = undefined;
      if (content.current) content.current.hidden = true;
    }
    function leave() {
      // Drop only this session's outstanding business checks, even if its panel was closed.
      try {
        for (const key of Object.keys(sessionStorage)) {
          if (key.startsWith("tenant-reservation:" + profile.context + ":") ||
              key.startsWith("mileage:" + profile.context + ":")) sessionStorage.removeItem(key);
        }
      } catch { /* Storage may be unavailable. */ }
      stopped = true;
      cover();
      setLeaving(true);
    }
    function changed() {
      if (stopped) return;
      leave();
      window.location.replace("/login?notice=expired");
    }
    async function verify() {
      if (stopped || frozen || document.hidden || state.paused || state.pending) return;
      if (profile.expiresAt <= Date.now()) return changed();
      const controller = state.pending = new AbortController();
      try {
        const next = await submit<Profile>("session", { context: profile.context }, controller.signal);
        if (controller.signal.aborted || stopped) return;
        if (next.context !== profile.context || next.roleCode !== profile.roleCode ||
            next.tenantId !== profile.tenantId || next.expiresAt !== profile.expiresAt ||
            !(next.sessionType === "NORMAL" || next.sessionType === "FIRST_CHANGE_RESTRICTED" ||
              (next.sessionType === "READY_CHECK_PENDING" && next.roleCode === "TENANT_MASTER"))) {
          throw new Error("Unexpected session profile");
        }
        if (next.sessionType !== profile.sessionType) {
          leave();
          window.location.replace(home(next));
          return;
        }
        setProblem(null);
        if (content.current) content.current.hidden = false;
      } catch (e) {
        if (controller.signal.aborted || stopped) return;
        // The client has already started the login redirect in these cases.
        if (e instanceof RequestError && (e.status === 401 || e.code === "ADMIN_CONTEXT")) return leave();
        if (content.current) content.current.hidden = true;
        setProblem(e instanceof RequestError && e.status === 403 && e.code === "GWY_FORBIDDEN"
          ? "forbidden" : "unavailable");
      } finally {
        if (state.pending === controller) {
          state.pending = undefined;
          schedule();
        }
      }
    }
    function visibility() {
      if (document.hidden) return cover();
      if (content.current) content.current.hidden = true;
      void verify();
    }
    function freeze() {
      frozen = true;
      cover();
    }
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      frozen = false;
      visibility();
    }
    state.verify = verify;
    const timer = window.setTimeout(() => {
      if (!state.paused) changed();
    }, profile.expiresAt - Date.now() + 10);
    // Server rendering already verified this session on first entry.
    schedule();
    const channel = watchSession(profile.context, changed);
    window.addEventListener("moduta-verified", verified);
    window.addEventListener("moduta-leaving", leave);
    window.addEventListener("pagehide", freeze);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stopped = true;
      state.verify = undefined;
      state.pending?.abort();
      state.pending = undefined;
      channel?.close();
      clearInterval(interval);
      clearTimeout(timer);
      window.removeEventListener("moduta-verified", verified);
      window.removeEventListener("moduta-leaving", leave);
      window.removeEventListener("pagehide", freeze);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [profile, serverForbidden]);

  if (leaving) return <p role="status">로그인 정보를 정리하고 있습니다.</p>;
  if (serverForbidden !== undefined) return <SessionProblem forbidden={serverForbidden} />;
  if (problem) return <SessionProblem forbidden={problem === "forbidden"} retryAction={async () => checks.current.verify?.()} />;
  return <div ref={content}>
    <ReportSessionProblem.Provider value={reportServerProblem}>
      <PauseSessionChecks.Provider value={pause}>{children}</PauseSessionChecks.Provider>
    </ReportSessionProblem.Provider>
  </div>;
}
