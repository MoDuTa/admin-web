import { notFound } from "next/navigation";
import { screenForPath } from "@/lib/admin-design";
import { AdminWorkspace } from "@/components/operations/workspace";

export default async function NationalScreen({ params }: { params: Promise<{ screen: string }> }) {
  const { screen: slug } = await params;
  const screen = screenForPath("/national/" + slug);
  if (!screen) notFound();
  return <AdminWorkspace screenId={screen.id}/>;
}
