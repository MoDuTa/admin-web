"use client";

import { createContext, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Profile } from "@/lib/admin/access";
import { submit, watchSession } from "@/lib/admin/client";

// ACC-20 invalidates the old session before its replacement cookie arrives.
export const PauseSessionChecks = createContext<(() => () => void) | null>(null);

// Keep form edits during a normal tab switch. Hide them synchronously before
// the browser snapshots a page, then verify the HttpOnly session on return.
export function SessionBoundary({ profile, children }: { profile: Profile; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const checks = useRef<{ paused: boolean; pending?: AbortController; verify?: () => void }>({ paused: false });
  const pause = useCallback(() => {
    const state = checks.current;
    state.paused = true;
    state.pending?.abort();
    return () => {
      state.paused = false;
      state.verify?.();
    };
  }, []);

  useEffect(() => {
    let stopped = false;
    const state = checks.current;
    function cover() {
      state.pending?.abort();
      if (content.current) content.current.hidden = true;
    }
    function leave() {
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
      if (stopped) return;
      if (document.hidden) return cover();
      if (state.paused) return;
      if (profile.expiresAt <= Date.now()) return changed();
      state.pending?.abort();
      const controller = state.pending = new AbortController();
      try {
        const next = await submit<Profile>("session", { context: profile.context }, controller.signal);
        if (controller.signal.aborted || stopped) return;
        if (next.context !== profile.context || next.roleCode !== profile.roleCode ||
            next.sessionType !== profile.sessionType || next.tenantId !== profile.tenantId) return changed();
        setError("");
        if (content.current) content.current.hidden = false;
      } catch (e) {
        if (controller.signal.aborted || stopped) return;
        cover();
        setError(e instanceof Error ? e.message : "세션을 확인할 수 없습니다.");
      }
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        cover();
        window.location.reload();
      }
    }
    state.verify = verify;
    const timer = window.setTimeout(() => {
      if (!state.paused) changed();
    }, profile.expiresAt - Date.now() + 10);
    const interval = window.setInterval(verify, 60000);
    const channel = watchSession(profile.context, changed);
    window.addEventListener("moduta-leaving", leave);
    window.addEventListener("pagehide", cover);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", verify);
    void verify();
    return () => {
      stopped = true;
      state.verify = undefined;
      state.pending?.abort();
      channel?.close();
      clearInterval(interval);
      clearTimeout(timer);
      window.removeEventListener("moduta-leaving", leave);
      window.removeEventListener("pagehide", cover);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [profile]);

  if (leaving) return <p role="status">로그인 정보를 정리하고 있습니다.</p>;
  return <>
    {error && <p role="alert">{error} <button onClick={() => location.reload()}>다시 확인</button></p>}
    <div ref={content}><PauseSessionChecks.Provider value={pause}>{children}</PauseSessionChecks.Provider></div>
  </>;
}
