/**
 * The live-trip map's look and rules (Jorge, 2026-12-18: Google Maps with our own skin, "Claro" by
 * day and "Noche" at night). Used by src/components/LiveMap.tsx on the team's "Viajes en vivo" page
 * and on the traveller's trip page. Plain TypeScript, no imports, so `npm run test:live-map` runs
 * it with Node.
 *
 * The map needs a browser key (NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY, docs/PROJECT.md §4.3). Without
 * one, or when Google refuses it, the page shows the OpenStreetMap embed it used before.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

/** A {lat, lng} from the database (bookings.origin_coords / destination_coords), or null. */
export function coordsOf(raw: unknown): LatLng | null {
  if (!raw || typeof raw !== "object") return null;
  const { lat, lng } = raw as { lat?: unknown; lng?: unknown };
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Night skin from 6:00 PM to 5:30 AM Costa Rica time (UTC-6 all year; sunset is 5:15–6:00 PM). */
export function isNightInCostaRica(nowMs: number): boolean {
  const minutes = (((Math.floor(nowMs / 60000) - 6 * 60) % 1440) + 1440) % 1440;
  return minutes >= 18 * 60 || minutes < 5 * 60 + 30;
}

/**
 * Where the driver is heading: the pickup until the traveller is on board, then the drop-off.
 * Null when that place has no coordinates (day tours, old bookings): the map then shows the car alone.
 */
export function liveTarget(status: string, pickup: LatLng | null, dropoff: LatLng | null): LatLng | null {
  return status === "in_progress" ? dropoff : pickup;
}

/** The corners the first view must contain: the car and where it is heading. */
export function viewPoints(driver: LatLng, target: LatLng | null): LatLng[] {
  return target ? [driver, target] : [driver];
}

/** Compass heading for the car icon (0 = north). The phone sends -1 or nothing when it doesn't know. */
export function carRotation(heading: number | null | undefined): number {
  return typeof heading === "number" && Number.isFinite(heading) && heading >= 0 ? heading % 360 : 0;
}

export interface MapSkin {
  /** Colour of the car and of our own markers' outline. */
  car: string;
  pin: string;
  halo: string;
  /** Behind the tiles while they load. */
  background: string;
  styles: { featureType?: string; elementType?: string; stylers: Record<string, string | number>[] }[];
}

const hide = [{ visibility: "off" }];

/** "Claro": pale ground, white roads, amber highways, large dark town names. */
export const DAY_SKIN: MapSkin = {
  car: "#047857",
  pin: "#14231C",
  halo: "#FFFFFF",
  background: "#F3F5F1",
  styles: [
    { elementType: "geometry", stylers: [{ color: "#F3F5F1" }] },
    { elementType: "labels.text.fill", stylers: [{ color: "#33443C" }] },
    { elementType: "labels.text.stroke", stylers: [{ color: "#F3F5F1" }, { weight: 4 }] },
    { featureType: "administrative", elementType: "geometry", stylers: hide },
    { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#14231C" }] },
    { featureType: "administrative.locality", elementType: "labels.text.stroke", stylers: [{ color: "#FFFFFF" }, { weight: 5 }] },
    { featureType: "administrative.neighborhood", elementType: "labels.text.fill", stylers: [{ color: "#5F6F67" }] },
    { featureType: "poi", stylers: hide },
    { featureType: "poi.park", stylers: [{ visibility: "on" }] },
    { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#D5EBD3" }] },
    { featureType: "poi.park", elementType: "labels", stylers: hide },
    { featureType: "transit", stylers: hide },
    { featureType: "transit.station.airport", stylers: [{ visibility: "on" }] },
    { featureType: "transit.station.airport", elementType: "geometry", stylers: [{ color: "#E4E8F0" }] },
    { featureType: "landscape.natural", elementType: "geometry", stylers: [{ color: "#EAF1E6" }] },
    { featureType: "road", elementType: "geometry", stylers: [{ color: "#FFFFFF" }] },
    { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#E2E6E1" }] },
    { featureType: "road", elementType: "labels.icon", stylers: [{ saturation: -60 }] },
    { featureType: "road.arterial", elementType: "geometry", stylers: [{ color: "#FFFFFF" }] },
    { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#FFE08A" }] },
    { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#EAB54A" }] },
    { featureType: "road.local", elementType: "labels", stylers: [{ visibility: "simplified" }] },
    { featureType: "water", elementType: "geometry", stylers: [{ color: "#BFE1EE" }] },
    { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#3F7F95" }] },
  ],
};

/** "Noche": dark green-black ground, bright town names. */
export const NIGHT_SKIN: MapSkin = {
  car: "#34D399",
  pin: "#F1F6F3",
  halo: "#16221D",
  background: "#16221D",
  styles: [
    { elementType: "geometry", stylers: [{ color: "#16221D" }] },
    { elementType: "labels.text.fill", stylers: [{ color: "#A9BBB1" }] },
    { elementType: "labels.text.stroke", stylers: [{ color: "#16221D" }, { weight: 4 }] },
    { featureType: "administrative", elementType: "geometry", stylers: hide },
    { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#F1F6F3" }] },
    { featureType: "administrative.locality", elementType: "labels.text.stroke", stylers: [{ color: "#0E1713" }, { weight: 5 }] },
    { featureType: "poi", stylers: hide },
    { featureType: "poi.park", stylers: [{ visibility: "on" }] },
    { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#1B3A2C" }] },
    { featureType: "poi.park", elementType: "labels", stylers: hide },
    { featureType: "transit", stylers: hide },
    { featureType: "transit.station.airport", stylers: [{ visibility: "on" }] },
    { featureType: "transit.station.airport", elementType: "geometry", stylers: [{ color: "#1E2C33" }] },
    { featureType: "landscape.natural", elementType: "geometry", stylers: [{ color: "#182720" }] },
    { featureType: "road", elementType: "geometry", stylers: [{ color: "#2A3B33" }] },
    { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#16221D" }] },
    { featureType: "road", elementType: "labels.icon", stylers: [{ saturation: -80 }, { lightness: -20 }] },
    { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#4A5C3A" }] },
    { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#16221D" }] },
    { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#D5DED9" }] },
    { featureType: "road.local", elementType: "labels", stylers: [{ visibility: "simplified" }] },
    { featureType: "water", elementType: "geometry", stylers: [{ color: "#12333F" }] },
    { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#6FA6B8" }] },
  ],
};

export function skinFor(nowMs: number): MapSkin {
  return isNightInCostaRica(nowMs) ? NIGHT_SKIN : DAY_SKIN;
}

/** The car, drawn nose-up around (0,0) so Google can turn it to the driver's heading. */
export const CAR_PATH = "M -7 -12 Q -7 -15 -4 -15 L 4 -15 Q 7 -15 7 -12 L 7 12 Q 7 15 4 15 L -4 15 Q -7 15 -7 12 Z M -4.5 -9 L 4.5 -9 L 3.5 -4 L -3.5 -4 Z";
/** A drop pin whose tip is (0,0). */
export const PIN_PATH = "M 0 0 C -7 -9 -11 -14 -11 -20 A 11 11 0 0 1 11 -20 C 11 -14 7 -9 0 0 Z M -4 -20 A 4 4 0 1 0 4 -20 A 4 4 0 1 0 -4 -20 Z";

/** The OpenStreetMap embed shown when Google Maps can't be (no key, refused key, blocked script). */
export function osmFallbackSrc(at: LatLng, delta = 0.02): string {
  return `https://www.openstreetmap.org/export/embed.html?bbox=${at.lng - delta},${at.lat - delta},${at.lng + delta},${at.lat + delta}&layer=mapnik&marker=${at.lat},${at.lng}`;
}

/** Google's script address. The key is a browser key: public by design, locked to our sites in Google Cloud. */
export function googleMapsScriptSrc(key: string, lang: "en" | "es", callback: string): string {
  const q = new URLSearchParams({ key, v: "weekly", loading: "async", language: lang, region: "CR", callback });
  return `https://maps.googleapis.com/maps/api/js?${q.toString()}`;
}
