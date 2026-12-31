/**
 * Card payment rules (PROJECT.md §6.4).
 *
 * Since 2026-12-19 (Jorge) the card is CHARGED in full on the last booking step: no hold. One
 * Stripe payment covers every online-paid booking of that checkout. `paymentFits` decides whether
 * a finished payment still matches what the trip owes; one that doesn't (the trip was paid from
 * another page meanwhile, the price went down, the booking was cancelled) is refunded in full at
 * once and never saved.
 *
 * Card HOLDS (2026-11-22 to 2026-12-19) are no longer created. The rules for charging or
 * releasing one stay here for any hold still open, and so that going back is a one-line change:
 *   - every booking still on it (not cancelled) has a driver → charge them;
 *   - 6 days after the hold at the latest → charge what is still on it, driver or not (a card
 *     hold lasts 7 days; after that the money would be gone);
 *   - every booking on it was cancelled before that → release the hold, nothing is charged.
 * A booking cancelled while others go ahead is left out of the charge (Stripe releases the rest).
 *
 * Pure rules, no database or Stripe calls: src/lib/stripePayments.ts acts on the answer.
 * Tests: scripts/test-card-holds.mjs.
 */

/** Charge on day 6 at the latest (Stripe keeps a card hold for 7 days). */
export const HOLD_CHARGE_AFTER_DAYS = 6;

export interface HeldLine {
  /** The payment row (one per booking per Stripe payment). */
  paymentId: string;
  bookingId: string;
  amountCents: number;
  bookingStatus: string;
  hasDriver: boolean;
  /**
   * What the booking still owes today, in cents: its current price minus what was already
   * received (not counting holds). A hold is never charged above it, so a price the team lowered
   * after the card was held is what gets charged (2026-12-15). Left out: no cap.
   */
  owedCents?: number;
}

export type HoldDecision =
  | { action: "wait" }
  | { action: "release" }
  | {
      action: "charge";
      chargeCents: number;
      /** Payment rows charged, each with the cents actually charged (at most its held amount). */
      charge: string[];
      chargedCents: Record<string, number>;
      release: string[];
      why: "drivers" | "deadline";
    };

export function decideHold(lines: HeldLine[], heldAt: Date, now: Date): HoldDecision {
  if (lines.length === 0) return { action: "wait" };
  const active = lines.filter((l) => l.bookingStatus !== "cancelled");
  if (active.length === 0) return { action: "release" };
  const allDrivers = active.every((l) => l.hasDriver);
  const deadline = new Date(heldAt.getTime() + HOLD_CHARGE_AFTER_DAYS * 24 * 3600 * 1000);
  if (!allDrivers && now < deadline) return { action: "wait" };
  // Never more than each booking still owes (several rows of one booking share what it owes).
  const left = new Map<string, number>();
  const chargedCents: Record<string, number> = {};
  for (const l of active) {
    const owed = left.has(l.bookingId) ? left.get(l.bookingId)! : l.owedCents === undefined ? Infinity : Math.max(0, l.owedCents);
    const c = Math.max(0, Math.min(l.amountCents, owed));
    chargedCents[l.paymentId] = c;
    left.set(l.bookingId, owed - c);
  }
  const charge = active.filter((l) => chargedCents[l.paymentId] > 0).map((l) => l.paymentId);
  const chargeCents = charge.reduce((s, id) => s + chargedCents[id], 0);
  // Nothing left to charge (everything already received another way): release the hold.
  if (chargeCents === 0) return { action: "release" };
  return {
    action: "charge",
    chargeCents,
    charge,
    chargedCents: Object.fromEntries(charge.map((id) => [id, chargedCents[id]])),
    release: lines.filter((l) => !charge.includes(l.paymentId)).map((l) => l.paymentId),
    why: allDrivers ? "drivers" : "deadline",
  };
}

/** When the hold is charged at the latest (shown to the team and the traveller). */
export function holdDeadline(heldAt: Date): Date {
  return new Date(heldAt.getTime() + HOLD_CHARGE_AFTER_DAYS * 24 * 3600 * 1000);
}

/**
 * The bookings a checkout charges for, as Stripe metadata ("b0" = "<booking id>:<cents>").
 * Stripe allows 50 keys of up to 500 characters, so one key per booking is plenty.
 */
export function holdMetadata(lines: { bookingId: string; cents: number }[]): Record<string, string> {
  const out: Record<string, string> = {};
  lines.forEach((l, i) => {
    out[`b${i}`] = `${l.bookingId}:${l.cents}`;
  });
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseHoldMetadata(meta: Record<string, string> | null | undefined): { bookingId: string; cents: number }[] {
  const out: { bookingId: string; cents: number }[] = [];
  for (const [k, v] of Object.entries(meta ?? {})) {
    if (!/^b\d{1,2}$/.test(k)) continue;
    const [id, c] = String(v).split(":");
    const cents = Number(c);
    if (UUID.test(id ?? "") && Number.isInteger(cents) && cents > 0) out.push({ bookingId: id, cents });
  }
  return out;
}

/** What is still to pay online on one booking, in cents: price − received − held. Cash bookings: 0. */
export function onlineDueCents(b: {
  status: string;
  payment_mode: string | null;
  total_price: number | string;
  amount_paid?: number | string | null;
  amount_held?: number | string | null;
}): number {
  if (b.payment_mode === "cash_driver" || b.status === "cancelled" || b.status === "completed") return 0;
  const due = Math.round(Number(b.total_price) * 100) - Math.round(Number(b.amount_paid ?? 0) * 100) - Math.round(Number(b.amount_held ?? 0) * 100);
  return due > 0 ? due : 0;
}

/**
 * Stripe's fee for one payment, shared between the bookings it paid for in proportion to their
 * amounts. Whole cents that always add up to the fee (the leftover cents go to the first lines).
 */
export function splitFeeCents(feeCents: number, lineCents: number[]): number[] {
  const fee = Number.isFinite(feeCents) ? Math.max(0, Math.round(feeCents)) : 0;
  const total = lineCents.reduce((s, c) => s + Math.max(0, c), 0);
  if (lineCents.length === 0) return [];
  if (total === 0) return lineCents.map((_, i) => (i === 0 ? fee : 0));
  const out = lineCents.map((c) => Math.floor((fee * Math.max(0, c)) / total));
  let left = fee - out.reduce((s, c) => s + c, 0);
  for (let i = 0; left > 0; i = (i + 1) % out.length) {
    if (lineCents[i] > 0) {
      out[i]++;
      left--;
    }
  }
  return out;
}

/**
 * A refund made in Stripe (charge.refunded, 2026-12-30), shared between the bookings of that
 * payment in proportion to their amounts, like the fee. Whole cents that add up to the refund;
 * never more than the payment itself.
 */
export function splitRefundCents(refundedCents: number, lineCents: number[]): number[] {
  const total = lineCents.reduce((s, c) => s + Math.max(0, c), 0);
  const refunded = Number.isFinite(refundedCents) ? Math.min(total, Math.max(0, Math.round(refundedCents))) : 0;
  return splitFeeCents(refunded, lineCents);
}

/**
 * A refund made in Stripe on a payment that covered several bookings: whose money is it?
 * (2026-12-30 audit: one ride of two was cancelled and its refund was shared with the ride still on.)
 * `owedCents` = what a booking cancelled here is still owed (null = it is not cancelled here).
 *   1. The cancelled bookings first, up to what each is owed; a refund smaller than that is
 *      shared in proportion to what each is owed.
 *   2. Anything above goes to the cancelled bookings too, up to what each paid on this payment
 *      (the team refunded more than the policy said), in proportion to the room left.
 *   3. Only what is still left is shared between the other bookings, by price.
 * Whole cents that add up to the refund; never more than a booking paid on this payment.
 */
export function shareRefundCents(refundedCents: number, lines: { cents: number; owedCents: number | null }[]): number[] {
  const paid = lines.map((l) => Math.max(0, Math.round(l.cents)));
  const total = paid.reduce((s, c) => s + c, 0);
  let left = Number.isFinite(refundedCents) ? Math.min(total, Math.max(0, Math.round(refundedCents))) : 0;
  const out = lines.map(() => 0);
  /** Hands out up to `left` between the lines, in proportion to (and never above) `room`. */
  const give = (room: number[]) => {
    const sum = room.reduce((s, c) => s + c, 0);
    if (sum === 0 || left === 0) return;
    const part = sum <= left ? room : splitFeeCents(left, room);
    part.forEach((c, i) => (out[i] += c));
    left -= part.reduce((s, c) => s + c, 0);
  };
  give(lines.map((l, i) => (l.owedCents === null || !Number.isFinite(l.owedCents) ? 0 : Math.min(paid[i], Math.max(0, Math.round(l.owedCents))))));
  give(lines.map((l, i) => (l.owedCents === null ? 0 : paid[i] - out[i])));
  give(lines.map((l, i) => (l.owedCents === null ? paid[i] : 0)));
  return out;
}

/**
 * The card fee on one booking's payments, in cents: the saved fee of every charged card row
 * (also one refunded in Stripe since: Stripe keeps its fee when it refunds).
 * `known` is false when a charged Stripe row has no fee saved yet (the team looks it up in Stripe).
 */
export function cardFeeOf(rows: { status: string; provider_ref: string | null; raw_payload: unknown }[]): { cents: number; known: boolean } {
  let cents = 0;
  let known = true;
  for (const r of rows) {
    if ((r.status !== "succeeded" && r.status !== "refunded") || !/^pi_/.test(r.provider_ref ?? "")) continue;
    const fee = (r.raw_payload as { fee_cents?: unknown } | null)?.fee_cents;
    if (typeof fee === "number" && Number.isInteger(fee) && fee >= 0) cents += fee;
    else known = false;
  }
  return { cents, known };
}

/** The booking fields `paymentFits` reads (the same as `onlineDueCents`, plus the trip). */
export interface PayableBooking {
  id: string;
  trip_id: string | null;
  status: string;
  payment_mode: string | null;
  total_price: number | string;
  amount_paid?: number | string | null;
  amount_held?: number | string | null;
}

/**
 * Does a finished card payment still match the trip? `lines` = what the payment was for (from its
 * Stripe metadata); `bookings` = those bookings as they are now, before this payment is saved.
 *   - "fits": every line is for a booking of this trip and is at most what that booking still
 *     owes online → save it.
 *   - "covered": it doesn't fit and nothing is left to pay on those bookings (the trip was paid
 *     another way meanwhile: a second payment page, or the team recorded the money) → give it back.
 *   - "mismatch": it doesn't fit and something is still owed (the price changed, one booking was
 *     cancelled) → give it back; the trip page offers to pay what is really due.
 */
export function paymentFits(
  lines: { bookingId: string; cents: number }[],
  bookings: PayableBooking[],
  tripId: string,
): "fits" | "covered" | "mismatch" {
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const fits =
    lines.length > 0 &&
    lines.every((l) => {
      const b = byId.get(l.bookingId);
      return Boolean(b) && b!.trip_id === tripId && l.cents <= onlineDueCents(b!);
    });
  if (fits) return "fits";
  const covered = lines.every((l) => {
    const b = byId.get(l.bookingId);
    return !b || onlineDueCents(b) === 0;
  });
  return covered ? "covered" : "mismatch";
}

/**
 * `paymentFits` with the read results checked first (2026-12-19). `bookings` = null when reading
 * them failed. A failed read, a booking row that isn't there, or a payment whose Stripe metadata
 * names no booking is "error": nothing is saved or refunded, Stripe's webhook tries again later
 * and the team is told. Never "covered": that would refund a payment the trip really owes.
 */
export function checkoutOutcome(
  lines: { bookingId: string; cents: number }[],
  bookings: PayableBooking[] | null,
  tripId: string,
): "fits" | "covered" | "mismatch" | "error" {
  if (!bookings || lines.length === 0) return "error";
  const found = new Set(bookings.map((b) => b.id));
  if (lines.some((l) => !found.has(l.bookingId))) return "error";
  return paymentFits(lines, bookings, tripId);
}

/**
 * What a finished checkout means for the trip page (recordCheckout's answer):
 *   - "paid" / "held": saved (held = an old card hold, before 2026-12-19);
 *   - "refunded": a payment the trip didn't owe, refunded in full;
 *   - "error": a charged payment that couldn't be checked, saved or refunded yet. Stripe's webhook
 *     tries again; the page asks the traveller not to pay again;
 *   - "none": nothing to report (no payment, or not this trip's).
 */
export type CheckoutState = "held" | "paid" | "refunded" | "none" | "error";

/** The answer for a payment that was given back (`fit` covered or mismatch). */
export function unowedState(fit: "covered" | "mismatch", held: boolean, refunded: boolean): CheckoutState {
  if (held) return fit === "covered" ? "held" : "none";
  return refunded ? "refunded" : "error";
}

/**
 * Can the traveller change or cancel this trip's request themselves, from the "Request sent"
 * screen or the trip (Jorge, 2026-12-29)? Only while no money has moved: every booking still
 * waits for its online payment (pending_payment, paid in full by card), nothing paid or held,
 * and no payment row saved yet (`paymentRows`, so a payment the webhook is still applying
 * counts). Anything else (cash bookings, a confirmed ride, money received) goes through the
 * team and the Cancellation & Refund Policy.
 */
export function unpaidRequestCancellable(
  bookings: { status: string; payment_mode: string | null; amount_paid?: number | string | null; amount_held?: number | string | null }[],
  paymentRows: number,
): boolean {
  if (bookings.length === 0 || paymentRows > 0) return false;
  return bookings.every(
    (b) =>
      b.status === "pending_payment" &&
      b.payment_mode === "full_100" &&
      Math.round(Number(b.amount_paid ?? 0) * 100) === 0 &&
      Math.round(Number(b.amount_held ?? 0) * 100) === 0,
  );
}
