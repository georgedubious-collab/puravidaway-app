import Link from "next/link";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { Card, Chip, EmptyState, Notice, PageHeader, btn, field, link } from "@/components/admin/ui";
import { requireRole } from "@/lib/auth";
import {
  LEAD_AREAS,
  LEAD_ICT,
  LEAD_LANGUAGES,
  LEAD_PHONES,
  LEAD_VEHICLES,
  driverInviteWhatsAppLink,
  leadView,
  optionLabel,
  type LeadView,
} from "@/lib/driverLeads";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { makeT, type TeamLang } from "@/lib/teamLang";
import { getTeamLang } from "@/lib/teamLangServer";
import { dismissDriverLead, inviteDriverLead, inviteNewDriver } from "../leadActions";

interface Lead {
  id: string;
  created_at: string;
  source: string;
  full_name: string;
  email: string;
  phone: string | null;
  home_area: string | null;
  vehicle: string | null;
  seats: number | null;
  ict: string | null;
  languages: string[];
  phone_os: string | null;
  lang: string | null;
  status: string;
  invited_at: string | null;
  invite_count: number;
}

const shortDate = (iso: string, lang: TeamLang) =>
  new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-CR", { day: "numeric", month: "short", timeZone: "America/Costa_Rica" }).format(new Date(iso));

export default async function DriverRequestsPage() {
  await requireRole("admin", "/admin/drivers/requests");
  const lang = await getTeamLang();
  const t = makeT(lang);
  const db = (await createSupabaseServerClient())!;
  const { data, error } = await db.from("driver_leads").select("*").order("created_at", { ascending: false }).limit(500).returns<Lead[]>();
  if (error)
    return (
      <Notice tone="red" role="alert">
        {t("No se pudieron cargar las solicitudes", "Couldn't load the requests")}: {error.message}
      </Notice>
    );
  const leads = data ?? [];

  // "Signed up": a driver account with the same email (the app's first sign-in creates it).
  const emails = leads.map((l) => l.email);
  const driverByEmail = new Map<string, string>();
  if (emails.length) {
    const { data: accounts } = await db
      .from("profiles")
      .select("id, email, drivers!drivers_id_fkey(id)")
      .in("email", emails)
      .returns<{ id: string; email: string | null; drivers: { id: string } | { id: string }[] | null }[]>();
    for (const a of accounts ?? []) {
      const hasDriver = Array.isArray(a.drivers) ? a.drivers.length > 0 : !!a.drivers;
      if (a.email && hasDriver) driverByEmail.set(a.email.toLowerCase(), a.id);
    }
  }
  const view = (l: Lead): LeadView => leadView(l.status, driverByEmail.has(l.email));
  const groups: { key: LeadView; title: string; hint?: string }[] = [
    { key: "new", title: t("Nuevas", "New") },
    {
      key: "invited",
      title: t("Invitados, todavía sin registrarse", "Invited, not signed up yet"),
      hint: t(
        "Pasan a «Se registraron» solos cuando entran a la app con el mismo correo.",
        "They move to \"Signed up\" by themselves when they sign in to the app with the same email.",
      ),
    },
    { key: "registered", title: t("Se registraron en la app", "Signed up in the app") },
  ];
  const dismissed = leads.filter((l) => view(l) === "dismissed");

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("Solicitudes de conductores", "Driver requests")}
        subtitle={
          <>
            {t("Llegan del formulario público ", "They come from the public form ")}
            <Link href="/es/conduzca-con-nosotros" className={link} target="_blank">
              {t("Conduzca con nosotros", "Drive with us")}
            </Link>
            {t(
              ". «Invitar» envía por correo los enlaces de la app de conductores; «WhatsApp» abre el mismo mensaje en su teléfono para enviarlo usted. ",
              ". \"Invite\" emails them the driver app's links; \"WhatsApp\" opens the same message on your phone for you to send. ",
            )}
            <Link href="/admin/drivers" className={link}>
              {t("← Conductores", "← Drivers")}
            </Link>
          </>
        }
      />

      {groups.map((g) => {
        const list = leads.filter((l) => view(l) === g.key);
        return (
          <Card
            key={g.key}
            padded={false}
            id={`leads-${g.key}`}
            title={
              <>
                {g.title} <span className="font-bold text-[#9AA8A1]">({list.length})</span>
              </>
            }
          >
            {g.hint && list.length > 0 && <p className="px-4 pt-3 text-xs text-[#5F6F67] sm:px-5">{g.hint}</p>}
            {list.length === 0 ? (
              <EmptyState title={t("Ninguna.", "None.")} />
            ) : (
              <ul className="divide-y divide-[#EDF1EE]">
                {list.map((l) => (
                  <LeadItem key={l.id} lead={l} v={g.key} lang={lang} driverId={driverByEmail.get(l.email) ?? null} />
                ))}
              </ul>
            )}
          </Card>
        );
      })}

      <Card title={t("Invitar a un conductor que no llenó el formulario", "Invite a driver who didn't fill in the form")} id="invite-new">
        <p className="mb-3 text-sm leading-relaxed text-[#5F6F67]">
          {t(
            "Para conductores que ya conoce. Le enviamos por correo la invitación con los enlaces de la app (iPhone y Android si no elige el teléfono).",
            "For drivers you already know. We email them the invitation with the app links (iPhone and Android if you don't pick the phone).",
          )}
        </p>
        <AdminActionForm
          action={inviteNewDriver}
          lang={lang}
          submitLabel={t("Invitar", "Invite")}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label className={field.label}>
            {t("Nombre", "Name")}
            <input name="full_name" required maxLength={100} autoComplete="off" className={field.input} />
          </label>
          <label className={field.label}>
            {t("Correo", "Email")}
            <input name="email" type="email" required maxLength={254} autoComplete="off" inputMode="email" className={field.input} />
          </label>
          <label className={field.label}>
            {t("WhatsApp (opcional)", "WhatsApp (optional)")}
            <input name="phone" type="tel" inputMode="tel" autoComplete="off" placeholder="+506 …" className={field.input} />
          </label>
          <label className={field.label}>
            {t("Teléfono", "Phone")}
            <select name="phone_os" defaultValue="" className={field.input}>
              <option value="">{t("No sé (enviar los dos)", "Don't know (send both)")}</option>
              {LEAD_PHONES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p[lang]}
                </option>
              ))}
            </select>
          </label>
        </AdminActionForm>
      </Card>

      {dismissed.length > 0 && (
        <details className="rounded-2xl border border-[#DCE3DF] bg-white">
          <summary className="cursor-pointer px-5 py-4 text-sm font-bold text-[#33443C]">
            {t("Descartadas", "Dismissed")} ({dismissed.length})
          </summary>
          <ul className="divide-y divide-[#EDF1EE] border-t border-[#EDF1EE]">
            {dismissed.map((l) => (
              <LeadItem key={l.id} lead={l} v="dismissed" lang={lang} driverId={null} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function LeadItem({ lead: l, v, lang, driverId }: { lead: Lead; v: LeadView; lang: TeamLang; driverId: string | null }) {
  const t = makeT(lang);
  const wa = driverInviteWhatsAppLink(l);
  const vehicle = optionLabel(LEAD_VEHICLES, l.vehicle, lang);
  const langs = l.languages.map((x) => optionLabel(LEAD_LANGUAGES, x, lang)).filter(Boolean).join(", ");
  const chip =
    v === "new" ? (
      <Chip tone="amber">{t("Nueva", "New")}</Chip>
    ) : v === "invited" ? (
      <Chip tone="blue">
        {t("Invitado", "Invited")} {l.invited_at ? shortDate(l.invited_at, lang) : ""}
        {l.invite_count > 1 ? ` · ${l.invite_count}×` : ""}
      </Chip>
    ) : v === "registered" ? (
      <Chip tone="green">{t("Se registró", "Signed up")}</Chip>
    ) : (
      <Chip>{t("Descartada", "Dismissed")}</Chip>
    );
  return (
    <li className="grid gap-3 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_auto] lg:items-start">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-[#14231C]">{l.full_name}</span>
          {chip}
          {l.source === "admin" && <Chip>{t("Invitado por el equipo", "Invited by the team")}</Chip>}
        </p>
        <p className="mt-1 break-all text-sm text-[#5F6F67]">
          {[l.phone, l.email].filter(Boolean).join(" · ")}
        </p>
        <p className="text-xs text-[#9AA8A1]">
          {t("Recibida", "Received")} {shortDate(l.created_at, lang)}
          {l.lang === "en" ? t(" · formulario en inglés", " · form in English") : ""}
        </p>
      </div>
      <div className="min-w-0 text-sm text-[#33443C]">
        {l.source === "form" ? (
          <>
            <p>
              <span className="font-semibold">{optionLabel(LEAD_AREAS, l.home_area, lang)}</span>
              {vehicle ? ` · ${vehicle}` : ""}
              {l.seats ? t(` · ${l.seats} asientos`, ` · ${l.seats} seats`) : ""}
            </p>
            <p className="text-[#5F6F67]">
              ICT: <span className={l.ict === "yes" ? "font-bold text-[#047857]" : ""}>{optionLabel(LEAD_ICT, l.ict, lang)}</span>
              {langs ? ` · ${langs}` : ""}
              {l.phone_os ? ` · ${optionLabel(LEAD_PHONES, l.phone_os, lang)}` : ""}
            </p>
          </>
        ) : (
          <p className="text-[#5F6F67]">{l.phone_os ? optionLabel(LEAD_PHONES, l.phone_os, lang) : t("Teléfono sin indicar", "Phone not given")}</p>
        )}
      </div>
      <div className="flex flex-wrap items-start gap-2 lg:justify-end">
        {v === "registered" && driverId ? (
          <Link href={`/admin/drivers/${driverId}`} className={btn.secondary}>
            {t("Ver conductor", "Open driver")}
          </Link>
        ) : (
          <>
            <AdminActionForm
              action={inviteDriverLead}
              lang={lang}
              submitLabel={v === "new" ? t("Invitar", "Invite") : t("Reenviar invitación", "Send invitation again")}
              buttonClassName={v === "new" ? btn.primary : btn.secondary}
            >
              <input type="hidden" name="leadId" value={l.id} />
            </AdminActionForm>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className={btn.secondary}>
                WhatsApp
              </a>
            )}
            {v !== "dismissed" && (
              <AdminActionForm
                action={dismissDriverLead}
                lang={lang}
                submitLabel={t("Descartar", "Dismiss")}
                buttonClassName={btn.secondary}
                confirm={[
                  {
                    kind: "always",
                    message: t(
                      `Se ocultará la solicitud de ${l.full_name}. No se le envía ningún mensaje.`,
                      `${l.full_name}'s request will be hidden. No message is sent to them.`,
                    ),
                  },
                ]}
                confirmLabel={t("Sí, descartar", "Yes, dismiss")}
              >
                <input type="hidden" name="leadId" value={l.id} />
              </AdminActionForm>
            )}
          </>
        )}
      </div>
    </li>
  );
}
