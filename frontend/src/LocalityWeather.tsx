import { useEffect, useState } from "react";
import { cityBounds, neighbourhoods } from "./cityMapStyle";
import { NeighbourhoodWeather } from "./NeighbourhoodWeather";
type Place = { name: string; point: [number, number] };
const shortcuts = Object.entries(neighbourhoods).map(([name, point]) => ({
  name,
  point,
}));
export function LocalityWeather() {
  const [places, setPlaces] = useState<Place[]>(shortcuts),
    [query, setQuery] = useState(""),
    [choice, choose] = useState<Place>(
      shortcuts.find((p) => p.name === "City centre")!,
    );
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/v1/city/tiles/places", { signal: ctrl.signal })
      .then(async (r) => {
        if (r.ok) {
          const list: Place[] = await r.json();
          if (!ctrl.signal.aborted) setPlaces([...shortcuts, ...list]);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  const matches = places
    .filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 12);
  const coords = /^\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*$/.exec(query);
  const lat = Number(coords?.[1]),
    lon = Number(coords?.[2]);
  const valid =
    coords &&
    lon >= cityBounds[0] &&
    lon <= cityBounds[2] &&
    lat >= cityBounds[1] &&
    lat <= cityBounds[3];
  function select(p: Place) {
    choose(p);
    setQuery("");
  }
  return (
    <section className="traffic-card">
      <div className="eyebrow">Current weather · Bengaluru metro</div>
      <h2>Locality weather</h2>
      <label className="scope-control">
        Find a locality or enter latitude, longitude
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. Marathahalli or 12.96, 77.70"
        />
      </label>
      {query.trim() && (
        <div className="forecast-alerts">
          {coords ? (
            valid ? (
              <button
                onClick={() =>
                  select({ name: "Selected point", point: [lon, lat] })
                }
              >
                Use {lat}, {lon}
              </button>
            ) : (
              <p>Enter a point inside the Bengaluru map.</p>
            )
          ) : matches.length ? (
            matches.map((p) => (
              <button key={p.name + p.point.join()} onClick={() => select(p)}>
                {p.name} · {p.point[1]}, {p.point[0]}
              </button>
            ))
          ) : (
            <p>
              No matching name. Pick the location on the map or enter its
              coordinates.
            </p>
          )}
        </div>
      )}
      <NeighbourhoodWeather
        key={choice.point.join()}
        area={choice.name}
        point={choice.point}
        automatic
      />
      <a href="/workspace?view=map">Choose a weather point on the city map ↗</a>{" "}
      ·{" "}
      <a href="https://www.openstreetmap.org/copyright">
        Locality names © OpenStreetMap contributors
      </a>
    </section>
  );
}
