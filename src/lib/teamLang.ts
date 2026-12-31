/**
 * Language of the team pages (/admin) and the driver portal (/driver):
 * Spanish by default, English on request (Jorge, 2026-11-09). The public
 * website, emails and legal pages stay in English.
 *
 * This file has no server-only imports, so client components can use it too.
 * The server reads the choice with getTeamLang() in src/lib/teamLangServer.ts.
 */

export type TeamLang = "es" | "en";

export const TEAM_LANG_COOKIE = "team_lang";
export const DEFAULT_TEAM_LANG: TeamLang = "es";

export function parseTeamLang(v: string | null | undefined): TeamLang | null {
  return v === "es" || v === "en" ? v : null;
}

/** Pick the Spanish or English text. */
export function tr(lang: TeamLang, es: string, en: string): string {
  return lang === "en" ? en : es;
}

/** `const t = makeT(lang); t("Guardar", "Save")`. */
export function makeT(lang: TeamLang): (es: string, en: string) => string {
  return (es, en) => (lang === "en" ? en : es);
}

/** "1 viaje" / "3 viajes" ("1 trip" / "3 trips"): a count with its noun in the right number. */
export function countOf(n: number, lang: TeamLang, es: [one: string, many: string], en: [one: string, many: string]): string {
  const [one, many] = lang === "en" ? en : es;
  return `${n} ${n === 1 ? one : many}`;
}

/** Locale for dates and numbers on these pages. */
export function teamLocale(lang: TeamLang): string {
  return lang === "en" ? "en-US" : "es-CR";
}

/**
 * Language of the sign-in page (/login), which drivers and the team reach from their Spanish
 * pages: the saved ES | EN choice when there is one; otherwise Spanish on the way to the driver
 * portal or the team pages (both Spanish by default), and English for everyone else.
 */
export function loginLang(saved: string | null | undefined, next: string): TeamLang {
  const chosen = parseTeamLang(saved);
  if (chosen) return chosen;
  return /^\/(driver|admin)(\/|\?|#|$)/.test(next) ? "es" : "en";
}
