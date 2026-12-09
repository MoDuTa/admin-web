import { Recovery } from "@/components/auth/Recovery";

export default async function ResetCompletePage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <Recovery stage="complete" id={id} />;
}
