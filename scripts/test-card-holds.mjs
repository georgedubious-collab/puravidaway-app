/**
 * Card holds (Stripe, 2026-11-22; src/lib/cardHold.ts): when a held card is charged or released,
 * the Stripe metadata that lists the bookings, and what is still to pay online.
 *
 *   npm run test:card-holds        (Node 22.15+; Node runs the TypeScript directly)
 */
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const h = await import("../src/lib/cardHold.ts");

let pass = 0;
let fail = 0;
function check(name, ok) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}`);
  }
}

const day = 24 * 3600 * 1000;
const heldAt = new Date("2026-12-01T12:00:00Z");
const line = (id, status, hasDriver, cents = 10000) => ({ paymentId: `p${id}`, bookingId: `b${id}`, amountCents: cents, bookingStatus: status, hasDriver });

// Waiting for drivers.
check("no driver yet, day 1 → wait", h.decideHold([line(1, "pending_bids", false)], heldAt, new Date(heldAt.getTime() + day)).action === "wait");
check("one of two rides without driver → wait", h.decideHold([line(1, "confirmed", true), line(2, "pending_bids", false)], heldAt, new Date(heldAt.getTime() + 2 * day)).action === "wait");
check("no lines → wait", h.decideHold([], heldAt, heldAt).action === "wait");

// Every ride has a driver → charge all of it.
{
  const d = h.decideHold([line(1, "confirmed", true, 12000), line(2, "confirmed", true, 8000)], heldAt, new Date(heldAt.getTime() + 3600_000));
  check("all drivers → charge", d.action === "charge" && d.why === "drivers");
  check("all drivers → full amount", d.action === "charge" && d.chargeCents === 20000 && d.charge.length === 2 && d.release.length === 0);
}

// Day 6: charge even without a driver.
{
  const d = h.decideHold([line(1, "pending_bids", false)], heldAt, new Date(heldAt.getTime() + 6 * day));
  check("day 6 without driver → charge (deadline)", d.action === "charge" && d.why === "deadline" && d.chargeCents === 10000);
  check("5 days 23 h → still wait", h.decideHold([line(1, "pending_bids", false)], heldAt, new Date(heldAt.getTime() + 6 * day - 3600_000)).action === "wait");
}

// Cancellations.
check("all cancelled → release", h.decideHold([line(1, "cancelled", false), line(2, "cancelled", true)], heldAt, heldAt).action === "release");
{
  const d = h.decideHold([line(1, "cancelled", false, 5000), line(2, "confirmed", true, 7000)], heldAt, heldAt);
  check("one cancelled, other has driver → charge only the other", d.action === "charge" && d.chargeCents === 7000 && d.charge[0] === "p2" && d.release[0] === "p1");
}
check("cancelled + other waiting → wait", h.decideHold([line(1, "cancelled", false), line(2, "pending_bids", false)], heldAt, heldAt).action === "wait");

// Never more than the booking still owes (price lowered after the hold, 2026-12-15).
{
  const owed = (l, cents) => ({ ...l, owedCents: cents });
  const d = h.decideHold([owed(line(1, "confirmed", true, 20000), 15000)], heldAt, heldAt);
  check("price lowered $200 → $150 while held → charge $150", d.action === "charge" && d.chargeCents === 15000 && d.chargedCents.p1 === 15000);
  const up = h.decideHold([owed(line(1, "confirmed", true, 20000), 25000)], heldAt, heldAt);
  check("price raised → charge only the hold ($200), the rest is still to pay", up.action === "charge" && up.chargeCents === 20000);
  const two = h.decideHold([owed(line(1, "confirmed", true, 12000), 5000), owed(line(2, "confirmed", true, 8000), 8000)], heldAt, heldAt);
  check("two rides, one lowered → each capped on its own", two.action === "charge" && two.chargeCents === 13000 && two.chargedCents.p1 === 5000 && two.chargedCents.p2 === 8000);
  const paid = h.decideHold([owed(line(1, "confirmed", true, 10000), 0)], heldAt, heldAt);
  check("already fully received another way → release, charge nothing", paid.action === "release");
  const mixed = h.decideHold([owed(line(1, "confirmed", true, 10000), 0), owed(line(2, "confirmed", true, 7000), 7000)], heldAt, heldAt);
  check("one ride already paid → charge the other, release the paid one", mixed.action === "charge" && mixed.chargeCents === 7000 && mixed.charge.length === 1 && mixed.release[0] === "p1");
  const sameBooking = h.decideHold([{ ...owed(line(1, "confirmed", true, 10000), 10000), paymentId: "pa" }, { ...owed(line(1, "confirmed", true, 10000), 10000), paymentId: "pb" }], heldAt, heldAt);
  check("two holds on one booking → charged once in total", sameBooking.action === "charge" && sameBooking.chargeCents === 10000);
  const noCap = h.decideHold([line(1, "confirmed", true, 9000)], heldAt, heldAt);
  check("owed unknown → the full hold, as before", noCap.action === "charge" && noCap.chargeCents === 9000);
}

// Deadline helper.
check("deadline = held + 6 days", h.holdDeadline(heldAt).getTime() === heldAt.getTime() + 6 * day);

// Metadata round trip; junk ignored.
{
  const id1 = "11111111-1111-4111-8111-111111111111";
  const id2 = "22222222-2222-4222-8222-222222222222";
  const meta = { trip_id: "x", ...h.holdMetadata([{ bookingId: id1, cents: 12345 }, { bookingId: id2, cents: 1 }]) };
  const back = h.parseHoldMetadata(meta);
  check("metadata round trip", back.length === 2 && back[0].bookingId === id1 && back[0].cents === 12345 && back[1].cents === 1);
  check("metadata junk ignored", h.parseHoldMetadata({ b0: "not-a-uuid:100", b1: `${id1}:-5`, b2: `${id1}:1.5`, other: `${id1}:100` }).length === 0);
  check("metadata empty", h.parseHoldMetadata(null).length === 0);
}

// What is still to pay online.
check("online due = price − paid − held", h.onlineDueCents({ status: "pending_payment", payment_mode: "full_100", total_price: "273.70", amount_paid: "0", amount_held: "100" }) === 17370);
check("fully held → 0", h.onlineDueCents({ status: "pending_payment", payment_mode: "full_100", total_price: 100, amount_paid: 0, amount_held: 100 }) === 0);
check("cash booking → 0", h.onlineDueCents({ status: "pending_payment", payment_mode: "cash_driver", total_price: 100 }) === 0);
check("cancelled → 0", h.onlineDueCents({ status: "cancelled", payment_mode: "full_100", total_price: 100 }) === 0);
check("completed → 0", h.onlineDueCents({ status: "completed", payment_mode: "full_100", total_price: 100 }) === 0);
check("overpaid → 0", h.onlineDueCents({ status: "confirmed", payment_mode: "full_100", total_price: 100, amount_paid: 120 }) === 0);
check("old deposit booking counts as online", h.onlineDueCents({ status: "confirmed", payment_mode: "deposit_20", total_price: 50, amount_paid: 10 }) === 4000);

// The card fee of one payment, shared between its bookings (2026-12-19).
{
  const j = (a) => JSON.stringify(a);
  check("fee: one booking gets it all", j(h.splitFeeCents(567, [18500])) === "[567]");
  check("fee: two bookings, in proportion", j(h.splitFeeCents(900, [10000, 20000])) === "[300,600]");
  check("fee: leftover cents are handed out, total kept", h.splitFeeCents(100, [3333, 3333, 3334]).reduce((a, b) => a + b, 0) === 100);
  check("fee: a $0 line gets nothing", j(h.splitFeeCents(101, [0, 5000, 5000])) === "[0,51,50]");
  check("fee: no lines → nothing", j(h.splitFeeCents(50, [])) === "[]");
  check("fee: negative or broken fee → 0", j(h.splitFeeCents(-5, [100])) === "[0]" && j(h.splitFeeCents(NaN, [100])) === "[0]");
  const row = (status, ref, raw) => ({ status, provider_ref: ref, raw_payload: raw });
  check("booking fee: adds up charged card rows", j(h.cardFeeOf([row("succeeded", "pi_1", { fee_cents: 300 }), row("succeeded", "pi_2", { fee_cents: 45 })])) === j({ cents: 345, known: true }));
  check("booking fee: released and held rows don't count", j(h.cardFeeOf([row("released", "pi_1", { fee_cents: 300 }), row("authorized", "pi_2", null)])) === j({ cents: 0, known: true }));
  check("booking fee: a charged card row without a fee → not known", j(h.cardFeeOf([row("succeeded", "pi_1", { fee_cents: 300 }), row("succeeded", "pi_2", {})])) === j({ cents: 300, known: false }));
  check("booking fee: the test checkout (no Stripe) has no fee", j(h.cardFeeOf([row("succeeded", "test-abc", null)])) === j({ cents: 0, known: true }));
  check("booking fee: no payments → 0", j(h.cardFeeOf([])) === j({ cents: 0, known: true }));
  // Refunded in Stripe (2026-12-30): Stripe keeps its fee, so the fee still counts.
  check("booking fee: a card row refunded in Stripe still counts its fee", j(h.cardFeeOf([row("refunded", "pi_1", { fee_cents: 300 })])) === j({ cents: 300, known: true }));
}

// A refund made in Stripe, shared between the bookings of that payment (2026-12-30).
{
  const j = (a) => JSON.stringify(a);
  check("refund: one booking gets it all", j(h.splitRefundCents(14550, [15000])) === "[14550]");
  check("refund: two bookings, in proportion", j(h.splitRefundCents(14550, [10000, 5000])) === "[9700,4850]");
  check("refund: full refund = each booking's amount", j(h.splitRefundCents(15000, [10000, 5000])) === "[10000,5000]");
  check("refund: leftover cents are handed out, total kept", h.splitRefundCents(100, [3333, 3333, 3334]).reduce((a, b) => a + b, 0) === 100);
  check("refund: never more than the payment (Stripe can't, but just in case)", j(h.splitRefundCents(99999, [10000, 5000])) === "[10000,5000]");
  check("refund: negative or broken → 0", j(h.splitRefundCents(-5, [100])) === "[0]" && j(h.splitRefundCents(NaN, [100])) === "[0]");
  // Cancelled bookings first (2026-12-30 audit): owedCents = what a cancelled booking is owed, null = not cancelled here.
  const L = (cents, owedCents) => ({ cents, owedCents });
  check("refund: one ride of two cancelled → all of it to that ride", j(h.shareRefundCents(4845, [L(10000, null), L(5000, 4845)])) === "[0,4845]");
  check("refund: both cancelled, exactly what each is owed", j(h.shareRefundCents(14535, [L(10000, 9690), L(5000, 4845)])) === "[9690,4845]");
  check("refund: both cancelled, less than owed → in proportion to what each is owed", j(h.shareRefundCents(7000, [L(10000, 9690), L(5000, 4845)])) === "[4667,2333]");
  check("refund: only one cancelled ride is owed anything → it gets the refund", j(h.shareRefundCents(4845, [L(10000, 0), L(5000, 4845)])) === "[0,4845]");
  check("refund: more than owed → the cancelled rides, up to their payments", j(h.shareRefundCents(15000, [L(10000, 9690), L(5000, 4845)])) === "[10000,5000]");
  check("refund: more than owed stays on the cancelled ride before an active one", j(h.shareRefundCents(5000, [L(10000, null), L(5000, 4845)])) === "[0,5000]");
  check("refund: more than the cancelled ride's payment → the rest to the active one", j(h.shareRefundCents(6000, [L(10000, null), L(5000, 4845)])) === "[1000,5000]");
  check("refund: cancelled rides owed nothing → by price", j(h.shareRefundCents(3000, [L(10000, 0), L(5000, 0)])) === "[2000,1000]");
  check("refund: owed more than the payment → capped at the payment", j(h.shareRefundCents(9000, [L(6000, 10000), L(5000, null)])) === "[6000,3000]");
  check("refund: nobody cancelled → by price, as before", j(h.shareRefundCents(14550, [L(10000, null), L(5000, null)])) === "[9700,4850]");
  check("refund: never more than the payment, broken → 0", j(h.shareRefundCents(99999, [L(10000, null), L(5000, 4845)])) === "[10000,5000]" && j(h.shareRefundCents(NaN, [L(100, 50)])) === "[0]");
}

// Does a finished payment still match the trip? (a second payment is given back, 2026-12-19)
{
  const bk = (id, o = {}) => ({ id, trip_id: "t1", status: "pending_payment", payment_mode: "full_100", total_price: 100, amount_paid: 0, amount_held: 0, ...o });
  check("fits: pays exactly what is owed", h.paymentFits([{ bookingId: "a", cents: 10000 }], [bk("a")], "t1") === "fits");
  check("already paid → covered (a second payment)", h.paymentFits([{ bookingId: "a", cents: 10000 }], [bk("a", { amount_paid: 100 })], "t1") === "covered");
  check("already held → covered", h.paymentFits([{ bookingId: "a", cents: 10000 }], [bk("a", { amount_held: 100 })], "t1") === "covered");
  check("price went down while paying → mismatch", h.paymentFits([{ bookingId: "a", cents: 10000 }], [bk("a", { total_price: 80 })], "t1") === "mismatch");
  check("booking of another trip → never fits", h.paymentFits([{ bookingId: "a", cents: 10000 }], [bk("a", { trip_id: "t2" })], "t1") !== "fits");
  check("booking cancelled meanwhile → covered, given back", h.paymentFits([{ bookingId: "a", cents: 10000 }], [bk("a", { status: "cancelled" })], "t1") === "covered");
  check("two rides, one already paid → mismatch", h.paymentFits([{ bookingId: "a", cents: 10000 }, { bookingId: "b", cents: 10000 }], [bk("a", { amount_paid: 100 }), bk("b")], "t1") === "mismatch");
  check("no lines → never fits", h.paymentFits([], [], "t1") !== "fits");
  check("unknown booking → never fits", h.paymentFits([{ bookingId: "zz", cents: 100 }], [], "t1") !== "fits");

  // Before saving a charged payment (2026-12-19): a failed read or a missing booking is an error
  // (retry later, tell the team), never "covered" — that would refund a payment the trip owes.
  const one = [{ bookingId: "a", cents: 10000 }];
  check("outcome: fits", h.checkoutOutcome(one, [bk("a")], "t1") === "fits");
  check("outcome: second payment → covered", h.checkoutOutcome(one, [bk("a", { amount_paid: 100 })], "t1") === "covered");
  check("outcome: price went down → mismatch", h.checkoutOutcome(one, [bk("a", { total_price: 80 })], "t1") === "mismatch");
  check("outcome: bookings read failed → error", h.checkoutOutcome(one, null, "t1") === "error");
  check("outcome: booking row missing → error, not covered", h.checkoutOutcome(one, [], "t1") === "error");
  check(
    "outcome: one of two booking rows missing → error",
    h.checkoutOutcome([...one, { bookingId: "b", cents: 5000 }], [bk("a")], "t1") === "error",
  );
  check("outcome: no lines in Stripe's metadata → error", h.checkoutOutcome([], [bk("a")], "t1") === "error");

  // What the trip page says about a payment that was given back.
  check("given back, charged and refunded → refunded", h.unowedState("covered", false, true) === "refunded");
  check("mismatch, refunded → refunded too", h.unowedState("mismatch", false, true) === "refunded");
  check("charged but the refund failed → error (Stripe retries)", h.unowedState("covered", false, false) === "error");
  check("old hold, covered → held", h.unowedState("covered", true, false) === "held");
  check("old hold, mismatch → none", h.unowedState("mismatch", true, false) === "none");
}

// A traveller may change or cancel a request themselves only before any money (2026-12-29).
{
  const b = (o = {}) => ({ status: "pending_payment", payment_mode: "full_100", amount_paid: 0, amount_held: 0, ...o });
  check("unpaid online request → can cancel", h.unpaidRequestCancellable([b()], 0) === true);
  check("two unpaid rides on one trip → can cancel", h.unpaidRequestCancellable([b(), b()], 0) === true);
  check("paid → no", h.unpaidRequestCancellable([b({ amount_paid: 1 })], 0) === false);
  check("card held → no", h.unpaidRequestCancellable([b({ amount_held: "109.50" })], 0) === false);
  check("a payment row exists (webhook not applied yet) → no", h.unpaidRequestCancellable([b()], 1) === false);
  check("already confirmed by the team → no", h.unpaidRequestCancellable([b({ status: "confirmed" })], 0) === false);
  check("already cancelled → no", h.unpaidRequestCancellable([b({ status: "cancelled" })], 0) === false);
  check("cash booking → no (team handles it)", h.unpaidRequestCancellable([b({ payment_mode: "cash_driver" })], 0) === false);
  check("one paid and one unpaid on the trip → no", h.unpaidRequestCancellable([b(), b({ amount_paid: 50 })], 0) === false);
  check("no bookings → no", h.unpaidRequestCancellable([], 0) === false);
}

if (fail) {
  console.log(`${fail} failed, ${pass} passed`);
  process.exit(1);
}
console.log(`${pass} card-hold checks passed`);
