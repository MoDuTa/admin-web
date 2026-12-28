"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { submit, enter, RequestError } from "@/lib/admin/client";
import type { Profile } from "@/lib/admin/access";
import { AuthLayout, Wordmark } from "./Brand";
import { AuthField, Submit } from "./Controls";

export function Login({ initialId = "", notice, retryLogout }: { initialId?: string; notice?: string; retryLogout?: boolean }) {

  const [id, setId] = useState(initialId);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retryAvailable, setRetryAvailable] = useState(retryLogout);

  async function finishLogout() {
    if (busy) return;
    setBusy(true);
    try {
      // The URL fragment selects a ticket in this tab and is not sent in HTTP URLs.
      await submit("logout", { retry: true, retryContext: window.location.hash.slice(1) });
      window.location.replace("/login");
    } catch (failure) {
      if (failure instanceof RequestError && ["ADMIN_LOGOUT_INVALID", "ADMIN_LOGOUT_UNCONFIRMED"].includes(failure.code))
        setRetryAvailable(false);
      setError(failure instanceof Error ? failure.message : "서버 로그아웃을 확인할 수 없습니다.");
      setBusy(false);
    }
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      enter(await submit<Profile>("login", { loginId: id.trim(), password }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "다시 시도하세요.");
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <AuthLayout variant="login" image="bicycle">
      <div className="auth-login-content">
        <Wordmark />
        {retryAvailable && <section className="auth-login-form">
          <p role="alert">이전 세션을 종료하지 못했습니다. 연결이 복구되면 로그아웃을 다시 시도해 주세요.</p>
          <button className="auth-back" type="button" disabled={busy} onClick={finishLogout}>로그아웃 다시 시도</button>
        </section>}
        <form method="post" onSubmit={handleLogin} className="auth-login-form">
          <p className="auth-kicker">모두타 통합 운영센터</p>
          <h1>관리자 로그인</h1>
          <AuthField id="manager-id" minLength={4} maxLength={40} label="관리자 ID" value={id} onChange={(e) => setId(e.target.value)} placeholder="발급받은 관리자 ID를 입력하세요" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
          <AuthField id="password" maxLength={64} label="비밀번호" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="비밀번호를 입력하세요" type="password" autoComplete="current-password" required />
          {(error || notice) && <p role="alert" className="auth-error">{error || notice}</p>}
          <Submit disabled={busy}>로그인</Submit>
          <p className="auth-affiliation">발급받은 계정으로 로그인하면 소속 기관의 운영 화면으로 이동합니다.</p>
          <div className="auth-login-links">
            <Link href="/forgot-password">비밀번호 분실 안내</Link>
            <button type="submit" disabled={busy}>임시 비밀번호로 처음 로그인</button>
          </div>
        </form>
      </div>
    </AuthLayout>
  );
}
