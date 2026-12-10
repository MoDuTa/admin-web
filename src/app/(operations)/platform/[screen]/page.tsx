import { notFound } from "next/navigation";
import { screenForPath } from "@/lib/admin-design";
import { PlatformWorkspace } from "@/components/operations/platform-workspace";

export default async function PlatformScreen({ params }: { params: Promise<{ screen: string }> }) {
  const { screen: slug } = await params;
  const screen = screenForPath("/platform/" + slug);
  if (!screen) notFound();
  return <PlatformWorkspace screenId={screen.id}/>;
}
