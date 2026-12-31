import type { BookingState } from "./booking";
import type { Lang } from "./i18n";

/** What GET /api/v1/client/trips returns (see src/lib/travellerTrips.ts on the website). */
export interface AppBooking {
  id: string;
  ref: string;
  kind: string;
  title: string;
  scheduledAt: string | null;
  status: string;
  driverOnTheWay: boolean;
  passengers: number | null;
  dueUsd: number;
  paymentMode: string | null;
  /** Held on the card by Stripe, not charged yet (charged once the driver is confirmed). Older servers don't send it. */
  heldUsd?: number;
  /** Online part not paid or held yet, and card payment is on: offer "Pay by card". Older servers don't send it. */
  payByCard?: boolean;
  cashFeeUsd: number;
  driver: { firstName: string; bio: string | null; english: string | null; ict: boolean; photo: string | null; rating: string | null } | null;
  /** `electric`: our team marked the assigned vehicle as electric. Older servers don't send it. */
  car: { name: string; color: string | null; plate: string | null; seats: number | null; photos: string[]; electric?: boolean } | null;
  myRating: number | null;
  /** Where the driver is, only while they share location for this booking. */
  driverLocation: { lat: number; lng: number; recordedAt: string; etaAt: string | null; lateMin: number | null } | null;
  /** The driver has reached the pickup point and the trip hasn't started (absent from older servers). */
  driverArrived?: boolean;
  /** Unread chat messages from the driver or our team. Older servers don't send it. */
  unreadChat?: number;
  /**
   * The driver's name sign (rides only): the traveller's own text, whether they chose "Don't show
   * my name", what the sign will say, and whether it can still be changed (until the driver is on
   * the way). Older servers don't send it.
   */
  sign?: { text: string | null; hideName: boolean; shown: string; editable: boolean } | null;
  /** Day tours: the hotel or address where we pick them up. Older servers don't send it. */
  pickupPlace?: string | null;
  /**
   * Stops on a ride, in order: the catalog's (minutes null) and the traveller's own (`own`, with
   * the minutes there). Older servers don't send it.
   */
  stops?: { name: string; minutes: number | null; own: boolean }[];
  /**
   * A cancelled booking's refund, the same line the website's trip page shows, in both languages:
   * on its way, sent, or none under the policy. Null when there is nothing to say. Older servers don't send it.
   */
  refund?: { state: "due" | "sent" | "no_refund"; en: string; es: string } | null;
}

export interface AppTrip {
  /** The private trip code, needed for the chat and for rating. */
  token: string;
  createdAt: string;
  bookings: AppBooking[];
}

export interface ChatMessage {
  id: string;
  party: "client" | "driver" | "admin";
  name: string;
  text: string;
  at: string;
  mine: boolean;
}

/** What GET / POST /api/v1/chat/<booking> answer (src/app/chat/actions.ts on the website). */
export interface ChatAnswer {
  messages: ChatMessage[];
  /** False once the chat is read-only (48 hours after the trip, or cancelled). Older servers don't send it. */
  open?: boolean;
  closedNote?: string;
  /** Set when the server hid contact details from the message just sent. */
  notice?: string;
  /** The team's phone / WhatsApp number (digits). */
  support?: string;
  /** The chat is blocked (Report / Block, 2026-12-29): only our team can write. Older servers don't send it. */
  blocked?: boolean;
  /** False until the chat rules are accepted (before the first message). */
  rulesAccepted?: boolean;
  /** Whether the "⋯" menu offers Block and Report. */
  canBlock?: boolean;
  canReport?: boolean;
  /** On a refusal: "rules" (accept the rules first) or "blocked". */
  code?: "rules" | "blocked";
}

/** What travellers see for each booking status. */
export const TRAVELLER_STATUS: Record<Lang, Record<string, string>> = {
  en: {
    pending_payment: "Request received · we're confirming availability",
    pending_bids: "Finding your driver",
    confirmed: "Confirmed",
    in_progress: "On the road",
    completed: "Completed",
    cancelled: "Cancelled",
  },
  es: {
    pending_payment: "Solicitud recibida · estamos confirmando la disponibilidad",
    pending_bids: "Buscando su conductor",
    confirmed: "Confirmado",
    in_progress: "En ruta",
    completed: "Completado",
    cancelled: "Cancelado",
  },
};

/* Shapes returned by the website's /api/v1/client/quote and /tours (src/lib/appQuote.ts). */
export interface Place {
  id: string;
  label: string;
  /** The map point the place search gave (typed places only). Only used to draw the map; the server looks the place up again for prices. */
  lat?: number;
  lng?: number;
}
export interface RideQuote {
  base: Record<string, unknown>;
  originLabel: string;
  destinationLabel: string;
  airportPickup: boolean;
  minutes: number;
  km: number | null;
  ferries: number;
  season: { name: string; percent: number };
  /**
   * Night pickups: the premium in percent, the window's hours (Costa Rica time, from startHour up
   * to, not including, endHour) and whether it applies to the pickup time of this quote. When it
   * applies, every vehicle's totalCents already includes it. Older servers don't send it.
   */
  night?: { percent: number; startHour: number; endHour: number; applies: boolean };
  cashFeeBps: number;
  vehicles: {
    id: string;
    name: string;
    /** Example models ("Toyota Prado"), shown as "... or similar". Older servers don't send it. */
    exampleModels?: string;
    badge: string;
    maxPax: number;
    luggage: string;
    allowsStops: boolean;
    spanishSpeakingDriver: boolean;
    totalCents: number;
    /** Night-pickup premium inside totalCents (0 by day). Older servers don't send it. */
    nightCents?: number;
    perPersonCents?: number;
    perPersonShare?: number;
  }[];
  stops: { id: string; name: string; description: string; durationMin: number; cents: number; tourPerPersonCents?: number; entrance: string }[];
  /**
   * "Add your own stop": the traveller's own stops as the server priced them (`cents` is already
   * inside every vehicle total), or why they can't be priced online (`error`; then `stops` is
   * empty and the ride can't be sent until they change). Older servers don't send it: the app
   * then doesn't offer own stops.
   */
  custom?: {
    stops: { id: string; label: string; minutes: number; cents: number; detourKm: number; detourMin: number }[];
    detourMinutes: number;
    error: string | null;
    askUs: boolean;
    minuteChoices: number[];
    limits: { maxStops: number; maxWaitMinutes: number; maxDetourMinutes: number };
  };
}

/** One stop of the traveller's own: a place from the place search and the minutes there. */
export interface OwnStop {
  id: string;
  label: string;
  minutes: number;
}
export interface Tour {
  id: string;
  name: string;
  durationHours: number;
  highlights: string[];
  perPersonCents: number;
  totalCents: number;
  region?: string;
  regionName?: string;
  /** With the Smart En-Route Transfer. Older servers don't send it. */
  totalWithUpgradeCents?: number;
}

/** The driver preferences the website sends (src/lib/preferences.ts RidePrefs). */
export interface Prefs {
  language: "english" | "spanish_ok";
  wifi: boolean;
  stroller: boolean;
  childSeats: number;
  /** Booster seats for older children. */
  boosters?: number;
  pets: boolean;
  /** "Electric vehicle, if available": a free request, never a guarantee. Older servers ignore it. */
  electric?: boolean;
}

/** What the traveller has chosen and is about to send. */
export interface Chosen {
  title: string;
  detail: string;
  date: string;
  totalCents: number;
  cashFeeBps: number;
  spec: Record<string, unknown>;
}

/** What the "request sent" screen needs. */
export interface Sent {
  tripToken: string | null;
  payOnline: boolean;
  totalCents: number;
  testCheckout: boolean;
  /** Card payment (Stripe) is on: pay on Stripe's page. Older servers don't send it. */
  cardCheckout?: boolean;
  /** Stripe's page, already opened by the server for this request. */
  checkoutUrl?: string | null;
  /**
   * The choices the request was sent with (2026-12-29): "Change trip" withdraws the unpaid
   * request and reopens the booking steps with them. Not sent by the server; the app adds it.
   */
  draft?: BookingState;
}
