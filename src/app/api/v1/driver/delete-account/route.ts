import { accountDeletionFailed, deletionLang, driverDeletionRefusal } from "@/lib/accountDeletion";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { json, signedIn } from "../../shared";

const BUCKET = "driver-kyc-docs";

/**
 * POST { lang? } → delete the signed-in driver's own account ("Delete my account" in the driver
 * app; rules in driverDeletionRefusal, src/lib/accountDeletion.ts). Only the account in the
 * session; the app sends no id. Refused while a trip is still assigned or a finished trip isn't
 * settled. Bookings are never deleted: who drove each one is written into its history first,
 * because the database empties bookings.assigned_driver_id when the driver goes.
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

  // Every document and vehicle file: they live in the driver's own folder, one level of subfolders.
  const paths: string[] = [];
  const top = await db.storage.from(BUCKET).list(me.id, { limit: 1000 });
  if (top.error) return failed();
  for (const item of top.data ?? []) {
    if (item.id) paths.push(`${me.id}/${item.name}`);
    else {
      const sub = await db.storage.from(BUCKET).list(`${me.id}/${item.name}`, { limit: 1000 });
      if (sub.error) return failed();
      for (const f of sub.data ?? []) if (f.id) paths.push(`${me.id}/${item.name}/${f.name}`);
    }
  }
  for (let i = 0; i < paths.length; i += 100) {
    const rm = await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (rm.error) return failed();
  }

  const tokens = await db.from("device_tokens").delete().eq("user_id", me.id);
  if (tokens.error) return failed();
  // The sign-in; the profile follows it, and with it the driver record, vehicles, offers,
  // reviews, location and calendar (all on delete cascade).
  const gone = await db.auth.admin.deleteUser(me.id);
  if (gone.error) {
    console.error("[driver delete-account] could not delete the sign-in", gone.error.message);
    return failed();
  }
  return json({ ok: true });
}
