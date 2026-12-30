/**
 * Rules for the team's phone alerts (Web Push, Jorge 2026-11-12: a night team that must hear
 * about problems without watching email). No server-only imports: the settings page and the
 * tests use these too. Sending is in src/lib/teamAlertCore.ts / src/lib/teamAlerts.ts.
 */

/** Every alert the team can get on their phones. The settings page shows them in this order. */
export const ALERT_KINDS = [
  "late_driver",
  "no_location",
  "no_driver",
  "tonight",
  "driver_removed",
  "low_rating",
  "new_request",
  "driver_lead",
  "payment_problem",
  "driver_paused",
  "trip_overdue",
  "chat_report",
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
/** "test" is the button on the settings page: only the admin who pressed it, always. */
export type SendKind = AlertKind | "test";

export function isAlertKind(v: unknown): v is AlertKind {
  return typeof v === "string" && (ALERT_KINDS as readonly string[]).includes(v);
}

/** Labels for the settings page (Spanish first, as on every team page). */
export const ALERT_KIND_LABELS: Record<AlertKind, { es: string; en: string; hintEs: string; hintEn: string }> = {
  late_driver: {
    es: "Conductor atrasado",
    en: "Late driver",
    hintEs: "Con el tráfico actual llegaría más de 20 min tarde a la recogida.",
    hintEn: "With current traffic they'd reach the pickup more than 20 min late.",
  },
  no_location: {
    es: "Sin ubicación del conductor",
    en: "No driver location",
    hintEs: "Falta 1 hora o menos para la recogida y el conductor no comparte su ubicación.",
    hintEn: "Pickup within 1 hour and the driver isn't sharing their location.",
  },
  no_driver: {
    es: "Viaje sin conductor",
    en: "Trip without a driver",
    hintEs: "Faltan 12 horas o menos para la recogida y todavía no hay conductor asignado.",
    hintEn: "Pickup within 12 hours and no driver assigned yet.",
  },
  tonight: {
    es: "Reserva nueva para hoy",
    en: "New booking for tonight",
    hintEs: "Llega una solicitud con recogida dentro de las próximas 12 horas.",
    hintEn: "A request comes in with a pickup within the next 12 hours.",
  },
  driver_removed: {
    es: "Conductor retirado",
    en: "Driver dropped out",
    hintEs: "Se quitó o reemplazó al conductor de un viaje (no le llega a quien hizo el cambio).",
    hintEn: "A trip's driver was removed or replaced (not sent to whoever made the change).",
  },
  low_rating: {
    es: "Calificación baja",
    en: "Low rating",
    hintEs: "Un viajero calificó con 3 estrellas o menos.",
    hintEn: "A traveller rated 3 stars or less.",
  },
  new_request: {
    es: "Solicitudes nuevas",
    en: "New requests",
    hintEs: "Cualquier otra solicitud nueva desde la web o la app (recogida en más de 12 horas).",
    hintEn: "Any other new request from the website or app (pickup more than 12 hours away).",
  },
  driver_lead: {
    es: "Solicitudes de conductores",
    en: "Driver requests",
    hintEs: "Un conductor llenó el formulario «Conduzca con nosotros».",
    hintEn: "A driver filled in the \"Drive with us\" form.",
  },
  payment_problem: {
    es: "Problema con un pago con tarjeta",
    en: "Card payment problem",
    hintEs: "Un viajero pagó dos veces con tarjeta (el segundo pago se devuelve), una retención venció antes de cobrarse, o un reembolso hecho en Stripe necesita revisión.",
    hintEn: "A traveller paid twice by card (the second payment is refunded), a card hold expired before it was charged, or a refund made in Stripe needs a look.",
  },
  driver_paused: {
    es: "Conductor suspendido con viajes",
    en: "Suspended driver with trips",
    hintEs: "Se suspendió o rechazó a un conductor que tenía viajes asignados: ya no los ve y hay que reasignarlos.",
    hintEn: "A driver with assigned trips was suspended or rejected: they no longer see them and the trips need a new driver.",
  },
  trip_overdue: {
    es: "Viaje sin terminar",
    en: "Trip not ended",
    hintEs: "Un viaje sigue «en curso» 4 horas después de la llegada prevista: ya no se comparte la ubicación.",
    hintEn: "A trip is still \"in progress\" 4 hours after its expected arrival: location sharing has stopped.",
  },
  chat_report: {
    es: "Chat reportado o bloqueado",
    en: "Chat reported or blocked",
    hintEs: "Un viajero o un conductor reportó o bloqueó el chat de un viaje (Mensajes marcados).",
    hintEn: "A traveller or driver reported or blocked a trip chat (Flagged messages).",
  },
};

export interface AlertPrefs {
  muted_kinds: string[];
  /** Costa Rica hours 0–23; both set = no pushes from start until end (may cross midnight). */
  quiet_start: number | null;
  quiet_end: number | null;
}

/** Costa Rica is UTC−6 all year (no daylight saving). */
export function costaRicaHour(at: Date): number {
  return (at.getUTCHours() + 24 - 6) % 24;
}

export function inQuietHours(p: AlertPrefs | null, at: Date): boolean {
  if (!p || p.quiet_start === null || p.quiet_end === null || p.quiet_start === p.quiet_end) return false;
  const h = costaRicaHour(at);
  return p.quiet_start < p.quiet_end ? h >= p.quiet_start && h < p.quiet_end : h >= p.quiet_start || h < p.quiet_end;
}

/** Does this admin want this alert on their phones right now? No settings saved = everything, always. */
export function wantsAlert(p: AlertPrefs | null, kind: AlertKind, at: Date): boolean {
  if (!p) return true;
  if (p.muted_kinds.includes(kind)) return false;
  return !inQuietHours(p, at);
}

/** "Tonight": a pickup from now until 12 hours from now. */
export const TONIGHT_HOURS = 12;
export function isTonight(scheduledAt: string | null | undefined, now: Date): boolean {
  if (!scheduledAt) return false;
  const ms = new Date(scheduledAt).getTime() - now.getTime();
  return Number.isFinite(ms) && ms >= 0 && ms <= TONIGHT_HOURS * 3600000;
}

/** Give a brand-new booking this long before the "no driver" alert (the "tonight" alert already went out). */
export const NO_DRIVER_GRACE_MIN = 30;
const OPEN_STATUSES = ["pending_payment", "pending_bids", "confirmed"];

export interface UnassignedRow {
  id: string;
  status: string;
  assigned_driver_id: string | null;
  scheduled_at: string | null;
  created_at: string;
  no_driver_alert_at: string | null;
}

/** Bookings that need the "trip without a driver" alert now (once each: no_driver_alert_at). */
export function pickupsWithoutDriver<T extends UnassignedRow>(rows: T[], now: Date): T[] {
  return rows.filter(
    (b) =>
      OPEN_STATUSES.includes(b.status) &&
      !b.assigned_driver_id &&
      !b.no_driver_alert_at &&
      isTonight(b.scheduled_at, now) &&
      now.getTime() - new Date(b.created_at).getTime() >= NO_DRIVER_GRACE_MIN * 60000,
  );
}

/** A driver's last known position, as /api/cron/eta reads it (driver_locations). */
export interface PositionRow {
  driver_id: string;
  booking_id: string | null;
  recorded_at?: string | null;
}

/** A position this recent means the driver's phone is sharing right now. */
export const FRESH_POSITION_MIN = 15;

/**
 * Where a driver's position stands for one upcoming pickup:
 *   "this_trip"  — the position is attached to this booking (estimate the arrival);
 *   "other_trip" — a fresh position attached to another of their trips (typically one still
 *                  marked "in progress"): the phone IS sharing, so "no driver location" would be
 *                  a false alarm; the stale-trip alert (trip_overdue) covers the forgotten trip;
 *   "none"       — nothing usable: the "no driver location" alert may apply.
 */
export function positionFor(locs: readonly PositionRow[], driverId: string, bookingId: string, now: Date): "this_trip" | "other_trip" | "none" {
  const mine = locs.filter((l) => l.driver_id === driverId);
  if (mine.some((l) => l.booking_id === bookingId)) return "this_trip";
  const fresh = mine.some((l) => {
    if (!l.booking_id || !l.recorded_at) return false;
    const age = now.getTime() - new Date(l.recorded_at).getTime();
    return Number.isFinite(age) && age <= FRESH_POSITION_MIN * 60000;
  });
  return fresh ? "other_trip" : "none";
}

/** "M." from "María López": never the full name, never anything that looks like an email or phone. */
export function guestInitial(name: string | null | undefined): string {
  const m = (name ?? "").trim().match(/\p{L}/u);
  return m ? `${m[0].toUpperCase()}.` : "";
}

export interface AlertFacts {
  ref: string;
  route: string;
  when: string;
  guestName?: string | null;
  driver?: string | null;
  lateMin?: number;
  /** Minutes until the pickup. */
  minutes?: number;
  stars?: number;
  /** Items in one request. */
  count?: number;
  reason?:
    | "driver_dropped"
    | "team"
    | "double_refunded"
    | "double_refund_failed"
    | "save_failed"
    | "refund_active"
    | "refund_check"
    | "suspended"
    | "rejected";
  /** chat_report: a report (with its reason, in Spanish) or a block, by the traveller or the driver. */
  chat?: { action: "report" | "block"; by: "client" | "driver"; reason?: string };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * The short Spanish text on the lock screen. Ref + route + time, the traveller's initial at
 * most; never the traveller's phone, email or full name (a lock screen can be seen by anyone).
 */
export function alertText(kind: SendKind, f: AlertFacts): { title: string; body: string } {
  const who = guestInitial(f.guestName);
  const trip = clip(`${f.route} · ${f.when}${who ? ` · ${who}` : ""}`, 150);
  const d = f.driver ? clip(f.driver, 40) : "El conductor";
  let title: string;
  let body: string;
  switch (kind) {
    case "late_driver":
      title = `Conductor atrasado · ${f.ref}`;
      body = `${d} llegaría ~${f.lateMin ?? "?"} min tarde. ${trip}`;
      break;
    case "no_location":
      title = `Sin ubicación del conductor · ${f.ref}`;
      body = `Recogida en ${Math.max(0, f.minutes ?? 0)} min y ${f.driver ? d : "el conductor"} no comparte su ubicación. Llámelo. ${trip}`;
      break;
    case "no_driver":
      title = `Sin conductor · ${f.ref}`;
      body = `Recogida en ${formatIn(f.minutes)} y no hay conductor asignado. ${trip}`;
      break;
    case "tonight":
      title = `Reserva para hoy · ${f.ref}`;
      body = `Nueva solicitud con recogida en ${formatIn(f.minutes)}${f.count && f.count > 1 ? ` (${f.count} servicios)` : ""}. ${trip}`;
      break;
    case "driver_removed":
      title = `Conductor retirado · ${f.ref}`;
      body = `${d} ${f.reason === "driver_dropped" ? "se retiró del viaje" : "fue retirado por el equipo"}. Revise la asignación. ${trip}`;
      break;
    case "low_rating":
      title = `Calificación baja (${f.stars ?? "?"}★) · ${f.ref}`;
      body = `Conductor: ${d}. ${trip}`;
      break;
    case "new_request":
      title = `Solicitud nueva · ${f.ref}`;
      body = `${f.count && f.count > 1 ? `${f.count} servicios. ` : ""}${trip}`;
      break;
    case "driver_lead":
      // route = where they live · vehicle; the driver by initial only, like travellers.
      title = `Solicitud de conductor${who ? ` · ${who}` : ""}`;
      body = clip(`${f.route}. Ábrala en Conductores → Solicitudes para invitarle a la app.`, 240);
      break;
    case "payment_problem":
      // ref = the booking refs on that card payment.
      // reason "double_refunded" / "double_refund_failed": a second card payment for a trip that
      // didn't owe it (2026-12-19); "save_failed": a card payment was charged but couldn't be saved
      // on the booking (2026-12-19); "refund_active": a refund made in Stripe for a booking that is
      // still active, "refund_check": a refund made in Stripe that couldn't be recorded on its own
      // (2026-12-30); otherwise a hold that expired.
      if (f.reason === "refund_active") {
        title = `Reembolso en Stripe, reserva activa · ${f.ref}`;
        body = clip(`Se hizo un reembolso con tarjeta en Stripe, pero la reserva sigue activa: no se canceló sola. Revise si hay que cancelarla o ajustar el precio.${f.route ? ` ${f.route}` : ""}`, 240);
      } else if (f.reason === "refund_check") {
        title = `Reembolso de Stripe sin anotar · ${f.ref}`;
        body = clip(`Se hizo un reembolso con tarjeta en Stripe que no se pudo anotar solo (ya hay otro monto anotado, o supera lo recibido). Revíselo en la reserva.${f.route ? ` ${f.route}` : ""}`, 240);
      } else if (f.reason === "save_failed") {
        title = `Pago cobrado que no se guardó · ${f.ref}`;
        body = clip(`Se cobró un pago con tarjeta pero no se pudo guardar en la reserva. Stripe lo reintenta solo; si en una hora no aparece, revise en Stripe. No cobre de nuevo al viajero.${f.route ? ` ${f.route}` : ""}`, 240);
      } else if (f.reason === "double_refunded") {
        title = `Pago doble devuelto · ${f.ref}`;
        body = clip(`Llegó un segundo pago con tarjeta que el viaje no debía y se devolvió completo, solo. Revise en Stripe y avise al viajero.${f.route ? ` ${f.route}` : ""}`, 240);
      } else if (f.reason === "double_refund_failed") {
        title = `Pago doble SIN devolver · ${f.ref}`;
        body = clip(`Llegó un segundo pago con tarjeta que el viaje no debía y no se pudo devolver solo. Devuélvalo a mano en Stripe.${f.route ? ` ${f.route}` : ""}`, 240);
      } else {
        title = `Pago con tarjeta vencido · ${f.ref}`;
        body = clip(`La retención de la tarjeta venció antes de cobrarse: no se cobró nada. Pida el pago al viajero antes del viaje.${f.route ? ` ${f.route}` : ""}`, 240);
      }
      break;
    case "driver_paused":
      // ref = the refs of the driver's trips still to do; count = how many.
      title = clip(`${f.reason === "rejected" ? "Conductor rechazado" : "Conductor suspendido"} con ${f.count ?? 0} ${f.count === 1 ? "viaje" : "viajes"}`, 80);
      body = clip(`${d} ya no ve estos viajes: ${f.ref}. Reasígnelos.`, 240);
      break;
    case "trip_overdue":
      title = `Viaje sin terminar · ${f.ref}`;
      body = `Sigue «en curso» 4 h después de la llegada prevista; ya no se comparte la ubicación. Confirme con ${f.driver ? d : "el conductor"} y ciérrelo. ${trip}`;
      break;
    case "chat_report": {
      // Who and why only: never the traveller's name or contact details, never the note.
      const by = f.chat?.by === "driver" ? "El conductor" : "El viajero";
      if (f.chat?.action === "block") {
        title = `Chat bloqueado · ${f.ref}`;
        body = `${by} bloqueó el chat: ya no pueden escribirse. Contacte a ambos y coordine el viaje; puede desbloquearlo en Mensajes marcados.`;
      } else {
        title = `Chat reportado · ${f.ref}`;
        body = `${by} reportó el chat${f.chat?.reason ? `: ${clip(f.chat.reason, 80)}` : ""}. Revíselo en Mensajes marcados.`;
      }
      break;
    }
    case "test":
      title = "Prueba de alertas";
      body = "Las alertas del equipo llegan a este teléfono.";
      break;
  }
  return { title: clip(title, 80), body: clip(body, 240) };
}

function formatIn(minutes: number | undefined): string {
  const m = Math.max(0, Math.round(minutes ?? 0));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Read the settings form: ticked boxes are "on"; quiet hours only when both ends are valid. */
export function parsePrefsForm(fd: { get(name: string): unknown }): AlertPrefs {
  const muted_kinds = ALERT_KINDS.filter((k) => fd.get(`kind_${k}`) !== "on");
  const hour = (v: unknown) => {
    const s = String(v ?? "");
    if (!/^\d{1,2}$/.test(s)) return null;
    const n = Number(s);
    return n >= 0 && n <= 23 ? n : null;
  };
  const a = hour(fd.get("quiet_start"));
  const b = hour(fd.get("quiet_end"));
  return a === null || b === null || a === b ? { muted_kinds, quiet_start: null, quiet_end: null } : { muted_kinds, quiet_start: a, quiet_end: b };
}
