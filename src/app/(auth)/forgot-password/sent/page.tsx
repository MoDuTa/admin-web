import { Recovery } from "@/components/auth/Recovery";
import { authQueryString, type AuthSearchParams } from "@/lib/auth-query";

export default async function MailSentPage({ searchParams }: { searchParams: Promise<AuthSearchParams> }) {
  const { id, token } = await searchParams;
  return <Recovery stage="sent" id={authQueryString(id)} token={authQueryString(token)} />;
}
