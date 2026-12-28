import { Login } from "@/components/auth/Login";
import { authQueryString, type AuthSearchParams } from "@/lib/auth-query";

export default async function LoginPage({ searchParams }: { searchParams: Promise<AuthSearchParams> }) {
  const { id, notice } = await searchParams;
  const message = notice === "expired" ? "로그인 정보가 만료되거나 변경됐습니다. 다시 로그인해 주세요."
    : notice === "unconfirmed" ? "서버 로그아웃을 확인할 수 없습니다. 연결 상태를 확인해 주세요."
    : notice === "changed" ? "비밀번호를 변경했습니다. 새 비밀번호로 로그인해 주세요." : undefined;
  return <Login retryLogout={notice === "retry-logout"} initialId={authQueryString(id)} notice={message} />;
}
