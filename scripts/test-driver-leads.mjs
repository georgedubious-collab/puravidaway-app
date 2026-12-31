/**
 * Driver requests and invitations (2026-12-01; src/lib/driverLeads.ts): the public form's checks,
 * phone numbers for WhatsApp, the invitation email and message, and the admin page's states.
 *
 *   npm run test:driver-leads        (Node 22.15+; Node runs the TypeScript directly)
 */
import { registerHooks } from "node:module";

// src/lib imports its neighbours without ".ts" (Next resolves them); Node needs the extension.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const d = await import("../src/lib/driverLeads.ts");

let pass = 0;
const failures = [];
const check = (name, ok) => (ok ? pass++ : failures.push(name));
const eq = (name, a, b) => check(`${name} (got ${JSON.stringify(a)})`, JSON.stringify(a) === JSON.stringify(b));

const form = (over = {}, langs = ["es", "en", "xx"]) => {
  const f = {
    lang: "es", full_name: "  Carlos   Mora Jiménez ", email: " Carlos.Mora@Gmail.com ", phone_code: "+506", phone: "8812 4410",
    home_area: "Arenal", vehicle: "suv", seats: "6", ict: "yes", phone_os: "ios", agree: "on", ...over,
  };
  return d.parseDriverLead((k) => f[k], (k) => (k === "languages" ? langs : []));
};

const ok = form();
check("valid form accepted", ok.ok);
eq("name tidied", ok.lead.full_name, "Carlos Mora Jiménez");
eq("email lower-cased and trimmed", ok.lead.email, "carlos.mora@gmail.com");
// Saved in international form with the picked country code (launch rehearsal 2026-12-31: a number
// without a code was accepted; it used to be saved as "88124410").
eq("phone saved with its country code", ok.lead.phone, "+50688124410");
eq("other code picked: the number typed with + is kept", form({ phone_code: "+52", phone: "+1 786 569 1734" }).lead.phone, "+17865691734");
eq("US code picked", form({ phone_code: "+1", phone: "786 569 1734" }).lead.phone, "+17865691734");
eq("00 typed counts as +", form({ phone_code: "+506", phone: "0044 7700 900123" }).lead.phone, "+447700900123");
eq("'Other' and no + → asked for the code", form({ phone_code: "other", phone: "8812 4410" }).problem, "phone");
eq("an older page without the picker: Costa Rica", form({ phone_code: undefined }).lead.phone, "+50688124410");
check("phone problem text asks for the country code", /código de país/.test(d.leadProblemText("phone", "es")) && /country code/.test(d.leadProblemText("phone", "en")));
eq("unknown language dropped", ok.lead.languages, ["es", "en"]);
eq("seats parsed", ok.lead.seats, 6);
eq("no vehicle → no seats needed", form({ vehicle: "none", seats: "" }).lead.seats, null);
eq("missing name", form({ full_name: " " }).problem, "name");
eq("bad email", form({ email: "carlos@" }).problem, "email");
eq("short phone", form({ phone: "1234" }).problem, "phone");
eq("unknown area", form({ home_area: "Mars" }).problem, "area");
eq("unknown vehicle", form({ vehicle: "bus" }).problem, "vehicle");
eq("seats 0", form({ seats: "0" }).problem, "seats");
eq("seats not a number", form({ seats: "seis" }).problem, "seats");
eq("ICT missing", form({ ict: "" }).problem, "ict");
eq("phone type missing", form({ phone_os: "" }).problem, "phone_os");
eq("must agree", form({ agree: undefined }).problem, "agree");
eq("English form", form({ lang: "en" }).lead.lang, "en");
check("problem text in Spanish", d.leadProblemText("agree", "es").startsWith("Por favor"));
check("problem text in English", d.leadProblemText("agree", "en").startsWith("Please"));

// --- Phone fields with a country code picker (src/lib/phone.ts, Jorge 2026-12-31) ---------------
{
  const p = await import("../src/lib/phone.ts");
  eq("codes: Costa Rica first, then US/Canada", p.PHONE_COUNTRIES.slice(0, 2).map((c) => c.code), ["+506", "+1"]);
  eq("17 codes, each once", new Set(p.PHONE_COUNTRIES.map((c) => c.code)).size, 17);
  eq("join: code + number", p.joinPhone("+506", " 8888  8888 "), "+506 8888 8888");
  eq("join: typed + kept whatever the code", p.joinPhone("+506", "+44 7700 900123"), "+44 7700 900123");
  eq("join: 00 becomes +", p.joinPhone("+1", "0044 7700 900123"), "+44 7700 900123");
  eq("join: no code (traveller) → as typed", p.joinPhone("", "8888 1234"), "8888 1234");
  eq("join: Other → as typed", p.joinPhone("other", "8888 1234"), "8888 1234");
  eq("join: unknown code ignored", p.joinPhone("+999", "8888 1234"), "8888 1234");
  eq("join: nothing typed → empty, even with a code", p.joinPhone("+506", "  "), "");
  eq("split: saved +506", p.splitPhone("+506 8888 8888", "+506"), { code: "+506", number: "8888 8888" });
  eq("split: saved without spaces", p.splitPhone("+50688888888", "+506"), { code: "+506", number: "88888888" });
  eq("split: +1", p.splitPhone("+1 786 569 1734", "+506"), { code: "+1", number: "786 569 1734" });
  eq("split: older number without code → fallback code", p.splitPhone("8888 8888", "+506"), { code: "+506", number: "8888 8888" });
  eq("split: unknown code → Other, whole number", p.splitPhone("+81 90 1234 5678", "+506"), { code: "other", number: "+81 90 1234 5678" });
  eq("split: nothing saved", p.splitPhone(null, "+506"), { code: "+506", number: "" });
  check("international: +506 8888 8888", p.isInternationalPhone("+506 8888 8888"));
  check("international: no + is not", !p.isInternationalPhone("8888 8888"));
  check("international: too short is not", !p.isInternationalPhone("+506 888"));
  check("traveller: empty phone is fine (optional)", p.travellerPhoneOk(""));
  check("traveller: no country code is fine", p.travellerPhoneOk("8888 1234"));
  check("traveller: too few digits refused", !p.travellerPhoneOk("12345"));
  check("traveller: too long refused", !p.travellerPhoneOk("+1 " + "5".repeat(30)));
}

eq("CR 8 digits get 506", d.waNumber("8812 4410"), "50688124410");
eq("+506 kept", d.waNumber("+506 8812-4410"), "50688124410");
eq("US number kept", d.waNumber("+1 (786) 569-1734"), "17865691734");
eq("too short → null", d.waNumber("12345"), null);
eq("display US", d.displayWhatsApp("17865691734"), "+1 786 569 1734");
eq("display CR", d.displayWhatsApp("50688124410"), "+506 8812 4410");

const lead = { full_name: "Carlos Mora", email: "carlos@example.com", phone: "88124410", phone_os: "ios", lang: "es" };
const mail = d.driverInviteEmail(lead, "+1 786 569 1734");
eq("email to the driver", mail.to, "carlos@example.com");
check("Spanish greeting", mail.lines[0] === "Hola Carlos:");
check("iPhone gets the TestFlight button", mail.button.url === d.DRIVER_APP_LINKS.ios && mail.links.length === 0);
check("explains TestFlight", mail.lines.some((l) => l.includes("TestFlight")));
check("tells them which email to sign in with", mail.lines.some((l) => l.includes("carlos@example.com")));
check("company WhatsApp in the email", mail.lines.some((l) => l.includes("+1 786 569 1734")));
const android = d.driverInviteEmail({ ...lead, phone_os: "android" }, "+1");
check("Android gets the APK button", android.button.url === d.DRIVER_APP_LINKS.android);
const unknown = d.driverInviteEmail({ ...lead, phone_os: null }, "+1");
check("unknown phone: both links", unknown.button.url === d.DRIVER_APP_LINKS.ios && unknown.links[0]?.url === d.DRIVER_APP_LINKS.android);
const en = d.driverInviteEmail({ ...lead, lang: "en" }, "+1");
check("English email for the English form", en.lines[0] === "Hi Carlos," && en.subject.startsWith("Your invitation"));
const all = [mail, android, unknown, en].flatMap((m) => [m.subject, ...m.lines]).join(" ");
check("brand separation: no owner or other company names", !/Travel Planner|Familia|Jorge/i.test(all));

const wa = d.driverInviteWhatsAppLink(lead);
check("WhatsApp link to the driver's number", wa.startsWith("https://wa.me/50688124410?text="));
check("WhatsApp text has the app link", decodeURIComponent(wa.split("text=")[1]).includes(d.DRIVER_APP_LINKS.ios));
eq("no phone → no WhatsApp link", d.driverInviteWhatsAppLink({ ...lead, phone: null }), null);

eq("new", d.leadView("new", false), "new");
eq("invited", d.leadView("invited", false), "invited");
eq("signed up wins over invited", d.leadView("invited", true), "registered");
eq("signed up without an invite", d.leadView("new", true), "registered");
eq("dismissed stays dismissed", d.leadView("dismissed", true), "dismissed");

// No bidding since 2026-12-19: drivers see each trip's fixed payout and ask for it; they don't set a price
// or send an offer. The "Drive with us" page and the invitation still said so (launch rehearsal, 2026-12-31).
{
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../src/components/site/pages/DriveWithUsPage.tsx", import.meta.url), "utf8");
  const bidding = /your offer|your own price|price you ask|su oferta|sus ofertas|su propio precio|precio que pide/i;
  check("Drive with us page: no 'set your price / send your offer'", !bidding.test(page));
  check("Drive with us page: says each trip shows what it pays", /shows what it pays/.test(page) && /muestra lo que se le paga/.test(page));
  check("invitation email: no 'send your offers'", !bidding.test(all) && !/your offers/i.test(all));
}

for (const f of failures) console.log(`✗ ${f}`);
console.log(`${pass} checks passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
