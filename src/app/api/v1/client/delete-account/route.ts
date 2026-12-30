import { accountDeletionFailed, accountDeletionRefusal, deletionLang } from "@/lib/accountDeletion";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { json, signedIn } from "../../shared";

/**
 * POST { lang? } → delete the signed-in traveller's own account ("Delete my account" in the
 * traveller app; rules in src/lib/accountDeletion.ts). The account is always the one in the
 * session: the app sends no id, and none would be read. Bookings are never deleted; their
 * link to the account is emptied by the database (bookings.client_id, on delete set null).
 * Drivers and team members are refused. The app signs out afterwards.
 */
export async function POST(req: Request) {
  const me = await signedIn();
  if (me instanceof Response) return me;
  const body = ((await req.json().catch(() => ({}))) ?? {}) as { lang?: unknown };
  const lang = deletionLang(body.lang);
  const failed = () => json({ ok: false, error: accountDeletionFailed(lang) }, 500);

  const db = createSupabaseAdminClient();
  if (!db) return failed();

  // A drivers row means a driver or a driver application: never removed from the app.
  const driver = await db.from("drivers").select("id").eq("id", me.id).maybeSingle();
  if (driver.error) return failed();
  const refusal = accountDeletionRefusal({ role: me.role, isDriver: Boolean(driver.data) }, lang);
  if (refusal) return json({ ok: false, error: refusal }, 403);

  // Messages the traveller sent while signed in stay on the booking; only the link to the
  // account goes (trip_chats.sender_id would otherwise delete them along with the profile).
  const chats = await db.from("trip_chats").update({ sender_id: null }).eq("sender_id", me.id).eq("sender_role", "client");
  if (chats.error) return failed();
  // Push tokens on every phone (the profile's deletion would remove them too; this makes it explicit).
  const tokens = await db.from("device_tokens").delete().eq("user_id", me.id);
  if (tokens.error) return failed();
  // The sign-in itself; the profile row follows it (profiles.id → auth.users, on delete cascade).
  const gone = await db.auth.admin.deleteUser(me.id);
  if (gone.error) {
    console.error("[delete-account] could not delete the sign-in", gone.error.message);
    return failed();
  }
  return json({ ok: true });
}
