/**
 * Cases for busy-day pricing (src/lib/demandPricing.ts, priceSeasonForYmd() in
 * src/lib/catalogModel.ts, priceItem() in src/lib/tripRequest.ts).
 *
 *   npm run test:busy-day        (Node 22.15+; Node runs the TypeScript directly)
 *
 * The rule (Jorge, 2026-12-30): instead of calendar seasons, a date costs more when many rides
 * are already booked on it. Jorge sets how many rides a day the team can handle; from 70% full
 * a date costs +10%, from 90% full +20% (never above +30%); optionally a quiet date costs less
 * (never more than −15%). Switched off by default. The factor is used exactly where the season
 * multiplier is: ride + stops and day tours, then the night premium on top; ferries are not
 * marked up. Travellers see only the price; the day's ride count never leaves the server.
 * How the rides of a day are counted (Costa Rica days, which bookings count) is SQL and is
 * tested in `npm run test:db`.
 */
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";

// The app's files import each other without ".ts"; add it for Node.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const demand = await import("../src/lib/demandPricing.ts");
const pricing = await import("../src/lib/pricing.ts");
const { BUILT_IN_CATALOG, seasonForYmd, priceSeasonForYmd } = await import("../src/lib/catalogModel.ts");
const { parseSpec, priceItem } = await import("../src/lib/tripRequest.ts");
const { splitPayout } = await import("../src/lib/payout.ts");

let passed = 0;
const failures = [];
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};

const ON = { ...demand.DEMAND_SETTINGS_DEFAULT, enabled: true };

// --- 1. Defaults: off, capacity 10, +10% from 70%, +20% from 90%, no quiet-day discount.
check("defaults", demand.DEMAND_SETTINGS_DEFAULT, {
  enabled: false, dailyCapacity: 10, step1FillPct: 70, step1Bps: 1000, step2FillPct: 90, step2Bps: 2000, quietFillPct: 0, quietBps: 0,
});
check("limits", [demand.DEMAND_MAX_SURCHARGE_BPS, demand.DEMAND_MAX_DISCOUNT_BPS], [3000, 1500]);

// --- 2. Rides → factor, capacity 10.
for (const [rides, bps] of [[0, 10000], [1, 10000], [6, 10000], [7, 11000], [8, 11000], [9, 12000], [10, 12000], [11, 12000], [50, 12000]]) {
  check(`capacity 10, ${rides} rides`, demand.demandFactorBps(rides, ON), bps);
}
// Edges that are not whole rides: capacity 3 → 2 rides = 66.7% (no step), 3 = 100% (step 2).
check("capacity 3, 2 rides (66.7%) stays at the base price", demand.demandFactorBps(2, { ...ON, dailyCapacity: 3 }), 10000);
check("capacity 3, 3 rides", demand.demandFactorBps(3, { ...ON, dailyCapacity: 3 }), 12000);
// Capacity 20: exactly 70% = 14 rides, exactly 90% = 18.
check("capacity 20: 13 / 14 / 17 / 18 rides", [13, 14, 17, 18].map((n) => demand.demandFactorBps(n, { ...ON, dailyCapacity: 20 })), [10000, 11000, 11000, 12000]);
check("switched off: a full day costs the base price", demand.demandFactorBps(10, { ...ON, enabled: false }), 10000);
check("capacity 0: never a factor (nothing to divide by)", demand.demandFactorBps(5, { ...ON, dailyCapacity: 0 }), 10000);
check("negative capacity: never a factor", demand.demandFactorBps(5, { ...ON, dailyCapacity: -3 }), 10000);
check("a ride count that is not a number counts as 0", demand.demandFactorBps(Number.NaN, ON), 10000);
// The cap: whatever the settings say, never more than +30% and never less than −15%.
check("a step above +30% is capped at +30%", demand.demandFactorBps(10, { ...ON, step2Bps: 9000 }), 13000);
check("step 1 above the cap is capped too", demand.demandFactorBps(7, { ...ON, step1Bps: 5000 }), 13000);
check("a negative step is ignored", demand.demandFactorBps(7, { ...ON, step1Bps: -500 }), 10000);
// Quiet-day discount: below X% full → −Y%.
const QUIET = { ...ON, quietFillPct: 30, quietBps: 1000 };
check("quiet: 0 / 2 / 3 / 6 / 7 / 9 rides", [0, 2, 3, 6, 7, 9].map((n) => demand.demandFactorBps(n, QUIET)), [9000, 9000, 10000, 10000, 11000, 12000]);
check("quiet discount 0% = off", demand.demandFactorBps(0, { ...ON, quietFillPct: 30, quietBps: 0 }), 10000);
check("quiet below 0% full = off", demand.demandFactorBps(0, { ...ON, quietFillPct: 0, quietBps: 1000 }), 10000);
check("a discount above 15% is capped at −15%", demand.demandFactorBps(0, { ...ON, quietFillPct: 30, quietBps: 4000 }), 8500);
check("a quiet limit above step 1 never beats a busy step", demand.demandFactorBps(8, { ...ON, quietFillPct: 100, quietBps: 1000 }), 11000);

// --- 3. Settings read from the database row: missing columns and bad values fall back.
check("no row → defaults (off)", demand.readDemandSettings(null), demand.DEMAND_SETTINGS_DEFAULT);
check("before the migration (no columns) → defaults (off)", demand.readDemandSettings({ cash_fee_bps: 1000 }), demand.DEMAND_SETTINGS_DEFAULT);
check(
  "a full row is read",
  demand.readDemandSettings({ demand_enabled: true, demand_daily_capacity: 12, demand_step1_fill_pct: 60, demand_step1_bps: 500, demand_step2_fill_pct: 80, demand_step2_bps: 1500, demand_quiet_fill_pct: 20, demand_quiet_bps: 700 }),
  { enabled: true, dailyCapacity: 12, step1FillPct: 60, step1Bps: 500, step2FillPct: 80, step2Bps: 1500, quietFillPct: 20, quietBps: 700 },
);
check("only a real true switches it on", demand.readDemandSettings({ demand_enabled: "yes" }).enabled, false);
check("a surcharge above +30% in the row falls back to the default", demand.readDemandSettings({ demand_enabled: true, demand_step2_bps: 9000 }).step2Bps, 2000);
check("a discount above 15% in the row falls back to off", demand.readDemandSettings({ demand_enabled: true, demand_quiet_bps: 5000 }).quietBps, 0);

// --- 4. The calendar the catalog carries: multipliers only, only the dates that differ.
const FROM = "2099-06-01";
const TO = "2100-06-01";
const counts = [
  { day: "2099-06-10", rides: 7 },
  { day: "2099-06-11", rides: 9 },
  { day: "2099-06-12", rides: 3 },
  { day: "2099-05-30", rides: 10 }, // before the window: ignored
  { day: "2100-07-01", rides: 10 }, // after the window: ignored
];
const cal = demand.buildDemandCalendar(counts, ON, FROM, TO);
check("calendar: only the dates that differ, as multipliers", cal, { from: FROM, to: TO, baseBps: 10000, days: { "2099-06-10": 11000, "2099-06-11": 12000 } });
check("calendar carries no ride counts and no capacity", /rides|capacity|7|9,/.test(JSON.stringify(cal).replace(/2099-06-1\d|11000|12000|10000|2100-06-01|2099-06-01/g, "")), false);
check("switched off → no calendar", demand.buildDemandCalendar(counts, { ...ON, enabled: false }, FROM, TO), null);
check("capacity 0 → no calendar", demand.buildDemandCalendar(counts, { ...ON, dailyCapacity: 0 }, FROM, TO), null);
check("on, but no date differs → no calendar", demand.buildDemandCalendar([{ day: "2099-06-12", rides: 3 }], ON, FROM, TO), null);
const quietCal = demand.buildDemandCalendar(counts, QUIET, FROM, TO);
check("quiet discount: empty dates share one base, the others are listed", quietCal, {
  from: FROM, to: TO, baseBps: 9000, days: { "2099-06-10": 11000, "2099-06-11": 12000, "2099-06-12": 10000 },
});

const withCal = (c) => ({ ...BUILT_IN_CATALOG, demand: c });
const busy = withCal(cal);
check("built-in catalog has no calendar", BUILT_IN_CATALOG.demand, null);
check("multiplier: a busy date", demand.demandMultiplierBps("2099-06-10", busy), 11000);
check("multiplier: a full date", demand.demandMultiplierBps("2099-06-11", busy), 12000);
check("multiplier: any other date", demand.demandMultiplierBps("2099-06-12", busy), 10000);
check("multiplier: no calendar", demand.demandMultiplierBps("2099-06-10", BUILT_IN_CATALOG), 10000);
check("multiplier: quiet base inside the window", demand.demandMultiplierBps("2099-08-01", withCal(quietCal)), 9000);
check("multiplier: outside the window is always the base price", [demand.demandMultiplierBps("2099-05-31", withCal(quietCal)), demand.demandMultiplierBps("2100-06-02", withCal(quietCal))], [10000, 10000]);
check("multiplier: a calendar with a wild value is capped", demand.demandMultiplierBps("2099-06-10", withCal({ ...cal, days: { "2099-06-10": 99000 } })), 13000);
check("multiplier: a calendar with a broken value is ignored", demand.demandMultiplierBps("2099-06-10", withCal({ ...cal, days: { "2099-06-10": "x" } })), 10000);

// --- 5. Where it applies: exactly where the season multiplier does.
const DATE = "2099-06-10"; // +10%
const FULL = "2099-06-11"; // +20%
const CALM = "2099-06-12";
check("the season itself is unchanged (name and multiplier are what the admin set)", seasonForYmd(DATE, busy), seasonForYmd(DATE, BUILT_IN_CATALOG));
check("price season: busy date", priceSeasonForYmd(DATE, busy).multiplierBps, 11000);
check("price season: calm date", priceSeasonForYmd(CALM, busy).multiplierBps, 10000);
check("price season keeps the season's name and id", [priceSeasonForYmd(DATE, busy).id, priceSeasonForYmd(DATE, busy).name], [seasonForYmd(DATE, busy).id, seasonForYmd(DATE, busy).name]);
// With a season surcharge set as well (×1.15), the two multiply: 1.15 × 1.10 = 1.265.
const seasoned = { ...busy, seasons: busy.seasons.map((s) => ({ ...s, multiplierBps: 11500 })) };
check("season ×1.15 and busy +10% multiply", priceSeasonForYmd(DATE, seasoned).multiplierBps, 12650);

const ride = (extra = {}) => parseSpec({ kind: "transfer", origin: "SJO", destination: "Arenal", vehicleId: "sedan", stopIds: [], pax: 2, pickupTime: "09:00", ...extra });
const base = priceItem(ride(), CALM, busy).totalCents;
check("calm date = the price without busy-day pricing", base, priceItem(ride(), CALM, BUILT_IN_CATALOG).totalCents);
check("busy date: ride +10%", priceItem(ride(), DATE, busy).totalCents, Math.round(base * 1.1));
check("full date: ride +20%", priceItem(ride(), FULL, busy).totalCents, Math.round(base * 1.2));
check("quiet date: ride −10%", priceItem(ride(), "2099-08-01", withCal(quietCal)).totalCents, Math.round(base * 0.9));
// Stops are part of what the factor applies to (as with the season).
const stopRide = ride({ origin: "SJO", destination: "ManuelAntonio", stopIds: ["tarcoles"] });
check("busy date: ride + stop +10%", priceItem(stopRide, DATE, busy).totalCents, Math.round(priceItem(stopRide, CALM, busy).totalCents * 1.1));
// Night premium: on top of the busy-day price, same percentage as always.
const nightBase = priceItem(ride({ pickupTime: "23:00" }), CALM, busy);
const nightBusy = priceItem(ride({ pickupTime: "23:00" }), DATE, busy);
check("night premium is charged on the busy-day ride price", nightBusy.nightCents, Math.round(nightBase.nightCents * 1.1));
check("busy + night total", nightBusy.totalCents, Math.round(base * 1.1) + nightBusy.nightCents);
// Pinned routes: the factor applies on top of the pinned price, as the season does.
const pinned = priceItem(ride({ origin: "SJO", destination: "PuertoJimenez" }), CALM, busy).totalCents;
check("pinned SJO → Puerto Jiménez, calm date", pinned, 49900);
check("pinned route on a busy date: pinned price +10%", priceItem(ride({ origin: "SJO", destination: "PuertoJimenez" }), DATE, busy).totalCents, 54890);
check("pinned La Fortuna → Monteverde on a full date: $192 +20%", priceItem(ride({ origin: "Arenal", destination: "Monteverde" }), FULL, busy).totalCents, 23040);
// Ferries (pass-through) are never marked up.
const ferryRoute = { km: 180, drivingMinutes: 240, totalMinutes: 330, ferries: 1, area: "SouthNicoya" };
const ferrySpec = ride({ origin: "SJO", destination: "Tamarindo", destinationPlace: { id: "ChIJbusydaytest00000000000001", label: "Santa Teresa" } });
const ferryCalm = priceItem(ferrySpec, CALM, busy, ferryRoute);
const ferryBusy = priceItem(ferrySpec, DATE, busy, ferryRoute);
check("ferry fare is the same on a busy date", ferryBusy.passThroughCents, ferryCalm.passThroughCents);
check("only the part without the ferry gets +10%", ferryBusy.totalCents - ferryBusy.passThroughCents, Math.round((ferryCalm.totalCents - ferryCalm.passThroughCents) * 1.1));
// Day tours use the same factor.
const tour = parseSpec({ kind: "day_tour", tourId: BUILT_IN_CATALOG.dayTours[0].id, upgrade: false, pax: 2 });
check("day tour on a busy date: +10%", priceItem(tour, DATE, busy).totalCents, Math.round(priceItem(tour, CALM, busy).totalCents * 1.1));
// The driver's payout is still the usual share of the (higher) price.
const pay = (p) => splitPayout(p.totalCents, p.passThroughCents, busy, p.companyCostCents).payoutCents;
check("driver payout rises with the price (80%)", pay(priceItem(ride(), DATE, busy)), Math.round(Math.round(base * 1.1) * 0.8));

// --- 6. The website and the server agree: the page prices in the browser with the same catalog
// and the same function, so what the card shows is what priceItem() charges.
for (const [name, date, time] of [["busy day", DATE, "09:00"], ["full day at night", FULL, "23:30"], ["calm day", CALM, "09:00"]]) {
  const s = priceSeasonForYmd(date, busy);
  const website = pricing.quoteTransfer({ origin: "SJO", destination: "Arenal", vehicleId: "sedan", stopIds: [], pax: 2, pickupTime: time, season: s, catalog: busy });
  const v = busy.vehicles.find((x) => x.id === "sedan");
  // The vehicle card's own sum (TransfersView.carPrice): ride × factor + night + ferries.
  const card =
    pricing.applyMultiplier(pricing.rideCents("SJO", "Arenal", v, busy), s.multiplierBps) +
    pricing.nightPremiumCents(pricing.rideDriveCents("SJO", "Arenal", v, busy), s.multiplierBps, time, busy.nightPremium);
  const server = priceItem(ride({ pickupTime: time }), date, busy).totalCents;
  check(`website total = server total (${name})`, website.totalCents, server);
  check(`vehicle card = server total (${name})`, card, server);
}
// Every place that prices for a date uses the price season, and nothing shows a busy-day label.
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
for (const file of ["src/lib/tripRequest.ts", "src/lib/appQuote.ts", "src/components/TransfersView.tsx", "src/components/DayToursView.tsx", "src/components/UpsellSuggestion.tsx"]) {
  check(`${file} prices with priceSeasonForYmd`, src(file).includes("priceSeasonForYmd("), true);
}
check("the app's quote keeps its season badge on the season alone (no busy-day badge)", /season: \{ name: season\.name, percent: Math\.round\(\(season\.multiplierBps - 10000\) \/ 100\) \}/.test(src("src/lib/appQuote.ts")), true);
check("the website's season note is the season's own percentage", /const seasonPct = Math\.round\(\(season\.multiplierBps - 10000\) \/ 100\)/.test(src("src/components/TransfersView.tsx")), true);

// --- 7. A page loaded before a step was reached: the server prices again and reports the item
// as repriced (src/app/trip/actions.ts: priceTripItems compares its total with the page's).
const pageCatalog = withCal(null); // what the visitor's page was built with
const shownCents = priceItem(ride(), DATE, pageCatalog).totalCents; // the total the page sends
const serverCents = priceItem(ride(), DATE, busy).totalCents; // the live catalog: the date is now 70% full
check("a date that filled up after the page loaded is priced higher by the server", serverCents > shownCents, true);
check("…so the request is answered 'prices changed' instead of being booked at the old total", serverCents !== shownCents, true);
check("priceTripItems reports a differing total as repriced", /if \(p\.totalCents !== item\.totalCents\) repriced\[item\.id\] = p\.totalCents;/.test(src("src/app/trip/actions.ts")), true);
check("a trip request with repriced items is refused, not saved", /if \(Object\.keys\(repriced\)\.length\) \{\s*return \{ ok: false,/.test(src("src/app/trip/actions.ts")), true);
check("once the page shows the new total, the same request goes through", priceItem(ride(), DATE, busy).totalCents, serverCents);

// --- 8. The admin's table of busy days.
check(
  "busy days for the admin: date, rides, % full, factor; busiest dates listed in date order",
  demand.busyDayRows(counts, ON, FROM, TO),
  [
    { day: "2099-06-10", rides: 7, fillPct: 70, bps: 11000 },
    { day: "2099-06-11", rides: 9, fillPct: 90, bps: 12000 },
    { day: "2099-06-12", rides: 3, fillPct: 30, bps: 10000 },
  ],
);
check("admin table with busy-day pricing off still shows the rides (factor 1.00)", demand.busyDayRows(counts, { ...ON, enabled: false }, FROM, TO).map((r) => r.bps), [10000, 10000, 10000]);
check("admin table, capacity 0: no percentage", demand.busyDayRows(counts, { ...ON, dailyCapacity: 0 }, FROM, TO)[0].fillPct, null);

console.log(`${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.error(failures.map((f) => `  ✗ ${f}`).join("\n"));
  process.exit(1);
}
