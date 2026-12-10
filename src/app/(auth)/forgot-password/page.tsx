import { Recovery } from "@/components/auth/Recovery";
import { authQueryString, type AuthSearchParams } from "@/lib/auth-query";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<AuthSearchParams> }) {
  const { id } = await searchParams;
  return <Recovery stage="request" id={authQueryString(id)} />;
}
