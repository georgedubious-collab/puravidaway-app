/**
 * The words of the "new job" alert to drivers (push and email), in the driver's language:
 * Spanish unless they switched the app to English. Pure text, so it can be tested
 * (scripts/test-dispatch.mjs). The payout is the exact amount, cents included: the same number
 * the job board, the trip and the earnings show (no bidding since 2026-12-19).
 */
export type JobAlertInput = {
  lang: "en" | "es";
  /** The driver's first name ("" when unknown). */
  first: string;
  /** "La Fortuna → Monteverde" or the tour's name, already in `lang`. */
  what: string;
  /** Pickup date and time, already in `lang`. */
  when: string;
  pax: number;
  /** The listed payout in dollars, e.g. 157.5. */
  payout: number;
  /** The job starts in the driver's home area. */
  near: boolean;
};

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

export function jobAlertPush(i: Omit<JobAlertInput, "first" | "near">): { title: string; body: string } {
  return i.lang === "en"
    ? { title: `New job: ${i.what}`, body: `${i.when} · ${i.pax} traveller${i.pax > 1 ? "s" : ""} · payout ${money(i.payout)} · open for 1 hour` }
    : { title: `Nuevo viaje: ${i.what}`, body: `${i.when} · ${i.pax} ${i.pax > 1 ? "pasajeros" : "pasajero"} · pago ${money(i.payout)} · abierto 1 hora` };
}

export function jobAlertEmail(i: JobAlertInput): { subject: string; lines: string[]; button: string } {
  const pay = money(i.payout);
  if (i.lang === "en") {
    return {
      subject: `New job: ${i.what} · ${i.when} · ${pay}`,
      lines: [
        `Hi ${i.first || "there"},`,
        `A new job is open: ${i.what}, pickup ${i.when} (Costa Rica time), ${i.pax} traveller${i.pax > 1 ? "s" : ""}. Payout: ${pay}.`,
        i.near ? "It starts in your area, so you get priority if you ask for it." : "",
        'If you want it, tap "I want it" on the job board within the next hour: each posting is open for 1 hour. Our team picks a driver and emails you if it\'s yours.',
      ].filter(Boolean),
      button: "See the job",
    };
  }
  return {
    subject: `Nuevo viaje: ${i.what} · ${i.when} · ${pay}`,
    lines: [
      i.first ? `Hola ${i.first}:` : "Hola:",
      `Hay un viaje nuevo disponible: ${i.what}, recogida ${i.when} (hora de Costa Rica), ${i.pax} ${i.pax > 1 ? "pasajeros" : "pasajero"}. Su pago: ${pay}.`,
      i.near ? "Empieza en su zona, así que usted tiene prioridad si lo pide." : "",
      'Si lo quiere, toque "Lo quiero" en Trabajos disponibles durante la próxima hora: cada publicación está abierta 1 hora. Nuestro equipo elige a un conductor y le escribe si el viaje es suyo.',
    ].filter(Boolean),
    button: "Ver el viaje",
  };
}
