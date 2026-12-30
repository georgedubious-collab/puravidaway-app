/**
 * Saving a finished Stripe card payment (src/lib/stripePayments.ts → recordCheckout and the
 * webhook), against a fake Stripe and a fake in-memory database, so every failure can be forced
 * (2026-12-19): a failure is "error" (Stripe's webhook answers 500 and tries again, the team gets
 * one alert), never "covered"/refunded and never a silent "paid"; a retry after a partial failure
 * adds each amount exactly once; a refunded payment is never saved.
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
    const match = (r) => q.filters.every(([k, op, v]) => (op === "eq" ? r[k] === v : op === "in" ? v.includes(r[k]) : true));
    if (q.op === "insert") {
      const row = { id: `pay${nextId++}`, ...q.payload };
      if (q.table === "payments" && rows.some((r) => r.booking_id === row.booking_id && r.provider_ref === row.provider_ref))
        return { data: null, error: { message: "duplicate key", code: "23505" } };
      rows.push(row);
      return { data: [{ id: row.id }], error: null };
    }
    if (q.op === "update") {
      for (const r of rows.filter(match)) Object.assign(r, q.payload);
      return { data: null, error: null };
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

function setup({ bookings = [booking(B1), booking(B2)], payments = [], stripe = {} } = {}) {
  const db = makeDb({ bookings, payments });
  globalThis.__fake = { db, stripe: makeStripe(stripe), alerts: [] };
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
  const again = await sp.recordCheckout(SESSION, TRIP);
  check("reported again (page + webhook) → still paid, nothing added twice", again.state === "paid" && rows(f) === 2 && paid(f, B1) === 100 && paid(f, B2) === 50);
  check("no alert when all is well", f.alerts.length === 0);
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
