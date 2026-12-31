import "server-only";
import { driverCancelPush, pushCancelToDriver, refundSentEmail } from "./cancellationMessages";
import { SITE_URL, sendEmail } from "./email";
import { parsePublicLang } from "./publicLang";
import { sendPush } from "./push";
import { createSupabaseAdminClient } from "./supabase/admin";

/**
 * Two notices added after the launch rehearsal (2026-12-31). Neither ever throws: a failed email
 * or push must not undo the team's change or make Stripe's webhook fail.
 */

/**
 * "Your refund has been sent", to the traveller in their booking language, when the refund of a
 * cancelled booking is recorded as paid: by the team ("Mark refund as paid") or from a refund made
 * in Stripe. The callers make sure it is once per refund (src/lib/refundPaid.ts). Recorded in the
 * booking history ('notified', kind refund_sent).
 */
export async function sendRefundSentNotice(bookingId: string, amount: number, method: string, actorId: string | null): Promise<void> {
  try {
    const db = createSupabaseAdminClient();
    if (!db || !(amount > 0)) return;
    const { data: b } = await db.from("bookings").select("booking_ref, trip_id").eq("id", bookingId).maybeSingle();
    if (!b) return;
    const { data: trip } = b.trip_id
      ? await db.from("trips").select("guest_name, guest_email, access_token, language").eq("id", b.trip_id).maybeSingle()
      : { data: null };
    let sent = false;
    if (trip?.guest_email) {
      const mail = refundSentEmail({
        lang: parsePublicLang(trip.language),
        guestName: trip.guest_name,
        ref: b.booking_ref,
        amount,
        method,
        tripUrl: trip.access_token ? `${SITE_URL}/trip/${trip.access_token}` : null,
      });
      sent = await sendEmail({ to: trip.guest_email, ...mail });
    }
    const { error } = await db
      .from("booking_events")
      .insert({ booking_id: bookingId, actor_id: actorId, action: "notified", before: {}, after: { kind: "refund_sent", traveller: sent, amount } });
    if (error) console.error("[refund] notice not recorded", error.message);
  } catch (e) {
    console.error("[refund] sent notice", e);
  }
}

/**
 * A cancelled trip, pushed to the assigned driver's app (they got only an email before). Not to a
 * suspended or rejected driver, who no longer sees the trip. `d` holds towns and the pickup time
 * only: never the traveller's details, a price or a refund. True when a phone was reached.
 */
export async function pushDriverCancelled(
  bookingId: string,
  driverId: string,
  lang: "en" | "es",
  d: { ref: string; route: string; when: string },
): Promise<boolean> {
  try {
    const db = createSupabaseAdminClient();
    if (!db) return false;
    const { data: driver } = await db.from("drivers").select("kyc_status").eq("id", driverId).maybeSingle();
    if (!pushCancelToDriver(driver?.kyc_status)) return false;
    return (await sendPush([driverId], { ...driverCancelPush(lang, d), data: { screen: "trip", id: bookingId } }, "driver")) > 0;
  } catch (e) {
    console.error("[cancel] driver push", e);
    return false;
  }
}
