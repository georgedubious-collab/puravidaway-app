import "server-only";
import Stripe from "stripe";
import { decideHold, holdMetadata, onlineDueCents, parseHoldMetadata, paymentFits, splitFeeCents, type HeldLine, type PayableBooking } from "./cardHold";
import { ADMIN_EMAIL, SITE_URL } from "./email";
import { sendHeldNotices } from "./requestNotices";
import { createSupabaseAdminClient } from "./supabase/admin";
import { adminBookingPath, sendTeamAlert } from "./teamAlerts";
import { alertText } from "./teamAlertRules";

/**
 * Card payments with Stripe (Jorge, 2026-11-22; PROJECT.md §6.4). Server only: the secret key
 * (STRIPE_SECRET_KEY) never reaches a browser or the apps, and card numbers never touch our
 * servers or database — the traveller types them on Stripe's own page (Stripe Checkout).
 *
 * The flow (Jorge, 2026-12-19: the card is CHARGED in full at booking, no longer held first):
 *   1. startTripCheckout: a Stripe page for everything still to pay online on the trip.
 *   2. recordCheckout: back on the trip page (and from Stripe's webhook), one payment row per
 *      booking, status 'succeeded', and bookings.amount_paid goes up. Stripe's fee for the payment
 *      is saved on the rows (saveCardFees): a traveller who cancels in time gets the refund minus
 *      that fee (src/lib/refundPolicy.ts), because Stripe keeps it when we refund.
 *   3. settleTripHolds: only for cards HELD before 2026-12-19 (and still open): charge or release
 *      by the rules in src/lib/cardHold.ts — after the team assigns or cancels, and every hour.
 * Stripe TEST mode payments are stored with provider 'test' (no real money, "PRUEBA" chip).
 */

export const STRIPE_ENABLED = Boolean(process.env.STRIPE_SECRET_KEY);

let client: Stripe | null = null;
function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!key) return null;
  client ??= new Stripe(key);
  return client;
}

type Db = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

const SERVICE_NAME: Record<string, [string, string]> = {
  transfer: ["Private transfer", "Traslado privado"],
  day_tour: ["Day tour", "Tour de un día"],
};

export type StartResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * A Stripe payment page for what is still to pay online on this trip. `origin` is the site the
 * traveller is on (the preview or the live site): Stripe sends them back to its trip page.
 */
export async function startTripCheckout(tripToken: string, origin: string): Promise<StartResult> {
  const s = stripe();
  const db = createSupabaseAdminClient();
  if (!s || !db) return { ok: false, error: "Online payment isn't switched on yet. Please message us on WhatsApp." };
  const { data: trip } = await db.from("trips").select("id, guest_email, language").eq("access_token", tripToken).maybeSingle();
  if (!trip) return { ok: false, error: "We couldn't find that trip." };
  const { data: rows } = await db
    .from("bookings")
    .select("id, booking_ref, service_type, origin, destination, status, payment_mode, total_price, amount_paid, amount_held")
    .eq("trip_id", trip.id)
    .order("scheduled_at", { ascending: true });
  const due = (rows ?? []).map((b) => ({ b, cents: onlineDueCents(b) })).filter((x) => x.cents > 0);
  if (due.length === 0) return { ok: false, error: "There's nothing left to pay online on this trip." };
  const es = trip.language === "es";
  const refs = due.map((x) => x.b.booking_ref).join(", ");
  const meta = { trip_id: trip.id as string, ...holdMetadata(due.map((x) => ({ bookingId: x.b.id as string, cents: x.cents }))) };
  try {
    const session = await s.checkout.sessions.create({
      mode: "payment",
      // Cards only (Jorge, 2026-11-22): Apple Pay and Google Pay come with "card". Bank transfers,
      // Klarna, Cash App, Amazon Pay etc. stay off even if switched on in Stripe's dashboard: they
      // are US-only, settle days later, or cost more.
      allowed_payment_method_types: ["card"],
      locale: es ? "es" : "en",
      customer_email: trip.guest_email ?? undefined,
      line_items: due.map(({ b, cents }) => {
        const kind = SERVICE_NAME[b.service_type as string] ?? ["Trip", "Viaje"];
        const route = b.service_type === "transfer" && b.origin && b.destination ? ` · ${b.origin} → ${b.destination}` : "";
        return {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: cents,
            product_data: { name: `${kind[es ? 1 : 0]} ${b.booking_ref}${route}`.slice(0, 250) },
          },
        };
      }),
      // Charged at once (no capture_method: Stripe's default), since 2026-12-19.
      payment_intent_data: {
        description: `Costa Rica Private Transfers · ${refs}`.slice(0, 500),
        metadata: meta,
      },
      metadata: meta,
      // Short-lived page: an old tab can't pay a second time long after a newer payment.
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${origin}/trip/${tripToken}?paid={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/trip/${tripToken}?pay=cancelled`,
    });
    if (!session.url) return { ok: false, error: "We couldn't open the payment page. Please try again." };
    return { ok: true, url: session.url };
  } catch (e) {
    console.error("[stripe] checkout create failed", e instanceof Error ? e.message : e);
    return { ok: false, error: "We couldn't open the payment page. Please try again." };
  }
}

export type RecordResult = { state: "held" | "paid" | "none"; tripId?: string };

/**
 * Save a finished Stripe checkout: one payment row per booking ('authorized' while the card is
 * held), and the booking's held amount. Safe to call more than once (the return page and the
 * webhook both do): a payment already saved adds nothing. `tripId` = only accept that trip's.
 */
export async function recordCheckout(sessionId: string, tripId?: string): Promise<RecordResult> {
  const s = stripe();
  const db = createSupabaseAdminClient();
  if (!s || !db || !/^cs_[A-Za-z0-9_]{10,200}$/.test(sessionId)) return { state: "none" };
  let session: Stripe.Checkout.Session;
  try {
    session = await s.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent"] });
  } catch {
    return { state: "none" };
  }
  const forTrip = session.metadata?.trip_id;
  if (!forTrip || (tripId && forTrip !== tripId)) return { state: "none" };
  const pi = session.payment_intent;
  if (!pi || typeof pi === "string") return { state: "none" };
  if (pi.status !== "requires_capture" && pi.status !== "succeeded") return { state: "none", tripId: forTrip };

  const lines = parseHoldMetadata(session.metadata);
  const held = pi.status === "requires_capture";

  // A payment the trip doesn't owe (2026-12-15; charged payments since 2026-12-19): a traveller
  // who opened Stripe twice and paid from both pages, money the team recorded meanwhile, or a
  // price that went down while Stripe's page was open. Before saving a NEW payment, check that it
  // still fits what each booking owes today (paymentFits). If not, give it back at once instead of
  // saving it: a hold is released; a charge is refunded in full and the team is told.
  const alreadySaved = async () => Boolean((await db.from("payments").select("id").eq("provider_ref", pi.id).limit(1)).data?.length);
  if (!(await alreadySaved())) {
    const { data: rows } = await db
      .from("bookings")
      .select("id, trip_id, status, payment_mode, total_price, amount_paid, amount_held")
      .in("id", lines.map((l) => l.bookingId));
    const fit = paymentFits(lines, (rows ?? []) as PayableBooking[], forTrip);
    // The return page and the webhook can report the same payment at the same moment: if the
    // other one saved it while we were checking, it is not a duplicate. Look once more.
    if (fit !== "fits" && !(await alreadySaved())) {
      if (held) {
        try {
          await s.paymentIntents.cancel(pi.id);
        } catch (e) {
          console.error("[stripe] could not release a duplicate hold", pi.id, e instanceof Error ? e.message : e);
        }
      } else {
        let refunded = true;
        try {
          await s.refunds.create({ payment_intent: pi.id }, { idempotencyKey: `unowed-${pi.id}` });
        } catch (e) {
          refunded = (e as { code?: string } | null)?.code === "charge_already_refunded";
          if (!refunded) console.error("[stripe] could not refund a payment the trip didn't owe", pi.id, e instanceof Error ? e.message : e);
        }
        await alertUnowedPayment(db, pi.id, lines.map((l) => l.bookingId), refunded);
      }
      // Nothing left to pay: the trip is covered by the other payment. Otherwise "none": the
      // trip page offers to pay what is really due.
      return { state: fit === "covered" ? (held ? "held" : "paid") : "none", tripId: forTrip };
    }
  }

  for (const l of lines) {
    const ins = await db
      .from("payments")
      .insert({
        booking_id: l.bookingId,
        provider: pi.livemode ? "stripe" : "test",
        provider_ref: pi.id,
        amount: l.cents / 100,
        type: "full",
        status: held ? "authorized" : "succeeded",
        raw_payload: { checkout_session: session.id, livemode: pi.livemode, card_hold: held },
      })
      .select("id");
    if (ins.error) {
      if (ins.error.code === "23505") continue; // already saved
      console.error("[stripe] payment row failed", ins.error.message);
      continue;
    }
    await addToBooking(db, l.bookingId, held ? { held: l.cents } : { paid: l.cents });
  }
  // The "new trip request" messages that waited for the card (src/lib/requestNotices.ts), once.
  await sendHeldNotices(forTrip);
  if (held) await settleTripHolds(forTrip);
  else await saveCardFees(db, s, pi.id);
  return { state: held ? "held" : "paid", tripId: forTrip };
}

/** Move money on the booking row: held up/down, paid up. Cents in, dollars stored. */
async function addToBooking(db: Db, bookingId: string, d: { held?: number; paid?: number }) {
  const { data: b } = await db.from("bookings").select("amount_held, amount_paid").eq("id", bookingId).maybeSingle();
  if (!b) return;
  const held = Math.max(0, Math.round(Number(b.amount_held ?? 0) * 100) + (d.held ?? 0));
  const paid = Math.round(Number(b.amount_paid ?? 0) * 100) + (d.paid ?? 0);
  await db.from("bookings").update({ amount_held: held / 100, amount_paid: paid / 100 }).eq("id", bookingId);
}

/**
 * Save Stripe's fee for one charged payment on its rows (raw_payload.fee_cents), split between the
 * bookings it paid for. The refund calculator takes it off a refund the traveller asked for in
 * time. Never throws: when Stripe has no fee yet, or the key may not read it, the rows stay
 * without one and ensureCardFees tries again when the team opens the booking.
 */
async function saveCardFees(db: Db, s: Stripe, intentId: string): Promise<void> {
  try {
    const { data: rows } = await db.from("payments").select("id, amount, raw_payload").eq("provider_ref", intentId).eq("status", "succeeded").order("id");
    const todo = rows ?? [];
    if (todo.length === 0 || todo.every((r) => Number.isInteger((r.raw_payload as { fee_cents?: unknown } | null)?.fee_cents))) return;
    const pi = await s.paymentIntents.retrieve(intentId, { expand: ["latest_charge.balance_transaction"] });
    const charge = pi.latest_charge;
    const bt = charge && typeof charge !== "string" ? charge.balance_transaction : null;
    if (!bt || typeof bt === "string" || bt.currency !== "usd") return;
    const parts = splitFeeCents(bt.fee, todo.map((r) => Math.round(Number(r.amount) * 100)));
    for (let i = 0; i < todo.length; i++) {
      const r = todo[i];
      await db
        .from("payments")
        .update({ raw_payload: { ...((r.raw_payload as Record<string, unknown> | null) ?? {}), fee_cents: parts[i] } })
        .eq("id", r.id);
    }
  } catch (e) {
    console.error("[stripe] could not read the card fee", intentId, e instanceof Error ? e.message : e);
  }
}

/** Fill in card fees still missing on one booking's charged payments (the team's booking page). */
export async function ensureCardFees(bookingId: string): Promise<void> {
  const s = stripe();
  const db = createSupabaseAdminClient();
  if (!s || !db) return;
  const { data } = await db.from("payments").select("provider_ref, raw_payload").eq("booking_id", bookingId).eq("status", "succeeded").like("provider_ref", "pi\\_%");
  const missing = new Set(
    (data ?? []).filter((r) => !Number.isInteger((r.raw_payload as { fee_cents?: unknown } | null)?.fee_cents)).map((r) => r.provider_ref as string),
  );
  for (const id of missing) await saveCardFees(db, s, id);
}

/**
 * Mark one held payment row charged or released; the booking's amounts follow. Once only.
 * `chargedCents`: when less than the hold was charged (the price went down after the card was
 * held), the row keeps the amount actually charged and the hold it came from in raw_payload.
 */
async function closeRow(db: Db, paymentId: string, to: "succeeded" | "released", chargedCents?: number) {
  const { data: before } = await db.from("payments").select("amount, raw_payload").eq("id", paymentId).eq("status", "authorized").maybeSingle();
  if (!before) return; // someone else closed it already
  const heldCents = Math.round(Number(before.amount) * 100);
  const charged = to === "succeeded" ? Math.min(heldCents, chargedCents ?? heldCents) : 0;
  const lower = to === "succeeded" && charged < heldCents;
  const { data } = await db
    .from("payments")
    .update({
      status: to,
      ...(lower
        ? { amount: charged / 100, raw_payload: { ...((before.raw_payload as Record<string, unknown> | null) ?? {}), held_cents: heldCents } }
        : {}),
    })
    .eq("id", paymentId)
    .eq("status", "authorized")
    .select("booking_id");
  const row = data?.[0];
  if (!row) return; // closed in between by another run
  await addToBooking(db, row.booking_id as string, to === "succeeded" ? { held: -heldCents, paid: charged } : { held: -heldCents });
}

/**
 * A card hold expired before it was charged: the team gets one alert per Stripe payment (push +
 * email). The bookings already show "to pay" again; someone has to ask the traveller to pay.
 */
async function alertHoldExpired(db: Db, intentId: string, bookingIds: string[]) {
  try {
    const { data } = await db
      .from("bookings")
      .select("id, booking_ref, origin, destination, scheduled_at")
      .in("id", [...new Set(bookingIds)])
      .order("scheduled_at", { ascending: true });
    const first = data?.[0];
    if (!first) return;
    const refs = (data ?? []).map((b) => b.booking_ref as string).join(", ");
    const route = first.origin && first.destination ? `${first.origin} → ${first.destination}` : "";
    const text = alertText("payment_problem", { ref: refs, route, when: "" });
    const url = adminBookingPath(first.id as string);
    await sendTeamAlert("payment_problem", {
      dedupeKey: `hold-expired-${intentId}`,
      push: { ...text, url },
      email: ADMIN_EMAIL
        ? {
            to: ADMIN_EMAIL,
            subject: `Card hold expired before it was charged: ${refs}`.slice(0, 150),
            lines: [
              `The card hold for ${refs} expired before it could be charged, so nothing was collected.`,
              "The booking shows \"to pay\" again. Ask the traveller to pay from their trip page, or collect another way, before the ride.",
              `Stripe payment: ${intentId}`,
            ],
            button: { label: "Open the booking", url: `${SITE_URL}${url}` },
          }
        : null,
    });
  } catch (e) {
    console.error("[stripe] hold-expired alert failed", e instanceof Error ? e.message : e);
  }
}

/**
 * A card payment the trip didn't owe came in and was (or could not be) refunded: the team gets
 * one alert per Stripe payment (push + email), so someone checks Stripe and tells the traveller.
 */
async function alertUnowedPayment(db: Db, intentId: string, bookingIds: string[], refunded: boolean) {
  try {
    const { data } = await db
      .from("bookings")
      .select("id, booking_ref, origin, destination, scheduled_at")
      .in("id", [...new Set(bookingIds)])
      .order("scheduled_at", { ascending: true });
    const first = data?.[0];
    if (!first) return;
    const refs = (data ?? []).map((b) => b.booking_ref as string).join(", ");
    const route = first.origin && first.destination ? `${first.origin} → ${first.destination}` : "";
    const text = alertText("payment_problem", { ref: refs, route, when: "", reason: refunded ? "double_refunded" : "double_refund_failed" });
    const url = adminBookingPath(first.id as string);
    await sendTeamAlert("payment_problem", {
      dedupeKey: `unowed-${intentId}`,
      push: { ...text, url },
      email: ADMIN_EMAIL
        ? {
            to: ADMIN_EMAIL,
            subject: `${refunded ? "Second card payment refunded" : "Second card payment NOT refunded"}: ${refs}`.slice(0, 150),
            lines: [
              `A card payment came in for ${refs} that the trip didn't owe (it was already paid, or the price changed while the payment page was open).`,
              refunded
                ? "It was refunded in full automatically and not added to the booking. Check it in Stripe and let the traveller know; their bank may take a few days to show the refund."
                : "It could NOT be refunded automatically and was not added to the booking. Refund it by hand in Stripe.",
              `Stripe payment: ${intentId}`,
            ],
            button: { label: "Open the booking", url: `${SITE_URL}${url}` },
          }
        : null,
    });
  } catch (e) {
    console.error("[stripe] unowed-payment alert failed", e instanceof Error ? e.message : e);
  }
}

/**
 * Charge or release the card holds on one trip (or on every trip with a hold, when no trip is
 * given: the hourly job). Rules: src/lib/cardHold.ts. Errors are logged, never thrown, so the
 * team's save never fails because of Stripe; the next hourly run tries again.
 */
export async function settleTripHolds(tripId?: string, now = new Date()): Promise<{ charged: number; released: number; errors: number }> {
  const out = { charged: 0, released: 0, errors: 0 };
  const s = stripe();
  const db = createSupabaseAdminClient();
  if (!s || !db) return out;
  let q = db
    .from("payments")
    .select("id, booking_id, amount, provider_ref, created_at, bookings!inner(trip_id, status, assigned_driver_id, total_price, amount_paid)")
    .eq("status", "authorized")
    .like("provider_ref", "pi\\_%");
  if (tripId) q = q.eq("bookings.trip_id", tripId);
  const { data, error } = await q.limit(1000);
  if (error) {
    console.error("[stripe] holds query failed", error.message);
    return { ...out, errors: 1 };
  }
  const byIntent = new Map<string, { lines: HeldLine[]; heldAt: Date }>();
  for (const r of data ?? []) {
    const b = (Array.isArray(r.bookings) ? r.bookings[0] : r.bookings) as {
      status: string;
      assigned_driver_id: string | null;
      total_price: number | string | null;
      amount_paid: number | string | null;
    } | null;
    const key = r.provider_ref as string;
    const g = byIntent.get(key) ?? { lines: [], heldAt: new Date(r.created_at as string) };
    const at = new Date(r.created_at as string);
    if (at < g.heldAt) g.heldAt = at;
    g.lines.push({
      paymentId: r.id as string,
      bookingId: r.booking_id as string,
      amountCents: Math.round(Number(r.amount) * 100),
      bookingStatus: b?.status ?? "cancelled",
      hasDriver: Boolean(b?.assigned_driver_id),
      // The booking's price today minus what was already received: a price lowered after the
      // card was held is what gets charged, never the old one.
      owedCents: b ? Math.round(Number(b.total_price ?? 0) * 100) - Math.round(Number(b.amount_paid ?? 0) * 100) : 0,
    });
    byIntent.set(key, g);
  }
  for (const [intentId, g] of byIntent) {
    const d = decideHold(g.lines, g.heldAt, now);
    if (d.action === "wait") continue;
    try {
      if (d.action === "release") {
        await s.paymentIntents.cancel(intentId).catch(async (e) => {
          // Already released (expired, or by hand in Stripe): fine, record it.
          const pi = await s.paymentIntents.retrieve(intentId);
          if (pi.status !== "canceled") throw e;
        });
        for (const l of g.lines) await closeRow(db, l.paymentId, "released");
        out.released++;
      } else {
        const pi = await s.paymentIntents.retrieve(intentId);
        if (pi.status === "requires_capture") await s.paymentIntents.capture(intentId, { amount_to_capture: d.chargeCents });
        else if (pi.status === "canceled") {
          // The hold ran out before it could be charged: the trip shows "to pay" again, and the
          // team is told (the traveller has to pay again, or the ride runs unpaid).
          console.error("[stripe] hold expired before charge", intentId);
          for (const l of g.lines) await closeRow(db, l.paymentId, "released");
          await alertHoldExpired(db, intentId, g.lines.map((l) => l.bookingId));
          out.errors++;
          continue;
        }
        for (const id of d.charge) await closeRow(db, id, "succeeded", d.chargedCents[id]);
        for (const id of d.release) await closeRow(db, id, "released");
        out.charged++;
      }
    } catch (e) {
      console.error("[stripe] settle failed", intentId, e instanceof Error ? e.message : e);
      out.errors++;
    }
  }
  return out;
}

/**
 * Stripe's webhook (/api/stripe/webhook): a finished checkout is saved even if the traveller
 * closed the page before coming back. Needs STRIPE_WEBHOOK_SECRET. Returns false for a bad signature.
 */
export async function handleStripeWebhook(body: string, signature: string): Promise<boolean> {
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  if (!s || !secret) return false;
  let event: Stripe.Event;
  try {
    event = s.webhooks.constructEvent(body, signature, secret);
  } catch {
    return false;
  }
  if (event.type === "checkout.session.completed") {
    await recordCheckout(event.data.object.id);
  } else if (event.type === "payment_intent.canceled") {
    // A hold released in Stripe's dashboard or expired: the rows follow.
    const pi = event.data.object;
    const db = createSupabaseAdminClient();
    if (db) {
      const { data } = await db.from("payments").select("id, booking_id").eq("provider_ref", pi.id).eq("status", "authorized");
      for (const r of data ?? []) await closeRow(db, r.id as string, "released");
      // Stripe cancels a hold "automatic"-ally when it runs out: tell the team (our own releases
      // and the dashboard's carry no reason or another one, and need no alert).
      if (data?.length && pi.cancellation_reason === "automatic")
        await alertHoldExpired(db, pi.id, data.map((r) => r.booking_id as string));
    }
  }
  return true;
}
