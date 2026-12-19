/**
 * A short memory for price answers (prices.ts). Going back and forth between booking steps
 * doesn't ask the server the same question twice, but an answer is forgotten after
 * PRICE_CACHE_MS, and every answer is dropped at once when the server says the prices changed
 * (a trip request answered "repriced"). Before 2026-12-19 answers were kept for as long as the
 * app was open, so after any price change every request was refused until the app was closed.
 * No imports, so the website's test script (scripts/test-traveller-app.mjs) can load it.
 */

/** How long a price answer is reused: 10 minutes. */
export const PRICE_CACHE_MS = 10 * 60 * 1000;

export interface PriceCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  clear(): void;
}

/** `now` is only passed by tests. */
export function priceCache<T>(maxAgeMs: number = PRICE_CACHE_MS, now: () => number = Date.now): PriceCache<T> {
  const saved = new Map<string, { at: number; value: T }>();
  return {
    get(key) {
      const hit = saved.get(key);
      if (!hit) return undefined;
      if (now() - hit.at >= maxAgeMs) {
        saved.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key, value) {
      saved.set(key, { at: now(), value });
    },
    clear() {
      saved.clear();
    },
  };
}

/** True when a trip request was refused because a price changed since the traveller saw it. */
export function wasRepriced(data: unknown): boolean {
  const r = (data as { repriced?: unknown } | null | undefined)?.repriced;
  return Boolean(r && typeof r === "object" && Object.keys(r).length > 0);
}
