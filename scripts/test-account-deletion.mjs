/**
 * "Delete my account" in the traveller app (src/lib/accountDeletion.ts and the route
 * src/app/api/v1/client/delete-account/route.ts).
 *
 *   npm run test:account-deletion   (Node 22.15+; Node runs the TypeScript directly)
 *
 * Only a traveller's own account can be deleted from the app; drivers (even an application)
 * and the team are refused with a pointer to our team. The database side (bookings survive,
 * profile and push tokens go, chat messages stay) is in supabase/tests/rls.test.mjs.
 */
import { readFileSync } from "node:fs";

const rules = await import("../src/lib/accountDeletion.ts");

let passed = 0;
const failures = [];
const check = (name, got, want) => (got === want ? passed++ : failures.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));

check("a traveller may delete their account", rules.accountDeletionRefusal({ role: "client", isDriver: false }, "en"), null);
for (const [name, account] of [
  ["a driver", { role: "driver", isDriver: true }],
  ["a driver applicant still marked client", { role: "client", isDriver: true }],
  ["a team member", { role: "admin", isDriver: false }],
  ["an unknown role", { role: "", isDriver: false }],
]) {
  for (const lang of ["en", "es"]) {
    const msg = rules.accountDeletionRefusal(account, lang);
    check(`${name} (${lang}) is refused`, typeof msg === "string" && msg.length > 0, true);
    check(`${name} (${lang}) is pointed to our team`, /our team|nuestro equipo/.test(msg ?? ""), true);
  }
}
check("Spanish refusal is in Spanish", /Contacte a nuestro equipo/.test(rules.accountDeletionRefusal({ role: "admin", isDriver: false }, "es") ?? ""), true);
check("failure message EN", rules.accountDeletionFailed("en").includes("contact our team"), true);
check("failure message ES", rules.accountDeletionFailed("es").includes("contacte a nuestro equipo"), true);
check("language defaults to English", rules.deletionLang(undefined), "en");
check("language: Spanish", rules.deletionLang("es"), "es");
check("language: anything else is English", rules.deletionLang("fr"), "en");

// The route only ever acts on the session's own account: it must not read an id from the request,
// and must never touch bookings or trips.
const route = readFileSync(new URL("../src/app/api/v1/client/delete-account/route.ts", import.meta.url), "utf8");
const code = route.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
check("route starts with signedIn()", /const me = await signedIn\(\);\s*if \(me instanceof Response\) return me;/.test(code), true);
check("route deletes only me.id", (code.match(/deleteUser\(([^)]*)\)/) ?? [])[1], "me.id");
check("route reads no id from the body", /body\.(id|userId|user_id|email)/.test(code), false);
check("route never writes bookings or trips", /from\("(bookings|trips|payments)"\)/.test(code), false);
check("route checks the drivers table", /from\("drivers"\)/.test(code), true);

// Drivers (driver app, Jorge 2026-12-30): allowed only once nothing is pending with them.
{
  const r = (bookings, role = "driver") => rules.driverDeletionRefusal({ role, bookings }, "en");
  check("a driver with no trips may delete", r([]), null);
  check("an applicant (still role client) may delete", r([], "client"), null);
  check("only finished and settled trips → may delete", r([{ status: "completed", driver_settled_at: "2026-12-01" }, { status: "cancelled", driver_settled_at: null }]), null);
  check("an upcoming trip → refused", typeof r([{ status: "confirmed", driver_settled_at: null }]), "string");
  check("a trip in progress → refused", typeof r([{ status: "in_progress", driver_settled_at: null }]), "string");
  check("a trip waiting for payment → refused", typeof r([{ status: "pending_payment", driver_settled_at: null }]), "string");
  check("a completed trip not settled yet → refused", typeof r([{ status: "completed", driver_settled_at: null }]), "string");
  check("upcoming trip wins the message", r([{ status: "confirmed", driver_settled_at: null }]).includes("upcoming"), true);
  check("unsettled message says settle", r([{ status: "completed", driver_settled_at: null }]).includes("settle"), true);
  check("a team member → refused", typeof r([], "admin"), "string");
  check("Spanish refusal", rules.driverDeletionRefusal({ role: "driver", bookings: [{ status: "confirmed", driver_settled_at: null }] }, "es").startsWith("Tiene"), true);
}

// Driver files (launch rehearsal 2026-12-31): vehicle documents and photos live two folders down
// (<driver>/vehicles/<vehicle>/<file>) and were left behind. Every file at any depth is found.
{
  const D = "driver-1";
  const tree = {
    [D]: [{ name: "license-1.pdf", id: "f1" }, { name: "cedula-1.jpg", id: "f2" }, { name: "vehicles", id: null }],
    [`${D}/vehicles`]: [{ name: "car-a", id: null }, { name: "car-b", id: null }],
    [`${D}/vehicles/car-a`]: [{ name: "insurance-1.pdf", id: "f3" }, { name: "photo-1.jpg", id: "f4" }, { name: "plate_photo-1.jpg", id: "f5" }],
    [`${D}/vehicles/car-b`]: [{ name: "photo-9.jpg", id: "f6" }, { name: "old", id: null }],
    [`${D}/vehicles/car-b/old`]: [{ name: "dekra-0.pdf", id: "f7" }],
    "driver-2": [{ name: "license-2.pdf", id: "x1" }],
  };
  const lister = (t) => async (folder, offset, limit) => (t[folder] ?? []).slice(offset, offset + limit);
  const all = await rules.listFilesDeep(lister(tree), D);
  check("files: every file at any depth is listed", JSON.stringify([...(all ?? [])].sort()), JSON.stringify([
    `${D}/cedula-1.jpg`, `${D}/license-1.pdf`, `${D}/vehicles/car-a/insurance-1.pdf`, `${D}/vehicles/car-a/photo-1.jpg`,
    `${D}/vehicles/car-a/plate_photo-1.jpg`, `${D}/vehicles/car-b/old/dekra-0.pdf`, `${D}/vehicles/car-b/photo-9.jpg`,
  ].sort()));
  check("files: never another driver's folder", (all ?? []).some((p) => !p.startsWith(`${D}/`)), false);
  check("files: an empty folder gives an empty list", JSON.stringify(await rules.listFilesDeep(lister(tree), "nobody")), "[]");
  const many = { big: Array.from({ length: 2500 }, (_, i) => ({ name: `photo-${i}.jpg`, id: `p${i}` })) };
  check("files: a folder with more files than one page is listed in full", (await rules.listFilesDeep(lister(many), "big"))?.length, 2500);
  const broken = async (folder, offset, limit) => (folder.endsWith("car-a") ? null : lister(tree)(folder, offset, limit));
  check("files: a failed listing fails the whole list (never a partial one)", await rules.listFilesDeep(broken, D), null);
}

// The driver route: nothing that can't be undone (erasing files) before the sign-in is gone, and
// the vehicle is emptied on finished trips first (or the database refuses the deletion).
{
  const src = readFileSync(new URL("../src/app/api/v1/driver/delete-account/route.ts", import.meta.url), "utf8");
  const c = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const at = (re) => c.search(re);
  check("driver route starts with signedIn()", /const me = await signedIn\(\);\s*if \(me instanceof Response\) return me;/.test(c), true);
  check("driver route deletes only me.id", (c.match(/deleteUser\(([^)]*)\)/) ?? [])[1], "me.id");
  check("driver route reads no id from the body", /body\.(id|userId|user_id|email)/.test(c), false);
  check("driver route lists files at any depth", /listFilesDeep\(/.test(c), true);
  check("driver route empties the vehicle on finished trips", /assigned_vehicle_id: null/.test(c), true);
  check("…only on the signed-in driver's trips", /assigned_vehicle_id: null \}\)\s*\.eq\("assigned_driver_id", me\.id\)/.test(c), true);
  check("…before deleting the sign-in", at(/assigned_vehicle_id: null/) > 0 && at(/assigned_vehicle_id: null/) < at(/deleteUser\(/), true);
  check("driver route lists the files before changing anything", at(/listFilesDeep\(/) < at(/\.insert\(/) && at(/listFilesDeep\(/) < at(/\.update\(/), true);
  check("driver route erases files only after the sign-in is gone", at(/deleteUser\(/) > 0 && at(/deleteUser\(/) < at(/\.remove\(/), true);
  check("driver route never changes money or status on bookings", /from\("bookings"\)\s*\.update\(\{(?! assigned_vehicle_id: null \})/.test(c), false);
}

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} account-deletion checks passed`);
