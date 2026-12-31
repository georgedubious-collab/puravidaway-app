/**
 * Cases for CRM part 3 (2026-11-12):
 *   - the refund calculator (src/lib/refundPolicy.ts): 24 h exactly, 23:59, no-show, team / driver
 *     cancel, weather, nothing received, the team's change needing a reason;
 *   - the one-tap WhatsApp messages (src/lib/whatsappMessages.ts): English and Spanish, encoded
 *     safely in the wa.me link, buttons that wait for a driver / a balance;
 *   - the cancellation emails and the team's "driver removed" alert (src/lib/cancellationMessages.ts):
 *     the driver's email never holds the traveller's details or any price;
 *   - the driver scorecard maths (src/lib/scorecard.ts);
 *   - customers (src/lib/customers.ts): the grouping key, tags, search text;
 *   - the manual booking form with a typed hotel reaches the same price as the website;
 *   - the team's trip edit (src/lib/bookingEdit.ts, 2026-11-12): refused on cancelled / completed
 *     bookings, admin-only actions, no price change unless chosen, an accepted offer kept, promo
 *     50/50, night premium, the messages (once each; the driver's without traveller details or price).
 *
 *   npm run test:crm        (Node 22.15+; Node runs the TypeScript directly)
 */
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const warn = console.warn;
console.warn = () => {};
const r = await import("../src/lib/refundPolicy.ts");
const wa = await import("../src/lib/whatsappMessages.ts");
const cm = await import("../src/lib/cancellationMessages.ts");
const sc = await import("../src/lib/scorecard.ts");
const cu = await import("../src/lib/customers.ts");
const places = await import("../src/lib/places.ts");
const trip = await import("../src/lib/tripRequest.ts");
const { quoteTransfer } = await import("../src/lib/pricing.ts");
const { BUILT_IN_CATALOG, seasonForYmd } = await import("../src/lib/catalogModel.ts");
const be = await import("../src/lib/bookingEdit.ts");
const { splitPayout } = await import("../src/lib/payout.ts");
console.warn = warn;

let passed = 0;
const failures = [];
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
const ok = (name, cond) => (cond ? passed++ : failures.push(name));

// --- Refund calculator ----------------------------------------------------------------------------
const PICKUP = "2026-12-01T15:00:00.000Z"; // 9:00 AM Costa Rica
const before = (ms) => new Date(Date.parse(PICKUP) - ms).toISOString();
const H = 3_600_000;
const trav = (askedAt, extra = {}) => r.refundByPolicy({ by: "traveller", pickupAt: PICKUP, askedAt, amountReceived: 120.5, ...extra });
eq("exactly 24 h before → full refund", trav(before(24 * H)), { refund: 120.5, rule: "free_24h", hoursBefore: 24 });
eq("23 h 59 min before → no refund", trav(before(24 * H - 60_000)).refund, 0);
eq("…rule: late", trav(before(24 * H - 60_000)).rule, "late_or_no_show");
eq("23:59:59.999 before → still no refund", trav(before(24 * H - 1)).refund, 0);
eq("3 days before → full refund", trav(before(72 * H)).refund, 120.5);
eq("no-show (asked early but didn't show) → no refund", trav(before(72 * H), { noShow: true }), { refund: 0, rule: "late_or_no_show", hoursBefore: 72 });
eq("after the pickup time → no refund", trav(before(-2 * H)).refund, 0);
eq("hours before after the pickup are negative", trav(before(-2 * H)).hoursBefore, -2);
eq("team cancels 1 h before → full refund", r.refundByPolicy({ by: "team", pickupAt: PICKUP, askedAt: before(H), amountReceived: 80 }), { refund: 80, rule: "we_cancelled", hoursBefore: 1 });
eq("driver cancels → full refund", r.refundByPolicy({ by: "driver", pickupAt: PICKUP, askedAt: before(H), amountReceived: 80 }).rule, "we_cancelled");
eq("weather → full refund proposed", r.refundByPolicy({ by: "weather", pickupAt: PICKUP, askedAt: before(H), amountReceived: 80 }), { refund: 80, rule: "weather", hoursBefore: 1 });
eq("cash booking, nothing received, early → $0", r.refundByPolicy({ by: "traveller", pickupAt: PICKUP, askedAt: before(48 * H), amountReceived: 0 }).refund, 0);
eq("card fee comes off an in-time refund", trav(before(48 * H), { cardFee: 5.6 }).refund, 114.9);
eq("card fee: the rule stays free_24h", trav(before(48 * H), { cardFee: 5.6 }).rule, "free_24h");
eq("card fee never makes a refund negative", r.refundByPolicy({ by: "traveller", pickupAt: PICKUP, askedAt: before(48 * H), amountReceived: 3, cardFee: 5 }).refund, 0);
eq("card fee: late cancellation still refunds nothing", trav(before(2 * H), { cardFee: 5.6 }).refund, 0);
eq("card fee is NOT taken off when the team cancels", r.refundByPolicy({ by: "team", pickupAt: PICKUP, askedAt: before(48 * H), amountReceived: 80, cardFee: 4 }).refund, 80);
eq("card fee is NOT taken off when the driver cancels", r.refundByPolicy({ by: "driver", pickupAt: PICKUP, askedAt: before(48 * H), amountReceived: 80, cardFee: 4 }).refund, 80);
eq("card fee is NOT taken off for weather", r.refundByPolicy({ by: "weather", pickupAt: PICKUP, askedAt: before(48 * H), amountReceived: 80, cardFee: 4 }).refund, 80);
eq("a negative card fee is ignored", trav(before(48 * H), { cardFee: -9 }).refund, 120.5);
eq("no pickup time: traveller → no automatic refund", r.refundByPolicy({ by: "traveller", pickupAt: null, askedAt: PICKUP, amountReceived: 50 }).refund, 0);
eq("money is rounded to cents", r.refundByPolicy({ by: "team", pickupAt: PICKUP, askedAt: PICKUP, amountReceived: 10.005 }).refund, 10.01);
eq("Costa Rica time typed → instant", r.crLocalToIso("2026-11-30T09:00"), "2026-11-30T15:00:00.000Z");
eq("instant → Costa Rica time box", r.isoToCrLocal("2026-11-30T15:00:00.000Z"), "2026-11-30T09:00");
eq("bad time box", r.crLocalToIso("30/11/2026 9:00"), null);
eq("refund equal to the policy needs no reason", r.refundProblem(120.5, 120.5, 120.5, "", "es"), null);
ok("changed refund without a reason is refused (ES)", /motivo/.test(r.refundProblem(60, 120.5, 120.5, "", "es") ?? ""));
eq("changed refund with a reason is fine", r.refundProblem(60, 120.5, 120.5, "Half the tour ran", "en"), null);
// "Mark refund as paid" (2026-12-19): never more than was received; a different amount needs a reason.
eq("refund paid = owed: fine, no reason", r.refundPaidProblem(100, 100, 120.5, "", "es"), null);
ok("refund paid above what was received is refused (ES)", /mayor que lo recibido/.test(r.refundPaidProblem(130, 100, 120.5, "typo fix", "es") ?? ""));
ok("…(EN)", /more than what was received/.test(r.refundPaidProblem(120.51, 120.5, 120.5, "", "en") ?? ""));
ok("refund paid differs from owed without a reason is refused", /motivo/.test(r.refundPaidProblem(90, 100, 120.5, "", "es") ?? ""));
eq("refund paid differs from owed with a reason is fine", r.refundPaidProblem(90, 100, 120.5, "Bank fee taken", "en"), null);
ok("unreadable amount is refused", r.refundPaidProblem(null, 100, 120.5, "", "es") !== null);
ok("zero is refused", r.refundPaidProblem(0, 100, 120.5, "", "es") !== null);
{
  const { readFileSync } = await import("node:fs");
  const crm = readFileSync(new URL("../src/app/admin/bookings/crmActions.ts", import.meta.url), "utf8");
  const mark = crm.slice(crm.indexOf("export async function markRefundPaid"));
  ok("markRefundPaid checks refundPaidProblem before saving", mark.indexOf("refundPaidProblem(") > 0 && mark.indexOf("refundPaidProblem(") < mark.indexOf('.from("booking_refunds").update('));
}
ok("refund above what was received is refused", /more than/.test(r.refundProblem(130, 120.5, 120.5, "goodwill", "en") ?? ""));
ok("unreadable amount is refused", Boolean(r.refundProblem(r.parseMoney("12,50"), 0, 20, "", "en")));
ok("every rule has words in both languages", ["free_24h", "late_or_no_show", "we_cancelled", "weather"].every((x) => r.ruleText(x, "es") && r.ruleText(x, "en")));

// --- WhatsApp messages ----------------------------------------------------------------------------
const facts = {
  lang: "en",
  guestName: "Emily Rose Smith",
  ref: "CRPT-10492",
  what: "SJO Airport → Manuel Antonio",
  when: "2026-12-01 · 9:00 AM",
  tripUrl: "https://www.costaricaprivatetransfers.com/trip/abc",
  driver: "Carlos",
  vehicle: wa.vehicleText({ make_model: "Toyota Hiace", year: 2021, color: "white", plate: "BCD123" }, "en"),
  sign: "Emily S.",
  amountDue: 0,
};
eq("vehicle as the trip page shows it", facts.vehicle, "Toyota Hiace 2021 · white · plate BCD123");
eq("vehicle in Spanish says placa", wa.vehicleText({ make_model: "Toyota Hiace", plate: "BCD123" }, "es"), "Toyota Hiace · placa BCD123");
const enConfirmed = wa.waMessage("driver_confirmed", facts);
ok("EN driver confirmed: first name, car, time, sign, link", ["Hi Emily!", "Carlos", "Toyota Hiace 2021", "9:00 AM", '"Emily S."', facts.tripUrl].every((s) => enConfirmed.includes(s)));
const es = { ...facts, lang: "es", when: "1 de diciembre de 2026 · 9:00 a. m.", vehicle: wa.vehicleText({ make_model: "Toyota Hiace", year: 2021, color: "blanco", plate: "BCD123" }, "es") };
const esConfirmed = wa.waMessage("driver_confirmed", es);
ok("ES driver confirmed uses usted and «»", esConfirmed.startsWith("¡Hola Emily!") && esConfirmed.includes("Su conductor") && esConfirmed.includes("«Emily S.»") && esConfirmed.includes("placa BCD123"));
ok("ES never uses tú forms", !/\b(tu|tus|te)\b/i.test(Object.values({ a: wa.waMessage("received", es), b: esConfirmed, c: wa.waMessage("day_before", es), d: wa.waMessage("looking_into_it", es) }).join(" ")));
const link = wa.waLink("+506 8888-1234", esConfirmed);
ok("wa.me link uses digits only", link.startsWith("https://wa.me/50688881234?text="));
eq("text survives the link (accents, «», →, &, emoji)", decodeURIComponent(new URL(link).searchParams.get("text")), esConfirmed);
const tricky = wa.waMessage("received", { ...facts, guestName: "Zoë & Ana #1", what: "A → B?x=1&y=2" });
eq("special characters are encoded, not broken", decodeURIComponent(new URL(wa.waLink("15551234567", tricky)).searchParams.get("text")), tricky);
ok("no raw & or # in the query", !/[&#\s]/.test(wa.waLink("15551234567", tricky).split("?text=")[1]));
eq("00 prefix dropped", wa.waDigits("00506 8888 1234"), "50688881234");
eq("too short is no number", wa.waLink("1234", "x"), null);
eq("no phone → no link", wa.waLink(null, "x"), null);
ok("driver buttons wait for a driver", Boolean(wa.waUnavailable("driver_confirmed", { ...facts, driver: null }, "es")) && Boolean(wa.waUnavailable("day_before", { ...facts, driver: null }, "en")));
ok("payment reminder waits for a balance", Boolean(wa.waUnavailable("payment_reminder", facts, "es")));
const pay = wa.waMessage("payment_reminder", { ...facts, amountDue: 145 });
ok("payment reminder shows the amount and trip link", pay.includes("$145.00") && pay.includes(facts.tripUrl));
ok("ES day-before reminder", wa.waMessage("day_before", es).includes("Le recordamos su viaje de mañana"));
ok("tours: no sign line", !wa.waMessage("driver_confirmed", { ...facts, sign: null }).includes("sign"));
ok("all five kinds have both labels", wa.WA_KINDS.every((k) => wa.waButtonLabel(k, "es") && wa.waButtonLabel(k, "en")));

// --- Cancellation emails ---------------------------------------------------------------------------
const tc = { lang: "en", guestName: "Emily Smith", ref: "CRPT-1", what: "SJO Airport → Manuel Antonio", when: "2026-12-01 · 9:00 AM", by: "team", amountReceived: 120, refundDue: 120, tripUrl: "https://x/trip/abc" };
const te = cm.travellerCancelEmail(tc);
ok("traveller email: subject, sorry, refund amount", te.subject === "Your booking CRPT-1 is cancelled" && te.lines.some((l) => l.includes("very sorry")) && te.lines.some((l) => l.includes("$120.00")));
const tes = cm.travellerCancelEmail({ ...tc, lang: "es", by: "traveller", refundDue: 0 });
ok("traveller email ES, late cancel: no refund line", tes.subject === "Su reserva CRPT-1 quedó cancelada" && tes.lines.some((l) => l.includes("no tiene reembolso")) && tes.lines.some((l) => l.includes("como nos pidió")));
ok("nothing received → no money line", !cm.travellerCancelEmail({ ...tc, amountReceived: 0, refundDue: 0 }).lines.some((l) => l.includes("$") || l.includes("policy")));
ok("weather → offers another date", cm.travellerCancelEmail({ ...tc, by: "weather" }).lines.some((l) => l.includes("another date")));
const de = cm.driverCancelEmail({ lang: "es", driverName: "Carlos Mora", ref: "CRPT-1", route: "Aeropuerto SJO → Manuel Antonio", when: "2026-12-01 · 9:00 a. m.", tripsUrl: "https://x/driver/trips" });
const deText = JSON.stringify(de);
ok("driver email in Spanish by default wording", de.subject.startsWith("Viaje cancelado") && de.lines[0] === "Hola Carlos:");
ok("driver email never holds traveller details or money", !/Emily|Smith|@|\+506|\$|USD|reembolso|refund|precio|price/i.test(deText));
const alert = cm.driverRemovedTeamEmail({ ref: "CRPT-1", route: "SJO → MA", when: "x", driver: "Carlos Mora", reason: "driver_dropped", reopened: true, replacedBy: null, bookingUrl: "https://x/admin/bookings/1" });
ok("team alert (Spanish) says the traveller was not told and the booking reopened", alert.lines.some((l) => l.includes("NO se le avisó")) && alert.lines.some((l) => l.includes("Abierta para conductores")) && alert.lines.some((l) => l.includes("el conductor canceló")));

// --- What a booking is called in a message (src/lib/bookingWhat.ts): a route, or the tour in the reader's language
{
  const bw = await import("../src/lib/bookingWhat.ts");
  const tourRow = { service_type: "day_tour", catalog_item_id: "dt2", origin: null, destination: null };
  eq("day tour, Spanish reader: the Spanish tour name", bw.bookingWhat(tourRow, BUILT_IN_CATALOG, "es"), "Caminata de vida silvestre en el Parque Nacional Manuel Antonio + catamarán con snorkel");
  eq("day tour, English reader: the English tour name", bw.bookingWhat(tourRow, BUILT_IN_CATALOG, "en"), "Manuel Antonio National Park Wildlife Walk + Catamaran Snorkel");
  eq("day tour: never an arrow", /→/.test(bw.bookingWhat(tourRow, BUILT_IN_CATALOG, "en") + bw.bookingWhat(tourRow, BUILT_IN_CATALOG, "es")), false);
  eq("unknown tour: a plain word, not an empty route or an internal id", [bw.bookingWhat({ ...tourRow, catalog_item_id: "gone-tour" }, BUILT_IN_CATALOG, "en"), bw.bookingWhat({ ...tourRow, catalog_item_id: null }, BUILT_IN_CATALOG, "es")], ["Tour", "Tour"]);
  eq("ride: the route with places in the reader's language", bw.bookingWhat({ service_type: "transfer", catalog_item_id: null, origin: "SJO Airport / San José", destination: "La Fortuna / Arenal" }, BUILT_IN_CATALOG, "es"), "Aeropuerto SJO / San José → La Fortuna / Arenal");
  eq("tourNames: both languages at once", bw.tourNames(BUILT_IN_CATALOG, "dt2"), { en: "Manuel Antonio National Park Wildlife Walk + Catamaran Snorkel", es: "Caminata de vida silvestre en el Parque Nacional Manuel Antonio + catamarán con snorkel" });
  const notices = (await import("node:fs")).readFileSync(new URL("../src/lib/crmNotices.ts", import.meta.url), "utf8");
  ok("cancellation and driver-removed notices name the booking through bookingWhat", /bookingWhat\(b, await getCatalog\(\), lang\)/.test(notices));
  ok("the team's Spanish 'driver removed' email keeps its language (Spanish footer)", /lang: mail\.lang/.test(notices));
  const eta = (await import("node:fs")).readFileSync(new URL("../src/lib/eta.ts", import.meta.url), "utf8");
  // The push and, since 2026-12-31, the email too are Spanish (the email used the English name, "en").
  ok("late-driver and no-location team alerts name a day tour instead of an empty route", /b\.service_type === "transfer" \? null : await getCatalog\(\)/.test(eta) && (eta.match(/bookingWhat\(b, tourCatalog, "es"\)/g) ?? []).length === 2 && !/bookingWhat\(b, tourCatalog, "en"\)/.test(eta));
  const chat = (await import("node:fs")).readFileSync(new URL("../src/app/chat/actions.ts", import.meta.url), "utf8");
  ok("the driver's 'new chat message' email greets in its own language", /tr\(lang, `Hi \$\{first \|\| "there"\},`, first \? `Hola \$\{first\},` : "Hola,"\)/.test(chat));
}

// --- Cancellation + refund wording for the traveller (launch rehearsal 2026-12-31) ------------------
{
  // In time, card: $259.00 paid − $7.54 card fee = $251.46, and the email says so with the numbers.
  const fee = cm.refundFeeTakenOff({ rule: "free_24h", policy: 251.46, due: 251.46, received: 259 });
  eq("fee taken off: paid − refund", fee, 7.54);
  eq("fee: none when the team changed the refund", cm.refundFeeTakenOff({ rule: "free_24h", policy: 251.46, due: 200, received: 259 }), 0);
  eq("fee: none when we cancelled (full refund)", cm.refundFeeTakenOff({ rule: "we_cancelled", policy: 259, due: 259, received: 259 }), 0);
  eq("fee: none on a late cancellation", cm.refundFeeTakenOff({ rule: "late_or_no_show", policy: 0, due: 0, received: 259 }), 0);
  const base = { ...tc, by: "traveller", amountReceived: 259, refundDue: 251.46, cardFee: fee };
  const en = cm.travellerCancelEmail(base);
  const es2 = cm.travellerCancelEmail({ ...base, lang: "es" });
  ok("EN: refund with the card fee explained in numbers", en.lines.some((l) => l.includes("We'll refund $251.46: the $259.00 you paid minus the $7.54 card-processing fee")));
  ok("ES: refund with the card fee explained in numbers", es2.lines.some((l) => l.includes("Le reembolsaremos $251.46: los $259.00 que pagó menos la comisión de procesamiento de la tarjeta de $7.54")));
  ok("the three numbers add up (paid − fee = refund)", Math.round(259 * 100) - Math.round(fee * 100) === Math.round(251.46 * 100));
  ok("EN/ES: cancelled as the traveller asked", en.lines[1].includes("as you asked") && es2.lines[1].includes("como nos pidió"));
  ok("EN/ES: still promises to say when it is sent", en.lines.some((l) => l.includes("let you know once it has been sent")) && es2.lines.some((l) => l.includes("le avisaremos cuando se haya enviado")));
  for (const m of [en, es2, cm.travellerCancelEmail(tc), cm.travellerCancelEmail({ ...tc, lang: "es" })]) {
    const all = m.lines.join(" ");
    ok(`${m.lang}: does not point to the (closed) trip chat`, !/trip chat|chat de su viaje/.test(all));
    ok(`${m.lang}: points to WhatsApp and replying to the email`, /WhatsApp/.test(all) && /(reply to this email|responda a este correo)/.test(all));
    ok(`${m.lang}: no 24/7`, !/24\/7/.test(all));
  }
  // The team cancels: the whole amount, no fee line.
  const team = cm.travellerCancelEmail({ ...tc, amountReceived: 259, refundDue: 259 });
  ok("team cancels: full refund, no card-fee wording", team.lines.some((l) => l.includes("We'll refund $259.00 to the way you paid")) && !team.lines.join(" ").includes("card-processing"));
  ok("team cancels ES: full refund", cm.travellerCancelEmail({ ...tc, lang: "es", amountReceived: 259, refundDue: 259 }).lines.some((l) => l.includes("Le reembolsaremos $259.00 por el mismo medio con que pagó")));
  // A refund the team changed by hand: no fee claimed.
  ok("refund changed by the team: amount only", !cm.travellerCancelEmail({ ...base, refundDue: 200, cardFee: 0 }).lines.join(" ").includes("card-processing"));
  // No-show: never "as you asked".
  const ns = cm.travellerCancelEmail({ ...base, refundDue: 0, cardFee: 0, noShow: true });
  const nsEs = cm.travellerCancelEmail({ ...base, lang: "es", refundDue: 0, cardFee: 0, noShow: true });
  ok("no-show EN: not 'as you asked'", !ns.lines.join(" ").includes("as you asked") && ns.lines[1].includes("could not find you at the pickup"));
  ok("no-show ES: not 'como nos pidió'", !nsEs.lines.join(" ").includes("como nos pidió") && nsEs.lines[1].includes("no pudimos encontrarle en el punto de recogida"));
  ok("no-show EN/ES: no refund under the policy", ns.lines.some((l) => l.includes("isn't refunded")) && nsEs.lines.some((l) => l.includes("no tiene reembolso")));
  ok("no-show flag only counts for the traveller", !cm.travellerCancelEmail({ ...tc, noShow: true }).lines[1].includes("could not find you"));

  // "Your refund has been sent" (when the team marks it paid, or Stripe's refund is recorded).
  const rs = { lang: "en", guestName: "Emily Smith", ref: "CRPT-1", amount: 251.46, method: "card", tripUrl: "https://x/trip/abc" };
  const sent = cm.refundSentEmail(rs);
  ok("refund sent EN (card)", sent.subject === "Your refund for CRPT-1 has been sent" && sent.lines[0] === "Hi Emily," && sent.lines[1].includes("Your refund of $251.46 for booking CRPT-1 has been sent to the way you paid") && sent.lines[1].includes("5 to 10 business days") && sent.button.url === "https://x/trip/abc");
  const sentEs = cm.refundSentEmail({ ...rs, lang: "es" });
  ok("refund sent ES (card, usted)", sentEs.subject === "Su reembolso de la reserva CRPT-1 fue enviado" && sentEs.lines[0] === "Hola Emily," && sentEs.lines[1].includes("Su reembolso de $251.46 de la reserva CRPT-1 fue enviado por el mismo medio con que pagó") && sentEs.lines[1].includes("5 a 10 días hábiles") && sentEs.lang === "es");
  ok("refund sent: SINPE", cm.refundSentEmail({ ...rs, method: "sinpe" }).lines[1].includes("by SINPE Móvil") && cm.refundSentEmail({ ...rs, lang: "es", method: "sinpe" }).lines[1].includes("por SINPE Móvil"));
  ok("refund sent: bank transfer", cm.refundSentEmail({ ...rs, method: "transfer" }).lines[1].includes("by bank transfer") && cm.refundSentEmail({ ...rs, lang: "es", method: "transfer" }).lines[1].includes("por transferencia bancaria"));
  ok("refund sent: cash", cm.refundSentEmail({ ...rs, method: "cash" }).lines[1].includes("in cash") && cm.refundSentEmail({ ...rs, lang: "es", method: "cash" }).lines[1].includes("en efectivo"));
  ok("refund sent: only a card refund talks about banks' 5 to 10 days", !cm.refundSentEmail({ ...rs, method: "sinpe" }).lines.join(" ").includes("5 to 10") && !cm.refundSentEmail({ ...rs, method: "cash" }).lines.join(" ").includes("5 to 10"));
  ok("refund sent: no trip chat, no 24/7", !/trip chat|chat de su viaje|24\/7/.test(sent.lines.join(" ") + sentEs.lines.join(" ")));
  ok("refund sent without a trip link: no button", !cm.refundSentEmail({ ...rs, tripUrl: null }).button);

  // The trip page's line for a cancelled booking, from the stored refund record.
  const rec = { amount_received: 259, refund_policy: 251.46, refund_rule: "free_24h", refund_due: 251.46, refund_paid_amount: null, refund_paid_on: null, refund_method: null };
  const due = cm.tripRefundNote("en", rec, "");
  eq("trip page: refund owed, with the fee", due, { state: "due", text: "Refund of $251.46 on its way to the way you paid ($259.00 paid, minus the $7.54 card-processing fee)." });
  eq("trip page ES: refund owed, with the fee", cm.tripRefundNote("es", rec, "").text, "Reembolso de $251.46 en camino por el mismo medio con que pagó ($259.00 pagados, menos la comisión de procesamiento de la tarjeta de $7.54).");
  const paidRec = { ...rec, refund_paid_amount: "251.46", refund_paid_on: "2026-12-31", refund_method: "card" };
  eq("trip page: refund sent", cm.tripRefundNote("en", paidRec, "2026-12-31"), { state: "sent", text: "Refund of $251.46 sent on 2026-12-31 ($259.00 paid, minus the $7.54 card-processing fee)." });
  eq("trip page ES: refund sent", cm.tripRefundNote("es", paidRec, "31 de diciembre de 2026").text, "Reembolso de $251.46 enviado el 31 de diciembre de 2026 ($259.00 pagados, menos la comisión de procesamiento de la tarjeta de $7.54).");
  eq("trip page: full refund (we cancelled)", cm.tripRefundNote("en", { ...rec, refund_policy: 259, refund_rule: "we_cancelled", refund_due: 259 }, "").text, "Refund of $259.00 on its way to the way you paid.");
  eq("trip page: a different amount was sent → that amount, no fee claim", cm.tripRefundNote("en", { ...paidRec, refund_paid_amount: 200 }, "2026-12-31").text, "Refund of $200.00 sent on 2026-12-31.");
  eq("trip page: no refund", cm.tripRefundNote("en", { ...rec, refund_policy: 0, refund_rule: "late_or_no_show", refund_due: 0 }, ""), { state: "no_refund", text: "No refund under our cancellation policy." });
  eq("trip page ES: no refund", cm.tripRefundNote("es", { ...rec, refund_policy: 0, refund_rule: "late_or_no_show", refund_due: 0 }, "").text, "Sin reembolso según nuestra política de cancelación.");
  eq("trip page: never paid → nothing more than 'Cancelled'", cm.tripRefundNote("en", { ...rec, amount_received: 0, refund_policy: 0, refund_due: 0 }, ""), { state: "none", text: "" });
  eq("trip page: no refund record → nothing", cm.tripRefundNote("en", null, ""), { state: "none", text: "" });

  // The push to the assigned driver's app: no traveller details, no money.
  const dp = cm.driverCancelPush("es", { ref: "CRPT-1", route: "Aeropuerto SJO → Manuel Antonio", when: "2026-12-01 · 9:00 a. m." });
  eq("driver push ES", dp, { title: "Viaje cancelado: CRPT-1", body: "Aeropuerto SJO → Manuel Antonio · 2026-12-01 · 9:00 a. m.\nYa no tiene que hacerlo." });
  eq("driver push EN", cm.driverCancelPush("en", { ref: "CRPT-1", route: "SJO Airport → Manuel Antonio", when: "2026-12-01 · 9:00 AM" }), { title: "Trip cancelled: CRPT-1", body: "SJO Airport → Manuel Antonio · 2026-12-01 · 9:00 AM\nYou no longer need to drive it." });
  ok("driver push never holds traveller details or money", !/Emily|Smith|@|\+506|\$|USD|reembolso|refund|precio|price/i.test(JSON.stringify(dp)));
  ok("driver push only for an approved driver", cm.pushCancelToDriver("approved") && !cm.pushCancelToDriver("suspended") && !cm.pushCancelToDriver("rejected") && !cm.pushCancelToDriver(null) && !cm.pushCancelToDriver(undefined));
}

// --- Driver removed / replaced (src/lib/driverChange.ts) + the ONE assignment sender ---------------
const dc = (await import("../src/lib/driverChange.ts")).driverChange;
const am = await import("../src/lib/assignmentMessages.ts");
// What updateBooking does for one save: the drop-out rules from driverChange, and the dispatch
// sender (shouldNotifyAssignment → assignmentMessages) for a new driver. Nothing else messages anyone.
const save = (beforeDriver, newDriver, status, reason) => {
  const c = dc({ beforeDriver, newDriver, status, reason });
  const ctx = {
    bookingId: "b1", ref: "CRPT-1", serviceType: "transfer", origin: "SJO Airport", destination: "Manuel Antonio",
    scheduledAt: "2026-12-01T15:00:00Z", payout: 120, viaOffer: false, siteUrl: "https://x",
    driver: { id: newDriver ?? "", fullName: "Andrea Rojas", email: "andrea@example.com", appLang: "es" },
    guest: { name: "Emily Smith", email: "emily@example.com", accessToken: "a".repeat(64), language: "en" },
  };
  const sent = newDriver && am.shouldNotifyAssignment(beforeDriver, newDriver) ? am.assignmentMessages(ctx).map((m) => m.kind) : [];
  return { c, sent, travellerMessages: sent.filter((k) => k.startsWith("traveller")).length + (c.tellTravellerNow ? 1 : 0) };
};
const unassign = save("d1", null, "confirmed", "driver_dropped");
eq("unassign (driver cancelled): back to open, NO traveller message, removed driver not emailed",
  [unassign.c.removed, unassign.c.status, unassign.c.reopened, unassign.travellerMessages, unassign.c.emailRemovedDriver, unassign.c.needsReason],
  ["d1", "pending_bids", true, 0, false, false]);
eq("unassign without a reason is refused", dc({ beforeDriver: "d1", newDriver: null, status: "confirmed", reason: "" }).needsReason, true);
const teamRemove = save("d1", null, "confirmed", "team");
eq("unassign (team decision): removed driver gets the 'reassigned' email; traveller still told nothing",
  [teamRemove.c.emailRemovedDriver, teamRemove.travellerMessages], [true, 0]);
const replace = save("d1", "d2", "confirmed", "team");
eq("replace: stays confirmed; ONE 'driver confirmed' (email + push) from the dispatch sender, nothing about the removal",
  [replace.c.removed, replace.c.status, replace.sent.filter((k) => k === "traveller_email").length, replace.sent.filter((k) => k === "traveller_push").length],
  ["d1", "confirmed", 1, 1]);
ok("driverChange no longer has its own 'driver confirmed' sender", !("sendDriverConfirmed" in replace.c));
eq("assign after an earlier drop-out → the same single 'driver confirmed'", save(null, "d2", "confirmed", "").sent.filter((k) => k === "traveller_email").length, 1);
eq("first manual assignment → the same single sender", save(null, "d2", "confirmed", "").sent, ["traveller_push", "traveller_email", "driver_push", "driver_email"]);
eq("same driver saved again: nothing sent, nothing removed", [save("d1", "d1", "confirmed", "").sent.length, save("d1", "d1", "confirmed", "").c.removed], [0, null]);
eq("unassign on a booking still waiting for payment keeps its status", dc({ beforeDriver: "d1", newDriver: null, status: "pending_payment", reason: "team" }).status, "pending_payment");
eq("assigning a driver to a job open for drivers confirms it", dc({ beforeDriver: null, newDriver: "d1", status: "pending_bids", reason: "" }).status, "confirmed");
eq("assigning a driver to a new request confirms it", dc({ beforeDriver: null, newDriver: "d1", status: "pending_payment", reason: "" }).status, "confirmed");
eq("re-saving an assigned booking left open for drivers confirms it", dc({ beforeDriver: "d1", newDriver: "d1", status: "pending_bids", reason: "" }).status, "confirmed");
eq("an assigned booking on the road keeps its status", dc({ beforeDriver: "d1", newDriver: "d1", status: "in_progress", reason: "" }).status, "in_progress");
const re = cm.driverReassignedEmail({ lang: "es", driverName: "Carlos Mora", ref: "CRPT-1", route: "Aeropuerto SJO → Manuel Antonio", when: "2026-12-01 · 9:00 a. m.", tripsUrl: "https://x/driver/trips" });
ok("reassigned email: Spanish, neutral, says they don't need to do it", re.subject.startsWith("Viaje reasignado: CRPT-1") && re.lines[0] === "Hola Carlos:" && re.lines[1].includes("fue reasignado. Ya no tiene que hacerlo") && re.lines[1].includes("hora de Costa Rica"));
ok("reassigned email: no reason, traveller details or money", !/Emily|Smith|@|\+506|\$|USD|precio|price|motivo|reason|canceló|equipo decidió/i.test(JSON.stringify(re).replace("https://x/driver/trips", "")));
ok("reassigned email in English for drivers who use English", cm.driverReassignedEmail({ lang: "en", driverName: null, ref: "CRPT-1", route: "A → B", when: "x", tripsUrl: "u" }).lines[1].includes("was reassigned"));

// --- Stale booking page (src/lib/bookingSave.ts, 2026-12-19) --------------------------------------
// A page opened before a driver marked the trip completed, another admin assigned someone, or the
// booking was cancelled must not write its old status / driver back.
{
  const { readFileSync } = await import("node:fs");
  const ph = await import("../src/lib/adminPhone.ts");
  const bs = await import("../src/lib/bookingSave.ts");
  const now = { status: "confirmed", assigned_driver_id: "d1", assigned_vehicle_id: "v1" };
  eq("assignment key", [bs.assignmentKey(now), bs.assignmentKey({ ...now, assigned_vehicle_id: null }), bs.assignmentKey({ ...now, assigned_driver_id: null, assigned_vehicle_id: null })], ["d1:v1", "d1:", ""]);
  eq("nothing changed since the page opened → save", bs.changedSinceOpened({ statusWas: "confirmed", assignmentWas: "d1:v1" }, now), false);
  eq("driver marked it completed meanwhile → refused", bs.changedSinceOpened({ statusWas: "confirmed", assignmentWas: "d1:v1" }, { ...now, status: "completed" }), true);
  eq("booking cancelled meanwhile → refused (no un-cancel)", bs.changedSinceOpened({ statusWas: "confirmed", assignmentWas: "d1:v1" }, { ...now, status: "cancelled" }), true);
  eq("another admin assigned a driver meanwhile → refused", bs.changedSinceOpened({ statusWas: "pending_bids", assignmentWas: "" }, { ...now, status: "pending_bids" }), true);
  eq("vehicle swapped meanwhile → refused", bs.changedSinceOpened({ statusWas: "confirmed", assignmentWas: "d1:v1" }, { ...now, assigned_vehicle_id: "v2" }), true);
  eq("booking gone → not a stale-page question", bs.changedSinceOpened({ statusWas: "confirmed", assignmentWas: "" }, null), false);
  eq("a form without the fields (sent before this change) is not checked", bs.changedSinceOpened({ statusWas: null, assignmentWas: null }, { ...now, status: "completed" }), false);
  eq("publish button sends what it saw", ph.publishFields("b1", { status: "confirmed", assigned_driver_id: null, assigned_vehicle_id: null }), [["id", "b1"], ["status", "pending_bids"], ["assignment", ""], ["status_was", "confirmed"], ["assignment_was", ""]]);

  // The assigned driver / vehicle is always in the list, even when no longer approved (⚠).
  const opts = [{ value: "d2:v2", label: "Ana — Hiace", problems: [] }];
  eq("current pairing missing → added first, marked", bs.keepCurrentOption(opts, "d1:v1", "Carlos — Rav4", "no aprobado"), [{ value: "d1:v1", label: "Carlos — Rav4", problems: ["no aprobado"] }, ...opts]);
  eq("current pairing already listed → unchanged", bs.keepCurrentOption(opts, "d2:v2", "x", "y"), opts);
  eq("nobody assigned → unchanged", bs.keepCurrentOption(opts, "", "x", "y"), opts);

  const actionsSrc = readFileSync(new URL("../src/app/admin/bookings/actions.ts", import.meta.url), "utf8");
  ok("updateBooking refuses a stale save before writing", actionsSrc.indexOf("changedSinceOpened(") > 0 && actionsSrc.indexOf("changedSinceOpened(") < actionsSrc.indexOf('.from("bookings")\n      .update('));
  const pageSrc = readFileSync(new URL("../src/app/admin/bookings/[id]/page.tsx", import.meta.url), "utf8");
  ok("booking page sends status_was and assignment_was", pageSrc.includes('name="status_was"') && pageSrc.includes('name="assignment_was"'));
  ok("booking page keeps the assigned driver in the list", pageSrc.includes("keepCurrentOption("));
  const dispatchSrc = readFileSync(new URL("../src/app/admin/dispatch/page.tsx", import.meta.url), "utf8");
  ok("dispatch Asignar sends status_was and assignment_was", dispatchSrc.includes('name="status_was"') && dispatchSrc.includes('name="assignment_was"'));
}

// --- Launch rehearsal 2026-12-31: the team's booking page must not silently damage a booking -------
{
  const { readFileSync } = await import("node:fs");
  const bs = await import("../src/lib/bookingSave.ts");
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

  // 1. "Cambiar recogida, destino y hora" from a stale tab (finding 1): the card sends a fingerprint
  //    of the booking it was shown; the server refuses when the database no longer matches.
  const shown = {
    status: "confirmed",
    origin: "SJO Airport",
    destination: "La Fortuna / Arenal",
    origin_coords: { id: "SJO", lat: 9.99, lng: -84.2 },
    destination_coords: { id: "Arenal", lat: 10.47, lng: -84.64 },
    scheduled_at: "2027-02-16T08:00:00-06:00",
    passenger_count: 2,
    vehicle_class: "sedan",
    total_price: 162,
    driver_payout: 129.6,
    flight_or_hotel_notes: null,
    driver_notes: null,
    pickup_place: null,
    assigned_driver_id: "d1",
  };
  const fp = bs.editFingerprint(shown);
  ok("edit fingerprint is a non-empty string", typeof fp === "string" && fp.length > 10);
  eq("same booking read again → same fingerprint (number / text money, UTC / Costa Rica time)", bs.editFingerprint({ ...shown, total_price: "162.00", driver_payout: "129.60", scheduled_at: "2027-02-16T14:00:00+00:00" }), fp);
  eq("nothing changed → the edit is not stale", bs.editIsStale(fp, shown), false);
  const changes = {
    "destination changed in another tab": { destination: "Manuel Antonio", destination_coords: { id: "ManuelAntonio", lat: 9.39, lng: -84.14 } },
    "only the map point changed": { origin_coords: { id: "custom", lat: 9.9, lng: -84.1 } },
    "pickup time changed": { scheduled_at: "2027-02-16T06:00:00-06:00" },
    "price changed": { total_price: 202 },
    "driver payout changed": { driver_payout: 161.6 },
    "passengers changed": { passenger_count: 5 },
    "vehicle category changed": { vehicle_class: "van" },
    "status changed (the driver started, an admin reopened it)": { status: "in_progress" },
    "another driver assigned": { assigned_driver_id: "d2" },
    "pickup details changed": { flight_or_hotel_notes: "AA 1234" },
    "message for the driver changed": { driver_notes: "gate 2" },
    "tour pickup place changed": { pickup_place: "Hotel X" },
  };
  for (const [name, patch] of Object.entries(changes)) eq(`${name} → stale, refused`, bs.editIsStale(fp, { ...shown, ...patch }), true);
  eq("a card that sends no fingerprint (page open since before this check) → refused, reload", [bs.editIsStale(null, shown), bs.editIsStale(undefined, shown), bs.editIsStale("", shown)], [true, true, true]);

  const editSrc = read("../src/app/admin/bookings/editActions.ts");
  const body = (name) => {
    const start = editSrc.indexOf(`export async function ${name}`);
    return editSrc.slice(start, editSrc.indexOf("\n}\n", start));
  };
  ok("the edit's loader refuses a stale card (preview and save both go through it)", /editIsStale\(seen, b\)/.test(editSrc) && body("previewBookingEdit").includes("load(bookingId, raw, lang, seen)") && body("saveBookingEdit").includes("load(bookingId, raw, lang, opts?.seen)"));
  const save = body("saveBookingEdit");
  ok("the final save checks again right before writing", save.lastIndexOf("editIsStale(") > 0 && save.lastIndexOf("editIsStale(") < save.indexOf('.from("bookings").update(patch)'));
  ok("the stale edit gets the same message as the status form", editSrc.includes("Esta reserva cambió desde que la abrió. Recargue la página.") && editSrc.includes("This booking changed since you opened it. Please reload the page."));
  const cardSrc = read("../src/app/admin/bookings/[id]/EditTripCard.tsx");
  ok("the card sends what it was shown with the review and with the save", cardSrc.includes("previewBookingEdit(p.bookingId, input, p.seen)") && /saveBookingEdit\(p\.bookingId, input, \{[^}]*seen: p\.seen/s.test(cardSrc));
  const pageSrc = read("../src/app/admin/bookings/[id]/page.tsx");
  ok("the booking page gives the card the fingerprint of what it shows", pageSrc.includes("seen={editFingerprint(b)}"));

  // 2. Reopening a cancelled booking (finding 2): refused while its refund is recorded as paid.
  const paid = { refund_paid_amount: 162 };
  eq("cancelled + refund paid → reopening refused", ["confirmed", "pending_bids", "pending_payment", "in_progress", "completed"].map((s) => bs.reopenBlockedByRefund("cancelled", s, paid)), [true, true, true, true, true]);
  eq("refund paid as text from the database → refused too", bs.reopenBlockedByRefund("cancelled", "confirmed", { refund_paid_amount: "162.00" }), true);
  eq("cancelled, refund owed but not paid → may be reopened", bs.reopenBlockedByRefund("cancelled", "confirmed", { refund_paid_amount: null }), false);
  eq("cancelled before refunds were recorded (no row) → may be reopened", bs.reopenBlockedByRefund("cancelled", "confirmed", null), false);
  eq("staying cancelled (saving notes) is not a reopening", bs.reopenBlockedByRefund("cancelled", "cancelled", paid), false);
  eq("a booking that isn't cancelled is not a reopening", bs.reopenBlockedByRefund("confirmed", "completed", paid), false);
  eq("is it a reopening?", [bs.isReopening("cancelled", "confirmed"), bs.isReopening("cancelled", "cancelled"), bs.isReopening("confirmed", "completed"), bs.isReopening(undefined, "confirmed")], [true, false, false, false]);
  const actionsSrc = read("../src/app/admin/bookings/actions.ts");
  const write = actionsSrc.indexOf('.from("bookings")\n      .update(');
  ok("updateBooking refuses the reopening before writing", actionsSrc.indexOf("reopenBlockedByRefund(") > 0 && actionsSrc.indexOf("reopenBlockedByRefund(") < write);
  ok("the refusal says what to do, in Spanish and English", /Deshacer «pagado»/.test(actionsSrc) && /Undo \\"paid\\"/.test(actionsSrc) && /reserva nueva/.test(actionsSrc) && /new booking/.test(actionsSrc));
  // A reopened booking starts clean: its old cancellation / refund row is removed after the save
  // (the history keeps it), so a second cancellation works its refund out afresh.
  const drop = actionsSrc.indexOf('.from("booking_refunds").delete()');
  ok("a reopened booking's old refund row is removed after the status is saved", drop > write && /if \(reopenedFromCancelled\)/.test(actionsSrc.slice(write, drop)));

  // 6. "Completado" before the pickup time asks first (it emails "How was your ride?" at once).
  const now = Date.parse("2026-12-30T23:30:00-06:00");
  eq("pickup in seven weeks → ask first", bs.pickupStillAhead("2027-02-16T08:00:00-06:00", now), true);
  eq("pickup an hour ago → no question", bs.pickupStillAhead("2026-12-30T22:30:00-06:00", now), false);
  eq("no pickup time / unreadable → no question", [bs.pickupStillAhead(null, now), bs.pickupStillAhead("soon", now)], [false, false]);
  ok("the status form asks before completing a trip whose pickup is ahead", /pickupStillAhead\(b\.scheduled_at, now\)/.test(pageSrc) && /kind: "equals" as const,\s*field: "status",\s*values: \["completed"\],/.test(pageSrc) && pageSrc.includes("¿Cómo estuvo su traslado?"));
  ok("the status form asks before reopening a cancelled booking", /b\.status === "cancelled"[\s\S]{0,200}kind: "changed" as const,\s*fields: \["status"\]/.test(pageSrc));

  // 8. Payments are Stripe (2026-11-20): no team text names Green Pay any more.
  const crmCards = read("../src/app/admin/bookings/[id]/CrmCards.tsx");
  const crmActions = read("../src/app/admin/bookings/crmActions.ts");
  ok("the refund texts no longer name Green Pay", !/Green ?Pay/i.test(pageSrc) && !/Green ?Pay/i.test(crmCards) && !/Green ?Pay/i.test(crmActions));
  ok("…and say where card refunds are made", /Stripe/.test(crmCards) && /Los reembolsos con tarjeta se hacen en Stripe/.test(pageSrc) && /Card refunds are made in Stripe/.test(pageSrc));
}

// --- Scorecard -----------------------------------------------------------------------------------
const NOW = new Date("2026-11-12T18:00:00Z");
const day = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const card = sc.scorecard(
  [
    { status: "completed", scheduled_at: day(2), late_alert_at: null, driver_payout: 100, driver_settled_at: day(1) },
    { status: "completed", scheduled_at: day(10), late_alert_at: day(10), driver_payout: "80.50", driver_settled_at: null },
    { status: "completed", scheduled_at: day(40), late_alert_at: null, driver_payout: 60.25, driver_settled_at: day(35) },
    { status: "completed", scheduled_at: day(-1), late_alert_at: null, driver_payout: 10, driver_settled_at: null }, // future: not in 30 days
    { status: "confirmed", scheduled_at: day(-3), late_alert_at: null, driver_payout: 999, driver_settled_at: day(1) },
    { status: "cancelled", scheduled_at: day(5), late_alert_at: day(5), driver_payout: 50, driver_settled_at: null },
  ],
  [{ stars: 5, comment: "Great" }, { stars: 4, comment: "" }, { stars: 3, comment: null }, { stars: 5, comment: " ok " }],
  [{ status: "accepted" }, { status: "declined" }, { status: "submitted" }, { status: "withdrawn" }, { status: "accepted" }],
  1,
  NOW,
);
eq("scorecard", card, {
  completed30: 2,
  completedAll: 4,
  ratingAvg: 4.25,
  ratingCount: 4,
  commentShare: 50,
  alerts: 1,
  onTimeShare: 75,
  dropOuts: 1,
  offersSent: 4,
  offersAccepted: 2,
  acceptShare: 50,
  paidOut: 160.25,
});
eq("empty scorecard has no made-up shares", sc.scorecard([], [], [], 0, NOW), {
  completed30: 0, completedAll: 0, ratingAvg: null, ratingCount: 0, commentShare: null, alerts: 0, onTimeShare: null,
  dropOuts: 0, offersSent: 0, offersAccepted: 0, acceptShare: null, paidOut: 0,
});

// --- Customers -----------------------------------------------------------------------------------
eq("key: email, trimmed and lower-case", cu.customerKey("  Emily@Example.COM ", "+1 555", "t1"), "emily@example.com");
eq("key: phone digits when no email", cu.customerKey("", "+506 8888-1234", "t1"), "tel:50688881234");
eq("key: the trip when neither", cu.customerKey(null, null, "t1"), "trip:t1");
eq("profile link round trip", cu.parseCustomerKey(cu.customerHref("ana+cr@example.com").split("/").pop()), "ana+cr@example.com");
eq("odd key refused", cu.parseCustomerKey("%E0%A4%A"), null);
eq("upper-case key refused", cu.parseCustomerKey("Ana@x.com"), null);
eq("tags cleaned", cu.cleanTags(" VIP, honeymoon ,,vip, Early flight "), ["VIP", "honeymoon", "Early flight"]);
eq("at most 12 tags", cu.cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`).join(",")).length, 12);
eq("long tag cut to 30", cu.cleanTags("x".repeat(50))[0].length, 30);
ok("VIP any case", cu.isVip(["vip"]) && !cu.isVip(["vipp"]));
ok("repeat = 2+ bookings not cancelled", cu.isRepeat({ bookings: 3, cancelled: 1 }) && !cu.isRepeat({ bookings: 2, cancelled: 1 }));
eq("search text can't change the query", cu.cleanCustomerSearch("ana),or(id.eq.1*"), "ana or id.eq.1");
eq("filters", cu.parseCustomerFilters({ q: "ana", sort: "spent", page: "3" }), { q: "ana", sort: "spent", page: 3 });
eq("bad page → 1", cu.parseCustomerFilters({ page: "-2" }).page, 1);
eq("customers link keeps search + sort", cu.customersHref({ q: "ana", sort: "spent", page: 1 }, { page: 2 }), "/admin/customers?q=ana&sort=spent&page=2");
eq("trip day ES", cu.tripDay("2026-12-01T03:00:00Z", "es"), "30 nov 2026");
eq("trip day EN", cu.tripDay("2026-12-01T15:00:00Z", "en"), "Dec 1, 2026");

// --- Manual booking: a typed hotel is priced exactly like on the website ----------------------------
const catalog = BUILT_IN_CATALOG;
const DATE = "2099-06-15";
const hotel = { id: "ChIJarenasDelMarTest01", label: "Arenas Del Mar Beachfront & Rainforest Resort", hub: "ManuelAntonio", lat: 9.383, lng: -84.144 };
const sjo = places.hubPlace("SJO");
const route = { km: 171, drivingMinutes: 205, totalMinutes: 205, ferries: 0 };
for (const pickupTime of ["09:00", "23:30"]) {
  // What the website shows (TransfersView: quoteTransfer with the Google route).
  const website = quoteTransfer({ origin: "SJO", destination: "ManuelAntonio", vehicleId: "sedan", stopIds: [], season: seasonForYmd(DATE, catalog), catalog, route, pax: 2, pickupTime });
  // What the team's form sends (same shared helper) and the server prices (priceItem, after resolveTransfer).
  const sent = { kind: "transfer", ...places.placeSpecFields(sjo, hotel), vehicleId: "sedan", stopIds: [], pax: 2, pickupTime, pricing: "fixed" };
  const spec = trip.parseSpec(sent);
  ok(`typed hotel accepted by the server's request check (${pickupTime})`, spec && spec.destinationPlace?.id === hotel.id && !spec.originPlace);
  const team = trip.priceItem(spec, DATE, catalog, route);
  eq(`typed hotel: team price = website price (${pickupTime})`, team.totalCents, website.totalCents);
  eq(`typed hotel: night part matches (${pickupTime})`, team.nightCents, website.nightCents);
}
const hubOnly = trip.priceItem(trip.parseSpec({ kind: "transfer", origin: "SJO", destination: "ManuelAntonio", vehicleId: "sedan", stopIds: [], pax: 2, pickupTime: "09:00" }), DATE, catalog, null);
const typed = trip.priceItem(trip.parseSpec({ kind: "transfer", ...places.placeSpecFields(sjo, hotel), vehicleId: "sedan", stopIds: [], pax: 2, pickupTime: "09:00" }), DATE, catalog, { ...route, km: 260, drivingMinutes: 300, totalMinutes: 300 });
ok("a longer real route costs more than the town-to-town price (the route is really used)", typed.totalCents > hubOnly.totalCents);
eq("the shared helper keeps hub picks as before (no typed place)", places.placeSpecFields(sjo, places.hubPlace("Arenal")), { origin: "SJO", destination: "Arenal" });
let threw = false;
try {
  trip.priceItem(trip.parseSpec({ kind: "transfer", ...places.placeSpecFields(sjo, hotel), vehicleId: "sedan", stopIds: [], pax: 2, pickupTime: "09:00" }), DATE, catalog, null);
} catch {
  threw = true;
}
ok("typed place without a route is refused (never priced as a guess)", threw);

// --- The team's trip edit (src/lib/bookingEdit.ts, 2026-11-12) ---------------------------------
{
  const { readFileSync } = await import("node:fs");
  const TODAY = "2099-06-01";
  for (const st of ["pending_payment", "pending_bids", "confirmed", "in_progress"]) ok(`edit allowed when ${st}`, be.canEditPlaces(st));
  for (const st of ["cancelled", "completed"]) ok(`edit refused when ${st}`, !be.canEditPlaces(st));

  const hotelA = { id: "ChIJhotelAAAAAAAA", label: "Hotel A" };
  const hotelB = { id: "ChIJhotelBBBBBBBB", label: "Hotel B" };
  const base = { date: "2099-06-15", time: "09:00", origin: { id: "hub:SJO", label: "SJO" }, destination: hotelA, notes: "AA 100", driverNotes: "" };
  ok("a ride edit is accepted", be.parseEditInput(base, "transfer", TODAY).ok);
  ok("past date refused", !be.parseEditInput({ ...base, date: "2099-05-31" }, "transfer", TODAY).ok);
  ok("same pickup and drop-off refused", !be.parseEditInput({ ...base, destination: base.origin }, "transfer", TODAY).ok);
  ok("made-up place id refused", !be.parseEditInput({ ...base, destination: { id: "x", label: "y" } }, "transfer", TODAY).ok);
  ok("phone number in the notes refused (the driver sees them)", !be.parseEditInput({ ...base, notes: "call +506 8888 7777" }, "transfer", TODAY).ok);
  ok("email in the driver message refused", !be.parseEditInput({ ...base, driverNotes: "ana@example.com" }, "transfer", TODAY).ok);
  ok("tour pickup place with a link refused", !be.parseEditInput({ date: "2099-06-15", time: "07:00", pickupPlace: "www.hotel.com" }, "day_tour", TODAY).ok);
  ok("tour pickup place over 120 characters refused", !be.parseEditInput({ date: "2099-06-15", time: "07:00", pickupPlace: "a".repeat(121) }, "day_tour", TODAY).ok);

  const booking = {
    id: "b1", booking_ref: "CRPT-1", status: "confirmed", service_type: "transfer", catalog_item_id: null,
    origin: "Juan Santamaría Airport (SJO)", destination: "Hotel A, Quepos",
    origin_coords: { lat: 9.9939, lng: -84.2088, place_id: "hub:SJO", town: "SJO", route: { km: 160, drivingMinutes: 190, totalMinutes: 190, ferries: 0 } },
    destination_coords: { lat: 9.43, lng: -84.16, place_id: hotelA.id, town: "ManuelAntonio" },
    sightseeing_stops: [], vehicle_class: "sedan", scheduled_at: "2099-06-15T09:00:00-06:00", passenger_count: 2,
    flight_or_hotel_notes: "AA 100", driver_notes: null, pickup_place: null, preferences: {}, sign_text: null, sign_hide_name: false,
    drive_minutes: 190, total_price: 200, night_premium: 0, driver_payout: 160, platform_fee: 40, company_costs: 0, pass_through: 0,
    cash_fee: 0, payment_mode: "full_100", promo_code: null, promo_discount: 0, claimed_at: null, assigned_driver_id: "d1", amount_paid: 0,
  };
  const same = be.parseEditInput(base, "transfer", TODAY).input;
  eq("nothing changed: no ends changed", be.changedEnds(booking, same), { origin: false, destination: false });
  eq("nothing changed: no changes", be.listChanges(booking, same, { origin: null, destination: null }), []);
  const moved = be.parseEditInput({ ...base, destination: hotelB, time: "23:00", notes: "AA 100 · lobby" }, "transfer", TODAY).input;
  eq("new drop-off detected by place id", be.changedEnds(booking, moved), { origin: false, destination: true });
  const changes = be.listChanges(booking, moved, { origin: null, destination: { text: "Hotel B, Manuel Antonio" } });
  eq("changes listed old → new", changes.map((c) => c.field), ["destination", "scheduled_at", "flight_or_hotel_notes"]);
  ok("a place / time change can move the price", be.affectsPrice(changes));
  ok("a notes-only change can't", !be.affectsPrice(changes.filter((c) => c.field === "flight_or_hotel_notes")));

  // New price, made exactly like a new booking: priceItem → promo → payout split.
  const sjo = places.hubPlace("SJO");
  const b2 = { id: hotelB.id, label: "Hotel B", hub: "ManuelAntonio", lat: 9.39, lng: -84.14 };
  const route = { km: 171, drivingMinutes: 205, totalMinutes: 205, ferries: 0 };
  const spec = be.specForBooking(booking, moved, sjo, b2);
  ok("the booking becomes a website ride spec (typed drop-off, same vehicle)", spec.kind === "transfer" && spec.destinationPlace?.id === hotelB.id && spec.vehicleId === "sedan" && !spec.originPlace);
  const priced = trip.priceItem(spec, "2099-06-15", catalog, route);
  {
    // A ride with the traveller's own stop (src/lib/customStops.ts): the edit keeps it and prices it
    // again from the detour the server measured on the new route, never as an unknown catalog stop.
    const own = { id: "custom-1", custom: true, name: "Rainmaker Park", place_id: "ChIJrainmakerAAAAAA", lat: 9.5, lng: -84.2, minutes: 60, detour_km: 14, detour_min: 30, price: 38 };
    const withOwn = be.specForBooking({ ...booking, sightseeing_stops: [own] }, moved, sjo, b2);
    eq("own stop: kept on the spec as place, name and minutes; no catalog stop made of it", [withOwn.stopIds, withOwn.customStops], [[], [{ id: own.place_id, label: "Rainmaker Park", minutes: 60 }]]);
    const measured = [{ id: own.place_id, label: own.name, lat: 9.5, lng: -84.2, minutes: 60, detourKm: 20, detourMin: 40 }];
    // 1 h × $20 + 20 km × $0.90 + 40 min × $10/h = $44.67 → $45.
    eq("own stop: 'use the new price' prices it on the new route", trip.priceItem(withOwn, "2099-06-15", catalog, route, measured).totalCents - priced.totalCents, 4500);
    let msg = "";
    try { trip.priceItem(withOwn, "2099-06-15", catalog, route, []); } catch (e) { msg = e.message; }
    ok("own stop: without the server's measurement the price is refused (and so kept)", /couldn't check the road distance for your stops/.test(msg));
    try { msg = ""; trip.priceItem(withOwn, "2099-06-15", catalog, route, [{ ...measured[0], detourMin: 120 }]); } catch (e) { msg = e.message; }
    ok("own stop: too far on the new route → refused with the 'message us' text (price kept with a warning)", /message us and we'll quote it/.test(msg));
  }
  const website = quoteTransfer({ origin: "SJO", destination: "ManuelAntonio", vehicleId: "sedan", stopIds: [], season: seasonForYmd("2099-06-15", catalog), catalog, route, pax: 2, pickupTime: "23:00" });
  eq("new price = the website's price for that ride and time", priced.totalCents, website.totalCents);
  ok("a 23:00 pickup carries the night premium", priced.nightCents > 0);
  const noPromo = be.editPromoLine(booking, { kind: "transfer", totalCents: priced.totalCents, passThroughCents: 0, companyCostCents: 0 }, null, catalog);
  eq("no promo code: no discount", noPromo.discountCents, 0);
  const m = be.newMoney(booking, priced, noPromo, catalog, false);
  const split = splitPayout(priced.totalCents, priced.passThroughCents, catalog, priced.companyCostCents);
  eq("payout from the usual split (20% commission)", Math.round(m.driver_payout * 100), split.payoutCents);
  eq("payout + our share = price", Math.round((m.driver_payout + m.platform_fee) * 100), Math.round(m.total_price * 100));
  eq("night premium recorded", m.night_premium, priced.nightCents / 100);
  eq("keep the price: nothing in the money update", be.moneyPatch(be.currentMoney(booking), be.currentMoney(booking)), {});
  const mp = be.moneyPatch(be.currentMoney(booking), m);
  ok("use the new price: total and payout in the update", "total_price" in mp && "driver_payout" in mp);

  // Accepted offer: the amount stays unless the team updates it.
  const offered = { ...booking, claimed_at: "2099-06-01T10:00:00Z", driver_payout: 150, platform_fee: 50 };
  ok("accepted offer detected", be.hasAcceptedOffer(offered) && !be.hasAcceptedOffer(booking));
  const kept = be.newMoney(offered, priced, noPromo, catalog, true);
  eq("accepted offer kept as the payout", kept.driver_payout, 150);
  eq("…our share takes the difference", Math.round(kept.platform_fee * 100), Math.round(kept.total_price * 100) - 15000);
  eq("…or updated from the usual split when asked", Math.round(be.newMoney(offered, priced, noPromo, catalog, false).driver_payout * 100), split.payoutCents);

  // Promo code: same rule as a new booking, split 50/50.
  const promoBooking = { ...booking, promo_code: "SUMMER10", promo_discount: 18 };
  const item = { kind: "transfer", totalCents: priced.totalCents, passThroughCents: 0, companyCostCents: 0, boatCents: priced.boatCents };
  const line = be.editPromoLine(promoBooking, item, { discount_type: "percent", value: 10, applies_to: "both" }, catalog);
  eq("percent code applies to the new price", line.discountCents, Math.round(priced.totalCents * 0.1));
  eq("discount split 50/50 (driver's half rounded down)", [line.driverCents, line.platformCents], [Math.floor(line.discountCents / 2), line.discountCents - Math.floor(line.discountCents / 2)]);
  const pm = be.newMoney(promoBooking, priced, line, catalog, false);
  eq("promo: traveller pays price − discount", Math.round(pm.total_price * 100), priced.totalCents - line.discountCents);
  eq("promo: driver gives up half", Math.round(pm.driver_payout * 100), split.payoutCents - line.driverCents);
  eq("deleted code: the old discount is kept", be.editPromoLine(promoBooking, item, null, catalog).discountCents, 1800);
  // A fixed-amount code (2026-12-19): an edit never gives more discount than the booking already had
  // (a $30 code split over two rides gave this ride $10; re-applying it to one ride would give $30).
  const fixed = { discount_type: "fixed", value: 30, applies_to: "both" };
  const splitRide = { ...booking, promo_code: "WELCOME30", promo_discount: 10 };
  eq("fixed code over two rides: the edit keeps this ride's $10, not the full $30", be.editPromoLine(splitRide, item, fixed, catalog).discountCents, 1000);
  const fixedLine = be.editPromoLine(splitRide, item, fixed, catalog);
  eq("…still split 50/50", [fixedLine.driverCents, fixedLine.platformCents], [500, 500]);
  eq("fixed code on a cheaper new ride: capped by what the new ride allows", be.editPromoLine({ ...splitRide, promo_discount: 30 }, { ...item, totalCents: 2000 }, fixed, catalog).discountCents,
    Math.min(3000, be.editPromoLine({ ...splitRide, promo_discount: 99999 }, { ...item, totalCents: 2000 }, fixed, catalog).discountCents));
  eq("percent code: unchanged (follows the new price, even above the old discount)", be.editPromoLine({ ...promoBooking, promo_discount: 1 }, item, { discount_type: "percent", value: 10, applies_to: "both" }, catalog).discountCents, Math.round(priced.totalCents * 0.1));

  // A job whose listed payout was kept (migration 0068): the edit moves it to the new usual split,
  // so reopening the job later doesn't bring back the old (maybe higher than the new price) payout.
  eq("listed payout follows the new suggested payout", be.listedPayoutPatch({ listed_payout: 160 }, m), { listed_payout: m.driver_payout });
  eq("no listed payout: nothing", be.listedPayoutPatch({ listed_payout: null }, m), {});
  eq("listed payout already right: nothing", be.listedPayoutPatch({ listed_payout: m.driver_payout }, m), {});
  eq("price kept: nothing", be.listedPayoutPatch({ listed_payout: 160 }, null), {});
  {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/app/admin/bookings/editActions.ts", import.meta.url), "utf8");
    ok("the save writes listedPayoutPatch from the usual-split price", src.includes("listedPayoutPatch(b, plan.price.update)"));
    ok("the edit reads listed_payout", be.EDITABLE_BOOKING_COLS.includes("listed_payout"));
  }
  ok("cash booking: the cash fee follows the new price",be.newMoney({ ...booking, payment_mode: "cash_driver" }, priced, noPromo, catalog, false).cash_fee > 0);

  // Day tour: the pickup place is free text; only the date / time can move the price.
  const tour = { ...booking, service_type: "day_tour", catalog_item_id: catalog.dayTours[0].id, vehicle_class: null, origin: null, destination: null, origin_coords: null, destination_coords: null, pickup_place: "Hotel Uno" };
  const tin = be.parseEditInput({ date: "2099-06-15", time: "09:00", pickupPlace: "Hotel Dos" }, "day_tour", TODAY).input;
  eq("tour: pickup place change listed", be.listChanges(tour, tin, { origin: null, destination: null }).map((c) => c.field), ["pickup_place"]);
  ok("tour spec for re-pricing", be.specForBooking(tour, tin, null, null)?.kind === "day_tour");

  // Reminders go out again only when the new pickup is more than 28 h away.
  const NOW = Date.parse("2099-06-10T12:00:00Z");
  eq("moved far ahead: reminders reset", be.scheduleResets(changes, "2099-06-15T23:00:00-06:00", NOW), { late_alert_at: null, reminder_traveller_at: null, reminder_driver_at: null });
  eq("moved to within 28 h: reminders not sent twice", be.scheduleResets(changes, "2099-06-11T08:00:00-06:00", NOW), { late_alert_at: null });
  eq("time unchanged: nothing reset", be.scheduleResets(changes.filter((c) => c.field !== "scheduled_at"), "2099-06-15T23:00:00-06:00", NOW), {});

  // Messages: once each; the driver's never hold the traveller's contact or price.
  const ctx = {
    bookingId: "b1", ref: "CRPT-1", serviceType: "transfer", tourName: null,
    origin: booking.origin, destination: "Hotel B, Manuel Antonio", scheduledAt: "2099-06-15T23:00:00-06:00", changes,
    price: { before: 200, after: 230 }, payout: { before: 160, after: 184 },
    driver: { id: "d1", fullName: "Carlos Mora", email: "carlos@example.com", appLang: null },
    guest: { name: "Ana Smith", email: "ana@example.com", accessToken: "tok", language: "en" },
    siteUrl: "https://example.com",
  };
  const msgs = be.bookingEditMessages(ctx);
  eq("one traveller email, one driver push, one driver email", msgs.map((x) => x.kind), ["traveller_email", "driver_push", "driver_email"]);
  eq("nothing when nothing changed", be.bookingEditMessages({ ...ctx, changes: [] }).length, 0);
  eq("no driver assigned: only the traveller", be.bookingEditMessages({ ...ctx, driver: null }).map((x) => x.kind), ["traveller_email"]);
  const tr = msgs[0].email;
  ok("traveller email in English with the new price and trip link", tr.lang === "en" && tr.lines.some((l) => l.includes("$230.00")) && tr.button?.url.endsWith("/trip/tok"));
  ok("traveller email never names the driver's payout", !JSON.stringify(tr).includes("184"));
  const trEs = be.bookingEditMessages({ ...ctx, guest: { ...ctx.guest, language: "es" } })[0].email;
  ok("traveller email in Spanish (usted) when they booked in Spanish", trEs.lang === "es" && trEs.subject.startsWith("Actualizamos su reserva") && trEs.lines.some((l) => l.startsWith("Destino")));
  const driverText = JSON.stringify(msgs.slice(1));
  ok("driver messages in Spanish by default", msgs[2].email.lang === "es" && msgs[1].message.title.startsWith("Cambio en el viaje"));
  ok("driver messages never hold the traveller's name, email or price", !/Ana|ana@example\.com|\$230|\$200\b/.test(driverText));
  ok("driver email shows their new payout", msgs[2].email.lines.some((l) => l.includes("$184.00")));
  ok("driver in English when their app is in English", be.bookingEditMessages({ ...ctx, driver: { ...ctx.driver, appLang: "en" } })[2].email.subject.startsWith("Ride CRPT-1 changed"));
  ok("no message names the owner or the other brands", !/Travel Planner|Familia M[aá]gica|Jorge/i.test(JSON.stringify(msgs)));

  // The server actions: admin-only, refused on cancelled / completed, sent once, price only when chosen.
  const src = readFileSync(new URL("../src/app/admin/bookings/editActions.ts", import.meta.url), "utf8");
  const fnBody = (name) => {
    const start = src.indexOf(`export async function ${name}`);
    return src.slice(start, src.indexOf("\n}\n", start));
  };
  for (const fn of ["previewBookingEdit", "saveBookingEdit"]) {
    const body = fnBody(fn);
    const role = body.indexOf('await requireRole("admin"');
    ok(`${fn} checks the admin role before anything else`, role > 0 && role < body.indexOf("load(") && role < body.indexOf("getTeamLang"));
  }
  ok("save refuses cancelled / completed in the update itself", src.includes('.not("status", "in", "(completed,cancelled)")'));
  ok("save touches money only when the team chose the new price", src.includes("...(money ? moneyPatch(before, money) : {})") && src.includes('opts?.priceChoice === "new"'));
  eq("save sends the notices once (one after())", (fnBody("saveBookingEdit").match(/after\(/g) ?? []).length, 1);
  ok("the edit card is shown only when the booking can be edited", readFileSync(new URL("../src/app/admin/bookings/[id]/page.tsx", import.meta.url), "utf8").includes("canEditPlaces(b.status) && (b.service_type"));
}

// --- The booking page on a phone (2026-11-13): the sticky action bar (src/lib/adminPhone.ts) ------
{
  const { readFileSync } = await import("node:fs");
  const ph = await import("../src/lib/adminPhone.ts");
  const NOW = Date.parse("2026-11-13T10:00:00-06:00");
  const iso = (ms) => new Date(ms).toISOString();
  const base = { status: "pending_payment", assigned_driver_id: null, driver_payout: 325.6, scheduled_at: iso(NOW + 24 * 3600000), posting_closes_at: null, en_route_at: null };
  const ctx = { openOffers: 0, now: NOW, hasWhatsApp: true, canEdit: true };
  eq("paid new request, no driver, not posted → Publicar", ph.primaryAction(base, ctx), "publish");
  eq("confirmed without a driver → Publicar", ph.primaryAction({ ...base, status: "confirmed" }, ctx), "publish");
  eq("no payout → can't post: Asignar", ph.primaryAction({ ...base, driver_payout: null }, ctx), "assign");
  eq("pickup passed → Asignar", ph.primaryAction({ ...base, scheduled_at: iso(NOW - 60000) }, ctx), "assign");
  const closed = { ...base, status: "pending_bids", posting_closes_at: iso(NOW - 60000) };
  const open = { ...base, status: "pending_bids", posting_closes_at: iso(NOW + 30 * 60000) };
  eq("posting closed, no offers → Volver a publicar", ph.primaryAction(closed, ctx), "repost");
  eq("offers waiting → Ver ofertas (closed)", ph.primaryAction(closed, { ...ctx, openOffers: 2 }), "offers");
  eq("offers waiting → Ver ofertas (open)", ph.primaryAction(open, { ...ctx, openOffers: 1 }), "offers");
  eq("open posting, no offers yet → Asignar", ph.primaryAction(open, ctx), "assign");
  const assigned = { ...base, status: "confirmed", assigned_driver_id: "d1" };
  eq("with a driver → WhatsApp messages", ph.primaryAction(assigned, ctx), "whatsapp");
  eq("…no number → nothing big", ph.primaryAction(assigned, { ...ctx, hasWhatsApp: false }), "none");
  eq("cancelled / completed → nothing big", [ph.primaryAction({ ...base, status: "cancelled" }, ctx), ph.primaryAction({ ...assigned, status: "completed" }, ctx)], ["none", "none"]);
  eq("secondary: assign + change pickup", ph.secondaryActions(base, ctx), ["assign", "edit"]);
  eq("secondary: no duplicate assign when it's the big button", ph.secondaryActions({ ...base, driver_payout: null }, ctx), ["edit"]);
  eq("secondary: not editable → no change-pickup", ph.secondaryActions(base, { ...ctx, canEdit: false }), ["assign"]);
  const soon = { ...assigned, scheduled_at: iso(NOW + 60 * 60000) };
  eq("secondary: live trip → Ver en el mapa", ph.secondaryActions(soon, ctx), ["assign", "edit", "map"]);
  eq("secondary: cancelled → none", ph.secondaryActions({ ...base, status: "cancelled" }, ctx), []);

  eq("publish = the status form with pending_bids and nobody (+ what it saw)", ph.publishFields("b1", { status: "pending_payment", assigned_driver_id: null, assigned_vehicle_id: null }).slice(0, 3), [["id", "b1"], ["status", "pending_bids"], ["assignment", ""]]);
  eq("attention next steps", [ph.nextStep(base, 0, NOW), ph.nextStep(closed, 2, NOW), ph.nextStep(closed, 0, NOW), ph.nextStep(open, 0, NOW), ph.nextStep({ ...base, driver_payout: null }, 0, NOW)],
    ["publish", "choose_offer", "repost", "waiting", "assign"]);
  eq("next step words (Spanish first)", [ph.nextStepText("publish", "es"), ph.nextStepText("choose_offer", "es"), ph.nextStepText("repost", "en")],
    ["Publicar para conductores", "Elegir una oferta", "Post it again"]);

  // "Publicar para conductores" reuses the existing posting path: the booking page's updateBooking
  // (driver alerts when the status becomes pending_bids) and the database trigger (1-hour window).
  const page = readFileSync(new URL("../src/app/admin/bookings/[id]/page.tsx", import.meta.url), "utf8");
  const bar = page.slice(page.indexOf('primary === "publish"'), page.indexOf('primary === "repost"'));
  ok("publish button sends updateBooking with publishFields", bar.includes("action={updateBooking}") && bar.includes("publishFields(b.id, b)"));
  ok("publish asks first, in the page (no window.confirm)", bar.includes('kind: "always"') && !page.includes("window.confirm"));
  const actions = readFileSync(new URL("../src/app/admin/bookings/actions.ts", import.meta.url), "utf8");
  ok("updateBooking alerts the drivers when a booking is posted", /status === "pending_bids" && before && before\.status !== "pending_bids"\) \{\s*after\(\(\) => notifyDriversOfJobs\(\[id\]\)\)/.test(actions));
  ok("updateBooking keeps the amount and notes when they aren't sent", actions.includes('fd.has("amount_paid")') && actions.includes('fd.has("admin_notes")'));
  const mig = readFileSync(new URL("../supabase/migrations/20261112000054_posting_window.sql", import.meta.url), "utf8");
  ok("the database opens the 1-hour window whatever path posts it", mig.includes("new.posting_closes_at := now() + interval '1 hour'"));
  ok("repost button uses the existing repostJob", page.slice(page.indexOf('primary === "repost"')).includes("action={repostJob}"));
  ok("the sticky bar sits above the tab bar, phones only", page.includes("sticky bottom-[calc(60px+env(safe-area-inset-bottom))]") && page.includes("lg:hidden"));
  const server = readFileSync(new URL("../src/lib/adminBookingsServer.ts", import.meta.url), "utf8");
  ok("Por atender filters on both statuses", server.includes('status === "to_act") out = out.in("status", [...TO_ACT_STATUSES])'));
}

console.log(`${passed} checks passed, ${failures.length} failed`);
for (const f of failures) console.log("  ✗ " + f);
process.exit(failures.length ? 1 : 0);
