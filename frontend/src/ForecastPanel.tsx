import { useState } from "react";
import { bengaluruTime } from "./bengaluruTime";
import "./forecast.css";

type Method = "persistence" | "weekly" | "profile" | "tree";
type Baseline = Exclude<Method, "tree">;
type Score = { n: number; mae: number; rmse: number; r2: number | null };
export type ForecastReport = {
  model_id: string;
  roads: { id: string; name: string; capacity: number }[];
  scores: Record<"validation" | "test", Record<Method, Score>>;
  threshold: number;
  depth: number;
  anomalies: number;
  source: string;
  generator: string;
  seed: number;
  sha256: string;
  splits: { name: string; start: string; end: string; count: number }[];
};
type Hour = Record<Method, number> & {
  actual: number;
  time: string;
  anomaly: boolean;
};
export type CorridorForecast = {
  road: string;
  samples: Hour[];
  peak: Score;
  off_peak: Score;
  target: string;
  issued: string;
  next_demand: number;
  next_congestion: number;
};
const names: Record<Method, string> = {
  persistence: "Previous hour",
  weekly: "Same hour last week",
  profile: "Trailing hourly profile",
  tree: "Fitted profile",
};
const fmt = (n: number, places = 1) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: places });
export function Evaluation({ report }: { report: ForecastReport }) {
  const [phase, setPhase] = useState<"test" | "validation">("test");
  const scores = report.scores[phase];
  return (
    <section className="traffic-card">
      <div className="eyebrow">
        One-hour demand forecast · synthetic traffic
      </div>
      <h2>How accurate was the forecast?</h2>
      <label className="scope-control">
        Evaluation period{" "}
        <select
          value={phase}
          onChange={(e) => setPhase(e.target.value as typeof phase)}
        >
          <option value="test">Held-out test</option>
          <option value="validation">Validation</option>
        </select>
      </label>
      <p>
        {fmt(scores.tree.n)} corridor-hours ·{" "}
        {report.splits.find((s) => s.name === phase)?.start} to{" "}
        {report.splits.find((s) => s.name === phase)?.end} IST. Errors are in
        vehicles/hour. Lower MAE and RMSE indicate closer forecasts.
      </p>
      <div className="traffic-scroll">
        <table>
          <thead>
            <tr>
              <th>Method</th>
              <th>MAE</th>
              <th>RMSE</th>
              <th>R²</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(names) as Method[]).map((k) => (
              <tr key={k}>
                <th>{names[k]}</th>
                <td>{fmt(scores[k].mae, 3)}</td>
                <td>{fmt(scores[k].rmse, 3)}</td>
                <td>{scores[k].r2?.toFixed(4) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Training and validation</summary>
        <p>
          All corridors use the same chronological split. The model learns a
          correction to each corridor’s trailing same-hour weekday or weekend
          average. Validation selected tree depth {report.depth}
          {report.depth === 0 ? ", a single fitted mean correction" : ""}.
        </p>
        <ul>
          {report.splits.map((s) => (
            <li key={s.name}>
              {s.name} · {s.start} to {s.end} · {fmt(s.count)} records
            </li>
          ))}
        </ul>
        <p>
          Scenario {report.generator} · seed {report.seed}. Model version{" "}
          <code>{report.model_id}</code>.
        </p>
      </details>
    </section>
  );
}
export function ForecastPanel({
  data,
  report,
}: {
  data: CorridorForecast;
  report: ForecastReport;
}) {
  const days = Array.from(
    new Set(data.samples.map((h) => h.time.slice(0, 10))),
  );
  const [day, setDay] = useState(days.at(-1)!),
    [hour, setHour] = useState(18),
    [baseline, setBaseline] = useState<Baseline>("weekly");
  const rows = data.samples.filter((h) => h.time.startsWith(day));
  const current = rows[hour];
  const series = [
    { key: "actual", name: "Generated demand", colour: "#81dbbc" },
    { key: "tree", name: "Fitted profile", colour: "#ffb36f" },
    { key: baseline, name: names[baseline], colour: "#a6bafa" },
  ] as const;
  const high = Math.max(1, ...rows.flatMap((h) => series.map((s) => h[s.key])));
  const x = (i: number) => 46 + (i * 564) / 23,
    y = (v: number) => 138 - (v * 110) / high;
  const flagged = rows.filter((h) => h.anomaly);
  return (
    <>
      <section className="traffic-card">
        <div className="eyebrow">Held-out forecasts</div>
        <h2>Demand by hour</h2>
        <div className="traffic-filters">
          <label>
            Study day (IST){" "}
            <select value={day} onChange={(e) => setDay(e.target.value)}>
              {days.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Comparison baseline{" "}
            <select
              value={baseline}
              onChange={(e) => setBaseline(e.target.value as Baseline)}
            >
              {(["persistence", "weekly", "profile"] as const).map((k) => (
                <option value={k} key={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="forecast-plot">
          <svg
            viewBox="0 0 640 164"
            role="img"
            aria-label="Hourly generated demand and forecasts in vehicles per hour"
          >
            {[0, high / 2, high].map((v) => (
              <g key={v}>
                <text x="40" y={y(v) + 4} textAnchor="end">
                  {fmt(v, 0)}
                </text>
                <line x1="46" x2="610" y1={y(v)} y2={y(v)} stroke="#704052" />
              </g>
            ))}
            <line
              x1={x(hour)}
              x2={x(hour)}
              y1="18"
              y2="138"
              stroke="#e9d6ba"
              strokeDasharray="4 4"
            />
            {series.map((s) => (
              <g key={s.key}>
                <polyline
                  fill="none"
                  stroke={s.colour}
                  strokeWidth="2.4"
                  strokeDasharray={s.key === baseline ? "4 3" : undefined}
                  points={rows
                    .map((r, i) => x(i) + "," + y(r[s.key]))
                    .join(" ")}
                />
                <circle
                  cx={x(hour)}
                  cy={y(current[s.key])}
                  r="3.5"
                  fill={s.colour}
                />
              </g>
            ))}
            <text x="46" y="158">
              00:00
            </text>
            <text x="610" y="158" textAnchor="end">
              23:00 IST
            </text>
          </svg>
          <label>
            Inspect hour{" "}
            <input
              type="range"
              min="0"
              max="23"
              value={hour}
              onChange={(e) => setHour(+e.target.value)}
            />
          </label>
          <p>{bengaluruTime(current.time)} · vehicles/hour</p>
          <div className="forecast-legend">
            {series.map((s) => (
              <span key={s.key}>
                <i style={{ background: s.colour }} />
                {s.name} <strong>{fmt(current[s.key])}</strong>
              </span>
            ))}
          </div>
        </div>
        <p>
          Fitted model MAE on this corridor across the test week · peak{" "}
          {fmt(data.peak.mae)} · off-peak {fmt(data.off_peak.mae)}{" "}
          vehicles/hour.
        </p>
        <h3>Unusual forecast errors</h3>
        <p>
          {flagged.length} flagged hours on this day. Absolute error above{" "}
          {fmt(report.threshold, 2)} vehicles/hour crosses the validation
          period’s 95th percentile.
        </p>
        <div className="forecast-alerts">
          {flagged.map((h) => (
            <button key={h.time} onClick={() => setHour(+h.time.slice(11, 13))}>
              {h.time.slice(11, 16)} IST · error{" "}
              {fmt(Math.abs(h.tree - h.actual))}
            </button>
          ))}
        </div>
      </section>
      <section className="traffic-card">
        <div className="eyebrow">One hour beyond the study</div>
        <h2>{bengaluruTime(data.target)}</h2>
        <div className="forecast-next">
          <strong>{fmt(data.next_demand)}</strong> vehicles/hour
        </div>
        <p>
          Issued for the scenario at {bengaluruTime(data.issued)}. The
          corridor’s assumed capacity implies {fmt(data.next_congestion, 2)}%
          speed loss. These estimates describe the synthetic study.
        </p>
      </section>
    </>
  );
}
