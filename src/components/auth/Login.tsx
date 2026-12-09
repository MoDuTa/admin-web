"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { findAccount, login, temporaryPassword } from "@/lib/mock-auth";
import { AuthLayout, RoleLabel, Wordmark } from "./Brand";
import { AuthField, Submit } from "./Controls";

export function Login({ initialId = "" }: { initialId?: string }) {
  const router = useRouter();
  const [id, setId] = useState(initialId);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const account = findAccount(id);

  async function submit(event: FormEvent, firstOnly = false) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      // The empty-form shortcut demonstrates a first login with the issued local account.
      const demo = firstOnly && !id.trim() && !password;
      const dest = await login(demo ? "sd.admin" : id, demo ? temporaryPassword : password, firstOnly);
      router.push(dest);
    } catch (e) {
      setError(e instanceof Error ? e.message : "다시 시도하세요.");
      setBusy(false);
    }
  }

  return (
    <AuthLayout variant="login" image="bicycle">
      <div className="auth-login-content">
        <Wordmark />
        <form onSubmit={submit} className="auth-login-form">
          <RoleLabel account={account} />
          <h1>관리자 로그인</h1>
          <AuthField id="manager-id" label="관리자 ID" value={id} onChange={(e) => setId(e.target.value)} placeholder="발급받은 관리자 ID를 입력하세요" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
          <AuthField id="password" label="비밀번호" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="비밀번호를 입력하세요" type="password" autoComplete="current-password" required />
          {error && <p role="alert" className="auth-error">{error}</p>}
          <Submit disabled={busy}>로그인</Submit>
          <p className="auth-affiliation">발급받은 계정으로 로그인하면 소속 기관의 운영 화면으로 이동합니다.</p>
          <div className="auth-login-links">
            <Link href={account ? "/forgot-password?id=" + encodeURIComponent(account.id) : "/forgot-password"}>비밀번호를 잊으셨나요?</Link>
            <button type="button" disabled={busy} onClick={(event) => void submit(event, true)}>임시 비밀번호로 처음 로그인</button>
          </div>
        </form>
      </div>
    </AuthLayout>
  );
}
