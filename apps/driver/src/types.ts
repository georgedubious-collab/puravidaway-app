/**
 * One stop on a ride as the database sends it to drivers (never with a price). A catalog stop is
 * just its id; a traveller's own stop ("custom", since 2026-11-12) carries its name, the minutes
 * the travellers stay there and its map point.
 */
export interface StopEntry {
  id: string;
  custom?: boolean;
  name?: string;
  address?: string;
  minutes?: number;
  lat?: number;
  lng?: number;
}

/** "1 h 30 min", "45 min". */
export const stopDuration = (min: number) => (min >= 60 ? Math.floor(min / 60) + " h" + (min % 60 ? " " + (min % 60) + " min" : "") : min + " min");

/** A stop's name for lists: the traveller's own stop with its time, a catalog stop by its catalog name. */
export function stopName(s: StopEntry, catalogNames: Record<string, string>): string {
  if (s.custom && s.name) return s.name + (s.minutes ? " (" + stopDuration(s.minutes) + ")" : "");
  return catalogNames[s.id] ?? s.id;
}

/** Rows returned by the database functions the app calls (see supabase/migrations 0017–0025). */
export interface Job {
  id: string;
  booking_ref: string;
  service_type: string;
  catalog_item_id: string | null;
  origin_town: string | null;
  destination_town: string | null;
  /** A typed place's real town ("Puntarenas"), shown instead of the nearest town; null for our towns (migration 0059). */
  origin_locality?: string | null;
  destination_locality?: string | null;
  sightseeing_stops: StopEntry[] | null;
  vehicle_class: string | null;
  scheduled_at: string;
  passenger_count: number | null;
  preferences: Record<string, unknown> | null;
  driver_notes: string | null;
  driver_payout: number | string | null;
  my_offer: number | string | null;
  my_offer_status: "submitted" | "accepted" | "declined" | "withdrawn" | null;
  my_offer_id: string | null;
}

export interface Coords {
  lat?: number;
  lng?: number;
  town?: string;
  place_id?: string;
}

export interface Trip {
  id: string;
  booking_ref: string;
  service_type: string;
  catalog_item_id: string | null;
  origin: string | null;
  destination: string | null;
  origin_coords: Coords | null;
  destination_coords: Coords | null;
  sightseeing_stops: StopEntry[] | null;
  vehicle_class: string | null;
  scheduled_at: string | null;
  passenger_count: number | null;
  flight_or_hotel_notes: string | null;
  preferences: Record<string, unknown> | null;
  driver_notes: string | null;
  status: string;
  driver_payout: number | string | null;
  payment_mode: string | null;
  cash_to_collect: number | string | null;
  driver_settled_at: string | null;
  completed_at: string | null;
  /** When the driver tapped "I'm on my way". */
  en_route_at: string | null;
  /** The traveller's first name + last initial ("Emily R."); missing before migration 0035. */
  passenger_name?: string | null;
  /**
   * What to write on the name sign, decided by the server (migration 0040): the traveller's own
   * text, or "Costa Rica Private Transfers" if they chose no name, or the short name above.
   * Missing before that migration: the app then shows passenger_name, as before.
   */
  sign_text?: string | null;
  /** Day tours: the hotel or address to pick the travellers up (migration 0045). Missing before it; null on rides. */
  pickup_place?: string | null;
  /** Bags (suitcases and large backpacks) the traveller said they bring; null when not given. */
  luggage_count?: number | null;
  /** Carry-ons; null or missing on older bookings (then luggage_count is shown alone, as before). Migration 0037. */
  carry_on_count?: number | null;
  /** Estimated arrival at the drop-off (pickup + drive time + stops), computed by the server; null when unknown. */
  arrive_at?: string | null;
  /** Unread chat messages from the traveller or our team (my_chat_unread(), added by the app). */
  unread_chat?: number;
}

export interface Vehicle {
  id: string;
  make_model: string | null;
  plate: string | null;
  passenger_capacity: number | null;
  /** Category our team gave the vehicle (vehicleCategory.ts); null or missing = not tagged yet, receives every job. */
  vehicle_class?: string | null;
  status: string;
  /** Its replaced documents are waiting for the team's check: can't be offered. */
  review_hold?: boolean;
}

export interface DriverInfo {
  kyc_status: string;
  home_hub: string | null;
  rating_avg: number | string | null;
  rating_count: number | null;
  /** Replaced key documents are waiting for the team's check: no new offers. */
  review_hold?: boolean;
  /** Set when the driver agreed to share location around trips. */
  location_consent_at: string | null;
}

/** Names of tours and stops, read once from the public catalog tables. */
export interface Names {
  tours: Record<string, string>;
  stops: Record<string, string>;
  /** How long the travellers spend at each stop, in minutes (sightseeing_stops.duration_min). */
  stopMinutes?: Record<string, number>;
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
  /** Our team's phone / WhatsApp number (digits). */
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
