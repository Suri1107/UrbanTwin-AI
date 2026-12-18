import { useState, useEffect } from "react";
import type { Map as CityMap } from "maplibre-gl";
import type { EnvironmentData } from "./EnvironmentPanel";
import { bengaluruTime } from "./bengaluruTime";
import { workspaceRequest } from "./workspaceRequest";
const metrics: Record<string, [string, string, string, number, number]> = {
  temperature_2m: ["Temperature", "weather", "°C", 12, 40],
  relative_humidity_2m: ["Humidity", "weather", "%", 0, 100],
  precipitation: ["Hourly rain", "weather", "mm", 0, 10],
  precipitation_probability: ["Precipitation chance", "weather", "%", 0, 100],
  pm2_5: ["PM2.5", "air", "µg/m³", 0, 100],
  us_aqi: ["Air quality", "air", "US AQI", 0, 200],
};
export function CityLayers({ map }: { map: CityMap | null }) {
  const [metric, choose] = useState(""),
    [data, set] = useState<EnvironmentData | null>(),
    [sky, change] = useState("auto"),
    [clock, tick] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const hour = (clock / 3600000 + 5.5) % 24;
  const phase =
    sky === "auto"
      ? hour < 6 || hour >= 19
        ? "night"
        : hour < 7 || hour >= 17
          ? "sunset"
          : "day"
      : sky;
  useEffect(() => {
    if (!map) return;
    map.setLight({
      anchor: "map",
      color:
        phase === "night" ? "#8aa9ff" : phase === "day" ? "#fff9ed" : "#ffb679",
      intensity: phase === "night" ? 0.25 : 0.55,
      position: [
        1.5,
        sky === "auto" ? hour * 15 : 220,
        phase === "day" ? 35 : 75,
      ],
    });
    map.getCanvas().dataset.lighting = phase;
  }, [map, phase, sky, hour]);
  useEffect(() => {
    if (!metric) return;
    const c = new AbortController();
    function load() {
      workspaceRequest("environment", { signal: c.signal })
        .then((r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then((d) => {
          if (!c.signal.aborted) set(d);
        })
        .catch(() => {
          if (!c.signal.aborted) set(null);
        });
    }
    load();
    const timer = setInterval(load, 900000);
    return () => {
      clearInterval(timer);
      c.abort();
    };
  }, [metric]);
  const [label, feed, unit, low, high] = metrics[metric] ?? ["", "", "", 0, 1];
  const cells = data?.feeds[feed]?.locations;
  const stamp =
    cells && data
      ? Object.values(cells)
          .flatMap((c) =>
            c.times.filter(
              (t, i) =>
                Date.parse(t + "Z") <= Date.parse(data.now) &&
                c.values[metric]?.[i] != null,
            ),
          )
          .sort()
          .at(-1)
      : undefined;
  const sites = Object.entries(data?.sites ?? {}).flatMap(
    ([name, [lat, lon]]) => {
      const cell = cells?.[name];
      const value =
        stamp && cell ? cell.values[metric]?.[cell.times.indexOf(stamp)] : null;
      return value == null ? [] : [{ name, value, lat, lon }];
    },
  );
  const features = JSON.stringify(
    sites.map(({ value, lat, lon }) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: {
        weight: Math.max(0.05, Math.min(1, (value - low) / (high - low))),
      },
    })),
  );
  useEffect(() => {
    if (!map || !metric || features === "[]") return;
    const id = "weather-heat";
    map.addSource(id, {
      type: "geojson",
      data: { type: "FeatureCollection", features: JSON.parse(features) },
    });
    map.addLayer({
      id,
      type: "heatmap",
      source: id,
      paint: {
        "heatmap-weight": ["get", "weight"],
        "heatmap-intensity": 2.5,
        "heatmap-opacity": 0.83,
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 9, 35, 13, 95],
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          "rgba(52,120,245,0)",
          0.12,
          "#3ab5ff",
          0.35,
          "#44ebbe",
          0.65,
          "#ffdc60",
          1,
          "#fc445c",
        ],
      },
    });
    return () => {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, metric, features]);
  return (
    <div className="city-layers">
      <label>
        3D lighting{" "}
        <select value={sky} onChange={(e) => change(e.target.value)}>
          <option value="auto">Bengaluru time · {phase}</option>
          <option value="day">Day</option>
          <option value="sunset">Golden hour</option>
          <option value="night">Night</option>
        </select>
      </label>
      <label>
        City heatmap{" "}
        <select value={metric} onChange={(e) => choose(e.target.value)}>
          <option value="">Off</option>
          {Object.entries(metrics).map(([key, [name]]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {metric && (
        <div role="status">
          {stamp ? (
            <>
              <p>
                {label} · Saved model · {bengaluruTime(stamp + "Z")} ·{" "}
                {sites.length} sites. Shading fades away from each site.
                Unshaded areas have no reading.
              </p>
              <small>
                {low} {unit} <i className="heat-key" /> {high}+ {unit}
              </small>
              <div>
                {sites.map((s) => (
                  <button
                    key={s.name}
                    onClick={() =>
                      map?.flyTo({ center: [s.lon, s.lat], zoom: 12 })
                    }
                  >
                    {s.name} · {s.value} {unit}
                  </button>
                ))}
              </div>
            </>
          ) : data === undefined ? (
            "Loading model…"
          ) : (
            "No saved values for this layer."
          )}
        </div>
      )}
    </div>
  );
}
