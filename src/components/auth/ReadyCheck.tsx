"use client";

import { useEffect, useRef, useState } from "react";
import { home, type Profile } from "@/lib/admin/access";
import { RequestError, signOut, submit, watchSession } from "@/lib/admin/client";
import { AuthLayout } from "./Brand";

const interval = 10_000;

// The ready request also checks the session. A parallel session probe would
// mistake the expected transition to NORMAL for an account change.
export function ReadyCheck({ profile }: { profile: Profile }) {
  const [error, setError] = useState("");
  const retry = useRef<(() => void) | null>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (leaving || profile.sessionType !== "READY_CHECK_PENDING") return;
    let stopped = false;
    let paused = false;
    let pending: AbortController | undefined;
    let timer: number | undefined;
    let next = 0;
    const channel = watchSession(profile.context, changed);
    const expiry = window.setTimeout(changed, profile.expiresAt - Date.now());

    function stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(expiry);
      pending?.abort();
      channel?.close();
    }
    function changed() {
      if (stopped) return;
      stop();
      window.location.replace("/login?notice=expired");
    }
    function schedule() {
      clearTimeout(timer);
      if (stopped || paused || pending || document.hidden) return;
      timer = window.setTimeout(check, Math.max(0, next - Date.now()));
    }
    async function check() {
      if (stopped || paused || pending || document.hidden) return;
      if (Date.now() >= profile.expiresAt) return changed();
      const controller = pending = new AbortController();
      setError("");
      next = Date.now() + interval;
      try {
        const result = await submit<{ ready: boolean }>("ready", { context: profile.context }, controller.signal);
        if (stopped || controller.signal.aborted) return;
        if (result.ready === true) {
          stop();
          window.location.replace(home({ ...profile, sessionType: "NORMAL" }));
          return;
        }
      } catch (e) {
        if (stopped || controller.signal.aborted) return;
        if (e instanceof RequestError && (e.status === 401 || e.code === "ADMIN_CONTEXT")) return stop();
        if (e instanceof RequestError && e.status === 403 && e.code === "GWY_READY_CHECK_PENDING") {
          setError("");
        } else if (e instanceof RequestError && (e.status === 0 || e.status >= 500)) {
          setError("준비 상태를 확인하지 못했습니다. 10초 후 다시 시도합니다.");
        } else {
          setError(e instanceof RequestError && e.status === 403
            ? "준비 상태를 확인할 권한이 없습니다." : "준비 상태를 확인할 수 없습니다.");
          paused = true;
          return;
        }
      } finally {
        pending = undefined;
        // The tab can become visible before a cancelled fetch settles.
        if (controller.signal.aborted) schedule();
      }
      next = Date.now() + interval;
      schedule();
    }
    function visibility() {
      if (document.hidden) pending?.abort();
      schedule();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    retry.current = () => {
      if (stopped || pending || document.hidden) return;
      clearTimeout(timer);
      paused = false;
      void check();
    };
    window.addEventListener("moduta-leaving", stop);
    window.addEventListener("pagehide", stop);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    schedule();
    return () => {
      retry.current = null;
      stop();
      window.removeEventListener("moduta-leaving", stop);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [profile, leaving]);

  return <AuthLayout variant="first-password" image="map">
    <section className="auth-password-form">
      <h1>지자체 준비 확인 중</h1>
      {error ? <p className="auth-error" role="alert">{error}</p> :
        <p className="auth-desc" role="status">준비가 완료되면 운영 화면으로 자동 이동합니다. 10초마다 확인합니다.</p>}
      {error && <button className="auth-primary" type="button" disabled={leaving}
        onClick={() => retry.current?.()}>다시 확인</button>}
      <button className={error ? "auth-back" : "auth-primary"} type="button" disabled={leaving}
        onClick={() => { setLeaving(true); void signOut(profile); }}>로그인으로 돌아가기</button>
    </section>
  </AuthLayout>;
}
