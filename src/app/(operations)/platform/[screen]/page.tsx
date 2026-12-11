import { notFound } from "next/navigation";
import { screenForPath } from "@/lib/admin-design";
import { PlatformWorkspace } from "@/components/operations/platform-workspace";
import { platformQuery, type PlatformSearch } from "@/lib/platform-operations";

export default async function PlatformScreen({ params, searchParams }: { params: Promise<{ screen: string }>; searchParams: Promise<PlatformSearch> }) {
  const { screen: slug } = await params;
  const screen = screenForPath("/platform/" + slug);
  if (!screen) notFound();
  return <PlatformWorkspace screenId={screen.id} query={platformQuery(await searchParams)}/>;
}
