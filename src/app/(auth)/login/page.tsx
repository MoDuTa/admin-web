import { Login } from "@/components/auth/Login";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <Login initialId={id} />;
}
