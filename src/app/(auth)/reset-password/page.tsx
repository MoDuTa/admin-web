import { PasswordForm } from "@/components/auth/PasswordForm";
import { authQueryString, type AuthSearchParams } from "@/lib/auth-query";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<AuthSearchParams> }) {
  const { token } = await searchParams;
  return <PasswordForm token={authQueryString(token)} />;
}
