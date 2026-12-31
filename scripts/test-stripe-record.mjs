/**
 * Saving a finished Stripe card payment (src/lib/stripePayments.ts → recordCheckout and the
 * webhook), against a fake Stripe and a fake in-memory database, so every failure can be forced
 * (2026-12-19): a failure is "error" (Stripe's webhook answers 500 and tries again, the team gets
 * one alert), never "covered"/refunded and never a silent "paid"; a retry after a partial failure
 * adds each amount exactly once; a refunded payment is never saved. A refund made in Stripe's
 * dashboard (charge.refunded, 2026-12-30) is recorded on the cancelled bookings, never doubled,
 * and the traveller is told "your refund has been sent" once per refund, however often Stripe
 * delivers the event (2026-12-31).
 *
 *   npm run test:stripe-record        (Node 22.15+; Node runs the TypeScript directly)
 */
import { registerHooks } from "node:module";

// Stand-ins for the modules that talk to Stripe, Supabase, email and push.
const stub = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const STUBS = {
  "server-only": "",
  // The client is created once per process: forward to whichever fake the current test set up.
  stripe: "export default class { constructor() { return new Proxy({}, { get: (_, k) => globalThis.__fake.stripe[k] }); } }",
  "./supabase/admin": "export const createSupabaseAdminClient = () => globalThis.__fake.db;",
  "./teamAlerts":
    "export const adminBookingPath = (id) => `/admin/bookings/${id}`; export async function sendTeamAlert(kind, input) { globalThis.__fake.alerts.push({ kind, ...input }); return {}; }",
  "./requestNotices": "export async function sendHeldNotices() {}",
  // Busy-day pricing: a paid booking counts towards its day, so the day counts are read again.
  "./demandRefresh": "export function refreshDemand() { globalThis.__fake.demandRefreshes++; }",
  "./refundNotices":
    "export async function sendRefundSentNotice(bookingId, amount, method, actorId) { globalThis.__fake.notices.push({ bookingId, amount, method, actorId }); }",
  "./email": "export const ADMIN_EMAIL = 'team@example.com'; export const SITE_URL = 'https://example.com';",
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in STUBS && (!specifier.startsWith(".") || context.parentURL?.endsWith("/stripePayments.ts"))) return stub(STUBS[specifier]);
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

console.error = () => {}; // the forced failures are logged on purpose; keep the output short
process.env.STRIPE_SECRET_KEY = "sk_test_fake";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_fake";

// ---- A tiny in-memory Supabase: just the calls stripePayments.ts makes. ----
function makeDb(tables) {
  const faults = []; // { table, op, times }
  let nextId = 1;
  function run(q) {
    const f = faults.find((x) => x.table === q.table && x.op === q.op && x.times > 0);
    if (f) {
      f.times--;
      return { data: null, error: { message: `forced ${q.op} failure on ${q.table}`, code: "XX000" } };
    }
    const rows = tables[q.table];
    const match = (r) => q.filters.every(([k, op, v]) => (op === "eq" ? r[k] === v : op === "in" ? v.includes(r[k]) : op === "is" ? (r[k] ?? null) === v : true));
    if (q.op === "insert") {
      const row = { id: `pay${nextId++}`, ...q.payload };
      if (q.table === "payments" && rows.some((r) => r.booking_id === row.booking_id && r.provider_ref === row.provider_ref))
        return { data: null, error: { message: "duplicate key", code: "23505" } };
      rows.push(row);
      return { data: [{ id: row.id }], error: null };
    }
    if (q.op === "update") {
      const hit = rows.filter(match);
      for (const r of hit) Object.assign(r, q.payload);
      return { data: hit.map((r) => ({ ...r })), error: null };
    }
    if (q.op === "delete") {
      tables[q.table] = rows.filter((r) => !match(r));
      return { data: null, error: null };
    }
    let out = rows.filter(match).map((r) => ({ ...r }));
    if (q.limit) out = out.slice(0, q.limit);
    if (q.single) return { data: out[0] ?? null, error: null };
    return { data: out, error: null };
  }
  const builder = (table) => {
    const q = { table, op: "select", filters: [], payload: null, limit: 0, single: false };
    const b = {
      select: () => b,
      insert: (p) => ((q.op = "insert"), (q.payload = p), b),
      update: (p) => ((q.op = "update"), (q.payload = p), b),
      delete: () => ((q.op = "delete"), b),
      eq: (k, v) => (q.filters.push([k, "eq", v]), b),
      in: (k, v) => (q.filters.push([k, "in", v]), b),
      is: (k, v) => (q.filters.push([k, "is", v]), b),
      like: () => b,
      order: () => b,
      limit: (n) => ((q.limit = n), b),
      maybeSingle: () => ((q.single = true), b),
      then: (res, rej) => Promise.resolve(run(q)).then(res, rej),
    };
    return b;
  };
  return { from: builder, tables, faults };
}

// ---- A fake Stripe: one checkout for one trip with two bookings. ----
const TRIP = "11111111-1111-4111-8111-111111111111";
const B1 = "22222222-2222-4222-8222-222222222222";
const B2 = "33333333-3333-4333-8333-333333333333";
const SESSION = "cs_test_abcdefghijkl";
function makeStripe({ amountRefunded = 0, retrieveFails = 0, retrieveMissing = false } = {}) {
  const calls = { refunds: 0, retrieve: 0 };
  let fails = retrieveFails;
  const pi = { id: "pi_test_1", status: "succeeded", livemode: false, latest_charge: { id: "ch_1", amount_refunded: amountRefunded } };
  return {
    calls,
    checkout: {
      sessions: {
        retrieve: async (id) => {
          calls.retrieve++;
          if (retrieveMissing) throw Object.assign(new Error("No such checkout.session"), { statusCode: 404, code: "resource_missing" });
          if (fails > 0) {
            fails--;
            throw Object.assign(new Error("Stripe is down"), { statusCode: 503 });
          }
          return { id, metadata: { trip_id: TRIP, b0: `${B1}:10000`, b1: `${B2}:5000` }, payment_intent: pi };
        },
      },
    },
    refunds: { create: async () => (calls.refunds++, { id: "re_1" }) },
    paymentIntents: { retrieve: async () => ({ ...pi, latest_charge: null }), cancel: async () => ({}) },
    webhooks: { constructEvent: (body) => JSON.parse(body) },
  };
}
const booking = (id, o = {}) => ({ id, trip_id: TRIP, status: "pending_payment", payment_mode: "full_100", total_price: id === B1 ? 100 : 50, amount_paid: 0, amount_held: 0, ...o });

function setup({ bookings = [booking(B1), booking(B2)], payments = [], refunds = [], stripe = {} } = {}) {
  const db = makeDb({ bookings, payments, booking_refunds: refunds });
  globalThis.__fake = { db, stripe: makeStripe(stripe), alerts: [], notices: [], demandRefreshes: 0 };
  return globalThis.__fake;
}

const sp = await import("../src/lib/stripePayments.ts");

let pass = 0;
let fail = 0;
function check(name, ok) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}`);
  }
}
const paid = (f, id) => f.db.tables.bookings.find((b) => b.id === id).amount_paid;
const rows = (f) => f.db.tables.payments.length;
const saveAlerts = (f) => f.alerts.filter((a) => a.dedupeKey === "save-failed-pi_test_1").length;
const webhook = () => sp.handleStripeWebhook(JSON.stringify({ type: "checkout.session.completed", data: { object: { id: SESSION } } }), "sig");

// The normal case.
{
  const f = setup();
  const r = await sp.recordCheckout(SESSION, TRIP);
  check("saved → paid", r.state === "paid");
  check("both rows saved, both amounts added", rows(f) === 2 && paid(f, B1) === 100 && paid(f, B2) === 50);
  check("each paid booking refreshes the busy-day counts", f.demandRefreshes === 2);
  const again = await sp.recordCheckout(SESSION, TRIP);
  check("reported again (page + webhook) → still paid, nothing added twice", again.state === "paid" && rows(f) === 2 && paid(f, B1) === 100 && paid(f, B2) === 50);
  check("no alert when all is well", f.alerts.length === 0);
  check("… and nothing is refreshed for a payment already saved", f.demandRefreshes === 2);
}

// Stripe can't be read: retry, never "none".
{
  const f = setup({ stripe: { retrieveFails: 1 } });
  check("Stripe read fails → error", (await sp.recordCheckout(SESSION, TRIP)).state === "error");
  check("… nothing saved", rows(f) === 0);
  check("… then the retry saves it", (await sp.recordCheckout(SESSION, TRIP)).state === "paid" && paid(f, B1) === 100);
}
{
  setup({ stripe: { retrieveMissing: true } });
  check("unknown checkout id (made-up link) → none, not error", (await sp.recordCheckout(SESSION, TRIP)).state === "none");
}

// The bookings can't be read: error, NOT "covered" (that would refund a payment the trip owes).
{
  const f = setup();
  f.db.faults.push({ table: "bookings", op: "select", times: 1 });
  const r = await sp.recordCheckout(SESSION, TRIP);
  check("bookings read fails → error", r.state === "error");
  check("… not refunded", f.stripe.calls.refunds === 0);
  check("… the team is told once", saveAlerts(f) === 1);
  check("… the retry saves it", (await sp.recordCheckout(SESSION, TRIP)).state === "paid" && paid(f, B1) === 100 && paid(f, B2) === 50);
}
{
  const f = setup({ bookings: [booking(B1)] });
  check("a booking row is missing → error", (await sp.recordCheckout(SESSION, TRIP)).state === "error");
  check("… not refunded, nothing saved", f.stripe.calls.refunds === 0 && rows(f) === 0);
}
{
  const f = setup();
  f.db.faults.push({ table: "payments", op: "select", times: 1 });
  check("payments table can't be checked → error", (await sp.recordCheckout(SESSION, TRIP)).state === "error" && rows(f) === 0);
}

// A payment row can't be saved: error; the retry saves the rest, once.
{
  const f = setup();
  // First insert works (B1), second fails (B2).
  const origFrom = f.db.from;
  let inserts = 0;
  f.db.from = (t) => {
    const b = origFrom(t);
    const ins = b.insert;
    b.insert = (p) => (t === "payments" && ++inserts === 2 ? (f.db.faults.push({ table: "payments", op: "insert", times: 1 }), ins(p)) : ins(p));
    return b;
  };
  const r = await sp.recordCheckout(SESSION, TRIP);
  check("second payment row fails → error", r.state === "error");
  check("… first ride saved and added, second not", rows(f) === 1 && paid(f, B1) === 100 && paid(f, B2) === 0);
  check("… one alert", saveAlerts(f) === 1);
  f.db.from = origFrom;
  check("… retry → paid", (await sp.recordCheckout(SESSION, TRIP)).state === "paid");
  check("… each amount added exactly once", rows(f) === 2 && paid(f, B1) === 100 && paid(f, B2) === 50);
  check("… still one alert (once per payment)", saveAlerts(f) === 1);
}

// The booking's amount can't be updated: the row is taken back out, so the retry adds it.
{
  const f = setup();
  f.db.faults.push({ table: "bookings", op: "update", times: 1 });
  check("booking amount update fails → error", (await sp.recordCheckout(SESSION, TRIP)).state === "error");
  check("… its payment row is removed again", rows(f) === 0 && paid(f, B1) === 0);
  check("… retry → paid, amounts added once", (await sp.recordCheckout(SESSION, TRIP)).state === "paid" && rows(f) === 2 && paid(f, B1) === 100 && paid(f, B2) === 50);
}
{
  const f = setup();
  // The second booking's read inside addToBooking fails (the first select is the fit check).
  let bookingReads = 0;
  const origFrom = f.db.from;
  f.db.from = (t) => {
    const b = origFrom(t);
    const ms = b.maybeSingle;
    b.maybeSingle = () => (t === "bookings" && ++bookingReads === 2 ? f.db.faults.push({ table: "bookings", op: "select", times: 1 }) : 0, ms());
    return b;
  };
  check("booking re-read fails on the 2nd ride → error", (await sp.recordCheckout(SESSION, TRIP)).state === "error");
  check("… first ride kept, second row removed", rows(f) === 1 && paid(f, B1) === 100 && paid(f, B2) === 0);
  f.db.from = origFrom;
  check("… retry → each amount once", (await sp.recordCheckout(SESSION, TRIP)).state === "paid" && paid(f, B1) === 100 && paid(f, B2) === 50);
}

// A second payment: refunded, never saved; its own state.
{
  const f = setup({ bookings: [booking(B1, { amount_paid: 100 }), booking(B2, { amount_paid: 50 })] });
  const r = await sp.recordCheckout(SESSION, TRIP);
  check("second payment → refunded", r.state === "refunded" && f.stripe.calls.refunds === 1 && rows(f) === 0);
  check("… amounts unchanged", paid(f, B1) === 100 && paid(f, B2) === 50);
}
{
  const f = setup({ bookings: [booking(B1, { total_price: 80 }), booking(B2)] });
  check("price went down while paying → refunded too", (await sp.recordCheckout(SESSION, TRIP)).state === "refunded" && rows(f) === 0);
}
{
  const f = setup({ bookings: [booking(B1, { amount_paid: 100 }), booking(B2, { amount_paid: 50 })] });
  f.stripe.refunds.create = async () => {
    throw Object.assign(new Error("refund failed"), { code: "api_error" });
  };
  check("refund fails → error (Stripe retries)", (await sp.recordCheckout(SESSION, TRIP)).state === "error" && rows(f) === 0);
}

// An already-refunded payment (old ?paid= link reloaded once the trip owes it again) is never saved.
{
  const f = setup({ stripe: { amountRefunded: 15000 } });
  const r = await sp.recordCheckout(SESSION, TRIP);
  check("refunded payment, trip owes it again → not saved", r.state === "refunded" && rows(f) === 0 && paid(f, B1) === 0);
}
{
  const f = setup({ stripe: { amountRefunded: 100 } });
  check("partly refunded → not saved either", (await sp.recordCheckout(SESSION, TRIP)).state === "refunded" && rows(f) === 0);
}

// ---- A refund made in Stripe's dashboard: charge.refunded (2026-12-30). ----
// The checkout above, already saved: $100 (B1) + $50 (B2) on pi_test_1, fee $4.65 split 310/155.
const payRow = (bookingId, cents, fee, o = {}) => ({
  id: `p-${bookingId}`,
  booking_id: bookingId,
  provider: "test",
  provider_ref: "pi_test_1",
  amount: cents / 100,
  type: "full",
  status: "succeeded",
  raw_payload: { checkout_session: SESSION, fee_cents: fee },
  ...o,
});
const PAID = [payRow(B1, 10000, 310), payRow(B2, 5000, 155)];
const refundRow = (bookingId, received, due, o = {}) => ({
  booking_id: bookingId,
  cancelled_by: "traveller",
  amount_received: received,
  refund_policy: due,
  refund_due: due,
  refund_paid_amount: null,
  refund_paid_on: null,
  refund_method: null,
  ...o,
});
const cancelled = (id) => booking(id, { status: "cancelled", amount_paid: id === B1 ? 100 : 50 });
const refundHook = (cents, o = {}) =>
  sp.handleStripeWebhook(
    JSON.stringify({
      type: "charge.refunded",
      data: { object: { id: "ch_1", object: "charge", payment_intent: "pi_test_1", amount: 15000, amount_refunded: cents, refunded: cents >= 15000, currency: "usd", ...o } },
    }),
    "sig",
  );
const refundOf = (f, id) => f.db.tables.booking_refunds.find((r) => r.booking_id === id);
const payOf = (f, id) => f.db.tables.payments.find((r) => r.booking_id === id);
const crToday = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
// "Your refund has been sent" notices to the traveller, as "booking:amount" (2026-12-31).
const told = (f) => f.notices.map((n) => `${n.bookingId === B1 ? "B1" : "B2"}:${n.amount}:${n.method}`).join(" ");
const clone = (rows) => rows.map((r) => ({ ...r, raw_payload: r.raw_payload ? { ...r.raw_payload } : r.raw_payload }));

{
  // A payment we refunded ourselves as "not owed" was never saved: nothing to do.
  const f = setup();
  check("refund: payment we never saved → ok, nothing written", (await refundHook(15000)) === "ok" && rows(f) === 0 && f.alerts.length === 0);
  check("refund: a charge without a payment → ok", (await refundHook(15000, { payment_intent: null })) === "ok");
}
{
  // Both rides cancelled, the whole payment refunded in Stripe.
  const f = setup({ bookings: [cancelled(B1), cancelled(B2)], payments: clone(PAID), refunds: [refundRow(B1, 100, 100), refundRow(B2, 50, 50)] });
  check("full refund → ok", (await refundHook(15000)) === "ok");
  const r1 = refundOf(f, B1);
  const r2 = refundOf(f, B2);
  check("… each booking's share recorded as refund paid", r1.refund_paid_amount === 100 && r2.refund_paid_amount === 50);
  check("… by card, today in Costa Rica", r1.refund_method === "card" && r1.refund_paid_on === crToday && r2.refund_method === "card");
  check("… payment rows marked refunded, refunded cents kept, fee kept", payOf(f, B1).status === "refunded" && payOf(f, B1).raw_payload.refunded_cents === 10000 && payOf(f, B1).raw_payload.fee_cents === 310);
  check("… amount received unchanged, no alert", paid(f, B1) === 100 && f.alerts.length === 0);
  check("… each traveller notice once, with that booking's amount, by card", told(f) === "B1:100:card B2:50:card");
  check("… the same event again → same values, nothing doubled", (await refundHook(15000)) === "ok" && refundOf(f, B1).refund_paid_amount === 100 && refundOf(f, B2).refund_paid_amount === 50 && f.alerts.length === 0);
  check("… and no second 'refund sent' notice when Stripe delivers the event twice", told(f) === "B1:100:card B2:50:card");
}
{
  // Refund minus the card fee ($150 − $4.65), then the rest in a second refund.
  const f = setup({ bookings: [cancelled(B1), cancelled(B2)], payments: clone(PAID), refunds: [refundRow(B1, 100, 96.9), refundRow(B2, 50, 48.45)] });
  check("partial refund → ok", (await refundHook(14535)) === "ok");
  check("… shared in proportion", refundOf(f, B1).refund_paid_amount === 96.9 && refundOf(f, B2).refund_paid_amount === 48.45);
  check("… notice: the amounts sent (after the card fee)", told(f) === "B1:96.9:card B2:48.45:card");
  check("… payment stays charged (partly refunded)", payOf(f, B1).status === "succeeded" && payOf(f, B1).raw_payload.refunded_cents === 9690);
  check("… a further refund → the totals, not added on top", (await refundHook(15000)) === "ok" && refundOf(f, B1).refund_paid_amount === 100 && refundOf(f, B2).refund_paid_amount === 50);
  check("… now refunded in full", payOf(f, B1).status === "refunded" && payOf(f, B2).status === "refunded");
  check("… the older event arriving late changes nothing", (await refundHook(14535)) === "ok" && refundOf(f, B1).refund_paid_amount === 100 && payOf(f, B1).status === "refunded");
  check("… the further refund is its own notice, for what was added only", told(f) === "B1:96.9:card B2:48.45:card B1:3.1:card B2:1.55:card");
  check("… no alert", f.alerts.length === 0);
}
{
  // The team already recorded B1's refund by hand with another amount: left alone, team told.
  const f = setup({
    bookings: [cancelled(B1), cancelled(B2)],
    payments: clone(PAID),
    refunds: [refundRow(B1, 100, 100, { refund_paid_amount: 90, refund_paid_on: "2026-12-20", refund_method: "sinpe" }), refundRow(B2, 50, 50)],
  });
  check("hand-recorded refund differs → ok", (await refundHook(15000)) === "ok");
  check("… the team's record is kept", refundOf(f, B1).refund_paid_amount === 90 && refundOf(f, B1).refund_method === "sinpe");
  check("… the other booking is recorded", refundOf(f, B2).refund_paid_amount === 50);
  check("… a notice for the one recorded here only", told(f) === "B2:50:card");
  const a = f.alerts.filter((x) => x.kind === "payment_problem");
  check("… one alert, opens the booking", a.length === 1 && a[0].push.url === `/admin/bookings/${B1}` && /reembolso/i.test(a[0].push.title));
  await refundHook(15000);
  check("… the same event again: same alert key (sent once)", f.alerts.length === 2 && a.length === 1 && f.alerts[1].dedupeKey === a[0].dedupeKey && refundOf(f, B1).refund_paid_amount === 90);
}
{
  // The team recorded the same amount by hand already: nothing to change, no alert.
  const f = setup({
    bookings: [cancelled(B1), cancelled(B2)],
    payments: clone(PAID),
    refunds: [refundRow(B1, 100, 100, { refund_paid_amount: 100, refund_paid_on: "2026-12-20", refund_method: "card" }), refundRow(B2, 50, 50)],
  });
  check("hand-recorded refund matches → ok, kept, no alert", (await refundHook(15000)) === "ok" && refundOf(f, B1).refund_paid_on === "2026-12-20" && f.alerts.length === 0);
  check("… the traveller was told when the team recorded it: not again", told(f) === "B2:50:card");
}
{
  // More than the booking received can't be recorded (the database refuses it too): team told.
  const f = setup({ bookings: [cancelled(B1), cancelled(B2)], payments: clone(PAID), refunds: [refundRow(B1, 60, 60), refundRow(B2, 50, 50)] });
  check("refund over what was received → ok, not recorded, one alert", (await refundHook(15000)) === "ok" && refundOf(f, B1).refund_paid_amount === null && f.alerts.length === 1);
}
{
  // Refunded in Stripe, but B1 was never cancelled in our admin: not cancelled automatically.
  const f = setup({ bookings: [booking(B1, { status: "confirmed", amount_paid: 100 }), cancelled(B2)], payments: clone(PAID), refunds: [refundRow(B2, 50, 50)] });
  check("refund on a booking still active → ok", (await refundHook(15000)) === "ok");
  check("… the booking is not cancelled", f.db.tables.bookings.find((b) => b.id === B1).status === "confirmed" && !refundOf(f, B1));
  const a = f.alerts.filter((x) => x.kind === "payment_problem");
  check("… one alert with the booking link and charge + amount", a.length === 1 && a[0].push.url === `/admin/bookings/${B1}` && /activa/i.test(a[0].push.body) && a[0].dedupeKey.includes("ch_1") && a[0].dedupeKey.includes("15000"));
  check("… the cancelled one is recorded", refundOf(f, B2).refund_paid_amount === 50);
  await refundHook(15000);
  check("… the same event again: same alert key", a.length === 1 && f.alerts[1]?.dedupeKey === a[0].dedupeKey);
}
{
  // One checkout paid B1 ($100) and B2 ($50); only B2 is cancelled and its $48.45 refunded in Stripe
  // (2026-12-30 audit): all of it is B2's, the ride still on gets nothing and there is no alert.
  const f = setup({ bookings: [booking(B1, { status: "confirmed", amount_paid: 100 }), cancelled(B2)], payments: clone(PAID), refunds: [refundRow(B2, 50, 48.45)] });
  check("one ride of two cancelled, its refund → ok", (await refundHook(4845)) === "ok");
  check("… the whole refund is recorded on the cancelled ride", refundOf(f, B2).refund_paid_amount === 48.45 && refundOf(f, B2).refund_method === "card");
  check("… kept on its payment row only", payOf(f, B2).raw_payload.refunded_cents === 4845 && !payOf(f, B1).raw_payload.refunded_cents && payOf(f, B1).status === "succeeded" && payOf(f, B2).status === "succeeded");
  check("… the active ride is untouched, no alert", f.db.tables.bookings.find((b) => b.id === B1).status === "confirmed" && !refundOf(f, B1) && f.alerts.length === 0);
  check("… the same event again → same values, still no alert", (await refundHook(4845)) === "ok" && refundOf(f, B2).refund_paid_amount === 48.45 && f.alerts.length === 0);
  // Later the team refunds more than B2 paid: B2 up to its $50, the rest is on the active ride → team told.
  check("… a larger refund later → ok", (await refundHook(6000)) === "ok");
  const a = f.alerts.filter((x) => x.kind === "payment_problem");
  check("… the cancelled ride up to its payment, the rest on the active one", refundOf(f, B2).refund_paid_amount === 50 && payOf(f, B2).raw_payload.refunded_cents === 5000 && payOf(f, B1).raw_payload.refunded_cents === 1000);
  check("… one 'still active' alert for the active ride", a.length === 1 && a[0].push.url === `/admin/bookings/${B1}` && /activa/i.test(a[0].push.body));
}
{
  // Both cancelled, a refund smaller than what they are owed together: shared by what each is owed.
  const f = setup({ bookings: [cancelled(B1), cancelled(B2)], payments: clone(PAID), refunds: [refundRow(B1, 100, 96.9), refundRow(B2, 50, 48.45)] });
  check("both cancelled, part of the refund → ok, shared by what each is owed", (await refundHook(7000)) === "ok" && refundOf(f, B1).refund_paid_amount === 46.67 && refundOf(f, B2).refund_paid_amount === 23.33 && f.alerts.length === 0);
  check("… the rest later → the totals owed", (await refundHook(14535)) === "ok" && refundOf(f, B1).refund_paid_amount === 96.9 && refundOf(f, B2).refund_paid_amount === 48.45 && f.alerts.length === 0);
}
{
  // Both cancelled, but only B2 is owed a refund (B1 was cancelled too late): the refund is B2's.
  const f = setup({ bookings: [cancelled(B1), cancelled(B2)], payments: clone(PAID), refunds: [refundRow(B1, 100, 0), refundRow(B2, 50, 48.45)] });
  check("both cancelled, one owed nothing → the refund goes to the other", (await refundHook(4845)) === "ok" && refundOf(f, B2).refund_paid_amount === 48.45 && refundOf(f, B1).refund_paid_amount === null && f.alerts.length === 0);
}
{
  // Database failures: Stripe is asked to send it again; the retry ends with the right values once.
  const f = setup({ bookings: [cancelled(B1), cancelled(B2)], payments: clone(PAID), refunds: [refundRow(B1, 100, 100), refundRow(B2, 50, 50)] });
  f.db.faults.push({ table: "payments", op: "select", times: 1 });
  check("refund: payments can't be read → retry (500)", (await refundHook(15000)) === "retry" && refundOf(f, B1).refund_paid_amount === null);
  f.db.faults.push({ table: "booking_refunds", op: "update", times: 1 });
  check("refund: refund row can't be saved → retry", (await refundHook(15000)) === "retry");
  f.db.faults.push({ table: "payments", op: "update", times: 1 });
  check("refund: payment row can't be saved → retry", (await refundHook(15000)) === "retry");
  f.db.faults.push({ table: "bookings", op: "select", times: 1 });
  check("refund: bookings can't be read → retry", (await refundHook(15000)) === "retry");
  check("… Stripe's retry → ok", (await refundHook(15000)) === "ok");
  check("… values right, once", refundOf(f, B1).refund_paid_amount === 100 && refundOf(f, B2).refund_paid_amount === 50 && payOf(f, B1).status === "refunded" && f.alerts.length === 0);
  check("… one notice per booking after all the retries", [...told(f).split(" ")].sort().join(" ") === "B1:100:card B2:50:card");
}
{
  // "Mark refund as paid" pressed twice (src/lib/refundPaid.ts): only the first press moves the
  // refund from "not paid" to "paid", so only the first one emails the traveller.
  const { saveRefundPaid } = await import("../src/lib/refundPaid.ts");
  const f = setup({ bookings: [cancelled(B1)], refunds: [refundRow(B1, 100, 96.9)] });
  const patch = { refund_paid_amount: 96.9, refund_paid_on: "2026-12-31", refund_method: "sinpe" };
  const first = await saveRefundPaid(f.db, B1, patch, null);
  const second = await saveRefundPaid(f.db, B1, patch, null);
  check("mark paid: the first press records it", first.changed === true && first.error === null && refundOf(f, B1).refund_paid_amount === 96.9 && refundOf(f, B1).refund_method === "sinpe");
  check("mark paid: a second press (double click) changes nothing → no second email", second.changed === false && second.error === null);
  // Undone, then marked again: a new "paid", so it may tell the traveller again.
  Object.assign(refundOf(f, B1), { refund_paid_amount: null, refund_paid_on: null, refund_method: null });
  check("mark paid: after an undo, marking again counts", (await saveRefundPaid(f.db, B1, patch, null)).changed === true);
  check("mark paid: a booking without a refund row → nothing", (await saveRefundPaid(f.db, B2, patch, null)).changed === false);
  check("mark paid: only replaces the amount it expects", (await saveRefundPaid(f.db, B1, { ...patch, refund_paid_amount: 100 }, 50)).changed === false && refundOf(f, B1).refund_paid_amount === 96.9);
  f.db.faults.push({ table: "booking_refunds", op: "update", times: 1 });
  const bad = await saveRefundPaid(f.db, B1, patch, 96.9);
  check("mark paid: a database failure is an error, not 'changed'", bad.changed === false && Boolean(bad.error));
}

// The webhook's answer: retry on error, ok otherwise.
{
  const f = setup();
  f.db.faults.push({ table: "bookings", op: "select", times: 1 });
  check("webhook: save failed → retry (500)", (await webhook()) === "retry");
  check("webhook: Stripe's retry saves it → ok", (await webhook()) === "ok" && paid(f, B1) === 100);
  setup();
  check("webhook: other events → ok", (await sp.handleStripeWebhook(JSON.stringify({ type: "charge.updated", data: { object: {} } }), "sig")) === "ok");
  globalThis.__fake.stripe.webhooks.constructEvent = () => {
    throw new Error("bad signature");
  };
  check("webhook: bad signature → bad_signature (400)", (await webhook()) === "bad_signature");
}

if (fail) {
  console.log(`${fail} failed, ${pass} passed`);
  process.exit(1);
}
console.log(`${pass} payment-saving checks passed`);
