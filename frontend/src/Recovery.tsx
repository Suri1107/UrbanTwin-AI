import { useState, useEffect } from "react";
import { api, message } from "./workspaceApi";
import { bengaluruTime } from "./bengaluruTime";

type Run = {
  id: number;
  source_id: string;
  requested_day: string | null;
  status: string;
  changes: number | null;
};
type Job = {
  run_id: number;
  source_id: string;
  requested_day: string | null;
  download_id: number | null;
  state: "open" | "queued" | "running" | "resolved";
  attempts: number;
  changed: string;
  last_run: number | null;
  detail: string | null;
  error_message: string | null;
  last_error: string | null;
  reasons: { reason: string; total: number }[] | null;
};
type Report = {
  run: number;
  source: string;
  day: string | null;
  bronze: number | null;
  read: number;
  written: number;
  duplicates: number;
  stored: number;
  hours: number;
  rejected: number;
  gold: { hours: number; mean: number } | null;
  mean: number | null;
  missing: number[];
  mismatches: number[];
  issues: string[];
  drift: string[] | null;
};

function Audit({ report: r }: { report: Report }) {
  return (
    <div className="recovery-audit">
      <h3>Data reconciliation · #{r.run}</h3>
      <div className="hub-stages">
        <article>
          <small>Bronze · Source rows</small>
          <strong>{r.bronze ?? "—"}</strong>
          {r.read} read
        </article>
        <article>
          <small>Silver · Run inserts</small>
          <strong>{r.stored}</strong>
          {r.written} reported
        </article>
        <article>
          <small>Gold · Daily hours</small>
          <strong>{r.gold?.hours ?? "—"} / 24</strong>
          {r.day ?? "Unknown date"} UTC
        </article>
      </div>
      <p>
        {r.written} written + {r.duplicates} duplicates + {r.rejected}{" "}
        quarantined · {r.read} read
      </p>
      <p>
        Daily mean · Silver {r.mean?.toFixed(3) ?? "—"} / Gold{" "}
        {r.gold?.mean?.toFixed(3) ?? "—"}
      </p>
      {r.issues.length ? (
        <ul>
          {r.issues.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      ) : (
        <b className="recovery-ok">
          Counts, source values and daily summary match
        </b>
      )}
      {!!r.missing.length && r.day && (
        <p>
          Missing hours UTC ·{" "}
          {r.missing.map((n) => String(n).padStart(2, "0") + ":00").join(", ")}
        </p>
      )}
      {!!r.mismatches.length && (
        <p>Source row indices to inspect · {r.mismatches.join(", ")}</p>
      )}
      <h3>Schema drift</h3>
      {r.drift === null ? (
        <p>No document to inspect.</p>
      ) : r.drift.length ? (
        <ul>
          {r.drift.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      ) : (
        <p className="recovery-ok">Matches the registered hourly contract</p>
      )}
    </div>
  );
}
export default function Recovery() {
  const [runs, list] = useState<Run[]>(),
    [jobs, queue] = useState<Job[]>([]),
    [selected, pick] = useState(0),
    [report, show] = useState<Report>(),
    [revision, reload] = useState(0),
    [busy, setBusy] = useState(false),
    [status, note] = useState(""),
    [failure, fail] = useState(""),
    [auditError, error] = useState("");
  const id = selected || runs?.[0]?.id;
  const pending = jobs.some(
    (j) => j.state === "queued" || j.state === "running",
  );
  useEffect(() => {
    const ctl = new AbortController();
    async function load() {
      try {
        const [history, items] = await Promise.all([
          api<Run[]>("admin/reconcile", "GET", undefined, ctl.signal),
          api<Job[]>("admin/recovery", "GET", undefined, ctl.signal),
        ]);
        if (!ctl.signal.aborted) {
          list(history);
          queue(items);
          fail("");
        }
      } catch (e) {
        if (!ctl.signal.aborted) fail(message(e));
      }
    }
    void load();
    const timer = window.setInterval(load, pending ? 4000 : 30000);
    return () => {
      ctl.abort();
      clearInterval(timer);
    };
  }, [revision, pending]);
  const latest = runs?.[0]?.id;
  const runStatus = runs?.find((r) => r.id === id)?.status;
  useEffect(() => {
    if (!id) return;
    const ctl = new AbortController();
    error("");
    show(undefined);
    api<Report>("admin/reconcile/" + id, "GET", undefined, ctl.signal)
      .then((r) => {
        if (!ctl.signal.aborted) show(r);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) error(message(e));
      });
    return () => ctl.abort();
  }, [id, revision, latest, runStatus, pending]);
  async function retry(job: Job, method: "replay" | "fetch") {
    setBusy(true);
    try {
      await api("admin/recovery/" + job.run_id + "/" + method, "POST");
      note("Queued run #" + job.run_id + ". Results update automatically.");
    } catch (e) {
      note(message(e));
    } finally {
      setBusy(false);
      reload((n) => n + 1);
    }
  }
  const unresolved = jobs.filter((j) => j.state !== "resolved").length;
  return (
    <>
      <div className="owner-row">
        <label>
          Inspect run{" "}
          <select
            aria-label="Inspect pipeline run"
            value={id ?? ""}
            onChange={(e) => pick(+e.target.value)}
          >
            {runs?.map((r) => (
              <option key={r.id} value={r.id}>
                #{r.id} · {r.source_id} · {r.requested_day ?? "Unknown day"} ·{" "}
                {r.status}
                {r.changes ? " · Schema changes" : ""}
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => reload((n) => n + 1)}>Refresh checks</button>
      </div>
      {failure && <p role="alert">{failure}</p>}
      {runs && !runs.length ? (
        <p>No pipeline runs available.</p>
      ) : report && report.run === id ? (
        <Audit report={report} />
      ) : (
        <p>{auditError || (!failure && "Checking records…")}</p>
      )}
      <div className="owner-row">
        <h3>Dead-letter queue · {unresolved} unresolved</h3>
        <small>{jobs.length - unresolved} resolved</small>
      </div>
      <p>
        Replay checks the original download again. Fetch requests the same UTC
        day from the registered provider. Both preserve the original and skip
        matching rows.
      </p>
      <p role="status">{status}</p>
      {runs && !jobs.length && !failure && (
        <p>No failed or quarantined loads.</p>
      )}
      {jobs.map((j) => (
        <article className="recovery-job" key={j.run_id}>
          <div className="owner-row">
            <b>
              #{j.run_id} · {j.source_id} ·{" "}
              {j.requested_day ?? "Date unavailable"}
            </b>
            <strong>{j.state}</strong>
          </div>
          <p>
            {j.error_message}{" "}
            {j.reasons
              ?.map((x) => x.reason.replaceAll("_", " ") + " × " + x.total)
              .join(" · ")}
          </p>
          <small>
            {j.attempts} retries · {bengaluruTime(j.changed)} ·{" "}
            {j.last_error || j.detail}
          </small>
          <div className="hub-tools">
            <button onClick={() => pick(j.run_id)}>Inspect #{j.run_id}</button>
            {j.last_run && (
              <button onClick={() => pick(j.last_run!)}>
                Result #{j.last_run}
              </button>
            )}
            {j.state === "open" && (
              <>
                {j.download_id && (
                  <button
                    disabled={busy || !!failure}
                    onClick={() => retry(j, "replay")}
                  >
                    Replay original
                  </button>
                )}
                {j.requested_day ? (
                  <button
                    disabled={busy || !!failure}
                    onClick={() => retry(j, "fetch")}
                  >
                    Fetch and retry
                  </button>
                ) : (
                  <span>No stored date. Run a dated import from the CLI.</span>
                )}
              </>
            )}
          </div>
        </article>
      ))}
    </>
  );
}
