/**
 * What a driver is told when the team decides on their application or one of their vehicles
 * (Jorge, 2026-11-12: a driver added a vehicle and never knew whether it went through).
 * One push to the driver app + one email, in the driver's language (profiles.app_lang,
 * Spanish by default; "conductor", "usted"). Only about that driver's own account and vehicle.
 *
 * No imports, so `npm run test:admin` checks the wording. Sending is in driverReviewSend.ts.
 */

export type DriverNotice =
  | { kind: "driver_approved" }
  | { kind: "driver_rejected"; note: string | null }
  /** The team paused the account: the one message a suspended driver still gets (2026-12-31). */
  | { kind: "driver_suspended"; note: string | null }
  /** A suspended driver approved again: not a first approval. */
  | { kind: "driver_reinstated"; note: string | null }
  /** `ready` false: approved, but it can't take jobs yet (expired document, driver not approved…). */
  | { kind: "vehicle_approved"; vehicle: string; ready?: boolean }
  | { kind: "vehicle_rejected"; vehicle: string; note: string | null }
  | { kind: "vehicle_suspended"; vehicle: string; note: string | null }
  | { kind: "vehicle_category"; vehicle: string; category: string };

export interface NoticeText {
  /** Push title and body (short). */
  title: string;
  body: string;
  /** Email subject and paragraphs. */
  subject: string;
  lines: string[];
}

/** The team's message, if one was written, as its own line. */
function noteLine(note: string | null, lang: "es" | "en"): string[] {
  const n = (note ?? "").trim();
  if (!n) return [];
  return [lang === "en" ? `Message from our team: ${n}` : `Mensaje de nuestro equipo: ${n}`];
}

/** `whatsapp`: our team's number as shown to people ("+506 …"), for the notices that say how to reach us. */
export function driverNoticeText(n: DriverNotice, lang: "es" | "en", firstName = "", whatsapp = ""): NoticeText {
  const en = lang === "en";
  const hi = en ? `Hi${firstName ? ` ${firstName}` : ""},` : `Hola${firstName ? ` ${firstName}` : ""}:`;
  const docs = en
    ? "You can see the details under Documents in the driver app."
    : "Puede ver el detalle en Documentos, en la app de conductores.";
  switch (n.kind) {
    case "driver_approved": {
      const body = en
        ? "Your driver application was approved. You can receive jobs once you have an approved vehicle."
        : "Su solicitud como conductor fue aprobada. Puede recibir trabajos cuando tenga un vehículo aprobado.";
      return { title: en ? "You're approved" : "Solicitud aprobada", body, subject: en ? "Your driver application was approved" : "Su solicitud como conductor fue aprobada", lines: [hi, body, docs] };
    }
    case "driver_rejected": {
      const body = en ? "Your driver application was not approved." : "Su solicitud como conductor no fue aprobada.";
      return {
        title: en ? "Application not approved" : "Solicitud no aprobada",
        body: [body, ...noteLine(n.note, lang)].join(" "),
        subject: en ? "Your driver application" : "Su solicitud como conductor",
        lines: [hi, body, ...noteLine(n.note, lang), docs],
      };
    }
    case "driver_suspended": {
      const body = en
        ? "Your driver account is paused: for now you can't see jobs, your trips or the chat."
        : "Su cuenta de conductor está en pausa: por ahora no puede ver trabajos, sus viajes ni el chat.";
      const trips = en
        ? "Our team will take care of the trips that were assigned to you."
        : "Nuestro equipo se encargará de los viajes que tenía asignados.";
      const contact = en
        ? `To talk about it, message our team on WhatsApp${whatsapp ? ` at ${whatsapp}` : ""}.`
        : `Para hablar de esto, escriba a nuestro equipo por WhatsApp${whatsapp ? ` al ${whatsapp}` : ""}.`;
      return {
        title: en ? "Account paused" : "Cuenta en pausa",
        body: [body, ...noteLine(n.note, lang)].join(" "),
        subject: en ? "Your driver account is paused" : "Su cuenta de conductor está en pausa",
        lines: [hi, body, ...noteLine(n.note, lang), trips, contact],
      };
    }
    case "driver_reinstated": {
      const body = en
        ? "Your driver account is active again: you have access to open jobs, your trips and the chat again."
        : "Su cuenta de conductor está activa de nuevo: vuelve a tener acceso a los trabajos disponibles, a sus viajes y al chat.";
      return {
        title: en ? "Account active again" : "Cuenta activa de nuevo",
        body: [body, ...noteLine(n.note, lang)].join(" "),
        subject: en ? "Your driver account is active again" : "Su cuenta de conductor está activa de nuevo",
        lines: [hi, body, ...noteLine(n.note, lang), docs],
      };
    }
    case "vehicle_approved": {
      const body =
        n.ready === false
          ? en
            ? `Your vehicle ${n.vehicle} was approved. It can't receive jobs yet: the pending items in your profile still need fixing (for example, an expired document).`
            : `Su vehículo ${n.vehicle} fue aprobado. Para recibir trabajos todavía falta resolver los pendientes de su perfil (por ejemplo, un documento vencido).`
          : en
            ? `Your vehicle ${n.vehicle} was approved. You can now receive jobs with it.`
            : `Su vehículo ${n.vehicle} fue aprobado. Ya puede recibir trabajos.`;
      return { title: en ? "Vehicle approved" : "Vehículo aprobado", body, subject: en ? `Vehicle approved: ${n.vehicle}` : `Vehículo aprobado: ${n.vehicle}`, lines: [hi, body, docs] };
    }
    case "vehicle_rejected": {
      const body = en ? `Your vehicle ${n.vehicle} was not approved.` : `Su vehículo ${n.vehicle} no fue aprobado.`;
      return {
        title: en ? "Vehicle not approved" : "Vehículo no aprobado",
        body: [body, ...noteLine(n.note, lang)].join(" "),
        subject: en ? `Vehicle not approved: ${n.vehicle}` : `Vehículo no aprobado: ${n.vehicle}`,
        lines: [hi, body, ...noteLine(n.note, lang), docs],
      };
    }
    case "vehicle_suspended": {
      const body = en
        ? `Your vehicle ${n.vehicle} is on hold: it can't receive new jobs for now.`
        : `Su vehículo ${n.vehicle} quedó en pausa: por ahora no puede recibir trabajos nuevos.`;
      return {
        title: en ? "Vehicle on hold" : "Vehículo en pausa",
        body: [body, ...noteLine(n.note, lang)].join(" "),
        subject: en ? `Vehicle on hold: ${n.vehicle}` : `Vehículo en pausa: ${n.vehicle}`,
        lines: [hi, body, ...noteLine(n.note, lang), docs],
      };
    }
    case "vehicle_category": {
      const body = en
        ? `Your vehicle ${n.vehicle} is now in the ${n.category} category: you'll receive the jobs of that category.`
        : `Su vehículo ${n.vehicle} quedó en la categoría ${n.category}: recibirá los trabajos de esa categoría.`;
      return { title: en ? "Vehicle category set" : "Categoría del vehículo", body, subject: en ? `Vehicle category: ${n.vehicle}` : `Categoría del vehículo: ${n.vehicle}`, lines: [hi, body, docs] };
    }
  }
}

/** Which notice a decision deserves, or null (nothing changed, or "changes checked"). Sent once per change. */
export function driverDecisionNotice(before: string | null, decision: string, note: string | null): DriverNotice | null {
  if (decision === "approve" && before === "suspended") return { kind: "driver_reinstated", note };
  if (decision === "approve" && before !== "approved") return { kind: "driver_approved" };
  if (decision === "reject" && before !== "rejected") return { kind: "driver_rejected", note };
  if (decision === "suspend" && before !== "suspended") return { kind: "driver_suspended", note };
  return null;
}

/**
 * The message to store with a decision on a driver. The form comes pre-filled with the stored
 * message, so approving a suspended or rejected driver used to keep "Suspendido por…" on their
 * portal as "Mensaje de nuestro equipo". On that approval the old text is dropped unless the
 * admin wrote a different one in the same save.
 */
export function noteToKeep(before: string | null, decision: string, typed: string | null, stored: string | null): string | null {
  const t = (typed ?? "").trim() || null;
  if (decision === "approve" && (before === "suspended" || before === "rejected") && t === ((stored ?? "").trim() || null)) return null;
  return t;
}

/** `ready`: can the driver take jobs with this vehicle right now (canTakeTrips in driverKyc.ts)? */
export function vehicleDecisionNotice(before: string | null, decision: string, vehicle: string, note: string | null, ready = true): DriverNotice | null {
  if (decision === "approve" && before !== "approved") return { kind: "vehicle_approved", vehicle, ready };
  if (decision === "reject" && before !== "rejected") return { kind: "vehicle_rejected", vehicle, note };
  if (decision === "suspend" && before !== "suspended") return { kind: "vehicle_suspended", vehicle, note };
  return null;
}

/** A vehicle's category set for the first time (it had none). */
export function firstCategoryNotice(beforeHadCategory: boolean, afterCategory: string | null, vehicle: string, label: string): DriverNotice | null {
  return !beforeHadCategory && afterCategory ? { kind: "vehicle_category", vehicle, category: label } : null;
}
