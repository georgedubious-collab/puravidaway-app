/**
 * "Delete my account" in the traveller app (Jorge, 2026-12-19): POST /api/v1/client/delete-account.
 *
 * What goes: the sign-in (Supabase Auth user), its profile (name, phone, email saved with the
 * account; it follows the sign-in automatically) and every push token. What stays: bookings,
 * past and upcoming, for accounting, and rides still happen; each trip stays reachable by the
 * trip link in the booking email. A traveller's chat messages stay on their booking (only the
 * link to the deleted account is cleared, or the database would delete them with the profile).
 *
 * Only travellers: an account that is also a driver (a drivers row, even an application) or on
 * the team is refused, because deleting it would remove KYC records, offers or team history.
 * Pure rules here (scripts/test-account-deletion.mjs); the route does the database work.
 */

export type DeletionLang = "en" | "es";

/** Why this account can't be deleted in the app, or null when it can. */
export function accountDeletionRefusal(account: { role: string; isDriver: boolean }, lang: DeletionLang): string | null {
  if (account.role === "client" && !account.isDriver) return null;
  return lang === "es"
    ? "Esta cuenta también se usa como conductor o en nuestro equipo, así que no se puede eliminar desde la app. Contacte a nuestro equipo y la cerraremos por usted."
    : "This account is also used as a driver or by our team, so it can't be deleted in the app. Please contact our team and we'll close it for you.";
}

/** The answer when something fails part-way; nothing the traveller can fix themselves. */
export function accountDeletionFailed(lang: DeletionLang): string {
  return lang === "es"
    ? "No pudimos eliminar su cuenta. Inténtelo de nuevo o contacte a nuestro equipo."
    : "We couldn't delete your account. Please try again or contact our team.";
}

export function deletionLang(v: unknown): DeletionLang {
  return v === "es" ? "es" : "en";
}
