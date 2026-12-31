import { localizedHref, t, type PublicLang } from "@/lib/publicLang";
import { DriverLeadForm } from "../DriverLeadForm";
import { PageSection, PublicPage } from "../PublicPage";

export const DRIVE_WITH_US_PATH = "/drive-with-us";

export function driveWithUsMeta(lang: PublicLang) {
  return {
    title: t(lang, "Drive with us", "Conduzca con nosotros"),
    description: t(
      lang,
      "Drive private transfers for travellers visiting Costa Rica. Choose your trips, see what each one pays before you ask for it, and keep up to 80% of every trip. Apply in two minutes.",
      "Conduzca traslados privados para turistas que visitan Costa Rica. Elija sus viajes, vea lo que paga cada uno antes de pedirlo y reciba hasta el 80% de cada viaje. Aplique en dos minutos.",
    ),
  };
}

/** Driver recruiting page with the sign-up request form (Jorge, 2026-12-01; src/lib/driverLeads.ts). */
export function DriveWithUsPage({ lang }: { lang: PublicLang }) {
  const perks: [string, string, string, string][] = [
    [
      "Keep up to 80% of every trip",
      "Reciba hasta el 80% de cada viaje",
      "Costs like ferry tickets are paid to you in full, on top.",
      "Costos como el ferry se le pagan completos, aparte.",
    ],
    [
      "You choose your trips",
      "Usted elige sus viajes",
      "Each open trip in the app shows what it pays. Tap \"I want it\" on the ones you want and our team picks a driver.",
      "Cada viaje disponible en la app muestra lo que se le paga. Toque «Lo quiero» en los que le interesen y nuestro equipo elige al conductor.",
    ],
    [
      "Booked ahead",
      "Reservados con anticipación",
      "You know the route, the time and the travellers before you accept.",
      "Conoce la ruta, la hora y los pasajeros antes de aceptar.",
    ],
    [
      "Your own calendar",
      "Su propio calendario",
      "Block the days you don't work and no trips come to you those days.",
      "Bloquee los días que no trabaja y esos días no le llegan viajes.",
    ],
    [
      "Good ratings, more trips",
      "Buenas calificaciones, más viajes",
      "Drivers with the best ratings, and those based near the pickup, get priority.",
      "Los conductores mejor calificados, y los que viven cerca de la recogida, tienen prioridad.",
    ],
    [
      "Everything in one app",
      "Todo en una app",
      "Trips, navigation, chat with our team, earnings and your documents.",
      "Viajes, navegación, chat con nuestro equipo, ganancias y sus documentos.",
    ],
  ];
  return (
    <PublicPage
      lang={lang}
      current="drivers"
      photo="route-27-highway"
      path={localizedHref(DRIVE_WITH_US_PATH, lang)}
      crumbs={[{ label: t(lang, "Drive with us", "Conduzca con nosotros") }]}
      eyebrow={t(lang, "For drivers", "Para conductores")}
      title={t(lang, "Drive with us", "Conduzca con nosotros")}
      lead={
        <p>
          {t(
            lang,
            "Private transfers booked ahead by travellers visiting Costa Rica. You choose which trips to ask for, and each one shows what it pays before you decide.",
            "Traslados privados reservados con anticipación por turistas que visitan Costa Rica. Usted elige qué viajes pedir, y cada uno muestra lo que se le paga antes de decidir.",
          )}
        </p>
      }
    >
      <PageSection id="why" title={t(lang, "Why drive with us", "Por qué conducir con nosotros")}>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {perks.map(([en, es, enHint, esHint]) => (
            <li key={en} className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-5">
              <p className="font-extrabold text-slate-900">{t(lang, en, es)}</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{t(lang, enHint, esHint)}</p>
            </li>
          ))}
        </ul>
      </PageSection>

      <PageSection id="apply" tone="white" title={t(lang, "Apply in two minutes", "Aplique en dos minutos")}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] items-start">
          <div className="space-y-4 text-sm leading-relaxed text-slate-600">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <p className="font-bold text-slate-900">{t(lang, "What you'll need", "Lo que necesita")}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>{t(lang, "A valid driver's licence", "Licencia de conducir vigente")}</li>
                <li>
                  {t(
                    lang,
                    "A criminal record certificate (hoja de delincuencia) issued in the last 30 days",
                    "Hoja de delincuencia emitida hace 30 días o menos",
                  )}
                </li>
                <li>
                  {t(
                    lang,
                    "A vehicle with current INS insurance, Dekra inspection and marchamo",
                    "Un vehículo con seguro del INS, Dekra y marchamo al día",
                  )}
                </li>
                <li>
                  {t(
                    lang,
                    "An ICT tourist-transport permit is optional: drivers who have it get an ICT badge.",
                    "El permiso ICT es opcional: quien lo tiene recibe una insignia ICT.",
                  )}
                </li>
              </ul>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <p className="font-bold text-slate-900">{t(lang, "What happens next", "Qué sigue")}</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>{t(lang, "Our team reviews your request and messages you on WhatsApp.", "Nuestro equipo revisa su solicitud y le escribe por WhatsApp.")}</li>
                <li>{t(lang, "We email you the link to our driver app.", "Le enviamos por correo el enlace de la app de conductores.")}</li>
                <li>{t(lang, "You sign in and upload your documents in the app.", "Entra a la app y sube sus documentos.")}</li>
                <li>{t(lang, "Once approved, you start seeing trips.", "Una vez aprobado, empieza a ver viajes.")}</li>
              </ol>
            </div>
          </div>
          <DriverLeadForm lang={lang} />
        </div>
      </PageSection>
    </PublicPage>
  );
}
