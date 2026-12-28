import { ReadyCheck } from "@/components/auth/ReadyCheck";
import { requireProfile } from "@/lib/admin/page";

export default async function Page() {
  const profile = await requireProfile("READY_CHECK_PENDING");
  if (!("roleCode" in profile)) return profile;
  return <ReadyCheck key={profile.context} profile={profile} />;
}
