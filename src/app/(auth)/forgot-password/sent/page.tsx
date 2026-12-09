import { Recovery } from "@/components/auth/Recovery";

export default async function MailSentPage({ searchParams }: { searchParams: Promise<{ id?: string; token?: string }> }) {
  const { id, token } = await searchParams;
  return <Recovery stage="sent" id={id} token={token} />;
}
