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

type Point = [number, number];
type Option = {
  name: string;
  km: number;
  minutes: number;
  delay: number;
  level: string;
  parts: { level: string; points: Point[] }[];
};
type Result = {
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
    if (places.every(Boolean) && !bounds.isEmpty())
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
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/v1/city/tiles/places", { signal: ctrl.signal })
      .then((r) => r.json())
      .then((rows: Place[]) => {
        if (!ctrl.signal.aborted) setList([...presets, ...rows]);
      })
      .catch(() => {});
    return () => {
      ctrl.abort();
      request.current?.abort();
    };
  }, []);
  function clear() {
    request.current?.abort();
    setBusy(false);
    setResult(null);
    setSelected(0);
    setError("");
  }
  function change(i: number, p: Place | null, text: string) {
    clear();
    setPlaces((old) => old.map((v, j) => (i === j ? p : v)));
    setTexts((old) => old.map((v, j) => (i === j ? text : v)));
    if (p) {
      setTarget(1 - i);
      setOpen(-1);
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
  async function find(departure = hour) {
    if (!places[0] || !places[1]) return;
    clear();
    setOpen(-1);
    setBusy(true);
    const ctrl = new AbortController();
    request.current = ctrl;
    try {
      const response = await fetch("/api/v1/traffic/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          start: places[0].point,
          end: places[1].point,
          hour: departure === "" ? null : Number(departure),
        }),
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]),
      });
      const data = await response.json();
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
      <h2>
        <Route size={22} /> Plan a drive
      </h2>
      <div className="trip-fields">
        {labels.map((label, i) => {
          const q = texts[i].trim().toLowerCase();
          const found = list
            .filter((p) => p.name.toLowerCase().includes(q))
            .sort(
              (a, b) =>
                Number(b.name.toLowerCase().startsWith(q)) -
                Number(a.name.toLowerCase().startsWith(q)),
            )
            .slice(0, 7);
          return (
            <div className="trip-field" key={label}>
              <label>
                {label}
                <input
                  value={texts[i]}
                  placeholder={i ? "e.g. Whitefield" : "e.g. Kengeri"}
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
                  {!found.length && "Pick the location on the map."}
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
      {!result && (
        <p>
          Search for a place or click the map to set{" "}
          {target ? "B · destination" : "A · starting point"}.
          {hour === "" &&
            " When enabled, TomTom receives both points to check traffic."}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {result && chosen && (
        <div role="status">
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
                <span>
                  {r.delay} min delay
                  {r.minutes === fastest && result.routes.length > 1
                    ? " · Quickest"
                    : ""}
                </span>
              </button>
            ))}
          </div>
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
              {result.snap[1]} m away
            </small>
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
