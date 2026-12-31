/**
 * What a driver is told about their own account in the driver portal
 * (src/lib/driverStatusMessages.ts, and the "waiting for our check" rule in src/lib/driverKyc.ts).
 *
 *   npm run test:driver-status        (Node 22.15+; Node runs the TypeScript directly)
 *
 * Launch rehearsal, 2026-12-31: a suspended driver's trips "vanished" with "No trips yet", the
 * job board said "you need an approved profile", an old trip link opened the customers' 404 and
 * "Lo quiero" answered "not approved yet". A driver who renewed a document was told to fix
 * "the items below" with nothing listed, and an applicant with an expired insurance read
 * "Everything is in".
 */
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

let passed = 0;
const failures = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) passed++;
  else failures.push(`${name}: expected ${w}, got ${g}`);
};
const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(root + p, "utf8");

// driverKyc.ts imports its neighbours without ".ts"; add it for Node, then load it.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});
const kyc = await import("../src/lib/driverKyc.ts");
const m = await import("../src/lib/driverStatusMessages.ts");

const TODAY = "2026-12-31";

// --- 1. Suspended and rejected drivers: who lost access, and what they read ---------------------
check("suspended lost access", m.lostAccess("suspended"), "suspended");
check("rejected lost access", m.lostAccess("rejected"), "rejected");
check("approved keeps access", m.lostAccess("approved"), null);
check("an applicant is not 'paused'", m.lostAccess("pending"), null);
check("no driver record: nothing to say", m.lostAccess(null), null);

for (const page of ["trips", "jobs", "trip"]) {
  const es = m.lostAccessText("suspended", "es", page);
  const en = m.lostAccessText("suspended", "en", page);
  check(`${page}: suspended says paused (es)`, /Su cuenta está en pausa\./.test(es.body), true);
  check(`${page}: suspended says paused (en)`, /Your account is paused\./.test(en.body), true);
  check(`${page}: suspended points to our team (es)`, /nuestro equipo/.test(es.contact) && /WhatsApp/.test(es.contact), true);
  check(`${page}: suspended points to our team (en)`, /our team/.test(en.contact) && /WhatsApp/.test(en.contact), true);
  const rej = m.lostAccessText("rejected", "es", page);
  check(`${page}: rejected says not approved, not 'paused'`, [/no fue aprobada/.test(rej.body), /pausa/.test(rej.body)], [true, false]);
  check(`${page}: rejected in English`, /was not approved/.test(m.lostAccessText("rejected", "en", page).body), true);
  // Nothing here may read like the old texts.
  for (const t of [es, en, rej]) {
    const all = `${t.title} ${t.body} ${t.contact}`;
    check(`${page}: no 'no trips yet' / 'not approved yet'`, /Aún no tiene viajes|No trips yet|todavía no está aprobada|not approved for trips yet/.test(all), false);
    check(`${page}: never names the owner`, /Jorge|Travel Planner|Familia M/i.test(all), false);
  }
}
check("trips page: the paused driver hears their trips are looked after", /viajes/.test(m.lostAccessText("suspended", "es", "trips").body), true);
check("title is the status word", [m.lostAccessText("suspended", "es", "jobs").title, m.lostAccessText("rejected", "en", "jobs").title], ["Suspendido", "Not approved"]);

// --- 2. "Lo quiero" / trip steps refused by the database: the true reason ----------------------
const YET = "Your driver account is not approved for trips yet.";
const NOT = "Your driver account is not approved for trips.";
const PAUSED = "Your driver account is paused. Please contact our team.";
const REJECTED = "Your driver application was not approved. Please contact our team.";
check("suspended driver taps 'Lo quiero'", m.driverRefusal(YET, "suspended"), PAUSED);
check("suspended driver taps a trip step", m.driverRefusal(NOT, "suspended"), PAUSED);
check("rejected driver taps 'Lo quiero'", m.driverRefusal(YET, "rejected"), REJECTED);
check("an applicant still reads 'not approved yet'", m.driverRefusal(YET, "pending"), YET);
check("approved driver with an expired licence: unchanged", m.driverRefusal(YET, "approved"), YET);
check("a traveller account (no driver record): unchanged", m.driverRefusal(YET, null), YET);
check("other refusals are never rewritten", m.driverRefusal("This job is no longer open.", "suspended"), "This job is no longer open.");
check("only those two database messages ask for the status", [m.isNotApprovedRefusal(YET), m.isNotApprovedRefusal(NOT), m.isNotApprovedRefusal("This job is in the past.")], [true, true, false]);
{
  const db = await import("../src/lib/driverDbMessages.ts");
  check("paused, Spanish (website and app)", db.driverDbMessage(PAUSED, "es"), "Su cuenta de conductor está en pausa. Por favor, contacte a nuestro equipo.");
  check("rejected, Spanish", db.driverDbMessage(REJECTED, "es"), "Su solicitud como conductor no fue aprobada. Por favor, contacte a nuestro equipo.");
  check("English stays as is", db.driverDbMessage(PAUSED, "en"), PAUSED);
  const cat = read("src/lib/serverMessagesEs.ts");
  check("the API catalog has both", cat.includes(`"${PAUSED}"`) && cat.includes(`"${REJECTED}"`), true);
  const offer = read("src/app/driver/jobs/actions.ts");
  const step = read("src/app/driver/trips/actions.ts");
  check("'Lo quiero' looks the status up before answering", /driverRefusal\(/.test(offer), true);
  check("trip steps look the status up before answering", /driverRefusal\(/.test(step), true);
}

// --- 3. An old trip link ----------------------------------------------------------------------
{
  const es = m.tripGoneText("es");
  const en = m.tripGoneText("en");
  check("trip gone, Spanish", /ya no está asignado a usted/.test(es.body), true);
  check("trip gone, English", /no longer assigned to you/.test(en.body), true);
  const page = read("src/app/driver/trips/[id]/page.tsx");
  check("the trip page no longer falls to the customers' 404", /notFound\(/.test(page), false);
  check("…it shows the driver's own page instead", /tripGoneText\(/.test(page) && /lostAccessText\(|DriverPaused/.test(page), true);
}

// --- 4. Approved, renewed a document, waiting for our check ------------------------------------
const driver = { kyc_status: "approved", license_expiry: "2028-01-01", review_hold: false };
const car = { status: "approved", review_hold: false, ins_insurance_expiry: "2027-06-01", dekra_inspection_expiry: "2027-06-01", marchamo_year: 2027, plate: "BCD123", make_model: "Corolla Cross" };
check("ready driver: not waiting", [kyc.canTakeTrips(driver, [car], TODAY), kyc.waitingOnDocumentCheck(driver, [car], TODAY)], [true, false]);
check("renewed vehicle document on hold: waiting on our check", [kyc.canTakeTrips(driver, [{ ...car, review_hold: true }], TODAY), kyc.waitingOnDocumentCheck(driver, [{ ...car, review_hold: true }], TODAY)], [false, true]);
check("renewed licence on hold: waiting on our check", kyc.waitingOnDocumentCheck({ ...driver, review_hold: true }, [car], TODAY), true);
check("a second vehicle still works: not blocked, so not 'waiting'", kyc.waitingOnDocumentCheck(driver, [{ ...car, review_hold: true }, car], TODAY), false);
check("on hold AND insurance long expired: the list below is the reason", kyc.waitingOnDocumentCheck(driver, [{ ...car, review_hold: true, ins_insurance_expiry: "2026-01-01" }], TODAY), false);
check("no approved vehicle: not a document check", kyc.waitingOnDocumentCheck(driver, [{ ...car, status: "pending" }], TODAY), false);
check("suspended driver is never 'waiting on a check'", kyc.waitingOnDocumentCheck({ ...driver, kyc_status: "suspended", review_hold: true }, [car], TODAY), false);

check("home, ready", m.approvedBanner({ ready: true, checking: false }), "ready");
check("home, renewed document being checked", m.approvedBanner({ ready: false, checking: true }), "checking");
check("home, something to fix", m.approvedBanner({ ready: false, checking: false }), "fix");
check("checking text says we are checking the renewed document (es)", /Estamos revisando su documento renovado/.test(m.approvedBannerText("checking", "es")), true);
check("checking text (en)", /We are checking your renewed document/.test(m.approvedBannerText("checking", "en")), true);
check("checking text does not point at 'the items below'", /\babajo\b|\bbelow\b/.test(m.approvedBannerText("checking", "es") + m.approvedBannerText("checking", "en")), false);

// --- 5. Applicant: "everything is in" only when nothing is pending -----------------------------
check("all in, nothing blocking", m.applicantAllIn({ complete: true, blocking: 0 }), true);
check("all uploaded but the insurance is expired: not 'everything is in'", m.applicantAllIn({ complete: true, blocking: 1 }), false);
check("something missing", m.applicantAllIn({ complete: false, blocking: 0 }), false);
{
  const expired = kyc.vehicleIssues({ ...car, ins_insurance_expiry: "2026-01-01" }, TODAY, "2027-01-30", "es");
  check("an expired insurance is a blocking item", expired.filter((i) => i.blocking).length, 1);
}

// --- 6. The job board's notice ------------------------------------------------------------------
const base = { status: "approved", ready: true, checking: false, hasApprovedVehicle: true };
check("ready driver: no notice", m.jobsNotice(base), null);
check("documents being checked", m.jobsNotice({ ...base, ready: false, checking: true }), "checking");
check("approved, no approved vehicle yet", m.jobsNotice({ ...base, ready: false, hasApprovedVehicle: false }), "no_vehicle");
check("applicant", m.jobsNotice({ ...base, status: "pending", ready: false, hasApprovedVehicle: false }), "applicant");
check("no driver record (not applied)", m.jobsNotice({ ...base, status: null, ready: false, hasApprovedVehicle: false }), "applicant");
check("expired licence or vehicle documents", m.jobsNotice({ ...base, ready: false }), "documents");
check("no approved vehicle: says jobs appear once one is approved (es)", /aparecen aquí cuando .*vehículo aprobado/.test(m.jobsNoticeText("no_vehicle", "es")), true);
check("…(en)", /appear here once .*approved vehicle/.test(m.jobsNoticeText("no_vehicle", "en")), true);
for (const k of ["no_vehicle", "applicant", "documents"]) {
  check(`${k}: no longer claims 'you can see open jobs'`, /Puede ver los trabajos|You can see open jobs/.test(m.jobsNoticeText(k, "es") + m.jobsNoticeText(k, "en")), false);
  check(`${k}: 'no open jobs right now' is not shown under it`, m.showEmptyBoard(k), false);
}
check("ready driver with an empty board: 'no open jobs right now'", m.showEmptyBoard(null), true);
check("document check with an empty board: same", m.showEmptyBoard("checking"), true);

console.log(`${passed} checks passed, ${failures.length} failed`);
for (const f of failures) console.log("  ✗ " + f);
process.exit(failures.length ? 1 : 0);
