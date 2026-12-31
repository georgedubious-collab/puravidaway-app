import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { accepted, approvedDriver, call, dayFromNow, person, refused, type Person, type Reply } from "./api";
import { db } from "./support";

/**
 * Launch sweep, DRIVER side: the driver app's /api/v1/driver/* routes and trip chat, what a driver
 * can read and write straight in the database (row-level security and guard triggers), and one
 * look at the /driver website pages.
 *
 * Every account and trip here is new and unique to this file (emails "dsweep-…@example.test"),
 * so the other sweep files and trip.spec.ts are not disturbed. Jobs are put on the board directly
 * in the database (the shape src/app/trip/actions.ts saves) and taken off it again in afterAll.
 * Most tests stand alone: a failure restarts the worker with fresh people and fresh jobs.
 */

type Driver = Person & { vehicleId: string };
type Row = Record<string, unknown>;

/** New per worker, so a restart after a failure never collides with accounts already made. */
const RUN = randomBytes(3).toString("hex");
const mail = (who: string) => `dsweep-${who}-${RUN}@example.test`;
const GUEST = { name: "Tessa Sweeper", first: "Tessa", sign: "Tessa S.", phone: "+1 555 987 6543", phoneDigits: "555 987 6543" };
const ES = { "x-team-lang": "es" };
const HOUR = 3600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const exactly = (s: string) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

let A: Driver; // approved, sedan, 4 seats: the main driver
let B: Driver; // approved, sedan, 4 seats: "another driver"
let E: Driver; // approved, economy, 4 seats
let V: Driver; // approved, van, 8 seats
let X: Driver; // approved, 4x4, 4 seats
let P: Person; // applied, still pending
let C: Person; // a traveller account

let counter = 0;
const next = () => ++counter;

/** A fresh approved driver for tests that change the driver's own state. */
const fresh = (opts: Parameters<typeof approvedDriver>[2] = {}) =>
  approvedDriver(mail(`f${next()}`), "Fresh Driver", { plate: `F${RUN}${next()}`.toUpperCase().slice(0, 12), ...opts });

/** A pending applicant (driver account, KYC record waiting for the team). */
async function pendingDriver(tag: string, name: string): Promise<Person> {
  const p = await person(mail(tag), name, "driver");
  const d = await db.from("drivers").insert({ id: p.id, kyc_status: "pending", home_hub: "SJO", documents: {} });
  if (d.error) throw new Error(`pending driver: ${d.error.message}`);
  return p;
}

type BookingOpts = {
  driver?: Driver;
  status?: string;
  vehicle_class?: string | null;
  passenger_count?: number | null;
  scheduled_at?: string;
  total_price?: number;
  driver_payout?: number;
  payment_mode?: string;
  cash_fee?: number;
  amount_paid?: number;
  sign_text?: string | null;
  sign_hide_name?: boolean;
  driver_notes?: string | null;
};

/** A traveller's trip + one ride, saved like src/app/trip/actions.ts does. Open on the job board unless a driver is given. */
async function booking(o: BookingOpts = {}): Promise<{ id: string; ref: string; guestEmail: string; tripId: string }> {
  const tripId = randomUUID();
  const guestEmail = mail(`guest${next()}`);
  const t = await db.from("trips").insert({
    id: tripId,
    access_token: randomBytes(32).toString("hex"),
    guest_name: GUEST.name,
    guest_email: guestEmail,
    guest_phone: GUEST.phone,
    language: "en",
  });
  if (t.error) throw new Error(`trip: ${t.error.message}`);
  const status = o.status ?? (o.driver ? "confirmed" : "pending_bids");
  const row: Row = {
    trip_id: tripId,
    service_type: "transfer",
    origin: "Juan Santamaría Airport (SJO)",
    destination: "Manuel Antonio",
    sightseeing_stops: [{ id: "tarcoles", price: 25 }],
    vehicle_class: o.vehicle_class === undefined ? "sedan" : o.vehicle_class,
    scheduled_at: o.scheduled_at ?? at(72 * HOUR),
    passenger_count: o.passenger_count === undefined ? 3 : o.passenger_count,
    flight_or_hotel_notes: "Flight AA 1234",
    driver_notes: o.driver_notes === undefined ? "Two surfboards" : o.driver_notes,
    client_notes: `Write to me at ${guestEmail}`,
    pricing_mode: "fixed",
    total_price: o.total_price ?? 140,
    driver_payout: o.driver_payout ?? 100,
    platform_fee: (o.total_price ?? 140) - (o.driver_payout ?? 100),
    currency: "USD",
    payment_mode: o.payment_mode ?? "full_100",
    cash_fee: o.cash_fee ?? 0,
    amount_paid: o.amount_paid ?? 0,
    sign_text: o.sign_text ?? null,
    sign_hide_name: o.sign_hide_name ?? false,
    status,
  };
  if (o.driver) {
    row.assigned_driver_id = o.driver.id;
    row.assigned_vehicle_id = o.driver.vehicleId;
    row.claimed_at = new Date().toISOString();
  }
  if (status === "in_progress" || status === "completed") row.started_at = new Date().toISOString();
  if (status === "completed") row.completed_at = new Date().toISOString();
  const b = await db.from("bookings").insert(row).select("id, booking_ref").single();
  if (b.error) throw new Error(`booking: ${b.error.message}`);
  return { id: b.data.id as string, ref: b.data.booking_ref as string, guestEmail, tripId };
}

/** Takes every ride this file put up off the board (and closes its trips), so later files start clean. */
async function closeMine() {
  const { data: trips } = await db.from("trips").select("id").like("guest_email", "dsweep-%");
  const ids = (trips ?? []).map((t) => t.id as string);
  for (let i = 0; i < ids.length; i += 100) {
    await db
      .from("bookings")
      .update({ status: "cancelled" })
      .in("trip_id", ids.slice(i, i + 100))
      .in("status", ["pending_bids", "pending_payment", "confirmed", "in_progress"]);
  }
}

async function rpcRows(p: Person, fn: "driver_jobs" | "my_trips"): Promise<Row[]> {
  const { data, error } = await p.as.rpc(fn);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return (data ?? []) as Row[];
}
const boardOf = (p: Person) => rpcRows(p, "driver_jobs");
const tripsOfDriver = (p: Person) => rpcRows(p, "my_trips");
const onBoard = async (p: Person, bookingId: string) => (await boardOf(p)).find((j) => j.id === bookingId);

const post = (request: APIRequestContext, path: string, who: Person | null, body: unknown, headers: Record<string, string> = {}) =>
  call(request, "POST", path, who, body, headers);

const offer = (request: APIRequestContext, who: Person, bookingId: string, vehicleId: string, amount: unknown, extra: Row = {}, headers: Record<string, string> = {}) =>
  post(request, "/api/v1/driver/offers", who, { booking_id: bookingId, vehicle_id: vehicleId, amount, ...extra }, headers);

const step = (request: APIRequestContext, who: Person, bookingId: string, s: string, headers: Record<string, string> = {}) =>
  post(request, "/api/v1/driver/trips/status", who, { booking_id: bookingId, step: s }, headers);

const said = (r: Reply, text: string) => refused(r, exactly(text));

async function one(table: string, id: string, cols = "*"): Promise<Row> {
  const { data, error } = await db.from(table).select(cols).eq("id", id).single();
  if (error) throw new Error(`${table} ${id}: ${error.message}`);
  return data as unknown as Row;
}

async function bidOf(bookingId: string, driverId: string): Promise<Row | null> {
  const { data } = await db.from("bids").select("*").eq("booking_id", bookingId).eq("driver_id", driverId).maybeSingle();
  return (data as Row | null) ?? null;
}

const PRIVATE_KEYS = ["total_price", "platform_fee", "amount_paid", "client_id", "client_notes", "guest_name", "guest_email", "guest_phone", "promo_code"];

/** Nothing about who the traveller is or what they pay. */
function expectNoClientDetails(row: Row, guestEmail: string) {
  for (const k of PRIVATE_KEYS) expect(Object.keys(row), `key ${k}`).not.toContain(k);
  const text = JSON.stringify(row);
  expect(text).not.toContain(guestEmail);
  expect(text).not.toContain("Sweeper");
  expect(text).not.toContain(GUEST.phoneDigits);
}

const MAIL = process.env.E2E_MAIL_URL ?? "http://127.0.0.1:54324";

/** The newest sign-in code emailed to this address (local test inbox), as in support.ts. */
async function codeFor(email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = (await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as {
      messages: { ID: string; Created: string }[];
    };
    const recent = list.messages.filter((m) => new Date(m.Created).getTime() >= after - 2000);
    if (recent.length) {
      const msg = (await (await fetch(`${MAIL}/api/v1/message/${recent[0].ID}`)).json()) as { HTML: string; Text: string };
      const code = `${msg.HTML} ${msg.Text}`.match(/\b(\d{6})\b/);
      if (code) return code[1];
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No sign-in email arrived for ${email}`);
}

/**
 * Signs in through the real /login page like support.ts signIn(), but from a network address of
 * this file's own, so the per-network limit on sign-in codes (10 an hour) stays free for trip.spec.ts.
 */
async function signInOwnNetwork(browser: Browser, email: string, nextPath: string): Promise<Page> {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.77.${next() % 250}.${(next() % 250) + 1}` } });
  const page = await context.newPage();
  const started = Date.now();
  await page.goto(`/login?next=${encodeURIComponent(nextPath)}`);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('button[type="submit"]').first().click();
  const codeBox = page.locator('input[inputmode="numeric"]');
  await expect(codeBox).toBeVisible();
  await codeBox.fill(await codeFor(email, started));
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });
  return page;
}

const PDF = Buffer.from("%PDF-1.4\n% launch sweep test file\n");
const BUCKET = "driver-kyc-docs";

test.beforeAll(async () => {
  await closeMine();
  A = await approvedDriver(mail("a"), "Andrés Arias", { plate: `A${RUN}`.toUpperCase() });
  B = await approvedDriver(mail("b"), "Beatriz Brenes", { plate: `B${RUN}`.toUpperCase() });
  E = await approvedDriver(mail("e"), "Esteban Económico", { vehicle_class: "economy", plate: `E${RUN}`.toUpperCase() });
  V = await approvedDriver(mail("v"), "Valeria Van", { vehicle_class: "van", passenger_capacity: 8, plate: `V${RUN}`.toUpperCase() });
  X = await approvedDriver(mail("x"), "Xavier Cuatro", { vehicle_class: "4x4", plate: `X${RUN}`.toUpperCase() });
  P = await pendingDriver("p", "Paula Pendiente");
  C = await person(mail("c"), "Carla Cliente", "client");
});

test.afterAll(async () => {
  await closeMine();
});

/* ======================================================================================
   D1. Applying & profile
   ====================================================================================== */

test("D1.1 a new driver applies with name, WhatsApp and agreement; the record starts pending whatever the app sends", async ({ request }) => {
  const me = await person(mail(`apply${next()}`), "Applicant", "driver");
  const r = await post(request, "/api/v1/driver/apply", me, {
    full_name: "Mario Rojas",
    phone: "+506 8888 1111",
    agree: "on",
    kyc_status: "approved",
    ict_verified: true,
  });
  accepted(r);
  const d = await one("drivers", me.id, "kyc_status, ict_verified, needs_review, is_on_duty");
  expect(d).toEqual({ kyc_status: "pending", ict_verified: false, needs_review: false, is_on_duty: false });
  const p = await one("profiles", me.id, "full_name, phone, role");
  expect(p).toEqual({ full_name: "Mario Rojas", phone: "+506 8888 1111", role: "driver" });
});

test("D1.2 applying without a WhatsApp number is refused and creates nothing", async ({ request }) => {
  const me = await person(mail(`apply${next()}`), "Applicant", "driver");
  said(await post(request, "/api/v1/driver/apply", me, { full_name: "Mario Rojas", agree: "on" }), "Please add your full name and WhatsApp number.");
  const { data } = await db.from("drivers").select("id").eq("id", me.id);
  expect(data).toEqual([]);
});

test("D1.3 applying without ticking the statement is refused", async ({ request }) => {
  const me = await person(mail(`apply${next()}`), "Applicant", "driver");
  said(await post(request, "/api/v1/driver/apply", me, { full_name: "Mario Rojas", phone: "+506 8888 1111" }), "Please confirm the statement at the bottom.");
  said(await post(request, "/api/v1/driver/apply", me, { full_name: "Mario Rojas", phone: "+506 8888 1111", agree: "yes" }), "Please confirm the statement at the bottom.");
  const { data } = await db.from("drivers").select("id").eq("id", me.id);
  expect(data).toEqual([]);
});

test("D1.4 a phone number or link in the name is refused (travellers see the name) and the profile keeps its old name", async ({ request }) => {
  const me = await person(mail(`apply${next()}`), "Applicant", "driver");
  for (const name of ["Mario 8888 7777", "Mario wa.me/50688887777", "Mario www.mariotours.com"]) {
    said(
      await post(request, "/api/v1/driver/apply", me, { full_name: name, phone: "+506 8888 1111", agree: "on" }),
      "Please write only your name, without phone numbers, emails or links.",
    );
  }
  expect((await one("profiles", me.id, "full_name")).full_name).toBe("Applicant");
  const { data } = await db.from("drivers").select("id").eq("id", me.id);
  expect(data).toEqual([]);
});

test("D1.5 an email in the name is refused in Spanish when the app asks for Spanish", async ({ request }) => {
  const me = await person(mail(`apply${next()}`), "Applicant", "driver");
  said(
    await post(request, "/api/v1/driver/apply", me, { full_name: "Mario mario@gmail.com", phone: "+506 8888 1111", agree: "on" }, ES),
    "Escriba solo su nombre, sin teléfonos, correos ni enlaces.",
  );
  said(
    await post(request, "/api/v1/driver/apply", me, { full_name: "Mario", agree: "on" }, ES),
    "Agregue su nombre completo y su número de WhatsApp.",
  );
});

test("D1.6 applying twice keeps one pending record and updates the name", async ({ request }) => {
  const me = await person(mail(`apply${next()}`), "Applicant", "driver");
  accepted(await post(request, "/api/v1/driver/apply", me, { full_name: "Mario Rojas", phone: "+506 8888 1111", agree: "on" }));
  accepted(await post(request, "/api/v1/driver/apply", me, { full_name: "Mario Rojas Mora", phone: "+506 8888 1112", agree: "on" }));
  const { data } = await db.from("drivers").select("kyc_status").eq("id", me.id);
  expect(data).toEqual([{ kyc_status: "pending" }]);
  expect(await one("profiles", me.id, "full_name, phone")).toEqual({ full_name: "Mario Rojas Mora", phone: "+506 8888 1112" });
});

test("D1.7 an approved driver saves personal details: saved, flagged for the team's review, offers not paused", async ({ request }) => {
  const me = await fresh();
  accepted(
    await post(request, "/api/v1/driver/details", me, {
      full_name: "Fresh Driver",
      phone: "+506 8888 2222",
      cedula_number: "1-1111-1111",
      license_number: "LIC-777",
      home_hub: "LIR",
    }),
  );
  const d = await one("drivers", me.id, "cedula_number, license_number, home_hub, kyc_status, needs_review, review_hold");
  expect(d).toEqual({
    cedula_number: "1-1111-1111",
    license_number: "LIC-777",
    home_hub: "LIR",
    kyc_status: "approved",
    needs_review: true,
    review_hold: false,
  });
});

test("D1.8 saving details with a phone number in the name is refused", async ({ request }) => {
  const me = await fresh();
  said(
    await post(request, "/api/v1/driver/details", me, { full_name: "Fresh 8888-7777", phone: "+506 8888 2222" }),
    "Please write only your name, without phone numbers, emails or links.",
  );
  said(
    await post(request, "/api/v1/driver/details", me, { full_name: "Fresh Driver" }),
    "Please keep your full name and WhatsApp number filled in.",
  );
  expect((await one("profiles", me.id, "full_name")).full_name).toBe("Fresh Driver");
});

test("D1.9 the ICT badge: re-saving the same permit keeps it, a new number clears it, the team's check restores it", async ({ request }) => {
  const me = await fresh();
  await db.from("drivers").update({ ict_permit_number: "ICT-111", ict_verified: true }).eq("id", me.id);
  expect((await one("drivers", me.id, "ict_verified")).ict_verified).toBe(true);

  const details = { full_name: "Fresh Driver", phone: "+506 8888 3333" };
  accepted(await post(request, "/api/v1/driver/details", me, { ...details, ict_permit_number: "ICT-111" }));
  expect((await one("drivers", me.id, "ict_verified")).ict_verified).toBe(true);

  accepted(await post(request, "/api/v1/driver/details", me, { ...details, ict_permit_number: "ICT-222" }));
  expect(await one("drivers", me.id, "ict_permit_number, ict_verified, needs_review")).toEqual({
    ict_permit_number: "ICT-222",
    ict_verified: false,
    needs_review: true,
  });

  // The team marks the changes as checked: the badge comes back for the new number.
  await db.from("drivers").update({ needs_review: false }).eq("id", me.id);
  expect((await one("drivers", me.id, "ict_verified")).ict_verified).toBe(true);
});

test("D1.10 an impossible licence date gets the clear 'pick a valid date' message, not a generic failure", async ({ request }) => {
  said(
    await post(request, "/api/v1/driver/details", P, { full_name: "Paula Pendiente", phone: "+506 8888 4444", license_expiry: "next year" }),
    "Licence expiry: please pick a valid date.",
  );
  // Month 13, day 45: passes the YYYY-MM-DD shape check, then the database rejects it.
  const r = await post(request, "/api/v1/driver/details", P, { full_name: "Paula Pendiente", phone: "+506 8888 4444", license_expiry: "2026-13-45" });
  said(r, "Licence expiry: please pick a valid date.");
  expect((await one("drivers", P.id, "license_expiry")).license_expiry).toBeNull();
});

test("D1.11 bio and English level are saved; on an approved driver the change waits for the team's review", async ({ request }) => {
  const me = await fresh();
  accepted(await post(request, "/api/v1/driver/profile", me, { bio: "Born in Quepos, 15 years driving the Pacific coast.", english_level: "fluent" }));
  expect(await one("drivers", me.id, "bio, english_level, needs_review")).toEqual({
    bio: "Born in Quepos, 15 years driving the Pacific coast.",
    english_level: "fluent",
    needs_review: true,
  });
  accepted(await post(request, "/api/v1/driver/profile", me, { bio: "", english_level: "basic" }));
  expect(await one("drivers", me.id, "bio, english_level")).toEqual({ bio: null, english_level: "basic" });
});

test("D1.12 an English level other than fluent or basic is refused (English and Spanish)", async ({ request }) => {
  said(await post(request, "/api/v1/driver/profile", P, { bio: "Hola", english_level: "native" }), "Pick your English level.");
  said(await post(request, "/api/v1/driver/profile", P, { bio: "Hola" }, ES), "Elija su nivel de inglés.");
  expect((await one("drivers", P.id, "english_level")).english_level).toBeNull();
});

test("D1.13 a phone number or email in the bio is refused, in the driver's language", async ({ request }) => {
  said(
    await post(request, "/api/v1/driver/profile", P, { bio: "WhatsApp me on 8888 7777", english_level: "basic" }),
    "Please keep phone numbers, emails and links out of your bio. Travellers book through Costa Rica Private Transfers.",
  );
  said(
    await post(request, "/api/v1/driver/profile", P, { bio: "Escríbame: paula@hotmail.com", english_level: "basic" }, ES),
    "No incluya teléfonos, correos ni enlaces en su presentación. Los clientes reservan por medio de Costa Rica Private Transfers.",
  );
  expect((await one("drivers", P.id, "bio")).bio).toBeNull();
});

test("D1.14 a website on another domain (.net) in the bio is refused like a .com one", async ({ request }) => {
  const me = await fresh();
  said(
    await post(request, "/api/v1/driver/profile", me, { bio: "Book me direct at puravidavans.net", english_level: "basic" }),
    "Please keep phone numbers, emails and links out of your bio. Travellers book through Costa Rica Private Transfers.",
  );
  expect((await one("drivers", me.id, "bio")).bio).toBeNull();
});

test("D1.15 a bio longer than 600 characters is refused", async ({ request }) => {
  said(await post(request, "/api/v1/driver/profile", P, { bio: "a".repeat(601), english_level: "basic" }), "That entry is too long (max 600 characters).");
});

test("D1.16 saving a profile without having applied says the application wasn't found", async ({ request }) => {
  const me = await person(mail(`noapp${next()}`), "No Application", "driver");
  said(await post(request, "/api/v1/driver/profile", me, { bio: "Hi", english_level: "basic" }), "We couldn't find your application. Reload the page.");
  said(
    await post(request, "/api/v1/driver/details", me, { full_name: "No Application", phone: "+506 8888 5555" }),
    "We couldn't find your application. Reload the page.",
  );
});

test("D1.17 a pending driver cannot approve themselves straight in the database", async () => {
  const { error } = await P.as.from("drivers").update({ kyc_status: "approved" }).eq("id", P.id);
  expect(error?.message ?? "").toMatch(/Only an admin can change KYC status/);
  expect((await one("drivers", P.id, "kyc_status")).kyc_status).toBe("pending");
});

test("D1.18 a driver's own writes to rating, ICT badge, review flags and team note are ignored", async () => {
  const me = await fresh();
  await db.from("drivers").update({ needs_review: true }).eq("id", me.id);
  const { error } = await me.as
    .from("drivers")
    .update({ rating_avg: 5, rating_count: 99, ict_verified: true, review_hold: true, needs_review: false, kyc_note: "self-approved" })
    .eq("id", me.id);
  expect(error).toBeNull();
  expect(await one("drivers", me.id, "rating_avg, rating_count, ict_verified, review_hold, needs_review, kyc_note")).toEqual({
    rating_avg: null,
    rating_count: 0,
    ict_verified: false,
    review_hold: false,
    needs_review: true,
    kyc_note: null,
  });
});

test("D1.19 a driver record created straight in the database starts pending, without rating or badge", async () => {
  const me = await person(mail(`direct${next()}`), "Direct Insert", "driver");
  const bad = await me.as.from("drivers").insert({ id: me.id, kyc_status: "approved", home_hub: "SJO" });
  expect(bad.error?.message ?? "").toMatch(/New drivers start as pending/);
  const ok = await me.as
    .from("drivers")
    .insert({ id: me.id, home_hub: "SJO", rating_avg: 5, rating_count: 40, ict_permit_number: "ICT-9", ict_verified: true, needs_review: true });
  expect(ok.error).toBeNull();
  expect(await one("drivers", me.id, "kyc_status, rating_avg, rating_count, ict_verified, needs_review")).toEqual({
    kyc_status: "pending",
    rating_avg: null,
    rating_count: 0,
    ict_verified: false,
    needs_review: false,
  });
});

test("D1.20 a driver cannot make themselves a team member", async () => {
  const { error } = await P.as.from("profiles").update({ role: "admin" }).eq("id", P.id);
  expect(error?.message ?? "").toMatch(/Only an admin can change a role/);
  expect((await one("profiles", P.id, "role")).role).toBe("driver");
});

test("D1.21 a phone number written straight into the driver's name is refused by the database", async () => {
  const { error } = await P.as.from("profiles").update({ full_name: "Paula 8888 7777" }).eq("id", P.id);
  expect(error?.message ?? "").toMatch(/Please keep phone numbers, emails and links out of your name/);
  expect((await one("profiles", P.id, "full_name")).full_name).toBe("Paula Pendiente");
});

test("D1.22 a social handle written straight into the driver's name is refused by the database", async () => {
  const { error } = await P.as.from("profiles").update({ full_name: "@puravida.vans Paula" }).eq("id", P.id);
  const now = (await one("profiles", P.id, "full_name")).full_name;
  if (now !== "Paula Pendiente") await db.from("profiles").update({ full_name: "Paula Pendiente" }).eq("id", P.id);
  expect(error?.message ?? "", "travellers see the first word of the name").toMatch(/Please keep phone numbers, emails and links out of your name/);
  expect(now).toBe("Paula Pendiente");
});

/* ======================================================================================
   D2. Vehicles & documents
   ====================================================================================== */

const vehiclesOf = async (driverId: string) => {
  const { data } = await db.from("driver_vehicles").select("*").eq("driver_id", driverId).order("created_at");
  return (data ?? []) as Row[];
};

test("D2.1 adding a vehicle: saved as pending, plate in capitals, no category or electric mark", async ({ request }) => {
  const me = await fresh();
  const plate = `n${RUN}`;
  accepted(
    await post(request, "/api/v1/driver/vehicles", me, {
      plate,
      make_model: "Hyundai H1",
      year: 2021,
      color: "Silver",
      passenger_capacity: 7,
      status: "approved",
      vehicle_class: "van",
    }),
  );
  const v = (await vehiclesOf(me.id)).find((x) => x.plate === plate.toUpperCase());
  expect(v).toBeTruthy();
  expect({ status: v!.status, vehicle_class: v!.vehicle_class, is_electric: v!.is_electric, seats: v!.passenger_capacity, year: v!.year }).toEqual({
    status: "pending",
    vehicle_class: null,
    is_electric: false,
    seats: 7,
    year: 2021,
  });
});

test("D2.2 a vehicle needs at least the plate and the make and model", async ({ request }) => {
  const me = await fresh();
  said(await post(request, "/api/v1/driver/vehicles", me, { plate: "ABC123" }), "Add at least the plate and the make and model.");
  said(await post(request, "/api/v1/driver/vehicles", me, { make_model: "Toyota Hiace" }), "Add at least the plate and the make and model.");
  said(await post(request, "/api/v1/driver/vehicles", me, { make_model: "Toyota Hiace" }, ES), "Agregue al menos la placa y la marca y modelo.");
  expect(await vehiclesOf(me.id)).toHaveLength(1);
});

test("D2.3 contact details in make and model, colour or plate are refused (travellers see them)", async ({ request }) => {
  const me = await fresh();
  const en = "Please keep phone numbers, emails and links out of the vehicle details. Travellers book through Costa Rica Private Transfers.";
  said(await post(request, "/api/v1/driver/vehicles", me, { plate: "CNT001", make_model: "Hiace WhatsApp 8888-7777" }), en);
  said(await post(request, "/api/v1/driver/vehicles", me, { plate: "WA.ME/50688", make_model: "Toyota Hiace" }), en);
  said(
    await post(request, "/api/v1/driver/vehicles", me, { plate: "CNT002", make_model: "Toyota Hiace", color: "juan@mail.com" }, ES),
    "No incluya teléfonos, correos ni enlaces en los datos del vehículo. Los clientes reservan por medio de Costa Rica Private Transfers.",
  );
  // Editing an existing car the same way is refused too.
  said(await post(request, "/api/v1/driver/vehicles/save", me, { vehicle_id: me.vehicleId, color: "Blanco www.mitaxi.cr" }), en);
  expect(await vehiclesOf(me.id)).toHaveLength(1);
  expect((await one("driver_vehicles", me.vehicleId, "color")).color).toBe("White");
});

test("D2.4 passenger seats must be a whole number from 1 to 60", async ({ request }) => {
  const me = await fresh();
  for (const seats of ["0", "61", "four", "4.5"]) {
    said(
      await post(request, "/api/v1/driver/vehicles", me, { plate: "SEAT01", make_model: "Toyota Hiace", passenger_capacity: seats }),
      "Passenger seats: enter a number from 1 to 60.",
    );
  }
  expect(await vehiclesOf(me.id)).toHaveLength(1);
});

test("D2.5 a vehicle year before 1990 is refused", async ({ request }) => {
  const me = await fresh();
  said(await post(request, "/api/v1/driver/vehicles", me, { plate: "OLD001", make_model: "Toyota Land Cruiser", year: 1985 }), "Vehicle year: enter a number from 1990 to 2100.");
});

test("D2.6 a driver cannot edit another driver's vehicle through the app", async ({ request }) => {
  said(await post(request, "/api/v1/driver/vehicles/save", A, { vehicle_id: B.vehicleId, make_model: "Taken over" }), "Vehicle not found. Reload the page.");
  said(await post(request, "/api/v1/driver/vehicles/save", A, { vehicle_id: "123", make_model: "Taken over" }), "Vehicle not found.");
  expect((await one("driver_vehicles", B.vehicleId, "make_model")).make_model).toBe("Toyota Corolla");
});

test("D2.7 changing the seats of an approved vehicle pauses its offers until the team checks it", async ({ request }) => {
  const me = await fresh();
  accepted(await post(request, "/api/v1/driver/vehicles/save", me, { vehicle_id: me.vehicleId, passenger_capacity: 6 }));
  expect(await one("driver_vehicles", me.vehicleId, "passenger_capacity, review_hold, needs_review, status")).toEqual({
    passenger_capacity: 6,
    review_hold: true,
    needs_review: true,
    status: "approved",
  });
  const job = await booking();
  said(
    await offer(request, me, job.id, me.vehicleId, 100),
    "That vehicle's new documents are being checked. Pick another vehicle, or wait for our team to approve them.",
  );
  expect(await bidOf(job.id, me.id)).toBeNull();
});

test("D2.8 a driver cannot approve their own vehicle, nor give it a category or electric mark when adding it", async () => {
  const me = await fresh();
  const ins = await me.as
    .from("driver_vehicles")
    .insert({ driver_id: me.id, plate: `D${RUN}1`.toUpperCase(), make_model: "Kia Carnival", passenger_capacity: 7, status: "approved", vehicle_class: "van", is_electric: true })
    .select("id")
    .single();
  expect(ins.error).toBeNull();
  const id = ins.data!.id as string;
  expect(await one("driver_vehicles", id, "status, vehicle_class, is_electric, needs_review")).toEqual({
    status: "pending",
    vehicle_class: null,
    is_electric: false,
    needs_review: false,
  });
  const up = await me.as.from("driver_vehicles").update({ status: "approved" }).eq("id", id);
  expect(up.error?.message ?? "").toMatch(/Only an admin can approve a vehicle/);
  expect((await one("driver_vehicles", id, "status")).status).toBe("pending");
});

test("D2.9 a driver cannot change the category or electric mark of their approved vehicle", async () => {
  const me = await fresh();
  const { error } = await me.as.from("driver_vehicles").update({ vehicle_class: "van", is_electric: true }).eq("id", me.vehicleId);
  expect(error).toBeNull();
  expect(await one("driver_vehicles", me.vehicleId, "vehicle_class, is_electric")).toEqual({ vehicle_class: "sedan", is_electric: false });
});

test("D2.10 a driver cannot change or add a vehicle for another driver in the database", async () => {
  const up = await A.as.from("driver_vehicles").update({ make_model: "Hacked" }).eq("id", B.vehicleId).select("id");
  expect(up.data ?? []).toEqual([]);
  expect((await one("driver_vehicles", B.vehicleId, "make_model")).make_model).toBe("Toyota Corolla");
  const ins = await A.as.from("driver_vehicles").insert({ driver_id: B.id, plate: `H${RUN}`.toUpperCase(), make_model: "Ghost car" });
  expect(ins.error).not.toBeNull();
  expect((await vehiclesOf(B.id)).map((v) => v.make_model)).toEqual(["Toyota Corolla"]);
});

test("D2.11 contact details written straight into the vehicle are refused by the database", async () => {
  const me = await fresh();
  const a = await me.as.from("driver_vehicles").update({ make_model: "Corolla 8888-7777" }).eq("id", me.vehicleId);
  expect(a.error?.message ?? "").toMatch(/Please keep phone numbers, emails and links out of the vehicle details/);
  const b = await me.as.from("driver_vehicles").update({ color: "www.puravida.cr" }).eq("id", me.vehicleId);
  expect(b.error?.message ?? "").toMatch(/Please keep phone numbers, emails and links out of the vehicle details/);
  expect(await one("driver_vehicles", me.vehicleId, "make_model, color")).toEqual({ make_model: "Toyota Corolla", color: "White" });
});

test("D2.12 a document link outside the driver's own folder is refused", async ({ request }) => {
  const before = (await one("drivers", A.id, "documents")).documents;
  for (const path of [`${B.id}/license-0.pdf`, `${A.id}/../${B.id}/license-0.pdf`, "license-0.pdf"]) {
    said(await post(request, "/api/v1/driver/documents", A, { target: "driver", key: "license", path }), "Upload failed. Please try again.");
  }
  expect((await one("drivers", A.id, "documents")).documents).toEqual(before);
});

test("D2.13 unknown document kinds and upload types are refused", async ({ request }) => {
  said(await post(request, "/api/v1/driver/documents", A, { target: "driver", key: "bank_account", path: `${A.id}/bank.pdf` }), "Unknown document type.");
  said(
    await post(request, "/api/v1/driver/documents", A, { target: "vehicle", vehicle_id: A.vehicleId, key: "selfie", path: `${A.id}/vehicles/${A.vehicleId}/s.jpg` }),
    "Unknown document type.",
  );
  const r = await post(request, "/api/v1/driver/documents", A, { target: "selfie", key: "license", path: `${A.id}/x.pdf` });
  expect(r.status).toBe(400);
  said(r, "Unknown upload type.");
});

test("D2.14 linking the driver's own photo works and does not pause offers", async ({ request }) => {
  const me = await fresh();
  accepted(await post(request, "/api/v1/driver/documents", me, { target: "driver", key: "driver_photo", path: `${me.id}/driver_photo-1.jpg` }));
  const d = await one("drivers", me.id, "documents, review_hold, needs_review");
  expect(d.documents).toEqual({ license: `${me.id}/license-0.pdf`, driver_photo: `${me.id}/driver_photo-1.jpg` });
  expect(d.review_hold).toBe(false);
  expect(d.needs_review).toBe(true);
});

test("D2.15 a renewed licence updates its date and pauses offers until the team checks it", async ({ request }) => {
  const me = await fresh();
  said(
    await post(request, "/api/v1/driver/documents", me, { target: "driver", key: "license", path: `${me.id}/license-1.pdf`, renewed: "soon" }),
    "Date: please pick a valid date.",
  );
  accepted(await post(request, "/api/v1/driver/documents", me, { target: "driver", key: "license", path: `${me.id}/license-1.pdf`, renewed: "2031-06-30" }));
  const d = await one("drivers", me.id, "license_expiry, review_hold, documents");
  expect(d.license_expiry).toBe("2031-06-30");
  expect(d.review_hold).toBe(true);
  expect((d.documents as Row).license).toBe(`${me.id}/license-1.pdf`);
  const job = await booking();
  said(await offer(request, me, job.id, me.vehicleId, 100), "Your new documents are being checked. You can send offers again once our team approves them.");
});

test("D2.16 the licence plate photo must be a photo, not a PDF", async ({ request }) => {
  said(
    await post(request, "/api/v1/driver/documents", A, { target: "vehicle", vehicle_id: A.vehicleId, key: "plate_photo", path: `${A.id}/vehicles/${A.vehicleId}/plate.pdf` }),
    "Use a photo (JPG, PNG, WEBP, HEIC), not a PDF.",
  );
});

test("D2.17 a driver cannot attach documents to another driver's vehicle", async ({ request }) => {
  const before = (await one("driver_vehicles", B.vehicleId, "documents")).documents;
  said(
    await post(request, "/api/v1/driver/documents", A, { target: "vehicle", vehicle_id: B.vehicleId, key: "insurance", path: `${A.id}/vehicles/${B.vehicleId}/ins.pdf` }),
    "Vehicle not found. Reload the page.",
  );
  said(
    await post(request, "/api/v1/driver/documents", A, { target: "vehicle", vehicle_id: B.vehicleId, key: "insurance", path: `${B.id}/vehicles/${B.vehicleId}/ins.pdf` }),
    "Upload failed. Please try again.",
  );
  expect((await one("driver_vehicles", B.vehicleId, "documents")).documents).toEqual(before);
});

test("D2.18 file links pointing at another driver's folder are refused by the database", async () => {
  const d = await A.as.from("drivers").update({ documents: { license: `${B.id}/license-0.pdf` } }).eq("id", A.id);
  expect(d.error?.message ?? "").toMatch(/Documents must be in the driver's own folder/);
  const v = await A.as
    .from("driver_vehicles")
    .update({ photos: [`${B.id}/vehicles/1/photo-0.jpg`, `${A.id}/vehicles/1/photo-1.jpg`] })
    .eq("id", A.vehicleId);
  expect(v.error?.message ?? "").toMatch(/Files must be in the driver's own folder/);
  expect(((await one("drivers", A.id, "documents")).documents as Row).license).toBe(`${A.id}/license-0.pdf`);
});

test("D2.19 vehicle photos: an approved car keeps at least 2, new ones can be added, made main and removed", async ({ request }) => {
  const me = await fresh();
  const p = (n: number) => `${me.id}/vehicles/${me.vehicleId}/photo-${n}.jpg`;
  await db.from("driver_vehicles").update({ photos: [p(0), p(1)] }).eq("id", me.vehicleId);
  const photos = async () => (await one("driver_vehicles", me.vehicleId, "photos")).photos;

  said(
    await post(request, "/api/v1/driver/photos", me, { action: "remove", vehicle_id: me.vehicleId, path: p(1) }),
    "An approved vehicle needs at least 2 photos. Add a new one before removing this one.",
  );
  expect(await photos()).toEqual([p(0), p(1)]);

  accepted(await post(request, "/api/v1/driver/documents", me, { target: "photo", vehicle_id: me.vehicleId, path: p(2) }));
  expect(await photos()).toEqual([p(0), p(1), p(2)]);

  accepted(await post(request, "/api/v1/driver/photos", me, { action: "main", vehicle_id: me.vehicleId, path: p(2) }));
  expect(await photos()).toEqual([p(2), p(0), p(1)]);

  accepted(await post(request, "/api/v1/driver/photos", me, { action: "remove", vehicle_id: me.vehicleId, path: p(0) }));
  expect(await photos()).toEqual([p(2), p(1)]);

  said(await post(request, "/api/v1/driver/photos", me, { action: "remove", vehicle_id: me.vehicleId, path: p(0) }), "That photo is no longer there. Reload the page.");
  said(await post(request, "/api/v1/driver/photos", me, { action: "main", vehicle_id: me.vehicleId, path: p(9) }), "That photo is no longer there. Reload the page.");
  // Photos never pause offers; the status stays approved.
  expect(await one("driver_vehicles", me.vehicleId, "status, review_hold")).toEqual({ status: "approved", review_hold: false });
});

test("D2.20 a driver cannot remove or reorder another driver's vehicle photos; unknown actions are refused", async ({ request }) => {
  const before = (await one("driver_vehicles", B.vehicleId, "photos")).photos;
  said(
    await post(request, "/api/v1/driver/photos", A, { action: "remove", vehicle_id: B.vehicleId, path: `${B.id}/vehicles/${B.vehicleId}/photo-0.jpg` }),
    "Upload failed. Please try again.",
  );
  said(
    await post(request, "/api/v1/driver/photos", A, { action: "main", vehicle_id: B.vehicleId, path: `${A.id}/vehicles/${B.vehicleId}/photo-1.jpg` }),
    "Vehicle not found. Reload the page.",
  );
  said(await post(request, "/api/v1/driver/photos", A, { action: "rotate", vehicle_id: A.vehicleId, path: "x" }), "Unknown photo action.");
  expect((await one("driver_vehicles", B.vehicleId, "photos")).photos).toEqual(before);
});

test("D2.21 a ninth vehicle photo is refused", async ({ request }) => {
  const me = await fresh();
  const p = (n: number) => `${me.id}/vehicles/${me.vehicleId}/photo-${n}.jpg`;
  await db.from("driver_vehicles").update({ photos: [0, 1, 2, 3, 4, 5, 6, 7].map(p) }).eq("id", me.vehicleId);
  said(
    await post(request, "/api/v1/driver/documents", me, { target: "photo", vehicle_id: me.vehicleId, path: p(8) }),
    "At most 8 photos per vehicle. Remove one first.",
  );
  expect((await one("driver_vehicles", me.vehicleId, "photos")).photos).toHaveLength(8);
});

test("D2.22 document storage: drivers and applicants upload into their own folder only; travellers cannot upload", async () => {
  const own = await A.as.storage.from(BUCKET).upload(`${A.id}/sweep-${RUN}.pdf`, PDF, { contentType: "application/pdf" });
  expect(own.error).toBeNull();
  const applicant = await P.as.storage.from(BUCKET).upload(`${P.id}/sweep-${RUN}.pdf`, PDF, { contentType: "application/pdf" });
  expect(applicant.error).toBeNull();
  const other = await A.as.storage.from(BUCKET).upload(`${B.id}/sweep-${RUN}.pdf`, PDF, { contentType: "application/pdf" });
  expect(other.error).not.toBeNull();
  const traveller = await C.as.storage.from(BUCKET).upload(`${C.id}/sweep-${RUN}.pdf`, PDF, { contentType: "application/pdf" });
  expect(traveller.error).not.toBeNull();
  // Migration 0070: an uploaded file can't be overwritten (that would skip the team's re-check).
  const replaced = await A.as.storage.from(BUCKET).upload(`${A.id}/sweep-${RUN}.pdf`, PDF, { contentType: "application/pdf", upsert: true });
  expect(replaced.error).not.toBeNull();
});

/* ======================================================================================
   D3. Job board
   ====================================================================================== */

test("D3.1 a driver still waiting for approval sees no jobs and cannot offer", async ({ request }) => {
  const job = await booking();
  expect(await boardOf(P)).toEqual([]);
  said(await offer(request, P, job.id, randomUUID(), 100), "Your driver account is not approved for trips yet.");
  said(await offer(request, P, job.id, randomUUID(), 100, {}, ES), "Su cuenta de conductor todavía no está aprobada para viajes.");
  expect(await bidOf(job.id, P.id)).toBeNull();
});

test("D3.2 the board shows the suggested payout only: no client name, email, phone, price or stop prices", async () => {
  const job = await booking({ driver_notes: "Call Tessa on 8888 7777 at arrivals" });
  const row = await onBoard(A, job.id);
  expect(row, "the approved sedan driver sees the sedan job").toBeTruthy();
  expect(Number(row!.driver_payout)).toBe(100);
  expect(row!.booking_ref).toBe(job.ref);
  expect(row!.passenger_count).toBe(3);
  expect(row!.vehicle_class).toBe("sedan");
  expect(row!.sightseeing_stops).toEqual([{ id: "tarcoles" }]);
  expect(String(row!.driver_notes)).toContain("[hidden]");
  expect(String(row!.driver_notes)).not.toContain("8888");
  expectNoClientDetails(row!, job.guestEmail);
  expect(Object.values(row!).map(Number)).not.toContain(140);
});

test("D3.3 an economy car gets economy jobs only; a sedan also takes economy jobs", async ({ request }) => {
  const sedanJob = await booking({ vehicle_class: "sedan" });
  const economyJob = await booking({ vehicle_class: "economy" });
  expect(await onBoard(E, sedanJob.id)).toBeUndefined();
  expect(await onBoard(E, economyJob.id)).toBeTruthy();
  expect(await onBoard(A, economyJob.id)).toBeTruthy();
  said(await offer(request, E, sedanJob.id, E.vehicleId, 100), "That vehicle's category can't take this job. Pick another of your vehicles.");
  said(
    await offer(request, E, sedanJob.id, E.vehicleId, 100, {}, ES),
    "La categoría de ese vehículo no puede tomar este trabajo. Elija otro de sus vehículos.",
  );
  accepted(await offer(request, A, economyJob.id, A.vehicleId, 100));
});

test("D3.4 a van takes sedan and van jobs but not 4x4 jobs; a sedan cannot take a van job; a 4x4 takes 4x4 jobs", async ({ request }) => {
  const sedanJob = await booking({ vehicle_class: "sedan" });
  const vanJob = await booking({ vehicle_class: "van", passenger_count: 7 });
  const rough = await booking({ vehicle_class: "4x4", passenger_count: 3 });
  expect(await onBoard(V, sedanJob.id)).toBeTruthy();
  expect(await onBoard(V, vanJob.id)).toBeTruthy();
  expect(await onBoard(V, rough.id)).toBeUndefined();
  expect(await onBoard(A, vanJob.id)).toBeUndefined();
  expect(await onBoard(X, rough.id)).toBeTruthy();
  said(await offer(request, V, rough.id, V.vehicleId, 100), "That vehicle's category can't take this job. Pick another of your vehicles.");
  accepted(await offer(request, V, sedanJob.id, V.vehicleId, 100));
  accepted(await offer(request, X, rough.id, X.vehicleId, 100));
});

test("D3.5 a group larger than the car's seats is hidden and refused", async ({ request }) => {
  const big = await booking({ vehicle_class: "sedan", passenger_count: 5 });
  expect(await onBoard(A, big.id)).toBeUndefined();
  expect(await onBoard(V, big.id)).toBeTruthy();
  said(await offer(request, A, big.id, A.vehicleId, 100), "That vehicle has 4 seats; this group needs 5.");
  said(await offer(request, A, big.id, A.vehicleId, 100, {}, ES), "Ese vehículo tiene 4 asientos; este grupo necesita 5.");
});

test("D3.6 an offer with the driver's own approved car is saved and shows on the board", async ({ request }) => {
  const job = await booking();
  accepted(await offer(request, A, job.id, A.vehicleId, 100));
  const bid = await bidOf(job.id, A.id);
  expect(bid).toBeTruthy();
  expect(Number(bid!.bid_amount)).toBe(100);
  expect(bid!.status).toBe("submitted");
  expect(bid!.vehicle_id).toBe(A.vehicleId);
  expect(bid!.vehicle_snapshot).toMatchObject({ make_model: "Toyota Corolla", seats: 4 });
  const row = await onBoard(A, job.id);
  expect(Number(row!.my_offer)).toBe(100);
  expect(row!.my_offer_status).toBe("submitted");
  expect(row!.my_offer_id).toBe(bid!.id);
  // Another driver's board never shows this driver's offer.
  const other = await onBoard(B, job.id);
  expect(other!.my_offer).toBeNull();
  expect((await one("bookings", job.id, "status")).status).toBe("pending_bids");
});

test("D3.7 sending again updates the same offer, never a second one", async ({ request }) => {
  const job = await booking();
  accepted(await offer(request, A, job.id, A.vehicleId, 100));
  accepted(await offer(request, A, job.id, A.vehicleId, "$110"));
  const { data } = await db.from("bids").select("bid_amount, status").eq("booking_id", job.id).eq("driver_id", A.id);
  expect(data).toHaveLength(1);
  // No bidding (migration 0071): the offer is always the listed payout.
  expect(Number(data![0].bid_amount)).toBe(100);
  expect(data![0].status).toBe("submitted");
});

test("D3.8 an offer with another driver's car is refused", async ({ request }) => {
  const job = await booking();
  said(await offer(request, A, job.id, B.vehicleId, 100), "Pick one of your approved vehicles with current documents.");
  expect(await bidOf(job.id, A.id)).toBeNull();
});

test("D3.9 an offer with a car not yet approved, or with expired insurance, is refused", async ({ request }) => {
  const me = await fresh();
  const job = await booking();
  accepted(await post(request, "/api/v1/driver/vehicles", me, { plate: `Q${RUN}`.toUpperCase(), make_model: "Nissan Sentra", passenger_capacity: 4 }));
  const pending = (await vehiclesOf(me.id)).find((v) => v.status === "pending")!;
  said(await offer(request, me, job.id, pending.id as string, 100), "Pick one of your approved vehicles with current documents.");

  // A second approved, road-legal car keeps the driver approved while the first one's insurance lapses.
  const second = await db
    .from("driver_vehicles")
    .insert({
      driver_id: me.id,
      status: "approved",
      vehicle_class: "sedan",
      make_model: "Mazda 3",
      plate: `S${RUN}${next()}`.toUpperCase(),
      year: 2022,
      color: "Red",
      passenger_capacity: 4,
      ins_insurance_expiry: "2099-01-01",
      dekra_inspection_expiry: "2099-01-01",
      marchamo_year: 2099,
      photos: [`${me.id}/vehicles/2/photo-0.jpg`, `${me.id}/vehicles/2/photo-1.jpg`],
    })
    .select("id")
    .single();
  expect(second.error).toBeNull();
  await db.from("driver_vehicles").update({ ins_insurance_expiry: "2020-01-01" }).eq("id", me.vehicleId);
  said(await offer(request, me, job.id, me.vehicleId, 100), "Pick one of your approved vehicles with current documents.");
  accepted(await offer(request, me, job.id, second.data!.id as string, 100));
});

test("D3.10 no bidding: whatever amount an older app sends, the offer is the listed payout", async ({ request }) => {
  const job = await booking({ driver_payout: 100, total_price: 140 });
  // The new apps send no amount; older ones send one, which is ignored (never refused).
  accepted(await post(request, "/api/v1/driver/offers", A, { booking_id: job.id, vehicle_id: A.vehicleId }));
  expect(Number((await bidOf(job.id, A.id))!.bid_amount)).toBe(100);
  for (const amount of ["0", "69", "121", "140", "99999", "-5", "abc", "", "1e3"]) {
    accepted(await offer(request, A, job.id, A.vehicleId, amount));
    expect(Number((await bidOf(job.id, A.id))!.bid_amount)).toBe(100);
  }
});

test("D3.11 a note with a phone number is refused; a plain note is kept", async ({ request }) => {
  const job = await booking();
  said(await offer(request, A, job.id, A.vehicleId, 100, { note: "Call me 8888 7777" }), "Please keep phone numbers, emails and links out of the note.");
  said(
    await offer(request, A, job.id, A.vehicleId, 100, { note: "andres@gmail.com" }, ES),
    "Por favor no incluya teléfonos, correos ni enlaces en la nota.",
  );
  expect(await bidOf(job.id, A.id)).toBeNull();
  accepted(await offer(request, A, job.id, A.vehicleId, 100, { note: "I know the coast road well." }));
  expect((await bidOf(job.id, A.id))!.note).toBe("I know the coast road well.");
});

test("D3.12 closed postings, cancelled jobs and past jobs are off the board and refuse offers", async ({ request }) => {
  const closed = await booking();
  await db.from("bookings").update({ posting_closes_at: at(-60_000) }).eq("id", closed.id);
  const cancelled = await booking({ status: "cancelled" });
  const past = await booking({ scheduled_at: at(-HOUR) });
  for (const j of [closed, cancelled, past]) expect(await onBoard(A, j.id)).toBeUndefined();
  said(await offer(request, A, closed.id, A.vehicleId, 100), "This job is no longer open.");
  said(await offer(request, A, cancelled.id, A.vehicleId, 100), "This job is no longer open.");
  said(await offer(request, A, cancelled.id, A.vehicleId, 100, {}, ES), "Este trabajo ya no está disponible.");
  said(await offer(request, A, past.id, A.vehicleId, 100), "This job is in the past.");
  for (const j of [closed, cancelled, past]) expect(await bidOf(j.id, A.id)).toBeNull();
});

test("D3.13 a driver withdraws their own offer and cannot withdraw it twice", async ({ request }) => {
  const job = await booking();
  accepted(await offer(request, A, job.id, A.vehicleId, 100));
  const bidId = (await bidOf(job.id, A.id))!.id as string;
  accepted(await post(request, "/api/v1/driver/offers/withdraw", A, { bid_id: bidId }));
  expect((await bidOf(job.id, A.id))!.status).toBe("withdrawn");
  expect((await onBoard(A, job.id))!.my_offer_status).toBe("withdrawn");
  said(await post(request, "/api/v1/driver/offers/withdraw", A, { bid_id: bidId }), "That offer isn't open any more.");
  said(await post(request, "/api/v1/driver/offers/withdraw", A, { bid_id: "nope" }), "That offer isn't open any more.");
  said(await post(request, "/api/v1/driver/offers/withdraw", A, { bid_id: "nope" }, ES), "Esa oferta ya no está abierta.");
});

test("D3.14 after withdrawing, a driver can send a new offer on the same open job", async ({ request }) => {
  const job = await booking();
  accepted(await offer(request, A, job.id, A.vehicleId, 100));
  const bidId = (await bidOf(job.id, A.id))!.id as string;
  accepted(await post(request, "/api/v1/driver/offers/withdraw", A, { bid_id: bidId }));
  // offer_job() re-opens the same row (on conflict … status = 'submitted'); the bid guard must allow it.
  accepted(await offer(request, A, job.id, A.vehicleId, 105));
  const again = await bidOf(job.id, A.id);
  expect(again!.status).toBe("submitted");
  expect(Number(again!.bid_amount)).toBe(100);
});

test("D3.15 a driver cannot withdraw another driver's offer", async ({ request }) => {
  const job = await booking();
  accepted(await offer(request, B, job.id, B.vehicleId, 100));
  const bidId = (await bidOf(job.id, B.id))!.id as string;
  said(await post(request, "/api/v1/driver/offers/withdraw", A, { bid_id: bidId }), "That offer isn't open any more.");
  const direct = await A.as.from("bids").update({ status: "withdrawn" }).eq("id", bidId).select("id");
  expect(direct.data ?? []).toEqual([]);
  expect((await bidOf(job.id, B.id))!.status).toBe("submitted");
});

test("D3.16 a driver cannot raise their offer or add an offer straight in the database", async ({ request }) => {
  const job = await booking();
  accepted(await offer(request, A, job.id, A.vehicleId, 100));
  const bidId = (await bidOf(job.id, A.id))!.id as string;
  const raise = await A.as.from("bids").update({ bid_amount: 500 }).eq("id", bidId);
  expect(raise.error).not.toBeNull();
  expect(Number((await bidOf(job.id, A.id))!.bid_amount)).toBe(100);

  const other = await booking();
  const ins = await A.as.from("bids").insert({ booking_id: other.id, driver_id: A.id, bid_amount: 1, vehicle_id: A.vehicleId, status: "submitted" });
  expect(ins.error).not.toBeNull();
  expect(await bidOf(other.id, A.id)).toBeNull();
});

test("D3.17 a driver cannot accept their own offer or put a job back on the board", async ({ request }) => {
  const job = await booking();
  accepted(await offer(request, A, job.id, A.vehicleId, 100));
  const bidId = (await bidOf(job.id, A.id))!.id as string;
  const acc = await A.as.rpc("accept_offer", { p_bid: bidId });
  expect(acc.error?.message ?? "").toMatch(/Only the team can accept offers/);
  const b = await one("bookings", job.id, "status, assigned_driver_id");
  expect(b).toEqual({ status: "pending_bids", assigned_driver_id: null });
  expect((await bidOf(job.id, A.id))!.status).toBe("submitted");
  const rep = await A.as.rpc("repost_job", { p_booking: job.id });
  expect(rep.error?.message ?? "").toMatch(/Only the team can post a job again/);
});

test("D3.18 blocking a day withdraws that day's offers, hides its jobs and refuses new offers", async ({ request }) => {
  const me = await fresh();
  const day = dayFromNow(9);
  const job = await booking({ scheduled_at: `${day}T10:00:00-06:00` });
  accepted(await offer(request, me, job.id, me.vehicleId, 100));
  const block = await me.as.rpc("set_unavailable", { p_day: day, p_blocked: true });
  expect(block.error).toBeNull();
  expect((await bidOf(job.id, me.id))!.status).toBe("withdrawn");
  expect(await onBoard(me, job.id)).toBeUndefined();
  said(await offer(request, me, job.id, me.vehicleId, 100), "You marked that day as unavailable. Unblock it in your calendar to offer on this job.");
  await me.as.rpc("set_unavailable", { p_day: day, p_blocked: false });
  expect(await onBoard(me, job.id)).toBeTruthy();
});

test("D3.19 a driver whose licence has expired sees no jobs and cannot offer", async ({ request }) => {
  const me = await fresh();
  const job = await booking();
  expect(await onBoard(me, job.id)).toBeTruthy();
  await db.from("drivers").update({ license_expiry: "2020-01-01" }).eq("id", me.id);
  expect(await onBoard(me, job.id)).toBeUndefined();
  said(await offer(request, me, job.id, me.vehicleId, 100), "Your driver account is not approved for trips yet.");
});

test("D3.20 a traveller account sees no jobs or driver trips and cannot offer", async ({ request }) => {
  const job = await booking();
  expect(await boardOf(C)).toEqual([]);
  expect(await tripsOfDriver(C)).toEqual([]);
  said(await offer(request, C, job.id, A.vehicleId, 100), "Your driver account is not approved for trips yet.");
});

test("D3.21 malformed or unknown job and vehicle ids get a clear message", async ({ request }) => {
  const job = await booking();
  said(await offer(request, A, "abc", A.vehicleId, 100), "This job is no longer listed.");
  said(await offer(request, A, job.id, "abc", 100), "Pick which of your vehicles you'd drive.");
  said(await offer(request, A, randomUUID(), A.vehicleId, 100), "This job is no longer open.");
  said(await offer(request, A, "abc", A.vehicleId, 100, {}, ES), "Este trabajo ya no está en la lista.");
});

test("D3.22 on the driver website: the job board and a trip page show the ride but never the traveller's contact details or price", async ({ browser }) => {
  const job = await booking();
  const trip = await booking({ driver: A, scheduled_at: at(30 * HOUR) });
  const page = await signInOwnNetwork(browser, A.email, "/driver/jobs");
  await page.goto("/driver/jobs");
  await expect(page.getByText(job.ref).first()).toBeVisible();
  let text = await page.locator("body").innerText();
  for (const secret of [job.guestEmail, "Sweeper", GUEST.phoneDigits, "$140"]) expect(text).not.toContain(secret);

  await page.goto(`/driver/trips/${trip.id}`);
  await expect(page.getByText(trip.ref).first()).toBeVisible();
  await expect(page.getByText(GUEST.sign).first()).toBeVisible();
  text = await page.locator("body").innerText();
  for (const secret of [trip.guestEmail, "Sweeper", GUEST.phoneDigits, "$140"]) expect(text).not.toContain(secret);
  await page.context().close();
});

/* ======================================================================================
   D4. Trips
   ====================================================================================== */

test("D4.1 the assigned driver sees the trip with the sign name and their payout, never the traveller's contact details or price", async () => {
  const trip = await booking({ driver: A, scheduled_at: at(48 * HOUR), driver_notes: "Gate code 4411, call Tessa on 8888 7777" });
  const row = (await tripsOfDriver(A)).find((t) => t.id === trip.id);
  expect(row).toBeTruthy();
  expect(row!.sign_text).toBe(GUEST.sign);
  expect(row!.passenger_name).toBe(GUEST.sign);
  expect(Number(row!.driver_payout)).toBe(100);
  expect(row!.cash_to_collect).toBeNull();
  expect(row!.status).toBe("confirmed");
  expect(row!.flight_or_hotel_notes).toBe("Flight AA 1234");
  expect(String(row!.driver_notes)).toContain("[hidden]");
  expect(String(row!.driver_notes)).not.toContain("8888");
  expect(row!.sightseeing_stops).toEqual([{ id: "tarcoles" }]);
  expectNoClientDetails(row!, trip.guestEmail);
});

test("D4.2 the pickup sign shows the traveller's own text, or our name when they hide theirs", async () => {
  const hidden = await booking({ driver: A, sign_hide_name: true });
  const own = await booking({ driver: A, sign_text: "Familia Rojas" });
  const rows = await tripsOfDriver(A);
  expect(rows.find((t) => t.id === hidden.id)!.sign_text).toBe("Costa Rica Private Transfers");
  expect(rows.find((t) => t.id === own.id)!.sign_text).toBe("Familia Rojas");
});

test("D4.3 on a cash trip the driver sees exactly the cash to collect", async () => {
  const cash = await booking({ driver: A, payment_mode: "cash_driver", cash_fee: 7, amount_paid: 20 });
  const row = (await tripsOfDriver(A)).find((t) => t.id === cash.id)!;
  expect(Number(row.cash_to_collect)).toBe(127);
  expect(row.payment_mode).toBe("cash_driver");
});

test("D4.4 another driver neither sees the trip nor can move it", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(HOUR) });
  expect((await tripsOfDriver(B)).find((t) => t.id === trip.id)).toBeUndefined();
  for (const s of ["en_route", "in_progress", "completed"]) said(await step(request, B, trip.id, s), "This trip is not assigned to you.");
  said(await step(request, B, trip.id, "in_progress", ES), "Este viaje no está asignado a usted.");
  expect(await one("bookings", trip.id, "status, en_route_at")).toEqual({ status: "confirmed", en_route_at: null });
});

test("D4.5 a trip cannot be started too early: on my way from 6 hours before, picked up from 3 hours before", async ({ request }) => {
  const later = await booking({ driver: A, scheduled_at: at(10 * HOUR) });
  said(await step(request, A, later.id, "en_route"), "You can start heading to the pickup from 6 hours before the pickup time.");
  said(await step(request, A, later.id, "in_progress"), "You can start the trip from 3 hours before the pickup time.");
  said(await step(request, A, later.id, "en_route", ES), "Puede salir hacia la recogida desde 6 horas antes de la hora de recogida.");
  said(await step(request, A, later.id, "in_progress", ES), "Puede iniciar el viaje desde 3 horas antes de la hora de recogida.");
  expect(await one("bookings", later.id, "status, en_route_at")).toEqual({ status: "confirmed", en_route_at: null });

  const soon = await booking({ driver: A, scheduled_at: at(4 * HOUR) });
  accepted(await step(request, A, soon.id, "en_route"));
  said(await step(request, A, soon.id, "in_progress"), "You can start the trip from 3 hours before the pickup time.");
  const b = await one("bookings", soon.id, "status, en_route_at");
  expect(b.status).toBe("confirmed");
  expect(b.en_route_at).not.toBeNull();
});

test("D4.6 an unknown trip step is refused", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(HOUR) });
  for (const s of ["cancelled", "confirmed", ""]) said(await step(request, A, trip.id, s), "That step isn't available.");
  said(await step(request, A, "abc", "in_progress"), "That step isn't available.");
  expect((await one("bookings", trip.id, "status")).status).toBe("confirmed");
});

test("D4.7 a cancelled trip cannot be started", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(HOUR), status: "cancelled" });
  said(await step(request, A, trip.id, "en_route"), "This trip can't be started (it is cancelled).");
  said(await step(request, A, trip.id, "in_progress"), "This trip can't be started (it is cancelled).");
  said(await step(request, A, trip.id, "in_progress", ES), "Este viaje no se puede iniciar (está en estado: cancelled).");
  said(await step(request, A, trip.id, "completed"), "Start the trip before completing it.");
  expect((await one("bookings", trip.id, "status")).status).toBe("cancelled");
});

test("D4.8 a suspended driver can neither move their trip nor use its chat", async ({ request }) => {
  const me = await fresh();
  const trip = await booking({ driver: me, scheduled_at: at(HOUR) });
  await db.from("drivers").update({ kyc_status: "suspended" }).eq("id", me.id);
  // Since 2026-12-31 the answer names the real reason (paused), not "not approved for trips".
  said(await step(request, me, trip.id, "in_progress"), "Your driver account is paused. Please contact our team.");
  said(await step(request, me, trip.id, "in_progress", ES), "Su cuenta de conductor está en pausa. Por favor, contacte a nuestro equipo.");
  // "Lo quiero" from a page left open: the same clear answer, and no offer is recorded.
  const job = await booking();
  said(await offer(request, me, job.id, me.vehicleId, 100), "Your driver account is paused. Please contact our team.");
  said(await offer(request, me, job.id, me.vehicleId, 100, {}, ES), "Su cuenta de conductor está en pausa. Por favor, contacte a nuestro equipo.");
  expect(await bidOf(job.id, me.id)).toBeNull();
  said(await call(request, "GET", `/api/v1/chat/${trip.id}`, me), "Your driver account is paused. Please contact our team.");
  said(await post(request, `/api/v1/chat/${trip.id}`, me, { text: "Hello" }), "Your driver account is paused. Please contact our team.");
  expect((await one("bookings", trip.id, "status")).status).toBe("confirmed");
});

test.describe("D4.9 the driver runs one trip, step by step, in order", () => {
  test.describe.configure({ mode: "serial" });
  let trip: Awaited<ReturnType<typeof booking>>;

  test("a. the trip can't be ended before it starts", async ({ request }) => {
    trip = await booking({ driver: A, scheduled_at: at(HOUR), driver_payout: 95, total_price: 130 });
    said(await step(request, A, trip.id, "completed"), "Start the trip before completing it.");
    said(await step(request, A, trip.id, "completed", ES), "Inicie el viaje antes de completarlo.");
    expect((await one("bookings", trip.id, "status")).status).toBe("confirmed");
  });

  test("b. 'on my way' records the time and keeps the trip confirmed", async ({ request }) => {
    accepted(await step(request, A, trip.id, "en_route"));
    const b = await one("bookings", trip.id, "status, en_route_at");
    expect(b.status).toBe("confirmed");
    expect(b.en_route_at).not.toBeNull();
    expect((await tripsOfDriver(A)).find((t) => t.id === trip.id)!.en_route_at).not.toBeNull();
  });

  test("c. 'client picked up' starts the trip", async ({ request }) => {
    accepted(await step(request, A, trip.id, "in_progress"));
    const b = await one("bookings", trip.id, "status, started_at");
    expect(b.status).toBe("in_progress");
    expect(b.started_at).not.toBeNull();
  });

  test("d. the trip can't be started twice", async ({ request }) => {
    said(await step(request, A, trip.id, "in_progress"), "This trip can't be started (it is in progress).");
    said(await step(request, A, trip.id, "en_route"), "This trip can't be started (it is in progress).");
  });

  test("e. 'trip ended' waits for the pickup time and 10 minutes after the pickup, then completes it", async ({ request }) => {
    // Migration 0070: not earlier than 30 minutes before the pickup time…
    said(await step(request, A, trip.id, "completed"), "You can end the trip from 30 minutes before the pickup time.");
    said(await step(request, A, trip.id, "completed", ES), "Puede terminar el viaje desde 30 minutos antes de la hora de recogida.");
    // …and not within 10 minutes of "client picked up".
    await db.from("bookings").update({ scheduled_at: at(-20 * 60_000) }).eq("id", trip.id);
    said(await step(request, A, trip.id, "completed"), "You can end the trip from 10 minutes after the client was picked up.");
    said(await step(request, A, trip.id, "completed", ES), "Puede terminar el viaje 10 minutos después de recoger al cliente.");
    expect((await one("bookings", trip.id, "status")).status).toBe("in_progress");
    await db.from("bookings").update({ started_at: at(-15 * 60_000) }).eq("id", trip.id);
    accepted(await step(request, A, trip.id, "completed"));
    const b = await one("bookings", trip.id, "status, completed_at, total_price, driver_payout");
    expect(b.status).toBe("completed");
    expect(b.completed_at).not.toBeNull();
    expect(Number(b.total_price)).toBe(130);
    expect(Number(b.driver_payout)).toBe(95);
  });

  test("f. a completed trip can't be ended again and shows in earnings with the driver's payout", async ({ request }) => {
    said(await step(request, A, trip.id, "completed"), "Start the trip before completing it.");
    said(await step(request, A, trip.id, "in_progress"), "This trip can't be started (it is completed).");
    const row = (await tripsOfDriver(A)).find((t) => t.id === trip.id)!;
    expect(row.status).toBe("completed");
    expect(Number(row.driver_payout)).toBe(95);
    expect(row.completed_at).not.toBeNull();
  });
});

/* -------------------------------- trip chat -------------------------------- */

const chatGet = (request: APIRequestContext, who: Person | null, id: string, headers: Record<string, string> = {}) =>
  call(request, "GET", `/api/v1/chat/${id}`, who, undefined, headers);
const chatPost = (request: APIRequestContext, who: Person | null, id: string, text: string, headers: Record<string, string> = {}) =>
  post(request, `/api/v1/chat/${id}`, who, { text }, headers);
/** "I agree" to the chat rules: asked once before a driver's first message (once per account, migration 0073). */
const acceptRules = (request: APIRequestContext, who: Person | null, id: string, headers: Record<string, string> = {}) =>
  post(request, `/api/v1/chat/${id}/safety`, who, { action: "accept_rules" }, headers);
type Msg = { party: string; name: string; text: string; mine: boolean };
const msgs = (r: Reply) => (r.body.messages ?? []) as Msg[];

test("D4.10 the assigned driver reads the traveller's message (first name only) and answers in the trip chat", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(24 * HOUR) });
  const posted = await db.rpc("post_chat_message", {
    p_booking: trip.id,
    p_sender: null,
    p_role: "client",
    p_message: "Hi! We land at 3pm.",
    p_original: null,
    p_kinds: null,
  });
  expect(posted.error).toBeNull();

  const read = await chatGet(request, A, trip.id);
  accepted(read);
  expect(read.body.open).toBe(true);
  expect(msgs(read)).toEqual([expect.objectContaining({ party: "client", name: GUEST.first, text: "Hi! We land at 3pm.", mine: false })]);

  // Before their first message a driver accepts the chat rules (once per account): until then
  // nothing is sent, in their language, and the chat says so.
  expect(read.body.rulesAccepted).toBe(false);
  const early = await chatPost(request, A, trip.id, "Hello Tessa");
  said(early, "Please accept the chat rules before your first message.");
  expect(early.body.code).toBe("rules");
  said(await chatPost(request, A, trip.id, "Hola Tessa", ES), "Por favor, acepte las reglas del chat antes de su primer mensaje.");
  const { data: none } = await db.from("trip_chats").select("id").eq("booking_id", trip.id).eq("sender_role", "driver");
  expect(none ?? []).toEqual([]);
  // Another driver can't accept on this trip's chat.
  said(await acceptRules(request, B, trip.id), "You don't have access to this chat.");
  const agreed = await acceptRules(request, A, trip.id);
  accepted(agreed);
  expect(agreed.body.rulesAccepted).toBe(true);

  const sent = await chatPost(request, A, trip.id, "Hello Tessa, I'll be at arrivals with your sign.");
  accepted(sent);
  expect(sent.body.notice).toBeUndefined();
  expect(msgs(sent).at(-1)).toEqual(
    expect.objectContaining({ party: "driver", name: "Andrés", text: "Hello Tessa, I'll be at arrivals with your sign.", mine: true }),
  );
  const raw = JSON.stringify(sent.body);
  expect(raw).not.toContain(trip.guestEmail);
  expect(raw).not.toContain("Sweeper");
});

test("D4.11 a phone number the driver writes in the chat is hidden, flagged for the team, and the driver is told", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(24 * HOUR) });
  accepted(await acceptRules(request, A, trip.id));
  const text = "You can reach me at 8888 7777";
  const r = await chatPost(request, A, trip.id, text);
  accepted(r);
  expect(r.body.notice).toBe("For your safety, contact details are hidden. Use this chat or call our team.");
  const shown = msgs(r).at(-1)!;
  expect(shown.text).toContain("[hidden]");
  expect(shown.text).not.toContain("8888");
  const { data: stored } = await db.from("trip_chats").select("message, flagged, sender_role").eq("booking_id", trip.id);
  expect(stored).toHaveLength(1);
  expect(stored![0].flagged).toBe(true);
  expect(stored![0].sender_role).toBe("driver");
  expect(String(stored![0].message)).not.toContain("8888");
  const { data: flags } = await db.from("contact_flags").select("original, kinds, source").eq("booking_id", trip.id).eq("source", "chat");
  expect(flags).toHaveLength(1);
  expect(flags![0].original).toBe(text);
  expect(flags![0].kinds).toContain("phone");
});

test("D4.12 in Spanish the driver gets the notice in Spanish and sees [oculto]", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(24 * HOUR) });
  accepted(await acceptRules(request, A, trip.id));
  const r = await chatPost(request, A, trip.id, "Escríbame a juan.perez@gmail.com", ES);
  accepted(r);
  expect(r.body.notice).toBe("Por su seguridad, los datos de contacto se ocultan. Use este chat o llame a nuestro equipo.");
  const shown = msgs(r).at(-1)!;
  expect(shown.text).toContain("[oculto]");
  expect(shown.text).not.toContain("gmail");
  expect(shown.text).not.toContain("[hidden]");
});

test("D4.13 another driver can neither read nor write the trip chat", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(24 * HOUR) });
  accepted(await acceptRules(request, A, trip.id));
  accepted(await chatPost(request, A, trip.id, "See you tomorrow."));
  said(await chatGet(request, B, trip.id), "You don't have access to this chat.");
  said(await chatPost(request, B, trip.id, "I can take this one"), "You don't have access to this chat.");
  said(await chatGet(request, B, trip.id, ES), "Usted no tiene acceso a este chat.");
  const direct = await B.as.from("trip_chats").select("id").eq("booking_id", trip.id);
  expect(direct.data ?? []).toEqual([]);
  const mine = await A.as.from("trip_chats").select("id").eq("booking_id", trip.id);
  expect(mine.data ?? []).toHaveLength(1);
  // A traveller account (not this trip's) gets nothing either.
  said(await chatGet(request, C, trip.id), "You don't have access to this chat.");
});

test("D4.14 nobody writes to the chat table directly, not even the assigned driver", async () => {
  const trip = await booking({ driver: A, scheduled_at: at(24 * HOUR) });
  const ins = await A.as.from("trip_chats").insert({ booking_id: trip.id, sender_id: A.id, sender_role: "driver", message: "Call me 8888 7777" });
  expect(ins.error).not.toBeNull();
  const { data } = await db.from("trip_chats").select("id").eq("booking_id", trip.id);
  expect(data).toEqual([]);
});

test("D4.15 empty messages and unknown chats are refused", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(24 * HOUR) });
  said(await chatPost(request, A, trip.id, "   "), "Write a message first.");
  said(await chatPost(request, A, trip.id, "x".repeat(2001)), "Messages can be up to 2000 characters.");
  said(await chatGet(request, A, "not-a-uuid"), "Chat not found.");
  said(await chatGet(request, A, randomUUID()), "Chat not found.");
  said(await chatPost(request, A, trip.id, "", ES), "Escriba un mensaje primero.");
});

test("D4.16 the chat of a cancelled trip is read-only for the driver", async ({ request }) => {
  const trip = await booking({ driver: A, scheduled_at: at(24 * HOUR), status: "cancelled" });
  const read = await chatGet(request, A, trip.id);
  accepted(read);
  expect(read.body.open).toBe(false);
  expect(read.body.closedNote).toBe("This booking was cancelled. Contact our team if you need help.");
  said(await chatPost(request, A, trip.id, "Still coming?"), "This booking was cancelled. Contact our team if you need help.");
});

/* ======================================================================================
   D5. Earnings & privacy
   ====================================================================================== */

test("D5.1 earnings list only the driver's own trips", async () => {
  const mine = await booking({ driver: A, status: "completed", scheduled_at: at(-30 * HOUR), driver_payout: 91, total_price: 120 });
  const theirs = await booking({ driver: B, status: "completed", scheduled_at: at(-30 * HOUR), driver_payout: 88, total_price: 115 });
  const aRows = await tripsOfDriver(A);
  const row = aRows.find((t) => t.id === mine.id);
  expect(row).toBeTruthy();
  expect(row!.status).toBe("completed");
  expect(Number(row!.driver_payout)).toBe(91);
  expect(aRows.find((t) => t.id === theirs.id)).toBeUndefined();
  expect((await tripsOfDriver(B)).find((t) => t.id === mine.id)).toBeUndefined();
  for (const r of aRows) expectNoClientDetails(r, mine.guestEmail);
});

test("D5.2 a driver reads only their own driver record, profile, vehicles, offers and reviews", async ({ request }) => {
  const job = await booking();
  accepted(await offer(request, A, job.id, A.vehicleId, 100));
  accepted(await offer(request, B, job.id, B.vehicleId, 101));
  const doneA = await booking({ driver: A, status: "completed", scheduled_at: at(-30 * HOUR) });
  const doneB = await booking({ driver: B, status: "completed", scheduled_at: at(-30 * HOUR) });
  const rev = await db.from("driver_reviews").insert([
    { booking_id: doneA.id, driver_id: A.id, trip_id: doneA.tripId, stars: 5 },
    { booking_id: doneB.id, driver_id: B.id, trip_id: doneB.tripId, stars: 2, comment: "Late" },
  ]);
  expect(rev.error).toBeNull();

  const ids = async (table: string, col = "id") => ((await A.as.from(table).select(col)).data ?? []).map((r) => (r as unknown as Row)[col]);
  expect(await ids("drivers")).toEqual([A.id]);
  expect(await ids("profiles")).toEqual([A.id]);
  expect(new Set(await ids("driver_vehicles", "driver_id"))).toEqual(new Set([A.id]));
  expect(new Set(await ids("bids", "driver_id"))).toEqual(new Set([A.id]));
  expect(new Set(await ids("driver_reviews", "driver_id"))).toEqual(new Set([A.id]));
  expect(await ids("driver_unavailable", "driver_id")).toEqual([]);
});

test("D5.3 a driver cannot read bookings, travellers' trips, payments or flagged messages, even for their own trip", async () => {
  const trip = await booking({ driver: A, scheduled_at: at(24 * HOUR) });
  // The booking's own note holds an email, so a flag exists for it.
  const { data: flags } = await db.from("contact_flags").select("id").eq("booking_id", trip.id);
  expect((flags ?? []).length).toBeGreaterThan(0);
  for (const table of ["bookings", "trips", "payments", "contact_flags"]) {
    const { data } = await A.as.from(table).select("*").limit(5);
    expect(data ?? [], table).toEqual([]);
  }
  const { data: own } = await A.as.from("bookings").select("total_price").eq("id", trip.id);
  expect(own ?? []).toEqual([]);
});

test("D5.4 a driver cannot open, sign or list another driver's KYC files", async () => {
  const path = `${B.id}/license-${RUN}.pdf`;
  const up = await db.storage.from(BUCKET).upload(path, PDF, { contentType: "application/pdf", upsert: true });
  expect(up.error).toBeNull();
  const dl = await A.as.storage.from(BUCKET).download(path);
  expect(dl.error).not.toBeNull();
  const signed = await A.as.storage.from(BUCKET).createSignedUrl(path, 60);
  expect(signed.error).not.toBeNull();
  const listed = await A.as.storage.from(BUCKET).list(B.id);
  expect(listed.data ?? []).toEqual([]);
  // The owner can.
  const ownDl = await B.as.storage.from(BUCKET).download(path);
  expect(ownDl.error).toBeNull();
});

test("D5.5 every driver route answers 401 when signed out", async ({ request }) => {
  const id = randomUUID();
  const routes = [
    "/api/v1/driver/apply",
    "/api/v1/driver/details",
    "/api/v1/driver/profile",
    "/api/v1/driver/vehicles",
    "/api/v1/driver/vehicles/save",
    "/api/v1/driver/documents",
    "/api/v1/driver/photos",
    "/api/v1/driver/offers",
    "/api/v1/driver/offers/withdraw",
    "/api/v1/driver/trips/status",
    "/api/v1/driver/eta",
    `/api/v1/chat/${id}`,
  ];
  for (const path of routes) {
    const r = await post(request, path, null, {});
    expect(r.status, path).toBe(401);
    expect(r.body, path).toEqual({ ok: false, error: "Please sign in again." });
  }
  const g = await chatGet(request, null, id);
  expect(g.status).toBe(401);
});

test("D5.6 a made-up session token is treated as signed out", async ({ request }) => {
  const fake = { ...A, token: "not-a-real-session-token" };
  const job = await booking();
  const r = await offer(request, fake, job.id, A.vehicleId, 100);
  expect(r.status).toBe(401);
  expect(r.body.error).toBe("Please sign in again.");
  expect(await bidOf(job.id, A.id)).toBeNull();
});

test("D5.7 without a sign-in the database gives out no jobs or trips", async () => {
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const jobs = await anon.rpc("driver_jobs");
  expect(jobs.error).not.toBeNull();
  const trips = await anon.rpc("my_trips");
  expect(trips.error).not.toBeNull();
  const drivers = await anon.from("drivers").select("id").limit(1);
  expect(drivers.data ?? []).toEqual([]);
});

test("D5.8 a driver cannot run the scheduled job that reposts jobs", async () => {
  const r = await A.as.rpc("auto_repost_jobs");
  expect(r.error?.message ?? "").toMatch(/permission denied|Only the scheduled job/);
});

/* ======================================================================================
   D6. Delete my account
   ====================================================================================== */

/** Every file left under a folder of the document store, at any depth. */
async function filesUnder(folder: string): Promise<string[]> {
  const out: string[] = [];
  const { data, error } = await db.storage.from(BUCKET).list(folder, { limit: 1000 });
  if (error) throw new Error(`list ${folder}: ${error.message}`);
  for (const item of data ?? []) {
    if (item.id) out.push(`${folder}/${item.name}`);
    else out.push(...(await filesUnder(`${folder}/${item.name}`)));
  }
  return out;
}

test("D6.1 a driver with a settled past trip, a cancelled trip, chat messages and vehicle files deletes cleanly: no files left, trips kept", async ({ request }) => {
  const d = await fresh();
  // Files like the website and the app upload them: own documents, and vehicle files two folders down.
  for (const [path, type] of [
    [`${d.id}/license-${RUN}.pdf`, "application/pdf"],
    [`${d.id}/vehicles/${d.vehicleId}/insurance-${RUN}.pdf`, "application/pdf"],
    [`${d.id}/vehicles/${d.vehicleId}/photo-${RUN}.jpg`, "image/jpeg"],
    [`${d.id}/vehicles/${d.vehicleId}/plate_photo-${RUN}.jpg`, "image/jpeg"],
  ]) {
    const up = await d.as.storage.from(BUCKET).upload(path, PDF, { contentType: type });
    expect(up.error, path).toBeNull();
  }
  expect(await filesUnder(d.id)).toHaveLength(4);

  const done = await booking({ driver: d, status: "completed", scheduled_at: at(-48 * HOUR), amount_paid: 140 });
  const settled = await db.from("bookings").update({ driver_settled_at: new Date().toISOString() }).eq("id", done.id);
  expect(settled.error).toBeNull();
  const dropped = await booking({ driver: d, status: "cancelled", scheduled_at: at(-24 * HOUR) });
  const said1 = await db.rpc("post_chat_message", { p_booking: done.id, p_sender: d.id, p_role: "driver", p_message: "I am at the arrivals door", p_original: null, p_kinds: null });
  expect(said1.error).toBeNull();

  const r = await post(request, "/api/v1/driver/delete-account", d, { lang: "es" });
  accepted(r);

  expect(await filesUnder(d.id)).toEqual([]);
  const { data: account } = await db.from("profiles").select("id").eq("id", d.id);
  expect(account ?? []).toEqual([]);
  const { data: record } = await db.from("drivers").select("id").eq("id", d.id);
  expect(record ?? []).toEqual([]);
  const { data: cars } = await db.from("driver_vehicles").select("id").eq("driver_id", d.id);
  expect(cars ?? []).toEqual([]);

  const kept = await one("bookings", done.id);
  expect(kept.status).toBe("completed");
  expect(kept.assigned_driver_id).toBeNull();
  expect(kept.assigned_vehicle_id).toBeNull();
  expect(Number(kept.total_price)).toBe(140);
  expect(Number(kept.driver_payout)).toBe(100);
  expect(kept.driver_settled_at).not.toBeNull();
  const keptCancelled = await one("bookings", dropped.id);
  expect(keptCancelled.status).toBe("cancelled");
  expect(keptCancelled.assigned_driver_id).toBeNull();

  const { data: history } = await db.from("booking_events").select("before").eq("booking_id", done.id).eq("action", "assignment");
  expect((history ?? []).some((h) => (h.before as Row | null)?.driver_name === "Fresh Driver")).toBe(true);
  const { data: chat } = await db.from("trip_chats").select("message, sender_id, sender_role").eq("booking_id", done.id);
  expect(chat ?? []).toEqual([{ message: "I am at the arrivals door", sender_id: null, sender_role: "driver" }]);
});

test("D6.2 a driver with an upcoming trip, or a finished trip not settled yet, is refused and keeps everything", async ({ request }) => {
  const d = await fresh();
  const up = await d.as.storage.from(BUCKET).upload(`${d.id}/vehicles/${d.vehicleId}/photo-${RUN}.jpg`, PDF, { contentType: "image/jpeg" });
  expect(up.error).toBeNull();
  const unsettled = await booking({ driver: d, status: "completed", scheduled_at: at(-48 * HOUR) });
  const r1 = await post(request, "/api/v1/driver/delete-account", d, {});
  expect(r1.status).toBe(403);
  refused(r1, /haven't settled yet/);
  await db.from("bookings").update({ driver_settled_at: new Date().toISOString() }).eq("id", unsettled.id);
  await booking({ driver: d });
  const r2 = await post(request, "/api/v1/driver/delete-account", d, { lang: "es" });
  expect(r2.status).toBe(403);
  refused(r2, /^Tiene viajes próximos asignados/);
  expect(await filesUnder(d.id)).toHaveLength(1);
  expect((await one("drivers", d.id)).id).toBe(d.id);
  expect((await one("bookings", unsettled.id)).assigned_vehicle_id).toBe(d.vehicleId);
});
