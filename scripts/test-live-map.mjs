/**
 * The live-trip map's rules (src/lib/liveMap.ts): which skin, where the car is heading, what the
 * first view shows, and that a missing or refused Google key still leaves a map.
 *
 *   npm run test:live-map     (Node 22.15+; Node runs the TypeScript directly)
 */
import { readFileSync } from "node:fs";
const m = await import("../src/lib/liveMap.ts");

let passed = 0;
const failures = [];
const eq = (name, got, want) =>
  JSON.stringify(got) === JSON.stringify(want) ? passed++ : failures.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// Night skin from 6:00 PM to 5:30 AM Costa Rica time (UTC-6, no clock changes).
const cr = (hhmm) => Date.parse(`2026-12-18T${hhmm}:00-06:00`);
eq("noon is day", m.isNightInCostaRica(cr("12:00")), false);
eq("5:59 PM is day", m.isNightInCostaRica(cr("17:59")), false);
eq("6:00 PM is night", m.isNightInCostaRica(cr("18:00")), true);
eq("midnight is night", m.isNightInCostaRica(cr("00:00")), true);
eq("5:29 AM is night", m.isNightInCostaRica(cr("05:29")), true);
eq("5:30 AM is day", m.isNightInCostaRica(cr("05:30")), false);
eq("a July afternoon is day (no summer time)", m.isNightInCostaRica(Date.parse("2027-07-01T15:00:00-06:00")), false);
eq("skin by the clock", [m.skinFor(cr("12:00")) === m.DAY_SKIN, m.skinFor(cr("22:00")) === m.NIGHT_SKIN], [true, true]);

// Coordinates from the database.
eq("coords: a saved place", m.coordsOf({ lat: 9.99, lng: -84.2, place_id: "x" }), { lat: 9.99, lng: -84.2 });
eq("coords: nothing saved", [m.coordsOf(null), m.coordsOf(undefined), m.coordsOf("9,-84"), m.coordsOf({})], [null, null, null, null]);
eq("coords: text numbers refused", m.coordsOf({ lat: "9.99", lng: "-84.2" }), null);
eq("coords: off the globe refused", [m.coordsOf({ lat: 91, lng: 0 }), m.coordsOf({ lat: 0, lng: 181 }), m.coordsOf({ lat: NaN, lng: 0 })], [null, null, null]);

// Where the car is heading, and what the first view must contain.
const P = { lat: 9.99, lng: -84.2 };
const D = { lat: 9.93, lng: -84.08 };
const CAR = { lat: 9.97, lng: -84.15 };
eq("before the pickup: heading to the pickup", m.liveTarget("confirmed", P, D), P);
eq("traveller on board: heading to the drop-off", m.liveTarget("in_progress", P, D), D);
eq("no drop-off coordinates (day tour): no target", m.liveTarget("in_progress", P, null), null);
eq("view: the car and its target", m.viewPoints(CAR, D), [CAR, D]);
eq("view: the car alone", m.viewPoints(CAR, null), [CAR]);

// The car icon's direction.
eq("heading as sent", m.carRotation(42), 42);
eq("heading wraps", m.carRotation(360), 0);
eq("unknown heading (-1, null, missing): nose up", [m.carRotation(-1), m.carRotation(null), m.carRotation(undefined), m.carRotation(NaN)], [0, 0, 0, 0]);

// The skins are complete enough to read: town names styled, clutter off, both differ.
for (const [name, skin] of [["day", m.DAY_SKIN], ["night", m.NIGHT_SKIN]]) {
  const has = (f, e) => skin.styles.some((s) => s.featureType === f && (e === undefined || s.elementType === e));
  eq(`${name}: town names have their own colour`, has("administrative.locality", "labels.text.fill"), true);
  eq(`${name}: shops and other points of interest hidden`, skin.styles.some((s) => s.featureType === "poi" && s.stylers.some((x) => x.visibility === "off")), true);
  eq(`${name}: highways, water and parks coloured`, [has("road.highway", "geometry"), has("water", "geometry"), has("poi.park", "geometry")], [true, true, true]);
  eq(`${name}: every colour is a hex code`, skin.styles.flatMap((s) => s.stylers).filter((x) => "color" in x).every((x) => /^#[0-9A-F]{6}$/i.test(x.color)), true);
}
eq("day and night are different skins", m.DAY_SKIN.background !== m.NIGHT_SKIN.background && m.DAY_SKIN.car !== m.NIGHT_SKIN.car, true);

// The road line (2026-12-30).
// Google's documented example: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" = (38.5,-120.2) (40.7,-120.95) (43.252,-126.453).
eq("polyline: Google's example decodes", m.decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@"), [
  { lat: 38.5, lng: -120.2 },
  { lat: 40.7, lng: -120.95 },
  { lat: 43.252, lng: -126.453 },
]);
eq("polyline: garbage draws nothing", [m.decodePolyline(""), m.decodePolyline("_p~iF"), m.decodePolyline("!!!!"), m.decodePolyline(null)], [[], [], [], []]);
eq("polyline: one point is no line", m.decodePolyline("_p~iF~ps|U"), []);
eq("polyline: too long refused", m.decodePolyline("_p~iF~ps|U".repeat(3000)), []);
const pick = { lat: 10.0, lng: -84.2 };
const drop = { lat: 9.4, lng: -84.15 };
const saved = { polyline: "abc", to: { lat: 10.0002, lng: -84.2002 }, from: { lat: 9.9, lng: -84.1 } };
eq("stored line: leads to this pickup (a few metres off is the same)", m.storedLine(saved, pick), "abc");
eq("stored line: a line to another place is stale", m.storedLine(saved, drop), null);
eq("stored line: start checked when asked", [m.storedLine(saved, pick, { lat: 9.9, lng: -84.1 }), m.storedLine(saved, pick, pick), m.storedLine(saved, pick, null)], ["abc", null, null]);
eq("stored line: nothing, a failed lookup or no place", [m.storedLine(null, pick), m.storedLine({ to: pick }, pick), m.storedLine({ polyline: "", to: pick }, pick), m.storedLine(saved, null)], [null, null, null, null]);
eq("lines: on the way to the pickup", m.routeLines("confirmed", false, "A", "B"), { now: "A", next: "B" });
eq("lines: waiting at the pickup", m.routeLines("confirmed", true, "A", "B"), { now: null, next: "B" });
eq("lines: on the road", m.routeLines("in_progress", false, "A", "B"), { now: "B", next: null });
eq("lines: finished or cancelled draw nothing", [m.routeLines("completed", false, "A", "B"), m.routeLines("cancelled", false, "A", "B")], [{ now: null, next: null }, { now: null, next: null }]);
eq("lines: missing lines stay missing", m.routeLines("confirmed", false, null, null), { now: null, next: null });
eq("skins: line colours are hex", [m.DAY_SKIN.line, m.DAY_SKIN.lineNext, m.NIGHT_SKIN.line, m.NIGHT_SKIN.lineNext].every((c) => /^#[0-9A-F]{6}$/i.test(c)), true);

// Addresses.
eq("fallback map centres on the position", m.osmFallbackSrc({ lat: 10, lng: -84 }, 0.5), "https://www.openstreetmap.org/export/embed.html?bbox=-84.5,9.5,-83.5,10.5&layer=mapnik&marker=10,-84");
const src = new URL(m.googleMapsScriptSrc("KEY 1&x", "es", "cb"));
eq("Google script: host and path", src.origin + src.pathname, "https://maps.googleapis.com/maps/api/js");
eq("Google script: key encoded, Spanish, Costa Rica, async", [src.searchParams.get("key"), src.searchParams.get("language"), src.searchParams.get("region"), src.searchParams.get("loading"), src.searchParams.get("callback")], ["KEY 1&x", "es", "CR", "async", "cb"]);

// The component keeps the promises the pages rely on.
const comp = readFileSync(new URL("../src/components/LiveMap.tsx", import.meta.url), "utf8");
eq("no key: the OpenStreetMap map from the start", /useState\(!KEY\)/.test(comp), true);
eq("refused key or blocked script: falls back", [/gm_authFailure/.test(comp), /\.catch\(fallBack\)/.test(comp), /osmFallbackSrc\(driver/.test(comp)], [true, true, true]);
eq("only a public browser key is read", [...comp.matchAll(/process\.env\.(\w+)/g)].map((x) => x[1]), ["NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY"]);
const trip = readFileSync(new URL("../src/app/trip/[token]/page.tsx", import.meta.url), "utf8");
const tripMap = trip.slice(trip.indexOf("<LiveMap"), trip.indexOf("/>", trip.indexOf("<LiveMap")));
eq("traveller's map: no team traffic button", /trafficToggle/.test(tripMap), false);
eq("traveller's map: only the position, heading and their own places", /phone|full_name|payout/.test(tripMap), false);
eq("traffic colours on the line are not requested (Enterprise rate)", /TRAFFIC_ON_POLYLINE|speedReadingIntervals/.test(readFileSync(new URL("../src/lib/googleMaps.ts", import.meta.url), "utf8")), false);

console.log(`${passed} checks passed, ${failures.length} failed`);
for (const f of failures) console.log("  ✗ " + f);
process.exit(failures.length ? 1 : 0);
