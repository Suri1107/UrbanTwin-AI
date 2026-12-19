import Recovery from "./Recovery";
import { Model } from "./SensorModel";
import { useState, useEffect } from "react";
import { api } from "./workspaceApi";
import { saveFile } from "./TravelTools";
import { bengaluruTime } from "./bengaluruTime";
import { MetroFeed } from "./MetroFeed";
import type { SensorFrame } from "./SensorPanel";
import photos from "./instrumentPhotos.json";
import "./admin.css";
type Report = {
  day: string;
  bytes: number | null;
  visits: number;
  runs: number;
  rejected: number;
  rows_read: number;
  generated: string;
};
type Hub = {
  reports: Report[];
  stages: number[];
  usage: { provider: string; calls: number; day: string }[];
  sizes: { name: string; bytes: number; rows: number }[];
  paths: { prior: string; tab: string; total: number }[];
};
type Run = {
  id: number;
  source_id: string;
  records_read: number;
  records_written: number;
  duplicates: number;
  rejected: number;
  status: string;
  started_at: string;
  duration_seconds: number | null;
};
type Summary = {
  day: string;
  zone_name: string;
  zone_id: string;
  source_id: string;
  metric: string;
  mean_value: number;
  unit: string;
  hours: number;
};
type Trace = {
  observed_at: string;
  value: number;
  run_id: number;
  download_id: number;
  raw_index: number;
  sha256: string;
};
const fmt = (v: number) =>
  v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const size = (bytes: number) => fmt(bytes / 1048576) + " MiB";
const sections = [
  "Pipeline & quality",
  "Data lineage",
  "API quotas",
  "Warehouse analytics",
  "Sensor twin",
  "User journeys",
  "Automated reports",
  "Metro notices",
  "Pipeline recovery",
];
function useFeed<T>(path: string, delay = 30000) {
  const [data, set] = useState<{ path: string; value: T | null }>();
  useEffect(() => {
    if (!path) return;
    const ctl = new AbortController();
    async function load() {
      try {
        const value = await api<T>(path, "GET", undefined, ctl.signal);
        if (!ctl.signal.aborted) set({ path, value });
      } catch {
        if (!ctl.signal.aborted) set({ path, value: null });
      }
    }
    void load();
    const timer = window.setInterval(load, delay);
    return () => {
      ctl.abort();
      clearInterval(timer);
    };
  }, [path, delay]);
  return data?.path === path ? data.value : undefined;
}
function Lineage() {
  const list = useFeed<Summary[]>("pipelines/summaries?limit=100");
  const [pick, choose] = useState("");
  const key = (s: Summary) =>
    new URLSearchParams({
      day: s.day,
      source_id: s.source_id,
      zone_id: s.zone_id,
    }).toString();
  const s = list?.find((row) => key(row) === pick) ?? list?.[0];
  const trace = useFeed<Trace[]>(s ? "pipelines/lineage?" + key(s) : "");
  if (!s)
    return (
      <p>
        {list === undefined ? "Loading summaries…" : "No summaries available."}
      </p>
    );
  return (
    <>
      <label>
        Gold daily mean{" "}
        <select value={key(s)} onChange={(e) => choose(e.target.value)}>
          {list?.map((row) => (
            <option key={key(row)} value={key(row)}>
              {row.day} · {row.zone_name} · {row.metric}
            </option>
          ))}
        </select>
      </label>
      <h3>
        {fmt(s.mean_value)} {s.unit} · {s.hours} hours
      </h3>
      <p>{s.source_id} · Gold mean → Silver hourly values → Bronze download</p>
      {trace?.length ? (
        <>
          <p>
            Recalculated mean ·{" "}
            {fmt(trace.reduce((sum, r) => sum + r.value, 0) / trace.length)}{" "}
            {s.unit}
          </p>
          <div className="owner-scroll">
            <table>
              <thead>
                <tr>
                  <th>Hour IST</th>
                  <th>Value</th>
                  <th>Run</th>
                  <th>Raw row</th>
                  <th>Original</th>
                </tr>
              </thead>
              <tbody>
                {trace.map((r) => (
                  <tr key={r.observed_at}>
                    <td>{bengaluruTime(r.observed_at)}</td>
                    <td>{r.value}</td>
                    <td>#{r.run_id}</td>
                    <td>{r.raw_index}</td>
                    <td>
                      <a
                        title={r.sha256}
                        href={"/api/v1/pipelines/downloads/" + r.download_id}
                      >
                        #{r.download_id} ↗
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p>
          {trace === null
            ? "Contributions unavailable."
            : "Loading contributions…"}
        </p>
      )}
    </>
  );
}
function Twin() {
  const frame = useFeed<SensorFrame>("sensors", 5000);
  const [id, select] = useState(""),
    [angle, turn] = useState(0);
  const d = frame?.devices.find((x) => x.id === id) ?? frame?.devices[0];
  if (!d || !frame)
    return (
      <p>{frame === undefined ? "Loading…" : "Sensor frame unavailable."}</p>
    );
  const photo = photos.find((p) => p.kind === d.kind);
  return (
    <>
      <label>
        Virtual instrument{" "}
        <select value={d.id} onChange={(e) => select(e.target.value)}>
          {frame.devices.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} · {s.kind}
            </option>
          ))}
        </select>
      </label>
      <div className="hub-twins">
        <div>
          <div className="hub-twin">
            <div
              className="hub-orbit"
              style={{ transform: "rotate(" + angle + "deg)" }}
            >
              {frame.devices.map((s, i) => (
                <button
                  key={s.id}
                  title={s.label + " · " + s.status}
                  aria-label={s.label}
                  aria-pressed={s.id === d.id}
                  style={{
                    left: 50 + 44 * Math.cos((i * 2 * Math.PI) / 7) + "%",
                    top: 50 + 44 * Math.sin((i * 2 * Math.PI) / 7) + "%",
                    transform: "translate(-50%,-50%) rotate(" + -angle + "deg)",
                    background:
                      s.status === "Healthy"
                        ? "#92ead5"
                        : s.status === "Offline"
                          ? "#b5a6b2"
                          : "#ff9485",
                  }}
                  onClick={() => select(s.id)}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            {photo && (
              <img src={"/sensors/" + photo.file + ".webp"} alt={photo.model} />
            )}
          </div>
          <label>
            Rotate network{" "}
            <input
              type="range"
              min="0"
              max="360"
              value={angle}
              onChange={(e) => turn(+e.target.value)}
            />
          </label>
        </div>
        <div>
          {photo && (
            <Model file={photo.file} healthy={d.status === "Healthy"} />
          )}
        </div>
      </div>
      <h3>
        {photo?.model} · {d.status} · {d.reading ?? "—"} {d.unit}
      </h3>
      <p>
        {photo?.description} Simulated frame #{frame.tick} ·{" "}
        {bengaluruTime(frame.simulated_at)}
      </p>
      <p>
        Last value {d.last_value ?? "—"} {d.unit} · Sampling every{" "}
        {d.interval / 60} simulated min
      </p>
      <a href={"/admin?view=sensors&sensor=" + encodeURIComponent(d.id)}>
        Inspect readings and faults ↗
      </a>
    </>
  );
}
function Reports({ rows }: { rows: Report[] }) {
  const [period, set] = useState("Daily");
  const groups = new Map<string, Report>();
  for (const r of rows) {
    const date = new Date(r.day);
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    const label =
      period === "Monthly"
        ? r.day.slice(0, 7)
        : period === "Weekly"
          ? date.toISOString().slice(0, 10)
          : r.day;
    const g = groups.get(label) ?? {
      ...r,
      day: label,
      visits: 0,
      runs: 0,
      rejected: 0,
      rows_read: 0,
    };
    g.visits += r.visits;
    g.runs += r.runs;
    g.rejected += r.rejected;
    g.rows_read += r.rows_read;
    groups.set(label, g);
  }
  const data = [...groups.values()];
  return (
    <>
      <div className="hub-tools">
        {["Daily", "Weekly", "Monthly"].map((v) => (
          <button key={v} aria-pressed={period === v} onClick={() => set(v)}>
            {v}
          </button>
        ))}
        <button
          onClick={() =>
            saveFile(
              "UrbanTwin-" + period + ".csv",
              [
                "period_ist,visits,runs,rows_read,rejected,database_bytes",
                ...data.map((d) =>
                  [
                    d.day,
                    d.visits,
                    d.runs,
                    d.rows_read,
                    d.rejected,
                    d.bytes,
                  ].join(","),
                ),
              ].join("\r\n"),
              "text/csv",
            )
          }
        >
          Download CSV
        </button>
        <button onClick={() => window.print()}>Print / PDF</button>
      </div>
      <p>
        Registered visits and pipeline activity · Bengaluru time · Weeks start
        Monday. Partial periods include available days only.
      </p>
      {rows[0] && <p>Hourly snapshot · {bengaluruTime(rows[0].generated)}</p>}
      <div className="owner-scroll">
        <table>
          <thead>
            <tr>
              {["Period", "Visits", "Runs", "Read", "Rejected", "Database"].map(
                (h) => (
                  <th key={h}>{h}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.day}>
                <td>{r.day}</td>
                <td>{r.visits}</td>
                <td>{r.runs}</td>
                <td>{r.rows_read}</td>
                <td>{r.rejected}</td>
                <td>{r.bytes ? size(r.bytes) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Notices() {
  const [message, set] = useState(""),
    [status, show] = useState(""),
    [line, choose] = useState("");
  const [current, update] = useState<
    { line: string; message: string; expires: string }[]
  >([]);
  useEffect(() => {
    api<typeof current>("users/notices")
      .then(update)
      .catch(() => show("Notices unavailable"));
  }, []);
  async function send(target: string, body: string) {
    try {
      update(
        await api<typeof current>("admin/notices", "PUT", {
          line: target,
          message: body,
        }),
      );
      set("");
      show(body ? "Notice published" : "Notice withdrawn");
    } catch {
      show("Change failed");
    }
  }
  return (
    <MetroFeed>
      {(n) => (
        <>
          <p>
            Only publish confirmed changes. Notices appear on matching routes
            for two hours.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(line, message.trim());
            }}
          >
            <select
              aria-label="Affected line"
              required
              value={line}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Select a line</option>
              {n.lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>{" "}
            <input
              required
              maxLength={200}
              placeholder="Service change"
              aria-label="Service change"
              value={message}
              onChange={(e) => set(e.target.value)}
            />
            <button disabled={!message.trim()}>Publish notice</button>
          </form>
          <p role="status">{status}</p>
          {current.map((x) => (
            <div key={x.line}>
              {x.line} · {x.message} · until {bengaluruTime(x.expires)}
              <button onClick={() => send(x.line, "")}>Withdraw</button>
            </div>
          ))}
        </>
      )}
    </MetroFeed>
  );
}
export default function DataHub({
  labels,
}: {
  labels: Record<string, string>;
}) {
  const [tab, set] = useState(location.hash === "#recovery" ? 8 : 0);
  const hub = useFeed<Hub>([0, 2, 3, 5, 6].includes(tab) ? "admin/hub" : "");
  const runs = useFeed<Run[]>(tab === 0 ? "pipelines/runs?limit=20" : "");
  const read = runs?.reduce((v, r) => v + r.records_read, 0) ?? 0;
  const rejected = runs?.reduce((v, r) => v + r.rejected, 0) ?? 0;
  const usage = hub?.usage ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const snapshots = hub?.reports.filter((r) => r.bytes !== null) ?? [];
  return (
    <div className="owner hub">
      <div className="hub-tools">
        {sections.map((s, i) => (
          <button key={s} aria-pressed={tab === i} onClick={() => set(i)}>
            {s}
          </button>
        ))}
      </div>
      <section className="owner-panel">
        <h2>{sections[tab]}</h2>
        {tab === 8 ? (
          <Recovery />
        ) : tab === 1 ? (
          <Lineage />
        ) : tab === 4 ? (
          <Twin />
        ) : tab === 7 ? (
          <Notices />
        ) : !hub ? (
          <p>
            {hub === null ? "Dashboard unavailable. Retrying…" : "Loading…"}
          </p>
        ) : tab === 0 ? (
          <>
            <p>Warehouse counts · refresh every 30 seconds</p>
            <div className="hub-stages">
              {hub.stages.map((v, i) => (
                <article key={i}>
                  <small>
                    {
                      [
                        "Bronze · Downloads",
                        "Silver · Hourly rows",
                        "Gold · Daily means",
                      ][i]
                    }
                  </small>
                  <strong>{fmt(v)}</strong>
                </article>
              ))}
            </div>
            <div className="hub-tools">
              <button onClick={() => set(1)}>Trace a daily mean</button>
              <button onClick={() => set(8)}>Reconcile and retry</button>
            </div>
            <h3>
              Data quality ·{" "}
              {read
                ? fmt((100 * (read - rejected)) / read) + "%"
                : "No scored rows"}
            </h3>
            <p>
              {fmt(rejected)} rejected out of {fmt(read)} rows read across the
              last {runs?.length ?? 0} runs. This score measures validation
              only.
            </p>
            {runs === null
              ? "Runs unavailable"
              : runs?.map((r) => (
                  <details key={r.id}>
                    <summary>
                      #{r.id} · {r.source_id} · {r.status} ·{" "}
                      {bengaluruTime(r.started_at)}
                    </summary>
                    <p>
                      {r.records_written} written · {r.duplicates} duplicates ·{" "}
                      {r.rejected} rejected ·{" "}
                      {r.duration_seconds == null
                        ? "Pending"
                        : fmt(r.duration_seconds) + " s"}
                    </p>
                    <a href={"/api/v1/pipelines/runs/" + r.id}>
                      Inspect checks ↗
                    </a>
                  </details>
                ))}
          </>
        ) : tab === 2 ? (
          <>
            <p>
              Local current-weather request attempts since tracking began. Cache
              hits and other applications are excluded. Budgets are estimates,
              not provider balances.
            </p>
            {["WeatherAPI", "Open-Meteo", "Google Weather"].map((p, i) => {
              const calls = usage
                .filter((u) => u.provider === p && (!i || u.day === today))
                .reduce((n, u) => n + u.calls, 0);
              const limit = [100000, 10000, 100][i];
              return (
                <article key={p}>
                  <h3>
                    {p} · {i ? "Today UTC" : "This month UTC"}
                  </h3>
                  <progress max={limit} value={calls} />
                  <p>
                    {fmt(calls)} / {fmt(limit)} ·{" "}
                    {fmt(Math.max(0, limit - calls))} left in local budget
                  </p>
                </article>
              );
            })}
          </>
        ) : tab === 3 ? (
          <>
            <h3>
              {snapshots.length
                ? size(snapshots[0].bytes!)
                : "No size snapshot"}
            </h3>
            <p>
              {snapshots.length > 1
                ? size(snapshots[0].bytes! - snapshots[1].bytes!) +
                  " change since " +
                  snapshots[1].day
                : "Growth appears after a second daily measurement."}
            </p>
            {hub.sizes.map((s) => (
              <p key={s.name}>
                {s.name} · {size(s.bytes)} · ~{fmt(s.rows)} rows
                <progress value={s.bytes} max={hub.sizes[0].bytes || 1} />
              </p>
            ))}
            <a href="/admin?view=warehouse">Explore individual tables ↗</a>
          </>
        ) : tab === 5 ? (
          <>
            <p>
              Most frequent transitions between different tabs by registered
              visitors within 30 minutes · last 30 days
            </p>
            {!hub.paths.length && "No matching transitions yet."}
            {hub.paths.map((p) => (
              <div className="hub-path" key={p.prior + "/" + p.tab}>
                <span>{labels[p.prior] ?? p.prior}</span>
                <progress max={hub.paths[0].total} value={p.total} />
                <span>
                  → {labels[p.tab] ?? p.tab} · {p.total}
                </span>
              </div>
            ))}
          </>
        ) : (
          <Reports rows={hub.reports} />
        )}
      </section>
    </div>
  );
}
