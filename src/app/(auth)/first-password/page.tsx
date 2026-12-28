import { SessionBoundary } from "@/components/auth/SessionBoundary";
import { PasswordForm } from "@/components/auth/PasswordForm";
import { requireProfile } from "@/lib/admin/page";

export default async function Page() {
  const profile = await requireProfile("FIRST_CHANGE_RESTRICTED");
  if (!("roleCode" in profile)) return profile;
  return <SessionBoundary key={profile.context} profile={profile}>
    <PasswordForm profile={profile} />
  </SessionBoundary>;
}
