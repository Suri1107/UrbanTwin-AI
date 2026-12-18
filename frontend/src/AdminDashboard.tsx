import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  LogIn,
  MousePointerClick,
  RefreshCw,
  UserCheck,
  Users,
} from "lucide-react";
import { workspaceRequest } from "./workspaceRequest";
import { bengaluruTime } from "./bengaluruTime";
import "./admin.css";
import Engagement, { type EngagementData } from "./Engagement";

type Labels = Record<string, string>;
type Day = { day: string; visits: number; active: number; logins: number };
type Summary = {
  engagement?: EngagementData;
  as_of: string;
  registered: number;
  active: number;
  visits: number;
  logins: number;
  daily: Day[];
  tabs: { tab: string; total: number }[];
  actions: { kind: string; total: number }[];
  accounts: {
    id: number;
    display_name: string;
    email: string;
    created_at: string;
    admin: boolean;
    visits: number;
    last_login: string | null;
    last_seen: string | null;
  }[];
  event_count: number;
  events: {
    id: number;
    user_id: number | null;
    email: string | null;
    kind: string;
    tab: string | null;
    created_at: string;
  }[];
};
const names: Labels = {
  signup: "Account created",
  signin: "Signed in",
  signout: "Signed out",
  demo: "Demo opened",
  metro_trip: "Metro trip planned",
  guide_place: "Guide place selected",
  preferences: "Preferences saved",
  route: "Road route calculated",
  simulation: "Simulation saved",
  question: "Copilot question answered",
  report: "Report created",
  export: "Report exported",
};
const palette = [
  "#74dfcb",
  "#ffba75",
  "#bfa4ff",
  "#ff88a6",
  "#88c7ff",
  "#ecdb7b",
];
const color = (i: number) => palette[i % palette.length];
const count = (n: number) => n.toLocaleString("en-IN");
const ranges = [7, 30, 90];
const pageSize = 25;
const columns = [
  ["registered", "Registered accounts", Users],
  ["active", "Active accounts", UserCheck],
  ["visits", "Tab visits", MousePointerClick],
  ["logins", "Sign-ins", LogIn],
] as const;
const shortDate = (s: string) =>
  new Date(s + "T00:00:00Z").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });

function Trend({ days }: { days: Day[] }) {
  const [metric, setMetric] = useState<"visits" | "active" | "logins">(
    "visits",
  );
  const [selected, select] = useState<string>();
  const index = days.findIndex((d) => d.day === selected);
  const current = index < 0 ? days.length - 1 : index;
  const max = Math.max(1, ...days.map((d) => d[metric]));
  const x = (i: number) => (1000 * i) / (days.length - 1);
  const y = (v: number) => 180 - (168 * v) / max;
  const points = days.map((d, i) => [x(i), y(d[metric])].join(",")).join(" ");
  return (
    <section className="owner-panel owner-trend">
      <div className="owner-row">
        <h2>Daily activity</h2>
        <select
          aria-label="Daily metric"
          value={metric}
          onChange={(e) => setMetric(e.target.value as typeof metric)}
        >
          <option value="visits">Tab visits</option>
          <option value="logins">Sign-ins</option>
          <option value="active">Active accounts</option>
        </select>
      </div>
      <output>
        {shortDate(days[current].day)} ·{" "}
        <strong>{count(days[current][metric])}</strong>
      </output>
      <div className="owner-plot">
        <svg
          viewBox="0 0 1000 190"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="owner-fill" x2="0" y2="1">
              <stop stopColor={color(0)} stopOpacity=".38" />
              <stop offset="1" stopColor={color(0)} stopOpacity=".02" />
            </linearGradient>
          </defs>
          <polygon
            points={"0,180 " + points + " 1000,180"}
            fill="url(#owner-fill)"
          />
          <polyline
            points={points}
            fill="none"
            stroke={color(0)}
            vectorEffect="non-scaling-stroke"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <line
            x1={x(current)}
            x2={x(current)}
            y1="0"
            y2="180"
            stroke="currentColor"
            opacity=".5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <i
          style={{
            left: x(current) / 10 + "%",
            top: y(days[current][metric]) / 1.9 + "%",
          }}
        />
        <input
          type="range"
          min="0"
          max={days.length - 1}
          value={current}
          aria-label="Inspect day"
          aria-valuetext={days[current].day + " · " + days[current][metric]}
          onChange={(e) => select(days[+e.target.value].day)}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const row =
              days[
                Math.round(
                  ((e.clientX - rect.left) / rect.width) * (days.length - 1),
                )
              ];
            if (row) select(row.day);
          }}
        />
      </div>
      <div className="owner-row">
        <small>{shortDate(days[0].day)}</small>
        <small>{shortDate(days.at(-1)!.day)}</small>
      </div>
      <details>
        <summary>Daily figures</summary>
        <div className="owner-scroll">
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>Visits</th>
                <th>Sign-ins</th>
                <th>Active</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.day}>
                  <td>{shortDate(d.day)}</td>
                  <td>{d.visits}</td>
                  <td>{d.logins}</td>
                  <td>{d.active}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function Insights({
  data,
  labels,
  link,
  demos,
  filter,
  choose,
}: {
  data: Summary;
  labels: Labels;
  link: (view: string) => string;
  demos: boolean;
  filter: string;
  choose: (tab: string) => void;
}) {
  const total = data.actions.reduce((n, a) => n + a.total, 0);
  return (
    <>
      <div className="owner-kpis">
        {columns.map(([key, title, Icon], i) => (
          <a key={key} href={link(i < 2 ? "accounts" : "activity")}>
            <Icon size={19} color={color(i)} />
            <span>{title}</span>
            <strong>{count(data[key])}</strong>
            <ArrowUpRight size={15} />
          </a>
        ))}
      </div>
      {data.engagement && (
        <Engagement
          stats={data.engagement}
          filter={filter}
          choose={choose}
          labels={labels}
          start={data.daily[0].day}
          end={data.daily.at(-1)!.day}
          demos={demos}
        />
      )}
      <div className="owner-grid">
        <section className="owner-panel">
          <h2>Most visited tabs</h2>
          <p>Share of all tab visits</p>
          {data.tabs.length === 0 && <p>No visits recorded in this period.</p>}
          {data.tabs.map(({ tab, total }, i) => (
            <div className="owner-rank" key={tab}>
              <div className="owner-row">
                <span>{labels[tab]}</span>
                <span>
                  <b>{count(total)}</b> ·{" "}
                  {Math.round((100 * total) / data.visits)}%
                </span>
              </div>
              <div>
                <i
                  style={{
                    width: (100 * total) / data.visits + "%",
                    background: color(i),
                  }}
                />
              </div>
            </div>
          ))}
        </section>
        <Trend days={data.daily} />
      </div>
      <section className="owner-panel">
        <div className="owner-row">
          <h2>Actions beyond tab visits</h2>
          <a href={link("activity")}>Activity history ↗</a>
        </div>
        {total ? (
          <>
            <div className="owner-stack" aria-hidden="true">
              {data.actions.map(({ kind, total }, i) => (
                <i key={kind} style={{ flex: total, background: color(i) }} />
              ))}
            </div>
            <div className="owner-key">
              {data.actions.map(({ kind, total }, i) => (
                <span key={kind}>
                  <i style={{ background: color(i) }} />
                  {names[kind]} <b>{count(total)}</b>
                </span>
              ))}
            </div>
          </>
        ) : (
          <p>No actions recorded yet.</p>
        )}
      </section>
      <small>
        Registered accounts is an all-time count. Active accounts had at least
        one event in the period. Sign-ins exclude new registrations and demos.
        Visits include page reloads. Demo events never increase the account
        counts.
      </small>
    </>
  );
}

export default function AdminDashboard({
  view,
  labels,
}: {
  view: "insights" | "accounts" | "activity";
  labels: Labels;
}) {
  const params = new URLSearchParams(location.search);
  const initial = Number(params.get("days"));
  const [days, setDays] = useState(ranges.includes(initial) ? initial : 7);
  const [demos, setDemos] = useState(params.get("demos") === "true");
  const [offset, setOffset] = useState(0);
  const [revision, refresh] = useState(0);
  const [data, setData] = useState<Summary>();
  const [filter, choose] = useState("all");
  const [error, setError] = useState("");
  const member = view === "activity" ? params.get("member") : null;
  const link = (target: string) =>
    "/admin?view=" + target + "&days=" + days + "&demos=" + demos;
  const query = new URLSearchParams({
    days: String(days),
    demos: String(demos),
  });
  if (member) query.set("member", member);
  if (view === "insights") query.set("engagement", "true");
  if (view === "accounts") query.set("accounts_offset", String(offset));
  if (view === "activity") query.set("events_offset", String(offset));
  const url = "admin/overview?" + query;
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const response = await workspaceRequest(url, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(12000),
          ]),
        });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!controller.signal.aborted) {
          setData(result);
          setError("");
        }
      } catch {
        if (!controller.signal.aborted) {
          setData(undefined);
          setError("Could not load owner data. Refresh or sign in again.");
        }
      } finally {
        loading = false;
      }
    }
    function visible() {
      if (!document.hidden) void load();
    }
    setData(undefined);
    setError("");
    void load();
    const timer = window.setInterval(visible, 30000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [url, revision]);
  const total = data
    ? view === "accounts"
      ? data.registered
      : data.event_count
    : 0;
  return (
    <div className="owner">
      <div className="owner-row owner-tools">
        <div className="owner-range" role="group" aria-label="Time range">
          {ranges.map((n) => (
            <button
              key={n}
              aria-pressed={n === days}
              onClick={() => {
                setDays(n);
                setOffset(0);
              }}
            >
              {n} days
            </button>
          ))}
        </div>
        {view !== "accounts" && !member && (
          <label>
            <input
              type="checkbox"
              checked={demos}
              onChange={(e) => {
                setDemos(e.target.checked);
                setOffset(0);
              }}
            />{" "}
            Include anonymous demos
          </label>
        )}
        <button onClick={() => refresh((n) => n + 1)}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading activity…</p>}
      {data && (
        <>
          <small>
            Updated {bengaluruTime(data.as_of)} · Refreshes every 30 seconds
          </small>
          {view === "insights" ? (
            <Insights
              data={data}
              labels={labels}
              link={link}
              demos={demos}
              filter={filter}
              choose={choose}
            />
          ) : (
            <section className="owner-panel">
              <div className="owner-row">
                <h2>
                  {view === "accounts"
                    ? "Registered accounts"
                    : member
                      ? "Account #" + member
                      : "All activity"}
                </h2>
                {member && <a href={link("activity")}>Show all activity ↗</a>}
              </div>
              <p>
                {view === "accounts"
                  ? "Select a login email for its history. Visits and recent timestamps use the selected period."
                  : "Successful sign-ins, tab visits and feature use. Times are in Bengaluru local time."}
              </p>
              <div className="owner-scroll">
                {view === "accounts" ? (
                  <table>
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Name / login email</th>
                        <th>Created</th>
                        <th>Visits</th>
                        <th>Last sign-in</th>
                        <th>Last activity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.accounts.map((a) => (
                        <tr key={a.id}>
                          <td>#{a.id}</td>
                          <td>
                            <strong>{a.display_name}</strong>
                            {a.admin ? " · Owner" : ""}
                            <br />
                            <a href={link("activity") + "&member=" + a.id}>
                              {a.email} ↗
                            </a>
                          </td>
                          <td>{bengaluruTime(a.created_at)}</td>
                          <td>{a.visits}</td>
                          <td>
                            {a.last_login ? bengaluruTime(a.last_login) : "—"}
                          </td>
                          <td>
                            {a.last_seen ? bengaluruTime(a.last_seen) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Account</th>
                        <th>Activity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.events.map((e) => (
                        <tr key={e.id}>
                          <td>{bengaluruTime(e.created_at)}</td>
                          <td>
                            {e.user_id ? (
                              <a
                                href={link("activity") + "&member=" + e.user_id}
                              >
                                #{e.user_id} · {e.email}
                              </a>
                            ) : (
                              "Anonymous demo"
                            )}
                          </td>
                          <td>
                            {e.tab ? "Viewed " + labels[e.tab] : names[e.kind]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              {!total && <p>No matching records in this period.</p>}
              <div className="owner-row owner-pages">
                <button
                  disabled={!offset}
                  onClick={() => setOffset(Math.max(0, offset - pageSize))}
                >
                  Previous
                </button>
                <small>
                  {total ? offset + 1 : 0}–{Math.min(total, offset + pageSize)}{" "}
                  of {count(total)}
                </small>
                <button
                  disabled={offset + pageSize >= total}
                  onClick={() => setOffset(offset + pageSize)}
                >
                  Next
                </button>
              </div>
            </section>
          )}
          <small>
            Owner only · Up to 90 days of recorded activity. Passwords,
            locations and question text are excluded.
          </small>
        </>
      )}
    </div>
  );
}
