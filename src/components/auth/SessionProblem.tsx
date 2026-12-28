"use client";

import Link from "next/link";
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { AuthLayout, Wordmark } from "./Brand";

// A client-side route change can keep an earlier operations layout mounted.
// Report a failed server page to that layout before painting its account menu.
export const ReportSessionProblem = createContext<((forbidden: boolean) => void) | null>(null);

export function SessionProblem({ forbidden, retryAction }: {
  forbidden?: boolean;
  retryAction?: () => Promise<void>;
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const report = useContext(ReportSessionProblem);
  useLayoutEffect(() => {
    report?.(Boolean(forbidden));
  }, [report, forbidden]);
  if (report) return null;

  async function retry() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    // A server-rendered failure must re-run the layout as well as the page.
    if (!retryAction) return window.location.reload();
    try {
      await retryAction();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <div className="auth-page">
    <AuthLayout variant="login" image="bicycle">
      <div className="auth-login-content">
        <Wordmark />
        <section className="auth-login-form auth-session-problem">
          <div role="alert">
            <h1>{forbidden ? "접근 권한이 없습니다" : "로그인 상태를 확인할 수 없습니다"}</h1>
            <p className="auth-desc">{forbidden
              ? "현재 계정으로 이 화면을 이용할 수 없습니다. 담당 관리자에게 권한을 문의해 주세요."
              : "일시적으로 인증 서비스에 연결할 수 없습니다. 잠시 후 다시 확인해 주세요."}</p>
          </div>
          <button type="button" className="auth-primary" disabled={busy} onClick={retry}>
            {busy ? "확인 중…" : "다시 확인"}
          </button>
          <Link className="auth-back" href="/login" prefetch={false} replace>로그인 화면으로 이동</Link>
        </section>
      </div>
    </AuthLayout>
  </div>;
}
