/**
 * Cases for the admin's bookings list and CSV export (src/lib/adminBookings.ts): reading the
 * filters from the address, date windows in Costa Rica time, the search text, pagination,
 * links, payment chips, CSV cells and the panel's sums.
 *
 *   npm run test:admin        (Node 22.6+; Node runs the TypeScript directly)
 */
import * as a from "../src/lib/adminBookings.ts";

let passed = 0;
const failures = [];
const eq = (name, got, want) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) passed++;
  else failures.push(`${name}: expected ${w}, got ${g}`);
};

const TODAY = "2026-11-12"; // a Thursday
const f = (p) => a.parseBookingFilters(p);

// --- Filters from the address bar ---------------------------------------------------------------
eq("defaults", f({}), { q: "", status: "all", range: "upcoming", from: "", to: "", type: "all", driver: "all", sort: "asc", page: 1 });
eq("status tab", f({ status: "pending_bids" }).status, "pending_bids");
eq("unknown status falls back to all", f({ status: "deleted" }).status, "all");
eq("old 'open' links fall back to all", f({ status: "open" }).status, "all");
eq("range preset", f({ range: "7d" }).range, "7d");
eq("past sorts newest first", f({ range: "past" }).sort, "desc");
eq("all dates sorts newest first", f({ range: "all" }).sort, "desc");
eq("explicit sort wins", f({ range: "past", sort: "asc" }).sort, "asc");
eq("from/to make a custom range", f({ from: "2026-12-01", to: "2026-12-31" }).range, "custom");
eq("…also with 'Fechas exactas' picked", f({ from: "2026-12-01", range: "custom" }).range, "custom");
eq("a preset wins over dates left in the boxes", [f({ from: "2026-12-01", to: "2026-12-31", range: "today" }).range, f({ from: "2026-12-01", range: "today" }).from], ["today", ""]);
eq("swapped dates are put in order", [f({ from: "2026-12-31", to: "2026-12-01" }).from, f({ from: "2026-12-31", to: "2026-12-01" }).to], ["2026-12-01", "2026-12-31"]);
eq("impossible date ignored", f({ from: "2026-02-30" }).from, "");
eq("garbage date ignored", f({ from: "yesterday" }).range, "upcoming");
eq("type", f({ type: "day_tour" }).type, "day_tour");
eq("expeditions are not a list filter", f({ type: "expedition" }).type, "all");
eq("driver id kept (lower case)", f({ driver: "00000000-0000-0000-0000-00000000000D" }).driver, "00000000-0000-0000-0000-00000000000d");
eq("no driver yet", f({ driver: "none" }).driver, "none");
eq("bad driver ignored", f({ driver: "1 or 1=1" }).driver, "all");
eq("page", f({ page: "3" }).page, 3);
eq("page 0 → 1", f({ page: "0" }).page, 1);
eq("page -2 → 1", f({ page: "-2" }).page, 1);
eq("page text → 1", f({ page: "abc" }).page, 1);
eq("arrays take the first value", f({ status: ["confirmed", "cancelled"] }).status, "confirmed");

// --- Search text --------------------------------------------------------------------------------
eq("plain name kept", a.sanitizeSearch("  José   Pérez "), "José Pérez");
eq("email kept", a.sanitizeSearch("ana.o'neil+trip@example.com"), "ana.o'neil+trip@example.com");
eq("booking code kept", a.sanitizeSearch("CRPT-1061"), "CRPT-1061");
eq("filter syntax removed", a.sanitizeSearch('a,b)(c"*%\\:d'), "a b c d");
eq("search is capped at 80", a.sanitizeSearch("x".repeat(200)).length, 80);
eq("a search looks through all dates", [f({ q: "ana" }).range, f({ q: "ana", range: "upcoming" }).range, f({ q: "ana" }).sort], ["all", "all", "desc"]);
eq("…unless a window was picked", f({ q: "ana", range: "7d" }).range, "7d");
eq("search read from the address", f({ q: " CRPT-10,61 " }).q, "CRPT-10 61");
eq("or filter: code only", a.searchOrFilter("CRPT-1061", [], []), 'booking_ref.ilike."*CRPT-1061*"');
const T1 = "40000000-0000-0000-0000-000000000001";
const D1 = "00000000-0000-0000-0000-00000000000d";
eq("or filter: code, trips, drivers", a.searchOrFilter("ana", [T1, T1, "nope"], [D1]),
  `booking_ref.ilike."*ana*",trip_id.in.(${T1}),assigned_driver_id.in.(${D1})`);
// The name search ignores accents both ways: "rodriguez" finds "Rodríguez" (launch rehearsal, 2026-12-31).
{
  const finds = (q, name) => new RegExp(a.accentBlindPattern(a.sanitizeSearch(q)), "i").test(name);
  eq("typed without accents finds the accented name", [finds("rodriguez", "María Rodríguez-Villalobos"), finds("pena", "Ana Peña"), finds("jose perez", "José Pérez")], [true, true, true]);
  eq("typed with accents finds the plain name", [finds("Rodríguez", "maria rodriguez"), finds("Peña", "ANA PENA")], [true, true]);
  eq("capital accented letters too", finds("angel", "Ángel Núñez"), true);
  eq("other names are not found", [finds("rodriguez", "Rodrigo Gómez"), finds("pena", "Pedro Pina")], [false, false]);
  eq("an email is searched as written: the dot and plus are not wildcards", [finds("ana.o'neil+trip@example.com", "ana.o'neil+trip@example.com"), finds("a.b", "axb"), finds("a+b", "aab")], [true, false, false]);
  eq("the pattern holds nothing that could change the query", /["(),\\*%]/.test(a.accentBlindPattern(a.sanitizeSearch('x"),status.eq.(cancelled*%\\'))), false);
  eq("empty search, empty pattern", a.accentBlindPattern(""), "");
  const { readFileSync } = await import("node:fs");
  const server = readFileSync(new URL("../src/lib/adminBookingsServer.ts", import.meta.url), "utf8");
  eq("the list looks names up with the accent-blind pattern", /guest_name\.imatch\./.test(server) && /accentBlindPattern\(q\)/.test(server), true);
}
// Phone width: a long red badge wraps and the example price table scrolls in its own box (launch rehearsal, 2026-12-31).
{
  const { readFileSync } = await import("node:fs");
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  eq("a Chip can wrap", /wrap \? "rounded-2xl" : "whitespace-nowrap rounded-full"/.test(read("../src/components/admin/ui.tsx")), true);
  eq("the 'No puede tomar viajes' badge wraps", /<Chip tone="red" wrap>\{t\("No puede tomar viajes/.test(read("../src/app/admin/drivers/[id]/page.tsx")), true);
  eq("the example price table scrolls inside its box", /<div className="mt-4 overflow-x-auto">\s*<table className="w-full text-sm">/.test(read("../src/app/admin/pricing/page.tsx")), true);
}
eq("or filter never lets a quote through", a.searchOrFilter('x"),status.eq.(cancelled', [], []).includes('"),'), false);

// --- Date windows (Costa Rica) -------------------------------------------------------------------
eq("upcoming = from today", a.dateWindow({ range: "upcoming", from: "", to: "" }, TODAY), { from: TODAY, to: "" });
eq("today", a.dateWindow({ range: "today", from: "", to: "" }, TODAY), { from: TODAY, to: TODAY });
eq("tomorrow", a.dateWindow({ range: "tomorrow", from: "", to: "" }, TODAY), { from: "2026-11-13", to: "2026-11-13" });
eq("7 days", a.dateWindow({ range: "7d", from: "", to: "" }, TODAY), { from: TODAY, to: "2026-11-18" });
eq("30 days crosses the month", a.dateWindow({ range: "30d", from: "", to: "" }, TODAY), { from: TODAY, to: "2026-12-11" });
eq("past = until yesterday", a.dateWindow({ range: "past", from: "", to: "" }, TODAY), { from: "", to: "2026-11-11" });
eq("all = no window", a.dateWindow({ range: "all", from: "", to: "" }, TODAY), { from: "", to: "" });
eq("bounds use Costa Rica midnight and the day after 'to'", a.windowBounds({ from: TODAY, to: TODAY }),
  { gte: "2026-11-12T00:00:00-06:00", lt: "2026-11-13T00:00:00-06:00" });
eq("year end", a.windowBounds({ from: "", to: "2026-12-31" }), { gte: null, lt: "2027-01-01T00:00:00-06:00" });

// --- Pagination ----------------------------------------------------------------------------------
eq("page 1 rows", a.pageRange(1), { from: 0, to: 24 });
eq("page 3 rows", a.pageRange(3), { from: 50, to: 74 });
eq("page count 186", a.pageCount(186), 8);
eq("page count 0", a.pageCount(0), 1);
eq("page count 25", a.pageCount(25), 1);
eq("span 1–25 of 186", a.pageSpan(1, 186), { first: 1, last: 25 });
eq("span last page", a.pageSpan(8, 186), { first: 176, last: 186 });
eq("span empty", a.pageSpan(1, 0), { first: 0, last: 0 });

// --- Links ---------------------------------------------------------------------------------------
const base = f({});
eq("plain list", a.bookingsHref(base), "/admin/bookings");
eq("next page keeps filters", a.bookingsHref(f({ q: "ana", status: "confirmed" }), { page: 2 }), "/admin/bookings?q=ana&status=confirmed&range=all&page=2");
eq("changing a filter goes back to page 1", a.bookingsHref(f({ page: "4" }), { status: "cancelled" }), "/admin/bookings?status=cancelled");
eq("preset drops custom dates", a.bookingsHref(f({ from: "2026-12-01", to: "2026-12-02" }), { range: "today" }), "/admin/bookings?range=today");
eq("custom dates in the link", a.bookingsHref(f({ from: "2026-12-01", to: "2026-12-02" })), "/admin/bookings?from=2026-12-01&to=2026-12-02");
eq("past uses its own default sort", a.bookingsHref(base, { range: "past" }), "/admin/bookings?range=past");
eq("non-default sort kept", a.bookingsHref(base, { sort: "desc" }), "/admin/bookings?sort=desc");
eq("search is encoded", a.bookingsHref(f({ q: "José Pérez" })), "/admin/bookings?q=Jos%C3%A9+P%C3%A9rez&range=all");
eq("export link takes the same filters", a.bookingsHref(f({ type: "transfer", driver: "none" }), {}, "/admin/bookings/export"),
  "/admin/bookings/export?type=transfer&driver=none");

// --- Chips ---------------------------------------------------------------------------------------
const bk = (o) => ({ status: "confirmed", total_price: 100, cash_fee: 0, amount_paid: 0, payment_mode: "full_100", ...o });
eq("paid in full", a.paymentState(bk({ amount_paid: 100 })), "paid");
eq("cash fee counts toward what is owed", a.paymentState(bk({ payment_mode: "cash_driver", cash_fee: 5, amount_paid: 100 })), "partial");
eq("cash, nothing received yet", a.paymentState(bk({ payment_mode: "cash_driver", cash_fee: 5 })), "cash");
eq("online, nothing received", a.paymentState(bk({})), "due");
eq("cancelled with money received → check refund", a.paymentState(bk({ status: "cancelled", amount_paid: 40 })), "refund");
eq("cancelled, nothing received", a.paymentState(bk({ status: "cancelled" })), "none");
eq("numbers as text", a.paymentState(bk({ total_price: "194.00", amount_paid: "194" })), "paid");
eq("status words es", a.statusShort("pending_bids", "es"), "Buscando conductor");
eq("status words en", a.statusShort("cancelled", "en"), "Cancelled");
eq("every status has a tone", a.LIST_STATUSES.every((s) => a.STATUS_TONE[s]), true);

// --- CSV -----------------------------------------------------------------------------------------
eq("plain cell", a.csvCell("Ana"), "Ana");
eq("empty", [a.csvCell(null), a.csvCell(undefined)], ["", ""]);
eq("number", a.csvCell(194.5), "194.5");
eq("comma is quoted", a.csvCell("SJO → La Fortuna, Arenal"), '"SJO → La Fortuna, Arenal"');
eq("quotes doubled", a.csvCell('Hotel "Tabacón"'), '"Hotel ""Tabacón"""');
eq("line break quoted", a.csvCell("line 1\nline 2"), '"line 1\nline 2"');
eq("formula neutralised", a.csvCell("=HYPERLINK(\"http://x\")"), `"'=HYPERLINK(""http://x"")"`);
eq("@ neutralised", a.csvCell("@SUM(A1)"), "'@SUM(A1)");
eq("+ formula neutralised", a.csvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
eq("phone number kept as is", a.csvCell("+506 8888-0000"), "+506 8888-0000");
eq("phone with brackets kept", a.csvCell("+1 (555) 123-4567"), "+1 (555) 123-4567");
eq("negative amount kept", a.csvCell("-12.50"), "-12.50");
eq("accents untouched", a.csvCell("Ñandú, Limón"), '"Ñandú, Limón"');
const csv = a.toCsv([["Ref", "Nombre"], ["CRPT-1", "José"]]);
eq("CSV starts with the UTF-8 BOM", csv.charCodeAt(0), 0xfeff);
eq("CSV rows with CRLF", csv.slice(1), "Ref,Nombre\r\nCRPT-1,José\r\n");
eq("BOM encodes as EF BB BF", [...Buffer.from(csv, "utf8").subarray(0, 3)], [0xef, 0xbb, 0xbf]);
eq("file name", a.csvFileName(TODAY), "reservas-2026-11-12.csv");

// --- Panel sums ----------------------------------------------------------------------------------
eq("month bounds", a.monthBounds(TODAY), { start: "2026-11-01", next: "2026-12-01", prevStart: "2026-10-01" });
eq("January bounds", a.monthBounds("2027-01-05"), { start: "2027-01-01", next: "2027-02-01", prevStart: "2026-12-01" });
eq("+22%", a.pctChange(4820, 3950), 22);
eq("no last month → no %", a.pctChange(100, 0), null);
eq("week starts Monday", a.weekStart(TODAY), "2026-11-09");
eq("Sunday belongs to the week before", a.weekStart("2026-11-15"), "2026-11-09");
const weeks = a.weeklyCounts(["2026-11-12", "2026-11-09", "2026-11-08", "2026-09-01", "bad"], TODAY, 8);
eq("8 weeks", weeks.length, 8);
eq("this week last", weeks[7], { start: "2026-11-09", n: 2 });
eq("last week", weeks[6], { start: "2026-11-02", n: 1 });
eq("older dates dropped", weeks.reduce((n, w) => n + w.n, 0), 3);
eq("greeting morning", a.greeting(7, "es"), "Buenos días");
eq("greeting afternoon", a.greeting(15, "es"), "Buenas tardes");
eq("greeting night", a.greeting(22, "en"), "Good evening");

// --- The admin on a phone (2026-11-13): paid new requests, quick filters -------------------------
{
  const unpaid = { total_price: 407, cash_fee: 0, amount_paid: 0, payment_mode: "online_full" };
  const paid = { ...unpaid, amount_paid: 407 };
  eq("paid new request: label + green", a.statusView("pending_payment", "es", paid), { label: "Solicitud nueva · pagada", tone: "green" });
  eq("…in English", a.statusView("pending_payment", "en", paid).label, "New request · paid");
  eq("unpaid new request stays 'Esperando pago'", a.statusView("pending_payment", "es", unpaid), { label: "Esperando pago", tone: "orange" });
  eq("part paid is not 'pagada'", a.isPaidRequest("pending_payment", { ...unpaid, amount_paid: 81.4 }), false);
  eq("cash fee counts in what is owed", a.isPaidRequest("pending_payment", { total_price: 100, cash_fee: 5, amount_paid: 100, payment_mode: "cash_driver" }), false);
  eq("…all of it: paid", a.isPaidRequest("pending_payment", { total_price: 100, cash_fee: 5, amount_paid: 105, payment_mode: "cash_driver" }), true);
  eq("string amounts from the database", a.isPaidRequest("pending_payment", { total_price: "407.00", cash_fee: null, amount_paid: "407.00" }), true);
  eq("other statuses unchanged even when paid", a.statusView("confirmed", "es", paid), { label: "Confirmada", tone: "green" });
  eq("no money fields: old label", a.statusView("pending_payment", "es").label, "Esperando pago");

  eq("'to_act' is a status filter", f({ status: "to_act" }).status, "to_act");
  eq("Por atender link", a.phoneFilterHref("to_act"), "/admin/bookings?status=to_act&range=all&sort=asc");
  eq("Hoy link", a.phoneFilterHref("today"), "/admin/bookings?range=today");
  eq("Próximas link (the default list)", a.phoneFilterHref("upcoming"), "/admin/bookings");
  eq("Todas link", a.phoneFilterHref("all"), "/admin/bookings?range=all");
  for (const id of a.PHONE_FILTERS) {
    const href = a.phoneFilterHref(id);
    const params = Object.fromEntries(new URL(href, "https://x").searchParams);
    eq(`${id}: the link reads back as the same quick filter`, a.activePhoneFilter(f(params)), id);
  }
  eq("a search is not a quick filter", a.activePhoneFilter(f({ q: "Li" })), null);
  eq("a driver filter is not a quick filter", a.activePhoneFilter(f({ driver: "none" })), null);
  eq("a status tab is not a quick filter", a.activePhoneFilter(f({ status: "confirmed" })), null);
  eq("custom dates are not a quick filter", a.activePhoneFilter(f({ from: "2026-12-01" })), null);
  eq("to_act keeps working with the other filters' links", a.bookingsHref(f({ status: "to_act", range: "all" }), { page: 2 }), "/admin/bookings?status=to_act&range=all&page=2");
  eq("to_act = the side menu badge's statuses", [...a.TO_ACT_STATUSES], ["pending_payment", "pending_bids"]);
}

// --- Notices to drivers about the team's decisions (src/lib/driverReviewNotices.ts) -------------
{
  const n = await import("../src/lib/driverReviewNotices.ts");
  eq("vehicle approved, Spanish", n.driverNoticeText({ kind: "vehicle_approved", vehicle: "Toyota Hiace" }, "es").body,
    "Su vehículo Toyota Hiace fue aprobado. Ya puede recibir trabajos.");
  eq("vehicle approved, English", n.driverNoticeText({ kind: "vehicle_approved", vehicle: "Toyota Hiace" }, "en").title, "Vehicle approved");
  const rej = n.driverNoticeText({ kind: "vehicle_rejected", vehicle: "Kia K5", note: "Falta la foto de la placa." }, "es", "Carlos");
  eq("rejection carries the team's note", rej.body, "Su vehículo Kia K5 no fue aprobado. Mensaje de nuestro equipo: Falta la foto de la placa.");
  eq("email greets by first name (usted)", rej.lines[0], "Hola Carlos:");
  eq("no note, no empty line", n.driverNoticeText({ kind: "driver_rejected", note: "  " }, "es").lines.length, 3);
  eq("approve once: first time", n.driverDecisionNotice("pending", "approve", null)?.kind, "driver_approved");
  eq("approve once: not again", n.driverDecisionNotice("approved", "approve", null), null);
  eq("changes checked: no notice", n.driverDecisionNotice("approved", "checked", null), null);
  // Launch rehearsal 2026-12-31: a suspended driver was told nothing (this check used to expect null).
  eq("suspending a driver tells the driver", n.driverDecisionNotice("approved", "suspend", "Queja de un cliente."), { kind: "driver_suspended", note: "Queja de un cliente." });
  eq("suspended once: not told again", n.driverDecisionNotice("suspended", "suspend", "x"), null);
  const sus = n.driverNoticeText({ kind: "driver_suspended", note: "Queja de un cliente." }, "es", "Bruno", "+506 6500 0000");
  eq("suspended: push says the account is paused", sus.title, "Cuenta en pausa");
  eq("suspended: body carries the team's message", sus.body, "Su cuenta de conductor está en pausa: por ahora no puede ver trabajos, sus viajes ni el chat. Mensaje de nuestro equipo: Queja de un cliente.");
  eq("suspended: email says how to reach our team", sus.lines.some((l) => /nuestro equipo por WhatsApp al \+506 6500 0000/.test(l)), true);
  eq("suspended: their trips are looked after", sus.lines.some((l) => /viajes que tenía asignados/.test(l)), true);
  const susEn = n.driverNoticeText({ kind: "driver_suspended", note: null }, "en");
  eq("suspended, English", [susEn.title, susEn.subject], ["Account paused", "Your driver account is paused"]);
  eq("suspended, no number known: still says WhatsApp", susEn.lines.some((l) => /our team on WhatsApp\./.test(l)), true);
  eq("suspended: never 'application approved'", /aprobada|approved/.test(JSON.stringify(sus) + JSON.stringify(susEn)), false);
  // Reinstating a suspended driver is not a first approval.
  eq("reinstated, not 'application approved'", n.driverDecisionNotice("suspended", "approve", null), { kind: "driver_reinstated", note: null });
  eq("rejected then approved: still an approval", n.driverDecisionNotice("rejected", "approve", null)?.kind, "driver_approved");
  const back = n.driverNoticeText({ kind: "driver_reinstated", note: null }, "es");
  eq("reinstated wording", back.body.startsWith("Su cuenta de conductor está activa de nuevo"), true);
  eq("reinstated: no 'Su solicitud'", /solicitud/.test(JSON.stringify(back)), false);
  eq("reinstated, English", n.driverNoticeText({ kind: "driver_reinstated", note: null }, "en").title, "Account active again");
  eq("reinstated with a new message", n.driverNoticeText({ kind: "driver_reinstated", note: "Bienvenido de vuelta." }, "es").lines.includes("Mensaje de nuestro equipo: Bienvenido de vuelta."), true);
  // The old suspension / rejection text must not stay on the driver's portal after approval.
  eq("reinstated, message left as it was: cleared", n.noteToKeep("suspended", "approve", "Suspendido por una queja.", "Suspendido por una queja."), null);
  eq("reinstated, new message typed: kept", n.noteToKeep("suspended", "approve", "Bienvenido de vuelta.", "Suspendido por una queja."), "Bienvenido de vuelta.");
  eq("approved after a rejection, old message: cleared", n.noteToKeep("rejected", "approve", "Falta la licencia.", "Falta la licencia."), null);
  eq("first approval with a message: kept", n.noteToKeep("pending", "approve", "Bienvenido.", null), "Bienvenido.");
  eq("suspending keeps the message", n.noteToKeep("approved", "suspend", "Queja.", null), "Queja.");
  eq("suspending with the same text again keeps it", n.noteToKeep("suspended", "suspend", "Queja.", "Queja."), "Queja.");
  // "You can now receive jobs" only when it is true (vehicle approved with an expired insurance).
  eq("vehicle approved but can't work yet: no 'Ya puede recibir trabajos'", /Ya puede recibir trabajos/.test(JSON.stringify(n.driverNoticeText({ kind: "vehicle_approved", vehicle: "Corolla (BCD123)", ready: false }, "es"))), false);
  eq("…it says what is still needed", n.driverNoticeText({ kind: "vehicle_approved", vehicle: "Corolla (BCD123)", ready: false }, "es").body,
    "Su vehículo Corolla (BCD123) fue aprobado. Para recibir trabajos todavía falta resolver los pendientes de su perfil (por ejemplo, un documento vencido).");
  eq("…in English", /can't receive jobs yet/.test(n.driverNoticeText({ kind: "vehicle_approved", vehicle: "Corolla", ready: false }, "en").body), true);
  eq("vehicle decision carries 'ready'", n.vehicleDecisionNotice("pending", "approve", "Corolla", null, false), { kind: "vehicle_approved", vehicle: "Corolla", ready: false });
  eq("vehicle decision: ready by default", n.vehicleDecisionNotice("pending", "approve", "Corolla", null), { kind: "vehicle_approved", vehicle: "Corolla", ready: true });
  eq("vehicle on hold", n.vehicleDecisionNotice("approved", "suspend", "Hiace", "Seguro vencido")?.kind, "vehicle_suspended");
  eq("vehicle hold not repeated", n.vehicleDecisionNotice("suspended", "suspend", "Hiace", null), null);
  eq("first category only", [n.firstCategoryNotice(false, "van", "Hiace", "Van")?.kind, n.firstCategoryNotice(true, "van", "Hiace", "Van")], ["vehicle_category", null]);
  eq("cleared category: nothing", n.firstCategoryNotice(false, null, "Hiace", "—"), null);
  eq("no other people in a notice", JSON.stringify(n.driverNoticeText({ kind: "driver_approved" }, "es")).includes("@"), false);
}

// --- Adding a team member from /admin/users (src/lib/teamInvite.ts) ----------------------------
{
  const ti = await import("../src/lib/teamInvite.ts");
  /** A fake account store; `log` records what the flow did. */
  const world = (users = {}, { createOk = true, mailOk = true } = {}) => {
    const log = [];
    const deps = {
      findUser: async (email) => (users[email] ? { ...users[email] } : null),
      createUser: async (email, name) => {
        log.push(["create", email, name]);
        if (!createOk) return null;
        users[email] = { userId: `u-${email}`, role: "client", fullName: name };
        return `u-${email}`;
      },
      makeAdmin: async (userId, name) => {
        log.push(["admin", userId, name]);
        const u = Object.values(users).find((x) => x.userId === userId);
        if (!u) return false;
        u.role = "admin";
        if (name) u.fullName = name;
        return true;
      },
      sendInvite: async (email, name) => {
        log.push(["mail", email, name]);
        return mailOk;
      },
    };
    return { users, log, deps };
  };

  {
    const w = world();
    const r = await ti.inviteTeamMember({ email: "  Nueva@Example.com ", name: " Ana  María ", actorRole: "admin" }, w.deps);
    eq("invite: new email creates the account", [r.ok, r.outcome, r.emailed], [true, "created", true]);
    eq("invite: new account is admin with the name", w.users["nueva@example.com"], { userId: "u-nueva@example.com", role: "admin", fullName: "Ana María" });
    eq("invite: created, made admin, emailed (lower-cased email)", w.log.map((x) => x[0]), ["create", "admin", "mail"]);
  }
  {
    const w = world({ "luis@example.com": { userId: "u1", role: "client", fullName: "Luis" } });
    const r = await ti.inviteTeamMember({ email: "luis@example.com", name: "Otro Nombre", actorRole: "admin" }, w.deps);
    eq("invite: existing user promoted, no new account", [r.outcome, w.log.some((x) => x[0] === "create")], ["promoted", false]);
    eq("invite: existing user is now admin and keeps their name", [w.users["luis@example.com"].role, w.users["luis@example.com"].fullName], ["admin", "Luis"]);
  }
  {
    const w = world({ "d@example.com": { userId: "u2", role: "driver", fullName: null } });
    const r = await ti.inviteTeamMember({ email: "d@example.com", name: "Dana", actorRole: "admin" }, w.deps);
    eq("invite: a driver can be made admin; empty name filled", [r.outcome, w.users["d@example.com"].fullName], ["promoted", "Dana"]);
  }
  {
    const w = world({ "jefe@example.com": { userId: "u3", role: "admin", fullName: "J" } });
    const r = await ti.inviteTeamMember({ email: "jefe@example.com", name: "", actorRole: "admin" }, w.deps);
    eq("invite: already admin → says so, changes and sends nothing", [r.ok, r.outcome, r.emailed, w.log.length], [true, "already_admin", false, 0]);
  }
  {
    const w = world();
    eq("invite: non-admin refused", (await ti.inviteTeamMember({ email: "x@example.com", name: "", actorRole: "client" }, w.deps)).reason, "not_admin");
    eq("invite: driver refused", (await ti.inviteTeamMember({ email: "x@example.com", name: "", actorRole: "driver" }, w.deps)).reason, "not_admin");
    eq("invite: signed out refused", (await ti.inviteTeamMember({ email: "x@example.com", name: "", actorRole: null }, w.deps)).reason, "not_admin");
    eq("invite: refused before touching anything", w.log.length, 0);
    for (const bad of ["", "nope", "a@b", "a b@example.com", "<a@example.com>", "a@example.com, b@example.com", "x".repeat(250) + "@e.co", 42, null]) {
      eq(`invite: invalid email refused (${String(bad).slice(0, 20)})`, (await ti.inviteTeamMember({ email: bad, name: "", actorRole: "admin" }, w.deps)).reason, "invalid_email");
    }
    eq("invite: invalid email touches nothing", w.log.length, 0);
  }
  {
    const w = world({}, { createOk: false });
    const r = await ti.inviteTeamMember({ email: "f@example.com", name: "", actorRole: "admin" }, w.deps);
    eq("invite: account creation failed → failed, no email", [r.ok, r.reason, w.log.some((x) => x[0] === "mail")], [false, "failed", false]);
  }
  {
    const w = world({}, { mailOk: false });
    const r = await ti.inviteTeamMember({ email: "m@example.com", name: "", actorRole: "admin" }, w.deps);
    eq("invite: email not sent is reported, the account is still admin", [r.ok, r.emailed, w.users["m@example.com"].role], [true, false, "admin"]);
  }
  eq("invite: a long name is cut to 80", ti.cleanInviteName("a".repeat(100))?.length, 80);
  eq("invite: blank name → null", ti.cleanInviteName("   "), null);

  // Role changes in the list (setUserRole uses the same rule).
  eq("role change: self-demotion refused", ti.roleChangeProblem("me", "me", "client"), "self_demote");
  eq("role change: self → driver refused too", ti.roleChangeProblem("me", "me", "driver"), "self_demote");
  eq("role change: self stays admin is fine", ti.roleChangeProblem("me", "me", "admin"), null);
  eq("role change: another admin → client allowed", ti.roleChangeProblem("me", "other", "client"), null);
  eq("role change: unknown role refused", ti.roleChangeProblem("me", "other", "owner"), "pick_role");
  eq("role change: no user refused", ti.roleChangeProblem("me", "", "admin"), "pick_role");

  // The invitation email.
  const m = ti.inviteEmail("https://www.costaricaprivatetransfers.com/", "ana@example.com", "Ana María");
  const all = JSON.stringify(m);
  eq("invite email: Spanish greeting by first name (usted)", m.lines[0], "Hola Ana:");
  eq("invite email: Spanish first, English below", [m.lang, m.lines.indexOf("— English —") > 3], ["es", true]);
  eq("invite email: sign in at /login with the code", /costaricaprivatetransfers\.com\/login con este correo \(ana@example\.com\)/.test(all) && /6-digit code/.test(all), true);
  eq("invite email: home-screen and alerts tip", /CRPT Admin/.test(all) && /\/admin\/alerts/.test(all), true);
  eq("invite email: button goes to the normal login page", m.button.url, "https://www.costaricaprivatetransfers.com/login?next=%2Fadmin");
  eq("invite email: no brand-separation names", /travel planner|familia m[aá]gica|jorge/i.test(all), false);
  eq("invite email: no secret or sign-in link", /token|password=|otp|access_token|verify\?|#/i.test(all), false);
  eq("invite email: no name → plain greeting", ti.inviteEmail("https://x.test", "a@x.test", null).lines[0], "Hola:");
}

console.log(`${passed} checks passed, ${failures.length} failed`);
for (const x of failures) console.log("  ✗ " + x);
process.exit(failures.length ? 1 : 0);
