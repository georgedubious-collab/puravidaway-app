/**
 * Driver requests and invitations (2026-12-01; src/lib/driverLeads.ts): the public form's checks,
 * phone numbers for WhatsApp, the invitation email and message, and the admin page's states.
 *
 *   npm run test:driver-leads        (Node 22.15+; Node runs the TypeScript directly)
 */
const d = await import("../src/lib/driverLeads.ts");

let pass = 0;
const failures = [];
const check = (name, ok) => (ok ? pass++ : failures.push(name));
const eq = (name, a, b) => check(`${name} (got ${JSON.stringify(a)})`, JSON.stringify(a) === JSON.stringify(b));

const form = (over = {}, langs = ["es", "en", "xx"]) => {
  const f = {
    lang: "es", full_name: "  Carlos   Mora Jiménez ", email: " Carlos.Mora@Gmail.com ", phone: "8812 4410",
    home_area: "Arenal", vehicle: "suv", seats: "6", ict: "yes", phone_os: "ios", agree: "on", ...over,
  };
  return d.parseDriverLead((k) => f[k], (k) => (k === "languages" ? langs : []));
};

const ok = form();
check("valid form accepted", ok.ok);
eq("name tidied", ok.lead.full_name, "Carlos Mora Jiménez");
eq("email lower-cased and trimmed", ok.lead.email, "carlos.mora@gmail.com");
eq("phone kept as digits", ok.lead.phone, "88124410");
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
