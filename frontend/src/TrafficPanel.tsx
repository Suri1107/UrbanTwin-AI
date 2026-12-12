import { useState } from "react";
import { SeriesChart } from "./SeriesChart";

type XY = [number, number];
type Road = {
  id: string;
  name: string;
  sector: string;
  from_node: string;
  to_node: string;
  geometry: { coordinates: XY[] };
  free_speed_kmh: number;
  capacity_vehicles_hour: number;
};
export type TrafficNetwork = {
  version: string;
  seed: number;
  first_day: string;
  last_day: string;
  roads: Road[];
};
type Metrics = { volume: number; speed: number; congestion: number };
type Reading = Metrics & { road_id: string; hour: number };
export type TrafficHistory = {
  road: string;
  day: string;
  hours: Reading[];
  trend: (Metrics & { day: string; hours: number })[];
};
const metrics = {
  speed: { name: "Speed", unit: "km/h" },
  volume: { name: "Demand", unit: "vehicles/h" },
  congestion: { name: "Speed loss", unit: "%" },
};
const bands = [
  { name: "Light", min: 0, colour: "#62d3b1" },
  { name: "Moderate", min: 20, colour: "#f3cc71" },
  { name: "Heavy", min: 40, colour: "#fa9569" },
  { name: "Severe", min: 60, colour: "#ef6391" },
];
const congestionBand = (loss: number) =>
  bands
    .slice()
    .reverse()
    .find((b) => loss >= b.min) ?? bands[0];
const clock = (hour: number) => String(hour).padStart(2, "0") + ":00";
const mean = (rows: Metrics[], key: keyof Metrics) =>
  rows.length ? rows.reduce((s, r) => s + r[key], 0) / rows.length : null;
const fmt = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const peak = (h: number) => (h >= 8 && h < 11) || (h >= 17 && h < 20);

export function CorridorMap({
  roads,
  selected,
  atHour,
  onRoad,
}: {
  roads: Road[];
  selected: string;
  atHour: Pick<Reading, "road_id" | "congestion">[];
  onRoad: (id: string) => void;
}) {
  const counts = new Map(atHour.map((r) => [r.road_id, r]));
  const nodes = new Map<string, XY>();
  const projected = ([lon, lat]: XY) => [
    (lon - 77.46) * 1360 + 22,
    (13.12 - lat) * 1160 + 12,
  ];
  for (const r of roads) {
    nodes.set(r.from_node, r.geometry.coordinates[0]);
    nodes.set(r.to_node, r.geometry.coordinates.at(-1)!);
  }
  return (
    <div className="traffic-map">
      <svg
        viewBox="0 0 445 367"
        aria-label="Bengaluru schematic congestion map"
        role="group"
      >
        <defs>
          <pattern
            id="traffic-grid"
            width="23"
            height="23"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1" cy="1" r="1" fill="#855b6d" />
          </pattern>
        </defs>
        <rect width="445" height="367" fill="url(#traffic-grid)" />
        {roads.map((r) => {
          const points = r.geometry.coordinates
            .map((p) => projected(p).join(","))
            .join(" ");
          const reading = counts.get(r.id);
          const color = reading
            ? congestionBand(reading.congestion).colour
            : "#907e88";
          return (
            <g
              role="button"
              tabIndex={0}
              key={r.id}
              aria-label={r.name}
              aria-pressed={selected === r.id}
              onClick={() => onRoad(r.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onRoad(r.id);
                }
              }}
            >
              <title>
                {r.name} · {fmt(reading?.congestion ?? null)}% speed loss
              </title>
              <polyline
                points={points}
                stroke={selected === r.id ? "#fff0d6" : "#31202e"}
                strokeWidth={selected === r.id ? 10 : 8}
                fill="none"
              />
              <polyline
                points={points}
                stroke={color}
                strokeWidth="5"
                fill="none"
              />
              <polyline
                points={points}
                stroke="transparent"
                strokeWidth="18"
                fill="none"
              />
            </g>
          );
        })}
        {Array.from(nodes, ([id, point]) => {
          const [x, y] = projected(point);
          return (
            <g key={id} pointerEvents="none">
              <circle
                cx={x}
                cy={y}
                r="4.5"
                fill="#fff0d6"
                stroke="#37202e"
                strokeWidth="2"
              />
              <text
                x={x + (x > 350 ? -7 : 7)}
                y={y - 7}
                textAnchor={x > 350 ? "end" : "start"}
              >
                {id.slice("corridor-".length).replaceAll("-", " ")}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="traffic-legend">
        {bands.map((b) => (
          <span key={b.name}>
            <i style={{ background: b.colour }} />
            {b.name} {b.min}%+
          </span>
        ))}
      </div>
    </div>
  );
}

export function TrafficPanel({
  network,
  data,
  onRoad,
  hour,
  setHour,
}: {
  network: TrafficNetwork;
  data: TrafficHistory;
  onRoad: (r: string) => void;
  hour: number;
  setHour: (n: number) => void;
}) {
  const [metric, setMetric] = useState<keyof Metrics>("speed"),
    [history, setHistory] = useState("day");
  const road = network.roads.find((r) => r.id === data.road)!;
  const day = data.hours.filter((r) => r.road_id === road.id);
  const atHour = data.hours
    .filter((r) => r.hour === hour)
    .sort(
      (a, b) =>
        b.congestion - a.congestion || a.road_id.localeCompare(b.road_id),
    );
  const reading = day.find((r) => r.hour === hour);
  const peakRows = day.filter((r) => peak(r.hour)),
    offRows = day.filter((r) => !peak(r.hour));
  const roadFor = (id: string) => network.roads.find((r) => r.id === id)!;
  const slots =
    history === "day"
      ? Array.from({ length: 24 }, (_, i) => ({
          label: clock(i) + " IST",
          value: day.find((r) => r.hour === i)?.[metric] ?? null,
          hours: 1,
        }))
      : data.trend.map((r) => ({
          label: r.day,
          value: r[metric],
          hours: r.hours,
        }));
  return (
    <>
      <section className="traffic-card traffic-network">
        <header>
          <div className="eyebrow">Bengaluru · synthetic network</div>
          <h2>Corridor conditions</h2>
          <p>
            Speed loss against each corridor’s free-flow speed. Select a link to
            inspect it.
          </p>
        </header>
        <div className="traffic-time">
          <label htmlFor="traffic-hour">
            Map hour <strong>{clock(hour)} IST</strong>
          </label>
          <input
            id="traffic-hour"
            type="range"
            min="0"
            max="23"
            value={hour}
            onChange={(e) => setHour(+e.target.value)}
          />
        </div>
        <div className="traffic-map-grid">
          <CorridorMap
            roads={network.roads}
            selected={road.id}
            atHour={atHour}
            onRoad={onRoad}
          />
          <div className="traffic-rank">
            <h3>Bottlenecks at {clock(hour)}</h3>
            <p>Highest speed loss across the network</p>
            {atHour.slice(0, 3).map((r) => (
              <button key={r.road_id} onClick={() => onRoad(r.road_id)}>
                <span>{roadFor(r.road_id).name}</span>
                <strong style={{ color: congestionBand(r.congestion).colour }}>
                  {fmt(r.congestion)}%
                </strong>
              </button>
            ))}
            {atHour.some((r) => r.congestion >= 60) && (
              <p role="status">
                Synthetic congestion alert ·{" "}
                {atHour.filter((r) => r.congestion >= 60).length} corridors at
                severe speed loss.
              </p>
            )}
            <h3>Sector comparison</h3>
            {["North", "East", "South", "West"].map((s) => (
              <div className="sector-row" key={s}>
                <span>{s}</span>
                <span>
                  {fmt(
                    mean(
                      atHour.filter((r) => roadFor(r.road_id).sector === s),
                      "congestion",
                    ),
                  )}
                  %
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="traffic-card">
        <header>
          <div className="eyebrow">
            {road.sector} sector · synthetic corridor
          </div>
          <h2>{road.name}</h2>
          <p>
            {data.day} at {clock(hour)} IST · assumed free-flow{" "}
            {road.free_speed_kmh} km/h · capacity{" "}
            {road.capacity_vehicles_hour.toLocaleString("en-IN")} vehicles/h
          </p>
        </header>
        <div className="traffic-stats">
          {(["volume", "speed", "congestion"] as const).map((k) => (
            <div key={k}>
              <span>{metrics[k].name}</span>
              <strong>{fmt(reading?.[k] ?? null)}</strong>
              <small>{metrics[k].unit}</small>
            </div>
          ))}
        </div>
        <h3>Peak and off-peak averages</h3>
        <div className="traffic-scroll">
          <table>
            <thead>
              <tr>
                <th>Period (IST)</th>
                <th>Hours</th>
                <th>Vehicles/h</th>
                <th>Speed (km/h)</th>
              </tr>
            </thead>
            <tbody>
              {[
                { result: peakRows, label: "Peak · 08–10:59 and 17–19:59" },
                { result: offRows, label: "Off-peak · remaining hours" },
              ].map(({ result, label }) => {
                return (
                  <tr key={label}>
                    <th>{label}</th>
                    <td>{result.length}</td>
                    <td>{fmt(mean(result, "volume"))}</td>
                    <td>{fmt(mean(result, "speed"))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="traffic-card">
        <h2>Traffic history</h2>
        <div className="traffic-filters">
          <label>
            Chart period
            <select
              value={history}
              onChange={(e) => setHistory(e.target.value)}
            >
              <option value="day">Selected day · hourly</option>
              <option value="study">Full study · daily averages</option>
            </select>
          </label>
          <label>
            Chart metric
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as keyof Metrics)}
            >
              {Object.entries(metrics).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {slots.length > 0 && (
          <SeriesChart
            key={history + road.id}
            slots={slots}
            hourly={history === "day"}
            timezone="IST"
            unit={metrics[metric].unit}
          />
        )}
        <details>
          <summary>Hourly records · {day.length}</summary>
          <div className="traffic-scroll">
            <table>
              <thead>
                <tr>
                  <th>IST</th>
                  <th>Vehicles/h</th>
                  <th>Speed (km/h)</th>
                  <th>Speed loss</th>
                </tr>
              </thead>
              <tbody>
                {day.map((r) => (
                  <tr key={r.hour}>
                    <th>{clock(r.hour)}</th>
                    <td>{fmt(r.volume)}</td>
                    <td>{fmt(r.speed)}</td>
                    <td>{fmt(r.congestion)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <p className="provenance">
        Synthetic traffic · {network.version} · seed {network.seed}. Corridor
        geometry is schematic.{" "}
        <a href="https://github.com/Suri1107/UrbanTwin-AI/blob/main/docs/TRAFFIC.md">
          Generation method ↗
        </a>
      </p>
    </>
  );
}
