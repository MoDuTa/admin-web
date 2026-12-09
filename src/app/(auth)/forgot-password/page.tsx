import { Recovery } from "@/components/auth/Recovery";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <Recovery stage="request" id={id} />;
}
