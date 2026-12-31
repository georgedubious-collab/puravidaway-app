/**
 * What the driver portal tells a driver about their own account, outside the profile page:
 * on "Mis viajes", "Trabajos disponibles", a trip link and when the database refuses an action.
 *
 * Launch rehearsal, 2026-12-31: a suspended driver read "Aún no tiene viajes", "necesita un
 * perfil aprobado" and "todavía no está aprobada", and an old trip link opened the customers'
 * 404 page. The rules (who can do what) stay in the database and in driverKyc.ts; this file only
 * picks the true sentence. No imports, so `npm run test:driver-status` runs it directly.
 *
 * Spanish first ("usted", "conductor"); English when the driver switched the portal.
 */
type Lang = "es" | "en";

/** Suspended or rejected: the driver lost access to jobs, upcoming trips and chat (migration 0072). */
export type LostAccess = "suspended" | "rejected";

export function lostAccess(status: string | null | undefined): LostAccess | null {
  return status === "suspended" || status === "rejected" ? status : null;
}

export interface LostAccessText {
  /** The status word, as on the profile page ("Suspendido" / "No aprobado"). */
  title: string;
  body: string;
  /** How to reach us; the page turns "WhatsApp" into a link. Same sentence as the profile page. */
  contact: string;
}

/** `page`: where the driver landed. */
export function lostAccessText(kind: LostAccess, lang: Lang, page: "trips" | "jobs" | "trip"): LostAccessText {
  const en = lang === "en";
  const contact = en ? "Contact our team on WhatsApp." : "Contacte a nuestro equipo por WhatsApp.";
  if (kind === "suspended") {
    const more =
      page === "jobs"
        ? en
          ? "You can't see or ask for jobs for now."
          : "Por ahora no puede ver ni pedir trabajos."
        : page === "trips"
          ? en
            ? "For now you can't see your upcoming trips or their chat; our team is taking care of them. Your completed trips stay here."
            : "Por ahora no puede ver sus próximos viajes ni su chat; nuestro equipo se encarga de ellos. Sus viajes completados siguen aquí."
          : en
            ? "For now you can't open your upcoming trips or their chat; our team is taking care of them."
            : "Por ahora no puede abrir sus próximos viajes ni su chat; nuestro equipo se encarga de ellos.";
    return {
      title: en ? "Suspended" : "Suspendido",
      body: `${en ? "Your account is paused." : "Su cuenta está en pausa."} ${more}`,
      contact,
    };
  }
  const more =
    page === "jobs"
      ? en
        ? "You can't see or ask for jobs."
        : "No puede ver ni pedir trabajos."
      : en
        ? "You can't see trips or their chat."
        : "No puede ver viajes ni su chat.";
  return {
    title: en ? "Not approved" : "No aprobado",
    body: `${en ? "Your driver application was not approved." : "Su solicitud como conductor no fue aprobada."} ${more}`,
    contact,
  };
}

/* ------------------------- refusals from the database -------------------------- */

/**
 * offer_job() and driver_set_trip_status() refuse anyone who isn't an approved driver with one
 * of these two sentences. True for an applicant; wrong for a suspended driver ("not approved yet").
 */
export function isNotApprovedRefusal(dbMessage: string): boolean {
  return /^Your driver account is not approved for trips( yet)?\.$/.test(dbMessage);
}

/**
 * The sentence to answer with (English; driverDbMessage() puts it in Spanish), given the
 * driver's own status. Everything else passes through unchanged. The "paused" sentence is the
 * one the trip chat already answers (src/app/chat/actions.ts).
 */
export function driverRefusal(dbMessage: string, status: string | null | undefined): string {
  if (!isNotApprovedRefusal(dbMessage)) return dbMessage;
  if (status === "suspended") return "Your driver account is paused. Please contact our team.";
  if (status === "rejected") return "Your driver application was not approved. Please contact our team.";
  return dbMessage;
}

/* ------------------------------ an old trip link ------------------------------- */

/** /driver/trips/<id> for a trip that was given to another driver, or that doesn't exist. */
export function tripGoneText(lang: Lang): { title: string; body: string } {
  return lang === "en"
    ? {
        title: "This trip isn't in your list",
        body: "This trip is no longer assigned to you, or the link is wrong. If our team gave it to another driver, you got a message about it.",
      }
    : {
        title: "Este viaje no está en su lista",
        body: "Este viaje ya no está asignado a usted, o el enlace no es correcto. Si nuestro equipo se lo asignó a otro conductor, usted recibió un aviso.",
      };
}

/* --------------------------- the profile page's banner -------------------------- */

/** An approved driver: ready, waiting only for our check of a renewed document, or something to fix. */
export function approvedBanner(i: { ready: boolean; checking: boolean }): "ready" | "checking" | "fix" {
  return i.ready ? "ready" : i.checking ? "checking" : "fix";
}

export function approvedBannerText(kind: "ready" | "checking" | "fix", lang: Lang): string {
  const en = lang === "en";
  if (kind === "ready")
    return en
      ? "You're approved to receive trip requests. Keep your documents up to date here."
      : "Está aprobado para recibir solicitudes de viaje. Mantenga sus documentos al día aquí.";
  if (kind === "checking")
    return en
      ? "You're approved. We are checking your renewed document: you can ask for new jobs again as soon as our team approves it. Trips you already have are not affected, and there is nothing else you need to do."
      : "Está aprobado. Estamos revisando su documento renovado: podrá pedir trabajos nuevos en cuanto nuestro equipo lo apruebe. Los viajes que ya tiene no se ven afectados y no necesita hacer nada más.";
  return en
    ? "You're approved, but you can't receive trips until the items below are fixed (expired documents, or no approved vehicle yet)."
    : "Está aprobado, pero no puede recibir viajes hasta que se resuelvan los puntos de abajo (documentos vencidos o todavía ningún vehículo aprobado).";
}

/**
 * An applicant reads "Thanks! Everything is in" only when nothing is missing AND nothing in the
 * pending list blocks approval (an expired insurance sat right under that sentence).
 */
export function applicantAllIn(i: { complete: boolean; blocking: number }): boolean {
  return i.complete && i.blocking === 0;
}

/* ------------------------------- the job board ---------------------------------- */

export type JobsNotice = "checking" | "applicant" | "no_vehicle" | "documents";

/**
 * The amber note above the job list, or null for a driver who can ask for jobs.
 * `checking`: a replaced document is waiting for our check (review_hold).
 * `hasApprovedVehicle`: at least one vehicle the team approved (the board lists only jobs one
 * of the driver's approved vehicles can serve, so without one it is empty).
 */
export function jobsNotice(i: { status: string | null | undefined; ready: boolean; checking: boolean; hasApprovedVehicle: boolean }): JobsNotice | null {
  if (i.ready) return null;
  if (i.checking) return "checking";
  if (i.status !== "approved") return "applicant";
  if (!i.hasApprovedVehicle) return "no_vehicle";
  return "documents";
}

/** Text for every notice except "checking" (that one is HOLD_MESSAGE in driverKyc.ts). */
export function jobsNoticeText(kind: Exclude<JobsNotice, "checking">, lang: Lang): string {
  const en = lang === "en";
  if (kind === "applicant")
    return en
      ? "Open jobs appear here once our team approves your application and at least one vehicle."
      : "Los trabajos disponibles aparecen aquí cuando nuestro equipo apruebe su solicitud y al menos un vehículo.";
  if (kind === "no_vehicle")
    return en
      ? "Open jobs appear here once you have an approved vehicle with current documents."
      : "Los trabajos disponibles aparecen aquí cuando tenga un vehículo aprobado con documentos vigentes.";
  return en
    ? "To see and ask for jobs you need a current licence and at least one approved vehicle with current documents."
    : "Para ver y pedir trabajos necesita una licencia vigente y al menos un vehículo aprobado con documentos vigentes.";
}

/** "No open jobs right now" is only true for a driver who would see them. */
export function showEmptyBoard(notice: JobsNotice | null): boolean {
  return notice === null || notice === "checking";
}
