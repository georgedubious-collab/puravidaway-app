"use client";

import { useSyncExternalStore } from "react";

/**
 * The current time in milliseconds, rounded down to the minute and refreshed every minute, for
 * pickers that hide pickups that are too soon (src/lib/bookingNotice.ts). It is null while the
 * server renders the page and during hydration, so the HTML never depends on the clock; the
 * pickers show every option until the browser knows the time.
 */
export function useMinuteClock(): number | null {
  return useSyncExternalStore(subscribe, minuteNow, serverNow);
}

function subscribe(onChange: () => void): () => void {
  const id = setInterval(onChange, 30_000);
  return () => clearInterval(id);
}

function minuteNow(): number {
  return Math.floor(Date.now() / 60_000) * 60_000;
}

function serverNow(): null {
  return null;
}
