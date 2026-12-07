import { useEffect, useState } from "react";
import { neighbourhoods } from "./cityMapStyle";

export function NeighbourhoodWeather({ area }: { area: string }) {
  const [request, setRequest] = useState(0);
  const [result, setResult] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!request) return;
    const [longitude, latitude] = neighbourhoods[area];
    const params = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current: "temperature_2m",
      timezone: "Asia/Kolkata",
    });
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(
          "https://api.open-meteo.com/v1/forecast?" + params,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (
          !Number.isFinite(data.current?.temperature_2m) ||
          typeof data.current?.time !== "string" ||
          data.current_units?.temperature_2m !== "°C"
        )
          throw new Error();
        setResult(
          data.current.temperature_2m +
            " °C · " +
            data.current.time.replace("T", " ") +
            " IST · modelled temperature",
        );
      } catch {
        if (!controller.signal.aborted)
          setResult(
            "Weather is unavailable. Check your connection and try again.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void read();
    return () => controller.abort();
  }, [area, request]);
  return (
    <div className="city-inspector">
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
    </div>
  );
}
