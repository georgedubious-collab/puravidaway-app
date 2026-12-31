import { expect, test, type APIRequestContext } from "@playwright/test";
import { accepted, approvedDriver, call, dayFromNow, person, refused, tripsOf, type Person, type Reply } from "./api";
import { db, signIn } from "./support";

/**
 * Launch sweep, traveller side: what a traveller can do in the customer app (/api/v1/client/*,
 * the trip chat, sign-in codes), on the private trip page and on the public website.
 *
 * Prices are checked to the cent against the catalog the migrations seed:
 *   - SJO ↔ Puerto Jiménez has pinned prices (migration 0058): Economy $489, Sedan $499,
 *     Minivan $549, 4x4 $585, Van $605 before the season.
 *   - Other routes use the ride formula ($30 + $0.90/km + $10/h, migration 0016; minimum $60 since
 *     migration 0077, it was $120) with the road tables in src/lib/catalog.ts, the vehicle factors
 *     (0013) and the area factors (LIR 1.10).
 *   - Seasons: every season is ×1.00 since migration 0077 (Jorge, 2026-12-30: no high-season or
 *     peak surcharge; they were 1.15 and 1.25). Busy-day pricing (0077) is off by default.
 *   - Night pickups +20% from 22:00 up to 04:00 (0041), cash fee 10% (0012), commission 20% (0017).
 *
 * Shared database: every email here starts with "trav-sweep-", every request carries its own
 * x-forwarded-for (the request limits count per network), and at the end every booking made here
 * that is still open is cancelled so nothing reaches the drivers' job board.
 */

// ---------------------------------------------------------------------------------------------
// Helpers (this file only)
// ---------------------------------------------------------------------------------------------

/** Unique per worker: a failed test restarts the worker, which then makes fresh people. */
const RUN = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const PREFIX = "trav-sweep-";
const mail = (tag: string) => `${PREFIX}${tag}-${RUN}@example.test`;

/** A fresh network address for every limited call (trip requests, promo checks, sign-in codes). */
const NET = 100 + Math.floor(Math.random() * 150);
let ipCount = 0;
const net = (): Record<string, string> => {
  ipCount++;
  return { "x-forwarded-for": `10.${NET}.${Math.floor(ipCount / 250)}.${(ipCount % 250) + 1}` };
};

/** Fixed travel dates (season ranges in migration 0003 run to 2031). */
const GREEN = "2027-06-15";
const HIGH = "2027-02-10";
const PEAK = "2027-12-25";
const FAR = "2030-06-15";

/** SJO → Puerto Jiménez, pinned, green season, cents. */
const PJ: Record<string, number> = { economy: 48900, sedan: 49900, suv: 54900, "4x4": 58500, van: 60500 };

const TOKEN = /^[0-9a-f]{64}$/;

/** Resolves `make` once per worker; later tests reuse the result. */
function once<T>(make: (request: APIRequestContext) => Promise<T>): (request: APIRequestContext) => Promise<T> {
  let p: Promise<T> | null = null;
  return (request) => (p ??= make(request));
}

const people = new Map<string, Promise<Person>>();
/** A signed-in traveller (one per tag and worker). */
function who(tag: string, name: string): Promise<Person> {
  if (!people.has(tag)) people.set(tag, person(mail(tag), name, "client"));
  return people.get(tag)!;
}

type Vehicle = {
  id: string;
  name: string;
  maxPax: number;
  allowsStops: boolean;
  totalCents: number;
  nightCents: number;
  perPersonCents: number;
};
type Quote = {
  vehicles: Vehicle[];
  stops: { id: string; cents: number }[];
  season: { name: string; percent: number };
  night: { percent: number; startHour: number; endHour: number; applies: boolean };
  cashFeeBps: number;
  custom: { stops: unknown[]; error: string | null; askUs: boolean; limits: { maxStops: number } };
};

function quote(request: APIRequestContext, body: Record<string, unknown> = {}): Promise<Reply> {
  return call(request, "POST", "/api/v1/client/quote", null, {
    from: "hub:SJO",
    to: "hub:PuertoJimenez",
    date: GREEN,
    pax: 1,
    ...body,
  });
}
const q = (r: Reply) => r.body.quote as Quote;
const totals = (r: Reply) => Object.fromEntries(q(r).vehicles.map((v) => [v.id, v.totalCents]));

type Ride = {
  from?: string;
  to?: string;
  vehicleId?: string;
  pax?: number;
  date?: string;
  time?: string;
  stopIds?: string[];
  /** Leave out to use the price the quote shows (what the app does). */
  totalCents?: number;
  /** Extra spec fields (bags, signText, prefs, …). */
  spec?: Record<string, unknown>;
};
type Item = { id: string; date: string; totalCents: number; spec: Record<string, unknown> };

let itemCount = 0;
/** One ride for the trip request, priced by the quote route like the app does. */
async function rideItem(request: APIRequestContext, r: Ride = {}): Promise<Item> {
  const from = r.from ?? "SJO";
  const to = r.to ?? "PuertoJimenez";
  const vehicleId = r.vehicleId ?? "sedan";
  const pax = r.pax ?? 1;
  const date = r.date ?? GREEN;
  const time = r.time ?? "09:00";
  const stopIds = r.stopIds ?? [];
  let totalCents = r.totalCents;
  if (totalCents === undefined) {
    const res = await quote(request, { from: `hub:${from}`, to: `hub:${to}`, date, time, pax, stopIds });
    totalCents = res.body.ok ? (q(res).vehicles.find((v) => v.id === vehicleId)?.totalCents ?? 0) : 0;
  }
  return {
    id: `item-${++itemCount}`,
    date,
    totalCents,
    spec: { kind: "transfer", origin: from, destination: to, vehicleId, stopIds, pax, pickupTime: time, pricing: "fixed", ...r.spec },
  };
}

/** POST /api/v1/client/trip-request as `as`, from a fresh network address. */
function send(request: APIRequestContext, as: Person | null, items: unknown[], extra: Record<string, unknown> = {}): Promise<Reply> {
  return call(
    request,
    "POST",
    "/api/v1/client/trip-request",
    as,
    { items, mode: "full_100", name: as?.name ?? "Nobody Here", phone: "+1 555 123 4567", notes: "", lang: "en", ...extra },
    net(),
  );
}

async function bookingByRef(ref: string) {
  const { data, error } = await db.from("bookings").select("*").eq("booking_ref", ref).single();
  if (error) throw new Error(`booking ${ref}: ${error.message}`);
  return data as Record<string, unknown> & { id: string; trip_id: string; booking_ref: string };
}

async function tripByToken(token: string) {
  const { data, error } = await db.from("trips").select("*").eq("access_token", token).single();
  if (error) throw new Error(`trip: ${error.message}`);
  return data as Record<string, unknown> & { id: string };
}

type Booked = { reply: Reply; refs: string[]; token: string; rows: Awaited<ReturnType<typeof bookingByRef>>[] };

/** A successful trip request (fails the test when the server refuses). */
async function book(request: APIRequestContext, as: Person, rides: (Ride | Item)[] = [{}], extra: Record<string, unknown> = {}): Promise<Booked> {
  const items: Item[] = [];
  for (const r of rides) items.push("spec" in r && "id" in r ? (r as Item) : await rideItem(request, r as Ride));
  const reply = await send(request, as, items, extra);
  accepted(reply);
  const refs = reply.body.refs as string[];
  return { reply, refs, token: reply.body.tripToken as string, rows: await Promise.all(refs.map(bookingByRef)) };
}

const money = (v: unknown) => Number(v);
const sameTime = (a: unknown, b: string) => expect(new Date(String(a)).toISOString()).toBe(new Date(b).toISOString());

/** A promo code straight in the database (the team's /admin/promos does the same insert). */
async function promo(suffix: string, row: Record<string, unknown>): Promise<string> {
  const code = `TSW${RUN}${suffix}`.toUpperCase().slice(0, 30);
  const { error } = await db.from("promo_codes").insert({ code, discount_type: "percent", value: 10, applies_to: "rides", ...row });
  if (error) throw new Error(`promo ${code}: ${error.message}`);
  return code;
}

function checkPromo(request: APIRequestContext, code: string, items: Item[], as: Person | null = null, extra: Record<string, unknown> = {}, headers = net()) {
  return call(request, "POST", "/api/v1/client/promo", as, { code, items, ...extra }, headers);
}

// Shared bookings, made the first time a test needs them.
const annaTrip = once(async (request) => book(request, await who("anna", "Anna Sweeper")));
const brunoTrip = once(async (request) => book(request, await who("bruno", "Bruno Other")));
const doraTrip = once(async (request) =>
  book(request, await who("dora", "Dora Signs"), [{ spec: { signText: "The Smith Family", bags: 2, carryOns: 1 } }]),
);
const elenaTrip = once(async (request) => book(request, await who("elena", "Elena Viajera"), [{}], { lang: "es" }));
const tourList = once(async (request) => {
  const r = await call(request, "GET", `/api/v1/client/tours?date=${GREEN}&pax=2`);
  accepted(r);
  return r.body.tours as { id: string; totalCents: number; totalWithUpgradeCents: number; perPersonCents: number }[];
});
const elenaTour = once(async (request) => {
  const tour = (await tourList(request))[0];
  const item: Item = {
    id: `item-${++itemCount}`,
    date: GREEN,
    totalCents: tour.totalCents,
    spec: { kind: "day_tour", tourId: tour.id, upgrade: false, pax: 2, pickupPlace: "Hotel Lomas del Volcán" },
  };
  return { tour, booked: await book(request, await who("elena", "Elena Viajera"), [item], { lang: "es" }) };
});
const ratingDriver = once(async () =>
  approvedDriver(mail("driver"), "Rafael Sweep", { plate: `TS${Math.floor(Math.random() * 1e5)}`, vehicle_class: "sedan" }),
);
const ritaTrip = once(async (request) => book(request, await who("rita", "Rita Rater")));
const ritaCompleted = once(async (request) => {
  const t = await ritaTrip(request);
  const d = await ratingDriver(request);
  const { error } = await db
    .from("bookings")
    .update({ status: "completed", assigned_driver_id: d.id, assigned_vehicle_id: d.vehicleId })
    .eq("id", t.rows[0].id);
  if (error) throw new Error(`complete: ${error.message}`);
  return { ...t, driver: d };
});

test.afterAll(async () => {
  // Nothing of ours may stay open (trip.spec.ts expects to be the only job on its driver's board).
  const { data: trips } = await db.from("trips").select("id").like("guest_email", `${PREFIX}%`);
  const ids = (trips ?? []).map((t) => t.id as string);
  for (let i = 0; i < ids.length; i += 100) {
    await db
      .from("bookings")
      .update({ status: "cancelled" })
      .in("trip_id", ids.slice(i, i + 100))
      .in("status", ["pending_payment", "pending_bids", "confirmed", "in_progress"]);
  }
  await db.from("promo_codes").update({ active: false }).like("code", "TSW%");
});

// ---------------------------------------------------------------------------------------------
// Q. Quotes (POST /api/v1/client/quote, public)
// ---------------------------------------------------------------------------------------------

test.describe("Q. quotes", () => {
  test("Q1. SJO → Puerto Jiménez, 1 traveller, green season: every class at its pinned price, no boat combo", async ({ request }) => {
    const r = await quote(request);
    accepted(r);
    expect(q(r).vehicles.map((v) => v.id)).toEqual(["economy", "sedan", "suv", "4x4", "van"]);
    expect(totals(r)).toEqual(PJ);
    for (const v of q(r).vehicles) expect(v.nightCents).toBe(0);
    expect(q(r).night).toEqual({ percent: 20, startHour: 22, endHour: 4, applies: false });
    expect(q(r).cashFeeBps).toBe(1000);
  });

  // Q2 and Q3 expected +15% ($573.85) and +25% ($623.75) until migration 0077 set every season
  // to ×1.00 (Jorge, 2026-12-30: no season surcharge). The rule with a surcharge set is still
  // covered by `npm run test:pinned` and `npm run test:night`.
  test("Q2. high season (February) costs the same as any date: Sedan $499", async ({ request }) => {
    const r = await quote(request, { date: HIGH });
    accepted(r);
    expect(totals(r)).toEqual(PJ);
    expect(q(r).season.percent).toBe(0);
  });

  test("Q3. Christmas peak costs the same as any date: Sedan $499", async ({ request }) => {
    const r = await quote(request, { date: PEAK });
    accepted(r);
    expect(totals(r)).toEqual(PJ);
    expect(q(r).season.percent).toBe(0);
  });

  test("Q4. SJO → Manuel Antonio by the formula: $182 / $202 / $243 / $263 / $273", async ({ request }) => {
    const r = await quote(request, { to: "hub:ManuelAntonio" });
    accepted(r);
    expect(totals(r)).toEqual({ economy: 18200, sedan: 20200, suv: 24300, "4x4": 26300, van: 27300 });
  });

  test("Q5. Liberia pickups cost the Guanacaste area factor: LIR → SJO $295 but SJO → LIR $268", async ({ request }) => {
    const there = await quote(request, { to: "hub:LIR" });
    const back = await quote(request, { from: "hub:LIR", to: "hub:SJO" });
    const tama = await quote(request, { from: "hub:LIR", to: "hub:Tamarindo" });
    accepted(there);
    accepted(back);
    accepted(tama);
    expect(totals(there).sedan).toBe(26800);
    expect(totals(back).sedan).toBe(29500);
    // $118 since the minimum fare is $60 (migration 0077): $30 + 69 km + 1 h 30 = $107.10, × 1.10.
    // It was $132 while the $120 minimum applied.
    expect(totals(tama).sedan).toBe(11800);
  });

  test("Q6. Sierpe → Drake Bay offers the 4x4 + boat combo at exactly the 4x4 price + $75", async ({ request }) => {
    const r = await quote(request, { from: "hub:Sierpe", to: "hub:DrakeBay" });
    accepted(r);
    const t = totals(r);
    // $90 / $165 since the minimum fare is $60 (migration 0077); $179 / $254 with the $120 minimum.
    expect(t["4x4"]).toBe(9000);
    expect(t.sierpe_combo).toBe(16500);
    expect(t.sierpe_combo - t["4x4"]).toBe(7500);
  });

  test("Q7. 3 travellers still get the sedans; 4 travellers never see a 3-seat car", async ({ request }) => {
    const three = await quote(request, { pax: 3 });
    const four = await quote(request, { pax: 4 });
    accepted(three);
    accepted(four);
    expect(q(three).vehicles.map((v) => v.id)).toEqual(["economy", "sedan", "suv", "4x4", "van"]);
    expect(q(four).vehicles.map((v) => v.id)).toEqual(["suv", "4x4", "van"]);
    for (const v of q(four).vehicles) expect(v.maxPax).toBeGreaterThanOrEqual(4);
    // The price is per vehicle, not per person: 4 travellers pay the same as 1.
    expect(totals(four).suv).toBe(PJ.suv);
  });

  test("Q8. 5 and 10 travellers: only the van, at the same price", async ({ request }) => {
    for (const pax of [5, 10]) {
      const r = await quote(request, { pax });
      accepted(r);
      expect(q(r).vehicles.map((v) => v.id)).toEqual(["van"]);
      expect(totals(r).van).toBe(PJ.van);
    }
  });

  test("Q9. 0, 11 or 2.5 travellers are refused with a clear message", async ({ request }) => {
    for (const pax of [0, 11, 2.5, -1]) refused(await quote(request, { pax }), /Choose 1 to 10 travellers/);
    refused(await quote(request, { pax: "lots" }), /Choose 1 to 10 travellers/);
  });

  test("Q10. a 10:00 PM pickup costs 20% more on the ride: Sedan $598.80 (+$99.80)", async ({ request }) => {
    const r = await quote(request, { time: "22:00" });
    accepted(r);
    const sedan = q(r).vehicles.find((v) => v.id === "sedan")!;
    expect(sedan.totalCents).toBe(59880);
    expect(sedan.nightCents).toBe(9980);
    expect(q(r).night.applies).toBe(true);
    for (const v of q(r).vehicles) expect(v.totalCents).toBe(PJ[v.id] + v.nightCents);
  });

  test("Q11. 9:45 PM is still daytime", async ({ request }) => {
    const r = await quote(request, { time: "21:45" });
    accepted(r);
    expect(totals(r)).toEqual(PJ);
    expect(q(r).night.applies).toBe(false);
  });

  test("Q12. 3:45 AM is night, 4:00 AM is daytime again", async ({ request }) => {
    const late = await quote(request, { time: "03:45" });
    const four = await quote(request, { time: "04:00" });
    accepted(late);
    accepted(four);
    expect(totals(late).sedan).toBe(59880);
    expect(totals(four).sedan).toBe(49900);
  });

  test("Q13. midnight pickups are night pickups", async ({ request }) => {
    const r = await quote(request, { time: "00:00" });
    accepted(r);
    expect(totals(r).sedan).toBe(59880);
  });

  test("Q14. a pickup time off the quarter hour or past 23:45 is refused", async ({ request }) => {
    for (const time of ["21:59", "24:00", "9am", "22:00:00"]) refused(await quote(request, { time }), /Pick a pickup time/);
  });

  test("Q15. yesterday is refused; today can be quoted", async ({ request }) => {
    refused(await quote(request, { date: dayFromNow(-1) }), /from today onwards/);
    accepted(await quote(request, { date: dayFromNow(0) }));
  });

  test("Q16. far-future green-season dates price like any green date", async ({ request }) => {
    const r = await quote(request, { date: FAR });
    accepted(r);
    expect(totals(r)).toEqual(PJ);
  });

  test("Q17. a date that doesn't exist (31 February) is refused, not priced", async ({ request }) => {
    refused(await quote(request, { date: "2027-02-31" }));
    refused(await quote(request, { date: "2027-13-01" }));
  });

  test("Q18. unknown places are refused with a readable message", async ({ request }) => {
    refused(await quote(request, { from: "hub:Atlantis" }), /isn't valid/);
    refused(await quote(request, { to: "" }), /isn't valid/);
    // A Google place id while address search is off (no Maps key in tests).
    refused(await quote(request, { to: "ChIJN1t_tDeuEmsRUsoyG83frY4" }), /Address search isn't switched on|map service/);
  });

  test("Q19. pickup and drop-off in the same town is refused", async ({ request }) => {
    refused(await quote(request, { to: "hub:SJO" }), /Pick a different drop-off/);
  });

  test("Q20. a catalog stop (Tárcoles, $15) is added to every car that stops, never to the Economy", async ({ request }) => {
    const r = await quote(request, { to: "hub:ManuelAntonio", stopIds: ["tarcoles"] });
    accepted(r);
    const ids = q(r).stops.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["tarcoles", "carara"]));
    expect(ids).not.toContain("poas");
    expect(ids).not.toContain("sloth");
    expect(q(r).stops.find((s) => s.id === "tarcoles")!.cents).toBe(1500);
    expect(totals(r)).toEqual({ economy: 18200, sedan: 21700, suv: 25800, "4x4": 27800, van: 28800 });
  });

  test("Q21. a stop that isn't on the route is ignored, not charged", async ({ request }) => {
    const r = await quote(request, { to: "hub:ManuelAntonio", stopIds: ["poas", "no-such-stop"] });
    accepted(r);
    expect(totals(r).sedan).toBe(20200);
  });

  test("Q22. more than 3 own stops: the quote says why and the prices leave them out", async ({ request }) => {
    const stops = [1, 2, 3, 4].map((i) => ({ id: `ChIJsweepStop000${i}`, label: `Stop ${i}`, minutes: 30 }));
    const r = await quote(request, { customStops: stops });
    accepted(r);
    expect(q(r).custom.error).toMatch(/up to 3 stops of your own/);
    expect(q(r).custom.askUs).toBe(true);
    expect(q(r).custom.stops).toEqual([]);
    expect(totals(r)).toEqual(PJ);
  });

  test("Q23. an own stop with a made-up length of stay is refused as invalid", async ({ request }) => {
    refused(await quote(request, { customStops: [{ id: "ChIJsweepStop0001", label: "Waterfall", minutes: 45 }] }), /stops isn't valid/);
    // Not a list at all: the route reads it as "no own stops" (the app always sends a list).
    accepted(await quote(request, { customStops: "waterfall" }));
  });

  test("Q24. one own stop while address search is off: still a price, the stop is explained, not charged", async ({ request }) => {
    const r = await quote(request, { customStops: [{ id: "ChIJsweepStop0001", label: "Waterfall", minutes: 60 }] });
    accepted(r);
    expect(q(r).custom.error).toBeTruthy();
    expect(q(r).custom.stops).toEqual([]);
    expect(totals(r)).toEqual(PJ);
  });

  test("Q25. Spanish quotes: same ids and prices, Spanish names", async ({ request }) => {
    const en = await quote(request);
    const es = await quote(request, { lang: "es" });
    accepted(es);
    expect(totals(es)).toEqual(totals(en));
    expect(q(es).vehicles.find((v) => v.id === "sedan")!.name).toBe("Sedán Estándar");
    expect(q(en).vehicles.find((v) => v.id === "sedan")!.name).toBe("Standard Sedan");
  });

  test("Q26. a Spanish quote's error comes back in Spanish", async ({ request }) => {
    const r = await quote(request, { date: dayFromNow(-1), lang: "es" });
    refused(r);
    expect(String(r.body.error)).not.toBe("Pick a travel date from today onwards.");
  });

  test("Q27. garbage bodies get a 400, never a 500", async ({ request }) => {
    for (const data of ["not json", [1, 2, 3], null, { from: 42, to: { x: 1 }, date: [], pax: {} }]) {
      const res = await request.fetch("/api/v1/client/quote", { method: "POST", data: data as never });
      expect(res.status(), JSON.stringify(data)).toBe(400);
    }
  });

  test("Q28. 'from $X per person' shares the car by its seats (max 7) and rounds up", async ({ request }) => {
    const r = await quote(request);
    accepted(r);
    const pp = Object.fromEntries(q(r).vehicles.map((v) => [v.id, v.perPersonCents]));
    expect(pp.sedan).toBe(16700); // $499 / 3
    expect(pp.suv).toBe(13800); // $549 / 4
    expect(pp.van).toBe(8700); // $605 / 7, not / 10
  });

  test("Q29. day tours: a price for each tour, the upgrade never cheaper; bad dates and groups refused", async ({ request }) => {
    const tours = await tourList(request);
    expect(tours.length).toBeGreaterThan(0);
    for (const t of tours) {
      expect(t.totalCents).toBeGreaterThan(0);
      expect(t.totalWithUpgradeCents).toBeGreaterThanOrEqual(t.totalCents);
      expect(Number.isInteger(t.totalCents)).toBe(true);
    }
    refused(await call(request, "GET", `/api/v1/client/tours?date=${dayFromNow(-1)}&pax=2`), /from today onwards/);
    refused(await call(request, "GET", `/api/v1/client/tours?date=${GREEN}&pax=0`), /Choose 1 to 10/);
    refused(await call(request, "GET", `/api/v1/client/tours?date=${GREEN}&pax=11`), /Choose 1 to 10/);
  });
});

// ---------------------------------------------------------------------------------------------
// T. Trip requests (POST /api/v1/client/trip-request)
// ---------------------------------------------------------------------------------------------

test.describe("T. trip requests", () => {
  test("T1. a valid ride is saved at exactly the quoted price, the money splits 80/20, awaiting payment", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const t = await annaTrip(request);
    const b = t.rows[0];
    expect(t.refs).toHaveLength(1);
    expect(t.refs[0]).toMatch(/^CRPT-\d+$/);
    expect(t.token).toMatch(TOKEN);
    expect(t.reply.body.cardCheckout).toBe(false);
    expect(t.reply.body.checkoutUrl).toBeUndefined();
    expect(money(b.total_price)).toBe(499);
    expect(money(b.driver_payout)).toBe(399.2);
    expect(money(b.platform_fee)).toBe(99.8);
    expect(money(b.night_premium)).toBe(0);
    expect(money(b.cash_fee)).toBe(0);
    expect(money(b.promo_discount)).toBe(0);
    expect(b.status).toBe("pending_payment");
    expect(b.payment_mode).toBe("full_100");
    expect(b.pricing_mode).toBe("fixed");
    expect(b.service_type).toBe("transfer");
    expect(b.vehicle_class).toBe("sedan");
    expect(b.passenger_count).toBe(1);
    sameTime(b.scheduled_at, `${GREEN}T09:00:00-06:00`);
    const trip = await tripByToken(t.token);
    expect(trip.guest_email).toBe(anna.email);
    expect(trip.guest_name).toBe("Anna Sweeper");
    expect(trip.language).toBe("en");
  });

  test("T2. the trip is always booked under the signed-in email, whatever the body says", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const intruder = mail("intruder");
    const t = await book(request, anna, [{}], { email: intruder });
    expect((await tripByToken(t.token)).guest_email).toBe(anna.email);
    expect(await tripsOf(intruder)).toHaveLength(0);
  });

  test("T3. a tampered price is refused with the real one, and nothing is saved", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    await annaTrip(request);
    const before = (await tripsOf(anna.email)).length;
    const item = await rideItem(request, { totalCents: 100 });
    const r = await send(request, anna, [item]);
    refused(r, /prices have changed/);
    expect(r.body.repriced).toEqual({ [item.id]: 49900 });
    expect((await tripsOf(anna.email)).length).toBe(before);
  });

  test("T4. a night pickup is saved with its premium, and the driver's share rises with it", async ({ request }) => {
    const carl = await who("carl", "Carl Nightowl");
    const t = await book(request, carl, [{ time: "23:00" }]);
    const b = t.rows[0];
    expect(money(b.total_price)).toBe(598.8);
    expect(money(b.night_premium)).toBe(99.8);
    expect(money(b.driver_payout)).toBe(479.04);
    expect(money(b.platform_fee)).toBe(119.76);
    sameTime(b.scheduled_at, `${GREEN}T23:00:00-06:00`);
  });

  test("T5. paying the driver in cash adds the 10% booking fee", async ({ request }) => {
    const carl = await who("carl", "Carl Nightowl");
    const t = await book(request, carl, [{}], { mode: "cash_driver", cashFeeBps: 1000 });
    const b = t.rows[0];
    expect(b.payment_mode).toBe("cash_driver");
    expect(money(b.cash_fee)).toBe(49.9);
    expect(money(b.total_price)).toBe(499);
    expect(money(b.driver_payout)).toBe(399.2);
  });

  test("T6. a cash request showing an old fee is refused with the live one", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request)], { mode: "cash_driver", cashFeeBps: 500 }), /cash booking fee is now 10%/);
    refused(await send(request, anna, [await rideItem(request)], { mode: "cash_driver" }), /cash booking fee is now 10%/);
  });

  test("T7. a missing or overlong name is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const item = await rideItem(request);
    refused(await send(request, anna, [item], { name: "   " }), /Please add your full name/);
    refused(await send(request, anna, [item], { name: "A".repeat(81) }), /Please add your full name/);
  });

  test("T8. a phone number without enough digits is refused; no phone at all is fine", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const item = await rideItem(request);
    refused(await send(request, anna, [item], { phone: "12345" }), /mobile number with country code/);
    // The phone is optional since 2026-12-31 (Jorge: email or phone is fine); it used to be refused.
    const none = await book(request, await who("nophone", "Nora Nophone"), [{}], { phone: "" });
    expect((await tripByToken(none.token)).guest_phone ?? "").toBe("");
  });

  test("T9. an empty trip is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, []), /Your trip is empty/);
    refused(await send(request, anna, "everything" as unknown as unknown[]), /Your trip is empty/);
  });

  test("T10. more than 10 items in one request are refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const item = await rideItem(request);
    const items = Array.from({ length: 11 }, (_, i) => ({ ...item, id: `many-${i}` }));
    refused(await send(request, anna, items), /Up to 10 items per request/);
  });

  test("T11. a malformed item is refused with 'added on an older version'", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const good = await rideItem(request);
    for (const spec of [{ kind: "spaceship" }, null, { ...good.spec, pax: 0 }, { ...good.spec, origin: "Atlantis" }, { ...good.spec, pickupTime: "21:59" }]) {
      refused(await send(request, anna, [{ ...good, spec }]), /older version of the site/);
    }
  });

  test("T12. retired multi-day trips and 'name your price' offers are refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const good = await rideItem(request);
    refused(await send(request, anna, [{ ...good, spec: { kind: "expedition", id: "md1" } }]), /Multi-day trips are no longer offered/);
    refused(await send(request, anna, [{ ...good, spec: { ...good.spec, pricing: "bid", offerCents: 10000 } }]), /fixed price shown/);
  });

  test("T13. a date in the past is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request, { date: dayFromNow(-1), totalCents: 49900 })]), /dates is in the past/);
  });

  test("T14. a date that doesn't exist is refused with a date message (no half-saved trip)", async ({ request }) => {
    const fay = await who("fay", "Fay February");
    const r = await send(request, fay, [await rideItem(request, { date: "2027-02-31", totalCents: 49900 })]);
    refused(r, /date/i);
    // Nothing half-saved: no trip without bookings for this email.
    expect(await tripsOf(fay.email)).toHaveLength(0);
  });

  test("T15. more travellers than the car seats is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request, { pax: 4, totalCents: 49900 })]), /seats up to 3/);
    refused(await send(request, anna, [await rideItem(request, { vehicleId: "van", pax: 11, totalCents: 60500 })]), /seats up to 10/);
  });

  test("T16. an unknown vehicle, or the boat combo away from Osa, is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request, { vehicleId: "limo", totalCents: 49900 })]), /no longer offered/);
    refused(await send(request, anna, [await rideItem(request, { vehicleId: "sierpe_combo", totalCents: 66000 })]), /isn't available on this route/);
  });

  test("T17. the Economy (direct ride, Spanish-speaking driver) refuses stops and an English-driver request", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const stop = await rideItem(request, { to: "ManuelAntonio", vehicleId: "economy", stopIds: ["tarcoles"], totalCents: 18200 });
    refused(await send(request, anna, [stop]), /direct ride without stops/);
    const prefs = { language: "english", wifi: false, stroller: false, pets: false, childSeats: 0 };
    refused(await send(request, anna, [await rideItem(request, { vehicleId: "economy", spec: { prefs } })]), /Spanish-speaking driver/);
  });

  test("T18. a stop that isn't on the route is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request, { to: "ManuelAntonio", stopIds: ["poas"], totalCents: 20200 })]), /stops is no longer offered/);
  });

  test("T19. pickup and drop-off in the same town is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request, { to: "SJO", totalCents: 12000 })]), /same place/);
  });

  test("T20. a catalog stop, suitcases and carry-ons are saved for the driver", async ({ request }) => {
    const carl = await who("carl", "Carl Nightowl");
    const t = await book(request, carl, [{ to: "ManuelAntonio", stopIds: ["tarcoles"], spec: { bags: 3, carryOns: 2 } }]);
    const b = t.rows[0];
    expect(money(b.total_price)).toBe(217);
    expect(b.sightseeing_stops).toEqual([{ id: "tarcoles", price: 15 }]);
    expect(b.luggage_count).toBe(3);
    expect(b.carry_on_count).toBe(2);
  });

  test("T21. 21 suitcases or a negative carry-on count is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request, { spec: { bags: 21 } })]), /older version/);
    refused(await send(request, anna, [await rideItem(request, { spec: { carryOns: -1 } })]), /older version/);
  });

  test("T22. the traveller's own sign text is saved with the booking", async ({ request }) => {
    const t = await doraTrip(request);
    expect(t.rows[0].sign_text).toBe("The Smith Family");
    expect(t.rows[0].sign_hide_name).toBe(false);
    expect(t.rows[0].luggage_count).toBe(2);
    expect(t.rows[0].carry_on_count).toBe(1);
  });

  test("T23. a sign with a phone number, or longer than 40 characters, is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request, { spec: { signText: "Call 8888 1234" } })]), /off the name sign/);
    refused(await send(request, anna, [await rideItem(request, { spec: { signText: "x".repeat(41) } })]), /up to 40 characters/);
  });

  test("T24. a message for the driver with an email address is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    refused(await send(request, anna, [await rideItem(request, { spec: { driverNotes: "write me at anna@mail.com" } })]), /message for your driver/);
  });

  test("T25. notes with a phone number are saved with the number hidden, and flagged for the team", async ({ request }) => {
    const dora = await who("dora", "Dora Signs");
    await doraTrip(request);
    const t = await book(request, dora, [{ spec: { notes: "Flight AA123, hotel www.myhotel.com" } }], {
      notes: "Call me on +1 555 987 6543 when you land",
    });
    const b = t.rows[0];
    expect(String(b.client_notes)).toContain("[hidden]");
    expect(String(b.client_notes)).not.toMatch(/987/);
    expect(String(b.flight_or_hotel_notes)).toContain("[hidden]");
    expect(String(b.flight_or_hotel_notes)).not.toContain("myhotel");
    const { data: flags } = await db.from("contact_flags").select("field, original").eq("booking_id", b.id);
    expect((flags ?? []).map((f) => f.field).sort()).toEqual(["client_notes", "flight_or_hotel_notes"]);
    expect((flags ?? []).find((f) => f.field === "client_notes")!.original).toContain("555 987 6543");
  });

  test("T26. 'no suggestions after my trip' puts the email on the opt-out list", async ({ request }) => {
    const dora = await who("dora", "Dora Signs");
    await doraTrip(request);
    await book(request, dora, [{}], { noSuggestions: true });
    const { data } = await db.from("email_optouts").select("email, source").eq("email", dora.email);
    expect(data).toEqual([{ email: dora.email, source: "booking" }]);
  });

  test("T27. a Spanish request is saved in Spanish, and its errors come back in Spanish", async ({ request }) => {
    const t = await elenaTrip(request);
    expect((await tripByToken(t.token)).language).toBe("es");
    const elena = await who("elena", "Elena Viajera");
    refused(await send(request, elena, [await rideItem(request)], { name: "", lang: "es" }), /^Por favor, escriba su nombre completo\.$/);
    refused(await send(request, elena, [await rideItem(request, { pax: 4, totalCents: 49900 })], { lang: "es" }), /lleva hasta 3 pasajeros/);
  });

  test("T28. a day tour is booked at the tours list price, with the pickup hotel and the default 7:00 start", async ({ request }) => {
    const { tour, booked } = await elenaTour(request);
    const b = booked.rows[0];
    expect(b.service_type).toBe("day_tour");
    expect(b.catalog_item_id).toBe(tour.id);
    expect(Math.round(money(b.total_price) * 100)).toBe(tour.totalCents);
    expect(b.pickup_place).toBe("Hotel Lomas del Volcán");
    expect(b.passenger_count).toBe(2);
    sameTime(b.scheduled_at, `${GREEN}T07:00:00-06:00`);
    expect(money(b.driver_payout) + money(b.platform_fee)).toBeCloseTo(money(b.total_price), 2);
    expect(money(b.driver_payout)).toBeLessThan(money(b.total_price));
  });

  test("T29. a tour pickup place with a phone number is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const tour = (await tourList(request))[0];
    const item = { id: "tour-1", date: GREEN, totalCents: tour.totalCents, spec: { kind: "day_tour", tourId: tour.id, upgrade: false, pax: 2, pickupPlace: "Hotel Kioro, call 8888 8888" } };
    refused(await send(request, anna, [item]), /out of the pickup place/);
  });

  test("T30. two rides in one request share one trip and one private link", async ({ request }) => {
    const gus = await who("gus", "Gus Return");
    const t = await book(request, gus, [{}, { from: "PuertoJimenez", to: "SJO", date: "2027-06-22", time: "13:30" }]);
    expect(t.refs).toHaveLength(2);
    expect(new Set(t.refs).size).toBe(2);
    expect(t.rows[0].trip_id).toBe(t.rows[1].trip_id);
    expect(t.rows.map((b) => money(b.total_price))).toEqual([499, 499]);
  });

  test("T31. signed out, a trip request is refused with 401", async ({ request }) => {
    const r = await send(request, null, [await rideItem(request)]);
    expect(r.status).toBe(401);
    expect(r.body.error).toBe("Please sign in again.");
  });

  test("T32. the 4th request in an hour from one email is refused (request limit)", async ({ request }) => {
    const lena = await who("limit", "Lena Limit");
    for (let i = 0; i < 3; i++) await book(request, lena, [{ date: `2027-07-0${i + 1}` }]);
    const r = await send(request, lena, [await rideItem(request, { date: "2027-07-05" })]);
    refused(r, /several requests from you already/);
    expect(await tripsOf(lena.email)).toHaveLength(3);
  });

  test("T33. card payment isn't on in this build: pay-start says so", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const t = await annaTrip(request);
    refused(await call(request, "POST", "/api/v1/client/pay-start", anna, { trip: t.token }), /isn't switched on yet/);
    expect((await call(request, "POST", "/api/v1/client/pay-start", null, { trip: t.token })).status).toBe(401);
  });

  test("T34. the test checkout only pays the traveller's own trip", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const bruno = await who("bruno", "Bruno Other");
    const b = await brunoTrip(request);
    refused(await call(request, "POST", "/api/v1/client/pay-test", anna, { trip: b.token }));
    expect(money((await bookingByRef(b.refs[0])).amount_paid ?? 0)).toBe(0);
    const own = await call(request, "POST", "/api/v1/client/pay-test", bruno, { trip: b.token });
    if (b.reply.body.testCheckout === true) {
      accepted(own);
      expect(own.body.paidUsd).toBe(499);
      expect(money((await bookingByRef(b.refs[0])).amount_paid)).toBe(499);
    } else {
      refused(own);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// P. Promo codes (POST /api/v1/client/promo and the code on the trip request)
// ---------------------------------------------------------------------------------------------

test.describe("P. promo codes", () => {
  const ten = once(async () => promo("TEN", { value: 10, max_uses_per_email: 1 }));
  const fifteen = once(async () => promo("FIFTEEN", { value: 15 }));
  const pamBooked = once(async (request) =>
    book(request, await who("pam", "Pam Promo"), [{}], { promoCode: (await ten(request)).toLowerCase(), promoDiscountCents: 4990 }),
  );

  test("P1. a 10% code on a $499 ride: $49.90 off, typed in lower case", async ({ request }) => {
    const code = await ten(request);
    const item = await rideItem(request);
    const r = await checkPromo(request, code.toLowerCase(), [item]);
    accepted(r);
    expect(r.body.code).toBe(code);
    expect(r.body.discountCents).toBe(4990);
    expect(r.body.perItem).toEqual({ [item.id]: 4990 });
  });

  test("P2. booked with the code: the traveller pays $449.10, the $49.90 comes half from the driver, half from us", async ({ request }) => {
    const code = await ten(request);
    const pam = await who("pam", "Pam Promo");
    const t = await pamBooked(request);
    const b = t.rows[0];
    expect(money(b.total_price)).toBe(449.1);
    expect(money(b.promo_discount)).toBe(49.9);
    expect(b.promo_code).toBe(code);
    expect(money(b.driver_payout)).toBe(374.25);
    expect(money(b.platform_fee)).toBe(74.85);
    const { data } = await db.from("promo_redemptions").select("discount, driver_part, platform_part, email").eq("booking_id", b.id).single();
    expect(data).toEqual({ discount: 49.9, driver_part: 24.95, platform_part: 24.95, email: pam.email });
  });

  test("P3. once per email: the same traveller can't use the code again, another traveller can", async ({ request }) => {
    const code = await ten(request);
    const pam = await who("pam", "Pam Promo");
    await pamBooked(request);
    const item = await rideItem(request);
    refused(await checkPromo(request, code, [item], pam), /This code isn't valid/);
    // A body email can't dodge the per-email check for a signed-in traveller.
    refused(await checkPromo(request, code, [item], pam, { email: mail("someone-new") }), /This code isn't valid/);
    // And sending the trip with it is refused too.
    refused(await send(request, pam, [item], { promoCode: code, promoDiscountCents: 4990 }), /This code isn't valid/);
    const other = await who("percy", "Percy Promo");
    accepted(await checkPromo(request, code, [item], other));
  });

  test("P4. an odd discount splits with the driver's half rounded down: 15% = $74.85 → driver $37.42, us $37.43", async ({ request }) => {
    const code = await fifteen(request);
    const quinn = await who("quinn", "Quinn Fifteen");
    const t = await book(request, quinn, [{}], { promoCode: code, promoDiscountCents: 7485 });
    const b = t.rows[0];
    expect(money(b.total_price)).toBe(424.15);
    expect(money(b.driver_payout)).toBe(361.78);
    expect(money(b.platform_fee)).toBe(62.37);
    const { data } = await db.from("promo_redemptions").select("driver_part, platform_part").eq("booking_id", b.id).single();
    expect(data).toEqual({ driver_part: 37.42, platform_part: 37.43 });
  });

  test("P5. the discount the app showed is out of date: refused with the new amount, nothing saved", async ({ request }) => {
    const code = await fifteen(request);
    const anna = await who("anna", "Anna Sweeper");
    const before = (await tripsOf(anna.email)).length;
    const r = await send(request, anna, [await rideItem(request)], { promoCode: code, promoDiscountCents: 1234 });
    refused(r, /promo discount has changed/);
    expect(r.body.promoDiscountCents).toBe(7485);
    expect((await tripsOf(anna.email)).length).toBe(before);
  });

  test("P6. a fixed $25 code takes exactly $25 off", async ({ request }) => {
    const code = await promo("FIX25", { discount_type: "fixed", value: 25 });
    const r = await checkPromo(request, code, [await rideItem(request)]);
    accepted(r);
    expect(r.body.discountCents).toBe(2500);
  });

  test("P7. a 100% code is capped so we never pay to run the trip: $199.60 off, our share goes to $0, not below", async ({ request }) => {
    const code = await promo("ALL", { value: 100 });
    const check = await checkPromo(request, code, [await rideItem(request)]);
    accepted(check);
    expect(check.body.discountCents).toBe(19960);
    const zed = await who("zed", "Zed Free");
    const t = await book(request, zed, [{}], { promoCode: code, promoDiscountCents: 19960 });
    const b = t.rows[0];
    expect(money(b.total_price)).toBe(299.4);
    expect(money(b.platform_fee)).toBe(0);
    expect(money(b.driver_payout)).toBe(299.4);
  });

  test("P8. expired, not-yet-started and switched-off codes are all 'not valid', with no hint why", async ({ request }) => {
    const item = await rideItem(request);
    const expired = await promo("OLD", { valid_from: dayFromNow(-30), valid_to: dayFromNow(-1) });
    const later = await promo("SOON", { valid_from: dayFromNow(5) });
    const off = await promo("OFF", { active: false });
    for (const code of [expired, later, off]) refused(await checkPromo(request, code, [item]), /^This code isn't valid\.$/);
  });

  test("P9. an unknown code is 'not valid' (in Spanish too)", async ({ request }) => {
    const item = await rideItem(request);
    refused(await checkPromo(request, "NOSUCHCODE", [item]), /^This code isn't valid\.$/);
    refused(await checkPromo(request, "NOSUCHCODE", [item], null, { lang: "es" }), /^Este código no es válido\.$/);
    refused(await checkPromo(request, "a", [item]), /^This code isn't valid\.$/);
  });

  test("P10. a tours-only code on a ride, or a ride below the minimum order, is not valid", async ({ request }) => {
    const item = await rideItem(request);
    const tours = await promo("TOURS", { applies_to: "tours" });
    const big = await promo("BIG", { min_order: 1000 });
    refused(await checkPromo(request, tours, [item]), /This code isn't valid/);
    refused(await checkPromo(request, big, [item]), /This code isn't valid/);
  });

  test("P11. a code with one use left is gone once someone books with it", async ({ request }) => {
    const code = await promo("ONCE", { max_uses: 1 });
    const olga = await who("olga", "Olga Once");
    await book(request, olga, [{}], { promoCode: code, promoDiscountCents: 4990 });
    const other = await who("percy", "Percy Promo");
    refused(await checkPromo(request, code, [await rideItem(request)], other), /This code isn't valid/);
  });

  test("P12. after 10 wrong codes from one network, even guesses stop being checked", async ({ request }) => {
    const item = await rideItem(request);
    const headers = net();
    for (let i = 0; i < 10; i++) refused(await checkPromo(request, `WRONG${i}X`, [item], null, {}, headers), /This code isn't valid/);
    refused(await checkPromo(request, `WRONG99X`, [item], null, {}, headers), /Too many codes tried/);
  });
});

// ---------------------------------------------------------------------------------------------
// R. The trip page, the app's reads, name sign, rating and chat
// ---------------------------------------------------------------------------------------------

test.describe("R. trip page and the traveller app", () => {
  test("R1. the private trip page shows the booking and the price, never the driver's share", async ({ page, request }) => {
    const t = await annaTrip(request);
    const res = await page.goto(`/trip/${t.token}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByText(t.refs[0]).first()).toBeVisible();
    await expect(page.getByText(/Request received/).first()).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).toContain("$499.00");
    expect(text).not.toContain("399.20");
    expect(text).not.toContain("99.80");
    expect(text).not.toMatch(/\bundefined\b|\bNaN\b/);
  });

  test("R2. a Spanish trip's page is in Spanish; the flag button switches it to English", async ({ page, request }) => {
    const t = await elenaTrip(request);
    await page.goto(`/trip/${t.token}`);
    await expect(page.getByText(/Solicitud recibida/).first()).toBeVisible();
    await page.goto(`/trip/${t.token}?lang=en`);
    await expect(page.getByText(/Request received/).first()).toBeVisible();
  });

  test("R3. a wrong, short or upper-case trip link is a 404 with nothing from the trip", async ({ page, request }) => {
    const t = await annaTrip(request);
    const wrong = t.token.slice(0, -4) + (t.token.endsWith("aaaa") ? "bbbb" : "aaaa");
    for (const token of [wrong, t.token.slice(0, 20), t.token.toUpperCase(), `${t.token}0`]) {
      const res = await page.goto(`/trip/${token}`);
      expect(res?.status(), token).toBe(404);
      await expect(page.getByText(t.refs[0])).toHaveCount(0);
      await expect(page.getByText("Anna Sweeper")).toHaveCount(0);
    }
  });

  test("R4. the app's trip list has my trip: link code, price due, name sign", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const t = await annaTrip(request);
    const r = await call(request, "GET", "/api/v1/client/trips", anna);
    accepted(r);
    const trips = r.body.trips as { token: string; bookings: Record<string, unknown>[] }[];
    const mine = trips.find((x) => x.token === t.token);
    expect(mine, "Anna's trip in her list").toBeTruthy();
    const b = mine!.bookings[0];
    expect(b.ref).toBe(t.refs[0]);
    expect(b.status).toBe("pending_payment");
    expect(b.dueUsd).toBe(499);
    expect(b.driver).toBeNull();
    expect(b.car).toBeNull();
    expect(b.sign).toEqual({ text: null, hideName: false, shown: "Anna S.", editable: true });
    expect(JSON.stringify(r.body)).not.toMatch(/driver_payout|platform_fee|399\.2/);
  });

  test("R5. another traveller's list never shows my trips", async ({ request }) => {
    const t = await annaTrip(request);
    await brunoTrip(request);
    const bruno = await who("bruno", "Bruno Other");
    const r = await call(request, "GET", "/api/v1/client/trips", bruno);
    accepted(r);
    const text = JSON.stringify(r.body);
    expect(text).not.toContain(t.token);
    expect(text).not.toContain(t.refs[0]);
    expect((r.body.trips as unknown[]).length).toBe(1);
  });

  test("R6. a traveller with no trips gets an empty list; signed out gets 401", async ({ request }) => {
    const nobody = await who("nobody", "Nora Nothing");
    const r = await call(request, "GET", "/api/v1/client/trips", nobody);
    accepted(r);
    expect(r.body.trips).toEqual([]);
    expect((await call(request, "GET", "/api/v1/client/trips")).status).toBe(401);
  });

  test("R7. reading the database directly, a traveller sees no bookings, trips, payouts, codes or flags", async ({ request }) => {
    await annaTrip(request);
    const anna = await who("anna", "Anna Sweeper");
    for (const table of ["bookings", "trips", "promo_codes", "promo_redemptions", "contact_flags", "drivers", "driver_vehicles", "driver_reviews", "bids", "trip_chats"]) {
      const { data } = await anna.as.from(table).select("*").limit(5);
      expect(data ?? [], table).toEqual([]);
    }
  });

  test("R8. a traveller can't write a booking straight into the database, nor change its price", async ({ request }) => {
    const t = await annaTrip(request);
    const anna = await who("anna", "Anna Sweeper");
    const row = { ...t.rows[0] } as Record<string, unknown>;
    for (const k of ["id", "booking_ref", "created_at", "updated_at"]) delete row[k];
    const ins = await anna.as.from("bookings").insert({ ...row, total_price: 1, driver_payout: 1, platform_fee: 0 });
    expect(ins.error, "insert must be refused").not.toBeNull();
    const upd = await anna.as.from("bookings").update({ total_price: 1 }).eq("id", t.rows[0].id).select("id");
    expect(upd.data ?? []).toEqual([]);
    expect(money((await bookingByRef(t.refs[0])).total_price)).toBe(499);
  });

  test("R9. a traveller can't make themselves a team member", async () => {
    const anna = await who("anna", "Anna Sweeper");
    const r = await anna.as.from("profiles").update({ role: "admin" }).eq("id", anna.id);
    expect(r.error).not.toBeNull();
    const { data } = await db.from("profiles").select("role").eq("id", anna.id).single();
    expect(data!.role).toBe("client");
  });

  test("R10. the name sign can be changed before the driver sets off; the list shows it", async ({ request }) => {
    const dora = await who("dora", "Dora Signs");
    const t = await doraTrip(request);
    accepted(await call(request, "POST", "/api/v1/client/sign", dora, { token: t.token, booking_id: t.rows[0].id, sign_text: "  Welcome   Dora  " }));
    expect((await bookingByRef(t.refs[0])).sign_text).toBe("Welcome Dora");
    const list = await call(request, "GET", "/api/v1/client/trips", dora);
    const b = (list.body.trips as { token: string; bookings: { sign: unknown }[] }[]).find((x) => x.token === t.token)!.bookings[0];
    expect(b.sign).toEqual({ text: "Welcome Dora", hideName: false, shown: "Welcome Dora", editable: true });
  });

  test("R11. 'Don't show my name' wins over the text, and the sign shows our brand", async ({ request }) => {
    const dora = await who("dora", "Dora Signs");
    const t = await doraTrip(request);
    accepted(await call(request, "POST", "/api/v1/client/sign", dora, { token: t.token, booking_id: t.rows[0].id, sign_text: "Ignored", hide_name: true }));
    const b = await bookingByRef(t.refs[0]);
    expect(b.sign_text).toBeNull();
    expect(b.sign_hide_name).toBe(true);
    const list = await call(request, "GET", "/api/v1/client/trips", dora);
    const row = (list.body.trips as { token: string; bookings: { sign: { shown: string } }[] }[]).find((x) => x.token === t.token)!.bookings[0];
    expect(row.sign.shown).toBe("Costa Rica Private Transfers");
  });

  test("R12. sign changes with contact details, too long, or a wrong trip link are refused", async ({ request }) => {
    const dora = await who("dora", "Dora Signs");
    const t = await doraTrip(request);
    const other = await annaTrip(request);
    const id = t.rows[0].id;
    refused(await call(request, "POST", "/api/v1/client/sign", dora, { token: t.token, booking_id: id, sign_text: "dora@mail.com" }), /off the name sign/);
    refused(await call(request, "POST", "/api/v1/client/sign", dora, { token: t.token, booking_id: id, sign_text: "y".repeat(41) }), /up to 40/);
    refused(await call(request, "POST", "/api/v1/client/sign", dora, { token: other.token, booking_id: id, sign_text: "Hijack" }), /couldn't find that booking/);
    refused(await call(request, "POST", "/api/v1/client/sign", dora, { token: "abc", booking_id: id, sign_text: "Hijack" }), /isn't valid/);
    expect((await call(request, "POST", "/api/v1/client/sign", null, { token: t.token, booking_id: id, sign_text: "X" })).status).toBe(401);
  });

  test("R13. once the driver is on the way the sign is locked; tours have no sign", async ({ request }) => {
    const lou = await who("lou", "Lou Late");
    const locked = await book(request, lou, [{ date: "2027-06-16" }]);
    await db.from("bookings").update({ en_route_at: new Date().toISOString() }).eq("id", locked.rows[0].id);
    refused(
      await call(request, "POST", "/api/v1/client/sign", lou, { token: locked.token, booking_id: locked.rows[0].id, sign_text: "Too late" }),
      /already on the way/,
    );
    expect((await bookingByRef(locked.refs[0])).sign_text).toBeNull();
    const { booked } = await elenaTour(request);
    const elena = await who("elena", "Elena Viajera");
    refused(await call(request, "POST", "/api/v1/client/sign", elena, { token: booked.token, booking_id: booked.rows[0].id, sign_text: "Tour sign" }));
  });

  test("R14. the driver can't be rated before the trip is completed", async ({ request }) => {
    const rita = await who("rita", "Rita Rater");
    const t = await ritaTrip(request);
    refused(await call(request, "POST", "/api/v1/client/rate", rita, { token: t.token, booking_id: t.rows[0].id, stars: 5 }), /once the trip is completed/);
  });

  test("R15. ratings must be whole stars from 1 to 5, without contact details", async ({ request }) => {
    const rita = await who("rita", "Rita Rater");
    const t = await ritaCompleted(request);
    const body = { token: t.token, booking_id: t.rows[0].id };
    for (const stars of [0, 6, 4.5, "five", -1]) refused(await call(request, "POST", "/api/v1/client/rate", rita, { ...body, stars }), /Pick 1 to 5 stars/);
    refused(await call(request, "POST", "/api/v1/client/rate", rita, { ...body, stars: 5, comment: "Great! WhatsApp him: 8888 7777" }), /out of the review/);
  });

  test("R16. only the trip's own link can rate it", async ({ request }) => {
    const rita = await who("rita", "Rita Rater");
    const t = await ritaCompleted(request);
    const other = await annaTrip(request);
    refused(await call(request, "POST", "/api/v1/client/rate", rita, { token: other.token, booking_id: t.rows[0].id, stars: 1 }), /couldn't find that booking/);
    refused(await call(request, "POST", "/api/v1/client/rate", rita, { token: "deadbeef", booking_id: t.rows[0].id, stars: 1 }), /isn't valid/);
    expect((await call(request, "POST", "/api/v1/client/rate", null, { token: t.token, booking_id: t.rows[0].id, stars: 1 })).status).toBe(401);
    const { data } = await db.from("driver_reviews").select("id").eq("booking_id", t.rows[0].id);
    expect(data).toEqual([]);
  });

  test("R17. a completed trip is rated once; the driver's average and the app list follow", async ({ request }) => {
    const rita = await who("rita", "Rita Rater");
    const t = await ritaCompleted(request);
    const body = { token: t.token, booking_id: t.rows[0].id };
    accepted(await call(request, "POST", "/api/v1/client/rate", rita, { ...body, stars: 4, comment: "Careful driver, nice car." }));
    refused(await call(request, "POST", "/api/v1/client/rate", rita, { ...body, stars: 1 }), /already rated/);
    const { data: reviews } = await db.from("driver_reviews").select("stars, driver_id").eq("booking_id", t.rows[0].id);
    expect(reviews).toEqual([{ stars: 4, driver_id: t.driver.id }]);
    const { data: d } = await db.from("drivers").select("rating_avg, rating_count").eq("id", t.driver.id).single();
    expect(Number(d!.rating_avg)).toBe(4);
    // A review with a written comment counts twice (driver_reviews.weight, migration 0019).
    expect(d!.rating_count).toBe(2);
    const list = await call(request, "GET", "/api/v1/client/trips", rita);
    const b = (list.body.trips as { token: string; bookings: { myRating: number | null; status: string; driver: { firstName: string } | null }[] }[]).find((x) => x.token === t.token)!.bookings[0];
    expect(b.myRating).toBe(4);
    expect(b.status).toBe("completed");
    expect(b.driver?.firstName).toBe("Rafael");
  });

  test("R18. chat with my trip link works and hides a phone number I type", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const t = await annaTrip(request);
    const id = t.rows[0].id;
    const open = await call(request, "GET", `/api/v1/chat/${id}?trip=${t.token}&lang=en`, anna);
    accepted(open);
    expect(open.body.open).toBe(true);
    // Before the first message on a trip the traveller accepts the chat rules (once per trip).
    expect(open.body.rulesAccepted).toBe(false);
    const early = await call(request, "POST", `/api/v1/chat/${id}`, anna, { text: "Hi!", trip: t.token, lang: "en" });
    refused(early, /^Please accept the chat rules before your first message\.$/);
    expect(early.body.code).toBe("rules");
    refused(await call(request, "POST", `/api/v1/chat/${id}`, anna, { text: "Hola", trip: t.token, lang: "es" }), /^Por favor, acepte las reglas del chat antes de su primer mensaje\.$/);
    const agreed = await call(request, "POST", `/api/v1/chat/${id}/safety`, anna, { action: "accept_rules", trip: t.token, lang: "en" });
    accepted(agreed);
    expect(agreed.body.rulesAccepted).toBe(true);
    const sent = await call(request, "POST", `/api/v1/chat/${id}`, anna, { text: "Hi! My cell is +1 555 222 3333", trip: t.token, lang: "en" });
    accepted(sent);
    expect(String(sent.body.notice)).toMatch(/contact details are hidden/);
    const last = (sent.body.messages as { text: string; mine: boolean; party: string }[]).at(-1)!;
    expect(last.text).toContain("[hidden]");
    expect(last.text).not.toContain("222");
    expect(last.mine).toBe(true);
    expect(last.party).toBe("client");
  });

  test("R19. chat with another trip's link, no link, or signed out is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const t = await annaTrip(request);
    const b = await brunoTrip(request);
    const id = t.rows[0].id;
    refused(await call(request, "GET", `/api/v1/chat/${id}?trip=${b.token}&lang=en`, anna), /^Chat not found\.$/);
    refused(await call(request, "GET", `/api/v1/chat/${id}?trip=${b.token}&lang=es`, anna), /^No se encontró el chat\.$/);
    refused(await call(request, "POST", `/api/v1/chat/${id}`, anna, { text: "Hello", trip: b.token }), /Chat not found/);
    refused(await call(request, "GET", `/api/v1/chat/${id}?lang=en`, anna), /don't have access to this chat/);
    refused(await call(request, "GET", `/api/v1/chat/not-a-uuid?trip=${t.token}`, anna), /Chat not found/);
    expect((await call(request, "GET", `/api/v1/chat/${id}?trip=${t.token}`)).status).toBe(401);
  });

  test("R20. an empty or overlong chat message is refused", async ({ request }) => {
    const anna = await who("anna", "Anna Sweeper");
    const t = await annaTrip(request);
    const id = t.rows[0].id;
    refused(await call(request, "POST", `/api/v1/chat/${id}`, anna, { text: "   ", trip: t.token }), /Write a message first/);
    refused(await call(request, "POST", `/api/v1/chat/${id}`, anna, { text: "x".repeat(2001), trip: t.token }), /up to 2000 characters/);
  });

  test("R21. a cancelled booking's chat is read-only", async ({ request }) => {
    const rita = await who("rita", "Rita Rater");
    await ritaTrip(request);
    const t = await book(request, rita, [{ date: "2027-06-20" }]);
    await db.from("bookings").update({ status: "cancelled" }).eq("id", t.rows[0].id);
    const r = await call(request, "GET", `/api/v1/chat/${t.rows[0].id}?trip=${t.token}&lang=en`, rita);
    accepted(r);
    expect(r.body.open).toBe(false);
    expect(String(r.body.closedNote)).toMatch(/cancelled/);
    refused(await call(request, "POST", `/api/v1/chat/${t.rows[0].id}`, rita, { text: "Hello?", trip: t.token }), /cancelled/);
  });

  test("R22. sign-in codes: a bad email is refused in the app's language", async ({ request }) => {
    refused(await call(request, "POST", "/api/v1/auth/send-code", null, { email: "not-an-email", purpose: "trips" }, net()), /^Enter your email address\.$/);
    refused(await call(request, "POST", "/api/v1/auth/send-code", null, { email: "", purpose: "trips", lang: "es" }, net()), /^Escriba su correo electrónico\.$/);
    refused(await call(request, "POST", "/api/v1/auth/send-code", null, { email: mail("code"), purpose: "login" }, net()), /Something went wrong/);
  });

  test("R23. 'find my trips' for an email without trips: a neutral answer, and no account is made", async ({ request }) => {
    const stranger = mail("stranger");
    const r = await call(request, "POST", "/api/v1/auth/send-code", null, { email: stranger, purpose: "trips" }, net());
    accepted(r);
    expect(r.body.neutral).toBe(true);
    expect(r.body.message).toBe("If this email has trips with us, we've sent it a 6-digit code.");
    const es = await call(request, "POST", "/api/v1/auth/send-code", null, { email: mail("stranger-es"), purpose: "trips", lang: "es" }, net());
    accepted(es);
    expect(es.body.message).toBe("Si este correo tiene viajes con nosotros, le enviamos un código de 6 dígitos.");
    const { data } = await db.from("profiles").select("id").in("email", [stranger, mail("stranger-es")]);
    expect(data ?? []).toEqual([]);
  });

  test("R24. a traveller who signs in at /login lands on their trips, never on the driver application", async ({ browser, request }) => {
    const t = await annaTrip(request);
    // No page asked for: the same default as plain /login and the email link (/auth/landing).
    const page = await signIn(browser, (await who("anna", "Anna Sweeper")).email, "/auth/landing");
    await expect(page).toHaveURL(/\/account/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your trips");
    await expect(page.getByText(t.refs[0]).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Open trip page/ }).first()).toHaveAttribute("href", new RegExp(`/trip/${t.token}`));
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/Maneje con|Drive with|licencia|cédula/i);
    await page.context().close();
  });
});

// ---------------------------------------------------------------------------------------------
// W. Public website pages
// ---------------------------------------------------------------------------------------------

const PAGES: { path: string; es?: boolean; prices?: boolean }[] = [
  { path: "/", prices: true },
  { path: "/es", es: true, prices: true },
  { path: "/transfers", prices: true },
  { path: "/es/traslados", es: true, prices: true },
  { path: "/transfers/sjo-airport-to-manuel-antonio", prices: true },
  { path: "/es/traslados/sjo-airport-to-manuel-antonio", es: true, prices: true },
  { path: "/transfers/sjo-airport-to-puerto-jimenez", prices: true },
  { path: "/tours", prices: true },
  { path: "/es/tours", es: true, prices: true },
  { path: "/faq" },
  { path: "/es/preguntas-frecuentes", es: true },
  { path: "/how-it-works" },
  { path: "/airports" },
  { path: "/airports/sjo" },
  { path: "/destinations" },
  { path: "/about" },
  { path: "/es/nosotros", es: true },
  { path: "/our-drivers" },
  { path: "/cancellation" },
  { path: "/terms" },
  { path: "/privacy" },
];

test.describe("W. public pages", () => {
  PAGES.forEach(({ path, es, prices }, i) => {
    test(`W${i + 1}. ${path} loads with no broken text and no owner brands${prices ? ", with real prices" : ""}`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      const text = await page.locator("body").innerText();
      expect(text).not.toMatch(/\bundefined\b|\bNaN\b|\[object Object\]|\$0\.00\b|\bnull\b/);
      // Brand separation (CLAUDE.md, docs/PROJECT.md §10): the owner's other businesses are never named.
      expect(text).not.toMatch(/Travel Planner|Familia M[aá]gica|costaricatravelplanner/i);
      if (prices) {
        expect(text).toMatch(/\$\d/);
        // The empty "Your trip" panel shows $0 until something is added; that one is by design.
        const empty = await page.getByText(/Your trip is empty|Su viaje está vacío|Tu viaje está vacío/).count();
        if (!empty) expect(text).not.toMatch(/\$0(?![\d.,])/);
      }
      if (es) await expect(page.locator("html")).toHaveAttribute("lang", "es");
    });
  });

  test(`W${PAGES.length + 1}. an unknown route page or tour is a 404`, async ({ page }) => {
    expect((await page.goto("/transfers/sjo-airport-to-atlantis"))?.status()).toBe(404);
    expect((await page.goto("/es/traslados/sjo-airport-to-atlantis"))?.status()).toBe(404);
    expect((await page.goto("/tours/no-such-tour"))?.status()).toBe(404);
  });
});
