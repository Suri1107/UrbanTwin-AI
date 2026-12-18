import { useEffect, useState } from "react";
import { LngLatBounds, type Map as CityMap, Marker } from "maplibre-gl";
import {
  Car,
  Footprints,
  Navigation,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { workspaceRequest } from "./workspaceRequest";
import { useGps } from "./Gps";
import type { Station, Venue } from "./stationPlaces";
type Point = Station["point"];
type Mode = "walking" | "vehicle";
type Route = {
  points: Point[];
  minutes: number;
  metres: number;
  gaps: number[];
  steps: { instruction: string; point: Point; metres: number }[];
};
type Routes = Record<Mode, Route | null>;
const distance = (m: number) =>
  m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(2) + " km";
export function LastMile({
  map,
  station,
  place,
}: {
  map: CityMap | null;
  station: Station;
  place: Venue;
}) {
  const [routes, set] = useState<Routes | null>(),
    [mode, change] = useState<Mode>("walking"),
    [step, go] = useState(-1),
    [retry, reload] = useState(0);
  const route = routes?.[mode];
  const current = route?.steps[step];
  const [fix, setFix] = useState<Point | null>(null);
  const [spoken, read] = useState(false);
  const gps = useGps(
    map,
    route,
    (p) => {
      if (!p && !fix) return;
      set(undefined);
      setFix(p);
      go(-1);
    },
    go,
  );
  useEffect(() => {
    if (!spoken || !current || !window.speechSynthesis) return;
    const speech = new SpeechSynthesisUtterance(
      current.instruction + " for " + Math.round(current.metres) + " metres",
    );
    speech.lang = "en-IN";
    speechSynthesis.speak(speech);
    return () => speechSynthesis.cancel();
  }, [spoken, current]);
  const colour = mode === "walking" ? "#ffdc65" : "#59e2ff";
  useEffect(() => {
    const ctrl = new AbortController();
    workspaceRequest("users/station-route", {
      method: "POST",
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]),
      body: JSON.stringify({ start: fix ?? station.point, end: place.point }),
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data: Routes) => {
        if (!ctrl.signal.aborted) {
          set(data);
          if (!fix)
            change((m) => (data[m] ? m : data.walking ? "walking" : "vehicle"));
          if (fix) go(0);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) set(null);
      });
    return () => ctrl.abort();
  }, [station, place, retry, fix]);
  useEffect(() => {
    if (!map || !route) return;
    const id = "station-trip";
    const bounds = new LngLatBounds(fix ?? station.point, fix ?? station.point);
    bounds.extend(place.point);
    for (const pt of route.points) bounds.extend(pt);
    map.addSource(id, {
      type: "geojson",
      data: {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: route.points },
      },
    });
    for (const outer of [true, false]) {
      map.addLayer({
        id: outer ? id + "-border" : id,
        type: "line",
        source: id,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": outer ? "#270f27" : colour,
          "line-width": outer ? 9 : 5,
          ...(!outer && mode === "walking"
            ? { "line-dasharray": [1, 1.6] }
            : {}),
        },
      });
    }
    map.fitBounds(bounds, { padding: 65, maxZoom: 17, duration: 0 });
    return () => {
      if (!map.getStyle()) return;
      for (const key of [id, id + "-border"])
        if (map.getLayer(key)) map.removeLayer(key);
      if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, route, station, place, mode, colour, fix]);
  useEffect(() => {
    if (!map || !current) return;
    const marker = new Marker({ color: "#e03853" })
      .setLngLat(current.point)
      .addTo(map);
    map.easeTo({ center: current.point, zoom: 17, duration: 300 });
    return () => {
      marker.remove();
    };
  }, [current, map]);
  const dest = place.point[1] + "," + place.point[0];
  const origin = station.point[1] + "," + station.point[0];
  const external =
    "https://www.google.com/maps/dir/?api=1&origin=" +
    origin +
    "&destination=" +
    dest +
    "&travelmode=";
  return (
    <div className="last-mile">
      <small>
        GPS sends your starting position to UrbanTwin for routing. Check
        crossings and entrances independently.
      </small>
      <button aria-pressed={gps.enabled} onClick={gps.toggle}>
        {gps.enabled ? "Stop GPS" : "Navigate with GPS"}
      </button>
      <div role="status">{gps.message}</div>
      {"speechSynthesis" in window && (
        <button aria-pressed={spoken} onClick={() => read(!spoken)}>
          {spoken ? "Mute directions" : "Speak directions"}
        </button>
      )}
      {routes === undefined ? (
        <p role="status">Finding walking and vehicle routes…</p>
      ) : (
        <>
          <div className="trip-options">
            {(["walking", "vehicle"] as const).map((k) => {
              const r = routes?.[k];
              return (
                <button
                  key={k}
                  disabled={!r}
                  aria-pressed={!!r && mode === k}
                  onClick={() => {
                    go(-1);
                    change(k);
                  }}
                >
                  {k === "walking" ? (
                    <>
                      <Footprints size={16} /> Walking
                    </>
                  ) : (
                    <>
                      <Car size={16} /> Vehicle
                    </>
                  )}
                  {r ? (
                    <>
                      <b>{r.minutes} min</b>
                      {distance(r.metres)}
                    </>
                  ) : (
                    " · Unavailable"
                  )}
                </button>
              );
            })}
          </div>
          {route ? (
            <>
              <small>
                Estimated on mapped streets ·{" "}
                {mode === "walking"
                  ? "4.5 km/h"
                  : "modelled speed, no live traffic"}
                . Check crossings and access.
              </small>
              {route.gaps.some((g) => g > 0) && (
                <small>
                  Outside route · {route.gaps[0]} m from start, {route.gaps[1]}{" "}
                  m to destination. Time excludes these gaps.
                </small>
              )}
              {!current ? (
                <button className="begin-trip" onClick={() => go(0)}>
                  <Navigation size={16} /> Start
                </button>
              ) : (
                <>
                  <div className="trip-step" aria-live="polite">
                    <small>
                      Step {step + 1} of {route.steps.length}
                    </small>
                    <strong>
                      {current.instruction} · {distance(current.metres)}
                    </strong>
                    {step === route.steps.length - 1 && (
                      <p>End of mapped route near {place.name}.</p>
                    )}
                  </div>
                  <div className="trip-options">
                    <button disabled={!step} onClick={() => go(step - 1)}>
                      <ChevronLeft size={15} /> Back
                    </button>
                    <button
                      onClick={() => {
                        if (step + 1 < route.steps.length) go(step + 1);
                        else {
                          go(-1);
                          if (map) {
                            const bounds = new LngLatBounds();
                            route.points.forEach((p) => bounds.extend(p));
                            map.fitBounds(bounds, { padding: 64, maxZoom: 17 });
                          }
                        }
                      }}
                    >
                      {step + 1 === route.steps.length ? "Finish" : "Next"}
                      <ChevronRight size={15} />
                    </button>
                  </div>
                </>
              )}
              <details>
                <summary>All directions · {route.steps.length}</summary>
                <ol>
                  {route.steps.map((s, i) => (
                    <li key={i}>
                      <button onClick={() => go(i)}>
                        {s.instruction} · {distance(s.metres)}
                      </button>
                    </li>
                  ))}
                </ol>
              </details>
            </>
          ) : (
            <p>
              No local street route available. Try external directions.{" "}
              <button
                onClick={() => {
                  set(undefined);
                  reload(retry + 1);
                }}
              >
                Retry
              </button>
            </p>
          )}
        </>
      )}
      <a href={external + "driving"} target="_blank" rel="noreferrer">
        Vehicle directions in Google Maps ↗
      </a>
    </div>
  );
}
