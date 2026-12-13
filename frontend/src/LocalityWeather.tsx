import { useEffect, useState } from "react";
import { cityBounds, neighbourhoods } from "./cityMapStyle";
import { NeighbourhoodWeather } from "./NeighbourhoodWeather";
export type Place = { name: string; point: [number, number] };
const shortcuts = Object.entries(neighbourhoods).map(([name, point]) => ({
  name,
  point,
}));
export function LocalityWeather({
  choice,
  choose,
}: {
  choice: Place;
  choose: (place: Place) => void;
}) {
  const [places, setPlaces] = useState<Place[]>(shortcuts),
    [query, setQuery] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/v1/city/tiles/places", { signal: ctrl.signal })
      .then(async (r) => {
        if (r.ok) {
          const list: Place[] = await r.json();
          if (!ctrl.signal.aborted)
            setPlaces([
              ...shortcuts,
              ...list.filter(
                (p) => neighbourhoods[p.name]?.join() !== p.point.join(),
              ),
            ]);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  const q = query.trim().toLowerCase();
  const matches = places
    .filter((p) => p.name.toLowerCase().includes(q))
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase() === q) -
          Number(a.name.toLowerCase() === q) ||
        Number(b.name.toLowerCase().startsWith(q)) -
          Number(a.name.toLowerCase().startsWith(q)),
    )
    .slice(0, 30);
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
    <section className="traffic-card locality-weather">
      <div className="eyebrow">Bengaluru · Locality weather</div>
      <div className="weather-choice">
        <label className="scope-control">
          Neighbourhood
          <select
            aria-label="Neighbourhood"
            value={
              neighbourhoods[choice.name]?.join() === choice.point.join()
                ? choice.name
                : ""
            }
            onChange={(e) =>
              select({
                name: e.target.value,
                point: neighbourhoods[e.target.value],
              })
            }
          >
            {neighbourhoods[choice.name]?.join() !== choice.point.join() && (
              <option value="" disabled>
                {choice.name}
              </option>
            )}
            {shortcuts.map((p) => (
              <option key={p.name}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className="scope-control">
          Find a locality or enter latitude, longitude
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (e.key !== "Enter" || !q) return;
              if (valid) select({ name: "Selected point", point: [lon, lat] });
              else if (!coords && matches.length) select(matches[0]);
            }}
            placeholder="e.g. Marathahalli or 12.96, 77.70"
          />
        </label>
      </div>
      {query.trim() && (
        <div className="forecast-alerts weather-search-results">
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
