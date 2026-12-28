"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { submit, enter } from "@/lib/admin/client";
import type { Profile } from "@/lib/admin/access";
import { AuthLayout, Wordmark } from "./Brand";
import { AuthField, Submit } from "./Controls";

export function Login({ initialId = "", notice }: { initialId?: string; notice?: string }) {

  const [id, setId] = useState(initialId);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
