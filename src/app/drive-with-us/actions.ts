"use server";

import { optionLabel, LEAD_AREAS, LEAD_ICT, LEAD_LANGUAGES, LEAD_PHONES, LEAD_VEHICLES, leadProblemText, parseDriverLead } from "@/lib/driverLeads";
import { ADMIN_EMAIL, SITE_URL } from "@/lib/email";
import { t, type PublicLang } from "@/lib/publicLang";
import { CONTACT_EMAIL } from "@/lib/site";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendTeamAlert } from "@/lib/teamAlerts";
import { alertText } from "@/lib/teamAlertRules";

export interface DriverLeadState {
  ok?: boolean;
  firstName?: string;
  error?: string;
  /** What was typed, sent back with an error so the form shows it again (launch rehearsal 2026-12-31). */
  values?: Record<string, string | string[]>;
}

/** The form's answers as typed (text fields cut to a sane length), to fill the form again after an error. */
function typed(fd: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const k of ["full_name", "phone_code", "phone", "email", "home_area", "vehicle", "seats", "ict", "phone_os", "agree"]) {
    const v = fd.get(k);
    if (typeof v === "string") out[k] = v.slice(0, 300);
  }
  out.languages = fd.getAll("languages").filter((x): x is string => typeof x === "string").slice(0, 10);
  return out;
}

/**
 * "Conduzca con nosotros" (/es/conduzca-con-nosotros, /drive-with-us): saves the request in
 * driver_leads (one row per email; sending again updates it) and alerts the team (email + push,
 * kind driver_lead) the first time. The invitation itself is sent from the admin
 * (src/app/admin/drivers/leadActions.ts). Contact details are never logged.
 */
export async function sendDriverLead(_prev: DriverLeadState, fd: FormData): Promise<DriverLeadState> {
  const lang: PublicLang = fd.get("lang") === "en" ? "en" : "es";
  // Honeypot: people never see this field; bots fill it. Pretend it worked.
  if (String(fd.get("website") ?? "").trim()) return { ok: true };

  const parsed = parseDriverLead((k) => fd.get(k), (k) => fd.getAll(k));
  if (!parsed.ok) return { error: leadProblemText(parsed.problem, lang), values: typed(fd) };
  const lead = parsed.lead;

  const unavailable = t(
    lang,
    `Sorry, the form isn't working right now. Please message us on WhatsApp or email ${CONTACT_EMAIL}.`,
    `Lo sentimos, el formulario no está funcionando en este momento. Escríbanos por WhatsApp o a ${CONTACT_EMAIL}.`,
  );
  const db = createSupabaseAdminClient();
  if (!db) return { error: unavailable };

  const { data: existing, error: findError } = await db
    .from("driver_leads")
    .select("id, status")
    .eq("email", lead.email)
    .maybeSingle<{ id: string; status: string }>();
  if (findError) {
    console.error("[driver lead] find failed", findError.message);
    return { error: unavailable };
  }

  const fields = { ...lead, source: "form", updated_at: new Date().toISOString() };
  let id: string;
  if (existing) {
    // Same person again: keep the latest answers. A request the team dismissed stays dismissed.
    const { error } = await db.from("driver_leads").update(fields).eq("id", existing.id);
    if (error) {
      console.error("[driver lead] update failed", error.message);
      return { error: unavailable };
    }
    id = existing.id;
  } else {
    const { data, error } = await db.from("driver_leads").insert(fields).select("id").single<{ id: string }>();
    if (error || !data) {
      console.error("[driver lead] save failed", error?.message);
      return { error: unavailable };
    }
    id = data.id;
  }

  if (!existing) {
    const area = optionLabel(LEAD_AREAS, lead.home_area, "es");
    const vehicle = optionLabel(LEAD_VEHICLES, lead.vehicle, "es");
    const text = alertText("driver_lead", { ref: "", route: `${area} · ${vehicle}`, when: "", guestName: lead.full_name });
    await sendTeamAlert("driver_lead", {
      dedupeKey: `lead-${id}`,
      push: { ...text, url: "/admin/drivers/requests" },
      email: ADMIN_EMAIL
        ? {
            to: ADMIN_EMAIL,
            lang: "es",
            // No personal data in the subject: sendEmail logs subjects when something fails.
            subject: "Solicitud nueva de conductor (formulario Conduzca con nosotros)",
            replyTo: lead.email,
            lines: [
              `${lead.full_name} quiere manejar con nosotros.`,
              `WhatsApp: ${lead.phone} · Correo: ${lead.email}`,
              `Vive en: ${optionLabel(LEAD_AREAS, lead.home_area, "es")}`,
              `Vehículo: ${optionLabel(LEAD_VEHICLES, lead.vehicle, "es")}${lead.seats ? ` · ${lead.seats} asientos para pasajeros` : ""}`,
              `Permiso ICT: ${optionLabel(LEAD_ICT, lead.ict, "es")}`,
              `Idiomas: ${lead.languages.map((l) => optionLabel(LEAD_LANGUAGES, l, "es")).join(", ") || "no indicó"}`,
              `Teléfono: ${optionLabel(LEAD_PHONES, lead.phone_os, "es")} · Formulario en ${lead.lang === "en" ? "inglés" : "español"}`,
              "Pulse \"Invitar\" en Conductores → Solicitudes para enviarle la app de conductores.",
            ],
            button: { label: "Abrir solicitudes de conductores", url: `${SITE_URL}/admin/drivers/requests` },
          }
        : null,
    });
  }
  return { ok: true, firstName: lead.full_name.split(" ")[0] };
}
