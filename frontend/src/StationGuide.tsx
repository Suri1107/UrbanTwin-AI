import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LngLatBounds, Marker, type Map as CityMap } from "maplibre-gl";
import {
  BedDouble,
  Hospital,
  ShieldCheck,
  Utensils,
  Landmark,
  TrainFront,
  Search,
  Footprints,
  MapPin,
  ArrowUpRight,
  Scan,
  X,
} from "lucide-react";
import { stationName, type Leg } from "./metro";
import {
  distance,
  findPlaces,
  nearby,
  pinOffsets,
  nearestStop,
  tripStops,
  type Directory,
  type Station,
  type Kind,
  type Venue,
} from "./stationPlaces";
import "./stationGuide.css";

const categories = {
  hospital: { label: "Hospitals", icon: Hospital },
  police: { label: "Police stations", icon: ShieldCheck },
  hotel: { label: "Hotels", icon: BedDouble },
  restaurant: { label: "Restaurants", icon: Utensils },
  sights: { label: "Sights", icon: Landmark },
};
const kinds = Object.keys(categories) as Kind[];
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

type Props = {
  map: CityMap | null;
  stations: Station[];
  legs: Leg[];
  stationId: string;
  zoomIn: boolean;
  choose: (id: string) => void;
  destination: string;
  endHere: (id: string) => void;
};

export function StationGuide({
  map,
  stations,
  legs,
  stationId,
  zoomIn,
  choose,
  destination,
  endHere,
}: Props) {
  const [data, setData] = useState<Directory | null>();
  const [retry, again] = useState(0);
  const [query, search] = useState("");
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [picked, pick] = useState<{ station: string; place: Venue }>();
  const [frame, reframe] = useState(0);
  const station = stations.find((s) => s.id === stationId);
  const onTrip = tripStops(legs);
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
        if (!ctrl.signal.aborted) setData(guide);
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
  const visible = zoomIn && station && data;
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
          <h3>
            <MapPin size={20} /> Station guide
          </h3>
          <select
            aria-label="Explore a station"
            value={stationId}
            onChange={(e) => explore(e.target.value)}
          >
            <option value="" disabled={!!legs.length}>
              {legs.length ? "Choose a stop" : "Choose a station"}
            </option>
            {!!onTrip.length && (
              <optgroup label="On this trip">
                {onTrip.map((id) => option(stations.find((s) => s.id === id)!))}
              </optgroup>
            )}
            <optgroup label={onTrip.length ? "Other stations" : "All stations"}>
              {stations.filter((s) => !onTrip.includes(s.id)).map(option)}
            </optgroup>
          </select>
          <label className="guide-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Find a place across Bengaluru"
              placeholder="Find a place across Bengaluru"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") search("");
              }}
            />
          </label>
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
              const Icon = categories[place.kind].icon;
              return (
                <button
                  key={place.name + place.point}
                  onClick={() => {
                    setFilter(place.kind);
                    explore(stop.id, place);
                  }}
                >
                  <Icon size={17} />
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
            All
          </button>
          {kinds.map((k) => {
            const { icon: Icon, label } = categories[k];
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
                <Icon size={16} />
                {label}
              </button>
            );
          })}
        </div>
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
                <Scan size={18} /> {zoomIn ? "Fit places" : "Map nearby"}
              </button>
            )}
          </div>
          <div className="guide-results" aria-live="polite">
            {!results.length && <p>No matching places mapped within 8 km.</p>}
            {results.map(({ place, metres: d }, i) => {
              const { icon: Icon, label } = categories[place.kind];
              return (
                <button
                  key={place.name + place.point}
                  data-kind={place.kind}
                  aria-pressed={selected === place}
                  onClick={() => selectPlace(place)}
                >
                  <span className="venue-symbol">
                    <Icon size={17} />
                  </span>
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
          {station.id !== destination && (
            <button className="guide-end" onClick={() => endHere(station.id)}>
              <TrainFront size={16} />
              Set as destination
            </button>
          )}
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
            const Icon = categories[place.kind].icon;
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
                  <Icon size={16} />
                  {i + 1}
                  <span>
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
