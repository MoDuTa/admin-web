"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { findAccount, finishFirstPassword, finishReset, MockPasswordSavedError, readMail, readPendingAccount, type MockAccount } from "@/lib/mock-auth";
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
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedAccountId, setSavedAccountId] = useState("");

  const loadAccount = useCallback(() => {
    setLoadError("");
    try {
      if (first) {
        setAccount(readPendingAccount());
      } else {
        const mail = readMail(token);
        setAccount(findAccount(mail?.id ?? null));
        setMailToken(mail?.token ?? "");
      }
    } catch (e) {
      setAccount(null);
      setMailToken("");
      setLoadError(e instanceof Error ? e.message : "정보를 조회하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setReady(true);
    }
  }, [first, token]);

  useEffect(() => {
    loadAccount();
    // Recheck pending first-login state and request tokens changed in other tabs.
    window.addEventListener("storage", loadAccount);
    window.addEventListener("focus", loadAccount);
    return () => {
      window.removeEventListener("storage", loadAccount);
      window.removeEventListener("focus", loadAccount);
    };
  }, [loadAccount]);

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
      if (e instanceof MockPasswordSavedError) setSavedAccountId(account.id);
      setError(e instanceof Error ? e.message : "다시 시도하세요.");
      setBusy(false);
      loadAccount();
    }
  }

  return (
    <AuthLayout variant={first ? "first-password" : "reset-password"} image="map">
      <form onSubmit={save} className="auth-password-form">
        <h1>{first ? "최초 비밀번호 변경" : "비밀번호 재설정"}</h1>
        {error && <p role="alert" className="auth-error">{error}</p>}
        {savedAccountId ? (
          <Link className="auth-primary" href={"/login?id=" + encodeURIComponent(savedAccountId)}>로그인으로 돌아가기</Link>
        ) : ready && !account ? (
          <>
            {loadError ? (
              <>
                <p role="alert" className="auth-error">{loadError}</p>
                <button type="button" className="auth-back" onClick={loadAccount}>다시 조회</button>
              </>
            ) : (
              <p className="auth-desc">{first ? "최초 변경을 마쳤다면 새 비밀번호로 일반 로그인하세요. 아직 변경하지 않았다면 임시 비밀번호로 로그인한 후 설정하세요." : "사용할 수 없는 재설정 링크입니다. 업무 이메일로 새 링크를 요청하세요."}</p>
            )}
            <Link className="auth-primary" href={first ? "/login" : "/forgot-password"}>{first ? "로그인으로 돌아가기" : "재설정 링크 요청"}</Link>
          </>
        ) : (
          <>
            <p className="auth-desc">{first ? "임시 비밀번호로 로그인했어요. 새 비밀번호를 설정해 주세요." : "새로 사용할 비밀번호를 입력해 주세요."}</p>
            <AuthField id="new-password" label="새 비밀번호" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <AuthField id="confirm-password" label="새 비밀번호 확인" type="password" autoComplete="new-password" required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
            <Submit disabled={!ready || busy}>{first ? "변경하고 운영 화면으로" : "새 비밀번호 저장"}</Submit>
            {first && <Link href="/login" className="auth-back">로그인으로 돌아가기</Link>}
          </>
        )}
      </form>
    </AuthLayout>
  );
}
