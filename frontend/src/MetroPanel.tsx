import { useEffect, useMemo, useState } from "react";
import {
  LngLatBounds,
  type Map as CityMap,
  type GeoJSONSource,
  type MapMouseEvent,
} from "maplibre-gl";
import { TrainFront, ArrowRightLeft, Clock3, Ticket } from "lucide-react";
import {
  journeyFare,
  journeyTime,
  durationLabel,
  features,
  installMetro,
  itinerary,
  lineColor,
  metroHit,
  stationName,
  track,
  type Network,
} from "./metro";
import { bengaluruTime } from "./bengaluruTime";
import "./metro.css";
import BengaluruMap from "./BengaluruMap";
import { MetroPlayback } from "./MetroPlayback";
import { StationGuide } from "./StationGuide";

type Feed = { network: Network | null; stale: boolean; updating: boolean };
type View = { map: CityMap | null };

export default function MetroWorkspace() {
  return <BengaluruMap transit={MetroPanel} />;
}

function MetroPanel({ map }: View) {
  const [feed, setFeed] = useState<Feed>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    let timer: number,
      polls = 0;
    async function load() {
      let delay = 3600000;
      try {
        const response = await fetch("/api/v1/city/metro", {
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]),
        });
        if (!response.ok) throw Error();
        const next: Feed = await response.json();
        if (ctrl.signal.aborted) return;
        if (next.updating && ++polls <= 15) delay = 2000;
        else {
          polls = 0;
          next.updating = false;
          if (next.stale) delay = 900000;
        }
        setFeed(next);
      } catch {
        if (ctrl.signal.aborted) return;
        setFeed((old) => ({
          network: old?.network ?? null,
          stale: true,
          updating: false,
        }));
        delay = 60000;
      }
      timer = window.setTimeout(load, delay);
    }
    void load();
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [attempt]);
  if (!feed || (!feed.network && feed.updating))
    return <span role="status">Loading Metro routes…</span>;
  if (!feed.network)
    return (
      <span role="status">
        Metro routes unavailable.{" "}
        <button
          onClick={() => {
            setFeed(undefined);
            retry((n) => n + 1);
          }}
        >
          Retry Metro
        </button>
      </span>
    );
  const n = feed.network;
  return (
    <>
      <MetroRoutes network={n} map={map}>
        <small className="metro-source">
          {feed.stale && (
            <strong role="status">
              {feed.updating
                ? "Checking for updates · "
                : "Saved map · update unavailable · "}
            </strong>
          )}
          Scheduled network · Checked {bengaluruTime(n.checked_at)} ·{" "}
          <a
            href="https://github.com/reclaimchennai/India_GTFS/tree/main/karnataka/bengaluru"
            target="_blank"
            rel="noreferrer"
          >
            Reclaim City {n.version}
          </a>{" "}
          ·{" "}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap contributors
          </a>{" "}
          ·{" "}
          <a
            href="https://english.bmrc.co.in/schematic-route-map/"
            target="_blank"
            rel="noreferrer"
          >
            BMRCL map
          </a>
        </small>
      </MetroRoutes>
    </>
  );
}

function MetroRoutes({
  network,
  map,
  children,
}: View & { network: Network; children: React.ReactNode }) {
  const [selected, filter] = useState("");
  const [a, start] = useState(""),
    [b, end] = useState("");
  const [focus, inspect] = useState("");
  const [guide, explore] = useState("");
  const stations = useMemo(
    () =>
      [...network.stations].sort((a, b) =>
        stationName(a).localeCompare(stationName(b)),
      ),
    [network],
  );
  const name = (id: string) => {
    const s = stations.find((s) => s.id === id);
    return s ? stationName(s) : id;
  };
  const line = network.lines.find((l) => l.id === selected);
  const legs = useMemo(() => itinerary(network, a, b), [network, a, b]);
  const estimate = useMemo(() => journeyTime(network, legs), [network, legs]);
  const fare = journeyFare(network, a, b);
  const stops = legs.reduce((n, l) => n + Math.abs(l.to - l.from), 0);
  function fit(points: [number, number][]) {
    if (!map || !points.length) return;
    const bounds = new LngLatBounds();
    points.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, {
      padding: 42,
      maxZoom: 15,
      pitch: 0,
      bearing: 0,
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : 550,
    });
  }
  function show(id: string) {
    explore("");
    filter(id);
    inspect("");
    start("");
    end("");
    fit(
      network.lines.filter((l) => !id || l.id === id).flatMap((l) => l.points),
    );
  }
  function route(from: string, to: string) {
    explore("");
    filter("");
    inspect("");
    start(from);
    end(to);
    fit(itinerary(network, from, to).flatMap(track));
  }
  useEffect(() => {
    if (map) return installMetro(map);
  }, [map]);
  useEffect(() => {
    map
      ?.getSource<GeoJSONSource>("metro")
      ?.setData(features(network, selected, legs, a, b));
  }, [map, network, selected, legs, a, b]);
  useEffect(() => {
    if (!map) return;
    function click(e: MapMouseEvent) {
      if (!map) return;
      const hit = metroHit(map, e.point);
      if (hit?.station) {
        inspect(hit.station);
        explore(hit.station);
      } else if (hit?.line && !a && !b) show(hit.line);
      else inspect("");
    }
    map.on("click", click);
    return () => {
      map.off("click", click);
    };
  });
  return (
    <>
      <section className="metro-panel" aria-label="Namma Metro">
        <span className="metro-count">
          <TrainFront size={19} aria-hidden />
          {network.lines.length} lines · {network.stations.length} stations
        </span>
        <div className="metro-filters">
          <button
            aria-pressed={!selected && !legs.length}
            onClick={() => show("")}
          >
            All lines
          </button>
          {network.lines.map((l) => (
            <button
              key={l.id}
              aria-pressed={l === line}
              onClick={() => show(l.id)}
            >
              <i style={{ background: lineColor(l) }} />
              {l.name.replace(/ Line$/, "")}
            </button>
          ))}
          {(a || b) && (
            <button className="metro-plan" onClick={() => show("")}>
              Clear trip
            </button>
          )}
        </div>
        {line && (
          <div className="metro-detail">
            {name(line.stops[0])} ↔ {name(line.stops.at(-1)!)} ·{" "}
            {line.stops.length} stations
          </div>
        )}
        {focus && (
          <div className="metro-detail" role="status">
            <strong>{name(focus)}</strong>{" "}
            {network.lines
              .filter((l) => l.stops.includes(focus))
              .map((l) => l.name)
              .join(" / ")}
            <button onClick={() => route(focus, b === focus ? "" : b)}>
              Start here
            </button>
            <button onClick={() => route(a === focus ? "" : a, focus)}>
              End here
            </button>
          </div>
        )}
        <div className="metro-fields">
          {(["From", "To"] as const).map((label, i) => (
            <label key={label}>
              {label} station
              <select
                value={i ? b : a}
                onChange={(e) =>
                  i ? route(a, e.target.value) : route(e.target.value, b)
                }
              >
                <option value="">Choose a station</option>
                {stations.map((s) => (
                  <option
                    key={s.id}
                    value={s.id}
                    disabled={s.id === (i ? a : b)}
                  >
                    {stationName(s)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button aria-label="Reverse Metro trip" onClick={() => route(b, a)}>
            <ArrowRightLeft size={16} aria-hidden />
          </button>
        </div>
        <div className="metro-trip" aria-live="polite">
          {!a || !b ? (
            "Choose two stations or tap the map to see the fare, travel time and trip simulation."
          ) : !legs.length ? (
            "No connected Metro route found."
          ) : (
            <>
              <div className="metro-summary">
                <strong className="metro-duration">
                  <Clock3 size={19} aria-hidden />
                  {estimate
                    ? "About " + durationLabel(estimate.total)
                    : "Travel time unavailable"}
                </strong>
                <span className="metro-fare">
                  <Ticket size={19} aria-hidden />
                  {fare ? (
                    <>
                      <strong>{fare}</strong> Standard one-way fare
                    </>
                  ) : (
                    "Fare unavailable"
                  )}
                </span>
                <span>
                  {stops} {stops === 1 ? "stop" : "stops"} ·{" "}
                  {legs.length === 1
                    ? "Direct"
                    : legs.length === 2
                      ? "1 change"
                      : legs.length - 1 + " changes"}{" "}
                  · Fewest stops
                </span>
              </div>
              {estimate && (
                <div className="metro-timing">
                  {legs.length > 1 && (
                    <span>
                      {durationLabel(estimate.riding)} on trains ·{" "}
                      {durationLabel(estimate.walking)} to change platforms ·{" "}
                      {durationLabel(estimate.waiting)} estimated connection
                      wait.{" "}
                    </span>
                  )}
                  From first boarding. Excludes the initial wait and live
                  delays.
                </div>
              )}
              <details
                className="metro-directions"
                open
                key={JSON.stringify([a, b])}
              >
                <summary>Step-by-step directions</summary>
                <table aria-label="Metro stations and train changes">
                  <thead>
                    <tr>
                      <th scope="col">Train</th>
                      <th scope="col">Board at</th>
                      <th scope="col">Get off at</th>
                      <th scope="col">Next step</th>
                      {estimate && <th scope="col">Ride time</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {legs.map(({ line, from, to }, i) => {
                      const next = legs[i + 1]?.line;
                      const terminal =
                        line.stops[from < to ? line.stops.length - 1 : 0];
                      return (
                        <tr key={i}>
                          <th scope="row">
                            <i
                              style={{ background: lineColor(line) }}
                              aria-hidden
                            />
                            {line.name}
                            <small>Towards {name(terminal)}</small>
                          </th>
                          <td data-label="Board at">
                            {name(line.stops[from])}
                          </td>
                          <td data-label="Get off at">
                            <strong>{name(line.stops[to])}</strong>
                          </td>
                          <td data-label="Next step">
                            {next ? (
                              <span>
                                Change to{" "}
                                <b>
                                  <i
                                    style={{ background: lineColor(next) }}
                                    aria-hidden
                                  />
                                  {next.name}
                                </b>
                              </span>
                            ) : (
                              "Exit at destination"
                            )}
                          </td>
                          {estimate && (
                            <td data-label="Ride time">
                              {durationLabel(estimate.rides[i])}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </details>
            </>
          )}
        </div>
        {estimate && (
          <MetroPlayback
            key={JSON.stringify([network.version, a, b])}
            map={map}
            estimate={estimate}
            name={name}
            fitTrip={() => {
              explore("");
              fit(legs.flatMap(track));
            }}
          />
        )}
        {children}
      </section>
      <StationGuide
        map={map}
        stations={stations}
        legs={legs}
        stationId={guide || b || a}
        zoomIn={!!guide || !(a && b)}
        choose={(id) => {
          inspect("");
          explore(id);
        }}
        destination={b}
        endHere={(id) => route(a === id ? "" : a, id)}
      />
    </>
  );
}
