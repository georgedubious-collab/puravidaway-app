/**
 * Saving the team's "Asignación y estado" form (updateBooking in src/app/admin/bookings/actions.ts)
 * from a page that may have been open for a while (pre-launch review 2026-12-19).
 *
 * The form sends the status and the driver it showed. If the booking changed in the meantime (a
 * driver marked it completed, another admin assigned someone, it was cancelled), writing those old
 * values back would undo that change. So each form also sends what it saw when the page opened
 * (status_was, assignment_was) and the save is refused when the database no longer matches.
 * Plain functions, so `npm run test:crm` checks them.
 */

export interface SavedAssignment {
  status: string;
  assigned_driver_id: string | null;
  assigned_vehicle_id: string | null;
}

/** "driverId:vehicleId" as the assignment dropdown writes it; "" for nobody. */
export function assignmentKey(b: Pick<SavedAssignment, "assigned_driver_id" | "assigned_vehicle_id">): string {
  if (!b.assigned_driver_id) return "";
  return `${b.assigned_driver_id}:${b.assigned_vehicle_id ?? ""}`;
}

/**
 * True when the booking changed since the form was opened: its status or its driver / vehicle is
 * no longer what the form saw. A form that doesn't send the fields (opened before this check
 * existed) is not checked; a booking that no longer exists is answered elsewhere ("not found").
 */
export function changedSinceOpened(
  sent: { statusWas: string | null; assignmentWas: string | null },
  now: SavedAssignment | null,
): boolean {
  if (!now) return false;
  if (sent.statusWas !== null && sent.statusWas !== now.status) return true;
  if (sent.assignmentWas !== null && sent.assignmentWas !== assignmentKey(now)) return true;
  return false;
}

export interface AssignmentOption {
  value: string;
  label: string;
  problems: string[];
}

/**
 * The driver dropdown lists approved drivers with approved vehicles. The driver already on the
 * booking stays in it even when suspended or the vehicle is no longer approved (marked ⚠), so
 * saving the page doesn't silently become "remove the driver".
 */
export function keepCurrentOption(options: AssignmentOption[], current: string, label: string, problem: string): AssignmentOption[] {
  if (!current || options.some((o) => o.value === current)) return options;
  return [{ value: current, label, problems: [problem] }, ...options];
}

/*
 * Launch rehearsal 2026-12-31: three more ways the booking page could damage a booking.
 */

/** What "Cambiar recogida, destino y hora" shows and prices against. */
export interface EditSeen {
  status: string;
  origin?: string | null;
  destination?: string | null;
  origin_coords?: unknown;
  destination_coords?: unknown;
  scheduled_at?: string | null;
  passenger_count?: number | null;
  vehicle_class?: string | null;
  total_price?: number | string | null;
  driver_payout?: number | string | null;
  flight_or_hotel_notes?: string | null;
  driver_notes?: string | null;
  pickup_place?: string | null;
  assigned_driver_id?: string | null;
}

const cents = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Math.round(Number(v) * 100));
/** Object keys in a fixed order, so the same map point always reads the same. */
const stable = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(stable)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]))
      : (v ?? null);

/**
 * One text that stands for the trip the edit card showed: places (names and map points), pickup
 * time, passengers, vehicle category, price, driver payout, status, driver and the notes it edits.
 * The page puts it in the card; the card sends it back with "review" and with "save"; the server
 * compares it with the booking as it is now (editIsStale). Money is compared in cents and the
 * time as an instant, so the same booking read twice always gives the same text.
 */
export function editFingerprint(b: EditSeen): string {
  const at = b.scheduled_at ? Date.parse(b.scheduled_at) : NaN;
  return JSON.stringify([
    b.status,
    b.origin ?? null,
    b.destination ?? null,
    stable(b.origin_coords),
    stable(b.destination_coords),
    Number.isFinite(at) ? at : null,
    b.passenger_count ?? null,
    b.vehicle_class ?? null,
    cents(b.total_price),
    cents(b.driver_payout),
    b.flight_or_hotel_notes ?? null,
    b.driver_notes ?? null,
    b.pickup_place ?? null,
    b.assigned_driver_id ?? null,
  ]);
}

/**
 * True when the edit card must be refused: the booking is no longer the one the card showed (an
 * edit saved from another tab, a new price, a driver assigned, the trip started), or the card sent
 * nothing to compare (a page open since before this check: reloading fixes it).
 */
export function editIsStale(seen: string | null | undefined, now: EditSeen): boolean {
  return typeof seen !== "string" || seen === "" || seen !== editFingerprint(now);
}

/** The status form takes a cancelled booking back to another status. */
export function isReopening(statusBefore: string | null | undefined, newStatus: string): boolean {
  return statusBefore === "cancelled" && newStatus !== "cancelled";
}

/**
 * A cancelled booking whose refund is recorded as paid can't be reopened: the money went back, so
 * the booking would show as paid when it isn't, and cancelling it again would offer the same
 * refund twice. The team undoes "refund paid" first (if it was recorded by mistake) or makes a new
 * booking for the traveller.
 */
export function reopenBlockedByRefund(
  statusBefore: string | null | undefined,
  newStatus: string,
  refund: { refund_paid_amount: number | string | null } | null,
): boolean {
  return isReopening(statusBefore, newStatus) && Number(refund?.refund_paid_amount ?? 0) > 0;
}

/** The pickup time hasn't come yet: marking the trip "completed" now asks first on the page. */
export function pickupStillAhead(scheduledAt: string | null | undefined, now: number): boolean {
  const at = scheduledAt ? Date.parse(scheduledAt) : NaN;
  return Number.isFinite(at) && at > now;
}
