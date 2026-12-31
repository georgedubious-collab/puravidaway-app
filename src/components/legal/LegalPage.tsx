import { t, type PublicLang } from "@/lib/publicLang";
import { SiteFooter } from "../site/SiteFooter";
import { SiteHeader } from "../site/SiteHeader";

/** Date shown on every legal page; change it whenever the wording changes. */
export const LEGAL_LAST_UPDATED = "2026-11-08";

/**
 * The operator's legal identity (the company's formation papers and IRS letter; Jorge, 2026-12-08).
 * Customer-facing: the company only, never the owner or any other brand (docs/PROJECT.md §10).
 */
export const LEGAL_ENTITY =
  "Costa Rica Private Transfers LLC, a limited liability company registered in Wyoming, United States (30 N Gould St, Ste R, Sheridan, WY 82801, USA)";
export const LEGAL_ENTITY_ES =
  "Costa Rica Private Transfers LLC, una sociedad de responsabilidad limitada registrada en Wyoming, Estados Unidos (30 N Gould St, Ste R, Sheridan, WY 82801, EE. UU.)";

/**
 * Shared layout for /terms, /privacy and /cancellation and their Spanish versions
 * (/es/terminos, /es/privacidad, /es/cancelacion) — server component.
 * Launched with this text on 1 January 2027 without a "draft" notice (Jorge, 2026-12-31); a
 * Costa Rican lawyer's review is still welcome and would change the "last updated" date.
 */
export function LegalPage({
  title,
  intro,
  children,
  lang = "en",
  updated = LEGAL_LAST_UPDATED,
}: {
  /** This page's own "last updated" date when it changed after the others (YYYY-MM-DD). */
  updated?: string;
  title: string;
  intro?: React.ReactNode;
  children: React.ReactNode;
  lang?: PublicLang;
}) {
  return (
    <div className="flex-1 flex flex-col bg-slate-50">
      <SiteHeader lang={lang} />

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-2 text-sm text-slate-500">
          {t(lang, "Last updated", "Última actualización:")} {updated}
        </p>
        {intro && <div className="mt-4 text-base text-slate-700 leading-relaxed">{intro}</div>}

        <div className="mt-8 space-y-8 text-[15px] leading-relaxed text-slate-700 [&_a]:font-semibold [&_a]:text-emerald-700 [&_a:hover]:underline [&_li]:mt-1.5 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_p+p]:mt-3">
          {children}
        </div>
      </main>

      <SiteFooter lang={lang} />
    </div>
  );
}

/** One numbered section of a legal page. */
export function LegalSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-6">
      <h2 id={`${id}-h`} className="text-xl font-extrabold text-slate-900">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}
