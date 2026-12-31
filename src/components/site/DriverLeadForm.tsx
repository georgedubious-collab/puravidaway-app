"use client";

import { CheckCircle2 } from "lucide-react";
import { useActionState, useState } from "react";
import { sendDriverLead, type DriverLeadState } from "@/app/drive-with-us/actions";
import { LEAD_AREAS, LEAD_ICT, LEAD_LANGUAGES, LEAD_LIMITS, LEAD_PHONES, LEAD_VEHICLES } from "@/lib/driverLeads";
import { t, type PublicLang } from "@/lib/publicLang";
import { PhoneField } from "../PhoneField";

const field =
  "mt-1 w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20";
const label = "block text-sm font-bold text-slate-800";
const pill =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 has-[:checked]:border-emerald-600 has-[:checked]:bg-emerald-50 has-[:checked]:text-emerald-900";

/** "Conduzca con nosotros": the driver's details for our team (src/app/drive-with-us/actions.ts). */
export function DriverLeadForm({ lang }: { lang: PublicLang }) {
  const [state, action, pending] = useActionState<DriverLeadState, FormData>(sendDriverLead, {});
  const [vehicle, setVehicle] = useState("");
  // After an error React empties the form; the server sends the answers back and they are the
  // fields' defaults again, so one mistake doesn't wipe everything (launch rehearsal 2026-12-31).
  const v = state.values ?? {};
  const val = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const langs = Array.isArray(v.languages) ? v.languages : null;

  if (state.ok) {
    return (
      <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
        <CheckCircle2 className="w-8 h-8 text-emerald-600" aria-hidden />
        <h3 className="mt-3 text-xl font-extrabold text-slate-900">
          {state.firstName ? t(lang, `Thank you, ${state.firstName}!`, `¡Gracias, ${state.firstName}!`) : t(lang, "Thank you!", "¡Gracias!")}
        </h3>
        <p className="mt-2 text-slate-700">
          {t(
            lang,
            "We've received your request. Our team will review it and message you on WhatsApp. If everything looks good, we'll email you the link to download our driver app.",
            "Recibimos su solicitud. Nuestro equipo la revisa y le escribe por WhatsApp. Si todo está bien, le enviamos por correo el enlace para descargar la app de conductores.",
          )}
        </p>
      </div>
    );
  }

  return (
    // A new key after each answer: the fields start again from the answers sent back.
    <form key={JSON.stringify(v)} action={action} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
      <input type="hidden" name="lang" value={lang} />
      {/* Honeypot for bots: hidden from people and screen readers. */}
      <div aria-hidden className="absolute -left-[9999px] w-px h-px overflow-hidden">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>
          {t(lang, "Full name", "Nombre completo")}
          <input name="full_name" required maxLength={LEAD_LIMITS.name} autoComplete="name" defaultValue={val("full_name")} className={field} />
        </label>
        {/* Costa Rica +506 preselected; saved as +506 8888 8888 (src/lib/phone.ts). */}
        <PhoneField
          id="lead-phone"
          name="phone"
          lang={lang}
          required
          label="WhatsApp"
          labelClassName={label}
          defaultCode={val("phone_code") || "+506"}
          defaultNumber={val("phone")}
          placeholder="8888 8888"
          inputClassName={field}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>
          {t(lang, "Email", "Correo electrónico")}
          <span className="block text-xs font-medium text-slate-500">
            {t(lang, "We send the app link here", "Aquí le enviamos el enlace de la app")}
          </span>
          <input name="email" type="email" required maxLength={LEAD_LIMITS.email} autoComplete="email" defaultValue={val("email")} className={field} />
        </label>
        <label className={label}>
          {t(lang, "Where do you live?", "¿Dónde vive?")}
          <span className="block text-xs font-medium text-slate-500">
            {t(lang, "Trips near your base get priority", "Los viajes cerca de su base tienen prioridad")}
          </span>
          <select name="home_area" required defaultValue={val("home_area")} className={field}>
            <option value="" disabled>
              {t(lang, "Choose…", "Elija…")}
            </option>
            {LEAD_AREAS.map((a) => (
              <option key={a.id} value={a.id}>
                {a[lang]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <label className={label}>
          {t(lang, "Vehicle type", "Tipo de vehículo")}
          <select name="vehicle" required value={vehicle || val("vehicle")} onChange={(e) => setVehicle(e.target.value)} className={field}>
            <option value="" disabled>
              {t(lang, "Choose…", "Elija…")}
            </option>
            {LEAD_VEHICLES.map((v) => (
              <option key={v.id} value={v.id}>
                {v[lang]}
              </option>
            ))}
          </select>
        </label>
        {(vehicle || val("vehicle")) !== "none" && (
          <label className={label}>
            {t(lang, "Passenger seats", "Asientos para pasajeros")}
            <input name="seats" type="number" inputMode="numeric" min={1} max={LEAD_LIMITS.maxSeats} required defaultValue={val("seats")} className={field} />
          </label>
        )}
      </div>

      <fieldset>
        <legend className={label}>{t(lang, "Do you have an ICT tourist-transport permit?", "¿Tiene permiso ICT de transporte de turismo?")}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {LEAD_ICT.map((o) => (
            <label key={o.id} className={pill}>
              <input type="radio" name="ict" value={o.id} required defaultChecked={val("ict") === o.id} className="accent-emerald-700" />
              {o[lang]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={label}>{t(lang, "Languages you speak with clients", "Idiomas que habla con los clientes")}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {LEAD_LANGUAGES.map((o) => (
            <label key={o.id} className={pill}>
              <input type="checkbox" name="languages" value={o.id} defaultChecked={langs ? langs.includes(o.id) : o.id === "es"} className="accent-emerald-700" />
              {o[lang]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={label}>{t(lang, "Which phone do you use?", "¿Qué teléfono usa?")}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {LEAD_PHONES.map((o) => (
            <label key={o.id} className={pill}>
              <input type="radio" name="phone_os" value={o.id} required defaultChecked={val("phone_os") === o.id} className="accent-emerald-700" />
              {o[lang]}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex items-start gap-3 text-sm text-slate-600">
        <input type="checkbox" name="agree" required defaultChecked={val("agree") === "on"} className="mt-1 h-5 w-5 shrink-0 accent-emerald-700" />
        <span>
          {t(
            lang,
            "I agree that the Costa Rica Private Transfers team may contact me by WhatsApp and email about this request.",
            "Acepto que el equipo de Costa Rica Private Transfers me contacte por WhatsApp y correo sobre esta solicitud.",
          )}
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="min-h-12 px-6 rounded-xl bg-emerald-950 hover:bg-emerald-900 text-white font-bold disabled:opacity-50"
        >
          {pending ? t(lang, "Sending…", "Enviando…") : t(lang, "Send request", "Enviar solicitud")}
        </button>
        <p aria-live="polite" className="text-sm font-semibold text-red-700">
          {state.error}
        </p>
      </div>
      <p className="text-xs text-slate-500">
        {t(
          lang,
          "No documents needed here. You'll upload them later in the driver app.",
          "Aquí no se piden documentos. Los sube después en la app de conductores.",
        )}
      </p>
    </form>
  );
}
