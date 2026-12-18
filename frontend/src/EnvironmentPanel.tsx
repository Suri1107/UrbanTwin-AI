import { useState } from "react";
import { CloudRain, Droplets, Thermometer, Wind } from "lucide-react";
import { SeriesChart } from "./SeriesChart";
import { bengaluruTime, modelTime } from "./bengaluruTime";

type Cell = {
  grid: [number, number];
  times: string[];
  values: Record<string, (number | null)[]>;
};
type Feed = {
  id: number;
  fetched_at: string;
  ok: boolean | null;
  attempted_at: string | null;
  url: string;
  sha256: string;
  locations: Record<string, Cell>;
};
export type EnvironmentData = {
  now: string;
  sites: Record<string, [number, number]>;
  fields: Record<string, { name: string; unit: string; feed: string }>;
  feeds: Record<string, Feed>;
  editions: string[];
};
const display = (n: number | null, unit = "") =>
  n == null
    ? "Unavailable"
    : n.toLocaleString("en-IN", { maximumFractionDigits: 1 }) +
      (unit ? " " + unit : "");
function value(cell: Cell | undefined, field: string, time: string) {
  return cell?.values[field]?.[cell.times.indexOf(time)] ?? null;
}
function risk(rain: number | null, sealed: number, drain: number) {
  if (rain === null) return null;
  // One-hour surface water balance. All three coefficients are scenario assumptions.
  const runoff = rain * (0.25 + (0.65 * sealed) / 100);
  const excess = Math.max(0, runoff - drain);
  return {
    runoff,
    excess,
    band: excess === 0 ? "Low" : excess < 10 ? "Elevated" : "High",
    speedLoss: Math.min(40, 2 * excess),
  };
}
const colours: Record<string, string> = {
  Low: "#72d2b0",
  Elevated: "#ffc871",
  High: "#f48783",
  Unavailable: "#ac98a4",
};

export function EnvironmentPanel({
  data,
  archived,
  site,
  setSite,
}: {
  data: EnvironmentData;
  archived: boolean;
  site: string;
  setSite: (site: string) => void;
}) {
  const [field, setField] = useState("temperature_2m");
  const [choice, choose] = useState(""),
    [inspectedHour, inspectHour] = useState<number | null>(null),
    [addRain, setRain] = useState(0),
    [sealed, setSealed] = useState(65),
    [drain, setDrain] = useState(8);
  const { weather, air } = data.feeds;
  const times = Array.from(
    new Set(
      Object.values(data.feeds).flatMap((f) =>
        Object.values(f.locations).flatMap((c) => c.times),
      ),
    ),
  ).sort();
  if (!times.length)
    return (
      <p>No saved environmental records are available for this edition.</p>
    );
  const reference = archived
    ? Math.max(
        ...Object.values(data.feeds).map((f) => Date.parse(f.fetched_at)),
      )
    : Date.parse(data.now);
  const latest = new Date(reference).toISOString().slice(0, 13) + ":00";
  const defaultTime = times.filter((t) => t <= latest).at(-1) ?? times[0];
  const time = times.includes(choice) ? choice : defaultTime;
  const { day, hour } = modelTime(time);
  const schedule = times.map(modelTime);
  const dayHours = schedule.filter((t) => t.day === day);
  function selectTime(utc: string) {
    choose(utc);
    inspectHour(null);
  }
  const weatherCell = weather?.locations[site],
    airCell = air?.locations[site];
  const at = (key: string, name = site, t = time) =>
    value(data.feeds[data.fields[key].feed]?.locations[name], key, t);
  const rain = at("precipitation");
  const baseline = risk(rain, sealed, drain),
    scenario = risk(rain == null ? null : rain + addRain, sealed, drain);
  const days = Array.from(new Set(schedule.map((t) => t.day)));
  const slots = Array.from({ length: 24 }, (_, h) => {
    const label = String(h).padStart(2, "0") + ":30";
    const stamp = dayHours.find((t) => t.hour === label);
    const v = stamp ? at(field, site, stamp.utc) : null;
    return {
      label: label + " IST",
      value: v,
      hours: v === null ? 0 : 1,
    };
  });
  const worst = Math.max(
    -Infinity,
    ...Object.keys(data.sites).map((name) => at("us_aqi", name) ?? -Infinity),
  );
  const previous = Array.from({ length: 24 }, (_, i) =>
    at(
      "pm2_5",
      site,
      new Date(Date.parse(time + "Z") - (i + 1) * 3600000)
        .toISOString()
        .slice(0, 16),
    ),
  ).filter((v): v is number => v !== null);
  const avg = previous.length
    ? previous.reduce((s, v) => s + v, 0) / previous.length
    : 0;
  const deviation = Math.sqrt(
    previous.reduce((s, v) => s + (v - avg) ** 2, 0) / (previous.length || 1),
  );
  const pm = at("pm2_5");
  const classification =
    pm === null || previous.length < 18
      ? "Insufficient history"
      : pm > avg + Math.max(2 * deviation, 1)
        ? "Above recent range"
        : "Within or below recent range";
  function dateChange(d: string) {
    const available = schedule.filter((t) => t.day === d);
    selectTime((available.find((t) => t.hour === hour) ?? available[0]).utc);
  }
  return (
    <div className="env-panel">
      <div className="traffic-filters">
        <label>
          Study location
          <select value={site} onChange={(e) => setSite(e.target.value)}>
            {Object.keys(data.sites).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Model day (IST)
          <select value={day} onChange={(e) => dateChange(e.target.value)}>
            {days.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label>
          Model hour (IST)
          <select value={time} onChange={(e) => selectTime(e.target.value)}>
            {dayHours.map((t) => (
              <option key={t.utc} value={t.utc}>
                {t.hour}
              </option>
            ))}
          </select>
        </label>
      </div>
      <section className="traffic-card env-conditions wind-panel">
        <div
          aria-hidden="true"
          className="wind-light"
          key={site + time}
          style={{
            animationDirection:
              (at("wind_direction_10m") ?? 270) < 180 ? "reverse" : "normal",
          }}
        />
        <div className="eyebrow">
          Archive · Hourly model · Separate from current weather
        </div>
        <h2>{site}</h2>
        <p>
          {bengaluruTime(time + "Z")} ·{" "}
          {archived ? "Archived edition" : "Latest saved edition"}
          {" · Study point " + data.sites[site].join(", ")}
          {weather &&
            Date.parse(time + "Z") > Date.parse(weather.fetched_at) &&
            " · Forecast at download time"}
          {weather && " · Downloaded " + bengaluruTime(weather.fetched_at)}
          {weather &&
            Date.parse(data.now) - Date.parse(weather.fetched_at) >
              2 * 3600000 &&
            " · Weather archive overdue for refresh"}
        </p>
        <div className="env-stats">
          {(
            [
              ["temperature_2m", Thermometer],
              ["relative_humidity_2m", Droplets],
              ["precipitation", CloudRain],
              ["wind_speed_10m", Wind],
            ] as const
          ).map(([k, Icon]) => (
            <div key={k}>
              <Icon size={19} aria-hidden="true" />
              <span>{data.fields[k].name}</span>
              <strong>{display(at(k), data.fields[k].unit)}</strong>
            </div>
          ))}
        </div>
        {data.fields.precipitation_probability && (
          <p>
            Precipitation chance ·{" "}
            {display(at("precipitation_probability"), "%")}
          </p>
        )}
        <p>
          Wind direction {display(at("wind_direction_10m"), "°")} ·
          precipitation covers the preceding hour.
        </p>
      </section>
      <section className="traffic-card">
        <h2>Air quality</h2>
        {air && (
          <p>
            Saved model hour · {bengaluruTime(time + "Z")} · Downloaded{" "}
            {bengaluruTime(air.fetched_at)}
            {Date.parse(data.now) - Date.parse(air.fetched_at) > 2 * 3600000 &&
              " · Air archive overdue for refresh"}
          </p>
        )}
        <div className="env-pollutants">
          {[
            "us_aqi",
            "pm2_5",
            "pm10",
            "carbon_monoxide",
            "nitrogen_dioxide",
            "ozone",
          ].map((k) => (
            <div key={k}>
              <span>{data.fields[k].name}</span>
              <strong>
                {display(at(k), k === "us_aqi" ? "" : data.fields[k].unit)}
              </strong>
            </div>
          ))}
        </div>
        <p>
          PM2.5 anomaly check · {classification}. {previous.length}/24 preceding
          hours available.
        </p>
        <h3>Neighbourhood comparison</h3>
        <div className="traffic-scroll">
          <table>
            <thead>
              <tr>
                <th>Location</th>
                <th>US AQI</th>
                <th>PM2.5 (μg/m³)</th>
                <th>Temperature (°C)</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(data.sites).map((n) => (
                <tr key={n}>
                  <th>
                    <button onClick={() => setSite(n)}>{n}</button>
                  </th>
                  <td>
                    {display(at("us_aqi", n))}
                    {at("us_aqi", n) === worst ? " · highest" : ""}
                  </td>
                  <td>{display(at("pm2_5", n))}</td>
                  <td>{display(at("temperature_2m", n))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>Locations sharing a model grid cell can have identical values.</p>
      </section>
      <section className="traffic-card">
        <h2>Hourly history and forecast</h2>
        <label className="scope-control">
          Environmental metric
          <select value={field} onChange={(e) => setField(e.target.value)}>
            {Object.entries(data.fields).map(([k, f]) => (
              <option value={k} key={k}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <p>
          {day} IST · selected hour is{" "}
          {Date.parse(time + "Z") >
          Date.parse(data.feeds[data.fields[field].feed]?.fetched_at ?? "")
            ? "a model forecast for after download"
            : "a model hour at or before download"}
          .
        </p>
        {slots.some((s) => s.value !== null) ? (
          <SeriesChart
            key={site + field + day}
            slots={slots}
            hourly
            timezone="IST"
            selectedIndex={inspectedHour ?? Number(hour.slice(0, 2))}
            onSelectIndex={inspectHour}
            unit={data.fields[field].unit}
          />
        ) : (
          <p>No values available for this metric and day.</p>
        )}
      </section>
      <section className="traffic-card env-scenario">
        <div className="eyebrow">Experimental · one-hour scenario</div>
        <h2>Waterlogging sensitivity</h2>
        <p>
          Explore how rain and assumed drainage change surface runoff. These
          educational estimates are unsuitable for emergency decisions.
        </p>
        <div className="env-controls">
          {[
            {
              label: "Additional rainfall",
              val: addRain,
              max: 60,
              unit: "mm in one hour",
              set: setRain,
            },
            {
              label: "Sealed surface",
              val: sealed,
              max: 100,
              unit: "%",
              set: setSealed,
            },
            {
              label: "Drainage capacity",
              val: drain,
              max: 40,
              unit: "mm/h",
              set: setDrain,
            },
          ].map((c) => (
            <label key={c.label}>
              {c.label}
              <strong>
                {c.val} {c.unit}
              </strong>
              <input
                aria-label={c.label}
                type="range"
                min="0"
                max={c.max}
                value={c.val}
                onChange={(e) => c.set(Number(e.target.value))}
              />
            </label>
          ))}
        </div>
        <div className="env-risk-grid">
          <svg
            viewBox="0 0 380 255"
            role="group"
            aria-label="Experimental waterlogging scenario map"
          >
            <rect width="380" height="255" rx="12" fill="#381d2c" />
            {Object.entries(data.sites).map(([name, [lat, lon]]) => {
              const v = at("precipitation", name),
                s = risk(v === null ? null : v + addRain, sealed, drain);
              const x = 40 + (lon - 77.48) * 1080,
                y = 28 + (13.1 - lat) * 740;
              return (
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={"Inspect " + name}
                  onClick={() => setSite(name)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSite(name);
                    }
                  }}
                  key={name}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r="17"
                    fill={colours[s?.band ?? "Unavailable"]}
                    fillOpacity=".19"
                  />
                  <circle
                    cx={x}
                    cy={y}
                    r="7"
                    fill={colours[s?.band ?? "Unavailable"]}
                    stroke={name === site ? "#fff0d6" : "none"}
                    strokeWidth="3"
                  />
                  <text x={x} y={y + 30} textAnchor="middle">
                    {name}
                  </text>
                </g>
              );
            })}
          </svg>
          <div>
            <h3>{site}</h3>
            <p>
              Baseline · {baseline?.band ?? "Unavailable"} ·{" "}
              {display(baseline?.excess ?? null, "mm excess")}
            </p>
            <p>
              <strong>
                Scenario · {scenario?.band ?? "Unavailable"} ·{" "}
                {display(scenario?.excess ?? null, "mm excess")}
              </strong>
            </p>
            <p>
              Estimated runoff {display(scenario?.runoff ?? null, "mm")}.
              Illustrative traffic speed reduction{" "}
              {display(scenario?.speedLoss ?? null, "%")}.
            </p>
          </div>
        </div>
        <p>
          Green · low (no excess). Amber · elevated (under 10 mm excess). Coral
          · high (10 mm or more). Grey · unavailable.
        </p>
        <details>
          <summary>Calculation and assumptions</summary>
          <p>
            For one hour, runoff = rainfall × (0.25 + 0.65 × sealed fraction).
            Excess = max(0, runoff − drainage). The traffic scenario assumes 2%
            speed loss per excess mm, capped at 40%. These assumed coefficients
            apply to every point. The study has no surveyed local drainage,
            flood labels or calibrated relationship to water depth.
          </p>
        </details>
      </section>
      <section className="traffic-card">
        <h2>Sources and availability</h2>
        {Object.entries(data.feeds).map(([key, f]) => (
          <div className="env-source" key={key}>
            <h3>
              {key === "air"
                ? "CAMS via Open-Meteo · US AQI"
                : "Open-Meteo · weather model"}
            </h3>
            <p>
              Downloaded {bengaluruTime(f.fetched_at)} ·{" "}
              {Object.keys(f.locations).length} location(s)
              {Date.parse(data.now) - Date.parse(f.fetched_at) > 2 * 3600000
                ? " · older cached data"
                : ""}
              {!archived && f.ok === false ? " · last refresh failed" : ""}.
            </p>
            <p>
              Grid centre for {site} ·{" "}
              {(key === "air" ? airCell : weatherCell)?.grid.join(", ") ??
                "Unavailable"}
            </p>
            <a href={"/api/v1/environment/downloads/" + f.id}>
              Original provider JSON
            </a>{" "}
            ·{" "}
            <a
              href={
                key === "air"
                  ? "https://open-meteo.com/en/docs/air-quality-api"
                  : "https://open-meteo.com/en/docs"
              }
            >
              Provider and attribution ↗
            </a>
          </div>
        ))}
      </section>
    </div>
  );
}
