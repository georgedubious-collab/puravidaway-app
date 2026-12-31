import "server-only";
import Stripe from "stripe";
import {
  checkoutOutcome,
  decideHold,
  holdMetadata,
  onlineDueCents,
  parseHoldMetadata,
  splitFeeCents,
  shareRefundCents,
  unowedState,
  type CheckoutState,
  type HeldLine,
  type PayableBooking,
} from "./cardHold";
import { todayInCostaRica } from "./dates";
import { refreshDemand } from "./demandRefresh";
import { ADMIN_EMAIL, SITE_URL } from "./email";
import { sendRefundSentNotice } from "./refundNotices";
import { saveRefundPaid } from "./refundPaid";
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
 *   3. recordStripeRefund (2026-12-30): a refund the team makes in Stripe's dashboard is recorded
 *      on the cancelled bookings ("refund paid", by card) from Stripe's charge.refunded event.
 *   4. settleTripHolds: only for cards HELD before 2026-12-19 (and still open): charge or release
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
      // US dollars only (Jorge, 2026-12-29): Stripe's Adaptive Pricing offered colones and other
      // local currencies with a 2–4% markup for the traveller. Off here as well as in Stripe's
      // dashboard, so a dashboard change can't bring it back.
      adaptive_pricing: { enabled: false },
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

/** recordCheckout's answer: see CheckoutState (src/lib/cardHold.ts). */
export type RecordResult = { state: CheckoutState; tripId?: string };

/**
 * Save a finished Stripe checkout: one payment row per booking ('authorized' while the card is
 * held), and the booking's paid (or held) amount. Safe to call more than once (the return page and
 * the webhook both do): a payment row already saved is skipped and its amount not added again.
 * `tripId` = only accept that trip's.
 *
 * "error" (2026-12-19): Stripe or the database failed part-way. Nothing is refunded; Stripe's
 * webhook gets an error answer and tries again later, the trip page asks the traveller not to pay
 * again, and the team gets one alert per payment when it was charged but not saved.
 */
export async function recordCheckout(sessionId: string, tripId?: string): Promise<RecordResult> {
  const s = stripe();
  if (!s || !/^cs_[A-Za-z0-9_]{10,200}$/.test(sessionId)) return { state: "none" };
  const db = createSupabaseAdminClient();
  if (!db) return { state: "error" };
  let session: Stripe.Checkout.Session;
  try {
    // latest_charge: to see whether this payment was already refunded (below).
    session = await s.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge"] });
  } catch (e) {
    // An unknown checkout (an old or made-up link) is nothing to report; anything else is a
    // failure to try again.
    const err = e as { statusCode?: number; code?: string } | null;
    if (err?.statusCode === 404 || err?.code === "resource_missing") return { state: "none" };
    console.error("[stripe] could not read the checkout", sessionId, e instanceof Error ? e.message : e);
    return { state: "error" };
  }
  const forTrip = session.metadata?.trip_id;
  if (!forTrip || (tripId && forTrip !== tripId)) return { state: "none" };
  const pi = session.payment_intent;
  if (!pi || typeof pi === "string") return { state: "none" };
  if (pi.status !== "requires_capture" && pi.status !== "succeeded") return { state: "none", tripId: forTrip };

  const lines = parseHoldMetadata(session.metadata);
  const held = pi.status === "requires_capture";

  // Stripe charged (or held) the card but we couldn't save it: one alert per payment, then "error".
  const saveFailed = async (why: string): Promise<RecordResult> => {
    console.error("[stripe] payment not saved", pi.id, why);
    await alertSaveFailed(db, pi.id, lines.map((l) => l.bookingId), why);
    return { state: "error", tripId: forTrip };
  };
  // null = the read failed.
  const alreadySaved = async (): Promise<boolean | null> => {
    const { data, error } = await db.from("payments").select("id").eq("provider_ref", pi.id).limit(1);
    return error ? null : Boolean(data?.length);
  };

  // A payment the trip doesn't owe (2026-12-15; charged payments since 2026-12-19): a traveller
  // who opened Stripe twice and paid from both pages, money the team recorded meanwhile, or a
  // price that went down while Stripe's page was open. Before saving a NEW payment, check that it
  // still fits what each booking owes today (checkoutOutcome). If not, give it back at once instead
  // of saving it: a hold is released; a charge is refunded in full and the team is told.
  const saved = await alreadySaved();
  if (saved === null) return saveFailed("could not check the payments table");
  if (!saved) {
    // Already refunded (2026-12-19): a payment given back above, reported again later (an old
    // return link reloaded once the trip owes that amount again). It is never saved as paid.
    const charge = pi.latest_charge;
    if (!held && charge && typeof charge !== "string" && charge.amount_refunded > 0) return { state: "refunded", tripId: forTrip };
    const read = await db
      .from("bookings")
      .select("id, trip_id, status, payment_mode, total_price, amount_paid, amount_held")
      .in("id", lines.map((l) => l.bookingId));
    const fit = checkoutOutcome(lines, read.error ? null : ((read.data ?? []) as PayableBooking[]), forTrip);
    if (fit === "error") return saveFailed(read.error ? `could not read the bookings: ${read.error.message}` : "a booking on the payment was not found");
    // The return page and the webhook can report the same payment at the same moment: if the
    // other one saved it while we were checking, it is not a duplicate. Look once more.
    const savedMeanwhile = fit === "fits" ? false : await alreadySaved();
    if (savedMeanwhile === null) return saveFailed("could not check the payments table");
    if (fit !== "fits" && !savedMeanwhile) {
      let refunded = false;
      if (held) {
        try {
          await s.paymentIntents.cancel(pi.id);
        } catch (e) {
          console.error("[stripe] could not release a duplicate hold", pi.id, e instanceof Error ? e.message : e);
        }
      } else {
        refunded = true;
        try {
          await s.refunds.create({ payment_intent: pi.id }, { idempotencyKey: `unowed-${pi.id}` });
        } catch (e) {
          refunded = (e as { code?: string } | null)?.code === "charge_already_refunded";
          if (!refunded) console.error("[stripe] could not refund a payment the trip didn't owe", pi.id, e instanceof Error ? e.message : e);
        }
        await alertUnowedPayment(db, pi.id, lines.map((l) => l.bookingId), refunded);
      }
      // A charge: "refunded" (the trip page says so, and offers to pay anything really due), or
      // "error" when the refund failed (the team was told; Stripe's webhook tries again).
      return { state: unowedState(fit, held, refunded), tripId: forTrip };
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
      // Already saved (by an earlier try, or the other of page/webhook): its amount was added
      // then, so it is not added again.
      if (ins.error.code === "23505") continue;
      return saveFailed(`payment row for booking ${l.bookingId}: ${ins.error.message}`);
    }
    if (!(await addToBooking(db, l.bookingId, held ? { held: l.cents } : { paid: l.cents }))) {
      // Take the row back out, so the next try saves it AND adds its amount (a row that is
      // already there is skipped, amount and all).
      const del = await db.from("payments").delete().eq("booking_id", l.bookingId).eq("provider_ref", pi.id);
      return saveFailed(
        `booking ${l.bookingId}: amount not added` +
          (del.error ? ` and its payment row could not be removed (${del.error.message}): add the amount to the booking by hand` : ""),
      );
    }
  }
  // The "new trip request" messages that waited for the card (src/lib/requestNotices.ts), once.
  await sendHeldNotices(forTrip);
  if (held) await settleTripHolds(forTrip);
  else await saveCardFees(db, s, pi.id);
  return { state: held ? "held" : "paid", tripId: forTrip };
}

/**
 * Move money on the booking row: held up/down, paid up. Cents in, dollars stored. False when the
 * booking couldn't be read or updated (nothing changed).
 */
async function addToBooking(db: Db, bookingId: string, d: { held?: number; paid?: number }): Promise<boolean> {
  const { data: b, error } = await db.from("bookings").select("amount_held, amount_paid").eq("id", bookingId).maybeSingle();
  if (error || !b) {
    console.error("[stripe] booking not read", bookingId, error?.message ?? "not found");
    return false;
  }
  const held = Math.max(0, Math.round(Number(b.amount_held ?? 0) * 100) + (d.held ?? 0));
  const paid = Math.round(Number(b.amount_paid ?? 0) * 100) + (d.paid ?? 0);
  const up = await db.from("bookings").update({ amount_held: held / 100, amount_paid: paid / 100 }).eq("id", bookingId);
  if (up.error) {
    console.error("[stripe] booking amount not saved", bookingId, up.error.message);
    return false;
  }
  // A paid request now counts towards its day (busy-day pricing).
  if (d.paid) refreshDemand();
  return true;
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
            lang: "es",
            subject: `Retención de tarjeta vencida sin cobrar: ${refs}`.slice(0, 150),
            lines: [
              `La retención de la tarjeta de ${refs} venció antes de poder cobrarse, así que no se cobró nada.`,
              "La reserva vuelve a mostrar \"por pagar\". Pida al viajero que pague desde la página de su viaje, o cobre de otra forma, antes del viaje.",
              `Pago en Stripe: ${intentId}`,
            ],
            button: { label: "Abrir la reserva", url: `${SITE_URL}${url}` },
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
            lang: "es",
            subject: `${refunded ? "Segundo pago con tarjeta devuelto" : "Segundo pago con tarjeta SIN devolver"}: ${refs}`.slice(0, 150),
            lines: [
              `Llegó un pago con tarjeta para ${refs} que el viaje no debía (ya estaba pagado, o el precio cambió con la página de pago abierta).`,
              refunded
                ? "Se devolvió completo automáticamente y no se sumó a la reserva. Revíselo en Stripe y avise al viajero; su banco puede tardar unos días en mostrar la devolución."
                : "NO se pudo devolver automáticamente y no se sumó a la reserva. Devuélvalo a mano en Stripe.",
              `Pago en Stripe: ${intentId}`,
            ],
            button: { label: "Abrir la reserva", url: `${SITE_URL}${url}` },
          }
        : null,
    });
  } catch (e) {
    console.error("[stripe] unowed-payment alert failed", e instanceof Error ? e.message : e);
  }
}

/**
 * Stripe took a card payment but it couldn't be saved on the booking (2026-12-19): the team gets
 * one alert per Stripe payment (push + email), even if the booking details can't be read.
 * Stripe's webhook keeps trying to save it; the traveller must not be charged again.
 */
async function alertSaveFailed(db: Db, intentId: string, bookingIds: string[], why: string) {
  try {
    const ids = [...new Set(bookingIds)];
    const { data } = ids.length
      ? await db.from("bookings").select("id, booking_ref, origin, destination, scheduled_at").in("id", ids).order("scheduled_at", { ascending: true })
      : { data: null };
    const first = data?.[0];
    const refs = data?.length ? data.map((b) => b.booking_ref as string).join(", ") : "?";
    const route = first?.origin && first?.destination ? `${first.origin} → ${first.destination}` : "";
    const text = alertText("payment_problem", { ref: refs, route, when: "", reason: "save_failed" });
    const bookingId = (first?.id as string | undefined) ?? ids[0];
    const url = bookingId ? adminBookingPath(bookingId) : "/admin";
    await sendTeamAlert("payment_problem", {
      dedupeKey: `save-failed-${intentId}`,
      push: { ...text, url },
      email: ADMIN_EMAIL
        ? {
            to: ADMIN_EMAIL,
            lang: "es",
            subject: `Pago con tarjeta cobrado pero NO guardado: ${refs}`.slice(0, 150),
            lines: [
              `Un pago con tarjeta de ${refs} se cobró en Stripe, pero no se pudo guardar en la reserva.`,
              "Stripe lo sigue enviando al sitio y se guarda solo cuando se resuelva el problema. Si en una hora la reserva todavía dice \"por pagar\", revise el pago en Stripe y anótelo a mano. No le pida al viajero que pague de nuevo.",
              `Qué falló: ${why}`.slice(0, 300),
              `Pago en Stripe: ${intentId}`,
            ],
            button: { label: "Abrir la reserva", url: `${SITE_URL}${url}` },
          }
        : null,
    });
  } catch (e) {
    console.error("[stripe] save-failed alert failed", e instanceof Error ? e.message : e);
  }
}

/**
 * A refund made in Stripe's dashboard (charge.refunded, 2026-12-30): recorded on our bookings by
 * itself, so the team no longer types it in with "Mark refund as paid" (still there for SINPE,
 * transfer and cash). The refund is Stripe's total so far on that charge (amount_refunded), shared
 * between the bookings of the payment (shareRefundCents): the cancelled ones first, up to what
 * each is owed and then up to what each paid; only what is left over is shared between the
 * bookings not cancelled here, by price. So when one ride of two is cancelled and refunded, the
 * whole refund is that ride's and the ride still on raises no alert. The shares are SET, never
 * added: the same event twice, or a second event for a further partial refund, ends with the
 * stored values matching Stripe's total.
 *   - A cancelled booking (it has a booking_refunds row): refund paid = its share, today (Costa
 *     Rica), by card. A refund the team already recorded with another amount is left alone and
 *     the team is told; so is one larger than what the booking received. The traveller is
 *     emailed "your refund has been sent" for what this event added (2026-12-31), once: the save
 *     only counts if the amount recorded is still the one read above (src/lib/refundPaid.ts), so
 *     the same event delivered twice sends one email.
 *   - A booking NOT cancelled in our admin: never cancelled automatically; the team is told.
 *   - The payment row: raw_payload.refunded_cents = the share; status 'refunded' once the whole
 *     charge is refunded ('succeeded' while partly refunded).
 * A payment refunded as "not owed" (recordCheckout) was never saved: no rows, nothing to do.
 * False = a database step failed: the webhook answers 500 and Stripe sends the event again.
 */
async function recordStripeRefund(db: Db, charge: Stripe.Charge): Promise<boolean> {
  const intentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!intentId) return true;
  const refundedCents = Number.isInteger(charge.amount_refunded) ? Math.max(0, charge.amount_refunded) : 0;
  const read = await db
    .from("payments")
    .select("id, booking_id, amount, status, raw_payload")
    .eq("provider_ref", intentId)
    .in("status", ["succeeded", "refunded"])
    .order("id");
  if (read.error) {
    console.error("[stripe] refund: payments not read", intentId, read.error.message);
    return false;
  }
  const rows = (read.data ?? []).map((r) => {
    const raw = (r.raw_payload as Record<string, unknown> | null) ?? {};
    const prev = Number.isInteger(raw.refunded_cents) ? (raw.refunded_cents as number) : 0;
    return { id: r.id as string, bookingId: r.booking_id as string, cents: Math.round(Number(r.amount) * 100), status: r.status as string, raw, prev };
  });
  if (rows.length === 0) return true;
  // Stripe may deliver an older event after a newer one: a refund only grows, so a smaller total
  // than the one already stored is out of date.
  if (refundedCents < rows.reduce((s, r) => s + r.prev, 0)) return true;
  const totalCents = rows.reduce((s, r) => s + r.cents, 0);
  const full = charge.refunded === true || refundedCents >= totalCents;
  const ids = [...new Set(rows.map((r) => r.bookingId))];

  const [bookings, refunds, others] = await Promise.all([
    db.from("bookings").select("id, booking_ref, status, origin, destination, scheduled_at").in("id", ids).order("scheduled_at", { ascending: true }),
    db.from("booking_refunds").select("booking_id, amount_received, refund_due, refund_paid_amount").in("booking_id", ids),
    // The same bookings' other card payments (a booking paid in two goes): their refunds count too.
    db.from("payments").select("booking_id, provider_ref, raw_payload").in("booking_id", ids).in("status", ["succeeded", "refunded"]),
  ]);
  const failed = bookings.error ?? refunds.error ?? others.error;
  if (failed) {
    console.error("[stripe] refund: bookings not read", intentId, failed.message);
    return false;
  }
  const otherCents = (bookingId: string) =>
    (others.data ?? [])
      .filter((p) => p.booking_id === bookingId && p.provider_ref !== intentId && /^pi_/.test((p.provider_ref as string | null) ?? ""))
      .reduce((s, p) => {
        const c = (p.raw_payload as { refunded_cents?: unknown } | null)?.refunded_cents;
        return s + (typeof c === "number" && Number.isInteger(c) ? c : 0);
      }, 0);

  // Cancelled bookings (a refund row) come first: what each is still owed after the refunds of
  // its other card payments. A row without a usable "refund due" falls back to what it paid here.
  const shares = shareRefundCents(
    refundedCents,
    rows.map((r) => {
      const ref = (refunds.data ?? []).find((x) => x.booking_id === r.bookingId);
      if (!ref) return { cents: r.cents, owedCents: null };
      const due = ref.refund_due === null || ref.refund_due === undefined ? NaN : Math.round(Number(ref.refund_due) * 100);
      return { cents: r.cents, owedCents: Number.isFinite(due) ? Math.max(0, due - otherCents(r.bookingId)) : r.cents };
    }),
  );

  const active: string[] = [];
  const check: string[] = [];
  const today = todayInCostaRica();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const b = (bookings.data ?? []).find((x) => x.id === r.bookingId);
    const ref = (refunds.data ?? []).find((x) => x.booking_id === r.bookingId);
    const before = otherCents(r.bookingId) + r.prev;
    const after = otherCents(r.bookingId) + shares[i];
    if (!ref) {
      // Refunded in Stripe without cancelling here (or cancelled before refunds were recorded).
      if (b && shares[i] > 0) (b.status === "cancelled" ? check : active).push(r.bookingId);
    } else if (after > 0) {
      const recorded = ref.refund_paid_amount === null ? null : Math.round(Number(ref.refund_paid_amount) * 100);
      if (recorded !== after) {
        // Nothing recorded yet, or what this webhook recorded last time: Stripe's total replaces it.
        const ours = recorded === null || recorded === before;
        if (!ours || after > Math.round(Number(ref.amount_received ?? 0) * 100)) check.push(r.bookingId);
        else {
          const up = await saveRefundPaid(
            db,
            r.bookingId,
            { refund_paid_amount: after / 100, refund_paid_on: today, refund_method: "card" },
            recorded === null ? null : recorded / 100,
          );
          if (up.error) {
            console.error("[stripe] refund: refund paid not saved", r.bookingId, up.error);
            return false;
          }
          // Tell the traveller what this refund added (never throws; nothing when another
          // delivery of the same event saved it first).
          if (up.changed) await sendRefundSentNotice(r.bookingId, (after - (recorded ?? 0)) / 100, "card", null);
        }
      }
    }
    // The payment row last: a retry after a failure above still sees the old share.
    const status = full ? "refunded" : "succeeded";
    if (r.prev !== shares[i] || r.status !== status) {
      const up = await db.from("payments").update({ status, raw_payload: { ...r.raw, refunded_cents: shares[i] } }).eq("id", r.id);
      if (up.error) {
        console.error("[stripe] refund: payment row not saved", r.id, up.error.message);
        return false;
      }
    }
  }
  const list = (bookings.data ?? []) as BookingLine[];
  if (active.length) await alertStripeRefund(list.filter((b) => active.includes(b.id)), charge.id, refundedCents, "refund_active");
  if (check.length) await alertStripeRefund(list.filter((b) => check.includes(b.id)), charge.id, refundedCents, "refund_check");
  return true;
}

type BookingLine = { id: string; booking_ref: string; origin: string | null; destination: string | null };

/**
 * A refund made in Stripe that needs the team (2026-12-30): one alert per charge, refunded total
 * and reason (push + email). "refund_active": the booking is still active here (it was not
 * cancelled automatically); "refund_check": it couldn't be recorded on its own.
 */
async function alertStripeRefund(list: BookingLine[], chargeId: string, refundedCents: number, reason: "refund_active" | "refund_check") {
  try {
    const first = list[0];
    if (!first) return;
    const refs = list.map((b) => b.booking_ref).join(", ");
    const route = first.origin && first.destination ? `${first.origin} → ${first.destination}` : "";
    const text = alertText("payment_problem", { ref: refs, route, when: "", reason });
    const url = adminBookingPath(first.id);
    const total = `$${(refundedCents / 100).toFixed(2)}`;
    await sendTeamAlert("payment_problem", {
      dedupeKey: `stripe-refund-${reason}-${chargeId}-${refundedCents}`,
      push: { ...text, url },
      email: ADMIN_EMAIL
        ? {
            to: ADMIN_EMAIL,
            lang: "es",
            subject: `${reason === "refund_active" ? "Reembolso en Stripe, reserva todavía activa" : "Reembolso en Stripe sin anotar"}: ${refs}`.slice(0, 150),
            lines:
              reason === "refund_active"
                ? [
                    `Se hizo un reembolso con tarjeta en Stripe para ${refs} (${total} reembolsados en ese pago hasta ahora), pero la reserva sigue activa aquí.`,
                    "No se canceló automáticamente. Si el viaje no va, cancélelo en la página de la reserva; si cambió el precio, ajústelo ahí.",
                    `Cargo en Stripe: ${chargeId}`,
                  ]
                : [
                    `Se hizo un reembolso con tarjeta en Stripe para ${refs} (${total} reembolsados en ese pago hasta ahora), pero no se pudo anotar solo en la reserva.`,
                    "Ya se había anotado a mano otro monto de reembolso, el reembolso supera lo que recibió la reserva, o la reserva no tiene línea de reembolso. Revíselo y use \"Marcar reembolso como pagado\" si hace falta.",
                    `Cargo en Stripe: ${chargeId}`,
                  ],
            button: { label: "Abrir la reserva", url: `${SITE_URL}${url}` },
          }
        : null,
    });
  } catch (e) {
    console.error("[stripe] refund alert failed", e instanceof Error ? e.message : e);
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
 * closed the page before coming back, and a refund made in Stripe's dashboard is recorded on the
 * bookings (2026-12-30). Needs STRIPE_WEBHOOK_SECRET. Answers "bad_signature" for a call not
 * signed by Stripe, "retry" when a payment or refund couldn't be saved yet (the route answers with
 * an error, so Stripe sends it again later, for up to 3 days), otherwise "ok".
 */
export async function handleStripeWebhook(body: string, signature: string): Promise<"ok" | "bad_signature" | "retry"> {
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  if (!s || !secret) return "bad_signature";
  let event: Stripe.Event;
  try {
    event = s.webhooks.constructEvent(body, signature, secret);
  } catch {
    return "bad_signature";
  }
  if (event.type === "checkout.session.completed") {
    if ((await recordCheckout(event.data.object.id)).state === "error") return "retry";
  } else if (event.type === "charge.refunded") {
    const db = createSupabaseAdminClient();
    if (!db || !(await recordStripeRefund(db, event.data.object))) return "retry";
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
  return "ok";
}
