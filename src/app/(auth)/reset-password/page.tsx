import { PasswordForm } from "@/components/auth/PasswordForm";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <PasswordForm token={token} />;
}
