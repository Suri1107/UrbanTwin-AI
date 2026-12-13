import { useEffect, useState } from "react";
import { neighbourhoods } from "./cityMapStyle";
import type { EnvironmentData } from "./EnvironmentPanel";
import { bengaluruTime } from "./bengaluruTime";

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
  const [result, setResult] = useState("");
  const [station, setStation] = useState("");
  const [loading, setLoading] = useState(false);
  const [longitude, latitude] = point ?? neighbourhoods[area];
  const active = request > 0;
  useEffect(() => {
    if (!request) return;
    const ctrl = new AbortController();
    setStation("Checking nearby airport observations…");
    fetch(
      "/api/v1/environment/station?" +
        new URLSearchParams({
          latitude: String(latitude),
          longitude: String(longitude),
        }),
      {
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(9000)]),
        cache: "no-store",
      },
    )
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const { observation: s } = await r.json();
        if (!s) throw new Error();
        if (!ctrl.signal.aborted)
          setStation(
            s.station +
              " airport · " +
              s.distance_km +
              " km away · " +
              s.temperature_c +
              " °C observed " +
              bengaluruTime(s.observed_at),
          );
      })
      .catch(() => {
        if (!ctrl.signal.aborted)
          setStation(
            "No airport observation available within the past 90 minutes.",
          );
      });
    return () => ctrl.abort();
  }, [request, latitude, longitude]);
  useEffect(() => {
    if (!active) return;
    const refresh = () => {
      if (document.visibilityState === "visible") setRequest((n) => n + 1);
    };
    const timer = window.setInterval(refresh, 15 * 60 * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active]);
  useEffect(() => {
    if (!request) return;
    const params = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current:
        "temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation",
      timezone: "Asia/Kolkata",
    });
    const controller = new AbortController();
    const cacheKey = "urbantwin.weather.v2." + latitude + "," + longitude;
    async function read() {
      try {
        const response = await fetch(
          "https://api.open-meteo.com/v1/forecast?" + params,
          {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(10000),
            ]),
            cache: "no-store",
          },
        );
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (
          !Number.isFinite(data.current?.temperature_2m) ||
          !Number.isFinite(data.latitude) ||
          !Number.isFinite(data.longitude) ||
          typeof data.current?.time !== "string" ||
          data.current_units?.temperature_2m !== "°C"
        )
          throw new Error();
        const stamp = Date.parse(data.current.time + "+05:30");
        const age = Date.now() - stamp;
        if (!Number.isFinite(age) || age < -5 * 60000 || age > 45 * 60000)
          throw new Error();
        const details = [
          ["relative_humidity_2m", "Humidity", "%"],
          ["wind_speed_10m", "Wind", "km/h"],
          ["precipitation", "Precipitation", "mm"],
        ].flatMap(([k, label, unit]) =>
          Number.isFinite(data.current[k]) && data.current_units[k] === unit
            ? [label + " " + data.current[k] + " " + unit]
            : [],
        );
        const reading =
          data.current.temperature_2m +
          " °C · " +
          data.current.time.replace("T", " ") +
          " IST · modelled · provider grid " +
          data.latitude.toFixed(3) +
          "° N, " +
          data.longitude.toFixed(3) +
          "° E" +
          (details.length ? " · " + details.join(" · ") : "") +
          " · Retrieved " +
          bengaluruTime(new Date().toISOString());
        if (controller.signal.aborted) return;
        setResult(reading);
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ stamp, reading }));
        } catch {
          /* Browser storage is optional. */
        }
      } catch {
        if (controller.signal.aborted) return;
        try {
          const cached = JSON.parse(localStorage.getItem(cacheKey) ?? "null");
          if (
            cached &&
            typeof cached.reading === "string" &&
            Date.now() >= cached.stamp &&
            Date.now() - cached.stamp <= 86400000
          ) {
            setResult(
              "Current update unavailable. Last successful lookup · " +
                cached.reading,
            );
            return;
          }
        } catch {
          /* Try the saved study edition. */
        }
        try {
          const res = await fetch("/api/v1/environment", {
            signal: controller.signal,
          });
          if (!res.ok) throw new Error();
          const data: EnvironmentData = await res.json();
          const match = Object.entries(data.sites).find(
            ([, v]) => v[0] === latitude && v[1] === longitude,
          );
          const cell = match
            ? data.feeds.weather?.locations[match[0]]
            : undefined;
          const now = new Date(data.now).toISOString().slice(0, 16);
          const index =
            cell?.times.reduce(
              (latest, t, i) =>
                t <= now && cell.values.temperature_2m[i] != null ? i : latest,
              -1,
            ) ?? -1;
          if (!cell || index < 0) throw new Error();
          setResult(
            "Current update unavailable. Archive · " +
              cell.values.temperature_2m[index] +
              " °C · " +
              bengaluruTime(cell.times[index] + "Z") +
              " · cached modelled temperature",
          );
        } catch {
          if (!controller.signal.aborted)
            setResult(
              "Weather is unavailable. Check your connection and try again.",
            );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void read();
    return () => controller.abort();
  }, [latitude, longitude, request]);
  return (
    <div className="city-inspector wind-panel">
      {result && <div key={result} className="wind-light" aria-hidden="true" />}
      <small>
        {area} · {latitude.toFixed(4)}° N, {longitude.toFixed(4)}° E
      </small>
      <button
        disabled={loading}
        onClick={() => {
          setLoading(true);
          setResult("");
          setRequest((n) => n + 1);
        }}
      >
        {loading ? "Loading weather…" : "Weather · " + area}
      </button>
      {result && (
        <span role="status">
          {result} · <a href="https://open-meteo.com/">Open-Meteo</a>
        </span>
      )}
      {station && (
        <small>
          {station}{" "}
          <a href="https://aviationweather.gov/data/metar/?ids=VOBG,VOBL">
            NOAA METAR
          </a>
        </small>
      )}
    </div>
  );
}
