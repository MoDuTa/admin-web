import { Screen } from "@/components/live/Screen";
import type { PlatformSearch } from "@/lib/platform-operations";

export default async function PlatformScreen({ params, searchParams }: {
  params: Promise<{ screen: string }>;
  searchParams: Promise<PlatformSearch>;
}) {
  const { screen } = await params;
  return <Screen path={"/platform/" + screen} search={await searchParams} />;
}
