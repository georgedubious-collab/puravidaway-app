import "server-only";
import { formatScheduledAt } from "./dates";
import { ADMIN_EMAIL, SITE_URL } from "./email";
import type { createSupabaseServerClient } from "./supabase/server";
import { sendTeamAlert } from "./teamAlerts";
import { alertText } from "./teamAlertRules";

type Db = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

/** Trips a suspended / rejected driver no longer sees (migration 0072: my_trips() keeps only completed and cancelled ones). */
const STILL_TO_DO = ["pending_payment", "pending_bids", "confirmed", "in_progress"];

export interface TripToReassign {
  id: string;
  booking_ref: string;
  scheduled_at: string | null;
  service_type: string;
  origin: string | null;
  destination: string | null;
  status: string;
}

/**
 * The team suspended or rejected a driver (Jorge, 2026-12-19): the driver loses access to their
 * trips at once, but nothing is unassigned. Alert the team (email + phones, except the admin who
 * decided: they see the list on the page) with the trips to reassign. Reads with the admin's
 * session. Returns the trips found (empty = nothing to do, no alert). Never throws.
 */
export async function alertDriverPaused(db: Db, driverId: string, status: "suspended" | "rejected", actorId: string): Promise<TripToReassign[]> {
  try {
    const { data, error } = await db
      .from("bookings")
      .select("id, booking_ref, scheduled_at, service_type, origin, destination, status")
      .eq("assigned_driver_id", driverId)
      .in("status", STILL_TO_DO)
      .order("scheduled_at", { ascending: true })
      .limit(50);
    if (error) throw error;
    const trips = (data ?? []) as TripToReassign[];
    if (!trips.length) return [];
    const { data: who } = await db.from("profiles").select("full_name").eq("id", driverId).maybeSingle();
    const name = (who?.full_name as string | null | undefined) ?? null;
    const refs = trips.map((b) => b.booking_ref).join(", ");
    const push = alertText("driver_paused", { ref: refs, route: "", when: "", driver: name, count: trips.length, reason: status });
    const word = status === "rejected" ? "rechazado" : "suspendido";
    await sendTeamAlert("driver_paused", {
      // A double-submitted form within 10 minutes sends nothing more.
      dedupeKey: `${driverId}:${status}:${Math.floor(Date.now() / 600000)}`,
      push: { ...push, url: "/admin/dispatch" },
      email: ADMIN_EMAIL
        ? {
            to: ADMIN_EMAIL,
            lang: "es",
            subject: `REASIGNAR: conductor ${word} con ${trips.length} ${trips.length === 1 ? "viaje" : "viajes"}`,
            lines: [
              `${name ?? "El conductor"} fue ${word}. Ya no ve sus viajes, no comparte ubicación y no lee el chat, pero sigue asignado a estos viajes:`,
              ...trips.map((b) => `• ${b.booking_ref} · ${formatScheduledAt(b.scheduled_at, "es") || "sin fecha"} · ${tripLabel(b)}`),
              "Asigne otro conductor en cada reserva o en Despacho. Si vuelve a aprobarlo, recupera el acceso a los viajes que sigan asignados.",
            ],
            button: { label: "Abrir Despacho", url: `${SITE_URL}/admin/dispatch` },
          }
        : null,
      exceptAdminId: actorId,
    });
    return trips;
  } catch (e) {
    console.error("[driver paused alert]", e);
    return [];
  }
}

function tripLabel(b: TripToReassign): string {
  if (b.service_type === "transfer") return `${b.origin ?? "—"} → ${b.destination ?? "—"}`;
  return b.origin ? `Tour · ${b.origin}` : "Tour";
}
