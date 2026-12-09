import { Recovery } from "@/components/auth/Recovery";
import { authQueryString, type AuthSearchParams } from "@/lib/auth-query";

export default async function ResetCompletePage({ searchParams }: { searchParams: Promise<AuthSearchParams> }) {
  const { id } = await searchParams;
  return <Recovery stage="complete" id={authQueryString(id)} />;
}
