import { accountDeletionFailed, deletionLang, driverDeletionRefusal, listFilesDeep } from "@/lib/accountDeletion";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { json, signedIn } from "../../shared";

const BUCKET = "driver-kyc-docs";

/**
 * POST { lang? } → delete the signed-in driver's own account ("Delete my account" in the driver
 * app; rules in driverDeletionRefusal, src/lib/accountDeletion.ts). Only the account in the
 * session; the app sends no id. Refused while a trip is still assigned or a finished trip isn't
 * settled. Bookings are never deleted: who drove each one is written into its history first,
 * because the database empties bookings.assigned_driver_id when the driver goes.
 *
 * Order matters (launch rehearsal, 2026-12-31): everything that can be refused happens before
 * the sign-in is deleted, and the files, which can't be brought back, are erased only after it
 * is gone. A failure on the way answers 500 with the account, its documents and its trips intact.
 */
export async function POST(req: Request) {
  const me = await signedIn();
  if (me instanceof Response) return me;
  const body = ((await req.json().catch(() => ({}))) ?? {}) as { lang?: unknown };
  const lang = deletionLang(body.lang);
  const failed = () => json({ ok: false, error: accountDeletionFailed(lang) }, 500);

  const db = createSupabaseAdminClient();
  if (!db) return failed();

  const { data: trips, error } = await db
    .from("bookings")
    .select("id, status, driver_settled_at")
    .eq("assigned_driver_id", me.id);
  if (error) return failed();
  const refusal = driverDeletionRefusal({ role: me.role, bookings: trips ?? [] }, lang);
  if (refusal) return json({ ok: false, error: refusal }, 403);

  // Every document and vehicle file in the driver's own folder, at any depth (vehicle files are
  // two folders down: <driver>/vehicles/<vehicle>/<file>). Only listed here; erased at the end.
  const bucket = db.storage.from(BUCKET);
  const paths = await listFilesDeep(async (folder, offset, limit) => {
    const page = await bucket.list(folder, { limit, offset });
    return page.error ? null : (page.data ?? []);
  }, me.id);
  if (!paths) return failed();

  // Keep who drove each past trip in the booking's history (the link itself is emptied).
  if (trips?.length) {
    const hist = await db.from("booking_events").insert(
      trips.map((b) => ({
        booking_id: b.id,
        actor_id: null,
        action: "assignment",
        before: { driver_id: me.id, driver_name: me.full_name, driver_email: me.email },
        after: { driver_id: null, reason: "The driver deleted their account in the app." },
      })),
    );
    if (hist.error) return failed();
  }
  // Chat messages they sent stay on those bookings, unlinked (sender_id would otherwise cascade).
  const chats = await db.from("trip_chats").update({ sender_id: null }).eq("sender_id", me.id);
  if (chats.error) return failed();
  // Their finished trips still point at their vehicle. The vehicle goes with the driver, and the
  // database refuses a trip that has a vehicle but no driver ("The vehicle must belong to the
  // assigned driver"), which used to stop the whole deletion: empty the vehicle first.
  const cars = await db
    .from("bookings")
    .update({ assigned_vehicle_id: null })
    .eq("assigned_driver_id", me.id)
    .in("status", ["completed", "cancelled"])
    .not("assigned_vehicle_id", "is", null);
  if (cars.error) return failed();

  const tokens = await db.from("device_tokens").delete().eq("user_id", me.id);
  if (tokens.error) return failed();
  // The sign-in; the profile follows it, and with it the driver record, vehicles, offers,
  // reviews, location and calendar (all on delete cascade).
  const gone = await db.auth.admin.deleteUser(me.id);
  if (gone.error) {
    console.error("[driver delete-account] could not delete the sign-in", gone.error.message);
    return failed();
  }

  // The account is gone; now the files. Each batch gets a second try. The driver can't retry any
  // more, so a batch that still fails is logged for the team (folder name only) and not reported
  // to the app as a failure.
  let left = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    let rm = await bucket.remove(batch);
    if (rm.error) rm = await bucket.remove(batch);
    if (rm.error) left += batch.length;
  }
  if (left) console.error(`[driver delete-account] account deleted but ${left} file(s) are still in ${BUCKET}/${me.id}/ : remove them by hand`);
  return json({ ok: true });
}
