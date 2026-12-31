/**
 * Cases for Report, Block and the chat rules in the trip chat (Google Play rule for 1:1 chat,
 * 2026-12-29; src/lib/chatSafety.ts, migration 0073):
 *   - who may send: our team always; travellers and drivers not while blocked, and not before
 *     they accepted the chat rules;
 *   - which block applies (not lifted, and its driver is still the booking's driver);
 *   - who may block (travellers once a driver is assigned, drivers; never the team);
 *   - report reasons and notes (fixed list, note ≤ 500 characters);
 *   - the apps show the same reasons and rules text as the website, and the database accepts
 *     exactly these reasons;
 *   - chat pushes / emails never go to a suspended or rejected driver (notifyDriver);
 *   - the server actions use these rules (source checks), and Spanish exists for every refusal.
 *
 *   npm run test:chat-safety     (Node 22.15+; Node runs the TypeScript directly)
 */
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const root = new URL("..", import.meta.url).pathname;
const src = (p) => readFileSync(join(root, p), "utf8");
const web = await import("../src/lib/chatSafety.ts");
const rules = await import("../src/lib/chatRules.ts");
const clientApp = await import("../apps/client/src/chatSafety.ts");
const driverApp = await import("../apps/driver/src/chatSafety.ts");
const { localizeServerMessage } = await import("../src/lib/serverMessagesEs.ts");

let passed = 0;
const failures = [];
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
const ok = (name, cond) => (cond ? passed++ : failures.push(name));

// --- Who may send.
const { sendRefusal } = web;
for (const blocked of [false, true]) {
  for (const rulesAccepted of [false, true]) {
    eq(`team writes (blocked ${blocked}, rules ${rulesAccepted})`, sendRefusal({ party: "admin", blocked, rulesAccepted }), null);
  }
}
for (const party of ["client", "driver"]) {
  eq(`${party}: blocked → refused`, sendRefusal({ party, blocked: true, rulesAccepted: true }), "blocked");
  eq(`${party}: blocked and no rules → told it's blocked, not asked for the rules`, sendRefusal({ party, blocked: true, rulesAccepted: false }), "blocked");
  eq(`${party}: rules not accepted → refused`, sendRefusal({ party, blocked: false, rulesAccepted: false }), "rules");
  eq(`${party}: accepted, not blocked → sends`, sendRefusal({ party, blocked: false, rulesAccepted: true }), null);
}

// --- Which block applies.
const { activeBlock } = web;
const D1 = "driver-1";
const D2 = "driver-2";
const open = { id: "k1", driver_id: D1, lifted_at: null };
const lifted = { id: "k0", driver_id: D1, lifted_at: "2026-12-29T10:00:00Z" };
eq("no blocks", activeBlock([], D1), null);
eq("an open block on the current driver applies", activeBlock([open], D1)?.id, "k1");
eq("a lifted block doesn't", activeBlock([lifted], D1), null);
eq("lifted then blocked again: the new one", activeBlock([lifted, open], D1)?.id, "k1");
eq("a new driver starts with an open chat", activeBlock([open], D2), null);
eq("no driver on the trip: nothing blocked", activeBlock([open], null), null);

// --- Who may block.
const { canBlock } = web;
eq("traveller, driver assigned: may block", canBlock("client", D1), true);
eq("traveller, no driver yet: nobody to block", canBlock("client", null), false);
eq("driver: may block", canBlock("driver", D1), true);
eq("team: never blocks (they lift blocks)", canBlock("admin", D1), false);

// --- Reports.
const { cleanReport, REPORT_REASONS, REPORT_NOTE_MAX } = web;
eq("five reasons", [...REPORT_REASONS], ["harassment", "threats", "inappropriate", "off_platform", "other"]);
eq("a listed reason, no note", cleanReport("threats", ""), { reason: "threats", note: null });
eq("note is trimmed", cleanReport("other", "  rude  "), { reason: "other", note: "rude" });
eq("unknown reason refused", cleanReport("spam", "x"), { error: "Please choose a reason." });
eq("missing reason refused", cleanReport(undefined, undefined), { error: "Please choose a reason." });
eq("500 characters is fine", "reason" in cleanReport("other", "x".repeat(REPORT_NOTE_MAX)), true);
eq("501 characters refused", cleanReport("other", "x".repeat(REPORT_NOTE_MAX + 1)), { error: "Please keep the note under 500 characters." });
eq("a note that isn't text is ignored", cleanReport("other", { a: 1 }), { reason: "other", note: null });
const migration = src("supabase/migrations/20261230000073_chat_report_block.sql");
const dbReasons = migration.match(/reason in \(([^)]+)\)/)?.[1].split(",").map((x) => x.trim().replace(/'/g, ""));
eq("the database accepts exactly these reasons", dbReasons, [...REPORT_REASONS]);
ok("the database caps the note at 500", /char_length\(note\) <= 500/.test(migration));

// --- The apps say the same as the website.
for (const [name, app] of [["traveller app", clientApp], ["driver app", driverApp]]) {
  eq(`${name}: same reasons`, [...app.REPORT_REASONS], [...REPORT_REASONS]);
  eq(`${name}: same reason labels`, app.REPORT_REASON_LABELS, web.REPORT_REASON_LABELS);
  eq(`${name}: same rules text`, app.CHAT_RULES_TEXT, web.CHAT_RULES_TEXT);
  eq(`${name}: same note limit`, app.REPORT_NOTE_MAX, REPORT_NOTE_MAX);
  ok(`${name}: rules link to Terms §11 in English`, app.chatTermsUrl("en").endsWith("/terms#chat"));
  ok(`${name}: rules link to Terms §11 in Spanish`, app.chatTermsUrl("es").endsWith("/es/terminos#chat"));
}

// --- Wording: the rules prohibit abusive content and say what happens; Spanish is formal; brand rules.
const { CHAT_RULES_TEXT, REPORT_REASON_LABELS, SAFETY_MESSAGES, blockedNote } = web;
for (const w of ["abuse", "threats", "harassment", "hateful", "sexual", "contact details", "reported", "blocked", "suspend"]) {
  ok(`rules (EN) mention "${w}"`, CHAT_RULES_TEXT.en.includes(w));
}
for (const w of ["insultos", "amenazas", "acoso", "odio", "sexual", "datos de contacto", "reportar", "bloquear", "suspender"]) {
  ok(`rules (ES) mention "${w}"`, CHAT_RULES_TEXT.es.includes(w));
}
const informal = /\b(tú|tienes|puedes|eres|contacta|escribe|acepta)\b/i;
const spanish = [CHAT_RULES_TEXT.es, blockedNote("es", "client"), blockedNote("es", "driver"), blockedNote("es", "admin"), ...Object.values(REPORT_REASON_LABELS).map((l) => l.es)];
for (const s of spanish) ok(`formal Spanish (usted): "${s.slice(0, 40)}…"`, !informal.test(s));
const brand = /Costa Rica Travel Planner|La Familia M[aá]gica|Jorge|24\/7/i;
for (const s of [...spanish, CHAT_RULES_TEXT.en, ...Object.values(SAFETY_MESSAGES), blockedNote("en", "client")]) {
  ok(`no owner name or "24/7": "${s.slice(0, 40)}…"`, !brand.test(s));
}
ok("blocked note sends travellers and drivers to our team", blockedNote("en", "client").includes("contact our team") && blockedNote("es", "driver").includes("contacte a nuestro equipo"));
for (const m of [...Object.values(SAFETY_MESSAGES), "Please choose a reason.", "Please keep the note under 500 characters.", "Couldn't save. Please try again."]) {
  const es = localizeServerMessage(m, "es");
  ok(`Spanish for "${m}"`, typeof es === "string" && es !== m && !informal.test(es));
}

// --- Chat notifications never reach a suspended or rejected driver (2026-12-29).
const { notifyDriver } = rules;
eq("traveller writes, approved driver: notified", notifyDriver({ senderParty: "client", assignedDriverId: D1, kycStatus: "approved" }), true);
eq("team writes, approved driver: notified", notifyDriver({ senderParty: "admin", assignedDriverId: D1, kycStatus: "approved" }), true);
for (const k of ["suspended", "rejected", "pending", null, undefined]) {
  eq(`driver ${k}: not notified`, notifyDriver({ senderParty: "client", assignedDriverId: D1, kycStatus: k }), false);
}
eq("the driver's own message: not notified", notifyDriver({ senderParty: "driver", assignedDriverId: D1, kycStatus: "approved" }), false);
eq("no driver: nobody to notify", notifyDriver({ senderParty: "client", assignedDriverId: null, kycStatus: "approved" }), false);

// --- The server uses these rules.
const actions = src("src/app/chat/actions.ts");
ok("sendChat checks sendRefusal", /sendRefusal\(\{ party: ctx\.party, blocked: Boolean\(ctx\.block\), rulesAccepted: ctx\.rulesAccepted \}\)/.test(actions));
ok("the driver push / email goes through notifyDriver with the driver's kyc_status", /notifyDriver\(\{ senderParty: ctx\.party, assignedDriverId: b\.assigned_driver_id, kycStatus: d\?\.kyc_status \}\)/.test(actions));
ok("notifyOthers reads the driver's kyc_status", /from\("drivers"\)\.select\("kyc_status"\)\.eq\("id", b\.assigned_driver_id\)/.test(actions));
ok("report, block and rules run authorize() first", (actions.match(/const ctx = await authorize\(bookingId, viewer, lang\);/g) ?? []).length >= 5);
ok("reports alert the team (chat_report)", /sendTeamAlert\("chat_report"/.test(actions));
ok("the push never carries the note", !/push:[^\n]*note/.test(actions));
ok("the database refusal maps to the blocked note", /chat is blocked/.test(actions));
const route = src("src/app/api/v1/chat/[bookingId]/safety/route.ts");
ok("the apps' safety route starts with signedIn()", /const me = await signedIn\(\);\s+if \(me instanceof Response\) return me;/.test(route));
const box = src("src/components/ChatBox.tsx");
ok("website chat: Report and Block in the ⋯ menu", /reportChat\(/.test(box) && /blockChat\(/.test(box) && /MoreHorizontal/.test(box));
ok("website chat: rules card before the first message", /acceptChatRules\(/.test(box) && /CHAT_RULES_TEXT/.test(box));
ok("website chat: team can unblock from the booking page", /unblockChat\(/.test(box) && /Desbloquear/.test(box));
ok("website chat: no system dialogs", !/window\.confirm|confirm\(/.test(box.replace(/confirmed/g, "")));
const flagged = src("src/app/admin/flagged/page.tsx");
ok("Mensajes marcados lists reports and blocks", /from\("chat_reports"\)/.test(flagged) && /from\("chat_blocks"\)/.test(flagged) && /unblockChat/.test(flagged) && /handleReport/.test(flagged));

// A trip page with several rides has one chat box per ride, and travellers accept the rules once
// per TRIP: agreeing in one box must open the others without a reload (launch rehearsal, 2026-12-31).
ok("agreeing to the rules tells the other chat boxes on the page", /act\(\(\) => acceptChatRules\(bookingId, viewer, lang\), \(\) => window\.dispatchEvent\(new Event\(RULES_ACCEPTED_EVENT\)\)\)/.test(box));
ok("every chat box re-reads the chat from the server when another one was accepted", /window\.addEventListener\(RULES_ACCEPTED_EVENT, onAccepted\)/.test(box) && /window\.removeEventListener\(RULES_ACCEPTED_EVENT, onAccepted\)/.test(box));

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} chat report / block checks passed`);
