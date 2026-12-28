import { Screen } from "@/components/live/Screen";

export default async function Page({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  return <Screen path={"/national/" + screen} />;
}
