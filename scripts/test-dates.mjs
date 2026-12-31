/**
 * Calendar dates typed or sent by travellers, drivers and the team (isValidYmd in src/lib/dates.ts).
 *
 *   npm run test:dates        (Node 22.15+; Node runs the TypeScript directly)
 *
 * A date that doesn't exist (31 February, month 13) must be refused, not quietly turned into
 * another day: it used to be priced as 3 March, and a booking with it failed only after the
 * traveller had used up one of their requests (found by the launch sweep, 2026-12-15).
 */
const { isValidYmd } = await import("../src/lib/dates.ts");

let passed = 0;
const failures = [];
const check = (name, got, want) => (got === want ? passed++ : failures.push(`${name}: got ${got}, want ${want}`));

for (const ok of ["2027-01-01", "2027-02-28", "2028-02-29", "2027-12-31", "2027-04-30", "2000-02-29"]) check(ok, isValidYmd(ok), true);
for (const bad of [
  "2027-02-29", // not a leap year
  "2027-02-31",
  "2027-04-31",
  "2027-13-01",
  "2027-00-10",
  "2027-01-00",
  "2027-01-32",
  "1900-02-29", // century, not a leap year
  "2027-1-01",
  "27-01-01",
  "2027-01-01T00:00",
  "",
  "tomorrow",
]) check(bad || "(empty)", isValidYmd(bad), false);

// The Costa Rica day of a stored (UTC) moment: a payout settled at 11:50 pm on 30 Dec is "2026-12-30",
// not the UTC date "2026-12-31" (launch rehearsal, 2026-12-31: "Liquidado el" showed tomorrow after 6 pm).
const { costaRicaDay } = await import("../src/lib/dates.ts");
const { readFileSync } = await import("node:fs");
check("settled 11:50 pm Costa Rica", costaRicaDay("2026-12-31T05:50:00+00:00"), "2026-12-30");
check("settled 5:59 pm Costa Rica", costaRicaDay("2026-12-30T23:59:59Z"), "2026-12-30");
check("settled 6:00 pm Costa Rica", costaRicaDay("2026-12-31T00:00:00Z"), "2026-12-30");
check("settled at midnight Costa Rica", costaRicaDay("2026-12-31T06:00:00Z"), "2026-12-31");
check("no date", costaRicaDay(null), "");
check("not a date", costaRicaDay("soon"), "");
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
check("driver earnings page shows the Costa Rica day", /costaRicaDay\(t\.driver_settled_at\)/.test(read("../src/app/driver/earnings/page.tsx")), true);
check("driver earnings page no longer cuts the UTC text", /driver_settled_at\.slice/.test(read("../src/app/driver/earnings/page.tsx")), false);
check("driver app earnings show the Costa Rica day", /crDayKey\(item\.driver_settled_at\)/.test(read("../apps/driver/src/screens/Earnings.tsx")), true);
check("driver app earnings no longer cut the UTC text", /driver_settled_at\.slice/.test(read("../apps/driver/src/screens/Earnings.tsx")), false);

console.log(`${passed} checks passed, ${failures.length} failed`);
for (const f of failures) console.log("  ✗ " + f);
process.exit(failures.length ? 1 : 0);
