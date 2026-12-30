import { TRIP_TOKEN } from "@/lib/bookings";
import { refreshDemand } from "@/lib/demandRefresh";
import { unpaidRequestCancellable } from "@/lib/cardHold";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { json, signedIn } from "../../shared";

/**
 * POST { trip } → { ok }: the signed-in traveller withdraws a request they haven't paid for yet
 * (Jorge, 2026-12-29), to change it (the app then reopens the booking steps with the same
 * choices) or because they no longer want it. Only while no money has moved
 * (unpaidRequestCancellable, src/lib/cardHold.ts); anything else goes through the team.
 *
 * If a Stripe page opened earlier is paid after this, recordCheckout sees a payment the trip
 * doesn't owe, refunds it at once and alerts the team (src/lib/stripePayments.ts).
 */
export async function POST(req: Request) {
  const me = await signedIn();
  if (me instanceof Response) return me;
  const b = ((await req.json().catch(() => ({}))) ?? {}) as { trip?: unknown };
  const notFound = json({ ok: false, error: "We couldn't find that trip." }, 400);
  if (typeof b.trip !== "string" || !TRIP_TOKEN.test(b.trip)) return notFound;
  const db = createSupabaseAdminClient();
  if (!db) return json({ ok: false, error: "Please try again in a moment." }, 503);
  const { data: trip } = await db.from("trips").select("id, guest_email").eq("access_token", b.trip).maybeSingle();
  // The trip must belong to the signed-in email.
  if (!trip || (trip.guest_email ?? "").toLowerCase() !== (me.email ?? "").trim().toLowerCase()) return notFound;

  const { data: rows, error } = await db
    .from("bookings")
    .select("id, status, payment_mode, amount_paid, amount_held")
    .eq("trip_id", trip.id);
  if (error) return json({ ok: false, error: "Please try again in a moment." }, 503);
  const ids = (rows ?? []).map((r) => r.id as string);
  const pays = ids.length ? await db.from("payments").select("id", { count: "exact", head: true }).in("booking_id", ids) : { count: 0, error: null };
  if (pays.error) return json({ ok: false, error: "Please try again in a moment." }, 503);
  if (!unpaidRequestCancellable(rows ?? [], pays.count ?? 0)) {
    return json({ ok: false, error: "This trip can't be changed here any more. Message us on WhatsApp and we'll help." }, 409);
  }

  // Only rows still unpaid at this moment (a payment landing meanwhile keeps its booking).
  const { data: done, error: upErr } = await db
    .from("bookings")
    .update({ status: "cancelled" })
    .in("id", ids)
    .eq("status", "pending_payment")
    .eq("amount_paid", 0)
    .eq("amount_held", 0)
    .select("id");
  if (upErr) return json({ ok: false, error: "Please try again in a moment." }, 503);
  const cancelled = (done ?? []).map((r) => r.id as string);
  if (cancelled.length) refreshDemand();
  if (cancelled.length) {
    await db.from("booking_events").insert(
      cancelled.map((id) => ({
        booking_id: id,
        actor_id: me.id,
        action: "status",
        before: { status: "pending_payment" },
        after: { status: "cancelled", reason: "The traveller withdrew the request before paying (app)." },
      })),
    );
  }
  if (cancelled.length !== ids.length) {
    return json({ ok: false, error: "Part of this trip was just paid. Message us on WhatsApp and we'll sort it out." }, 409);
  }
  return json({ ok: true });
}
