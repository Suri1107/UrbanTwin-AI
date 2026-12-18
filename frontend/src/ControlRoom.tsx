import { useEffect, useState } from "react";
import { workspaceRequest } from "./workspaceRequest";
import { bengaluruTime } from "./bengaluruTime";
import { HealthPanel, type Monitor } from "./HealthPanel";
type Stats = {
  monitor?: Monitor;
  security?: {
    failed: number;
    denied: number;
    limited: number;
    lifetime_hours: number;
    secure_cookie: boolean;
  };
  recovery?: {
    state: string;
    size: number | null;
    tables: number | null;
    failure: number | null;
  };
  active: number;
  size: string;
  revision: string;
  version: string;
  environment: string;
  requests: number;
  errors: number;
  client_errors: number;
  p95: number | null;
  backup: number | null;
  heartbeat: number | null;
  sessions: {
    id: number;
    email: string;
    total: number;
    latest: string;
    own: boolean;
  }[];
  tables: { name: string; estimate: number; size: string }[];
};
export default function ControlRoom({ view }: { view: string }) {
  const [data, set] = useState<Stats>(),
    [msg, note] = useState(""),
    [revision, reload] = useState(0),
    [filter, search] = useState("");
  useEffect(() => {
    const c = new AbortController();
    let pending = false;
    async function read() {
      if (pending) return;
      pending = true;
      try {
        const r = await workspaceRequest(
          "admin/operations" +
            (view === "health"
              ? "?health=true"
              : view === "backup"
                ? "?backup=true"
                : ""),
          {
            signal: AbortSignal.any([c.signal, AbortSignal.timeout(12000)]),
          },
        );
        if (!r.ok) throw Error();
        const d = await r.json();
        if (!c.signal.aborted) {
          set(d);
          note((previous) =>
            previous.startsWith("Owner data unavailable") ||
            previous.startsWith("Health check unavailable")
              ? ""
              : previous,
          );
        }
      } catch {
        if (!c.signal.aborted) {
          set(undefined);
          note(
            view === "health"
              ? "Health check unavailable. Check the API and database, then refresh."
              : "Owner data unavailable. Refresh or sign in again.",
          );
        }
      } finally {
        pending = false;
      }
    }
    void read();
    const timer = setInterval(() => {
      if (!document.hidden) void read();
    }, 30000);
    return () => {
      clearInterval(timer);
      c.abort();
    };
  }, [revision, view]);
  async function revoke(id: number) {
    if (
      !confirm(
        "Sign out account #" +
          id +
          " on all devices except this owner session?",
      )
    )
      return;
    try {
      const r = await workspaceRequest("admin/revoke/" + id, {
        method: "POST",
      });
      if (!r.ok) throw Error();
      note("Sessions ended · " + (await r.json()).ended);
      reload((x) => x + 1);
    } catch {
      note("Could not revoke sessions.");
    }
  }
  const time = (n: number | null) =>
    n ? bengaluruTime(new Date(n * 1000).toISOString()) : "No local record";
  return (
    <div className="journey">
      <section>
        <button
          onClick={() => {
            note("");
            reload((n) => n + 1);
          }}
        >
          Refresh
        </button>{" "}
        <small>Updates every 30 seconds</small>
        {msg && <p role="status">{msg}</p>}
        {data && (
          <>
            {view === "security" && (
              <>
                <h2>Sign-in security</h2>
                {data.security && (
                  <>
                    <p>
                      Sign-in responses in the last {data.requests} API requests
                      on this process · resets on restart
                    </p>
                    <div className="health-cards">
                      {Object.entries({
                        "Incorrect credentials": data.security.failed,
                        "Access denied": data.security.denied,
                        "Rate limited": data.security.limited,
                      }).map(([label, count]) => (
                        <article
                          key={label}
                          data-tone={count ? "alert" : "good"}
                        >
                          <strong>{label}</strong>
                          <b>{count}</b>
                        </article>
                      ))}
                    </div>
                    <p>
                      Session lifetime · {data.security.lifetime_hours} hours ·
                      HttpOnly · SameSite Strict
                    </p>
                    <p>
                      {data.security.secure_cookie
                        ? "Secure cookie enabled"
                        : "Secure cookie disabled · Use HTTPS before public deployment."}
                    </p>
                  </>
                )}
                <h3>Registered accounts with valid sessions</h3>
                <p>
                  Sign out a user on all devices. Your current owner session
                  stays open.
                </p>
                {data.sessions.map((s) => (
                  <div key={s.id} className="journey-row">
                    <span>
                      {s.email} · {s.total}
                      <br />
                      <small>Latest login · {bengaluruTime(s.latest)}</small>
                    </span>
                    <button onClick={() => revoke(s.id)}>
                      {s.own ? "End other sessions" : "Sign out user"}
                    </button>
                  </div>
                ))}
              </>
            )}
            {view === "live" && (
              <>
                <h2>{data.active} active accounts</h2>
                <p>
                  Distinct registered users with recorded activity in the past
                  five minutes. Anonymous demos are excluded.
                </p>
                <a href="/admin?view=activity">View latest activity ↗</a>
                <p>
                  <a href="/admin">Daily trends and most visited tabs ↗</a>
                </p>
              </>
            )}
            {view === "warehouse" && (
              <>
                <h2>Database · {data.size}</h2>
                <input
                  aria-label="Filter tables"
                  placeholder="Filter tables"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
                <p>
                  Estimated row counts from PostgreSQL · Size includes indexes
                </p>
                {data.tables
                  .filter((x) => x.name.includes(filter.toLowerCase()))
                  .map((x) => (
                    <div className="journey-row" key={x.name}>
                      <span>{x.name}</span>
                      <b>
                        ~{x.estimate} rows · {x.size}
                      </b>
                    </div>
                  ))}
                <a href="/admin?view=pipeline">Inspect pipeline records ↗</a>
              </>
            )}
            {view === "health" && (
              <>
                {data.monitor ? (
                  <HealthPanel monitor={data.monitor} />
                ) : (
                  <p role="alert">Detailed checks unavailable.</p>
                )}
                <h3>Request totals</h3>
                <p>
                  Last {data.requests} requests on this process · Up to 500
                  since restart
                </p>
                {Object.entries({
                  "Server errors (5xx)": data.errors,
                  "Client responses (4xx)": data.client_errors,
                  "95th percentile response time":
                    data.p95 === null ? "—" : data.p95 + " ms",
                }).map(([k, v]) => (
                  <div className="journey-row" key={k}>
                    {k}
                    <strong>{v}</strong>
                  </div>
                ))}
              </>
            )}
            {view === "backup" && (
              <>
                <h2>Daily database backup</h2>
                <div className="health-cards">
                  <article
                    data-tone={
                      data.recovery?.state === "Verified" ? "good" : "alert"
                    }
                  >
                    <strong>Archive checksum</strong>
                    <b>{data.recovery?.state ?? "Unavailable"}</b>
                    {data.recovery?.size != null && (
                      <small>
                        {(data.recovery.size / 1048576).toFixed(2)} MiB ·
                        SHA-256
                      </small>
                    )}
                  </article>
                  <article>
                    <strong>Recovery drill</strong>
                    <b>
                      {data.recovery?.tables
                        ? data.recovery.tables + " tables matched"
                        : "No verified table count"}
                    </b>
                    <small>
                      Temporary restore · sessions and login counters excluded
                    </small>
                  </article>
                </div>
                <p>Last verified restore · {time(data.backup)}</p>
                <p>Hourly worker check · {time(data.heartbeat)}</p>
                {data.recovery?.failure && (
                  <p role="alert">
                    Backup check failed at {time(data.recovery.failure)}. Check
                    the worker logs.
                  </p>
                )}
                <strong role="status">
                  {data.recovery?.state !== "Verified" || data.recovery.failure
                    ? "Recovery needs attention · Check the backup worker"
                    : !data.heartbeat ||
                        Date.now() / 1000 - data.heartbeat > 3900
                      ? "Worker overdue or unavailable"
                      : !data.backup ||
                          data.backup > Date.now() / 1000 ||
                          Date.now() / 1000 - data.backup > 90000
                        ? "Backup overdue"
                        : "Verification current"}
                </strong>
                <p>
                  Recovery checks use a separate database. Follow
                  docs/DATABASE.md for manual recovery. Archives stay on this
                  machine. A drive failure could destroy both the database and
                  its backups.
                </p>
              </>
            )}
            {view === "release" && (
              <>
                <h2>Running build · {data.version}</h2>
                <div className="journey-row">
                  Environment<b>{data.environment}</b>
                </div>
                <div className="journey-row">
                  Schema<b>{data.revision}</b>
                </div>
                <div className="journey-row">
                  HTTPS on this page
                  <b>{location.protocol === "https:" ? "Yes" : "No"}</b>
                </div>
                <p>
                  Review HTTPS, backup freshness and API performance before
                  public release.
                </p>
                <a href="/admin?view=health">Inspect performance ↗</a>
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
