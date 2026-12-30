/**
 * The ride builder's "Continue" button (src/lib/rideCart.ts): it puts the ride in the trip and opens
 * the checkout, and pressing it again must never book the same ride twice.
 *
 *   npm run test:ride-cart       (Node 22.15+; Node runs the TypeScript directly)
 *
 * The rule (2026-12-30): a ride with the same pickup, drop-off and date as one already in the
 * trip IS that ride. Pressing Continue again after changing the vehicle, the stops, the time or
 * the extras updates it in place (same id, new price); an identical ride changes nothing. A
 * different pickup, drop-off or date is a new ride (a return trip, a second leg).
 */
import { registerHooks } from "node:module";

// The app's files import each other without ".ts"; add it for Node.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const { rideSlotKey, saveRide } = await import("../src/lib/rideCart.ts");

let passed = 0;
const failures = [];
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else failures.push(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};

const prefs = { language: "english", childSeats: 0 };
/** A ride as the builder makes it. */
const ride = (over = {}, spec = {}) => ({
  kind: "transfer",
  id: over.id ?? "new",
  title: over.title ?? "SJO Airport → Hotel Marriott Hacienda Belén",
  detail: over.detail ?? "Economy Sedan, 2 pax",
  date: over.date ?? "2027-01-10",
  totalCents: over.totalCents ?? 12420,
  spec: {
    kind: "transfer",
    origin: "SJO",
    destination: "SJO",
    destinationPlace: { id: "ChIJmarriott", label: "Hotel Marriott Hacienda Belén" },
    vehicleId: "economy",
    stopIds: [],
    pax: 2,
    pickupTime: "10:30",
    prefs,
    ...spec,
  },
});
const tour = { kind: "day_tour", id: "t1", title: "Arenal day tour", detail: "", date: "2027-01-11", totalCents: 9900, spec: { kind: "day_tour", tourId: "dt1", upgrade: false } };

// The slot: pickup, drop-off (a typed place by its Google id, our town by its code) and date.
check("typed drop-off slot", rideSlotKey(ride()), "hub:SJO>ChIJmarriott@2027-01-10");
check("town to town slot", rideSlotKey(ride({}, { destination: "ManuelAntonio", destinationPlace: undefined })), "hub:SJO>hub:ManuelAntonio@2027-01-10");
check("a day tour has no ride slot", rideSlotKey(tour), null);
check("an old item without spec has no slot", rideSlotKey({ ...ride(), spec: undefined }), null);

// Empty trip: added.
const first = saveRide([], ride({ id: "a" }));
check("empty trip: added", first.result, "added");
check("empty trip: one item", first.items.length, 1);
check("empty trip: keeps the new id", first.id, "a");

// Continue again with nothing changed: nothing changes, no second ride.
const again = saveRide(first.items, ride({ id: "b" }));
check("same ride again: unchanged", again.result, "unchanged");
check("same ride again: still one item", again.items.length, 1);
check("same ride again: the trip's id", again.id, "a");
check("same ride again: same array (no re-check of the promo)", again.items === first.items, true);

// The traveller adds a stop / changes vehicle after Continue: the ride is updated, not doubled.
const changed = saveRide([tour, ...first.items], ride({ id: "c", totalCents: 18950, detail: "Standard Sedan, 2 pax + 1 stop" }, { vehicleId: "sedan", stopIds: ["tarcoles"] }));
check("changed ride: updated", changed.result, "updated");
check("changed ride: still two items (tour + ride)", changed.items.length, 2);
check("changed ride: keeps its place and id", changed.items[1].id, "a");
check("changed ride: new price, never the stale one", changed.items[1].totalCents, 18950);
check("changed ride: new stops", changed.items[1].spec.stopIds, ["tarcoles"]);
check("changed ride: the tour is untouched", changed.items[0], tour);

// Only the price changed (e.g. a night pickup time): updated.
check("price only changed: updated", saveRide(first.items, ride({ totalCents: 14904 }, { pickupTime: "23:00" })).result, "updated");

// Extras or the sign changed: updated.
check("extras changed: updated", saveRide(first.items, ride({}, { prefs: { ...prefs, wifi: true } })).result, "updated");

// Key order of a ride read back from browser storage does not matter.
const stored = { ...first.items[0], spec: Object.fromEntries(Object.entries(first.items[0].spec).reverse()) };
check("same ride from storage, other key order: unchanged", saveRide([stored], ride()).result, "unchanged");

// A different date, the return trip or another drop-off: a new ride.
check("other date: added", saveRide(first.items, ride({ date: "2027-01-12" })).result, "added");
const back = saveRide(first.items, ride({}, { origin: "SJO", destination: "SJO", originPlace: { id: "ChIJmarriott", label: "Hotel Marriott" }, destinationPlace: undefined }));
check("return trip: added", back.result, "added");
check("return trip: two rides", back.items.length, 2);

// Two copies of the same slot already in the trip (from an older version): the last one is updated.
const twice = saveRide([ride({ id: "x" }), ride({ id: "y" })], ride({ totalCents: 20000 }));
check("two copies: updates the last", [twice.result, twice.items[0].totalCents, twice.items[1].totalCents, twice.id], ["updated", 12420, 20000, "y"]);

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`\n${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} ride-cart checks passed`);
