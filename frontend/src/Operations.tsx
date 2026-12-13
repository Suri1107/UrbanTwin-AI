import { useEffect, useState } from "react";
import { bengaluruTime } from "./bengaluruTime";
import { workspaceRequest } from "./workspaceRequest";

type Api = <T>(
  path: string,
  method?: string,
  body?: unknown,
  signal?: AbortSignal,
) => Promise<T>;
type Feed = {
  feed: string;
  fetched_at: string | null;
  attempted_at: string | null;
  ok: boolean | null;
  requested_at: string | null;
};
type Monitor = {
  bronze: number;
  silver: number;
  gold: number;
  total: number;
  written: number;
  duplicates: number;
  rejected: number;
  missing: number;
  quality: number | null;
  failed: number;
  running: number;
  last_success: string | null;
  checked_at: string;
  feeds: Feed[] | null;
};
type Report = { id: number; created_at: string };

export function PipelineMonitor({ api, demo }: { api: Api; demo: boolean }) {
  const [m, set] = useState<Monitor | null>(null),
    [message, note] = useState(""),
    [busy, wait] = useState(false),
    [revision, reload] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    async function read() {
      try {
        const data = await api<Monitor>(
          "pipelines/monitor",
          "GET",
          undefined,
          ctrl.signal,
        );
        if (!ctrl.signal.aborted) set(data);
      } catch {
        if (!ctrl.signal.aborted)
          note("Pipeline status unavailable. Refresh to retry.");
      }
    }
    void read();
    const timer = setInterval(() => {
      if (!document.hidden) void read();
    }, 30000);
    return () => {
      clearInterval(timer);
      ctrl.abort();
    };
  }, [api, revision]);
  async function refresh() {
    wait(true);
    try {
      const response = await api<{ queued: boolean }>(
        "pipelines/refresh",
        "POST",
      );
      note(
        response.queued
          ? "Queued for the next environment worker check."
          : "No new request needed. Feeds may be pending or refreshed within five minutes.",
      );
      reload((n) => n + 1);
    } catch {
      note("Could not request a refresh. Try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <section className="traffic-card">
      <h2>Pipeline monitor</h2>
      {m && (
        <>
          <div className="monitor-flow">
            {(
              [
                ["Bronze", m.bronze, "original downloads"],
                ["Silver", m.silver, "validated hours"],
                ["Gold", m.gold, "daily summaries"],
              ] as const
            ).map(([title, n, unit]) => (
              <div key={title}>
                <span>{title}</span>
                <strong>{n.toLocaleString("en-IN")}</strong>
                {unit}
              </div>
            ))}
          </div>
          <h3>
            {m.quality == null ? "Awaiting input" : m.quality + "% accepted"} ·{" "}
            {m.total} input records
          </h3>
          <p>
            {m.written} written · {m.rejected} rejected ({m.missing} missing
            values) · {m.duplicates} duplicates
          </p>
          <small>
            Acceptance rate excludes duplicates. Last successful run ·{" "}
            {m.last_success ? bengaluruTime(m.last_success) : "None yet"}
          </small>
          <p>
            {m.running} running · {m.failed} failed · Checked{" "}
            {bengaluruTime(m.checked_at)}
          </p>
          <h3>Hourly environmental feeds</h3>
          {m.feeds?.map((f) => (
            <p key={f.feed}>
              {f.feed === "air" ? "Air quality" : "Weather"} ·{" "}
              {f.requested_at
                ? "Refresh queued"
                : f.ok === false
                  ? "Latest attempt failed"
                  : !f.attempted_at
                    ? "No scheduled attempt recorded"
                    : Date.parse(m.checked_at) - Date.parse(f.attempted_at) >
                        70 * 60000
                      ? "Refresh overdue"
                      : "Last attempt succeeded"}{" "}
              ·{" "}
              {f.fetched_at
                ? "Saved " + bengaluruTime(f.fetched_at)
                : "No download"}
            </p>
          )) ?? <p>No feeds recorded.</p>}
          {!demo && (
            <button disabled={busy} onClick={refresh}>
              Request weather and air refresh
            </button>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

export function Reports({ api }: { api: Api }) {
  const [items, set] = useState<Report[] | null>(null),
    [busy, wait] = useState(false),
    [message, note] = useState(""),
    [revision, reload] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    api<Report[]>("reports", "GET", undefined, c.signal)
      .then((data) => {
        if (!c.signal.aborted) set(data);
      })
      .catch(() => {
        if (!c.signal.aborted) note("Report history unavailable.");
      });
    return () => c.abort();
  }, [api, revision]);
  async function generate() {
    wait(true);
    note("");
    try {
      await api("reports", "POST");
      reload((n) => n + 1);
    } catch {
      note("Report could not be saved. Try again.");
    } finally {
      wait(false);
    }
  }
  async function download(id: number, fmt: string) {
    note("");
    try {
      const response = await workspaceRequest("reports/" + id + "/" + fmt, {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "bengaluru-" + id + "." + fmt;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      note("Download unavailable. Try again or reload history.");
    }
  }
  return (
    <section className="traffic-card">
      <h2>Bengaluru study report</h2>
      <p>
        Save the latest traffic, environment, sensor and pipeline results
        alongside your latest simulation and forecast evaluation.
      </p>
      <div className="report-actions">
        <button disabled={busy} onClick={generate}>
          {busy ? "Saving…" : "Generate report"}
        </button>
      </div>
      {message && (
        <p role="alert">
          {message}{" "}
          <button
            onClick={() => {
              note("");
              reload((n) => n + 1);
            }}
          >
            Reload history
          </button>
        </p>
      )}
      {items?.length === 0 && <p>No reports saved yet.</p>}
      <div aria-live="polite">
        {items?.map((item) => (
          <article className="report-actions" key={item.id}>
            <strong>
              #{item.id} · {bengaluruTime(item.created_at)}
            </strong>
            {["pdf", "csv", "json"].map((fmt) => (
              <a
                key={fmt}
                href={"/api/v1/reports/" + item.id + "/" + fmt}
                onClick={(event) => {
                  event.preventDefault();
                  void download(item.id, fmt);
                }}
                download
              >
                {fmt.toUpperCase()}
              </a>
            ))}
          </article>
        ))}
      </div>
    </section>
  );
}
