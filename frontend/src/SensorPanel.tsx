import { useEffect, useState } from "react";
import "./sensors.css";
import { RadioTower, Activity } from "lucide-react";
import photos from "./instrumentPhotos.json";

type Health = "Healthy" | "Offline" | "Fault" | "Anomaly";
type Device = {
  id: string;
  label: string;
  kind: string;
  unit: string;
  zone: string;
  interval: number;
  lat: number;
  lon: number;
  status: Health;
  reading: number | null;
  last_value: number | null;
  last_seen: string | null;
};
export type SensorFrame = {
  tick: number;
  simulated_at: string;
  emitted_at: string;
  generator: string;
  devices: Device[];
};
type Sample = {
  tick: number;
  simulated_at: string;
  reading: number | null;
  status: Health;
};
type History = {
  sensor_id: string;
  history: Sample[];
  alerts: { reason: Health; raised_at: string; resolved_at: string | null }[];
};
const colours: Record<Health, string> = {
  Healthy: "#74dbc6",
  Offline: "#c6aaca",
  Fault: "#ff9294",
  Anomaly: "#ffcd7d",
};
function InstrumentPhoto({
  kind,
  detailed = false,
}: {
  kind: string;
  detailed?: boolean;
}) {
  const photo = photos.find((p) => p.kind === kind);
  if (!photo) return <Activity size={18} aria-hidden="true" />;
  const src = "/sensors/" + photo.file + ".jpg";
  if (!detailed)
    return (
      <img className="sensor-thumb" src={src} alt="" width={76} height={80} />
    );
  const license = photo.license;
  return (
    <figure className="sensor-reference">
      <a href={src} target="_blank" rel="noreferrer">
        <img src={src} alt={"Enlarge photo of " + photo.description} />
      </a>
      <figcaption>
        <a href={photo.url} target="_blank" rel="noreferrer">
          {photo.description}
        </a>
        {" · " + photo.author + " · "}
        {license.startsWith("by") ? (
          <a
            href={"https://creativecommons.org/licenses/" + license + "/"}
            target="_blank"
            rel="noreferrer"
          >
            CC {license.replace("/", " ").toUpperCase()}
          </a>
        ) : (
          license
        )}
      </figcaption>
    </figure>
  );
}
const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const date = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const time = (s: string) => clock.format(new Date(s));
function HistoryPlot({ rows, unit }: { rows: Sample[]; unit: string }) {
  const [choice, choose] = useState<number | null>(null);
  const idx =
    choice === null
      ? rows.length - 1
      : Math.max(0, Math.min(rows.length - 1, choice));
  const selected = rows[idx];
  const values = rows.flatMap((r) => (r.reading === null ? [] : [r.reading]));
  const lo = Math.min(0, ...values),
    hi = Math.max(1, ...values);
  const x = (i: number) => 36 + (568 * i) / Math.max(rows.length - 1, 1);
  const y = (v: number) => 125 - (100 * (v - lo)) / (hi - lo);
  return (
    <div className="sensor-trace">
      <svg
        viewBox="0 0 640 156"
        role="img"
        aria-label={"Sensor history in " + unit}
      >
        {[lo, (hi + lo) / 2, hi].map((v) => (
          <g key={v}>
            <line x1="36" x2="610" y1={y(v)} y2={y(v)} stroke="#724255" />
            <text x="29" y={y(v) + 4} textAnchor="end">
              {+v.toFixed(1)}
            </text>
          </g>
        ))}
        <line
          x1={x(idx)}
          x2={x(idx)}
          y1="13"
          y2="128"
          stroke="#f4d6ac"
          strokeDasharray="3 5"
        />
        {rows.map((r, i) => (
          <g key={r.tick}>
            {r.reading !== null && i > 0 && rows[i - 1].reading !== null && (
              <line
                x1={x(i - 1)}
                x2={x(i)}
                y1={y(rows[i - 1].reading!)}
                y2={y(r.reading)}
                stroke={colours[r.status]}
                strokeWidth="2"
              />
            )}
            {r.reading !== null && (
              <circle
                cx={x(i)}
                cy={y(r.reading)}
                r={i === idx ? 5 : 3}
                fill={colours[r.status]}
              />
            )}
          </g>
        ))}
        <text x="36" y="149">
          {time(rows[0].simulated_at)}
        </text>
        <text x="606" y="149" textAnchor="end">
          {time(rows.at(-1)!.simulated_at)} IST
        </text>
      </svg>
      <label>
        Inspect simulated minute{" "}
        <input
          type="range"
          min="0"
          max={rows.length - 1}
          value={idx}
          onChange={(e) => choose(+e.target.value)}
        />
      </label>
      <p>
        {time(selected.simulated_at)} IST ·{" "}
        {selected.reading === null
          ? "No sample"
          : selected.reading + " " + unit}{" "}
        · {selected.status}
      </p>
    </div>
  );
}
export function SensorPanel({ initial }: { initial: SensorFrame }) {
  const [frame, setFrame] = useState(initial),
    [stream, setStream] = useState("Connecting"),
    [now, setNow] = useState(Date.now);
  const [selected, select] = useState(
    new URLSearchParams(location.search).get("sensor") ?? "virtual-volume",
  );
  const [frozen, freeze] = useState<number | null>(null),
    [minutes, setMinutes] = useState(24);
  const [history, setHistory] = useState<History | null>(null),
    [error, setError] = useState(false),
    [revision, retry] = useState(0);
  const device =
    frame.devices.find((d) => d.id === selected) ?? frame.devices[0];
  const end = frozen ?? frame.tick;
  useEffect(() => {
    const source = new EventSource(
      "/api/v1/sensors/events?after=" + initial.tick,
    );
    source.onopen = () => setStream("Connected");
    source.onerror = () => setStream("Reconnecting");
    source.addEventListener("frame", (e) => {
      const next: SensorFrame = JSON.parse((e as MessageEvent).data);
      setFrame((last) => (next.tick > last.tick ? next : last));
    });
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => {
      source.close();
      window.clearInterval(timer);
    };
  }, [initial.tick]);
  useEffect(() => {
    const abort = new AbortController();
    fetch(
      "/api/v1/sensors/" +
        encodeURIComponent(device.id) +
        "/history?minutes=" +
        minutes +
        "&through=" +
        end,
      { signal: abort.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const res: History = await r.json();
        if (!abort.signal.aborted) {
          setHistory(res);
          setError(false);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, [device.id, end, minutes, revision]);
  const current = history?.sensor_id === device.id ? history : null;
  const counts = frame.devices.reduce(
    (n, d) => ({ ...n, [d.status]: n[d.status] + 1 }),
    { Healthy: 0, Offline: 0, Fault: 0, Anomaly: 0 },
  );
  return (
    <div className="env-panel sensor-panel">
      <section className="traffic-card sensor-header">
        <div className="eyebrow">
          <RadioTower size={16} /> Synthetic telemetry · Bengaluru
        </div>
        <h2>Network health</h2>
        <p>Simulation time · {date.format(new Date(frame.simulated_at))} IST</p>
        <p role="status">
          Event stream · {stream} · tick {frame.tick}
          {now - Date.parse(frame.emitted_at) > 20000
            ? " · clock idle, showing saved readings"
            : ""}
        </p>
        <div className="sensor-counts">
          {(Object.keys(counts) as Health[]).map((h) => (
            <div key={h}>
              <i style={{ background: colours[h] }} />
              <strong>{counts[h]}</strong>
              {h}
            </div>
          ))}
        </div>
      </section>
      <section className="traffic-card">
        <h2>Virtual instruments</h2>
        <small>
          Photos show examples of real instruments. All readings here are
          simulated.
        </small>
        <div className="sensor-bank">
          {frame.devices.map((d) => {
            return (
              <button
                key={d.id}
                aria-pressed={device.id === d.id}
                onClick={() => {
                  select(d.id);
                  freeze(null);
                }}
              >
                <InstrumentPhoto kind={d.kind} />
                <span>
                  {d.kind}
                  <small>{d.label}</small>
                </span>
                <b style={{ color: colours[d.status] }}>{d.status}</b>
              </button>
            );
          })}
        </div>
      </section>
      <section className="traffic-card">
        <InstrumentPhoto kind={device.kind} detailed />
        <div className="eyebrow">
          {device.kind} · {device.zone === "demo-east" ? "East" : "West"} study
          cell
        </div>
        <h2>{device.label}</h2>
        <div className="sensor-value">
          {device.last_value ?? "—"} <small>{device.unit}</small>
        </div>
        <p>
          Last received{" "}
          {device.last_seen
            ? date.format(new Date(device.last_seen)) + " IST"
            : "—"}{" "}
          · {device.status}
        </p>
        <p>
          Samples every {device.interval / 60} simulated min · {device.lat}° N,{" "}
          {device.lon}° E ·{" "}
          <a href={"/workspace?view=map&sensor=" + device.id}>
            Locate on city map
          </a>
        </p>
        <h3>Reading history</h3>
        <div className="traffic-filters">
          <label>
            History window{" "}
            <select
              value={minutes}
              onChange={(e) => setMinutes(+e.target.value)}
            >
              <option value="24">24 minutes</option>
              <option value="60">60 minutes</option>
              <option value="120">120 minutes</option>
            </select>
          </label>
          <button
            disabled={end < minutes}
            onClick={() => freeze(Math.max(0, end - minutes))}
          >
            Earlier readings
          </button>
          <button disabled={frozen === null} onClick={() => freeze(null)}>
            Return to latest
          </button>
        </div>
        {error ? (
          <p role="alert">
            History unavailable.{" "}
            <button onClick={() => retry((n) => n + 1)}>Retry history</button>
          </p>
        ) : current ? (
          <>
            <HistoryPlot
              key={device.id}
              rows={current.history}
              unit={device.unit}
            />
            <h3>Alerts in this window</h3>
            {current.alerts.length ? (
              <ul className="sensor-alerts">
                {current.alerts.map((a) => (
                  <li key={a.raised_at}>
                    <strong style={{ color: colours[a.reason] }}>
                      {a.reason}
                    </strong>{" "}
                    · {date.format(new Date(a.raised_at))} IST ·{" "}
                    {a.resolved_at
                      ? "Recovered " + time(a.resolved_at) + " IST"
                      : "Open at end of window"}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No alerts during these minutes.</p>
            )}
          </>
        ) : (
          <p>Loading sensor history…</p>
        )}
      </section>
      <details className="traffic-card">
        <summary>Generator and detection rules</summary>
        <p>
          {frame.generator}. One simulated minute advances every five seconds
          while the worker runs. Offline means two sampling intervals have
          elapsed without a reading. A negative speed triggers a fault. PM2.5
          above 80 μg/m³ triggers a scenario anomaly. These seven instruments
          and their alerts are simulated.
        </p>
      </details>
    </div>
  );
}
