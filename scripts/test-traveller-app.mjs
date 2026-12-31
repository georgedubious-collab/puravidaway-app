/**
 * Cases for the traveller app (apps/client) and the cancellation wording travellers read.
 *
 *   npm run test:traveller-app        (Node 22.15+; Node runs the TypeScript directly)
 *
 * 1. Price answers are remembered for 10 minutes at most and forgotten at once when the server
 *    says a price changed (apps/client/src/priceCache.ts). Before 2026-12-19 they were kept for
 *    as long as the app was open: after a price change every request was refused until the app
 *    was force-closed.
 * 2. A cancelled booking's payment box never asks to pay and never says "Paid"
 *    (apps/client/src/paymentCard.ts, used by screens/TripDetail.tsx).
 * 3. Customer text never promises free cancellation (a card refund keeps the card processing
 *    fee) and gives the fee as "usually about 3% to 6%", in the website and the app.
 * 4. Explore skips "Plan your ride" once a drop-off is chosen: the vehicles open with the date
 *    panel on top (apps/client/src/exploreFlow.ts, used by screens/Home.tsx and PlaceSearch.tsx).
 * 5. After "Cancel request" the request screen says "Request cancelled", never "Payment received",
 *    and a refusal to cancel is shown in the traveller's language
 *    (apps/client/src/checkoutState.ts, used by screens/Checkout.tsx).
 * 6. A cancelled booking's trip screen says it is cancelled and shows the refund line the website's
 *    trip page shows (appRefundNote in src/lib/cancellationMessages.ts, sent by
 *    src/lib/travellerTrips.ts; cancelledNote in apps/client/src/paymentCard.ts).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const cache = await import("../apps/client/src/priceCache.ts");
const card = await import("../apps/client/src/paymentCard.ts");

let passed = 0;
const failures = [];
const check = (name, got, want) => {
  if (got === want) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};

// --- 1. Price answers: 10 minutes at most, cleared when the server reprices.
let clock = 1_000_000;
const c = cache.priceCache(cache.PRICE_CACHE_MS, () => clock);
check("10 minutes", cache.PRICE_CACHE_MS, 10 * 60 * 1000);
check("empty", c.get("a"), undefined);
c.set("a", 100);
check("fresh answer reused", c.get("a"), 100);
clock += 9 * 60 * 1000;
check("9 minutes later still reused", c.get("a"), 100);
clock += 60 * 1000;
check("10 minutes later forgotten", c.get("a"), undefined);
c.set("a", 120);
c.set("b", 200);
c.clear();
check("cleared a", c.get("a"), undefined);
check("cleared b", c.get("b"), undefined);
check("repriced answer", cache.wasRepriced({ ok: false, error: "x", repriced: { "app-1": 9900 } }), true);
check("empty repriced", cache.wasRepriced({ ok: false, repriced: {} }), false);
check("other refusal", cache.wasRepriced({ ok: false, promoInvalid: true }), false);
check("no data", cache.wasRepriced(undefined), false);

// The app wires both in: prices.ts uses the cache, booking.tsx clears it and asks again.
const prices = readFileSync(join(root, "apps/client/src/prices.ts"), "utf8");
const booking = readFileSync(join(root, "apps/client/src/booking.tsx"), "utf8");
check("prices.ts has no Map that never expires", /new Map</.test(prices), false);
check("prices.ts uses the expiring cache", /priceCache</.test(prices), true);
check("booking.tsx clears prices on a repriced answer", /wasRepriced\(/.test(booking) && /clearPrices\(\)/.test(booking), true);

// --- 2. The payment box of a cancelled booking.
const base = { status: "confirmed", paymentMode: "full_100", dueUsd: 0, heldUsd: 0, payByCard: false };
check("paid", card.paymentCardKind(base), "paid");
check("cancelled after paying", card.paymentCardKind({ ...base, status: "cancelled" }), "cancelled");
check("cancelled while owing", card.paymentCardKind({ ...base, status: "cancelled", dueUsd: 120, payByCard: true }), "cancelled");
check("cancelled cash", card.paymentCardKind({ ...base, status: "cancelled", paymentMode: "cash_driver", dueUsd: 80 }), "cancelled");
check("cancelled card hold", card.paymentCardKind({ ...base, status: "cancelled", heldUsd: 80 }), "cancelled");
check("owing by card", card.paymentCardKind({ ...base, dueUsd: 120, payByCard: true }), "pay_by_card");
check("owing, link later", card.paymentCardKind({ ...base, dueUsd: 120 }), "link_coming");
check("cash", card.paymentCardKind({ ...base, paymentMode: "cash_driver", dueUsd: 80 }), "cash");
check("held", card.paymentCardKind({ ...base, heldUsd: 80 }), "held");
// 2026-12-31: "Cancelled." moved into the heading "This booking is cancelled" (cancelledNote, section 6).
check("cancelled text", card.CANCELLED_PAYMENT_TEXT.en, "Our team handles any refund and confirms it by email.");
check("cancelled text is formal Spanish", /\b(tu|te|tus)\b/i.test(card.CANCELLED_PAYMENT_TEXT.es), false);
const detail = readFileSync(join(root, "apps/client/src/screens/TripDetail.tsx"), "utf8");
check("TripDetail uses paymentCardKind", /paymentCardKind\(/.test(detail), true);

// --- 3. Wording travellers read: website (src, not the team's admin area) and the app.
function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx|md|mdx)$/.test(name)) out.push(p);
  }
  return out;
}
const customer = [...files(join(root, "src")), ...files(join(root, "apps/client/src"))].filter((p) => !/\/src\/app\/(admin|driver)\//.test(p));
const banned = [
  /free cancel/i,
  /cancellation is free/i,
  /cancel for free/i,
  /cancelaci[oó]n (es )?gratu/i,
  /cancelaci[oó]n grat/i,
  /Free up to 24 hours/i,
  /Gratis hasta 24 horas/i,
  /3% (to|and) 5%/,
  /3% (al|y el) 5%/,
];
for (const p of customer) {
  const text = readFileSync(p, "utf8");
  for (const re of banned) {
    const m = text.match(re);
    check(`${relative(root, p)} says "${m?.[0]}"`, Boolean(m), false);
  }
}
const fee = { en: "usually about 3% to 6%", es: "por lo general entre el 3% y el 6%" };
for (const [file, langs] of [
  ["src/lib/faq.ts", ["en", "es"]],
  ["src/components/TripSummary.tsx", ["en", "es"]],
  ["src/app/cancellation/page.tsx", ["en"]],
  ["src/app/es/cancelacion/page.tsx", ["es"]],
]) {
  const text = readFileSync(join(root, file), "utf8").replace(/\s+/g, " ");
  for (const l of langs) check(`${file} gives the fee (${l})`, text.includes(fee[l]), true);
}
// Cards are charged at booking (2026-12-19): website text that promises a payment link after
// confirmation, or "nothing is charged now", must sit behind the card switch (audit 2026-12-30).
const linkLater = /secure (payment )?link|enlace (de pago )?seguro|Nothing is charged now|No se cobra nada ahora/;
const cardSwitch = /CARD_CHECKOUT|STRIPE_ENABLED|\.card\b/;
for (const p of customer.filter((x) => x.startsWith(join(root, "src") + "/"))) {
  const text = readFileSync(p, "utf8");
  const says = text.split("\n").some((line) => !/^\s*(\*|\/\/|\/\*)/.test(line) && linkLater.test(line));
  if (says) check(`${relative(root, p)} promises a payment link without the card switch`, cardSwitch.test(text), true);
}
const confirm = readFileSync(join(root, "apps/client/src/screens/book/Confirm.tsx"), "utf8");
check("app Confirm mentions the card fee (en)", confirm.includes("minus the card fee"), true);
check("app Confirm mentions the card fee (es)", confirm.includes("menos la comisión de la tarjeta"), true);

// --- Store reviewer sign-in (apps/client/src/reviewLogin.ts): one address, password instead of the code.
const review = await import("../apps/client/src/reviewLogin.ts");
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
  const signIn = readFileSync(join(root, "apps/client/src/screens/SignIn.tsx"), "utf8");
  check("sign-in: password only on the reviewer path", /\?\s*await supabase\.auth\.signInWithPassword\(\{ email: e, password: code \}\)\s*:\s*await supabase\.auth\.verifyOtp\(/.test(signIn), true);
  check("sign-in: the reviewer comes from EXPO_PUBLIC_REVIEW_EMAIL", /REVIEW_EMAIL/.test(signIn) && !/@costaricaprivatetransfers\.com/.test(signIn), true);
}

// --- 4. Explore → straight to "Date, time and travellers" once a drop-off is chosen (2026-12-30).
{
  const flow = await import("../apps/client/src/exploreFlow.ts");
  const sjo = { id: "hub:SJO" };
  const arenal = { id: "hub:Arenal" };
  const none = { from: sjo, to: null };
  const both = { from: sjo, to: arenal };
  const noFrom = { from: null, to: arenal };
  const empty = { from: null, to: null };
  check("explore: Where to? with no drop-off opens the drop-off search", flow.nextFromExplore(none, "to"), "search-to");
  check("explore: no pickup, no drop-off: To still opens the search", flow.nextFromExplore(empty, "to"), "search-to");
  check("explore: To with a drop-off goes to vehicles + date panel", flow.nextFromExplore(both, "to"), "ride-when");
  check("explore: vehicle card with a drop-off goes to vehicles + date panel", flow.nextFromExplore(both, "vehicle"), "ride-when");
  check("explore: vehicle card with no drop-off opens Plan your ride", flow.nextFromExplore(none, "vehicle"), "where");
  check("explore: From field opens Plan your ride", flow.nextFromExplore(both, "from"), "where");
  check("explore: Change route opens Plan your ride", flow.nextFromExplore(both, "change"), "where");
  check("explore: drop-off but no pickup opens Plan your ride", flow.nextFromExplore(noFrom, "to"), "where");
  check("explore: after picking the drop-off: vehicles + date panel", flow.nextAfterDropOff(both), "ride-when");
  check("explore: after picking the drop-off with no pickup: Plan your ride", flow.nextAfterDropOff(noFrom), "where");

  const home = readFileSync(join(root, "apps/client/src/screens/Home.tsx"), "utf8");
  const search = readFileSync(join(root, "apps/client/src/screens/book/PlaceSearch.tsx"), "utf8");
  const navTs = readFileSync(join(root, "apps/client/src/nav.ts"), "utf8");
  check("explore: Home decides with nextFromExplore", /nextFromExplore\(/.test(home), true);
  check("explore: Home opens the drop-off search with then: \"when\"", /navigate\("PlaceSearch", \{ field: "to", then: "when" \}\)/.test(home), true);
  check("explore: PlaceSearch continues with nextAfterDropOff", /nextAfterDropOff\(/.test(search), true);
  check("explore: PlaceSearch accepts then: \"when\"", /then\?: "when"/.test(navTs), true);
}

// Report and block in the trip chat (Google Play, 2026-12-29): "⋯" in the chat header, steps in an
// in-app panel, the rules accepted before the first message, a banner while blocked.
{
  const detail = readFileSync(join(root, "apps/client/src/screens/TripDetail.tsx"), "utf8");
  const sheet = readFileSync(join(root, "apps/client/src/screens/ChatSafety.tsx"), "utf8");
  check("chat: ⋯ menu in the header", /headerRight:[\s\S]{0,200}ChatMenuButton/.test(detail), true);
  check("chat: report and block go to the safety route with the trip code", /api<ChatAnswer>\("\/chat\/" \+ id \+ "\/safety", \{ action, trip: token, lang, \.\.\.extra \}\)/.test(detail), true);
  check("chat: rules card instead of the message box until accepted", /open && !rulesAccepted \? \(\s*<RulesCard/.test(detail), true);
  check("chat: blocked banner", /\{blocked \? <BlockedBanner \/> : null\}/.test(detail), true);
  check("chat: Block only when the server offers it", /canBlock \? \(/.test(sheet), true);
  check("chat: no system dialogs", /Alert\.alert/.test(sheet) || /Alert\.alert/.test(detail), false);
  check("chat: report has a note box capped at 500", /maxLength=\{REPORT_NOTE_MAX\}/.test(sheet), true);
  check("chat: English first with Spanish", /t\("Report", "Reportar"\)/.test(sheet) && /t\("Block", "Bloquear"\)/.test(sheet), true);
  check("chat: a refusal for the rules shows the rules card", /res\.data\?\.code === "rules"\) setRulesAccepted\(false\)/.test(detail), true);
}

// --- 5. The request screen after "Cancel request" (audit 2026-12-30, A1 and A2).
{
  const st = await import("../apps/client/src/checkoutState.ts");
  const owing = { status: "pending_payment", payByCard: true, heldUsd: 0 };
  const settled = { status: "pending_payment", payByCard: false, heldUsd: 120 };
  const gone = { status: "cancelled", payByCard: false, heldUsd: 0 };
  const on = { cardCheckout: true, withdrawn: false };
  check("checkout: still owing is not paid", st.cardSettled({ ...on, bookings: [owing] }), false);
  check("checkout: nothing left to pay is paid", st.cardSettled({ ...on, bookings: [settled] }), true);
  check("checkout: one paid, one still owing is not paid", st.cardSettled({ ...on, bookings: [settled, owing] }), false);
  check("checkout: every booking cancelled is not paid", st.cardSettled({ ...on, bookings: [gone, gone] }), false);
  check("checkout: withdrawn is never paid", st.cardSettled({ cardCheckout: true, withdrawn: true, bookings: [settled] }), false);
  check("checkout: withdrawn and reloaded is not paid", st.cardSettled({ cardCheckout: true, withdrawn: true, bookings: [gone] }), false);
  check("checkout: a paid booking beside a cancelled one is paid", st.cardSettled({ ...on, bookings: [settled, gone] }), true);
  check("checkout: trip not loaded yet is not paid", st.cardSettled({ ...on, bookings: undefined }), false);
  check("checkout: no bookings is not paid", st.cardSettled({ ...on, bookings: [] }), false);
  check("checkout: no card checkout is not paid here", st.cardSettled({ cardCheckout: false, withdrawn: false, bookings: [settled] }), false);

  check("checkout: heading after cancelling", st.checkoutView({ paid: false, withdrawn: true }), "cancelled");
  check("checkout: cancelled wins over paid", st.checkoutView({ paid: true, withdrawn: true }), "cancelled");
  check("checkout: heading after paying", st.checkoutView({ paid: true, withdrawn: false }), "paid");
  check("checkout: heading after sending", st.checkoutView({ paid: false, withdrawn: false }), "sent");

  const paidMeanwhile = st.withdrawRefusal(409);
  check("cancel refused, just paid (en)", /WhatsApp/.test(paidMeanwhile.en) && /paid/.test(paidMeanwhile.en), true);
  check("cancel refused, just paid (es)", /WhatsApp/.test(paidMeanwhile.es) && /pag/.test(paidMeanwhile.es), true);
  check("cancel refused, server trouble (en)", st.withdrawRefusal(503).en, "We couldn't cancel this request. Please try again.");
  check("cancel refused, server trouble (es)", st.withdrawRefusal(503).es, "No pudimos cancelar esta solicitud. Inténtelo de nuevo.");
  check("change refused, server trouble (en)", st.withdrawRefusal(503, true).en, "We couldn't change this request. Please try again.");
  check("change refused, server trouble (es)", st.withdrawRefusal(503, true).es, "No pudimos cambiar esta solicitud. Inténtelo de nuevo.");
  check("cancel refused, no connection (es)", /conexión/.test(st.withdrawRefusal(undefined).es), true);
  for (const code of [409, 400, 401, 503, undefined]) {
    const m = st.withdrawRefusal(code);
    check(`cancel refused ${code}: Spanish differs from English`, m.es !== m.en && m.es.length > 0, true);
    check(`cancel refused ${code}: formal Spanish`, /\b(tu|te|tus|puedes|intenta)\b/i.test(m.es), false);
  }

  const checkout = readFileSync(join(root, "apps/client/src/screens/Checkout.tsx"), "utf8");
  const apiTs = readFileSync(join(root, "apps/client/src/api.ts"), "utf8");
  check("Checkout decides paid with cardSettled", /cardSettled\(/.test(checkout), true);
  check("Checkout picks the heading with checkoutView", /checkoutView\(/.test(checkout), true);
  check("Checkout shows its own text when cancelling is refused", /withdrawRefusal\(res\.status, change\)/.test(checkout), true);
  check("Checkout no longer shows the server's English text for a refused cancel", /cancel-request[\s\S]{0,200}res\.error/.test(checkout), false);
  check("Checkout hides What happens next once cancelled", /view === "cancelled" \? null : \(\s*<Card>\s*<Text style=\{T\.label\}>\{t\("What happens next"/.test(checkout), true);
  check("api() reports the HTTP status", /status: res\.status/.test(apiTs), true);
}

// --- 6. A cancelled booking in the app says so and shows its refund (launch rehearsal 2026-12-31):
// the trips answer (src/lib/travellerTrips.ts) carries the same refund line as the website's trip
// page (tripRefundNote), in English and Spanish, and nothing internal (reason, payout, notes).
{
  const cm = await import("../src/lib/cancellationMessages.ts");
  const rec = { amount_received: 259, refund_policy: 251.46, refund_rule: "free_24h", refund_due: 251.46, refund_paid_amount: null, refund_paid_on: null, refund_method: null };
  const due = cm.appRefundNote(rec, { en: "", es: "" });
  check("app refund: on its way", due?.state, "due");
  check("app refund: same English as the trip page", due?.en, cm.tripRefundNote("en", rec, "").text);
  check("app refund: same Spanish as the trip page", due?.es, cm.tripRefundNote("es", rec, "").text);
  check("app refund: card fee said with its numbers", /\$7\.54 card-processing fee/.test(due?.en ?? ""), true);
  const sent = cm.appRefundNote({ ...rec, refund_paid_amount: "251.46", refund_paid_on: "2026-12-31", refund_method: "card" }, { en: "2026-12-31", es: "31 de diciembre de 2026" });
  check("app refund: sent", sent?.state, "sent");
  check("app refund: sent date (en)", /sent on 2026-12-31/.test(sent?.en ?? ""), true);
  check("app refund: sent date (es)", /enviado el 31 de diciembre de 2026/.test(sent?.es ?? ""), true);
  const none = cm.appRefundNote({ ...rec, refund_policy: 0, refund_rule: "late_or_no_show", refund_due: 0 }, { en: "", es: "" });
  check("app refund: no refund", none?.state, "no_refund");
  check("app refund: no refund (es)", none?.es, "Sin reembolso según nuestra política de cancelación.");
  check("app refund: never paid → nothing", cm.appRefundNote({ ...rec, amount_received: 0, refund_policy: 0, refund_due: 0 }, { en: "", es: "" }), null);
  check("app refund: no record → nothing", cm.appRefundNote(null, { en: "", es: "" }), null);

  const trips = readFileSync(join(root, "src/lib/travellerTrips.ts"), "utf8");
  const sel = trips.match(/from\("booking_refunds"\)\s*\.select\("([^"]+)"\)/);
  check("trips answer reads booking_refunds", Boolean(sel), true);
  const cols = (sel?.[1] ?? "").split(",").map((s) => s.trim()).sort().join(",");
  check(
    "trips answer reads only the refund columns the traveller may see",
    cols,
    ["amount_received", "booking_id", "refund_due", "refund_method", "refund_paid_amount", "refund_paid_on", "refund_policy", "refund_rule"].sort().join(","),
  );
  check("trips answer reads refunds of this traveller's cancelled bookings only", /status === "cancelled"[\s\S]{0,400}from\("booking_refunds"\)[\s\S]{0,300}\.in\("booking_id", cancelledIds\)/.test(trips), true);
  check("trips answer sends the refund line", /refund: b\.status === "cancelled" \? appRefundNote\(/.test(trips), true);
  check("trips answer never reads the refund reason or the payout", /refund_reason|driver_payout|listed_payout|"payouts"/.test(trips), false);

  const v = (b) => card.cancelledNote(b);
  check("app: not cancelled → no cancelled card", v({ status: "confirmed" }), null);
  const plain = v({ status: "cancelled" });
  check("app: cancelled title (en)", plain?.title.en, "This booking is cancelled");
  check("app: cancelled title (es)", plain?.title.es, "Esta reserva está cancelada");
  check("app: older server → our team handles any refund", plain?.text.en, card.CANCELLED_PAYMENT_TEXT.en);
  check("app: no policy link without a refund line", plain?.policyLink, false);
  const withRefund = v({ status: "cancelled", refund: { state: "due", en: due.en, es: due.es } });
  check("app: refund line shown (en)", withRefund?.text.en, due.en);
  check("app: refund line shown (es)", withRefund?.text.es, due.es);
  check("app: refund sent is good news", v({ status: "cancelled", refund: { state: "sent", en: sent.en, es: sent.es } })?.tone, "emerald");
  check("app: no refund links the policy", v({ status: "cancelled", refund: { state: "no_refund", en: none.en, es: none.es } })?.policyLink, true);
  check("app: cancelled fallback no longer starts with a second 'Cancelled.'", /^Cancel/.test(card.CANCELLED_PAYMENT_TEXT.en), false);

  const detail = readFileSync(join(root, "apps/client/src/screens/TripDetail.tsx"), "utf8");
  const types = readFileSync(join(root, "apps/client/src/types.ts"), "utf8");
  check("app type has the refund line", /refund\?: \{ state: "due" \| "sent" \| "no_refund"; en: string; es: string \} \| null/.test(types), true);
  check("TripDetail shows the cancelled card", /cancelledNote\(b\)/.test(detail), true);
  check("TripDetail: no chat row on a cancelled booking", /b\.status !== "cancelled" && !liveView \? \(\s*<Card>\s*<ListRow\s+icon="chatbubbles-outline"/.test(detail), true);
  check("TripDetail: sign card only before the ride", /b\.sign && \["pending_payment", "pending_bids", "confirmed"\]\.includes\(b\.status\)/.test(detail), true);
  check("TripDetail: Pay by card only outside the cancelled branch", /paymentCardKind\(b\) === "cancelled" \? null : \(/.test(detail), true);
}

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} traveller app and wording checks passed`);
