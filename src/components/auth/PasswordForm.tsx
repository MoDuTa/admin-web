"use client";

import { useContext, useState, type FormEvent } from "react";
import { validPassword, type Profile } from "@/lib/admin/access";
import { enter, signOut, submit } from "@/lib/admin/client";
import { AuthField, Submit } from "./Controls";
import { AuthLayout } from "./Brand";
import { Recovery } from "./Recovery";
import { PauseSessionChecks } from "./SessionBoundary";

export function PasswordForm({ profile }: { profile?: Profile; token?: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pauseChecks = useContext(PauseSessionChecks);
  if (profile?.sessionType !== "FIRST_CHANGE_RESTRICTED") return <Recovery stage="request" />;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || busy) return;
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get("current-password"));
    const newPassword = String(form.get("new-password"));
    if (newPassword !== form.get("confirm-password")) return setError("새 비밀번호가 일치하지 않습니다.");
    if (!validPassword(newPassword)) return setError("공백 없이 영문 대문자, 소문자, 숫자, 특수문자를 모두 포함해 8~64자로 입력해 주세요.");
    if (newPassword === currentPassword) return setError("임시 비밀번호와 다른 비밀번호를 입력해 주세요.");
    setBusy(true);
    setError("");
    const resumeChecks = pauseChecks?.();
    try {
      const result = await submit<Profile | { loginRequired: true }>("password", {
        currentPassword, newPassword, context: profile.context,
      });
      enter("loginRequired" in result ? null : result);
    } catch (e) {
      resumeChecks?.();
      setError(e instanceof Error ? e.message : "처리 결과를 확인해 주세요.");
      setBusy(false);
    }
  }

  return (
    <AuthLayout variant="first-password" image="map">
      <form method="post" onSubmit={save} className="auth-password-form">
        <h1>최초 비밀번호 변경</h1>
        <p className="auth-desc">영문 대문자, 소문자, 숫자, 특수문자를 포함해 8~64자로 설정해 주세요.</p>
        <AuthField id="current-password" label="임시 비밀번호" type="password" autoComplete="current-password" required maxLength={64} />
        <AuthField id="new-password" label="새 비밀번호" type="password" autoComplete="new-password" required maxLength={64} />
        <AuthField id="confirm-password" label="새 비밀번호 확인" type="password" autoComplete="new-password" required maxLength={64} />
        {error && <p role="alert" className="auth-error">{error}</p>}
        <Submit disabled={busy}>비밀번호 변경</Submit>
        <button type="button" className="auth-back" disabled={busy}
          onClick={() => { setBusy(true); void signOut(profile); }}>로그인으로 돌아가기</button>
      </form>
    </AuthLayout>
  );
}
