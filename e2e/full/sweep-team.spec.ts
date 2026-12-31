import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { approvedDriver, call, dayFromNow, person, tripsOf, type Person } from "./api";
import { db, dollars } from "./support";

/**
 * Launch sweep, the team's side (/admin): who may open the team's pages, a booking from posting to
 * drivers to cancellation, a booking entered by hand, driver and vehicle reviews, the money pages
 * and the team alerts. Runs against the throwaway local database (npm run e2e:full).
 *
 * Every test prepares its own data (straight in the database where the screen isn't what is being
 * tested), so a failing test doesn't take the rest down with it. Tests are NOT serial on purpose:
 * a suspected bug fails its own test only. After a failure Playwright starts a fresh worker, which
 * makes a fresh set of people (new RUN suffix) and signs a fresh team member in, from its own
 * network address, so the sign-in limits (src/lib/authCode.ts) are never reached.
 */

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const octet = () => 1 + Math.floor(Math.random() * 250);
/** Each browser of this file comes from its own made-up network (sign-in and booking limits are per network). */
const TEAM_IP = `10.${octet()}.${octet()}.${octet()}`;
const DRIVER_IP = `10.${octet()}.${octet()}.${octet()}`;
const API_IP = () => `10.${octet()}.${octet()}.${octet()}`;
const MAIL = process.env.E2E_MAIL_URL ?? "http://127.0.0.1:54324";
const CRON_SECRET = "local-test-only-cron-secret";

/** Every address made here contains "team-sweep" (afterAll closes those bookings). */
const mail = (who: string) => `team-sweep-${who}-${RUN}@example.test`;
/** Money in cents, to compare without rounding noise. */
const c = (v: unknown) => Math.round(Number(v ?? 0) * 100);

type Driver = Awaited<ReturnType<typeof approvedDriver>>;
interface Cast {
  admin: Person;
  client: Person;
  /** Ana and Bruno send offers; Carla gets suspended; Pablo is paid out; Rita is in the money report. */
  ana: Driver;
  bruno: Driver;
  carla: Driver;
  pablo: Driver;
  rita: Driver;
}

let castP: Promise<Cast> | null = null;
function cast(): Promise<Cast> {
  castP ??= (async () => {
    const admin = await person(mail("admin"), `Tina Team ${RUN}`, "admin");
    const client = await person(mail("client"), `Cleo Client ${RUN}`, "client");
    const ana = await approvedDriver(mail("ana"), `Ana Offer ${RUN}`);
    const bruno = await approvedDriver(mail("bruno"), `Bruno Offer ${RUN}`);
    const carla = await approvedDriver(mail("carla"), `Carla Suspend ${RUN}`);
    const pablo = await approvedDriver(mail("pablo"), `Pablo Payout ${RUN}`);
    const rita = await approvedDriver(mail("rita"), `Rita Report ${RUN}`);
    return { admin, client, ana, bruno, carla, pablo, rita };
  })();
  return castP;
}

/* ------------------------------------------------------------------ browser helpers */

/** The newest sign-in code emailed to this address (local test inbox). Same as support.ts. */
async function signInCode(email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = (await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as {
      messages: { ID: string; Created: string }[];
    };
    const fresh = list.messages.filter((m) => new Date(m.Created).getTime() >= after - 2000);
    if (fresh.length) {
      const msg = (await (await fetch(`${MAIL}/api/v1/message/${fresh[0].ID}`)).json()) as { HTML: string; Text: string };
      const code = `${msg.HTML} ${msg.Text}`.match(/\b(\d{6})\b/);
      if (code) return code[1];
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No sign-in email arrived for ${email}`);
}

/** support.ts signIn(), from a network of our own (x-forwarded-for), so the per-network code limit is ours alone. */
async function signInFrom(browser: Browser, email: string, next: string, ip: string): Promise<Page> {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": ip } });
  const page = await context.newPage();
  const started = Date.now();
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('button[type="submit"]').first().click();
  const codeBox = page.locator('input[inputmode="numeric"]');
  await expect(codeBox).toBeVisible();
  await codeBox.fill(await signInCode(email, started));
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });
  return page;
}

/** The team member's browser: signed in once per worker and reused by every test. */
let teamPage: Page | null = null;
async function team(browser: Browser, path: string): Promise<Page> {
  const { admin } = await cast();
  teamPage ??= await signInFrom(browser, admin.email, "/admin", TEAM_IP);
  await teamPage.goto(path);
  // Let the page finish starting up before clicking: a click before that skips the page's own
  // "are you sure?" box and posts the form straight to the server (seen once on CI).
  await teamPage.waitForLoadState("networkidle");
  return teamPage;
}

/** Clicks a team action button and, if the page asks "are you sure?", confirms it (copied from trip.spec.ts). */
async function act(page: Page, button: RegExp, confirm?: RegExp) {
  await page.getByRole("button", { name: button }).filter({ visible: true }).first().click();
  if (confirm) await page.getByRole("button", { name: confirm }).filter({ visible: true }).first().click();
}

/** Same, inside one form or card. */
async function actIn(scope: Locator, button: RegExp, confirm?: RegExp) {
  await scope.getByRole("button", { name: button }).filter({ visible: true }).first().click();
  if (confirm) await scope.getByRole("button", { name: confirm }).filter({ visible: true }).first().click();
}

const SAVE = /^(Guardar|Save)$/;
const YES = /^(Sí, continuar|Yes, go ahead)$/;

/* ------------------------------------------------------------------ data helpers */

const HUB = {
  SJO: { lat: 9.9939, lng: -84.2088, place_id: "hub:SJO", town: "SJO" },
  MA: { lat: 9.3923, lng: -84.1367, place_id: "hub:ManuelAntonio", town: "ManuelAntonio" },
};

/**
 * One ride booked the way src/app/trip/actions.ts saves it (a trips row + a bookings row), SJO →
 * Manuel Antonio, Standard Sedan, 2 people, $200 with a $160 payout, unless `over` says otherwise.
 */
async function seedBooking(over: Record<string, unknown> = {}, opts: { day?: string; time?: string; at?: string; guest?: string } = {}) {
  const tripId = randomUUID();
  const trip = await db.from("trips").insert({
    id: tripId,
    access_token: randomBytes(32).toString("hex"),
    guest_name: `Gus Guest ${RUN}`,
    guest_email: mail(opts.guest ?? "guest"),
    guest_phone: "+1 555 010 2030",
    language: "en",
  });
  if (trip.error) throw new Error(`trip: ${trip.error.message}`);
  const row = {
    trip_id: tripId,
    service_type: "transfer",
    origin: "SJO Airport / San José",
    origin_coords: { ...HUB.SJO, route: null },
    destination: "Manuel Antonio",
    destination_coords: HUB.MA,
    vehicle_class: "sedan",
    scheduled_at: opts.at ?? `${opts.day ?? dayFromNow(20)}T${opts.time ?? "09:00"}:00-06:00`,
    passenger_count: 2,
    pricing_mode: "fixed",
    total_price: 200,
    driver_payout: 160,
    platform_fee: 40,
    company_costs: 0,
    pass_through: 0,
    promo_discount: 0,
    night_premium: 0,
    cash_fee: 0,
    currency: "USD",
    payment_mode: "full_100",
    amount_paid: 0,
    status: "pending_payment",
    ...over,
  };
  const { data, error } = await db.from("bookings").insert(row).select("*").single();
  if (error) throw new Error(`booking: ${error.message}`);
  return data;
}

async function booking(id: string) {
  const { data, error } = await db.from("bookings").select("*").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data;
}

async function bidsOf(bookingId: string) {
  const { data, error } = await db.from("bids").select("*").eq("booking_id", bookingId);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** A driver's offer through the job board's own database function (what the driver app calls). */
async function offer(d: Driver, bookingId: string, amount: number) {
  const r = await d.as.rpc("offer_job", { p_booking: bookingId, p_vehicle: d.vehicleId, p_amount: amount, p_note: null });
  if (r.error) throw new Error(`offer by ${d.name}: ${r.error.message}`);
  const { data } = await db.from("bids").select("*").eq("booking_id", bookingId).eq("driver_id", d.id).single();
  return data;
}

/** A driver who applied and is waiting for the team: every required document on file. */
async function applicant(tag: string, over: Record<string, unknown> = {}) {
  const p = await person(mail(tag), `Pat ${tag} ${RUN}`, "client");
  const docs = {
    driver_photo: `${p.id}/driver_photo-0.jpg`,
    id_front: `${p.id}/id_front-0.jpg`,
    id_back: `${p.id}/id_back-0.jpg`,
    license: `${p.id}/license-0.pdf`,
    criminal_record: `${p.id}/criminal_record-0.pdf`,
  };
  const ins = await db.from("drivers").insert({
    id: p.id,
    kyc_status: "pending",
    home_hub: "SJO",
    license_expiry: "2099-01-01",
    criminal_record_date: dayFromNow(-3),
    documents: docs,
    ...over,
  });
  if (ins.error) throw new Error(`applicant ${tag}: ${ins.error.message}`);
  return p;
}

async function driverRow(id: string) {
  const { data, error } = await db.from("drivers").select("*").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data;
}

/** The decision form on /admin/drivers/[id] (the one with the decision radios for this driver). */
const driverForm = (page: Page, id: string) =>
  page.locator("form").filter({ has: page.locator(`input[name="id"][value="${id}"]`) }).filter({ has: page.locator('input[name="decision"]') });

/** A trip request from the traveller app (/api/v1/client/trip-request): priced by the server first, then sent. */
async function requestTrip(request: Parameters<typeof call>[0], who: Person, opts: { promoCode?: string; day?: string } = {}) {
  const ip = API_IP();
  const spec = { kind: "transfer", origin: "SJO", destination: "ManuelAntonio", vehicleId: "sedan", stopIds: [], pax: 2, pickupTime: "09:00", pricing: "fixed" };
  const body = (totalCents: number) => ({
    items: [{ id: "i1", date: opts.day ?? dayFromNow(45), totalCents, spec }],
    mode: "full_100",
    name: who.name,
    phone: "+1 555 010 4455",
    notes: "",
    lang: "en",
    ...(opts.promoCode ? { promoCode: opts.promoCode } : {}),
  });
  const first = await call(request, "POST", "/api/v1/client/trip-request", who, body(1), { "x-forwarded-for": ip });
  const priced = (first.body.repriced as Record<string, number> | undefined)?.i1;
  expect(priced, JSON.stringify(first.body)).toBeGreaterThan(0);
  const sent = await call(request, "POST", "/api/v1/client/trip-request", who, body(priced!), { "x-forwarded-for": ip });
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  expect(sent.body.ok, JSON.stringify(sent.body)).toBe(true);
  const ref = (sent.body.refs as string[])[0];
  const { data } = await db.from("bookings").select("*").eq("booking_ref", ref).single();
  return { listCents: priced!, booking: data };
}

/** Very small CSV reader (quotes, doubled quotes, CRLF, the BOM). */
function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/* ------------------------------------------------------------------ cleanup */

test.afterAll(async () => {
  await teamPage?.context().close();
  teamPage = null;
  // Nothing of ours may stay open on the drivers' job board (trip.spec.ts expects to be alone there).
  const { data: trips } = await db.from("trips").select("id").like("guest_email", "team-sweep-%");
  const ids = (trips ?? []).map((t) => t.id as string);
  for (let i = 0; i < ids.length; i += 100) {
    await db
      .from("bookings")
      .update({ status: "cancelled" })
      .in("trip_id", ids.slice(i, i + 100))
      .in("status", ["pending_bids", "pending_payment", "confirmed"]);
  }
});

/* ================================================================== 1. Access */

test.describe("T1 access", () => {
  test("T1.1 signed-out visitors are sent to the sign-in page from every team page", async ({ page }) => {
    for (const path of ["/admin", "/admin/bookings", "/admin/bookings/new", "/admin/payouts", "/admin/drivers", "/admin/flagged", "/admin/reports", "/admin/promos", "/admin/alerts"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });

  test("T1.2 signed-out visitors get no CSV export of bookings or money", async ({ request }) => {
    for (const path of [`/admin/reports/export?from=${dayFromNow(0)}&to=${dayFromNow(30)}`, "/admin/bookings/export", "/admin/customers/export"]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.headers()["content-type"] ?? "", path).not.toContain("text/csv");
      expect([302, 303, 307, 308], path).toContain(res.status());
      expect(res.headers()["location"] ?? "", path).toContain("/login");
    }
  });

  test("T1.3 a signed-in driver is turned away from the team's pages and sees no booking", async ({ browser }) => {
    const { ana } = await cast();
    const b = await seedBooking({}, { guest: "access" });
    const page = await signInFrom(browser, ana.email, "/driver", DRIVER_IP);
    for (const path of ["/admin", "/admin/payouts", `/admin/bookings/${b.id}`, "/admin/flagged"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login\?.*denied=1/);
      await expect(page.getByText(b.booking_ref)).toHaveCount(0);
      await expect(page.getByText(mail("access"))).toHaveCount(0);
    }
    const csv = await page.request.get(`/admin/reports/export?from=${dayFromNow(0)}&to=${dayFromNow(30)}`);
    expect(csv.headers()["content-type"] ?? "").not.toContain("text/csv");
    await page.context().close();
  });

  test("T1.4 a driver's and a traveller's own sessions read none of the team's data", async () => {
    const { ana, client } = await cast();
    const b = await seedBooking({ client_notes: `Call me +506 8888 7777 (${RUN})` }, { guest: "rls" });
    const ref = await db.from("booking_refunds").insert({
      booking_id: b.id,
      cancelled_by: "team",
      amount_received: 0,
      refund_policy: 0,
      refund_rule: "we_cancelled",
      refund_due: 0,
    });
    expect(ref.error).toBeNull();
    await db.from("booking_admin_notes").upsert({ booking_id: b.id, notes: `secret team note ${RUN}` });
    for (const who of [ana, client]) {
      const rows = async (table: string, col = "booking_id") => (await who.as.from(table).select("*").eq(col, b.id)).data ?? [];
      expect(await rows("bookings", "id"), `${who.email} bookings`).toHaveLength(0);
      expect(await rows("booking_refunds"), `${who.email} refunds`).toHaveLength(0);
      expect(await rows("booking_admin_notes"), `${who.email} notes`).toHaveLength(0);
      expect(await rows("contact_flags"), `${who.email} flags`).toHaveLength(0);
      expect((await who.as.from("trips").select("id").eq("id", b.trip_id)).data ?? [], `${who.email} trips`).toHaveLength(0);
      expect((await who.as.from("promo_codes").select("id")).data ?? [], `${who.email} promo codes`).toHaveLength(0);
      expect((await who.as.from("team_alerts").select("id")).data ?? [], `${who.email} team alerts`).toHaveLength(0);
    }
  });

  test("T1.5 a driver and a traveller cannot run the team's database actions", async () => {
    const { ana, bruno, client } = await cast();
    const b = await seedBooking({ status: "pending_bids" }, { guest: "rpc" });
    const bid = await offer(bruno, b.id, 160);
    for (const who of [ana, bruno, client]) {
      const acc = await who.as.rpc("accept_offer", { p_bid: bid.id });
      expect(acc.error?.message ?? "", `${who.email} accept_offer`).not.toBe("");
      const can = await who.as.rpc("cancel_booking", {
        p_booking: b.id,
        p_by: "team",
        p_asked_at: null,
        p_hours_before: null,
        p_policy: 0,
        p_rule: "we_cancelled",
        p_due: 0,
        p_reason: null,
      });
      expect(can.error?.message ?? "", `${who.email} cancel_booking`).not.toBe("");
      const rep = await who.as.rpc("repost_job", { p_booking: b.id });
      expect(rep.error?.message ?? "", `${who.email} repost_job`).not.toBe("");
      const upd = await who.as.from("bookings").update({ total_price: 1, driver_payout: 1 }).eq("id", b.id).select("id");
      expect(upd.data ?? [], `${who.email} price change`).toHaveLength(0);
    }
    const after = await booking(b.id);
    expect(after.status).toBe("pending_bids");
    expect(after.assigned_driver_id).toBeNull();
    expect(c(after.total_price)).toBe(20000);
    expect(c(after.driver_payout)).toBe(16000);
    expect((await bidsOf(b.id))[0].status).toBe("submitted");
  });

  test("T1.6 the scheduled jobs refuse callers without the secret", async ({ request }) => {
    for (const name of ["card-holds", "chat-unread", "eta", "review-reminders", "trip-followups", "trip-reminders"]) {
      const none = await request.get(`/api/cron/${name}`);
      expect(none.status(), `${name} without a secret`).toBe(401);
      const wrong = await request.get(`/api/cron/${name}`, { headers: { Authorization: "Bearer not-the-secret-at-all-000000" } });
      expect(wrong.status(), `${name} with a wrong secret`).toBe(401);
      const longer = await request.get(`/api/cron/${name}`, { headers: { Authorization: `Bearer ${CRON_SECRET}x` } });
      expect(longer.status(), `${name} with the secret plus one character`).toBe(401);
    }
  });

  test("T1.7 the scheduled jobs run with the secret and answer 200 without crashing", async ({ request }) => {
    for (const name of ["card-holds", "chat-unread", "eta", "review-reminders", "trip-followups", "trip-reminders"]) {
      const res = await request.get(`/api/cron/${name}`, { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
      const text = await res.text();
      expect(res.status(), `${name}: ${text}`).toBe(200);
      const body = JSON.parse(text) as Record<string, unknown>;
      expect(body.error, `${name}: ${text}`).toBeUndefined();
      if (name === "card-holds") {
        // No Stripe keys in the test run: nothing is charged or released, nothing errors.
        expect(body).toMatchObject({ charged: 0, released: 0, errors: 0 });
      }
    }
  });
});

/* ================================================================== 2. Booking lifecycle */

let acceptedBookingId = "";
let handAssignedBookingId = "";
let refundBookingId = "";

test.describe("T2 booking lifecycle", () => {
  test("T2.1 posting a booking to the drivers opens a one-hour job board window and keeps the money", async ({ browser }) => {
    const { ana } = await cast();
    const b = await seedBooking({}, { guest: "post" });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    await expect(page.getByText(b.booking_ref).first()).toBeVisible();
    await act(page, /Publicar para conductores|Post to drivers/, /Sí, publicar|Yes, post it/);
    await expect.poll(async () => (await booking(b.id)).status).toBe("pending_bids");
    const after = await booking(b.id);
    expect(after.assigned_driver_id).toBeNull();
    expect(c(after.total_price)).toBe(20000);
    expect(c(after.driver_payout)).toBe(16000);
    expect(c(after.platform_fee)).toBe(4000);
    expect(c(after.amount_paid)).toBe(0);
    const window = Date.parse(after.posting_closes_at) - Date.parse(after.posted_at);
    expect(Math.abs(window - 3_600_000)).toBeLessThan(5_000);
    expect(Date.parse(after.posting_closes_at)).toBeGreaterThan(Date.now());
    // An approved driver now finds it on the job board.
    const jobs = await ana.as.rpc("driver_jobs");
    expect(jobs.error).toBeNull();
    expect(JSON.stringify(jobs.data)).toContain(b.id);
  });

  test("T2.2 two drivers say yes; the team accepts one: driver, vehicle and payout saved, the other offer declined, price unchanged", async ({ browser }) => {
    const { ana, bruno } = await cast();
    const b = await seedBooking({ status: "pending_bids" }, { guest: "accept" });
    // No bidding (migration 0071): any amount sent is ignored, both offers are the listed $160.
    const low = await offer(ana, b.id, 150);
    const high = await offer(bruno, b.id, 170);
    expect(c(low.bid_amount)).toBe(16000);
    expect(c(high.bid_amount)).toBe(16000);
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const offers = page.locator("#offers");
    await expect(offers.getByText(ana.name).first()).toBeVisible();
    await expect(offers.getByText(bruno.name).first()).toBeVisible();
    await expect(offers).toContainText("$160.00");
    await expect(offers).not.toContainText("$170.00");
    const brunoRow = offers.locator("li").filter({ hasText: bruno.name });
    await actIn(brunoRow, /^(Aceptar oferta|Accept)$/, /Sí, aceptar esta oferta|Yes, accept this offer/);
    await expect.poll(async () => (await booking(b.id)).status).toBe("confirmed");
    const after = await booking(b.id);
    expect(after.assigned_driver_id).toBe(bruno.id);
    expect(after.assigned_vehicle_id).toBe(bruno.vehicleId);
    expect(c(after.driver_payout)).toBe(16000);
    expect(c(after.total_price)).toBe(20000); // the traveller's price never moves
    expect(c(after.platform_fee)).toBe(4000);
    expect(c(after.platform_fee) + c(after.driver_payout)).toBe(c(after.total_price));
    expect(after.claimed_at).not.toBeNull();
    const bids = await bidsOf(b.id);
    expect(bids.find((x) => x.id === high.id)?.status).toBe("accepted");
    expect(bids.find((x) => x.id === low.id)?.status).toBe("declined");
    acceptedBookingId = b.id;
  });

  test("T2.3 once an offer is accepted, the declined one can't be accepted any more", async () => {
    const { admin, ana } = await cast();
    expect(acceptedBookingId, "needs T2.2").not.toBe("");
    const bid = (await bidsOf(acceptedBookingId)).find((x) => x.driver_id === ana.id);
    const r = await admin.as.rpc("accept_offer", { p_bid: bid!.id });
    expect(r.error?.message ?? "").toMatch(/no longer open/);
    const after = await booking(acceptedBookingId);
    expect(c(after.driver_payout)).toBe(16000);
    expect((await bidsOf(acceptedBookingId)).filter((x) => x.status === "accepted")).toHaveLength(1);
  });

  test("T2.4 an amount above the traveller's price is ignored, and an old custom offer is paid the listed payout", async ({ browser }) => {
    const { ana } = await cast();
    const b = await seedBooking({ status: "pending_bids", total_price: 100, driver_payout: 90, platform_fee: 10 }, { guest: "toohigh" });
    // No bidding (migration 0071): an older app's amount is ignored, never refused (no price in any message).
    const sent = await ana.as.rpc("offer_job", { p_booking: b.id, p_vehicle: ana.vehicleId, p_amount: 115, p_note: null });
    expect(sent.error).toBeNull();
    expect(c((await bidsOf(b.id))[0].bid_amount)).toBe(9000);
    // An offer with its own amount from before 0071 (written by the server here) is paid the payout.
    await db.from("bids").update({ bid_amount: 115 }).eq("booking_id", b.id);
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const row = page.locator("#offers li").filter({ hasText: ana.name });
    await actIn(row, /^(Aceptar oferta|Accept)$/, /Sí, aceptar esta oferta|Yes, accept this offer/);
    await expect.poll(async () => (await booking(b.id)).status).toBe("confirmed");
    const after = await booking(b.id);
    expect(after.assigned_driver_id).toBe(ana.id);
    expect(c(after.driver_payout)).toBe(9000);
    expect(c(after.platform_fee)).toBe(1000);
    expect(c((await bidsOf(b.id))[0].bid_amount)).toBe(9000);
  });

  test("T2.5 removing the driver from a confirmed booking needs a reason", async ({ browser }) => {
    const { ana } = await cast();
    const b = await seedBooking({ status: "confirmed", assigned_driver_id: ana.id, assigned_vehicle_id: ana.vehicleId }, { guest: "noreason" });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#dispatch form");
    await form.locator('select[name="assignment"]').selectOption("");
    await actIn(form, SAVE, YES);
    await expect(form.getByRole("alert")).toContainText(/Diga por qué|Say why/);
    const after = await booking(b.id);
    expect(after.status).toBe("confirmed");
    expect(after.assigned_driver_id).toBe(ana.id);
  });

  test("T2.6 removing the driver (team decision) reopens the booking for drivers, records it and alerts the team", async ({ browser }) => {
    const { ana } = await cast();
    const b = await seedBooking({ status: "confirmed", assigned_driver_id: ana.id, assigned_vehicle_id: ana.vehicleId }, { guest: "reopen" });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#dispatch form");
    await form.locator('select[name="assignment"]').selectOption("");
    await form.locator('select[name="removal_reason"]').selectOption("team");
    await actIn(form, SAVE, YES);
    await expect.poll(async () => (await booking(b.id)).status).toBe("pending_bids");
    const after = await booking(b.id);
    expect(after.assigned_driver_id).toBeNull();
    expect(after.assigned_vehicle_id).toBeNull();
    expect(Date.parse(after.posting_closes_at)).toBeGreaterThan(Date.now() + 50 * 60_000);
    expect(c(after.total_price)).toBe(20000);
    expect(c(after.driver_payout)).toBe(16000);
    await expect
      .poll(async () => (await db.from("booking_events").select("action, after").eq("booking_id", b.id).eq("action", "driver_removed")).data?.length ?? 0)
      .toBe(1);
    const { data: ev } = await db.from("booking_events").select("after").eq("booking_id", b.id).eq("action", "driver_removed").single();
    expect(ev!.after).toMatchObject({ reason: "team", reopened: true });
    await expect
      .poll(async () => (await db.from("team_alerts").select("id").eq("kind", "driver_removed").like("dedupe_key", `${b.id}:${ana.id}:%`)).data?.length ?? 0)
      .toBe(1);
  });

  test("T2.7 assigning a driver by hand confirms a booking open for offers and keeps the price and payout", async ({ browser }) => {
    const { ana, bruno } = await cast();
    const b = await seedBooking({ status: "pending_bids" }, { guest: "byhand" });
    await offer(ana, b.id, 150);
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#dispatch form");
    await form.locator('select[name="assignment"]').selectOption(`${bruno.id}:${bruno.vehicleId}`);
    await actIn(form, SAVE, YES);
    await expect.poll(async () => (await booking(b.id)).status).toBe("confirmed");
    const after = await booking(b.id);
    expect(after.assigned_driver_id).toBe(bruno.id);
    expect(after.assigned_vehicle_id).toBe(bruno.vehicleId);
    expect(c(after.total_price)).toBe(20000);
    expect(c(after.driver_payout)).toBe(16000);
    expect(c(after.platform_fee)).toBe(4000);
    handAssignedBookingId = b.id;
  });

  test("T2.8 after a hand assignment, the other driver's offer is no longer left waiting", async () => {
    const { ana } = await cast();
    expect(handAssignedBookingId, "needs T2.7").not.toBe("");
    // Accepting an offer declines the rest (accept_offer); a hand assignment should close them too,
    // or the other driver's offer stays "submitted" on a booking that is no longer on the board.
    const mine = (await bidsOf(handAssignedBookingId)).find((x) => x.driver_id === ana.id);
    expect(mine?.status).not.toBe("submitted");
  });

  test("T2.9 a booking can't be marked confirmed without a driver", async ({ browser }) => {
    const b = await seedBooking({}, { guest: "nodriver" });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#dispatch form");
    await form.locator('select[name="status"]').selectOption("confirmed");
    await actIn(form, SAVE);
    await expect(form.getByRole("alert")).toContainText(/Asigne un conductor|Assign a driver before/);
    expect((await booking(b.id)).status).toBe("pending_payment");
  });

  test("T2.10 saving the dispatch form never overwrites money received meanwhile; the amount changes only when edited", async ({ browser }) => {
    const b = await seedBooking({}, { guest: "paidwas" });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#dispatch form");
    await expect(form.locator('input[name="amount_paid"]')).toHaveValue("0");
    // A card is charged while the page is open.
    await db.from("bookings").update({ amount_paid: 50 }).eq("id", b.id);
    await form.locator('textarea[name="admin_notes"]').fill(`Called the traveller (${RUN})`);
    await actIn(form, SAVE);
    await expect
      .poll(async () => (await db.from("booking_admin_notes").select("notes").eq("booking_id", b.id).maybeSingle()).data?.notes ?? "")
      .toContain(RUN);
    expect(c((await booking(b.id)).amount_paid)).toBe(5000);

    // Now the team really changes it: asked first, then saved.
    await page.reload();
    // As in team(): let the page finish starting up, or the click skips the "are you sure?" box.
    await page.waitForLoadState("networkidle");
    await form.locator('input[name="amount_paid"]').fill("120");
    await form.getByRole("button", { name: SAVE }).click();
    await expect(form.getByRole("alertdialog")).toContainText(/50/);
    await form.getByRole("button", { name: YES }).click();
    await expect.poll(async () => c((await booking(b.id)).amount_paid)).toBe(12000);
  });

  test("T2.11 the traveller cancels 24 h or more before pickup: full refund of what was received", async ({ browser }) => {
    const b = await seedBooking({ amount_paid: 150 }, { guest: "cancel-early", day: dayFromNow(5) });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#cancel form");
    await expect(form.getByRole("radio", { name: /El viajero|The traveller/ })).toBeChecked();
    await expect(form.locator('input[name="refund_due"]')).toHaveValue("150.00");
    await actIn(form, /Cancelar la reserva|Cancel the booking/, /Sí, cancelar|Yes, cancel it/);
    await expect.poll(async () => (await booking(b.id)).status).toBe("cancelled");
    const { data: r } = await db.from("booking_refunds").select("*").eq("booking_id", b.id).single();
    expect(r!.cancelled_by).toBe("traveller");
    expect(r!.refund_rule).toBe("free_24h");
    expect(c(r!.amount_received)).toBe(15000);
    expect(c(r!.refund_policy)).toBe(15000);
    expect(c(r!.refund_due)).toBe(15000);
    expect(r!.refund_paid_amount).toBeNull();
    refundBookingId = b.id;
  });

  test("T2.12 marking the refund as paid records amount, date and method", async ({ browser }) => {
    expect(refundBookingId, "needs T2.11").not.toBe("");
    const page = await team(browser, `/admin/bookings/${refundBookingId}`);
    const card = page.locator("#cancel");
    await expect(card.locator('input[name="amount"]')).toHaveValue("150.00");
    await actIn(card, /Marcar reembolso como pagado|Mark refund as paid/);
    await expect.poll(async () => (await db.from("booking_refunds").select("refund_paid_amount").eq("booking_id", refundBookingId).single()).data?.refund_paid_amount).not.toBeNull();
    const { data: r } = await db.from("booking_refunds").select("*").eq("booking_id", refundBookingId).single();
    expect(c(r!.refund_paid_amount)).toBe(15000);
    expect(r!.refund_method).toBe("card");
    expect(r!.refund_paid_on).toBe(dayFromNow(0));
    // The traveller is told once (launch rehearsal 2026-12-31): one "refund sent" notice in the
    // history, and their trip page shows the refund and a way to reach the team.
    await expect
      .poll(async () => (await db.from("booking_events").select("id").eq("booking_id", refundBookingId).eq("action", "notified").eq("after->>kind", "refund_sent")).data?.length)
      .toBe(1);
    const { data: bk } = await db.from("bookings").select("trip_id").eq("id", refundBookingId).single();
    const { data: tr } = await db.from("trips").select("access_token").eq("id", bk!.trip_id).single();
    await page.goto(`/trip/${tr!.access_token}`);
    await expect(page.getByText(/Refund of \$150\.00 sent on|Reembolso de \$150\.00 enviado el/)).toBeVisible();
    await expect(page.getByRole("link", { name: "WhatsApp" }).first()).toBeVisible();
  });

  test("T2.13 the traveller cancels less than 24 h before pickup: no refund", async ({ browser }) => {
    const b = await seedBooking({ amount_paid: 150 }, { guest: "cancel-late", at: new Date(Date.now() + 10 * 3_600_000).toISOString() });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#cancel form");
    await expect(form.locator('input[name="refund_due"]')).toHaveValue("0.00");
    await actIn(form, /Cancelar la reserva|Cancel the booking/, /Sí, cancelar|Yes, cancel it/);
    await expect.poll(async () => (await booking(b.id)).status).toBe("cancelled");
    const { data: r } = await db.from("booking_refunds").select("*").eq("booking_id", b.id).single();
    expect(r!.refund_rule).toBe("late_or_no_show");
    expect(c(r!.refund_due)).toBe(0);
    expect(c(r!.amount_received)).toBe(15000);
  });

  test("T2.14 the team cancels a confirmed booking: full refund, rule 'we cancelled'", async ({ browser }) => {
    const { ana } = await cast();
    const b = await seedBooking(
      { status: "confirmed", assigned_driver_id: ana.id, assigned_vehicle_id: ana.vehicleId, amount_paid: 80 },
      { guest: "cancel-team", at: new Date(Date.now() + 5 * 3_600_000).toISOString() },
    );
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#cancel form");
    await form.getByRole("radio", { name: /Nosotros \(el equipo\)|Us \(the team\)/ }).check();
    await expect(form.locator('input[name="refund_due"]')).toHaveValue("80.00");
    await actIn(form, /Cancelar la reserva|Cancel the booking/, /Sí, cancelar|Yes, cancel it/);
    await expect.poll(async () => (await booking(b.id)).status).toBe("cancelled");
    const { data: r } = await db.from("booking_refunds").select("*").eq("booking_id", b.id).single();
    expect(r!.cancelled_by).toBe("team");
    expect(r!.refund_rule).toBe("we_cancelled");
    expect(c(r!.refund_due)).toBe(8000);
  });

  test("T2.15 a refund different from the policy needs a reason, and can never exceed what was received", async ({ browser }) => {
    const b = await seedBooking({ amount_paid: 100 }, { guest: "cancel-reason", day: dayFromNow(6) });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#cancel form");
    const due = form.locator('input[name="refund_due"]');
    await expect(due).toHaveValue("100.00");

    await due.fill("40");
    await expect(form.getByRole("alert").first()).toContainText(/escriba el motivo|write the reason/);
    await form.getByRole("button", { name: /Cancelar la reserva|Cancel the booking/ }).click();
    await page.waitForTimeout(1000);
    expect((await booking(b.id)).status).not.toBe("cancelled");

    await due.fill("150");
    await form.locator('textarea[name="reason"]').fill("Goodwill gesture");
    await expect(form.getByRole("alert").first()).toContainText(/mayor que lo recibido|more than what was received/);
    await form.getByRole("button", { name: /Cancelar la reserva|Cancel the booking/ }).click();
    await page.waitForTimeout(1500);
    expect((await booking(b.id)).status).not.toBe("cancelled");

    await due.fill("40");
    await actIn(form, /Cancelar la reserva|Cancel the booking/, /Sí, cancelar|Yes, cancel it/);
    await expect.poll(async () => (await booking(b.id)).status).toBe("cancelled");
    const { data: r } = await db.from("booking_refunds").select("*").eq("booking_id", b.id).single();
    expect(c(r!.refund_policy)).toBe(10000);
    expect(c(r!.refund_due)).toBe(4000);
    expect(r!.refund_reason).toBe("Goodwill gesture");
  });

  test("T2.16 cancelling a booking that is open for offers leaves no offer waiting", async ({ browser }) => {
    const { ana } = await cast();
    const b = await seedBooking({ status: "pending_bids" }, { guest: "cancel-offers" });
    await offer(ana, b.id, 155);
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#cancel form");
    await form.getByRole("radio", { name: /Nosotros \(el equipo\)|Us \(the team\)/ }).check();
    await actIn(form, /Cancelar la reserva|Cancel the booking/, /Sí, cancelar|Yes, cancel it/);
    await expect.poll(async () => (await booking(b.id)).status).toBe("cancelled");
    // The driver's offer on a cancelled booking should be closed, not left "submitted".
    expect((await bidsOf(b.id))[0].status).not.toBe("submitted");
  });

  test("T2.17 changing the pickup time shows the new price but keeps the old one unless the team picks it", async ({ browser }) => {
    const day = dayFromNow(25);
    const b = await seedBooking({ amount_paid: 50 }, { guest: "edit-keep", day });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#edit-trip form");
    await form.locator('select[name="time"]').selectOption("23:00");
    await actIn(form, /Revisar cambios y precio|Review changes and price/);
    await expect(form.getByText(/Qué cambia|What changes/)).toBeVisible();
    await expect(form.getByRole("radio", { name: /Mantener el precio|Keep the price/ })).toBeChecked();
    await expect(form).toContainText(/Ya se recibieron \$50\.00|\$50\.00 was already received/);
    await actIn(form, /^(Guardar cambios|Save changes)$/, /^(Sí, guardar|Yes, save)$/);
    await expect.poll(async () => Date.parse((await booking(b.id)).scheduled_at)).toBe(Date.parse(`${day}T23:00:00-06:00`));
    const after = await booking(b.id);
    expect(c(after.total_price)).toBe(20000);
    expect(c(after.driver_payout)).toBe(16000);
    expect(c(after.platform_fee)).toBe(4000);
    expect(c(after.night_premium)).toBe(0);
    expect(c(after.amount_paid)).toBe(5000);
  });

  test("T2.18 'use the new price' saves exactly the price shown, night premium included, and payout + our share = price", async ({ browser }) => {
    const b = await seedBooking({}, { guest: "edit-new", day: dayFromNow(26) });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#edit-trip form");
    await form.locator('select[name="time"]').selectOption("23:00");
    await actIn(form, /Revisar cambios y precio|Review changes and price/);
    const choice = form.locator("label").filter({ has: page.getByRole("radio", { name: /Usar el precio nuevo|Use the new price/ }) });
    await choice.getByRole("radio").check();
    const shown = dollars(await choice.textContent());
    expect(shown).toBeGreaterThan(0);
    await form.getByRole("button", { name: /^(Guardar cambios|Save changes)$/ }).click();
    await expect(form.getByRole("alertdialog")).toContainText(`$${shown.toFixed(2)}`);
    await form.getByRole("button", { name: /^(Sí, guardar|Yes, save)$/ }).click();
    await expect.poll(async () => c((await booking(b.id)).total_price)).toBe(Math.round(shown * 100));
    const after = await booking(b.id);
    expect(c(after.night_premium)).toBeGreaterThan(0);
    expect(c(after.driver_payout)).toBeGreaterThan(0);
    expect(c(after.driver_payout)).toBeLessThan(c(after.total_price));
    expect(c(after.driver_payout) + c(after.platform_fee)).toBe(c(after.total_price));
  });

  test("T2.19 the trip edit refuses a past date and contact details in the driver's message", async ({ browser }) => {
    const b = await seedBooking({}, { guest: "edit-refuse" });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#edit-trip form");
    await form.locator('input[name="date"]').fill(dayFromNow(-2));
    await actIn(form, /Revisar cambios y precio|Review changes and price/);
    await expect(form.getByRole("alert")).toContainText(/ya pasó|in the past/);
    await form.locator('input[name="date"]').fill(dayFromNow(21));
    await form.locator('input[name="driverNotes"]').fill("WhatsApp me at 8888 7777");
    await actIn(form, /Revisar cambios y precio|Review changes and price/);
    await expect(form.getByRole("alert")).toContainText(/Sin teléfonos|No phone numbers/);
    const after = await booking(b.id);
    expect(after.scheduled_at).toBe(b.scheduled_at);
    expect(after.driver_notes ?? "").not.toContain("8888");
  });

  test("T2.20 a cancelled booking can no longer be edited or cancelled again", async ({ browser }) => {
    const b = await seedBooking({ status: "cancelled" }, { guest: "edit-cancelled" });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    await expect(page.getByText(b.booking_ref).first()).toBeVisible();
    await expect(page.locator("#edit-trip")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Cancelar la reserva|Cancel the booking/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Publicar para conductores|Post to drivers/ })).toHaveCount(0);
  });

  // Launch rehearsal 2026-12-31 (src/lib/bookingSave.ts): the booking page must not damage a booking.
  test("T2.21 the trip edit left open in an old tab is refused instead of overwriting a newer change", async ({ browser }) => {
    const day = dayFromNow(27);
    const b = await seedBooking({}, { guest: "edit-stale", day });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const old = page.locator("#edit-trip form");
    await old.locator('select[name="time"]').selectOption("10:00");
    await actIn(old, /Revisar cambios y precio|Review changes and price/);
    await expect(old.getByText(/Qué cambia|What changes/)).toBeVisible();
    // Meanwhile the same booking is changed from another tab.
    const other = await page.context().newPage();
    await other.goto(`/admin/bookings/${b.id}`);
    await other.waitForLoadState("networkidle");
    const form = other.locator("#edit-trip form");
    await form.locator('select[name="time"]').selectOption("06:00");
    await actIn(form, /Revisar cambios y precio|Review changes and price/);
    await actIn(form, /^(Guardar cambios|Save changes)$/, /^(Sí, guardar|Yes, save)$/);
    await expect.poll(async () => Date.parse((await booking(b.id)).scheduled_at)).toBe(Date.parse(`${day}T06:00:00-06:00`));
    await other.close();
    // The old tab's save is refused and nothing is written.
    await actIn(old, /^(Guardar cambios|Save changes)$/, /^(Sí, guardar|Yes, save)$/);
    await expect(old.getByRole("alert")).toContainText(/cambió desde que la abrió|changed since you opened it/);
    expect(Date.parse((await booking(b.id)).scheduled_at)).toBe(Date.parse(`${day}T06:00:00-06:00`));
  });

  test("T2.22 a cancelled booking whose refund is recorded as paid can't be reopened; without it, it reopens clean", async ({ browser }) => {
    const b = await seedBooking({ status: "cancelled", amount_paid: 162, total_price: 162, driver_payout: 129.6, platform_fee: 32.4 }, { guest: "reopen-paid" });
    const ref = await db.from("booking_refunds").insert({
      booking_id: b.id,
      cancelled_by: "team",
      amount_received: 162,
      refund_policy: 162,
      refund_rule: "we_cancelled",
      refund_due: 162,
      refund_paid_amount: 162,
      refund_paid_on: dayFromNow(0),
      refund_method: "card",
    });
    expect(ref.error).toBeNull();
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#dispatch form");
    await form.locator('select[name="status"]').selectOption("pending_payment");
    await actIn(form, SAVE, YES);
    await expect(form.getByRole("alert")).toContainText(/No se puede reabrir|can't be reopened/);
    expect((await booking(b.id)).status).toBe("cancelled");
    // "Refund paid" undone (recorded by mistake): now it reopens, and the old refund row is gone.
    const undo = await db.from("booking_refunds").update({ refund_paid_amount: null, refund_paid_on: null, refund_method: null }).eq("booking_id", b.id);
    expect(undo.error).toBeNull();
    await team(browser, `/admin/bookings/${b.id}`);
    await form.locator('select[name="status"]').selectOption("pending_payment");
    await actIn(form, SAVE, YES);
    await expect.poll(async () => (await booking(b.id)).status).toBe("pending_payment");
    await expect.poll(async () => (await db.from("booking_refunds").select("booking_id").eq("booking_id", b.id)).data?.length).toBe(0);
  });

  test("T2.23 marking a trip completed before its pickup time asks first", async ({ browser }) => {
    const b = await seedBooking({}, { guest: "complete-early", day: dayFromNow(28) });
    const page = await team(browser, `/admin/bookings/${b.id}`);
    const form = page.locator("#dispatch form");
    await form.locator('select[name="status"]').selectOption("completed");
    await actIn(form, SAVE);
    await expect(form.getByRole("alertdialog")).toContainText(/todavía no llega|hasn't come yet/);
    await actIn(form, /^(No, volver|No, go back)$/);
    await expect(form.getByRole("alertdialog")).toHaveCount(0);
    expect((await booking(b.id)).status).toBe("pending_payment");
  });
});

/* ================================================================== 3. Booking entered by the team */

/** Fills the "New booking" form: traveller, a ride SJO → La Fortuna (the form's default towns), Standard Sedan. */
async function fillManual(page: Page, o: { name?: string; email: string; phone?: string; date?: string; cash?: boolean }) {
  await page.goto("/admin/bookings/new");
  await page.waitForLoadState("networkidle");
  const form = page.locator("form").filter({ has: page.locator('input[name="phone"]') });
  if (o.name !== "") await form.locator('input[name="name"]').fill(o.name ?? `Manny Manual ${RUN}`);
  await form.locator('input[name="email"]').fill(o.email);
  await form.locator('input[name="phone"]').fill(o.phone ?? "+1 555 777 1234");
  await form.locator('input[name="date"]').fill(o.date ?? dayFromNow(50));
  await form.locator("select").filter({ has: page.locator('option[value="sedan"]') }).selectOption("sedan");
  if (o.cash) await form.locator('input[name="mode"][value="cash_driver"]').check();
  return form;
}

async function quoteAndCreate(form: Locator) {
  await actIn(form, /Calcular precio|Work out the price/);
  const total = dollars(await form.locator("span.text-2xl").first().textContent());
  await actIn(form, /^(Crear reserva|Create booking)$/, /Sí, crear la reserva|Yes, create the booking/);
  return total;
}

test.describe("T3 booking entered by the team", () => {
  test("T3.1 the team enters a WhatsApp booking: priced like the website, awaiting payment, recorded as the team's", async ({ browser }) => {
    const email = mail("manual");
    const page = await team(browser, "/admin/bookings/new");
    const form = await fillManual(page, { email });
    const total = await quoteAndCreate(form);
    const done = page.getByRole("status").filter({ hasText: /Reserva creada|Booking created/ });
    await expect(done).toBeVisible();
    const ref = (await done.textContent())!.match(/CRPT-\d+/)![0];
    const { data: b } = await db.from("bookings").select("*").eq("booking_ref", ref).single();
    expect(b.status).toBe("pending_payment");
    expect(c(b.total_price)).toBe(Math.round(total * 100));
    expect(c(b.cash_fee)).toBe(0);
    expect(c(b.driver_payout)).toBeGreaterThan(0);
    expect(c(b.driver_payout) + c(b.platform_fee)).toBe(c(b.total_price));
    expect(b.payment_mode).toBe("full_100");
    const trips = await tripsOf(email);
    expect(trips).toHaveLength(1);
    expect(trips[0].guest_phone).toBe("+1 555 777 1234");
    const { data: ev } = await db.from("booking_events").select("action").eq("booking_id", b.id).eq("action", "created_by_team");
    expect(ev).toHaveLength(1);
    // A team entry sends the team no "new request" alert (they typed it themselves).
    await page.waitForTimeout(2000);
    const { data: alerts } = await db.from("team_alerts").select("id").eq("dedupe_key", b.id);
    expect(alerts).toHaveLength(0);
  });

  test("T3.2 the team's entries are not limited like website requests", async ({ browser }) => {
    const email = mail("busy");
    // This traveller already used up the website limit (3 an hour per email, 5 per network).
    const used = await db.from("request_log").insert(Array.from({ length: 6 }, () => ({ ip: TEAM_IP, email })));
    expect(used.error).toBeNull();
    const page = await team(browser, "/admin/bookings/new");
    const form = await fillManual(page, { email });
    await quoteAndCreate(form);
    await expect(page.getByRole("status").filter({ hasText: /Reserva creada|Booking created/ })).toBeVisible();
    expect(await tripsOf(email)).toHaveLength(1);
    const { count } = await db.from("request_log").select("id", { count: "exact", head: true }).eq("email", email);
    expect(count).toBe(6);
  });

  test("T3.3 a cash booking adds the cash booking fee on top of the price", async ({ browser }) => {
    const email = mail("manual-cash");
    const page = await team(browser, "/admin/bookings/new");
    const form = await fillManual(page, { email, cash: true });
    await actIn(form, /Calcular precio|Work out the price/);
    await expect(form).toContainText(/cargo por efectivo|cash fee/);
    const shown = dollars(await form.locator("span.text-2xl").first().textContent());
    await actIn(form, /^(Crear reserva|Create booking)$/, /Sí, crear la reserva|Yes, create the booking/);
    await expect(page.getByRole("status").filter({ hasText: /Reserva creada|Booking created/ })).toBeVisible();
    const [b] = await (async () => {
      const ids = (await tripsOf(email)).map((t) => t.id as string);
      return (await db.from("bookings").select("*").in("trip_id", ids)).data ?? [];
    })();
    expect(b.payment_mode).toBe("cash_driver");
    expect(c(b.cash_fee)).toBeGreaterThan(0);
    expect(c(b.total_price) + c(b.cash_fee)).toBe(Math.round(shown * 100));
    expect(c(b.driver_payout) + c(b.platform_fee)).toBe(c(b.total_price));
  });

  test("T3.4 a past date can't be priced", async ({ browser }) => {
    const page = await team(browser, "/admin/bookings/new");
    const form = await fillManual(page, { email: mail("manual-past"), date: dayFromNow(-1) });
    await actIn(form, /Calcular precio|Work out the price/);
    await expect(form.getByRole("alert")).toContainText(/ya pasó|in the past/);
    await expect(form.getByRole("button", { name: /^(Crear reserva|Create booking)$/ })).toBeDisabled();
  });

  test("T3.5 a phone number that is too short is refused and nothing is saved", async ({ browser }) => {
    const email = mail("manual-phone");
    const page = await team(browser, "/admin/bookings/new");
    const form = await fillManual(page, { email, phone: "123" });
    await quoteAndCreate(form);
    await expect(form.getByRole("alert")).toContainText(/número de celular|mobile number/);
    expect(await tripsOf(email)).toHaveLength(0);
  });

  test("T3.6 without the traveller's name the booking isn't created", async ({ browser }) => {
    const email = mail("manual-noname");
    const page = await team(browser, "/admin/bookings/new");
    const form = await fillManual(page, { email, name: "" });
    await actIn(form, /Calcular precio|Work out the price/);
    await form.getByRole("button", { name: /^(Crear reserva|Create booking)$/ }).click();
    await expect(form.getByRole("alertdialog")).toHaveCount(0);
    await page.waitForTimeout(1000);
    expect(await tripsOf(email)).toHaveLength(0);
  });
});

/* ================================================================== 4. Drivers */

test.describe("T4 drivers", () => {
  test("T4.1 approving a driver with an ICT permit number makes them a driver and shows the ICT badge", async ({ browser }) => {
    const p = await applicant("ict-yes", { ict_permit_number: "ICT-2026-0042" });
    expect((await driverRow(p.id)).ict_verified).toBe(false);
    const page = await team(browser, `/admin/drivers/${p.id}`);
    const form = driverForm(page, p.id);
    await form.getByRole("radio", { name: /Aprobar \(lo convierte|Approve \(makes/ }).check();
    await actIn(form, SAVE);
    await expect.poll(async () => (await driverRow(p.id)).kyc_status).toBe("approved");
    const d = await driverRow(p.id);
    expect(d.ict_verified).toBe(true);
    expect(d.needs_review).toBe(false);
    const { data: prof } = await db.from("profiles").select("role").eq("id", p.id).single();
    expect(prof!.role).toBe("driver");
  });

  test("T4.2 approving a driver without a permit number gives no ICT badge", async ({ browser }) => {
    const p = await applicant("ict-no");
    const page = await team(browser, `/admin/drivers/${p.id}`);
    const form = driverForm(page, p.id);
    await form.getByRole("radio", { name: /Aprobar \(lo convierte|Approve \(makes/ }).check();
    await actIn(form, SAVE);
    await expect.poll(async () => (await driverRow(p.id)).kyc_status).toBe("approved");
    expect((await driverRow(p.id)).ict_verified).toBe(false);
  });

  test("T4.3 a criminal record certificate older than 30 days blocks the first approval", async ({ browser }) => {
    const p = await applicant("old-record", { criminal_record_date: dayFromNow(-45) });
    const page = await team(browser, `/admin/drivers/${p.id}`);
    const form = driverForm(page, p.id);
    await form.getByRole("radio", { name: /Aprobar \(lo convierte|Approve \(makes/ }).check();
    await actIn(form, SAVE);
    await expect(form.getByRole("alert")).toContainText(/hoja de delincuencia|criminal record certificate/);
    expect((await driverRow(p.id)).kyc_status).toBe("pending");
  });

  test("T4.4 a missing required document blocks the approval", async ({ browser }) => {
    const p = await applicant("missing-doc");
    const d = await driverRow(p.id);
    const docs = { ...(d.documents as Record<string, string>) };
    delete docs.criminal_record;
    await db.from("drivers").update({ documents: docs }).eq("id", p.id);
    const page = await team(browser, `/admin/drivers/${p.id}`);
    const form = driverForm(page, p.id);
    await form.getByRole("radio", { name: /Aprobar \(lo convierte|Approve \(makes/ }).check();
    await actIn(form, SAVE);
    await expect(form.getByRole("alert")).toContainText(/Todavía falta|Still missing/);
    expect((await driverRow(p.id)).kyc_status).toBe("pending");
  });

  test("T4.5 'changes checked' on an approved driver who added a permit turns the ICT badge on", async ({ browser }) => {
    const d = await approvedDriver(mail("ict-check"), `Iris Check ${RUN}`);
    // The driver added a permit number; their changes wait for the team.
    await db.from("drivers").update({ ict_permit_number: "ICT-2026-0777", needs_review: true }).eq("id", d.id);
    expect((await driverRow(d.id)).ict_verified).toBe(false);
    const page = await team(browser, `/admin/drivers/${d.id}`);
    const form = driverForm(page, d.id);
    await form.getByRole("radio", { name: /Cambios revisados|Changes checked/ }).check();
    await actIn(form, SAVE);
    await expect.poll(async () => (await driverRow(d.id)).needs_review).toBe(false);
    const after = await driverRow(d.id);
    expect(after.kyc_status).toBe("approved");
    expect(after.ict_verified).toBe(true);
  });

  test("T4.6 a driver who changes their ICT number loses the badge until the team checks it again", async () => {
    const d = await approvedDriver(mail("ict-change"), `Ivo Change ${RUN}`);
    await db.from("drivers").update({ ict_permit_number: "ICT-2026-0100", ict_verified: true }).eq("id", d.id);
    expect((await driverRow(d.id)).ict_verified).toBe(true);
    const own = await d.as.from("drivers").update({ ict_permit_number: "ICT-2026-0999" }).eq("id", d.id).select("id");
    expect(own.error).toBeNull();
    const after = await driverRow(d.id);
    expect(after.ict_permit_number).toBe("ICT-2026-0999");
    expect(after.ict_verified).toBe(false);
    // And they can never switch it on themselves.
    await d.as.from("drivers").update({ ict_verified: true }).eq("id", d.id);
    expect((await driverRow(d.id)).ict_verified).toBe(false);
  });

  test("T4.7 rejecting a driver needs a message; once rejected there is no ICT badge", async ({ browser }) => {
    const p = await applicant("reject", { ict_permit_number: "ICT-2026-0555" });
    const page = await team(browser, `/admin/drivers/${p.id}`);
    const form = driverForm(page, p.id);
    await form.locator('textarea[name="note"]').fill("");
    await form.getByRole("radio", { name: /^(Rechazar|Reject)$/ }).check();
    await actIn(form, SAVE, YES);
    await expect(form.getByRole("alert")).toContainText(/Agregue un mensaje|Add a short message/);
    expect((await driverRow(p.id)).kyc_status).toBe("pending");
    // After a refused save the page keeps the choice: only the message is added.
    await expect(form.getByRole("radio", { name: /^(Rechazar|Reject)$/ })).toBeChecked();
    await form.locator('textarea[name="note"]').fill("Your licence photo is unreadable.");
    await actIn(form, SAVE, YES);
    await expect.poll(async () => (await driverRow(p.id)).kyc_status).toBe("rejected");
    const d = await driverRow(p.id);
    expect(d.ict_verified).toBe(false);
    expect(d.kyc_note).toBe("Your licence photo is unreadable.");
  });

  test("T4.8 a suspended driver can no longer offer on jobs", async ({ browser }) => {
    const { carla } = await cast();
    const page = await team(browser, `/admin/drivers/${carla.id}`);
    const form = driverForm(page, carla.id);
    await form.locator('textarea[name="note"]').fill("Insurance under review.");
    await form.getByRole("radio", { name: /^(Suspender|Suspend)$/ }).check();
    await actIn(form, SAVE, YES);
    await expect.poll(async () => (await driverRow(carla.id)).kyc_status).toBe("suspended");
    const job = await seedBooking({ status: "pending_bids" }, { guest: "suspended" });
    const r = await carla.as.rpc("offer_job", { p_booking: job.id, p_vehicle: carla.vehicleId, p_amount: 160, p_note: null });
    expect(r.error?.message ?? "").toMatch(/not approved/);
    expect(await bidsOf(job.id)).toHaveLength(0);
  });

  test("T4.9 approving a vehicle; rejecting one needs a message", async ({ browser }) => {
    const { ana } = await cast();
    const { data: v, error } = await db
      .from("driver_vehicles")
      .insert({
        driver_id: ana.id,
        status: "pending",
        vehicle_class: "van",
        make_model: "Hyundai Staria",
        plate: `V${Math.floor(Math.random() * 1e6)}`,
        year: 2024,
        color: "Grey",
        passenger_capacity: 8,
        ins_insurance_expiry: "2099-01-01",
        dekra_inspection_expiry: "2099-01-01",
        marchamo_year: 2099,
        // Every required vehicle document: approving refuses a vehicle with any missing (2026-12-30).
        documents: {
          insurance: `${ana.id}/vehicles/2/insurance-0.pdf`,
          dekra: `${ana.id}/vehicles/2/dekra-0.pdf`,
          marchamo: `${ana.id}/vehicles/2/marchamo-0.pdf`,
          vehicle_registration: `${ana.id}/vehicles/2/vehicle_registration-0.pdf`,
          plate_photo: `${ana.id}/vehicles/2/plate_photo-0.jpg`,
        },
        photos: [`${ana.id}/vehicles/2/photo-0.jpg`, `${ana.id}/vehicles/2/photo-1.jpg`],
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    const page = await team(browser, `/admin/drivers/${ana.id}`);
    const form = page.locator("form").filter({ has: page.locator(`input[name="vehicle_id"][value="${v!.id}"]`) }).filter({ has: page.locator('input[name="decision"]') });
    await form.getByRole("radio", { name: /^(Rechazar|Reject)$/ }).check();
    // Without a message the page may refuse straight away, before any "are you sure?".
    await form.getByRole("button", { name: SAVE }).filter({ visible: true }).first().click();
    const yes = form.getByRole("button", { name: YES }).filter({ visible: true }).first();
    if (await yes.isVisible({ timeout: 2000 }).catch(() => false)) await yes.click();
    await expect(form.getByRole("alert")).toContainText(/Agregue un mensaje|Add a short message/);
    expect((await db.from("driver_vehicles").select("status").eq("id", v!.id).single()).data!.status).toBe("pending");
    await form.getByRole("radio", { name: /Aprobar vehículo|Approve vehicle/ }).check();
    await actIn(form, SAVE);
    await expect.poll(async () => (await db.from("driver_vehicles").select("status").eq("id", v!.id).single()).data!.status).toBe("approved");
    // Ana's other vehicle is untouched.
    expect((await db.from("driver_vehicles").select("status").eq("id", ana.vehicleId).single()).data!.status).toBe("approved");
  });

  test("T4.10 contact details in booking notes are hidden, listed for the team with the original, and can be marked reviewed", async ({ browser }) => {
    const original = `Driver please WhatsApp me on +506 8888 7777 (${RUN})`;
    const b = await seedBooking({ driver_notes: original }, { guest: "flag" });
    expect(b.driver_notes).not.toContain("8888");
    expect(b.driver_notes).toContain("[hidden]");
    const { data: flags } = await db.from("contact_flags").select("*").eq("booking_id", b.id);
    expect(flags).toHaveLength(1);
    expect(flags![0].original).toBe(original);
    expect(flags![0].field).toBe("driver_notes");
    expect(flags![0].reviewed_at).toBeNull();
    const page = await team(browser, "/admin/flagged");
    const item = page.locator("li").filter({ hasText: RUN }).filter({ hasText: b.booking_ref });
    await expect(item).toContainText(original);
    await actIn(item, /Marcar como revisado|Mark reviewed/);
    await expect.poll(async () => (await db.from("contact_flags").select("reviewed_at").eq("id", flags![0].id).single()).data!.reviewed_at).not.toBeNull();
    await page.goto("/admin/flagged");
    await expect(page.locator("li").filter({ hasText: original })).toHaveCount(0);
  });
});

/* ================================================================== 5. Money */

test.describe("T5 money", () => {
  test("T5.1 the payouts page owes a driver exactly their completed, unsettled trips (cash trips netted)", async ({ browser }) => {
    const { pablo } = await cast();
    const mine = { assigned_driver_id: pablo.id, assigned_vehicle_id: pablo.vehicleId };
    const online = await seedBooking({ ...mine, status: "completed", amount_paid: 200 }, { guest: "pay-online", day: dayFromNow(-2) });
    const cash = await seedBooking(
      { ...mine, status: "completed", payment_mode: "cash_driver", total_price: 100, cash_fee: 5, driver_payout: 75, platform_fee: 25 },
      { guest: "pay-cash", day: dayFromNow(-1) },
    );
    const upcoming = await seedBooking({ ...mine, status: "confirmed", driver_payout: 99, platform_fee: 101 }, { guest: "pay-upcoming" });
    const settled = await seedBooking(
      { ...mine, status: "completed", amount_paid: 200, driver_payout: 111, platform_fee: 89, driver_settled_at: new Date().toISOString() },
      { guest: "pay-settled", day: dayFromNow(-3) },
    );
    const page = await team(browser, "/admin/payouts");
    const section = page.locator("section").filter({ hasText: pablo.name });
    await expect(section).toBeVisible();
    await expect(section).toContainText(online.booking_ref);
    await expect(section).toContainText(cash.booking_ref);
    await expect(section).not.toContainText(upcoming.booking_ref);
    await expect(section).not.toContainText(settled.booking_ref);
    // $160 owed for the online trip; the cash trip: collected $105, payout $75 → driver owes $30. Net $130.
    await expect(section.locator("h2").locator("..")).toContainText(/(Pagar al conductor|Pay the driver) \$130\.00/);
    await expect(section).toContainText(/(el conductor cobró|driver collected) \$105\.00/);
  });

  test("T5.2 settling a driver needs the tick box; then the trips leave the list", async ({ browser }) => {
    const { pablo } = await cast();
    const mine = { assigned_driver_id: pablo.id, assigned_vehicle_id: pablo.vehicleId };
    const a = await seedBooking({ ...mine, status: "completed", amount_paid: 200 }, { guest: "settle-a", day: dayFromNow(-4) });
    const page = await team(browser, "/admin/payouts");
    const section = page.locator("section").filter({ hasText: pablo.name });
    await expect(section).toContainText(a.booking_ref);
    await actIn(section, /(Marcar|Mark) \d+ (viajes? como liquidados?|trips? settled)/, YES);
    await expect(section.getByRole("alert")).toContainText(/Marque la casilla|Tick the box/);
    expect((await booking(a.id)).driver_settled_at).toBeNull();
    await section.locator('input[name="confirm"]').check();
    await actIn(section, /(Marcar|Mark) \d+ (viajes? como liquidados?|trips? settled)/, YES);
    await expect.poll(async () => (await booking(a.id)).driver_settled_at).not.toBeNull();
    await page.goto("/admin/payouts");
    await expect(page.getByText(a.booking_ref)).toHaveCount(0);
  });

  test("T5.3 the team creates a promo code from the promos page", async ({ browser }) => {
    const code = `TS${RUN}`.toUpperCase().slice(0, 28);
    const page = await team(browser, "/admin/promos");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: /Crear código|Create code/ }) });
    await form.locator('input[name="code"]').fill(code.toLowerCase());
    await form.locator('select[name="discount_type"]').selectOption("percent");
    await form.locator('input[name="value"]').fill("15");
    await actIn(form, /Crear código|Create code/, YES);
    await expect.poll(async () => (await db.from("promo_codes").select("*").eq("code", code)).data?.length ?? 0).toBe(1);
    const { data } = await db.from("promo_codes").select("*").eq("code", code).single();
    expect(data!.discount_type).toBe("percent");
    expect(Number(data!.value)).toBe(15);
    expect(data!.active).toBe(true);
    expect(data!.applies_to).toBe("both");
  });

  test("T5.4 a promo discount comes off half from our share and half from the driver's payout", async ({ request }) => {
    const { client } = await cast();
    const code = `TP${RUN}`.toUpperCase().slice(0, 28);
    const made = await db.from("promo_codes").insert({ code, discount_type: "percent", value: 20, applies_to: "both", active: true });
    expect(made.error).toBeNull();
    const { listCents, booking: b } = await requestTrip(request, client, { promoCode: code });
    expect(b.promo_code).toBe(code);
    const discount = c(b.promo_discount);
    expect(discount).toBeGreaterThan(0);
    expect(c(b.total_price)).toBe(listCents - discount);
    expect(Math.abs(discount - Math.round(listCents * 0.2))).toBeLessThanOrEqual(1);
    expect(c(b.driver_payout) + c(b.platform_fee)).toBe(c(b.total_price));
    const { data: red } = await db.from("promo_redemptions").select("*").eq("booking_id", b.id).single();
    expect(c(red!.discount)).toBe(discount);
    expect(c(red!.driver_part)).toBe(Math.floor(discount / 2));
    expect(c(red!.platform_part)).toBe(discount - Math.floor(discount / 2));
    // The payout before the code, minus the driver's half, is what the driver gets.
    expect(c(b.driver_payout) + c(red!.driver_part) + c(b.platform_fee) + c(red!.platform_part)).toBe(listCents);
  });

  test("T5.5 the money report adds up a day's bookings line by line (CSV) and in total (page)", async ({ browser }) => {
    const { rita } = await cast();
    const day = dayFromNow(321);
    const mine = { assigned_driver_id: rita.id, assigned_vehicle_id: rita.vehicleId };
    const online = await seedBooking({ ...mine, status: "completed", amount_paid: 200 }, { guest: "rep-online", day, time: "08:00" });
    const cash = await seedBooking(
      { ...mine, status: "completed", payment_mode: "cash_driver", total_price: 100, cash_fee: 5, driver_payout: 75, platform_fee: 25 },
      { guest: "rep-cash", day, time: "10:00" },
    );
    const cancelled = await seedBooking({ status: "cancelled", amount_paid: 300, total_price: 300, driver_payout: 240, platform_fee: 60 }, { guest: "rep-cancel", day, time: "12:00" });
    const refund = await db.from("booking_refunds").insert({
      booking_id: cancelled.id,
      cancelled_by: "team",
      amount_received: 300,
      refund_policy: 300,
      refund_rule: "we_cancelled",
      refund_due: 300,
    });
    expect(refund.error).toBeNull();
    const promo = await seedBooking(
      { status: "confirmed", ...mine, total_price: 90, driver_payout: 72, platform_fee: 18, promo_code: "SWEEPTEN", promo_discount: 10, amount_paid: 90 },
      { guest: "rep-promo", day, time: "14:00" },
    );

    const page = await team(browser, "/admin");
    const res = await page.request.get(`/admin/reports/export?from=${day}&to=${day}`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    const rows = parseCsv(await res.text());
    const line = (ref: string) => {
      const r = rows.find((x) => x[0] === ref);
      if (!r) throw new Error(`${ref} missing from the report`);
      return r;
    };
    // columns: 3 in totals, 8 list price, 10 discount, 11 our part, 12 driver's part, 13 price, 14 cash fee,
    // 15 booked, 19 payout, 20 our share, 21 online, 22 cash, 23 outstanding, 24 settlement, 27 refund owed
    const o = line(online.booking_ref);
    expect(o[3]).toMatch(/^(sí|yes)$/);
    expect([o[15], o[19], o[20], o[21], o[22], o[23], o[24]]).toEqual(["200.00", "160.00", "40.00", "200.00", "0.00", "0.00", "160.00"]);
    const k = line(cash.booking_ref);
    expect([k[13], k[14], k[15], k[19], k[20], k[21], k[22], k[23], k[24]]).toEqual(["100.00", "5.00", "105.00", "75.00", "25.00", "0.00", "105.00", "0.00", "-30.00"]);
    const x = line(cancelled.booking_ref);
    expect(x[3]).toMatch(/^no: (cancelada|cancelled)$/);
    expect(x[27]).toBe("300.00");
    const p = line(promo.booking_ref);
    expect([p[8], p[10], p[11], p[12], p[13], p[19], p[20]]).toEqual(["100.00", "10.00", "5.00", "5.00", "90.00", "72.00", "18.00"]);

    // The page adds up the same three counted bookings: $200 + $105 + $90 booked.
    await page.goto(`/admin/reports?from=${day}&to=${day}`);
    await expect(page.locator("main")).toContainText("$395.00");
  });
});

/* ================================================================== 6. Team alerts */

test.describe("T6 team alerts", () => {
  test("T6.1 a trip request from the app creates one 'new request' alert for the team", async ({ request }) => {
    const { client } = await cast();
    const { booking: b } = await requestTrip(request, client, { day: dayFromNow(46) });
    await expect
      .poll(async () => (await db.from("team_alerts").select("kind").eq("dedupe_key", b.id)).data ?? [])
      .toEqual([{ kind: "new_request" }]);
    const { data } = await db.from("team_alerts").select("title, body, url").eq("dedupe_key", b.id).single();
    expect(data!.url).toBe(`/admin/bookings/${b.id}`);
    // The push text never carries the traveller's contact details.
    expect(`${data!.title} ${data!.body}`).not.toContain(client.email);
    expect(`${data!.title} ${data!.body}`).not.toContain("4455");
  });

  test("T6.2 the database accepts the 'payment_problem' alert kind (and mutes) and refuses unknown kinds", async () => {
    const { admin } = await cast();
    const ok = await db.from("team_alerts").insert({ kind: "payment_problem", dedupe_key: `team-sweep-${RUN}`, title: "Problema con un pago", body: "test", url: "/admin" });
    expect(ok.error).toBeNull();
    const twice = await db.from("team_alerts").insert({ kind: "payment_problem", dedupe_key: `team-sweep-${RUN}`, title: "again", body: "", url: "" });
    expect(twice.error?.code).toBe("23505"); // each alert goes out once
    const bad = await db.from("team_alerts").insert({ kind: "made_up_kind", dedupe_key: `team-sweep-bad-${RUN}`, title: "", body: "", url: "" });
    expect(bad.error?.code).toBe("23514");
    const mute = await db.from("admin_alert_prefs").upsert({ admin_id: admin.id, muted_kinds: ["payment_problem", "new_request"] });
    expect(mute.error).toBeNull();
    const badMute = await db.from("admin_alert_prefs").upsert({ admin_id: admin.id, muted_kinds: ["made_up_kind"] });
    expect(badMute.error?.code).toBe("23514");
  });

  test("T6.3 the team's alerts page opens for a team member", async ({ browser }) => {
    const page = await team(browser, "/admin/alerts");
    await expect(page).toHaveURL(/\/admin\/alerts/);
    await expect(page.locator("main")).toContainText(/Alertas|Alerts/);
  });
});
