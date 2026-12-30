"use client";

import { useEffect, useRef, useState } from "react";
import {
  CAR_PATH,
  PIN_PATH,
  carRotation,
  decodePolyline,
  googleMapsScriptSrc,
  liveTarget,
  osmFallbackSrc,
  routeLines,
  skinFor,
  viewPoints,
  type LatLng,
  type MapSkin,
} from "@/lib/liveMap";

/**
 * The live-trip map (Jorge, 2026-12-18): Google Maps in our own skin, light by day and dark at
 * night (Costa Rica time), with a car that points where the driver is heading and pins for the
 * pickup and the drop-off, and the road the car will take (2026-12-30): to the pickup in full
 * colour, on to the drop-off faint. Rules and colours: src/lib/liveMap.ts.
 *
 * It needs NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY. Without it, or when Google refuses the key or its
 * script is blocked, this shows the OpenStreetMap embed the pages used before, so there is always a map.
 * The page re-renders every 20 seconds (LiveRefresh): the map stays and only the car moves.
 */

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? "";

// The few parts of Google's library used here (no extra package for its types).
interface GPoint {
  readonly x: number;
}
interface GBounds {
  extend(p: LatLng): void;
  contains(p: LatLng): boolean;
}
interface GMap {
  setOptions(o: Record<string, unknown>): void;
  fitBounds(b: GBounds, padding?: number): void;
  setCenter(p: LatLng): void;
  setZoom(z: number): void;
  getZoom(): number | undefined;
  getBounds(): GBounds | undefined;
  panTo(p: LatLng): void;
}
interface GMarker {
  setPosition(p: LatLng): void;
  setIcon(i: Record<string, unknown>): void;
  setMap(m: GMap | null): void;
}
interface GLayer {
  setMap(m: GMap | null): void;
}
interface GPolyline {
  setPath(p: LatLng[]): void;
  setOptions(o: Record<string, unknown>): void;
  setMap(m: GMap | null): void;
}
interface GMaps {
  Map: new (el: HTMLElement, o: Record<string, unknown>) => GMap;
  Marker: new (o: Record<string, unknown>) => GMarker;
  TrafficLayer: new () => GLayer;
  Polyline: new (o: Record<string, unknown>) => GPolyline;
  LatLngBounds: new () => GBounds;
  Point: new (x: number, y: number) => GPoint;
  SymbolPath: { CIRCLE: number };
  event: { addListenerOnce(target: unknown, name: string, fn: () => void): void };
}
type MapsWindow = Window & {
  google?: { maps?: GMaps };
  __crptMapsReady?: () => void;
  gm_authFailure?: () => void;
};

let loading: Promise<GMaps> | null = null;
const refused = new Set<() => void>();

/** Google's script, loaded once per page. Rejects when it can't load. */
function loadGoogleMaps(lang: "en" | "es"): Promise<GMaps> {
  loading ??= new Promise<GMaps>((resolve, reject) => {
    const w = window as MapsWindow;
    w.__crptMapsReady = () => (w.google?.maps ? resolve(w.google.maps) : reject(new Error("maps missing")));
    // Google calls this when the key is wrong, not allowed on this site, or has no billing.
    w.gm_authFailure = () => refused.forEach((fn) => fn());
    const s = document.createElement("script");
    s.src = googleMapsScriptSrc(KEY, lang, "__crptMapsReady");
    s.async = true;
    s.onerror = () => reject(new Error("maps blocked"));
    document.head.appendChild(s);
  });
  return loading;
}

const carIcon = (g: GMaps, skin: MapSkin, heading: number | null | undefined) => ({
  path: CAR_PATH,
  fillColor: skin.car,
  fillOpacity: 1,
  strokeColor: skin.halo,
  strokeWeight: 2,
  rotation: carRotation(heading),
  anchor: new g.Point(0, 0),
});
const pickupIcon = (g: GMaps, skin: MapSkin) => ({
  path: g.SymbolPath.CIRCLE,
  scale: 7,
  fillColor: skin.pin,
  fillOpacity: 1,
  strokeColor: skin.halo,
  strokeWeight: 3,
});
const dropoffIcon = (g: GMaps, skin: MapSkin) => ({
  path: PIN_PATH,
  fillColor: skin.pin,
  fillOpacity: 1,
  strokeColor: skin.halo,
  strokeWeight: 1.5,
  anchor: new g.Point(0, 0),
});

export function LiveMap({
  driver,
  pickup,
  dropoff,
  status,
  lang,
  title,
  className,
  osmDelta = 0.02,
  trafficToggle = false,
  toPickup = null,
  toDropoff = null,
  arrived = false,
}: {
  driver: LatLng & { heading?: number | null };
  pickup: LatLng | null;
  dropoff: LatLng | null;
  /** The booking's status: decides whether the car is heading to the pickup or the drop-off. */
  status: string;
  lang: "en" | "es";
  /** What the map shows, for screen readers. */
  title: string;
  /** Size and position. Must make the box a positioning parent ("relative" or "absolute"). */
  className: string;
  osmDelta?: number;
  /** The team's map: a "Traffic" button that colours the roads by current traffic. */
  trafficToggle?: boolean;
  /** The road from the car to the pickup (Google's encoded polyline), when known. */
  toPickup?: string | null;
  /** The road from the pickup to the drop-off, when known. */
  toDropoff?: string | null;
  /** The driver has been at the pickup (bookings.arrived_at): the road to it is no longer drawn. */
  arrived?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const live = useRef<{
    g: GMaps;
    map: GMap;
    car: GMarker;
    pick: GMarker | null;
    drop: GMarker | null;
    traffic: GLayer | null;
    lineNow: GPolyline | null;
    lineNext: GPolyline | null;
    skin: MapSkin;
    fitted: string;
  } | null>(null);
  const [useOsm, setUseOsm] = useState(!KEY);
  const [ready, setReady] = useState(false);
  const [traffic, setTraffic] = useState(false);

  const target = liveTarget(status, pickup, dropoff);
  const targetKey = target ? `${target.lat},${target.lng}` : "none";

  // Build the map once.
  useEffect(() => {
    if (useOsm || !box.current) return;
    let gone = false;
    const fallBack = () => setUseOsm(true);
    refused.add(fallBack);
    loadGoogleMaps(lang)
      .then((g) => {
        if (gone || !box.current || live.current) return;
        const skin = skinFor(Date.now());
        const map = new g.Map(box.current, {
          center: { lat: driver.lat, lng: driver.lng },
          zoom: 14,
          styles: skin.styles,
          backgroundColor: skin.background,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling: trafficToggle ? "greedy" : "cooperative",
          maxZoom: 18,
        });
        const car = new g.Marker({ map, position: { lat: driver.lat, lng: driver.lng }, icon: carIcon(g, skin, driver.heading), zIndex: 30 });
        live.current = { g, map, car, pick: null, drop: null, traffic: null, lineNow: null, lineNext: null, skin, fitted: "" };
        setReady(true);
      })
      .catch(fallBack);
    return () => {
      gone = true;
      refused.delete(fallBack);
    };
    // Built once: later changes to the trip go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useOsm]);

  // Every refresh: move the car, keep the pins and the day or night skin right.
  useEffect(() => {
    const m = live.current;
    if (!ready || !m) return;
    const { g, map } = m;
    const skin = skinFor(Date.now());
    const skinChanged = skin !== m.skin;
    if (skinChanged) {
      map.setOptions({ styles: skin.styles, backgroundColor: skin.background });
      m.skin = skin;
    }
    const at = { lat: driver.lat, lng: driver.lng };
    m.car.setPosition(at);
    m.car.setIcon(carIcon(g, skin, driver.heading));

    if (pickup && status !== "in_progress") {
      if (!m.pick) m.pick = new g.Marker({ map, zIndex: 10, title: lang === "es" ? "Recogida" : "Pickup" });
      m.pick.setPosition(pickup);
      m.pick.setIcon(pickupIcon(g, skin));
    } else if (m.pick) {
      m.pick.setMap(null);
      m.pick = null;
    }
    if (dropoff) {
      if (!m.drop) m.drop = new g.Marker({ map, zIndex: 11, title: lang === "es" ? "Destino" : "Drop-off" });
      m.drop.setPosition(dropoff);
      m.drop.setIcon(dropoffIcon(g, skin));
    } else if (m.drop) {
      m.drop.setMap(null);
      m.drop = null;
    }

    // The road lines: under the pins and the car, redrawn only when Google's answer changes.
    const lines = routeLines(status, arrived, toPickup, toDropoff);
    const draw = (slot: "lineNow" | "lineNext", encoded: string | null, color: string, weight: number, z: number) => {
      const path = encoded ? decodePolyline(encoded) : [];
      if (!path.length) {
        m[slot]?.setMap(null);
        m[slot] = null;
        return;
      }
      if (!m[slot]) m[slot] = new g.Polyline({ map, clickable: false, geodesic: false, zIndex: z });
      m[slot]!.setOptions({ strokeColor: color, strokeOpacity: 0.9, strokeWeight: weight });
      m[slot]!.setPath(path);
    };
    draw("lineNow", lines.now, skin.line, 5, 2);
    draw("lineNext", lines.next, skin.lineNext, 4, 1);

    if (m.fitted !== targetKey) {
      // First view, or the car now heads somewhere else: show the car and where it is going.
      m.fitted = targetKey;
      const pts = viewPoints(at, target);
      if (pts.length > 1) {
        const b = new g.LatLngBounds();
        pts.forEach((p) => b.extend(p));
        map.fitBounds(b, 56);
        g.event.addListenerOnce(map, "idle", () => {
          if ((map.getZoom() ?? 0) > 15) map.setZoom(15);
        });
      } else {
        map.setCenter(at);
        map.setZoom(14);
      }
    } else if (map.getBounds() && !map.getBounds()!.contains(at)) {
      // The car drove off the visible map: follow it, keeping the zoom the person chose.
      map.panTo(at);
    }
  }, [ready, driver.lat, driver.lng, driver.heading, pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng, status, targetKey, lang, toPickup, toDropoff, arrived]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = live.current;
    if (!ready || !m) return;
    if (traffic && !m.traffic) m.traffic = new m.g.TrafficLayer();
    m.traffic?.setMap(traffic ? m.map : null);
  }, [traffic, ready]);

  if (useOsm) {
    return <iframe title={title} className={className} loading="lazy" src={osmFallbackSrc(driver, osmDelta)} />;
  }
  return (
    <div className={`overflow-hidden ${className}`}>
      <div ref={box} role="application" aria-label={title} className="absolute inset-0" />
      {trafficToggle && ready && (
        <button
          type="button"
          aria-pressed={traffic}
          onClick={() => setTraffic((v) => !v)}
          className={`absolute left-3 top-3 min-h-10 rounded-full border px-4 text-sm font-bold shadow-sm ${
            traffic ? "border-[#047857] bg-[#047857] text-white" : "border-[#DCE3DF] bg-white text-[#14231C]"
          }`}
        >
          {lang === "es" ? "Tráfico" : "Traffic"}
        </button>
      )}
    </div>
  );
}
