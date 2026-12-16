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

console.log(`${passed} checks passed, ${failures.length} failed`);
for (const f of failures) console.log("  ✗ " + f);
process.exit(failures.length ? 1 : 0);
