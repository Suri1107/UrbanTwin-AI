import { useEffect, useState } from "react";
import {
  CloudDrizzle,
  Droplets,
  Thermometer,
  Wind,
  RefreshCw,
} from "lucide-react";
import { neighbourhoods } from "./cityMapStyle";
import type { EnvironmentData } from "./EnvironmentPanel";
import { bengaluruTime } from "./bengaluruTime";
import { workspaceRequest } from "./workspaceRequest";
import "./currentWeather.css";

type Conditions = {
  time: string;
  checked_at: string;
  provider: "Open-Meteo" | "Google Weather" | "WeatherAPI.com";
  weatherapi_unavailable?: boolean;
  location_km?: number;
  chance_start?: string;
  temperature: number | null;
  humidity: number | null;
  chance: number | null;
  speed: number | null;
  direction: number | null;
  grid?: [number, number];
  grid_km?: number;
  google_unavailable?: boolean;
  chance_end?: string;
  humidity_at?: string;
  archive_id?: number;
};
type Reading = { mode: "current" | "cached" | "archive"; data: Conditions };
const METEO_CURRENT = "https://api.open-meteo.com/v1/forecast";

async function directOpenMeteo(
  latitude: number,
  longitude: number,
  signal: AbortSignal,
): Promise<Conditions> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current:
      "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation,precipitation_probability",
    hourly: "relative_humidity_2m,precipitation_probability,precipitation",
    past_hours: "2",
    forecast_hours: "2",
    timezone: "GMT",
    timeformat: "unixtime",
    temperature_unit: "celsius",
    wind_speed_unit: "kmh",
    precipitation_unit: "mm",
  });
  const response = await fetch(`${METEO_CURRENT}?${params}`, {
    signal,
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw Error("Open-Meteo current request failed");
  const doc = await response.json();
  const now = Date.now();
  const stamp = Number(doc?.current?.time) * 1000;
  const age = now - stamp;
  if (
    !Number.isFinite(stamp) ||
    age < -5 * 60_000 ||
    age > 30 * 60_000 ||
    Math.abs(Number(doc?.latitude) - latitude) > 0.3 ||
    Math.abs(Number(doc?.longitude) - longitude) > 0.3 ||
    doc?.current_units?.temperature_2m !== "°C" ||
    doc?.current_units?.wind_speed_10m !== "km/h"
  ) {
    throw Error("Open-Meteo returned stale or mismatched conditions");
  }
  const current = doc.current;
  const hourly = doc.hourly ?? {};
  const times: number[] = hourly.time ?? [];
  const hour = Math.floor(Number(current.time) / 3600) * 3600;
  const index = times.indexOf(hour);
  const hourlyValue = (key: string, expectedUnit: string) =>
    index >= 0 && doc?.hourly_units?.[key] === expectedUnit
      ? (hourly[key]?.[index] ?? null)
      : null;
  const humidity =
    current.relative_humidity_2m ?? hourlyValue("relative_humidity_2m", "%");
  const chance =
    current.precipitation_probability ??
    hourlyValue("precipitation_probability", "%");
  const numberOrNull = (value: unknown, low: number, high: number) =>
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= low &&
    value <= high
      ? value
      : null;
  const grid: [number, number] = [Number(doc.longitude), Number(doc.latitude)];
  const gridKm =
    Math.round(
      Math.hypot(
        (longitude - grid[0]) * 108.45,
        (latitude - grid[1]) * 110.64,
      ) * 10,
    ) / 10;
  if (gridKm > 25)
    throw Error("Open-Meteo grid is too far from the selected area");
  return {
    provider: "Open-Meteo",
    time: new Date(stamp).toISOString(),
    checked_at: new Date(now).toISOString(),
    temperature: numberOrNull(current.temperature_2m, -90, 65),
    humidity: numberOrNull(humidity, 0, 100),
    speed: numberOrNull(current.wind_speed_10m, 0, 500),
    direction: numberOrNull(current.wind_direction_10m, 0, 360),
    chance: numberOrNull(chance, 0, 100),
    grid,
    grid_km: gridKm,
    humidity_at:
      current.relative_humidity_2m == null && index >= 0
        ? new Date(hour * 1000).toISOString()
        : undefined,
    chance_end:
      current.precipitation_probability == null && index >= 0
        ? new Date((hour + 3600) * 1000).toISOString()
        : undefined,
  };
}

const fields = [
  ["temperature", "Temperature", "°C", Thermometer],
  ["humidity", "Humidity", "%", Droplets],
  ["speed", "Wind speed", "km/h", Wind],
  ["chance", "Precipitation chance", "%", CloudDrizzle],
] as const;

async function savedSample(
  area: string,
  latitude: number,
  longitude: number,
  signal: AbortSignal,
): Promise<Reading> {
  const res = await workspaceRequest("environment", { signal });
  if (!res.ok) throw Error();
  const data: EnvironmentData = await res.json();
  const feed = data.feeds.weather;
  const label = Object.keys(data.sites).find((name) => {
    const [lat, lon] = data.sites[name];
    return (
      (lat === latitude && lon === longitude) ||
      (area === name &&
        neighbourhoods[name]?.[0] === longitude &&
        neighbourhoods[name]?.[1] === latitude)
    );
  });
  const cell = label && feed?.locations[label];
  if (!cell) throw Error();
  const cutoff = Date.parse(data.now);
  const idx = cell.times.reduce(
    (last, t, i) =>
      Date.parse(t + "Z") <= cutoff && cell.values.temperature_2m?.[i] != null
        ? i
        : last,
    -1,
  );
  if (idx < 0) throw Error();
  const val = (key: string) => cell.values[key]?.[idx] ?? null;
  return {
    mode: "archive",
    data: {
      time: cell.times[idx] + "Z",
      checked_at: feed.fetched_at,
      archive_id: feed.id,
      provider: "Open-Meteo",
      temperature: val("temperature_2m"),
      humidity: val("relative_humidity_2m"),
      speed: val("wind_speed_10m"),
      chance: val("precipitation_probability"),
      direction: val("wind_direction_10m"),
      grid: [cell.grid[1], cell.grid[0]],
      grid_km:
        Math.round(
          Math.hypot(
            (longitude - cell.grid[1]) * 108.45,
            (latitude - cell.grid[0]) * 110.64,
          ) * 10,
        ) / 10,
    },
  };
}
export function NeighbourhoodWeather({
  area,
  point,
  automatic = false,
}: {
  area: string;
  point?: [number, number];
  automatic?: boolean;
}) {
  const [request, setRequest] = useState(automatic ? 1 : 0);
  const [result, setResult] = useState<Reading | null>(null);
  const [station, setStation] = useState("");
  const [loading, setLoading] = useState(automatic);
  const [longitude, latitude] = point ?? neighbourhoods[area];
  const active = request > 0;
  useEffect(() => {
    if (!active || loading) return;
    // Base the remaining lifetime on server timestamps, independent of the browser clock.
    const age =
      result?.mode === "current"
        ? Date.parse(result.data.checked_at) - Date.parse(result.data.time)
        : 0;
    // Align with the model clock instead of waiting 15 minutes from page load.
    const model =
      result?.mode === "current" && result.data.provider === "Open-Meteo";
    const next = model
      ? Math.max(60000, 15 * 60000 + 30000 - age)
      : result?.mode === "current"
        ? 15 * 60000
        : 60000;
    const delay = Math.max(1000, Math.min(next, 30 * 60000 - age));
    const refresh = () => {
      if (document.visibilityState === "visible") setRequest((n) => n + 1);
    };
    const timer = window.setTimeout(refresh, delay);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active, loading, result]);
  useEffect(() => {
    if (!request) return;
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    setLoading(true);
    setResult(null);
    setStation("Checking nearby airport observations…");
    const key = "urbantwin.weather.v3." + latitude + "," + longitude;
    async function read() {
      try {
        const res = await workspaceRequest("environment/current", {
          method: "POST",
          body: JSON.stringify({ latitude, longitude }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(12500)]),
        });
        if (!res.ok) throw Error();
        const data: Conditions = await res.json();
        if (signal.aborted) return;
        setResult({ mode: "current", data });
        if (data.provider === "Open-Meteo") {
          try {
            localStorage.setItem(key, JSON.stringify(data));
          } catch {
            /* Optional offline storage. */
          }
        }
      } catch {
        if (signal.aborted) return;
        try {
          const data = await directOpenMeteo(
            latitude,
            longitude,
            AbortSignal.any([signal, AbortSignal.timeout(9000)]),
          );
          if (signal.aborted) return;
          setResult({ mode: "current", data });
          try {
            localStorage.setItem(key, JSON.stringify(data));
          } catch {
            /* Optional offline storage. */
          }
          return;
        } catch {
          if (signal.aborted) return;
        }
        try {
          const data = JSON.parse(
            localStorage.getItem(key) ?? "null",
          ) as Conditions | null;
          if (
            data?.provider === "Open-Meteo" &&
            Number.isFinite(data.temperature)
          ) {
            const age = Date.now() - Date.parse(data.time);
            if (age >= 0 && age < 86400000) {
              setResult({ mode: "cached", data });
              return;
            }
          }
        } catch {
          /* Use the archived study if storage is unavailable. */
        }
        try {
          const saved = await savedSample(
            area,
            latitude,
            longitude,
            AbortSignal.any([signal, AbortSignal.timeout(6000)]),
          );
          if (!signal.aborted) setResult(saved);
        } catch {
          if (!signal.aborted) setResult(null);
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void read();
    fetch(
      "/api/v1/environment/station?" +
        new URLSearchParams({
          latitude: String(latitude),
          longitude: String(longitude),
        }),
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
        cache: "no-store",
      },
    )
      .then(async (r) => {
        if (!r.ok) throw Error();
        const { observation: s } = await r.json();
        if (!s) throw Error();
        if (!signal.aborted)
          setStation(
            s.station +
              " airport · " +
              s.distance_km +
              " km away · " +
              s.temperature_c +
              " °C" +
              (Number.isFinite(s.wind_kmh)
                ? " · wind " + s.wind_kmh + " km/h"
                : "") +
              " observed " +
              bengaluruTime(s.observed_at),
          );
      })
      .catch(() => {
        if (!signal.aborted)
          setStation(
            "No airport observation available within the past 90 minutes.",
          );
      });
    return () => ctrl.abort();
  }, [area, latitude, longitude, request]);
  const s = result?.data;
  const current = result?.mode === "current";
  const query =
    area === "Selected point"
      ? latitude + ", " + longitude
      : area + ", Bengaluru, Karnataka";
  return (
    <section
      className="weather-now wind-panel"
      aria-label={"Weather for " + area}
    >
      {s && (
        <div
          className="wind-light"
          aria-hidden="true"
          key={s.checked_at}
          style={{
            animationDirection:
              (s.direction ?? 270) < 180 ? "reverse" : "normal",
          }}
        />
      )}
      <div className="weather-heading">
        <div>
          <h2>{area}</h2>
          <small>
            {latitude.toFixed(4)}° N, {longitude.toFixed(4)}° E
          </small>
        </div>
        <button disabled={loading} onClick={() => setRequest((n) => n + 1)}>
          <RefreshCw size={16} />
          {loading
            ? "Checking…"
            : automatic
              ? "Refresh weather"
              : "Weather · " + area}
        </button>
      </div>
      <div role="status" aria-live="polite">
        {loading && <p>Checking current conditions for this point…</p>}
        {!loading && active && !s && (
          <p>
            Current weather unavailable. No saved sample for this point. Try
            refreshing.
          </p>
        )}
        {s && (
          <>
            <div className="weather-stamp">
              <b className={current ? "fresh" : "saved"}>
                {current
                  ? "Current conditions"
                  : result.mode === "archive"
                    ? "Current update unavailable. Archived hourly model"
                    : "Current update unavailable. Last successful lookup"}
              </b>
              <span>{bengaluruTime(s.time)}</span>
              <span>
                {s.provider}
                {s.provider === "Open-Meteo" ? " · model estimate" : ""}
              </span>
            </div>
            {s.weatherapi_unavailable && current && (
              <p>WeatherAPI.com unavailable. Showing Open-Meteo estimates.</p>
            )}
            {s.google_unavailable && current && (
              <p>Google Weather unavailable. Showing Open-Meteo estimates.</p>
            )}
            {current && s.provider === "Open-Meteo" && (
              <small>
                Local model estimate. Nearby areas can share a grid point.
                Google may use a different source or update time.
              </small>
            )}
            <div className="env-stats weather-metrics">
              {fields.map(([k, label, unit, Icon]) => (
                <div key={k} data-metric={k}>
                  <Icon size={20} aria-hidden="true" />
                  <span>
                    {k === "chance" && s.provider === "WeatherAPI.com"
                      ? "Chance of rain"
                      : label}
                  </span>
                  <strong>{s[k] == null ? "—" : s[k] + " " + unit}</strong>
                  <small>
                    {s[k] == null
                      ? "Unavailable"
                      : k === "humidity" && s.humidity_at
                        ? bengaluruTime(s.humidity_at)
                        : k === "chance"
                          ? s.chance_start
                            ? "Hour starting " + bengaluruTime(s.chance_start)
                            : s.chance_end
                              ? "Hour ending " + bengaluruTime(s.chance_end)
                              : current
                                ? "At sample time"
                                : "At saved time"
                          : k === "speed" && s.direction != null
                            ? "From " + s.direction + "°"
                            : ""}
                  </small>
                </div>
              ))}
            </div>
            <div className="weather-meta">
              <span>
                {s.provider === "WeatherAPI.com" ? (
                  <a href="https://www.weatherapi.com/">
                    Powered by WeatherAPI.com
                  </a>
                ) : s.provider === "Google Weather" ? (
                  "Google Maps · Source: Includes weather data from Google."
                ) : (
                  <a href="https://open-meteo.com/">Open-Meteo</a>
                )}
                {s.location_km != null &&
                  " · Provider location " +
                    s.location_km +
                    " km from selection"}
                {s.grid &&
                  " · Model grid " +
                    s.grid[1].toFixed(3) +
                    "° N, " +
                    s.grid[0].toFixed(3) +
                    "° E"}
                {s.grid_km != null && " · " + s.grid_km + " km from selection"}
              </span>
              <span>
                {result.mode === "archive" ? "Downloaded " : "Checked "}
                {bengaluruTime(s.checked_at)}
                {s.archive_id != null && (
                  <>
                    {" "}
                    ·{" "}
                    <a href={"/api/v1/environment/downloads/" + s.archive_id}>
                      Original download
                    </a>
                  </>
                )}
              </span>
            </div>
          </>
        )}
      </div>
      {active && (
        <div className="weather-reference">
          <span>
            {station}{" "}
            <a href="https://aviationweather.gov/data/metar/?ids=VOBG,VOBL">
              NOAA METAR
            </a>
          </span>
          <a
            target="_blank"
            rel="noreferrer"
            href={
              "https://www.google.com/search?q=" +
              encodeURIComponent("weather " + query)
            }
          >
            Compare on Google ↗
          </a>
        </div>
      )}
    </section>
  );
}
