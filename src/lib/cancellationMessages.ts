/**
 * Emails sent when the TEAM cancels a booking from the booking page with
 * "Avisar al viajero y al conductor" ticked (Jorge, 2026-11-12: by email):
 *   - the traveller, in their booking language (trips.language; Spanish with "usted");
 *   - the assigned driver, in their language (profiles.app_lang, Spanish by default). The driver's
 *     email never holds the traveller's name, phone, email or anything about price or refunds.
 * And the team alert when a driver is removed from a booking (Spanish, to ADMIN_NOTIFY_EMAIL).
 * Launch rehearsal 2026-12-31: the card fee taken off a refund is said with its numbers, a no-show
 * is worded as one, the traveller is emailed when the refund is sent (refundSentEmail), the trip
 * page shows the refund of a cancelled booking (tripRefundNote) and the driver's app gets a push.
 *
 * Plain TypeScript without imports, so `npm run test:crm` runs it with Node.
 */

export interface MailText {
  subject: string;
  lines: string[];
  button?: { label: string; url: string };
  lang: "en" | "es";
}

const usd = (n: number) => `$${n.toFixed(2)}`;
const firstName = (n: string | null) => (n ?? "").trim().split(/\s+/)[0] ?? "";

export interface TravellerCancel {
  lang: "en" | "es";
  guestName: string | null;
  ref: string;
  /** "SJO Airport → Manuel Antonio" or the tour, in `lang`. */
  what: string;
  /** The pickup, formatted in `lang`. */
  when: string;
  by: "traveller" | "team" | "driver" | "weather";
  amountReceived: number;
  refundDue: number;
  tripUrl: string | null;
  /** The traveller didn't show up at the pickup (only read when `by` is "traveller"). */
  noShow?: boolean;
  /** The card-processing fee taken off the refund, USD (refundFeeTakenOff); 0 or left out: none. */
  cardFee?: number;
}

const cents = (n: number | string | null | undefined) => Math.round((Number.isFinite(Number(n)) ? Number(n) : 0) * 100);

/**
 * The card-processing fee that was taken off a refund, USD, worked out from what was saved when
 * the booking was cancelled (booking_refunds): only when the traveller cancelled in time
 * ("free_24h") and the team kept the policy's amount. Anything else (we cancelled, weather, late,
 * an amount the team changed by hand) → 0, so no message ever calls another difference "the fee".
 */
export function refundFeeTakenOff(r: { rule: string; policy: number | string; due: number | string; received: number | string }): number {
  const due = cents(r.due);
  const received = cents(r.received);
  if (r.rule !== "free_24h" || due !== cents(r.policy) || due <= 0 || due >= received) return 0;
  return (received - due) / 100;
}

/** Where a traveller with a question goes once the booking is cancelled (its chat is closed). */
const askUs = (es: boolean) =>
  es
    ? "Si tiene alguna pregunta, responda a este correo o escríbanos por WhatsApp desde la página de su viaje."
    : "If you have any questions, reply to this email or message us on WhatsApp from your trip page.";

export function travellerCancelEmail(c: TravellerCancel): MailText {
  const es = c.lang === "es";
  const n = firstName(c.guestName);
  const hi = es ? (n ? `Hola ${n},` : "Hola,") : `Hi ${n || "there"},`;
  const noShow = c.by === "traveller" && c.noShow === true;
  const fee = cents(c.cardFee);
  const feeOff = fee > 0 && c.refundDue > 0 && cents(c.refundDue) + fee === cents(c.amountReceived);
  const why =
    c.by === "traveller"
      ? noShow
        ? es ? "porque no pudimos encontrarle en el punto de recogida" : "because we could not find you at the pickup point"
        : es ? "como nos pidió" : "as you asked"
      : c.by === "weather"
        ? es ? "por el clima o por el estado de las carreteras o del parque" : "because of weather, road or park conditions"
        : "";
  const main = es
    ? `Su reserva ${c.ref} (${c.what}, ${c.when}, hora de Costa Rica) quedó cancelada${why ? ` ${why}` : ""}.`
    : `Your booking ${c.ref} (${c.what}, ${c.when}, Costa Rica time) has been cancelled${why ? ` ${why}` : ""}.`;
  const sorry =
    c.by === "team" || c.by === "driver"
      ? es
        ? "Lamentamos mucho tener que cancelarla."
        : "We're very sorry we had to cancel it."
      : c.by === "weather"
        ? es
          ? "Si prefiere otra fecha, respóndanos y con gusto la cambiamos."
          : "If you'd rather go on another date, just reply and we'll gladly rebook it."
        : "";
  const money =
    feeOff
      ? es
        ? `Le reembolsaremos ${usd(c.refundDue)}: los ${usd(c.amountReceived)} que pagó menos la comisión de procesamiento de la tarjeta de ${usd(fee / 100)}, que retiene la procesadora de la tarjeta. Se lo enviaremos por el mismo medio con que pagó y le avisaremos cuando se haya enviado.`
        : `We'll refund ${usd(c.refundDue)}: the ${usd(c.amountReceived)} you paid minus the ${usd(fee / 100)} card-processing fee, which the card company keeps. It goes back to the way you paid, and we'll let you know once it has been sent.`
      : c.refundDue > 0
        ? es
          ? `Le reembolsaremos ${usd(c.refundDue)} por el mismo medio con que pagó, y le avisaremos cuando se haya enviado.`
          : `We'll refund ${usd(c.refundDue)} to the way you paid, and let you know once it has been sent.`
      : c.amountReceived > 0
        ? es
          ? "Según nuestra política de cancelación, esta cancelación no tiene reembolso."
          : "Under our cancellation policy, this cancellation isn't refunded."
        : "";
  return {
    lang: c.lang,
    subject: es ? `Su reserva ${c.ref} quedó cancelada` : `Your booking ${c.ref} is cancelled`,
    lines: [
      hi,
      main,
      sorry,
      money,
      askUs(es),
    ].filter(Boolean),
    ...(c.tripUrl ? { button: { label: es ? "Abrir la página de su viaje" : "Open your trip page", url: c.tripUrl } } : {}),
  };
}

export interface RefundSent {
  lang: "en" | "es";
  guestName: string | null;
  ref: string;
  /** What was sent back, USD. */
  amount: number;
  /** booking_refunds.refund_method: "card" | "sinpe" | "transfer" | "cash". */
  method: string;
  tripUrl: string | null;
}

/**
 * To the traveller when the refund is recorded as paid (by the team, or from Stripe's refund):
 * the note the cancellation email promised ("we'll let you know once it has been sent").
 */
export function refundSentEmail(r: RefundSent): MailText {
  const es = r.lang === "es";
  const n = firstName(r.guestName);
  const start = es ? `Su reembolso de ${usd(r.amount)} de la reserva ${r.ref}` : `Your refund of ${usd(r.amount)} for booking ${r.ref}`;
  const how =
    r.method === "card"
      ? es
        ? `${start} fue enviado por el mismo medio con que pagó. Los bancos suelen mostrarlo en un plazo de 5 a 10 días hábiles.`
        : `${start} has been sent to the way you paid. Banks usually show it within 5 to 10 business days.`
      : r.method === "sinpe"
        ? es ? `${start} fue enviado por SINPE Móvil.` : `${start} has been sent by SINPE Móvil.`
        : r.method === "transfer"
          ? es
            ? `${start} fue enviado por transferencia bancaria. Puede tardar unos días hábiles en llegar.`
            : `${start} has been sent by bank transfer. It can take a few business days to arrive.`
          : r.method === "cash"
            ? es ? `${start} fue devuelto en efectivo.` : `${start} has been returned in cash.`
            : es ? `${start} fue enviado.` : `${start} has been sent.`;
  return {
    lang: r.lang,
    subject: es ? `Su reembolso de la reserva ${r.ref} fue enviado` : `Your refund for ${r.ref} has been sent`,
    lines: [es ? (n ? `Hola ${n},` : "Hola,") : `Hi ${n || "there"},`, how, askUs(es)],
    ...(r.tripUrl ? { button: { label: es ? "Abrir la página de su viaje" : "Open your trip page", url: r.tripUrl } } : {}),
  };
}

/** The columns of booking_refunds the trip page reads (numbers arrive as text from the database). */
export interface RefundRecord {
  amount_received: number | string;
  refund_policy: number | string;
  refund_rule: string;
  refund_due: number | string;
  refund_paid_amount: number | string | null;
  refund_paid_on: string | null;
  refund_method: string | null;
}

/**
 * What the private trip page says about the money of a CANCELLED booking, from the refund record
 * saved at cancellation (the same numbers the team's booking page shows; nothing is worked out
 * again): a refund on its way, a refund sent (`paidOn` = its date, already formatted), no refund
 * under the policy, or nothing ("none": never paid, or no record).
 */
export function tripRefundNote(
  lang: "en" | "es",
  r: RefundRecord | null | undefined,
  paidOn: string,
): { state: "none" | "due" | "sent" | "no_refund"; text: string } {
  const es = lang === "es";
  if (!r) return { state: "none", text: "" };
  const received = cents(r.amount_received);
  const due = cents(r.refund_due);
  const paid = cents(r.refund_paid_amount);
  if (received <= 0 && paid <= 0) return { state: "none", text: "" };
  const fee = cents(refundFeeTakenOff({ rule: r.refund_rule, policy: r.refund_policy, due: r.refund_due, received: r.amount_received }));
  const feeNote = (amount: number) =>
    fee > 0 && amount === due
      ? es
        ? ` (${usd(received / 100)} pagados, menos la comisión de procesamiento de la tarjeta de ${usd(fee / 100)})`
        : ` (${usd(received / 100)} paid, minus the ${usd(fee / 100)} card-processing fee)`
      : "";
  if (paid > 0) {
    const on = paidOn ? (es ? ` el ${paidOn}` : ` on ${paidOn}`) : "";
    return {
      state: "sent",
      text: es ? `Reembolso de ${usd(paid / 100)} enviado${on}${feeNote(paid)}.` : `Refund of ${usd(paid / 100)} sent${on}${feeNote(paid)}.`,
    };
  }
  if (due > 0)
    return {
      state: "due",
      text: es
        ? `Reembolso de ${usd(due / 100)} en camino por el mismo medio con que pagó${feeNote(due)}.`
        : `Refund of ${usd(due / 100)} on its way to the way you paid${feeNote(due)}.`,
    };
  return { state: "no_refund", text: es ? "Sin reembolso según nuestra política de cancelación." : "No refund under our cancellation policy." };
}

/**
 * The same line for the traveller app's trip screen, in both languages (the app has its own
 * English / Spanish switch): null when the trip page would say nothing ("none").
 */
export function appRefundNote(
  r: RefundRecord | null | undefined,
  paidOn: { en: string; es: string },
): { state: "due" | "sent" | "no_refund"; en: string; es: string } | null {
  const en = tripRefundNote("en", r, paidOn.en);
  if (en.state === "none") return null;
  return { state: en.state, en: en.text, es: tripRefundNote("es", r, paidOn.es).text };
}

export interface DriverCancel {
  lang: "en" | "es";
  driverName: string | null;
  ref: string;
  /** Towns only, e.g. "SJO Airport → Manuel Antonio". */
  route: string;
  /** The pickup, formatted in `lang`. */
  when: string;
  tripsUrl: string;
}

/** To the assigned driver: the trip is off. No traveller details, no price, no refund. */
export function driverCancelEmail(d: DriverCancel): MailText {
  const es = d.lang === "es";
  const n = firstName(d.driverName);
  return {
    lang: d.lang,
    subject: es ? `Viaje cancelado: ${d.ref} · ${d.when}` : `Trip cancelled: ${d.ref} · ${d.when}`,
    lines: [
      es ? (n ? `Hola ${n}:` : "Hola:") : `Hi ${n || "there"},`,
      es
        ? `El viaje ${d.ref} (${d.route}, recogida ${d.when}, hora de Costa Rica) fue cancelado. Ya no tiene que hacerlo.`
        : `The trip ${d.ref} (${d.route}, pickup ${d.when}, Costa Rica time) was cancelled. You no longer need to drive it.`,
      es
        ? "Si tiene alguna pregunta, escríbale a nuestro equipo por WhatsApp."
        : "If you have any questions, message our team on WhatsApp.",
    ],
    button: { label: es ? "Ver mis viajes" : "See my trips", url: d.tripsUrl },
  };
}

/** The same news as a push to the driver's app. No traveller details, no price, no refund. */
export function driverCancelPush(lang: "en" | "es", d: { ref: string; route: string; when: string }): { title: string; body: string } {
  const es = lang === "es";
  return {
    title: es ? `Viaje cancelado: ${d.ref}` : `Trip cancelled: ${d.ref}`,
    body: es ? `${d.route} · ${d.when}\nYa no tiene que hacerlo.` : `${d.route} · ${d.when}\nYou no longer need to drive it.`,
  };
}

/** Only an approved driver gets the push: a suspended or rejected one no longer sees the trip (as in the chat). */
export function pushCancelToDriver(kycStatus: string | null | undefined): boolean {
  return kycStatus === "approved";
}

/**
 * To a driver the TEAM removed from a trip (Jorge, 2026-11-12): short and neutral, no reason, no
 * traveller details, no price. Not sent when the driver cancelled (they already know).
 */
export function driverReassignedEmail(d: DriverCancel): MailText {
  const es = d.lang === "es";
  const n = firstName(d.driverName);
  return {
    lang: d.lang,
    subject: es ? `Viaje reasignado: ${d.ref} · ${d.when}` : `Trip reassigned: ${d.ref} · ${d.when}`,
    lines: [
      es ? (n ? `Hola ${n}:` : "Hola:") : `Hi ${n || "there"},`,
      es
        ? `El viaje ${d.ref} (${d.route}, recogida ${d.when}, hora de Costa Rica) fue reasignado. Ya no tiene que hacerlo.`
        : `The trip ${d.ref} (${d.route}, pickup ${d.when}, Costa Rica time) was reassigned. You no longer need to drive it.`,
      es ? "Gracias. Si tiene alguna pregunta, escríbale a nuestro equipo por WhatsApp." : "Thank you. If you have any questions, message our team on WhatsApp.",
    ],
    button: { label: es ? "Ver mis viajes" : "See my trips", url: d.tripsUrl },
  };
}

export interface DriverRemovedAlert {
  ref: string;
  route: string;
  when: string;
  driver: string;
  reason: "driver_dropped" | "team";
  /** True when the booking went back to "open for drivers". */
  reopened: boolean;
  replacedBy: string | null;
  bookingUrl: string;
}

/** To the team (Spanish): a driver was removed from a booking. */
export function driverRemovedTeamEmail(a: DriverRemovedAlert): MailText {
  return {
    lang: "es",
    subject: `Conductor retirado: ${a.ref} · ${a.when}`,
    lines: [
      `${a.driver} ya no está asignado a la reserva ${a.ref} (${a.route}, recogida ${a.when}, hora de Costa Rica).`,
      `Motivo: ${a.reason === "driver_dropped" ? "el conductor canceló o se retiró" : "decisión del equipo"}.`,
      a.replacedBy
        ? `Nuevo conductor: ${a.replacedBy}. El viajero recibe el correo de «conductor confirmado».`
        : a.reopened
          ? "La reserva volvió a «Abierta para conductores» y los conductores reciben el aviso del trabajo. Asigne a otro conductor."
          : "La reserva no tiene conductor: asigne a otro.",
      "Al viajero NO se le avisó del cambio. Solo recibe el correo de «conductor confirmado» cuando haya un conductor nuevo.",
    ],
    button: { label: "Abrir la reserva", url: a.bookingUrl },
  };
}
