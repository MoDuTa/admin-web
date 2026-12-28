import { cache, createElement } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SessionProblem } from "@/components/auth/SessionProblem";
import { home, type Profile } from "./access";
import { ApiError } from "./gateway";
import { localProfile, sessionProfile } from "./session";
import { sessionId } from "./session-cookie";

// Share only this render's decision between the layout and the actual page.
// /ready displays no protected content and uses its own tenant probe.
const verified = cache(async (id: string) => {
  const local = await localProfile(id);
  if (!local || local.sessionType === "READY_CHECK_PENDING") return local;
  return sessionProfile(id, local.context);
});

export async function requireProfile(type: Profile["sessionType"] = "NORMAL") {
  const id = sessionId(await cookies());
  if (!id) redirect("/login");
  let profile;
  try { profile = await verified(id); }
  catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect(error.code === "GWY_AUTH_REQUIRED"
      ? "/internal/admin/expired?reason=auth" : "/internal/admin/expired");
    return createElement(SessionProblem, { forbidden: error.status === 403 });
  }
  if (!profile) redirect("/internal/admin/expired");
  if (type !== profile.sessionType) redirect(home(profile));
  return profile;
}
