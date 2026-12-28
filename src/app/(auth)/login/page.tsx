import { Login } from "@/components/auth/Login";
import { logoutUnconfirmed } from "@/lib/admin/access";
import { authQueryString, type AuthSearchParams } from "@/lib/auth-query";

export default async function LoginPage({ searchParams }: { searchParams: Promise<AuthSearchParams> }) {
  const { id, notice } = await searchParams;
  const message = notice === "expired" ? "다른 기기에서 로그인했거나 세션이 종료됐습니다. 다시 로그인해 주세요."
    : notice === "auth" ? "로그인 인증을 확인할 수 없습니다. 다시 로그인해 주세요."
    : notice === "unconfirmed" || notice === "local-only" ? logoutUnconfirmed
    : notice === "changed" ? "비밀번호를 변경했습니다. 새 비밀번호로 로그인해 주세요." : undefined;
  const retryLogout = notice === "retry-logout" ? "ticket" : notice === "logout-network" ? "network" : undefined;
  return <Login retryLogout={retryLogout} initialId={authQueryString(id)} notice={message} />;
}
