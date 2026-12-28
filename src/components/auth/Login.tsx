"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { submit, enter, logoutDestination, logoutTarget, type LogoutRecovery } from "@/lib/admin/client";
import { recoverySeconds, type Profile } from "@/lib/admin/access";
import { AuthLayout, Wordmark } from "./Brand";
import { AuthField, Submit } from "./Controls";

export function Login({ initialId = "", notice, retryLogout }: { initialId?: string; notice?: string; retryLogout?: LogoutRecovery }) {

  const [id, setId] = useState(initialId);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retryAvailable, setRetryAvailable] = useState(retryLogout);
  const target = useRef<ReturnType<typeof logoutTarget>>(undefined);

  useEffect(() => {
    if (!retryAvailable) return;
    const original = logoutTarget(retryAvailable, window.location.hash);
    target.current = original;
    // A sealed ticket has its own server-verified expiration.
    if (original && "retry" in original) return;
    const timer = window.setTimeout(() => {
      target.current = undefined;
      setRetryAvailable(undefined);
      setError("로그아웃 재시도 기한이 지났거나 요청이 유효하지 않습니다. 로그인 상태를 다시 확인해 주세요.");
    }, original ? Math.max(0, original.logoutUntil - Date.now()) : 0);
    return () => window.clearTimeout(timer);
  }, [retryAvailable]);

  async function finishLogout() {
    if (busy || !target.current) return;
    setBusy(true);
    const destination = await logoutDestination(target.current);
    const { pathname, search, hash } = window.location;
    if (destination === pathname + search + hash) {
      setError("로그아웃 결과를 확인하지 못했습니다. 연결 상태를 확인해 주세요.");
      setBusy(false);
      return;
    }
    window.location.replace(destination);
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
          <p role="alert">{retryAvailable === "network" ? "로그아웃 응답을 받지 못했습니다." : "이전 세션 종료를 확인하지 못했습니다."} 연결이 복구되면 로그아웃을 다시 시도해 주세요.</p>
          <p className="auth-affiliation">최초 요청부터 최대 {recoverySeconds}초 동안 다시 시도할 수 있습니다. 세션이 먼저 만료되면 재시도 가능 시간이 더 짧아집니다.</p>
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
