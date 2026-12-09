"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { findAccount, finishFirstPassword, finishReset, readMail, readPendingAccount, type MockAccount } from "@/lib/mock-auth";
import { AuthField, Submit } from "./Controls";
import { AuthLayout } from "./Brand";

export function PasswordForm({ first = false, token }: { first?: boolean; token?: string }) {
  const router = useRouter();
  const [account, setAccount] = useState<MockAccount | null>(null);
  const [mailToken, setMailToken] = useState("");
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (first) {
      setAccount(readPendingAccount());
    } else {
      const mail = readMail(token);
      setAccount(findAccount(mail?.id ?? null));
      setMailToken(mail?.token ?? "");
    }
    setReady(true);
  }, [first, token]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!account || busy) return;
    setError("");
    if (password !== confirmation) {
      setError("새 비밀번호가 일치하지 않습니다.");
      return;
    }
    setBusy(true);
    try {
      if (first) {
        router.replace(await finishFirstPassword(password));
      } else {
        await finishReset(mailToken, password);
        router.replace("/reset-password/complete?id=" + encodeURIComponent(account.id));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "다시 시도하세요.");
      setBusy(false);
    }
  }

  return (
    <AuthLayout variant={first ? "first-password" : "reset-password"} image="map">
      <form onSubmit={save} className="auth-password-form">
        <h1>{first ? "최초 비밀번호 변경" : "비밀번호 재설정"}</h1>
        {ready && !account ? (
          <>
            <p className="auth-desc">{first ? "임시 비밀번호로 로그인한 후 새 비밀번호를 설정하세요." : "사용할 수 없는 재설정 링크입니다. 업무 이메일로 새 링크를 요청하세요."}</p>
            <Link className="auth-primary" href={first ? "/login" : "/forgot-password"}>{first ? "로그인으로 돌아가기" : "재설정 링크 요청"}</Link>
          </>
        ) : (
          <>
            <p className="auth-desc">{first ? "임시 비밀번호로 로그인했어요. 새 비밀번호를 설정해 주세요." : "새로 사용할 비밀번호를 입력해 주세요."}</p>
            <AuthField id="new-password" label="새 비밀번호" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <AuthField id="confirm-password" label="새 비밀번호 확인" type="password" autoComplete="new-password" required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
            {error && <p role="alert" className="auth-error">{error}</p>}
            <Submit disabled={!ready || busy}>{first ? "변경하고 운영 화면으로" : "새 비밀번호 저장"}</Submit>
            {first && <Link href="/login" className="auth-back">로그인으로 돌아가기</Link>}
          </>
        )}
      </form>
    </AuthLayout>
  );
}
