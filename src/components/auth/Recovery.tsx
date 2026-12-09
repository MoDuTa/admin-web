"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { accounts, findAccount, readMail, requestReset } from "@/lib/mock-auth";
import { RoleLabel, AuthLayout } from "./Brand";
import { AuthField, Submit } from "./Controls";

type Stage = "request" | "sent" | "complete";

const titles = {
  request: "비밀번호를 잊으셨나요?",
  sent: "업무 이메일을 확인해 주세요",
  complete: "비밀번호를 재설정했어요",
};
const descriptions = {
  request: "계정에 등록된 업무 이메일로 재설정 링크를 보내드려요.",
  sent: "등록된 계정이라면 비밀번호 재설정 링크가 발송됩니다.",
  complete: "새 비밀번호로 관리자 웹에 로그인해 주세요.",
};
const mailLabel = "메일에서 링크를 열어 새 비밀번호를 설정해 주세요.";

export function Recovery({ stage, id, token }: { stage: Stage; id?: string; token?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [mailUrl, setMailUrl] = useState("");
  const account = accounts.find((a) => a.email === email.trim().toLowerCase()) ?? findAccount(id ?? null);
  const idQuery = account ? "?id=" + encodeURIComponent(account.id) : "";
  const loginUrl = "/login" + idQuery;

  useEffect(() => {
    if (stage === "sent" && token && readMail(token)) {
      setMailUrl("/reset-password?token=" + encodeURIComponent(token));
    }
  }, [stage, token]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const recipient = requestReset(email);
    const mail = readMail();
    const query = recipient && mail ? "?" + new URLSearchParams({ id: recipient.id, token: mail.token }) : "";
    router.push("/forgot-password/sent" + query);
  }

  return (
    <AuthLayout image="map">
      <div className="auth-recovery-form">
        {stage !== "complete" && <RoleLabel account={account} />}
        <h1>{titles[stage]}</h1>
        <p className="auth-desc">{descriptions[stage]}</p>
        {stage === "request" && (
          <form onSubmit={submit}>
            <AuthField id="work-email" label="업무 이메일" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="업무 이메일을 입력해 주세요" autoComplete="email" required />
            <Submit>재설정 링크 요청</Submit>
            <Link href={loginUrl} className="auth-back auth-underline">로그인으로 돌아가기</Link>
          </form>
        )}
        {stage === "sent" && (
          <>
            <div className="auth-mail-link">
              {mailUrl ? <Link href={mailUrl}>{mailLabel}</Link> : <span>{mailLabel}</span>}
            </div>
            <Link href={loginUrl} className="auth-primary auth-mail-return">로그인으로 돌아가기</Link>
            <Link href={"/forgot-password" + idQuery} className="auth-back">재설정 링크 다시 요청</Link>
          </>
        )}
        {stage === "complete" && <Link href={loginUrl} className="auth-primary auth-complete-return">로그인으로</Link>}
      </div>
    </AuthLayout>
  );
}
