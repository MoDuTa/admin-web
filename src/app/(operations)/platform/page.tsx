import { PlatformWorkspace } from "@/components/operations/platform-workspace";
import { platformQuery } from "@/lib/platform-operations";
export default function PlatformPage() {
  return <PlatformWorkspace screenId="308:7134" query={platformQuery()}/>;
}
