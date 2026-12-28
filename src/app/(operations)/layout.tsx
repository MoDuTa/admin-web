import { SessionBoundary } from "@/components/auth/SessionBoundary";
import { OperationsShell } from "@/components/operations/operations-shell";
import { requireProfile } from "@/lib/admin/page";
import "./live.css";

export default async function OperationsLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile();
  if (!("roleCode" in profile)) return profile;
  return <SessionBoundary key={profile.context} profile={profile}>
    <OperationsShell profile={profile}>{children}</OperationsShell>
  </SessionBoundary>;
}
