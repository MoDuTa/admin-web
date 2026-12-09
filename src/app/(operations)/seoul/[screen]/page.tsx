import { notFound } from "next/navigation";
import { screenForPath } from "@/lib/admin-design";
import { AdminWorkspace } from "@/components/operations/workspace";

export default async function SeoulScreen({ params }: { params: Promise<{ screen: string }> }) {
  const { screen: slug } = await params;
  const screen = screenForPath("/seoul/" + slug);
  if (!screen) notFound();
  return <AdminWorkspace screenId={screen.id}/>;
}
