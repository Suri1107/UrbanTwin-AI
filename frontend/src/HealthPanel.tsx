import { bengaluruTime } from "./bengaluruTime";
import "./health.css";

export type Monitor = {
  checked_at: string;
  checks: {
    name: string;
    status: string;
    stamp: string | null;
    detail: string;
  }[];
  routes: {
    path: string;
    count: number;
    errors: number;
    last_error: string | null;
    p95: number;
  }[];
};

function tone(status: string) {
  if (["Succeeded", "Current"].includes(status)) return "good";
  if (["Running", "Idle"].includes(status)) return "neutral";
  return "alert";
}

export function HealthPanel({ monitor }: { monitor: Monitor }) {
  const issues = monitor.checks.filter(
    (c) => tone(c.status) === "alert",
  ).length;
  const routes = monitor.routes.filter((r) => r.errors).length;
  return (
    <div className="health-panel">
      <h2>Data & API health</h2>
      <small>
        Checked {bengaluruTime(monitor.checked_at)} · Times below show the
        latest available data or run.
      </small>
      <p
        role="status"
        className="health-summary"
        data-tone={issues + routes ? "alert" : "good"}
      >
        {issues} data alerts · {routes} API routes with server errors
      </p>
      <div className="health-cards">
        {monitor.checks.map((c) => (
          <article key={c.name} data-tone={tone(c.status)}>
            <strong>{c.name}</strong>
            <b>{c.status}</b>
            <p>{c.detail}</p>
            {c.stamp && <small>{bengaluruTime(c.stamp)}</small>}
          </article>
        ))}
      </div>
      <details>
        <summary>How these checks work</summary>
        <p>
          Saved weather and air models are overdue after 75 minutes. We check
          current-hour coverage and field ranges across five sites. Passing
          these checks does not verify local conditions.
        </p>
        <p>
          Virtual sensors are overdue after 30 seconds. Metro checks use daily
          timetable validity. Bus observations expire after 20 minutes and
          refresh on route requests. Idle means no sample is available.
        </p>
      </details>
      <h3>Recent API requests</h3>
      <p>
        Routes with 5xx errors appear first. Response time covers the time to
        response headers on this API process.
      </p>
      <div
        className="health-scroll"
        tabIndex={0}
        role="region"
        aria-label="Route performance"
      >
        <table>
          <thead>
            <tr>
              <th>API route</th>
              <th>Calls</th>
              <th>5xx</th>
              <th>95th percentile</th>
              <th>Last server error</th>
            </tr>
          </thead>
          <tbody>
            {monitor.routes.map((r) => (
              <tr key={r.path}>
                <td>{r.path}</td>
                <td>{r.count}</td>
                <td data-tone={r.errors ? "alert" : "neutral"}>{r.errors}</td>
                <td>{r.p95} ms</td>
                <td>{r.last_error ? bengaluruTime(r.last_error) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!monitor.routes.length && <p>Waiting for requests.</p>}
      </div>
    </div>
  );
}
