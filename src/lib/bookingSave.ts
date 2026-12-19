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
