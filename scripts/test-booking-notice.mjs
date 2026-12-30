/**
 * Minimum notice for online bookings (src/lib/bookingNotice.ts and the traveller app's copy,
 * apps/client/src/notice.ts).
 *
 *   npm run test:notice       (Node 22.15+; Node runs the TypeScript directly)
 *
 * The rule (Jorge, 2026-12-19): a pickup booked on the website or in the app must be at least
 * 6 hours away, in Costa Rica time (UTC−6). Shorter notice: WhatsApp, and the team books it by
 * hand. Cases below cross midnight in Costa Rica and in UTC on purpose.
 */
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// The app's files import each other without ".ts"; add it for Node.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const web = await import("../src/lib/bookingNotice.ts");
const app = await import("../apps/client/src/notice.ts");
const { PICKUP_TIMES } = await import("../src/lib/dates.ts");
const { TIMES } = await import("../apps/client/src/night.ts");
const { parseSpec, itemTime } = await import("../src/lib/tripRequest.ts");

let passed = 0;
const failures = [];
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};

/** A moment given as Costa Rica wall-clock time. */
const cr = (ymd, hhmm) => Date.parse(`${ymd}T${hhmm}:00-06:00`);

// The app's copy must be the same code, so the two can never disagree.
check(
  "apps/client/src/notice.ts is an exact copy of src/lib/bookingNotice.ts",
  readFileSync(new URL("../apps/client/src/notice.ts", import.meta.url), "utf8") ===
    readFileSync(new URL("../src/lib/bookingNotice.ts", import.meta.url), "utf8"),
  true,
);

for (const [label, lib] of [
  ["web", web],
  ["app", app],
]) {
  check(`${label}: 6 hours`, lib.MIN_NOTICE_HOURS, 6);

  // 10:00 in Costa Rica: 16:00 is exactly 6 h away (allowed), 15:45 is not.
  const morning = cr("2027-03-10", "10:00");
  check(`${label}: exactly 6 h is fine`, lib.isTooSoon("2027-03-10", "16:00", morning), false);
  check(`${label}: 5 h 45 is too soon`, lib.isTooSoon("2027-03-10", "15:45", morning), true);
  check(`${label}: earlier today is too soon`, lib.isTooSoon("2027-03-10", "08:00", morning), true);
  check(`${label}: tomorrow early is fine`, lib.isTooSoon("2027-03-11", "04:00", morning), false);
  check(`${label}: unreadable time refused`, lib.isTooSoon("2027-03-10", "soon", morning), true);
  check(`${label}: unreadable date refused`, lib.isTooSoon("next week", "10:00", morning), true);
  check(`${label}: first day is today`, lib.firstBookableDate(morning, PICKUP_TIMES), "2027-03-10");
  check(`${label}: today's times start at 16:00`, lib.bookableTimes("2027-03-10", PICKUP_TIMES, morning)[0], "16:00");
  check(`${label}: all of tomorrow open`, lib.bookableTimes("2027-03-11", PICKUP_TIMES, morning).length, 96);

  // 20:00 in Costa Rica (02:00 UTC the next day): today is closed, tomorrow opens at 02:00.
  const evening = cr("2027-03-10", "20:00");
  check(`${label}: evening, nothing left today`, lib.bookableTimes("2027-03-10", PICKUP_TIMES, evening), []);
  check(`${label}: evening, first day is tomorrow`, lib.firstBookableDate(evening, PICKUP_TIMES), "2027-03-11");
  check(`${label}: evening, 01:45 tomorrow too soon`, lib.isTooSoon("2027-03-11", "01:45", evening), true);
  check(`${label}: evening, 02:00 tomorrow fine`, lib.isTooSoon("2027-03-11", "02:00", evening), false);
  check(`${label}: evening, tomorrow's times start at 02:00`, lib.bookableTimes("2027-03-11", PICKUP_TIMES, evening)[0], "02:00");

  // 17:50: now + 6 h = 23:50, after the last quarter hour (23:45), so today is closed.
  const late = cr("2027-03-10", "17:50");
  check(`${label}: 17:50, 23:45 is too soon`, lib.isTooSoon("2027-03-10", "23:45", late), true);
  check(`${label}: 17:50, first day is tomorrow`, lib.firstBookableDate(late, PICKUP_TIMES), "2027-03-11");
  // 17:30 with the app's half-hour list: 23:30 is exactly 6 h away.
  const halfPast = cr("2027-03-10", "17:30");
  check(`${label}: 17:30, app list keeps 23:30`, lib.bookableTimes("2027-03-10", TIMES, halfPast), ["23:30"]);

  // Day tours start at 07:00: at 00:30 today's tour is still bookable, at 01:15 it isn't.
  check(`${label}: tour at 00:30 → today`, lib.firstBookableDate(cr("2027-03-10", "00:30"), ["07:00"]), "2027-03-10");
  check(`${label}: tour at 01:15 → tomorrow`, lib.firstBookableDate(cr("2027-03-10", "01:15"), ["07:00"]), "2027-03-11");

  // Month and year ends.
  const nye = cr("2027-12-31", "22:00");
  check(`${label}: New Year's Eve → 1 January`, lib.firstBookableDate(nye, PICKUP_TIMES), "2028-01-01");
  check(`${label}: New Year's Eve, 04:00 on 1 January fine`, lib.isTooSoon("2028-01-01", "04:00", nye), false);
  check(`${label}: tour, last day of February`, lib.firstBookableDate(cr("2027-02-28", "03:00"), ["07:00"]), "2027-03-01");

  check(`${label}: message EN`, lib.tooSoonMessage("en").includes("WhatsApp"), true);
  check(`${label}: message ES`, lib.tooSoonMessage("es").includes("escríbanos por WhatsApp"), true);
}

// The server checks the time each item really uses: the ride's pickup time, 07:00 for a tour.
const ride = parseSpec({ kind: "transfer", origin: "SJO", destination: "Arenal", pax: 2, vehicleId: "sedan", stopIds: [], pickupTime: "15:00" });
check("ride spec parsed", ride !== null, true);
if (ride) check("ride uses its pickup time", web.isTooSoon("2027-03-10", itemTime(ride), cr("2027-03-10", "10:00")), true);
const tour = parseSpec({ kind: "day_tour", tourId: "dt1", pax: 2, upgrade: false });
check("tour spec parsed", tour !== null, true);
if (tour) check("tour uses 07:00", web.isTooSoon("2027-03-11", itemTime(tour), cr("2027-03-10", "10:00")), false);

// A past day is not "too soon": the server leaves it to its own "One of the dates is in the past"
// message (the 6-hour check runs first and used to answer with the notice message instead).
{
  const now = cr("2027-03-10", "10:00");
  check("yesterday is a past day", web.isPastDay("2027-03-09", now), true);
  check("today is not a past day", web.isPastDay("2027-03-10", now), false);
  check("tomorrow is not a past day", web.isPastDay("2027-03-11", now), false);
  check("past day at 23:55 CR is still today", web.isPastDay("2027-03-10", cr("2027-03-10", "23:55")), false);
  check("just after CR midnight, yesterday is past", web.isPastDay("2027-03-10", cr("2027-03-11", "00:05")), true);
  check("notice refuses today 12:00 at 10:00", web.noticeRefuses("2027-03-10", "12:00", now), true);
  check("notice leaves yesterday to the past-date check", web.noticeRefuses("2027-03-09", "09:00", now), false);
  check("notice allows 16:00 at 10:00", web.noticeRefuses("2027-03-10", "16:00", now), false);
  check("app copy agrees on a past day", app.noticeRefuses("2027-03-09", "09:00", now), false);
}

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} booking-notice checks passed`);
