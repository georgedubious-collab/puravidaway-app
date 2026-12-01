"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { WHATSAPP_NUMBER } from "@/lib/catalog";
import { displayWhatsApp, driverInviteEmail, cleanPhone, LEAD_PHONES, normaliseLeadEmail, validLeadEmail, LEAD_LIMITS } from "@/lib/driverLeads";
import { sendEmail } from "@/lib/email";
import { InputError, runAction, type FormState } from "@/lib/forms/formState";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { makeT } from "@/lib/teamLang";
import { getTeamLang } from "@/lib/teamLangServer";

/**
 * Driver requests (/admin/drivers/requests; rules in src/lib/driverLeads.ts): invite a request,
 * dismiss it, or invite a driver who never filled the form. Runs with the admin's own session
 * (driver_leads RLS: admins only).
 */

const PATH = "/admin/drivers/requests";

interface LeadRow {
  id: string;
  full_name: string;
  email: string;
  phone_os: string | null;
  lang: string | null;
  invite_count: number;
}

async function emailInvitation(lead: LeadRow): Promise<boolean> {
  return sendEmail(driverInviteEmail(lead, displayWhatsApp(WHATSAPP_NUMBER)));
}

/** "Invitar" / "Reenviar": email the driver app's links and mark the request invited. */
export async function inviteDriverLead(_prev: FormState, fd: FormData): Promise<FormState> {
  const t = makeT(await getTeamLang());
  return runAction(async () => {
    const me = await requireRole("admin", PATH);
    const db = (await createSupabaseServerClient())!;
    const { data: lead, error } = await db
      .from("driver_leads")
      .select("id, full_name, email, phone_os, lang, invite_count")
      .eq("id", String(fd.get("leadId") ?? ""))
      .maybeSingle<LeadRow>();
    if (error) throw new Error(error.message);
    if (!lead) throw new InputError(t("No se encontró la solicitud.", "Request not found."));
    if (!(await emailInvitation(lead))) {
      throw new InputError(t("No se pudo enviar el correo. Inténtelo de nuevo en un momento.", "Couldn't send the email. Please try again in a moment."));
    }
    const now = new Date().toISOString();
    const up = await db
      .from("driver_leads")
      .update({ status: "invited", invited_at: now, invited_by: me.id, invite_count: lead.invite_count + 1, dismissed_at: null, updated_at: now })
      .eq("id", lead.id);
    if (up.error) throw new Error(up.error.message);
    revalidatePath(PATH);
    return t(`Invitación enviada a ${lead.email}.`, `Invitation sent to ${lead.email}.`);
  }, t("No se pudo enviar la invitación. Inténtelo de nuevo.", "Couldn't send the invitation. Please try again."));
}

/** "Descartar": hide the request. Nothing is sent to the driver. */
export async function dismissDriverLead(_prev: FormState, fd: FormData): Promise<FormState> {
  const t = makeT(await getTeamLang());
  return runAction(async () => {
    await requireRole("admin", PATH);
    const db = (await createSupabaseServerClient())!;
    const now = new Date().toISOString();
    const { error } = await db
      .from("driver_leads")
      .update({ status: "dismissed", dismissed_at: now, updated_at: now })
      .eq("id", String(fd.get("leadId") ?? ""));
    if (error) throw new Error(error.message);
    revalidatePath(PATH);
    return t("Solicitud descartada.", "Request dismissed.");
  }, t("No se pudo descartar. Inténtelo de nuevo.", "Couldn't dismiss it. Please try again."));
}

/** "Invitar a un conductor": someone the team already knows. Saves them as a request and emails the invitation. */
export async function inviteNewDriver(_prev: FormState, fd: FormData): Promise<FormState> {
  const t = makeT(await getTeamLang());
  return runAction(async () => {
    const me = await requireRole("admin", PATH);
    const full_name = String(fd.get("full_name") ?? "").trim().replace(/\s+/g, " ");
    if (!full_name || full_name.length > LEAD_LIMITS.name) throw new InputError(t("Escriba el nombre.", "Enter the name."));
    const email = normaliseLeadEmail(fd.get("email"));
    if (!validLeadEmail(email)) throw new InputError(t("Escriba un correo válido.", "Enter a valid email."));
    const rawPhone = String(fd.get("phone") ?? "").trim();
    const phone = rawPhone ? cleanPhone(rawPhone) : null;
    if (rawPhone && !phone) throw new InputError(t("El WhatsApp no parece un número de teléfono.", "The WhatsApp doesn't look like a phone number."));
    const os = String(fd.get("phone_os") ?? "");
    const phone_os = LEAD_PHONES.some((p) => p.id === os) ? os : null;

    const db = (await createSupabaseServerClient())!;
    const { data: existing, error: findError } = await db
      .from("driver_leads")
      .select("id, full_name, email, phone_os, lang, invite_count")
      .eq("email", email)
      .maybeSingle<LeadRow>();
    if (findError) throw new Error(findError.message);
    const lead: LeadRow = existing
      ? { ...existing, full_name, phone_os: phone_os ?? existing.phone_os }
      : { id: "", full_name, email, phone_os, lang: "es", invite_count: 0 };

    if (!(await emailInvitation(lead))) {
      throw new InputError(t("No se pudo enviar el correo. Inténtelo de nuevo en un momento.", "Couldn't send the email. Please try again in a moment."));
    }
    const now = new Date().toISOString();
    const fields = {
      full_name,
      ...(phone ? { phone } : {}),
      ...(phone_os ? { phone_os } : {}),
      status: "invited",
      invited_at: now,
      invited_by: me.id,
      invite_count: lead.invite_count + 1,
      dismissed_at: null,
      updated_at: now,
    };
    const res = existing
      ? await db.from("driver_leads").update(fields).eq("id", existing.id)
      : await db.from("driver_leads").insert({ ...fields, email, source: "admin", lang: "es" });
    if (res.error) throw new Error(res.error.message);
    revalidatePath(PATH);
    return t(`Invitación enviada a ${email}.`, `Invitation sent to ${email}.`);
  }, t("No se pudo enviar la invitación. Inténtelo de nuevo.", "Couldn't send the invitation. Please try again."));
}
