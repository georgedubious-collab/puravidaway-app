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

/**
 * "Delete my account" in the driver app (Jorge, 2026-12-30; both stores require it because the
 * app creates accounts): POST /api/v1/driver/delete-account.
 *
 * Allowed only when nothing is still pending with this driver: no assigned trip that isn't
 * completed or cancelled (the team must reassign it first) and no completed trip whose money
 * isn't settled yet (we may owe the driver, or a cash trip may owe us). Team accounts are
 * refused. What goes: the sign-in, profile, driver record, vehicles, offers, reviews, location,
 * calendar, push tokens and every document file. What stays: the bookings (with who drove them
 * written into their history) and the driver's chat messages on those bookings, unlinked.
 */
export function driverDeletionRefusal(
  account: { role: string; bookings: { status: string; driver_settled_at: string | null }[] },
  lang: DeletionLang,
): string | null {
  const es = lang === "es";
  if (account.role !== "driver" && account.role !== "client") {
    return es
      ? "Esta cuenta se usa en nuestro equipo, así que no se puede eliminar desde la app. Contacte a nuestro equipo."
      : "This account is used by our team, so it can't be deleted in the app. Please contact our team.";
  }
  if (account.bookings.some((b) => b.status !== "completed" && b.status !== "cancelled")) {
    return es
      ? "Tiene viajes próximos asignados. Pida a nuestro equipo que los reasigne y luego podrá eliminar su cuenta."
      : "You have upcoming trips assigned to you. Ask our team to reassign them, then you can delete your account.";
  }
  if (account.bookings.some((b) => b.status === "completed" && !b.driver_settled_at)) {
    return es
      ? "Tiene viajes terminados que aún no están liquidados. Cuando nuestro equipo los liquide podrá eliminar su cuenta."
      : "You have finished trips we haven't settled yet. Once our team settles them, you can delete your account.";
  }
  return null;
}

/** One entry of a storage folder listing: files have an id, sub-folders don't. */
export type StorageEntry = { name: string; id: string | null };

const LIST_PAGE = 1000;
const MAX_FOLDERS = 500;

/**
 * Every file under `root` in a storage bucket, at any depth, as full paths. A driver's own
 * documents sit directly in their folder, but vehicle documents and photos are two folders down
 * (`<driver>/vehicles/<vehicle>/<file>`), and a deletion must leave none of them behind.
 * `listPage` reads one page of one folder (null when the read fails). Returns null when any
 * read fails: a partial list would quietly leave files in storage.
 */
export async function listFilesDeep(
  listPage: (folder: string, offset: number, limit: number) => Promise<StorageEntry[] | null>,
  root: string,
): Promise<string[] | null> {
  const files: string[] = [];
  const folders = [root];
  for (let n = 0; n < folders.length; n++) {
    if (n >= MAX_FOLDERS) return null;
    const folder = folders[n];
    for (let offset = 0; ; offset += LIST_PAGE) {
      const page = await listPage(folder, offset, LIST_PAGE);
      if (!page) return null;
      for (const item of page) {
        if (!item.name) continue;
        if (item.id) files.push(`${folder}/${item.name}`);
        else folders.push(`${folder}/${item.name}`);
      }
      if (page.length < LIST_PAGE) break;
    }
  }
  return files;
}
