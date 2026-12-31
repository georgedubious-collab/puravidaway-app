/**
 * Cases for the driver app (apps/driver/src/appRules.ts and where the screens use it).
 *
 *   npm run test:driver-app        (Node 22.15+; Node runs the TypeScript directly)
 *
 * 1. Offers: the vehicle an offer is sent with is worked out on every screen draw, so a job
 *    list that loads before the driver's vehicles never leaves the offer button greyed out.
 * 2. Availability calendar: the three refusals of set_unavailable() (migration 0032) are
 *    shown in Spanish (the app's default), in English only when the app is in English.
 * 3. Location sharing stops when the driver is signed out: on a sign-out the app didn't start
 *    (expired session) and when report_location is refused for lack of a signed-in driver.
 * 4. The face photo is a picture, never a PDF (launch rehearsal 2026-12-31): "Tomar selfie" with
 *    the front camera and "Elegir de mis fotos" only, with a short hint; documents keep the PDF
 *    button. The same photo-only list as the website (imageOnly in src/lib/driverKyc.ts).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const rules = await import("../apps/driver/src/appRules.ts");

let passed = 0;
const failures = [];
const check = (name, got, want) => {
  if (got === want) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
const src = (p) => readFileSync(join(root, p), "utf8");

// --- 1. The vehicle an offer goes out with.
const a = { id: "veh-a" };
const b = { id: "veh-b" };
check("no vehicles yet", rules.chosenVehicleId([], ""), "");
check("vehicles arrived after the job: first one", rules.chosenVehicleId([a, b], ""), "veh-a");
check("picked one kept", rules.chosenVehicleId([a, b], "veh-b"), "veh-b");
check("picked one removed: first one", rules.chosenVehicleId([a], "veh-b"), "veh-a");
check("picked one removed, none left", rules.chosenVehicleId([], "veh-b"), "");
const jobs = src("apps/driver/src/screens/Jobs.tsx");
check("Jobs.tsx works the vehicle out on every draw", /chosenVehicleId\(vehicles, vehicleId\)/.test(jobs), true);
check("Jobs.tsx sends the worked-out vehicle", /vehicle_id: chosen\b/.test(jobs), true);
check("Jobs.tsx no longer disables on the stored pick", /disabled=\{!vehicleId/.test(jobs), false);

// --- 2. Calendar refusals, word for word as the database raises them.
const migration = src("supabase/migrations/20261109000032_driver_calendar.sql");
const raised = [...migration.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1]);
const calendar = [
  "Only drivers have a calendar.",
  "Pick a day from today up to a year ahead.",
  "You have a trip that day. Contact support to reassign it before blocking the day.",
];
for (const m of calendar) {
  check(`database still raises "${m}"`, raised.includes(m), true);
  const es = rules.calendarErrorText(m, "es");
  check(`"${m}" has a Spanish text`, typeof es === "string" && es.length > 0 && es !== m, true);
  check(`"${m}" Spanish is formal (usted)`, /\b(tú|tu|tienes|elige|contacta|puedes)\b/i.test(es ?? ""), false);
  check(`"${m}" in English stays`, rules.calendarErrorText(m, "en"), m);
}
check("Spanish trip refusal", rules.calendarErrorText(calendar[2], "es"), "Tiene un viaje ese día. Pida a nuestro equipo que lo reasigne antes de bloquear el día.");
check("unknown message", rules.calendarErrorText("connection reset", "es"), null);
const cal = src("apps/driver/src/screens/Calendar.tsx");
check("Calendar.tsx uses the Spanish texts", /calendarErrorText\(error\.message, lang\)/.test(cal), true);

// --- 3. Signed out: stop sharing the location.
check("no error", rules.isSignedOutError(null), false);
check("anon may not call report_location", rules.isSignedOutError({ code: "42501", message: "permission denied for function report_location" }), true);
check("expired token", rules.isSignedOutError({ code: "PGRST301", message: "JWT expired" }), true);
check("bad token", rules.isSignedOutError({ code: "PGRST303", message: "JWT cryptographic operation failed" }), true);
check("401", rules.isSignedOutError({ status: 401, message: "Unauthorized" }), true);
check("network error is not signed out", rules.isSignedOutError({ message: "TypeError: Network request failed" }), false);
check("server error is not signed out", rules.isSignedOutError({ code: "57014", message: "canceling statement due to statement timeout" }), false);
const tracking = src("apps/driver/src/tracking.ts");
check("tracking.ts stops on a signed-out refusal", /isSignedOutError\(err\)\)\s*return await stopTracking\(\)/.test(tracking), true);
const app = src("apps/driver/App.tsx");
check("App.tsx stops tracking when the session ends", /onAuthStateChange\([\s\S]{0,300}if \(!s\) void stopTracking\(\)/.test(app), true);

// --- Store reviewer sign-in (apps/driver/src/reviewLogin.ts): one address, password instead of the code.
const review = await import("../apps/driver/src/reviewLogin.ts");
check("review: case and spaces ignored", review.isReviewEmail(" Review@Example.COM ", "review@example.com "), true);
check("review: unset never matches", review.isReviewEmail("review@example.com", undefined), false);
check("review: empty never matches", review.isReviewEmail("review@example.com", " "), false);
check("review: empty email, empty setting", review.isReviewEmail("", ""), false);
check("review: another email", review.isReviewEmail("ana@example.com", "review@example.com"), false);
check("review: look-alike", review.isReviewEmail("review@example.com.evil.io", "review@example.com"), false);
check("code box: digits only, 6 at most", review.cleanCode("12a3 4567", false), "123456");
check("password box: any characters", review.cleanCode("Pa ss!word-é", true), "Pa ss!word-é");
check("password box: 128 at most", review.cleanCode("x".repeat(200), true).length, 128);
check("code: 5 digits not ready", review.codeReady("12345", false), false);
check("code: 6 digits ready", review.codeReady("123456", false), true);
check("password: empty not ready", review.codeReady("", true), false);
check("password: any length ready", review.codeReady("a", true), true);

{
  const signIn = readFileSync(join(root, "apps/driver/src/screens/SignIn.tsx"), "utf8");
  check("sign-in: password only on the reviewer path", /\?\s*await supabase\.auth\.signInWithPassword\(\{ email: e, password: code \}\)\s*:\s*await supabase\.auth\.verifyOtp\(/.test(signIn), true);
  check("sign-in: the reviewer comes from EXPO_PUBLIC_REVIEW_EMAIL", /REVIEW_EMAIL/.test(signIn) && !/@costaricaprivatetransfers\.com/.test(signIn), true);
}

// Reportar y bloquear en el chat (Google Play, 2026-12-29): "⋯" next to the chat title, steps in an
// in-app panel, the rules accepted before the first message, a banner while blocked. Spanish first, usted.
{
  const detail = readFileSync(join(root, "apps/driver/src/screens/TripDetail.tsx"), "utf8");
  const sheet = readFileSync(join(root, "apps/driver/src/screens/ChatSafety.tsx"), "utf8");
  check("chat: ⋯ menu next to the chat title", /Chat con el cliente[\s\S]{0,200}ChatMenuButton/.test(detail), true);
  check("chat: report and block go to the safety route", /api<ChatAnswer>\("\/chat\/" \+ bookingId \+ "\/safety", \{ action, \.\.\.extra \}\)/.test(detail), true);
  check("chat: rules card instead of the message box until accepted", /open && !rulesAccepted \? \(\s*<RulesCard/.test(detail), true);
  check("chat: blocked banner", /\{blocked \? <BlockedBanner \/> : null\}/.test(detail), true);
  check("chat: no system dialogs", /Alert\.alert/.test(sheet) || /Alert\.alert/.test(detail), false);
  check("chat: Spanish first", /t\("Reportar", "Report"\)/.test(sheet) && /t\("Bloquear", "Block"\)/.test(sheet), true);
  const es = [...sheet.matchAll(/t\(\s*"([^"]+)"/g)].map((m) => m[1]);
  check("chat: Spanish is formal (usted)", es.some((x) => /\b(tú|tienes|puedes|eres|contacta|escribe)\b/i.test(x)), false);
  check("chat: says conductor / cliente, never chofer", /chofer/i.test(sheet), false);
  check("chat: a refusal for the rules shows the rules card", /res\.code === "rules"\) setRulesAccepted\(false\)/.test(detail), true);
  const api = readFileSync(join(root, "apps/driver/src/api.ts"), "utf8");
  check("api: refusals keep the server's code", /code: json\.code/.test(api), true);
}

// --- 4. Face photo: selfie or one of the driver's photos, no PDF; documents keep the PDF.
{
  check("face photo: no PDF", rules.pdfAllowed({ type: "driver", key: "driver_photo" }), false);
  check("plate photo: no PDF", rules.pdfAllowed({ type: "vehicle", vehicleId: "v", key: "plate_photo" }), false);
  check("vehicle photos: no PDF", rules.pdfAllowed({ type: "photo", vehicleId: "v" }), false);
  for (const key of ["id_front", "id_back", "license", "criminal_record", "ict_permit"]) check(`${key}: PDF allowed`, rules.pdfAllowed({ type: "driver", key }), true);
  for (const key of ["insurance", "dekra", "marchamo", "vehicle_registration"]) check(`${key}: PDF allowed`, rules.pdfAllowed({ type: "vehicle", vehicleId: "v", key }), true);
  check("face photo: front camera", rules.isSelfie({ type: "driver", key: "driver_photo" }), true);
  check("cédula: back camera", rules.isSelfie({ type: "driver", key: "id_front" }), false);
  check("plate photo: back camera", rules.isSelfie({ type: "vehicle", vehicleId: "v", key: "plate_photo" }), false);

  // The same photo-only documents as the website's driver portal (imageOnly: true).
  const kyc = src("src/lib/driverKyc.ts");
  const webImageOnly = (kyc.match(/\{[^{}]*\}/g) ?? [])
    .filter((o) => /imageOnly: true/.test(o))
    .map((o) => o.match(/\bkey: "([a-z_]+)"/)?.[1])
    .sort()
    .join(",");
  check("photo-only documents match the website", [...rules.IMAGE_ONLY_DOCS].sort().join(","), webImageOnly);
  check("website list found", webImageOnly, "driver_photo,plate_photo");

  const upload = src("apps/driver/src/upload.ts");
  check("upload: the selfie opens the front camera", /cameraType: ImagePicker\.CameraType\.front/.test(upload), true);
  check("upload: photos keep today's compression", (upload.match(/quality: 0\.7/g) ?? []).length >= 2, true);
  check("upload: uses the shared rule", /pdfAllowed\(target\)/.test(upload) && /from "\.\/appRules"/.test(upload), true);

  const docs = src("apps/driver/src/screens/Documents.tsx");
  check("face photo row is a selfie row", /key: "driver_photo",[\s\S]{0,120}selfie: true/.test(docs), true);
  check("face photo hint (es)", docs.includes("De frente, buena luz, sin lentes oscuros ni gorra."), true);
  check("face photo hint (en)", docs.includes("Face the camera, good light, no sunglasses or cap."), true);
  check("selfie button", /t\("Tomar selfie", "Take a selfie"\)/.test(docs), true);
  check("my photos button", /t\("Elegir de mis fotos", "Choose from my photos"\)/.test(docs), true);
  check("selfie row has no PDF button", /noPdf=\{doc\.selfie\}|const pdf = !noPdf && !selfie/.test(docs), true);
}

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} driver app checks passed`);
