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
check("cancelled text", card.CANCELLED_PAYMENT_TEXT.en, "Cancelled. Our team handles any refund and confirms it by email.");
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

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} traveller app and wording checks passed`);
