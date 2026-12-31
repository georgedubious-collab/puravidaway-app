const BASE = "https://puravidaway.invalid";

/**
 * Where to send someone after sign-in. Only paths on this site are allowed:
 * "/\evil.com", "/\t/evil.com" and "//evil.com" are all read by browsers as
 * another website, so anything with a backslash or control character, or that
 * resolves off-site, falls back to the default.
 */
/** Default destination: /auth/landing picks /admin, /driver or /account (landingPath below). */
export const DEFAULT_NEXT = "/auth/landing";

export function safeNext(value: string | null | undefined, fallback = DEFAULT_NEXT): string {
  if (!value || !value.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const u = new URL(value, BASE);
    if (u.origin !== BASE) return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}

/**
 * Where /auth/landing sends someone who signed in without asking for a page: the team to /admin,
 * drivers and people who started a driver application (a `drivers` row, role still "client") to
 * /driver, and everyone else, travellers, to their trips at /account. A traveller never lands on
 * the driver application (Jorge, 2026-12-31); it is reached only from the "Drive with us" links
 * (/login?next=/driver).
 */
export function landingPath(me: { role: string } | null, hasDriverRecord: boolean): string {
  if (!me) return "/login";
  if (me.role === "admin") return "/admin";
  if (me.role === "driver" || hasDriverRecord) return "/driver";
  return "/account";
}
