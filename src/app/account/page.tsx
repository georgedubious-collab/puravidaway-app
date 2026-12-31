import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/brand/Logo";
import { requireUser } from "@/lib/auth";
import { formatScheduledAtFor } from "@/lib/dates";
import { t as pick, type PublicLang } from "@/lib/publicLang";
import { TEAM_LANG_COOKIE } from "@/lib/teamLang";
import { tripsForEmail } from "@/lib/travellerTrips";

export const metadata: Metadata = {
  title: "Your trips | Costa Rica Private Transfers",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ lang?: string | string[] }> };

/** What travellers see for each status (the same words as the private trip page). */
const STATUS: Record<string, [en: string, es: string]> = {
  pending_payment: ["Request received", "Solicitud recibida"],
  pending_bids: ["Finding your driver", "Buscando su conductor"],
  confirmed: ["Confirmed", "Confirmado"],
  in_progress: ["On the road", "En ruta"],
  completed: ["Completed", "Completado"],
  cancelled: ["Cancelled", "Cancelado"],
};

/**
 * A signed-in traveller's own place on the website: the trips sent with their email, each
 * linking to its private trip page. /login sends travellers here, never to the driver
 * application (src/lib/safeNext.ts landingPath, Jorge 2026-12-31). The trips are found the
 * same way as in the customer app (tripsForEmail, by the signed-in email only).
 */
export default function AccountPage(props: Props) {
  return (
    <main className="flex-1 bg-slate-50 px-4 py-10">
      <Suspense fallback={<p className="text-center text-sm font-semibold text-slate-500">Loading… / Cargando…</p>}>
        <Trips {...props} />
      </Suspense>
    </main>
  );
}

async function Trips({ searchParams }: Props) {
  const me = await requireUser("/account");
  const asked = (await searchParams).lang;
  const saved = (await cookies()).get(TEAM_LANG_COOKIE)?.value;
  const lang: PublicLang = asked === "es" || asked === "en" ? asked : saved === "es" ? "es" : "en";
  const tx = (en: string, es: string) => pick(lang, en, es);
  const { trips } = await tripsForEmail(me.email ?? "");

  return (
    <div lang={lang} className="mx-auto w-full max-w-xl">
      <div className="flex items-center justify-between gap-3">
        <Link href={lang === "es" ? "/es" : "/"} className="inline-flex min-h-11 items-center" aria-label="Costa Rica Private Transfers">
          <Logo on="light" />
        </Link>
        <Link
          href={`/account?lang=${lang === "es" ? "en" : "es"}`}
          className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-600"
        >
          {lang === "es" ? "EN" : "ES"}
        </Link>
      </div>
      <h1 className="mt-6 text-2xl font-extrabold text-slate-900">{tx("Your trips", "Sus viajes")}</h1>
      <p className="mt-1 text-sm text-slate-600">
        {tx("Signed in as ", "Sesión iniciada como ")}
        <strong>{me.email}</strong>
      </p>

      {trips.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
          <p>
            {tx(
              "We found no trips sent with this email. If you booked with another email, sign in with that one, or open the trip link in your confirmation email.",
              "No encontramos viajes enviados con este correo. Si reservó con otro correo, inicie sesión con ese, o abra el enlace del viaje en su correo de confirmación.",
            )}
          </p>
          <Link href={lang === "es" ? "/es" : "/"} className="mt-4 inline-flex min-h-11 items-center font-bold text-emerald-700">
            {tx("Plan a trip", "Planear un viaje")}
          </Link>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {trips.map((trip) => (
            <li key={trip.token}>
              <Link
                href={`/trip/${trip.token}${lang === "es" ? "?lang=es" : "?lang=en"}`}
                className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-emerald-400"
              >
                {trip.bookings.map((b) => (
                  <div key={b.id} className="py-1">
                    <p className="text-xs font-bold text-slate-500">{b.ref}</p>
                    <p className="font-bold text-slate-900">{b.title}</p>
                    <p className="text-sm text-slate-600">
                      {formatScheduledAtFor(b.scheduledAt, lang)}
                      {" · "}
                      <span className={b.status === "cancelled" ? "font-semibold text-red-700" : "font-semibold text-emerald-800"}>
                        {STATUS[b.status] ? pick(lang, ...STATUS[b.status]) : b.status}
                      </span>
                    </p>
                  </div>
                ))}
                <p className="mt-2 text-sm font-bold text-emerald-700">{tx("Open trip page →", "Abrir la página del viaje →")}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <form action="/auth/signout" method="post" className="mt-8">
        <button type="submit" className="min-h-11 text-sm font-semibold text-slate-600 underline">
          {tx("Sign out", "Cerrar sesión")}
        </button>
      </form>
    </div>
  );
}
