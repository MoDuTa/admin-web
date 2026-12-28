import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { home, type Profile } from "./access";
import { cookie, current } from "./session";

export async function requireProfile(type: Profile["sessionType"] = "NORMAL") {
  const profile = await current((await cookies()).get(cookie)?.value ?? "");
  if (!profile) redirect("/login");
  if (type !== profile.sessionType) redirect(home(profile));
  return profile;
}
