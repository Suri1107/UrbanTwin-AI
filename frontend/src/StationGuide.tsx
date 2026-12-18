/// <reference types="vite/client" />
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { recordActivity } from "./workspaceRequest";
import {
  LngLatBounds,
  Marker,
  type Map as CityMap,
  type GeoJSONSource,
  type MapMouseEvent,
} from "maplibre-gl";
import {
  BedDouble,
  Hospital,
  Utensils,
  Landmark,
  TrainFront,
  Search,
  Footprints,
  ChevronLeft,
  ChevronRight,
  Waypoints,
  Compass,
  ArrowUpRight,
  Scan,
  X,
} from "lucide-react";
import {
  stationName,
  features,
  installMetro,
  metroHit,
  lineColor,
  type Network,
} from "./metro";
import { MetroFeed } from "./MetroFeed";
import { LastMile } from "./LastMile";
import BengaluruMap from "./BengaluruMap";
import {
  distance,
  findPlaces,
  nearby,
  pinOffsets,
  nearestStop,
  type Directory,
  type Station,
  type Kind,
  type Venue,
} from "./stationPlaces";
import "./stationGuide.css";

function PoliceStation({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path d="M2 29V12h5v17m18 0V12h5v17M7 13V9h3m12 0h3v4M1 29h30M12 29v-6h8v6M10 16h12v3H10z" />
      <path d="M16 2c1.5 1.2 3 1.6 5 1.5v4c0 3-2.5 5-5 6-2.5-1-5-3-5-6v-4C13 3.6 14.5 3.2 16 2z" />
      <path
        fill="currentColor"
        stroke="none"
        d="m16 4.8 1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z"
      />
    </svg>
  );
}
const categories = {
  hospital: { label: "Hospitals", icon: Hospital },
  police: { label: "Police stations", icon: PoliceStation },
  hotel: { label: "Hotels", icon: BedDouble },
  restaurant: { label: "Restaurants", icon: Utensils },
  sights: { label: "Parks & sights", icon: Landmark },
};
const kinds = Object.keys(categories) as Kind[];
// Personal artwork is optional. A clean checkout uses the bundled symbols.
const artwork = import.meta.glob<string>("./guide-art/*.png", {
  eager: true,
  import: "default",
});
function Badge({ kind }: { kind: Kind }) {
  const image = artwork["./guide-art/" + kind + ".png"];
  const Icon = categories[kind].icon;
  return (
    <span className="guide-badge" data-kind={kind} aria-hidden>
      {image ? <img src={image} alt="" /> : <Icon size={20} />}
    </span>
  );
}

export default function MetroGuide() {
  return <BengaluruMap transit={GuideFeed} mapOnly />;
}

function GuideFeed({ map }: { map: CityMap | null }) {
  return (
    <MetroFeed>
      {(network) => <StationGuide network={network} map={map} />}
    </MetroFeed>
  );
}

function metres(d: number) {
  return d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(1) + " km";
}
function Pin({
  map,
  point,
  children,
  active = false,
}: {
  map: CityMap;
  point: Station["point"];
  children: ReactNode;
  active?: boolean;
}) {
  const [element] = useState(() => document.createElement("div"));
  useEffect(() => {
    element.className = "station-pin";
    const pin = new Marker({ element, anchor: "bottom" })
      .setLngLat(point)
      .addTo(map);
    // Keep button clicks separate from the rail and station hit test.
    const stop = (event: Event) => event.stopPropagation();
    element.addEventListener("click", stop);
    return () => {
      element.removeEventListener("click", stop);
      pin.remove();
    };
  }, [element, map, point]);
  useEffect(() => {
    element.style.zIndex = active ? "3" : "1";
  }, [element, active]);
  return createPortal(children, element);
}

function StationGuide({
  map,
  network,
}: {
  map: CityMap | null;
  network: Network;
}) {
  const stations = useMemo(
    () =>
      [...network.stations].sort((a, b) =>
        stationName(a).localeCompare(stationName(b)),
      ),
    [network],
  );
  const [stationId, choose] = useState(
    () =>
      stations.find(
        (s) => s.id === new URLSearchParams(location.hash.slice(1)).get("stop"),
      )?.id ??
      stations.find((s) => s.id === "majestic")?.id ??
      stations[0]?.id ??
      "",
  );
  const [corridor, changeLine] = useState("");
  const [data, setData] = useState<Directory | null>();
  const [retry, again] = useState(0);
  const [query, search] = useState("");
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [picked, pick] = useState<{ station: string; place: Venue }>();
  const [frame, reframe] = useState(0);
  const station = stations.find((s) => s.id === stationId);
  const serving = network.lines.filter((l) => l.stops.includes(stationId));
  const line = serving.find((l) => l.id === corridor) ?? serving[0];
  const index = line?.stops.indexOf(stationId) ?? -1;
  const neighbor = (step: number) =>
    stations.find((s) => s.id === line?.stops[index + step]);
  const prev = neighbor(-1),
    next = neighbor(1);
  useEffect(() => {
    if (map) return installMetro(map);
  }, [map]);
  useEffect(() => {
    map
      ?.getSource<GeoJSONSource>("metro")
      ?.setData(features(network, "", [], "", ""));
  }, [map, network]);
  useEffect(() => {
    if (!map) return;
    const click = (e: MapMouseEvent) => {
      const hit = metroHit(map, e.point);
      if (hit?.station) explore(hit.station);
    };
    map.on("click", click);
    return () => {
      map.off("click", click);
    };
  });
  useEffect(() => {
    if (!map || station) return;
    const bounds = new LngLatBounds();
    network.stations.forEach((s) => bounds.extend(s.point));
    if (!bounds.isEmpty()) {
      map.resize();
      map.fitBounds(bounds, { padding: 44, pitch: 0, bearing: 0, duration: 0 });
    }
  }, [map, station, network, frame]);
  useEffect(() => {
    const ctrl = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/v1/city/tiles/venues", {
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]),
        });
        if (!response.ok) throw Error();
        const guide: Directory = await response.json();
        if (!guide.entries?.length || !guide.revision) throw Error();
        if (!ctrl.signal.aborted) {
          setData(guide);
          const params = new URLSearchParams(location.hash.slice(1));
          const place = guide.entries.find(
            (v) =>
              v.point.join(",") === params.get("point") &&
              v.kind === params.get("kind"),
          );
          if (place && params.get("stop") === stationId)
            pick({ station: stationId, place });
        }
      } catch {
        if (!ctrl.signal.aborted) setData(null);
      }
    }
    void load();
    return () => ctrl.abort();
  }, [retry]);
  const matches = useMemo(
    () => (data ? findPlaces(data.entries, query) : []),
    [data, query],
  );
  const selected = picked?.station === stationId ? picked.place : undefined;
  const results = useMemo(() => {
    if (!station || !data) return [];
    const list = nearby(data.entries, station, filter);
    if (selected && !list.some((r) => r.place === selected)) {
      return [
        { place: selected, metres: distance(station.point, selected.point) },
        ...list,
      ].slice(0, 5);
    }
    return list;
  }, [data, station, filter, selected]);
  const closest = selected && nearestStop(stations, selected);
  const visible = station && data;
  const [offsets, setOffsets] = useState<ReturnType<typeof pinOffsets>>([]);
  useEffect(() => {
    if (!map || !station || !visible) return;
    const layout = () => {
      const host = map.getContainer();
      const points = results
        .filter((r) => !selected || r.place === selected)
        .map((r) => map.project(r.place.point));
      setOffsets(
        pinOffsets(
          map.project(station.point),
          points,
          host.clientWidth,
          host.clientHeight,
        ),
      );
    };
    layout();
    map.on("moveend", layout);
    map.on("resize", layout);
    return () => {
      map.off("moveend", layout);
      map.off("resize", layout);
    };
  }, [map, station, visible, results, selected]);
  useEffect(() => {
    if (!map || !station || !visible) return;
    const bounds = new LngLatBounds(station.point, station.point);
    if (selected) bounds.extend(selected.point);
    else for (const { place } of results) bounds.extend(place.point);
    map.resize();
    map.fitBounds(bounds, {
      padding: {
        top: selected ? 115 : 88,
        bottom: 55,
        left: selected ? 86 : 65,
        right: selected ? 86 : 72,
      },
      maxZoom: 16.5,
      bearing: 0,
      pitch: 0,
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : 450,
    });
  }, [map, station, results, selected, visible, frame]);

  function explore(id: string, place?: Venue) {
    if (place) recordActivity("guide_place");
    search("");
    choose(id);
    pick(place ? { station: id, place } : undefined);
    reframe((n) => n + 1);
  }
  function selectPlace(place: Venue) {
    if (!station) return;
    explore(station.id, place);
  }
  const option = (s: Station) => (
    <option key={s.id} value={s.id}>
      {stationName(s)}
    </option>
  );
  if (!data)
    return (
      <div className="station-guide" role="status">
        {data === null ? (
          <>
            Station guide unavailable for this map.{" "}
            <button
              onClick={() => {
                setData(undefined);
                again((n) => n + 1);
              }}
            >
              Retry places
            </button>
          </>
        ) : (
          "Loading station guide…"
        )}
      </div>
    );
  return (
    <>
      <section className="station-guide" aria-label="Station guide">
        <div className="guide-tools">
          <label className="guide-picker">
            <TrainFront size={19} aria-hidden />
            <select
              aria-label="Explore a station"
              value={station?.id ?? ""}
              onChange={(e) => explore(e.target.value)}
            >
              <option value="">All {stations.length} stations</option>
              {stations.map(option)}
            </select>
          </label>
          <label className="guide-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Find a place across Bengaluru"
              placeholder="Search for a hotel, hospital or landmark"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") search("");
              }}
            />
          </label>
          <button
            className="guide-network"
            aria-pressed={!station}
            onClick={() => explore("")}
          >
            <Waypoints size={17} /> Full network
          </button>
        </div>
        {query.trim() && (
          <div
            className="guide-matches"
            aria-label="Matching places"
            role="region"
          >
            {!matches.length && (
              <span role="status">
                {query.trim().length < 2
                  ? "Type at least two letters."
                  : "No mapped places match this name."}
              </span>
            )}
            {matches.map((place) => {
              const stop = nearestStop(stations, place);
              return (
                <button
                  key={place.name + place.point}
                  onClick={() => {
                    setFilter(place.kind);
                    explore(stop.id, place);
                  }}
                >
                  <Badge kind={place.kind} />
                  <span>{place.name}</span>
                  <small>
                    Closest stop · {stationName(stop)} ·{" "}
                    {metres(distance(stop.point, place.point))}
                  </small>
                </button>
              );
            })}
          </div>
        )}
        <div
          className="guide-filters"
          role="group"
          aria-label="Place categories"
        >
          <button
            aria-pressed={filter === "all"}
            onClick={() => {
              setFilter("all");
              explore(stationId);
            }}
          >
            <span className="guide-badge">
              <Compass size={21} />
            </span>
            All
          </button>
          {kinds.map((k) => {
            const { label } = categories[k];
            return (
              <button
                key={k}
                data-kind={k}
                aria-pressed={filter === k}
                onClick={() => {
                  setFilter(k);
                  explore(stationId);
                }}
              >
                <Badge kind={k} />
                {label}
              </button>
            );
          })}
        </div>
        {station && line && (
          <div
            className="guide-strip"
            aria-label="Neighbouring stops"
            role="group"
          >
            <div className="guide-lines">
              {serving.map((l) => (
                <button
                  key={l.id}
                  aria-pressed={l === line}
                  onClick={() => changeLine(l.id)}
                >
                  <i style={{ background: lineColor(l) }} />
                  {l.name}
                </button>
              ))}
            </div>
            <div className="guide-rail">
              <button
                disabled={!prev}
                onClick={() => {
                  if (prev) {
                    changeLine(line.id);
                    explore(prev.id);
                  }
                }}
              >
                <ChevronLeft size={16} />
                {prev ? stationName(prev) : "Terminus"}
              </button>
              <span
                className="guide-current"
                style={{ borderColor: lineColor(line) }}
              >
                <i style={{ background: lineColor(line) }} />
                {stationName(station)}
              </span>
              <button
                disabled={!next}
                onClick={() => {
                  if (next) {
                    changeLine(line.id);
                    explore(next.id);
                  }
                }}
              >
                {next ? stationName(next) : "Terminus"}
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
        {!station && (
          <div className="guide-overview">
            {network.lines.map((l) => (
              <span key={l.id}>
                <i style={{ background: lineColor(l) }} />
                {l.name} · {l.stops.length}
              </span>
            ))}
          </div>
        )}
        {!station && (
          <small>
            Tap a Metro stop to see nearby{" "}
            {filter === "all"
              ? "places"
              : categories[filter].label.toLowerCase()}
            , or search by name to find the closest stop.
          </small>
        )}
      </section>
      {station && (
        <section className="guide-list" aria-label="Places near the station">
          <div className="guide-heading">
            <div>
              <small>
                {selected
                  ? "Selected place and nearby options"
                  : filter === "all"
                    ? "Nearest in each category"
                    : "Closest " + categories[filter].label.toLowerCase()}
              </small>
              <h3>{stationName(station)}</h3>
            </div>
            {map && (
              <button
                aria-label="Show nearby places on map"
                title="Show nearby places on map"
                onClick={() => {
                  explore(station.id);
                  map.getContainer().scrollIntoView({ block: "nearest" });
                }}
              >
                <Scan size={18} /> Fit places
              </button>
            )}
          </div>
          <div className="guide-results" aria-live="polite">
            {!results.length && <p>No matching places mapped within 8 km.</p>}
            {results.map(({ place, metres: d }, i) => {
              const { label } = categories[place.kind];
              return (
                <button
                  key={place.name + place.point}
                  data-kind={place.kind}
                  aria-pressed={selected === place}
                  onClick={() => selectPlace(place)}
                >
                  <Badge kind={place.kind} />
                  <span>
                    <small>
                      {i + 1} · {label}
                    </small>
                    <strong>{place.name}</strong>
                  </span>
                  <span className="guide-distance">
                    {metres(d)}
                    {d > 2000 && <small>Further out</small>}
                  </span>
                </button>
              );
            })}
          </div>
          {selected && closest && (
            <div className="guide-choice">
              <button
                className="guide-close"
                aria-label="Clear selected place"
                onClick={() => explore(station.id)}
              >
                <X size={15} />
              </button>
              <strong>{selected.name}</strong>
              <span>
                Closest stop · {stationName(closest)} (
                {metres(distance(closest.point, selected.point))})
              </span>
              <LastMile
                key={station.id + selected.name + selected.point}
                station={station}
                place={selected}
                map={map}
              />
              {closest.id !== station.id && (
                <button onClick={() => explore(closest.id, selected)}>
                  View {stationName(closest)}
                </button>
              )}
              <a
                target="_blank"
                rel="noreferrer"
                href={`https://www.google.com/maps/dir/?api=1&origin=${station.point[1]},${station.point[0]}&destination=${selected.point[1]},${selected.point[0]}&travelmode=walking`}
              >
                <Footprints size={16} />
                Walk from {stationName(station)} <ArrowUpRight size={15} />
              </a>
            </div>
          )}
          <a
            className="guide-end"
            href={"/workspace?view=metro&to=" + encodeURIComponent(station.id)}
          >
            <TrainFront size={16} /> Plan trip in Namma Metro{" "}
            <ArrowUpRight size={16} />
          </a>
          <small className="guide-note">
            Straight-line distances from the station. Nearby lists cover 8 km.
            Search covers the whole map. Check access and opening hours before
            travelling. OpenStreetMap ·{" "}
            {data.revision.slice(0, 8).replace(/^(....)(..)(..)$/, "$1-$2-$3")}
          </small>
        </section>
      )}
      {visible && station && map && (
        <>
          <Pin map={map} point={station.point}>
            <span className="guide-stop" title={stationName(station)}>
              <TrainFront size={16} />
            </span>
          </Pin>
          {results.map(({ place, metres: d }, i) => {
            if (selected && selected !== place) return null;
            const { dx, dy } = offsets[selected ? 0 : i] ?? { dx: 0, dy: -26 };
            return (
              <Pin
                map={map}
                key={place.name + place.point}
                point={place.point}
                active={selected === place}
              >
                <span
                  aria-hidden
                  className="pin-leader"
                  data-kind={place.kind}
                  style={{
                    width: Math.hypot(dx, dy),
                    transform: "rotate(" + Math.atan2(dy, dx) + "rad)",
                  }}
                />
                <button
                  style={{ left: dx, top: dy }}
                  data-kind={place.kind}
                  aria-label={"Show " + place.name}
                  aria-pressed={selected === place}
                  onClick={() => selectPlace(place)}
                >
                  <Badge kind={place.kind} />
                  <b>{i + 1}</b>
                  <span className="pin-caption">
                    {place.name} · {metres(d)}
                  </span>
                </button>
              </Pin>
            );
          })}
        </>
      )}
    </>
  );
}
