import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { LoginForm } from "./LoginForm";
import { safeNext } from "@/lib/safeNext";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { TEAM_LANG_COOKIE, loginLang, makeT, type TeamLang } from "@/lib/teamLang";
import { setTeamLang } from "@/lib/teamLangActions";

type Props = { searchParams: Promise<{ next?: string | string[] }> };

/**
 * Spanish or English (loginLang): drivers and the team arrive here from Spanish pages, so the
 * page follows their saved ES | EN choice, or the page they were on their way to.
 */
async function pageLang(searchParams: Props["searchParams"]): Promise<TeamLang> {
  const { next } = await searchParams;
  const saved = (await cookies()).get(TEAM_LANG_COOKIE)?.value;
  return loginLang(saved, safeNext(typeof next === "string" ? next : null));
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const t = makeT(await pageLang(searchParams));
  return { title: `${t("Iniciar sesión", "Sign in")} | Costa Rica Private Transfers` };
}

export default async function LoginPage({ searchParams }: Props) {
  const lang = await pageLang(searchParams);
  const t = makeT(lang);
  return (
    <main lang={lang} className="flex-1 flex items-center justify-center px-4 py-16 bg-slate-50">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center justify-between gap-3">
          <Link
            href="/"
            aria-label={t("Costa Rica Private Transfers — inicio", "Costa Rica Private Transfers — home")}
            className="inline-flex min-h-11 items-center"
          >
            <Logo on="light" />
          </Link>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900">{t("Iniciar sesión", "Sign in")}</h1>
        {isSupabaseConfigured ? (
          <Suspense fallback={null}>
            <LoginForm lang={lang} />
          </Suspense>
        ) : (
          <p className="mt-3 text-sm text-slate-600">
            Logins aren&apos;t connected yet. Follow <code>docs/SETUP-SUPABASE.md</code> to connect
            Supabase, then come back here.
          </p>
        )}
        {/* The same ES | EN choice as the driver portal and the team pages (works without JavaScript).
          Below the sign-in form on purpose: the form's own button stays the first button on the page. */}
        <form
          action={setTeamLang}
          aria-label={t("Idioma", "Language")}
          className="mt-6 flex w-fit overflow-hidden rounded-lg border border-slate-300 text-xs font-bold"
        >
          {(["es", "en"] as const).map((l) => (
            <button
              key={l}
              type="submit"
              name="lang"
              value={l}
              aria-pressed={lang === l}
              title={l === "es" ? "Español" : "English"}
              className={`min-h-10 px-3 ${lang === l ? "bg-emerald-950 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </form>
      </div>
    </main>
  );
}
