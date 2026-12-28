import { createHash } from "node:crypto";

// A response for one login can expire only that login's cookie. The public
// context identifies a tab's session but is never sufficient to authenticate.
export function sessionContext(id: string) {
  return createHash("sha256").update("admin-web/context/" + id).digest("hex").slice(0, 32);
}

export function cookieName(id: string) {
  return "moduta-admin-s-" + sessionContext(id);
}

export function sessionId(cookies: { getAll(): { name: string; value: string }[] }) {
  const matches = cookies.getAll().filter(({ name, value }) =>
    /^[A-Za-z0-9_-]{43}$/.test(value) && name === cookieName(value));
  // Ambiguous credentials must not select another tab's account.
  return matches.length === 1 ? matches[0].value : "";
}
