import { useEffect, useMemo, useRef, useState } from "react";
import {
  Map as CityMap,
  Marker,
  NavigationControl,
  LngLatBounds,
  type GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { ArrowUpDown, MapPin, Route } from "lucide-react";
import {
  cityBounds,
  cityMapStyle,
  linkedPlace,
  neighbourhoods,
} from "./cityMapStyle";
import { bengaluruTime } from "./bengaluruTime";
import { installLandscape } from "./landscape";
import type { Place } from "./LocalityWeather";
import { workspaceRequest } from "./workspaceRequest";
import "./routeTraffic.css";

type Point = [number, number];
type Site = {
  name: string;
  severity: string;
  point: Point;
  radius: number;
  gap_m: number;
  at_km: number;
};
type Sample = {
  site: string;
  time: string;
  temp: number | null;
  rain: number | null;
  gap_km: number;
  download: number;
};
type Option = {
  covered_m?: number;
  flood_sites?: Site[] | null;
  weather?: (Sample | null)[];
  weather_points?: Point[];
  name: string;
  km: number;
  minutes: number;
  delay: number;
  level?: string;
  parts: {
    level: string;
    points: Point[];
    metres: number;
    speed?: number;
    delay_s?: number;
    bus_kmh?: number;
    baseline_kmh?: number;
    buses?: number;
    from_stop?: string;
    to_stop?: string;
  }[];
};
type Result = {
  bus_feed?: {
    updated: string | null;
    checked: string;
    window_minutes: number;
  };
  flood_source?: string | null;
  flood_retrieved_at?: string | null;
  weather_downloaded_at?: string | null;
  live: boolean;
  time: string;
  hour: number;
  provider_configured: boolean;
  routes: Option[];
  snap: number[] | null;
  shortest_km?: number;
};
const presets = Object.entries(neighbourhoods).map(([name, point]) => ({
  name,
  point,
}));
const colors: Record<string, string> = {
  Light: "#40e78c",
  Moderate: "#ffbe28",
  Heavy: "#ff3049",
  Minor: "#e7e956",
  Indefinite: "#ec84ff",
  Delay: "#ff8441",
  Route: "#a8b3be",
};
const levelName = (level: string) =>
  (
    ({
      Route: "Unreported",
      Delay: "Reported delay",
      Indefinite: "Indefinite delay",
    }) as Record<string, string>
  )[level] ?? level;
function distance(m: number, lowerBound = false) {
  if (lowerBound) {
    const unit = m < 1000 ? 1 : 10;
    m = Math.floor(m / unit) * unit;
  }
  return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(2) + " km";
}
function heavyMetres(route: Option) {
  return route.parts.reduce(
    (m, p) => m + (p.level === "Heavy" ? p.metres : 0),
    0,
  );
}
function unreported(route: Option) {
  return route.parts.reduce(
    (m, p) => m + (p.level === "Route" ? p.metres : 0),
    0,
  );
}
function coverage(route: Option) {
  const total = route.parts.reduce((n, p) => n + p.metres, 0);
  const gap = unreported(route);
  if (!total || gap === total) return "0%";
  if (!gap) return "100%";
  const percent = Math.round((100 * (total - gap)) / total);
  return percent === 0 ? "<1%" : percent === 100 ? ">99%" : percent + "%";
}
function observedLabel(route: Option) {
  if (!route.covered_m) return "No matching bus observations";
  const heavy = heavyMetres(route);
  return heavy
    ? distance(heavy) + " heavy on observed roads"
    : "No heavy slowdown on observed roads";
}
function midpoint(points: Point[]): Point {
  const lengths = points
    .slice(1)
    .map(([x, y], i) =>
      Math.hypot((x - points[i][0]) * 108450, (y - points[i][1]) * 110640),
    );
  let left = lengths.reduce((sum, d) => sum + d, 0) / 2;
  for (const [i, d] of lengths.entries()) {
    if (d > 0 && left <= d) {
      const [x, y] = points[i];
      return [
        x + ((points[i + 1][0] - x) * left) / d,
        y + ((points[i + 1][1] - y) * left) / d,
      ];
    }
    left -= d;
  }
  return points[0];
}
function stretches(route: Option, localities: Place[]) {
  let start = 0;
  return route.parts.map((part, index) => {
    const from = start;
    const to = start + part.metres;
    start = to;
    const centre = midpoint(part.points);
    let near = "",
      gap = 1200;
    for (const p of localities) {
      const d = Math.hypot(
        (centre[0] - p.point[0]) * 108450,
        (centre[1] - p.point[1]) * 110640,
      );
      if (d < gap) {
        gap = d;
        near = p.name;
      }
    }
    return { ...part, from, to, index, near };
  });
}
type Stretch = ReturnType<typeof stretches>[number];
function rangeLabel(p: Stretch) {
  return (p.from / 1000).toFixed(2) + "–" + (p.to / 1000).toFixed(2) + " km";
}
const labels = ["Starting point", "Destination"];
const empty = { type: "FeatureCollection" as const, features: [] };

function bufferRing(site: Site) {
  const [x, y] = site.point;
  const ring = Array.from({ length: 48 }, (_, i) => {
    const angle = (i * Math.PI) / 24;
    return [
      x + (site.radius * Math.cos(angle)) / 108450,
      y + (site.radius * Math.sin(angle)) / 110640,
    ];
  });
  return [...ring, ring[0]];
}

function PlannerMap({
  places,
  localities,
  result,
  selected,
  chooseRoute,
  pick,
}: {
  places: (Place | null)[];
  localities: Place[];
  result: Result | null;
  selected: number;
  chooseRoute: (index: number) => void;
  pick: (p: Point) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<CityMap | null>(null);
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const active = result?.routes[selected];
  const segments = useMemo(
    () => (active ? stretches(active, localities) : []),
    [active, localities],
  );
  const [focus, setFocus] = useState<Stretch | null>(null);
  const [all, showAll] = useState(false);
  const heavy = segments.filter((p) => p.level === "Heavy");
  const alerts = segments.filter(
    (p) => p.level !== "Light" && p.level !== "Route",
  );
  const primary = result?.live ? alerts : heavy.length ? heavy : alerts;
  const visible = all || !primary.length ? segments : primary;
  useEffect(() => {
    setFocus(null);
    showAll(false);
  }, [segments]);
  const fullBounds = useRef<LngLatBounds | null>(null);
  function zoom(p: Stretch) {
    setFocus(p);
    if (!map) return;
    const extent = new LngLatBounds();
    p.points.forEach((pt) => extent.extend(pt));
    map.fitBounds(extent, {
      padding: 60,
      maxZoom: 16,
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : 450,
    });
    host.current?.scrollIntoView({ block: "center" });
  }
  function inspect(site?: Site) {
    setFocus(null);
    if (!map) return;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 450;
    if (site)
      map.easeTo({
        center: site.point,
        zoom: Math.min(16, 14 - Math.log2(site.radius / 300)),
        duration,
      });
    else if (fullBounds.current)
      map.fitBounds(fullBounds.current, { padding: 48, maxZoom: 14, duration });
    host.current?.scrollIntoView({ block: "center" });
  }
  useEffect(() => {
    const ctrl = new AbortController();
    let m: CityMap | undefined, observer: ResizeObserver | undefined;
    fetch("/api/v1/city/tiles/source", { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const style = cityMapStyle(await r.json());
        if (ctrl.signal.aborted) return;
        style.layers = style.layers.filter(
          (l) => l.type !== "fill-extrusion" && l.id !== "building-shade",
        );
        m = new CityMap({
          container: host.current!,
          style,
          bounds: cityBounds,
          fitBoundsOptions: { padding: 18 },
          attributionControl: false,
          maxZoom: 18,
          renderWorldCopies: false,
        });
        const view = m;
        view.once("style.load", () => installLandscape(view));
        view.addControl(new NavigationControl({ showCompass: false }));
        let lastWidth = host.current!.clientWidth;
        observer = new ResizeObserver(() => {
          view.resize();
          const width = host.current?.clientWidth;
          if (width && Math.abs(width - lastWidth) > 80) {
            lastWidth = width;
            if (fullBounds.current) {
              setFocus(null);
              view.fitBounds(fullBounds.current, {
                padding: 48,
                maxZoom: 14,
                duration: 0,
              });
            }
          }
        });
        observer.observe(host.current!);
        view.once("load", () => {
          if (ctrl.signal.aborted) return;
          view.addSource("journeys", {
            type: "geojson",
            data: empty,
            tolerance: 0,
          });
          view.addSource("vulnerability", { type: "geojson", data: empty });
          view.addLayer({
            id: "site-areas",
            type: "fill",
            source: "vulnerability",
            paint: { "fill-color": "#63cfff", "fill-opacity": 0.28 },
          });
          view.addLayer({
            id: "site-boundaries",
            type: "line",
            source: "vulnerability",
            paint: {
              "line-color": "#a6e6ff",
              "line-width": 1.5,
              "line-dasharray": [3, 2],
            },
          });
          for (const casing of [true, false])
            view.addLayer({
              id: casing ? "route-casing" : "route-colors",
              type: "line",
              source: "journeys",
              layout: {
                "line-cap": casing ? "round" : "butt",
                "line-join": "round",
                "line-sort-key": ["get", "rank"],
              },
              paint: {
                "line-width": [
                  "interpolate",
                  ["linear"],
                  ["zoom"],
                  10,
                  ["+", ["*", 0.65, ["get", "width"]], casing ? 3 : 0],
                  12.5,
                  ["+", ["get", "width"], casing ? 4 : 0],
                ],
                "line-color": casing ? "#261327" : ["get", "color"],
                "line-opacity": ["get", "alpha"],
              },
            });
          setMap(view);
        });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => {
      ctrl.abort();
      observer?.disconnect();
      m?.remove();
    };
  }, [attempt]);
  useEffect(() => {
    if (!map) return;
    function click(e: import("maplibre-gl").MapMouseEvent) {
      const hits =
        map?.queryRenderedFeatures(e.point, { layers: ["route-casing"] }) ?? [];
      const hit = hits.find((f) => f.properties?.active);
      if (hit && segments[hit.properties.index]) {
        zoom(segments[hit.properties.index]);
        return;
      }
      const alternative = hits[0]?.properties?.routeIndex;
      if (result?.routes[alternative]) {
        chooseRoute(alternative);
        return;
      }
      pick([+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5)]);
    }
    map.on("click", click);
    return () => {
      map.off("click", click);
    };
  }, [map, pick, segments, result, chooseRoute]);
  useEffect(() => {
    if (!map) return;
    const markers = places.map((p, i) => {
      if (!p) return;
      const el = document.createElement("span");
      el.className = "trip-pin";
      el.textContent = i ? "B" : "A";
      el.title = p.name;
      return new Marker({ element: el }).setLngLat(p.point).addTo(map);
    });
    const bounds = new LngLatBounds();
    for (const p of places) if (p) bounds.extend(p.point);
    const features = (result?.routes ?? []).flatMap((route, i) =>
      route.parts.map((part, index) => {
        for (const point of part.points) bounds.extend(point);
        return {
          type: "Feature" as const,
          geometry: { type: "LineString" as const, coordinates: part.points },
          properties: {
            color: selected === i ? colors[part.level] : "#d3adff",
            active: selected === i,
            routeIndex: i,
            index,
            width: selected !== i ? 5 : part.level === "Heavy" ? 9 : 6,
            alpha: selected === i ? 1 : 0.88,
            rank:
              selected !== i
                ? 0
                : part.level === "Heavy"
                  ? 3
                  : part.level === "Moderate"
                    ? 2
                    : 1,
          },
        };
      }),
    );
    map
      .getSource<GeoJSONSource>("journeys")
      ?.setData({ type: "FeatureCollection", features });
    const zones = (result?.routes[selected]?.flood_sites ?? []).map(
      (site, i) => {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "site-pin";
        el.textContent = String(i + 1);
        el.title = site.name + " · " + site.severity + " vulnerability";
        el.setAttribute("aria-label", el.title);
        el.onclick = (e) => {
          e.stopPropagation();
          setFocus(null);
          map.easeTo({
            center: site.point,
            zoom: Math.min(16, 14 - Math.log2(site.radius / 300)),
          });
        };
        markers.push(
          new Marker({ element: el }).setLngLat(site.point).addTo(map),
        );
        return {
          type: "Feature" as const,
          geometry: {
            type: "Polygon" as const,
            coordinates: [bufferRing(site)],
          },
          properties: {},
        };
      },
    );
    map
      .getSource<GeoJSONSource>("vulnerability")
      ?.setData({ type: "FeatureCollection", features: zones });
    fullBounds.current = bounds.isEmpty() ? null : bounds;
    map.setLayoutProperty(
      "district-signs",
      "visibility",
      places.some(Boolean) ? "none" : "visible",
    );
    if (!places.some(Boolean))
      map.fitBounds(cityBounds, { padding: 18, duration: 0 });
    else if (places.every(Boolean) && !bounds.isEmpty())
      map.fitBounds(bounds, {
        padding: 48,
        maxZoom: 14,
        duration: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 0
          : 550,
      });
    return () => markers.forEach((m) => m?.remove());
  }, [map, places, result, selected]);
  return (
    <>
      {active && result && (
        <section className="flow-panel" aria-label="Traffic along this route">
          <div className="trip-subhead">
            <div>
              <small>
                {result.bus_feed
                  ? "BMTC bus speeds · " +
                    coverage(active) +
                    " of route observed"
                  : result.live
                    ? "TomTom · Reported traffic"
                    : "Simulated traffic · " +
                      String(result.hour).padStart(2, "0") +
                      ":00 IST"}{" "}
                · {active.name}
              </small>
              <h3>
                {result.bus_feed
                  ? observedLabel(active)
                  : heavy.length
                    ? distance(heavyMetres(active)) + " of heavy traffic"
                    : result.live
                      ? "No major delays reported"
                      : "No heavy traffic in this simulation"}
              </h3>
            </div>
            {map && <button onClick={() => inspect()}>Show full route</button>}
          </div>
          <div
            className="flow-track"
            aria-label="Traffic from start to destination"
          >
            {segments.map((p) => (
              <button
                key={p.index}
                style={{ flexGrow: p.metres, backgroundColor: colors[p.level] }}
                aria-label={levelName(p.level) + " · " + rangeLabel(p)}
                title={levelName(p.level) + " · " + rangeLabel(p)}
                aria-pressed={focus === p}
                onClick={() => zoom(p)}
              />
            ))}
          </div>
          <div className="flow-axis">
            <span>A · 0 km</span>
            <span>B · {active.km} km</span>
          </div>
          <p className="trip-key">
            {(result.live || result.bus_feed
              ? Object.keys(colors).filter((l) =>
                  segments.some((p) => p.level === l),
                )
              : ["Light", "Moderate", "Heavy"]
            ).map((level) => (
              <span key={level}>
                <i
                  aria-hidden="true"
                  style={{ backgroundColor: colors[level] }}
                />
                {levelName(level)}{" "}
                {distance(
                  segments.reduce(
                    (n, p) => n + (p.level === level ? p.metres : 0),
                    0,
                  ),
                )}
              </span>
            ))}
            {result.routes.length > 1 && (
              <span>
                <i aria-hidden="true" style={{ backgroundColor: "#ded0ea" }} />
                Other routes
              </span>
            )}
          </p>
          <small>
            {result.bus_feed
              ? "Grey means no matched reading. Green means under 20% bus speed loss, amber starts at 20% and red at 40%. "
              : result.live
                ? "Unreported sections have unknown traffic. "
                : "Heavy means at least 40% speed loss. "}
            Select a section to inspect it.{" "}
            {result.routes.length > 1 &&
              "Select a pale purple line to switch routes. "}
            Click off the lines to move a pin.
          </small>
        </section>
      )}
      <div
        className="trip-map"
        ref={host}
        aria-label="Select route endpoints on the Bengaluru street map"
      />
      {active && (
        <section className="flow-details">
          {focus && (
            <div
              className="flow-focus"
              role="status"
              style={{ borderColor: colors[focus.level] }}
            >
              <strong>
                {levelName(focus.level)} · {rangeLabel(focus)}
                {focus.near && " · Near " + focus.near}
              </strong>
              {focus.speed != null && (
                <span>
                  {focus.speed} km/h · +{focus.delay_s} sec simulated delay
                </span>
              )}
              {focus.bus_kmh != null && (
                <span>
                  {focus.from_stop} → {focus.to_stop} · {focus.buses} buses ·{" "}
                  {focus.bus_kmh} km/h median · {focus.baseline_kmh} km/h free
                  flow
                </span>
              )}
              <button onClick={() => inspect()}>Back to full route</button>
            </div>
          )}
          <div className="trip-subhead">
            <h3>
              {primary.length && !all
                ? result?.live
                  ? "Reported delays"
                  : heavy.length
                    ? "Heavy sections"
                    : "Moderate sections"
                : "All sections"}{" "}
              · {visible.length}
            </h3>
            {primary.length > 0 && primary.length !== segments.length && (
              <button onClick={() => showAll(!all)}>
                {all ? "Only delays" : "All sections"}
              </button>
            )}
          </div>
          <div className="flow-list">
            {visible.map((p) => (
              <button
                key={p.index}
                aria-pressed={focus === p}
                onClick={() => zoom(p)}
              >
                <i style={{ backgroundColor: colors[p.level] }} />
                <span>
                  <b>
                    {levelName(p.level)}
                    {p.from_stop
                      ? " · " + p.from_stop + " → " + p.to_stop
                      : p.near
                        ? " · Near " + p.near
                        : ""}
                  </b>
                  <small>{rangeLabel(p)} from A</small>
                </span>
                <span>
                  {p.bus_kmh != null
                    ? p.bus_kmh + " km/h"
                    : p.speed != null
                      ? p.speed + " km/h"
                      : distance(p.metres)}
                  {p.buses != null && <small>{p.buses} buses</small>}
                  {p.delay_s != null && <small>+{p.delay_s} sec</small>}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {error && (
        <button
          onClick={() => {
            fail(false);
            retry((n) => n + 1);
          }}
        >
          Retry map
        </button>
      )}
      {active && (
        <div className="trip-exposure">
          <div className="trip-subhead">
            <h3>Flood vulnerability along this route</h3>
          </div>
          {active.flood_sites == null ? (
            <p>Flood layer unavailable. Exposure is unknown.</p>
          ) : (
            <>
              <p>
                {active.flood_sites.length === 0
                  ? "No mapped buffers intersect this route. Coverage is incomplete."
                  : "Blue markers show mapped locations whose buffers intersect this route. Select a location to zoom in."}{" "}
                Historical map only. Current flooding is unverified.{" "}
                {result?.flood_source && (
                  <a
                    href={result.flood_source}
                    target="_blank"
                    rel="noreferrer"
                  >
                    ArcGIS vulnerability map ↗
                  </a>
                )}
                {result?.flood_retrieved_at &&
                  " · Downloaded " + bengaluruTime(result.flood_retrieved_at)}
              </p>
              <div className="site-list">
                {active.flood_sites.map((site, i) => (
                  <button key={i} disabled={!map} onClick={() => inspect(site)}>
                    <b>{i + 1}</b>
                    <span>
                      <strong>{site.name}</strong>
                      <small>
                        {site.severity} vulnerability · {site.radius} m radius ·{" "}
                        {site.gap_m} m from path
                      </small>
                    </span>
                    <span>{site.at_km} km into trip</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {active.weather && (
            <>
              <h3>Saved hourly weather along the route</h3>
              <p>
                {result?.weather_downloaded_at &&
                  "Downloaded " +
                    bengaluruTime(result.weather_downloaded_at) +
                    ". "}
                Open-Meteo model grids within 12 km. Rain covers the hour before
                each sample.
              </p>
              <div className="trip-weather">
                {active.weather.map((sample, i) => (
                  <div key={i}>
                    <strong>{["Start", "Midpoint", "Destination"][i]}</strong>
                    {sample ? (
                      <>
                        <b>
                          {sample.temp == null
                            ? "Temperature unavailable"
                            : sample.temp + " °C"}{" "}
                          ·{" "}
                          {sample.rain == null
                            ? "Rain unavailable"
                            : sample.rain + " mm rain"}
                        </b>
                        <small>
                          {sample.site} grid · {sample.gap_km} km away
                        </small>
                        <a
                          href={
                            "/api/v1/environment/downloads/" + sample.download
                          }
                        >
                          {bengaluruTime(sample.time)}
                        </a>
                      </>
                    ) : (
                      <span>No matching saved sample</span>
                    )}
                    {active.weather_points?.[i] && (
                      <a
                        href={
                          "/workspace?view=environment#point=" +
                          active.weather_points[i].join(",")
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        Check current weather ↗
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      <small>
        OpenFreeMap · OpenMapTiles ·{" "}
        <a href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors
        </a>
        {result?.live && " · Traffic © TomTom"}
        {result?.bus_feed && (
          <>
            {" "}
            ·{" "}
            <a
              href="https://api.reclaim.city/docs/"
              target="_blank"
              rel="noreferrer"
            >
              BMTC bus speeds via Reclaim City ↗
            </a>
          </>
        )}
      </small>
    </>
  );
}

function coordinates(value: string): Place | null {
  const parts = value.trim().split(/[,\s]+/);
  if (parts.length !== 2) return null;
  const [y, x] = parts.map(Number);
  if (!(
    x >= cityBounds[0] &&
    x <= cityBounds[2] &&
    y >= cityBounds[1] &&
    y <= cityBounds[3]
  ))
    return null;
  return { name: y + ", " + x, point: [x, y] };
}

export default function RoutePlanner() {
  const [start] = useState(() => linkedPlace("from"));
  const [list, setList] = useState(presets),
    [places, setPlaces] = useState<(Place | null)[]>([start, null]),
    [texts, setTexts] = useState([start?.name ?? "", ""]),
    [target, setTarget] = useState(start ? 1 : 0),
    [open, setOpen] = useState(-1);
  const [result, setResult] = useState<Result | null>(null),
    [selected, setSelected] = useState(0),
    [hour, setHour] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const recalculate = useRef(false);
  const [offerWider, setOfferWider] = useState(false);
  const widerSearch = useRef(false);
  const [placeAttempt, retryPlaces] = useState(0);
  const [placeCount, setPlaceCount] = useState<number | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    setPlaceCount(null);
    fetch("/api/v1/city/tiles/places", {
      cache: "no-store",
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(60000)]),
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((rows: Place[]) => {
        if (!Array.isArray(rows) || !rows.length) throw Error();
        if (!ctrl.signal.aborted) {
          setList([
            ...presets,
            ...rows.filter(
              (p) => neighbourhoods[p.name]?.join() !== p.point.join(),
            ),
          ]);
          setPlaceCount(rows.length);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setPlaceCount(0);
      });
    return () => ctrl.abort();
  }, [placeAttempt]);
  useEffect(() => {
    return () => {
      request.current?.abort();
    };
  }, []);
  function clear() {
    setOfferWider(false);
    request.current?.abort();
    setBusy(false);
    setResult(null);
    setSelected(0);
    setError("");
  }
  function change(i: number, p: Place | null, text: string) {
    clear();
    const next = places.map((v, j) => (i === j ? p : v));
    setPlaces(next);
    setTexts((old) => old.map((v, j) => (i === j ? text : v)));
    if (p) {
      setTarget(1 - i);
      setOpen(-1);
      if (recalculate.current) void find(hour, next);
    }
  }
  function pick(point: Point) {
    const [x, y] = point;
    if (
      x < cityBounds[0] ||
      x > cityBounds[2] ||
      y < cityBounds[1] ||
      y > cityBounds[3]
    ) {
      setError("Choose a point inside Bengaluru’s map bounds.");
      return;
    }
    const name = y + ", " + x;
    change(target, { name, point }, name);
  }
  async function find(
    departure = hour,
    endpoints = places,
    wider = false,
    refresh = false,
  ) {
    if (!endpoints[0] || !endpoints[1]) return;
    recalculate.current = true;
    if (refresh) {
      request.current?.abort();
      setError("");
    } else clear();
    widerSearch.current = wider;
    setOpen(-1);
    setBusy(true);
    const ctrl = new AbortController();
    request.current = ctrl;
    try {
      const response = await workspaceRequest("traffic/route", {
        method: "POST",
        body: JSON.stringify({
          start: endpoints[0].point,
          end: endpoints[1].point,
          wider_search: wider,
          hour: departure === "" ? null : Number(departure),
        }),
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(90000)]),
      });
      const data = await response.json();
      if (
        !ctrl.signal.aborted &&
        response.headers.get("X-UrbanTwin-Wider-Search") === "available"
      )
        setOfferWider(true);
      if (!response.ok)
        throw Error(
          typeof data.detail === "string"
            ? data.detail
            : "Choose two points within Bengaluru.",
        );
      if (!ctrl.signal.aborted) {
        if (refresh)
          setSelected((index) =>
            data.routes[index]?.name === result?.routes[index]?.name
              ? index
              : 0,
          );
        setResult(data);
      }
    } catch (e) {
      if (refresh && !ctrl.signal.aborted) {
        setResult(null);
        setSelected(0);
      }
      if (!ctrl.signal.aborted)
        setError(
          e instanceof Error
            ? e.message
            : "Could not calculate this route. Try again.",
        );
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }
  const chosen = result?.routes[selected];
  const feed = result?.bus_feed;
  useEffect(() => {
    if (!feed || busy) return;
    // Use the server's clock for source age even on a device with clock skew.
    const age = feed.updated
      ? Date.parse(feed.checked) - Date.parse(feed.updated)
      : 0;
    const due = Date.now() + Math.max(1000, Math.min(240000, 1200000 - age));
    const refresh = () => {
      if (document.visibilityState === "visible" && Date.now() >= due)
        void find("", places, widerSearch.current, true);
    };
    const timer = window.setTimeout(
      refresh,
      Math.max(0, due - Date.now()) + 100,
    );
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [feed, busy, places]);
  // Only suggest a bus comparison if it holds even with every gap on the
  // alternative counted as heavy and every gap on the selected route clear.
  const heavyLimit = (route: Option) =>
    heavyMetres(route) + (feed ? unreported(route) : 0);
  const leastHeavy =
    result?.routes.reduce(
      (best, r, i, items) =>
        heavyLimit(r) < heavyLimit(items[best]) ? i : best,
      selected,
    ) ?? 0;
  const heavySaving =
    result && chosen
      ? heavyMetres(chosen) - heavyLimit(result.routes[leastHeavy])
      : 0;
  const uncertain =
    feed &&
    chosen &&
    heavySaving < 1 &&
    result.routes.some(
      (route) =>
        heavyMetres(route) < heavyMetres(chosen) && unreported(route) > 0,
    );
  const fastest = result ? Math.min(...result.routes.map((r) => r.minutes)) : 0;
  return (
    <section className="traffic-card trip">
      <div className="trip-subhead">
        <h2>
          <Route size={22} /> Plan a drive across Bengaluru
        </h2>
        <button
          onClick={() => {
            clear();
            recalculate.current = false;
            setOpen(-1);
            setPlaces([null, null]);
            setTexts(["", ""]);
            setTarget(0);
            if (location.hash.startsWith("#from="))
              history.replaceState(
                null,
                "",
                location.pathname + location.search,
              );
          }}
        >
          New trip
        </button>
      </div>
      <p>
        Choose any two points on the map, search a locality or enter latitude,
        longitude.{" "}
        {hour === "" &&
          "Now uses recent bus speeds. If TomTom is enabled, it receives the two endpoints for car traffic."}
      </p>
      <p role="status">
        {placeCount === null ? (
          "Loading Bengaluru places…"
        ) : placeCount ? (
          `${placeCount.toLocaleString("en-IN")} mapped places available`
        ) : (
          <>
            Only saved shortcuts are available.{" "}
            <button type="button" onClick={() => retryPlaces((n) => n + 1)}>
              Retry loading places
            </button>
          </>
        )}
      </p>
      <div className="trip-fields">
        {labels.map((label, i) => {
          const q = texts[i].trim().toLowerCase();
          const pin = coordinates(q);
          const found = pin
            ? [pin]
            : list
                .filter((p) => p.name.toLowerCase().includes(q))
                .sort(
                  (a, b) =>
                    Number(b.name.toLowerCase() === q) -
                      Number(a.name.toLowerCase() === q) ||
                    Number(b.name.toLowerCase().startsWith(q)) -
                      Number(a.name.toLowerCase().startsWith(q)),
                )
                .slice(0, 60);
          return (
            <div className="trip-field" key={label}>
              <label>
                {label}
                <input
                  value={texts[i]}
                  placeholder={i ? "Where to?" : "Where from?"}
                  autoComplete="off"
                  onFocus={() => {
                    setTarget(i);
                    setOpen(i);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setOpen(-1);
                    if (e.key === "Enter" && found.length && q)
                      change(i, found[0], found[0].name);
                  }}
                  onChange={(e) => {
                    change(i, null, e.target.value);
                    setOpen(i);
                  }}
                />
              </label>
              <button
                type="button"
                aria-label={"Pick " + label.toLowerCase() + " on map"}
                aria-pressed={target === i}
                onClick={() => {
                  setTarget(i);
                  setOpen(-1);
                }}
              >
                <MapPin size={17} />
                {i ? "B" : "A"}
              </button>
              {open === i && q && !places[i] && (
                <div className="trip-list">
                  {found.map((p, n) => (
                    <button key={n} onClick={() => change(i, p, p.name)}>
                      {p.name} · {p.point[1].toFixed(3)},{" "}
                      {p.point[0].toFixed(3)}
                    </button>
                  ))}
                  {!found.length &&
                    "No matching locality. Choose a point on the map."}
                </div>
              )}
            </div>
          );
        })}
        <button
          aria-label="Reverse endpoints"
          onClick={() => {
            clear();
            setOpen(-1);
            setTexts([...texts].reverse());
            setPlaces([...places].reverse());
            setTarget(1 - target);
            if (recalculate.current) void find(hour, [...places].reverse());
          }}
        >
          <ArrowUpDown size={17} />
        </button>
        <label>
          Departure
          <select
            value={hour}
            onChange={(e) => {
              clear();
              setHour(e.target.value);
              if (recalculate.current) void find(e.target.value);
            }}
          >
            <option value="">Now · IST</option>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00 · study
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={busy || !places[0] || !places[1]}
          onClick={() => find()}
        >
          {busy ? "Calculating…" : "Find routes"}
        </button>
      </div>
      <p>
        {places.every(Boolean)
          ? result || busy
            ? "Changing either point recalculates this trip. "
            : "Select Find routes to compare your options. "
          : ""}
        Next map click sets {target ? "B · destination" : "A · starting point"}.
      </p>
      {error && <p role="alert">{error}</p>}
      {offerWider && (
        <button onClick={() => find(hour, places, true)}>
          Search up to 3 km from the pins · route covers connected streets only
        </button>
      )}
      {result && chosen && (
        <div role="status">
          <h3>
            {texts[0]} → {texts[1]}
          </h3>
          <strong>
            {feed
              ? feed.updated
                ? "Observed bus speeds · " + bengaluruTime(feed.updated)
                : "Current bus speeds unavailable"
              : result.live
                ? "TomTom traffic · " + bengaluruTime(result.time)
                : "Simulation · " +
                  String(result.hour).padStart(2, "0") +
                  ":00 IST" +
                  (hour !== ""
                    ? " · study hour"
                    : result.provider_configured
                      ? " · traffic provider unavailable"
                      : " · live traffic not connected")}
          </strong>
          {result.live && result.shortest_km != null && (
            <p>
              <button
                onClick={() => {
                  const localHour = String(result.hour);
                  setHour(localHour);
                  void find(localHour);
                }}
              >
                View Dijkstra’s shortest path · {result.shortest_km} km ·
                simulated traffic
              </button>
            </p>
          )}
          {feed && (
            <div className="trip-subhead bus-source">
              <p>
                {result.provider_configured && "TomTom unavailable. "}
                {feed.updated
                  ? "Colours compare the last hour of BMTC bus speeds with free flow. Stops and signals count. Grey sections have no matching readings."
                  : "Grey means no current evidence. Select a study hour to see a simulation."}{" "}
                Car times and delays are simulated.
                <small className="trip-checked">
                  Checked {bengaluruTime(feed.checked)} · Refreshes within 4 min
                </small>
              </p>
              <button
                disabled={busy}
                onClick={() => find("", places, widerSearch.current, true)}
              >
                {busy ? "Updating…" : "Refresh speeds"}
              </button>
            </div>
          )}
          {!result.live && !feed && (
            <p>
              Estimates use simulated hourly demand, street type and junctions.
              Map tiles may omit turn restrictions. Try 18:00 to compare rush
              hour.
            </p>
          )}
          <div className="trip-options">
            {result.routes.map((r, i) => (
              <button
                key={i}
                aria-pressed={selected === i}
                onClick={() => setSelected(i)}
              >
                <b>
                  {r.name} · {r.minutes} min{feed ? " est." : ""}
                </b>
                <span className="trip-rating">
                  {feed ? (
                    <>
                      {r.km} km · {coverage(r)} observed
                    </>
                  ) : (
                    <>
                      <i
                        aria-hidden="true"
                        style={{ backgroundColor: colors[r.level ?? "Route"] }}
                      />
                      {r.km} km · {r.level} overall
                    </>
                  )}
                </span>
                {feed && (
                  <span className="trip-preview" aria-hidden="true">
                    {r.parts.map((part, index) => (
                      <span
                        key={index}
                        style={{
                          flexGrow: part.metres,
                          backgroundColor: colors[part.level],
                        }}
                      />
                    ))}
                  </span>
                )}
                <span>
                  {feed
                    ? observedLabel(r)
                    : heavyMetres(r) > 0
                      ? distance(heavyMetres(r)) + " heavy"
                      : result.live
                        ? "No major delays reported"
                        : "No heavy sections"}
                </span>
                {feed && (
                  <span>
                    {unreported(r)
                      ? distance(unreported(r)) + " unreported"
                      : "Full bus coverage"}
                  </span>
                )}
                {r.flood_sites != null && (
                  <span className="trip-flood-count">
                    {r.flood_sites.length} mapped flood-risk{" "}
                    {r.flood_sites.length === 1 ? "site" : "sites"}
                  </span>
                )}
                <span>
                  {r.delay} min {feed ? "simulated " : ""}delay
                  {r.minutes === fastest && result.routes.length > 1
                    ? feed
                      ? " · Quickest in simulation"
                      : " · Quickest"
                    : ""}
                </span>
              </button>
            ))}
          </div>
          {chosen.flood_sites &&
            result.routes.some(
              (r) =>
                r.flood_sites &&
                r.flood_sites.length < chosen.flood_sites!.length,
            ) && (
              <button
                className="trip-faster"
                onClick={() => {
                  const min = Math.min(
                    ...result.routes.map(
                      (r) => r.flood_sites?.length ?? Infinity,
                    ),
                  );
                  setSelected(
                    result.routes.findIndex(
                      (r) => r.flood_sites?.length === min,
                    ),
                  );
                }}
              >
                Compare the route with the fewest mapped flood-risk sites
              </button>
            )}
          {chosen.minutes > fastest ? (
            <button
              className="trip-faster"
              onClick={() =>
                setSelected(
                  result.routes.findIndex((r) => r.minutes === fastest),
                )
              }
            >
              {chosen.level === "Heavy" ? "Heavy traffic · " : ""}Switch to the
              quickest route and save {chosen.minutes - fastest} min
              {feed ? " in the simulation" : ""}
            </button>
          ) : (
            chosen.level === "Heavy" && (
              <p>
                {result.routes.length > 1
                  ? "Heavy traffic. No faster alternative found."
                  : "Heavy traffic. No distinct alternative found."}
              </p>
            )
          )}
          {uncertain && (
            <p>
              Another route shows less red, but its grey sections could hide
              more slowdowns. There isn’t enough data to recommend it.
            </p>
          )}
          {heavySaving >= 1 && (
            <button
              className="trip-faster"
              onClick={() => setSelected(leastHeavy)}
            >
              Compare {result.routes[leastHeavy].name} ·{" "}
              {feed ? "at least " : ""}
              {distance(heavySaving, !!feed)} less{" "}
              {feed
                ? "heavy bus slowdown"
                : result.live
                  ? "reported heavy traffic"
                  : "heavy traffic"}
            </button>
          )}
          {result.snap && !result.live && (
            <small>
              Nearest connected street · A {result.snap[0]} m away · B{" "}
              {result.snap[1]} m away. These gaps are excluded from distance,
              traffic and flood checks.
            </small>
          )}
          {result.snap && !result.live && Math.max(...result.snap) > 150 && (
            <p role="alert">
              Part of this trip is outside the connected network. Move the pins
              closer to the coloured route to reduce the gaps.
            </p>
          )}
        </div>
      )}
      <PlannerMap
        places={places}
        localities={list}
        result={result}
        selected={selected}
        chooseRoute={setSelected}
        pick={pick}
      />
      {places[0] && places[1] && (
        <p>
          <a
            target="_blank"
            rel="noreferrer"
            href={
              "https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=" +
              places[0].point.slice().reverse().join(",") +
              "&destination=" +
              places[1].point.slice().reverse().join(",")
            }
          >
            Check this trip in Google Maps ↗
          </a>
        </p>
      )}
    </section>
  );
}
