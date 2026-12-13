import { useEffect, useRef, useState } from "react";
import {
  Map as CityMap,
  Marker,
  NavigationControl,
  LngLatBounds,
  type GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { ArrowUpDown, MapPin, Route } from "lucide-react";
import { cityBounds, cityMapStyle, neighbourhoods } from "./cityMapStyle";
import { bengaluruTime } from "./bengaluruTime";
import type { Place } from "./LocalityWeather";
import { workspaceRequest } from "./workspaceRequest";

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
  flood_sites?: Site[] | null;
  weather?: (Sample | null)[];
  name: string;
  km: number;
  minutes: number;
  delay: number;
  level: string;
  parts: { level: string; points: Point[] }[];
};
type Result = {
  flood_source?: string | null;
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
  Light: "#47eac1",
  Moderate: "#ffca57",
  Heavy: "#ff6069",
  Delay: "#ff6069",
  Route: "#66cdff",
};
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
  result,
  selected,
  pick,
}: {
  places: (Place | null)[];
  result: Result | null;
  selected: number;
  pick: (p: Point) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<CityMap | null>(null);
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const active = result?.routes[selected];
  const fullBounds = useRef<LngLatBounds | null>(null);
  function inspect(site?: Site) {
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
        style.layers = style.layers.filter((l) => l.type !== "fill-extrusion");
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
        view.addControl(new NavigationControl({ showCompass: false }));
        observer = new ResizeObserver(() => view.resize());
        observer.observe(host.current!);
        view.once("load", () => {
          if (ctrl.signal.aborted) return;
          view.addSource("journeys", { type: "geojson", data: empty });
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
                "line-cap": "round",
                "line-join": "round",
                "line-sort-key": ["get", "rank"],
              },
              paint: {
                "line-width": casing ? 9 : 5,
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
    function click(e: { lngLat: { lng: number; lat: number } }) {
      pick([+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5)]);
    }
    map.on("click", click);
    return () => {
      map.off("click", click);
    };
  }, [map, pick]);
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
      route.parts.map((part) => {
        for (const point of part.points) bounds.extend(point);
        return {
          type: "Feature" as const,
          geometry: { type: "LineString" as const, coordinates: part.points },
          properties: {
            color: selected === i ? colors[part.level] : "#ded0ea",
            alpha: selected === i ? 1 : 0.55,
            rank: selected === i ? 1 : 0,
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
      <div
        className="trip-map"
        ref={host}
        aria-label="Select route endpoints on the Bengaluru street map"
      />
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
            {map && <button onClick={() => inspect()}>Show full route</button>}
          </div>
          {active.flood_sites == null ? (
            <p>Flood layer unavailable. Exposure is unknown.</p>
          ) : (
            <>
              <p>
                {active.flood_sites.length === 0
                  ? "No mapped buffers intersect this route. Coverage is incomplete."
                  : "Blue markers show mapped locations whose buffers intersect this route. Select a location to zoom in."}{" "}
                Current flooding is unverified.{" "}
                {result?.flood_source && (
                  <a
                    href={result.flood_source}
                    target="_blank"
                    rel="noreferrer"
                  >
                    ArcGIS vulnerability map ↗
                  </a>
                )}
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
              <h3>Weather along the route</h3>
              <p>
                Nearest saved Open-Meteo model grids within 12 km. Rain covers
                the preceding hour.{" "}
                {result &&
                  !result.live &&
                  "Weather timestamps are separate from the traffic simulation."}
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
                      <span>No nearby reading</span>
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
function initialStart(): Place | null {
  const value = new URLSearchParams(location.hash.slice(1)).get("from");
  if (!value) return null;
  const [x, y] = value.split(",").map(Number);
  if (!(
    x >= cityBounds[0] &&
    x <= cityBounds[2] &&
    y >= cityBounds[1] &&
    y <= cityBounds[3]
  ))
    return null;
  const name =
    presets.find((p) => p.point[0] === x && p.point[1] === y)?.name ??
    y + ", " + x;
  return { name, point: [x, y] };
}

export default function RoutePlanner() {
  const [start] = useState(initialStart);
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
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/v1/city/tiles/places", { signal: ctrl.signal })
      .then((r) => r.json())
      .then((rows: Place[]) => {
        if (!ctrl.signal.aborted)
          setList([
            ...presets,
            ...rows.filter(
              (p) => neighbourhoods[p.name]?.join() !== p.point.join(),
            ),
          ]);
      })
      .catch(() => {});
    return () => {
      ctrl.abort();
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
  async function find(departure = hour, endpoints = places, wider = false) {
    if (!endpoints[0] || !endpoints[1]) return;
    recalculate.current = true;
    clear();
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
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]),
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
      if (!ctrl.signal.aborted) setResult(data);
    } catch (e) {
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
          "When enabled, TomTom receives both points for traffic checks."}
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
            {result.live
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
          {!result.live && (
            <p>
              Delay estimates use average synthetic speed loss by sector and
              hour. Road geometry comes from map tiles and may omit turn
              restrictions.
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
                  {r.name} · {r.minutes} min
                </b>
                <span className="trip-rating">
                  <i
                    aria-hidden="true"
                    style={{ backgroundColor: colors[r.level] }}
                  />
                  {r.km} km · {r.level} traffic
                </span>
                {r.flood_sites != null && (
                  <span className="trip-flood-count">
                    {r.flood_sites.length} mapped flood-risk{" "}
                    {r.flood_sites.length === 1 ? "site" : "sites"}
                  </span>
                )}
                <span>
                  {r.delay} min delay
                  {r.minutes === fastest && result.routes.length > 1
                    ? " · Quickest"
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
          <p className="trip-key">
            {(result.live
              ? ["Route", "Delay"]
              : ["Light", "Moderate", "Heavy"]
            ).map((level) => (
              <span key={level}>
                <i
                  aria-hidden="true"
                  style={{ backgroundColor: colors[level] }}
                />
                {level}
              </span>
            ))}
            {result.routes.length > 1 && (
              <span>
                <i aria-hidden="true" style={{ backgroundColor: "#ded0ea" }} />
                Other routes
              </span>
            )}
          </p>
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
        result={result}
        selected={selected}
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
