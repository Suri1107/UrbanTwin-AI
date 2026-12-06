import { useEffect, useState } from "react";
import { ArrowDownToLine, ChevronRight } from "lucide-react";

type Summary = {
  source_id: string;
  zone_id: string;
  zone_name: string;
  day: string;
  metric: string;
  unit: string;
  provenance: string;
  mean_value: number;
  total: number;
  hours: number;
};
type Hour = {
  observed_at: string;
  value: number;
  run_id: number;
  download_id: number;
  raw_index: number;
  sha256: string;
  fetched_at: string;
  request_url: string;
};
type Run = {
  id: number;
  source_id: string;
  status: string;
  mode: string;
  started_at: string;
  duration_seconds: number | null;
  records_read: number;
  records_written: number;
  duplicates: number;
  rejected: number;
  error_message: string | null;
  download_id: number | null;
  watermark: string | null;
};
type Audit = {
  run: Run;
  checks: { rule: string; failures: number }[];
  quarantine: { raw_index: number; reason: string }[];
};
const format = (value: number) =>
  value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const sourceNames: Record<string, string> = {
  "open-meteo-weather": "Open-Meteo weather",
  "cams-air": "Open-Meteo / CAMS air quality",
};
const checks: Record<string, string> = {
  invalid_hour: "UTC hourly timestamps",
  missing_value: "Missing values",
  invalid_number: "Numeric values",
  outside_range: "Plausible range",
  conflicting_value: "Conflicting hourly values",
};
function useData<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setData(null);
    setError(false);
    const timer = window.setTimeout(() => controller.abort(), 10000);
    fetch("/api/v1/pipelines/" + path, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [path]);
  return { data, error };
}

function RunAudit({ id }: { id: number }) {
  const { data, error } = useData<Audit>("runs/" + id);
  if (!data)
    return (
      <p role="status">
        {error
          ? "Run details unavailable. Refresh to retry."
          : "Loading run details…"}
      </p>
    );
  const r = data.run;
  return (
    <div className="audit-box">
      <h3>Validation · run {id}</h3>
      <p>
        {sourceNames[r.source_id]} · {r.mode} · {r.status} · {r.records_read}{" "}
        input rows
      </p>
      <p>
        {r.records_written} written · {r.duplicates} duplicates · {r.rejected}{" "}
        quarantined
      </p>
      {r.error_message && <p>{r.error_message}</p>}
      {data.checks.map((c) => (
        <span className="check-result" key={c.rule}>
          {checks[c.rule] || c.rule}: {c.failures} flagged
        </span>
      ))}
      {data.quarantine.length > 0 && (
        <details>
          <summary>Quarantined rows ({data.quarantine.length})</summary>
          <ul>
            {data.quarantine.map((q) => (
              <li key={q.raw_index}>
                Raw index {q.raw_index} · {checks[q.reason] || q.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      {r.download_id && (
        <a href={"/api/v1/pipelines/downloads/" + r.download_id}>
          Download run input
        </a>
      )}
    </div>
  );
}

function HourlyProfile({ hours, unit }: { hours: Hour[]; unit: string }) {
  const byHour = new Map(
    hours.map((row) => [new Date(row.observed_at).getUTCHours(), row.value]),
  );
  const [hour, setHour] = useState(() => Math.min(...byHour.keys()));
  const values = hours.map((row) => row.value);
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values);
  const span = high - low || 1;
  const time = String(hour).padStart(2, "0") + ":00 UTC";
  const reading = byHour.get(hour);
  const label =
    time +
    " · " +
    (reading === undefined
      ? "No accepted record"
      : format(reading) + " " + unit);
  return (
    <div className="profile">
      <header>
        <h4>Hourly profile</h4>
        <output htmlFor="profile-hour">{label}</output>
      </header>
      <div className="hour-plot">
        {[...byHour].map(([h, v]) => (
          <span
            key={h}
            aria-hidden="true"
            className={h === hour ? "current-hour" : undefined}
            style={{
              left: ((h + 0.12) / 24) * 100 + "%",
              bottom: ((Math.min(v, 0) - low) / span) * 100 + "%",
              height: "max(2px, " + (Math.abs(v) / span) * 100 + "%)",
            }}
          />
        ))}
        <input
          id="profile-hour"
          type="range"
          min="0"
          max="23"
          value={hour}
          aria-label="Explore hourly values"
          aria-valuetext={label}
          onChange={(e) => setHour(Number(e.target.value))}
          onPointerMove={(e) => {
            if (e.pointerType === "mouse" && !e.buttons) {
              const box = e.currentTarget.getBoundingClientRect();
              setHour(
                Math.max(
                  0,
                  Math.min(
                    23,
                    Math.floor((24 * (e.clientX - box.left)) / box.width),
                  ),
                ),
              );
            }
          }}
        />
      </div>
      <div className="profile-axis" aria-hidden="true">
        <span>00:00</span>
        <span>12:00</span>
        <span>23:00 UTC</span>
      </div>
    </div>
  );
}

function Lineage({ summary: s }: { summary: Summary }) {
  const params = new URLSearchParams({
    day: s.day,
    source_id: s.source_id,
    zone_id: s.zone_id,
  });
  const { data: hours, error } = useData<Hour[]>("lineage?" + params);
  if (!hours)
    return (
      <p role="status">
        {error
          ? "Source records unavailable. Refresh to retry."
          : "Loading source records…"}
      </p>
    );
  if (!hours.length)
    return <p>No accepted hourly records for this selection.</p>;
  const inputs = [...new Map(hours.map((h) => [h.run_id, h])).values()];
  const sum = hours.reduce((total, h) => total + h.value, 0);
  return (
    <div className="lineage">
      <h3>How this mean was calculated</h3>
      <p>Sum of accepted hourly values ÷ number of accepted hours</p>
      <strong>
        {format(sum)} ÷ {hours.length} = {format(sum / hours.length)} {s.unit}
      </strong>
      <p>
        {s.day} UTC · {s.zone_name} · {s.provenance} ·{" "}
        {sourceNames[s.source_id]}
      </p>
      <HourlyProfile hours={hours} unit={s.unit} />
      {inputs.map((h) => (
        <div key={h.run_id} className="raw-input">
          <h4>Bronze download {h.download_id}</h4>
          <a href={"/api/v1/pipelines/downloads/" + h.download_id}>
            <ArrowDownToLine size={15} /> Original JSON
          </a>
          <a href={h.request_url} target="_blank" rel="noreferrer">
            Provider request ↗
          </a>
          <p>
            Fetched {new Date(h.fetched_at).toISOString()}
            <br />
            SHA-256 <code>{h.sha256}</code>
          </p>
          <RunAudit id={h.run_id} />
        </div>
      ))}
      <details>
        <summary>Silver hourly records ({hours.length})</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Time (UTC)</th>
                <th>Value ({s.unit})</th>
                <th>Download</th>
                <th>Raw index</th>
              </tr>
            </thead>
            <tbody>
              {hours.map((h) => (
                <tr key={h.observed_at}>
                  <td>{new Date(h.observed_at).toISOString().slice(11, 16)}</td>
                  <td>{h.value}</td>
                  <td>{h.download_id}</td>
                  <td>{h.raw_index}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function PipelinePanel() {
  const summaries = useData<Summary[]>("summaries");
  const history = useData<Run[]>("runs");
  const [selectedDay, setDay] = useState("");
  const [selectedSource, setSource] = useState("");
  const [audit, setAudit] = useState<number | null>(null);
  const days = [...new Set(summaries.data?.map((s) => s.day))];
  const day = selectedDay || days[0] || "";
  const items = summaries.data?.filter((s) => s.day === day) || [];
  const selected = items.find((s) => s.source_id === selectedSource);
  return (
    <section id="pipeline" aria-labelledby="pipeline-title">
      <div className="section-head">
        <div>
          <div className="eyebrow">DATA ENGINEERING</div>
          <h2 id="pipeline-title">Pipeline evidence</h2>
        </div>
        {days.length > 0 && (
          <label>
            Day (UTC){" "}
            <select
              value={day}
              onChange={(e) => {
                setDay(e.target.value);
                setSource("");
              }}
            >
              {days.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {summaries.error ? (
        <p>Daily summaries unavailable. Refresh to retry.</p>
      ) : !summaries.data ? (
        <p>Loading daily summaries…</p>
      ) : items.length === 0 ? (
        <p>Awaiting the first validated batch.</p>
      ) : (
        <>
          <p className="provenance">
            Daily means from the weather and air-quality model grids for the
            West study cell. Select a value to trace its inputs.
          </p>
          <p className="data-credit">
            Data from <a href="https://open-meteo.com/">Open-Meteo</a> and the{" "}
            <a href="https://atmosphere.copernicus.eu/">
              Copernicus Atmosphere Monitoring Service
            </a>{" "}
            ·{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
          </p>
          <div className="summary-grid">
            {items.map((s) => (
              <button
                className="summary-card"
                key={s.source_id}
                aria-expanded={selected === s}
                onClick={() => setSource(selected === s ? "" : s.source_id)}
              >
                <span>{s.metric}</span>
                <strong>
                  {format(s.mean_value)} <small>{s.unit}</small>
                </strong>
                <span>
                  {s.hours}/24 hours · {s.provenance} <ChevronRight size={15} />
                </span>
              </button>
            ))}
          </div>
          {selected && (
            <Lineage key={day + selectedSource} summary={selected} />
          )}
        </>
      )}
      <h3>Recent pipeline runs</h3>
      {history.error ? (
        <p>Run history unavailable. Refresh to retry.</p>
      ) : !history.data ? (
        <p>Loading history…</p>
      ) : !history.data.length ? (
        <p>No recorded executions.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Run</th>
                <th>Source</th>
                <th>Started (UTC)</th>
                <th>Status</th>
                <th>Written</th>
                <th>Duplicates</th>
                <th>Rejected</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              {history.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button
                      onClick={() => setAudit(audit === r.id ? null : r.id)}
                      aria-expanded={audit === r.id}
                    >
                      Run {r.id}
                    </button>
                  </td>
                  <td>{sourceNames[r.source_id]}</td>
                  <td>
                    {new Date(r.started_at)
                      .toISOString()
                      .slice(0, 19)
                      .replace("T", " ")}
                  </td>
                  <td>{r.status}</td>
                  <td>{r.records_written}</td>
                  <td>{r.duplicates}</td>
                  <td>{r.rejected}</td>
                  <td>
                    {r.duration_seconds === null
                      ? "—"
                      : format(r.duration_seconds) + " s"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {audit !== null && <RunAudit key={audit} id={audit} />}
    </section>
  );
}
