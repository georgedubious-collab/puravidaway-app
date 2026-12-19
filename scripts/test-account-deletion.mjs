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

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} account-deletion checks passed`);
