import { useEffect, useState } from "react";
import { cityBounds, neighbourhoods } from "./cityMapStyle";
import { NeighbourhoodWeather } from "./NeighbourhoodWeather";
import { Waves } from "lucide-react";
import { bengaluruTime } from "./bengaluruTime";
import { workspaceRequest } from "./workspaceRequest";
export type Place = { name: string; point: [number, number] };
const shortcuts = Object.entries(neighbourhoods).map(([name, point]) => ({
  name,
  point,
}));
type Vulnerability = {
  source: string;
  retrieved_at: string;
  sites: { name: string; severity: string; gap_m: number; radius: number }[];
};

function FloodCheck({ place }: { place: Place }) {
  const [layer, setLayer] = useState<Vulnerability | null>();
  const [attempt, retry] = useState(0);
  const [longitude, latitude] = place.point;
  useEffect(() => {
    const controller = new AbortController();
    setLayer(undefined);
    workspaceRequest("environment/vulnerability", {
      method: "POST",
      body: JSON.stringify({ latitude, longitude }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data: Vulnerability = await response.json();
        if (!controller.signal.aborted) setLayer(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLayer(null);
      });
    return () => controller.abort();
  }, [latitude, longitude, attempt]);
  return (
    <section
      className="point-flood"
      aria-label="Mapped flood vulnerability"
      aria-live="polite"
    >
      <h3>
        <Waves size={21} aria-hidden="true" />
        Flood vulnerability · {place.name}
      </h3>
      {layer === undefined ? (
        <p>Checking the selected point…</p>
      ) : layer === null ? (
        <p>
          Map unavailable. Vulnerability is unknown.{" "}
          <button onClick={() => retry((n) => n + 1)}>Retry map check</button>
        </p>
      ) : (
        <>
          {layer.sites.length ? (
            <ul>
              {layer.sites.map((site, i) => (
                <li key={i}>
                  <strong>{site.name}</strong> · {site.severity} vulnerability ·{" "}
                  {site.gap_m} m from centre · {site.radius} m radius
                </li>
              ))}
            </ul>
          ) : (
            <p>No mapped zone covers this point. Coverage is incomplete.</p>
          )}
          <small>
            Historical map only. Current flooding is unverified.{" "}
            <a href={layer.source} target="_blank" rel="noreferrer">
              ArcGIS source ↗
            </a>{" "}
            · Downloaded {bengaluruTime(layer.retrieved_at)}
          </small>
        </>
      )}
    </section>
  );
}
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
      <FloodCheck key={"flood-" + choice.point.join()} place={choice} />
      <a href="/workspace?view=map">
        Choose a weather point on the city map ↗
      </a>{" "}
      ·{" "}
      <a href="https://www.openstreetmap.org/copyright">
        Locality names © OpenStreetMap contributors
      </a>
    </section>
  );
}
