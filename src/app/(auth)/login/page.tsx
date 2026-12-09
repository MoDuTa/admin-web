import { Login } from "@/components/auth/Login";
import { authQueryString, type AuthSearchParams } from "@/lib/auth-query";

export default async function LoginPage({ searchParams }: { searchParams: Promise<AuthSearchParams> }) {
  const { id } = await searchParams;
  return <Login initialId={authQueryString(id)} />;
}
