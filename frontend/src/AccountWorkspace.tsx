import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Box, LogOut } from "lucide-react";
import { CityStudy } from "./CityStudy";

import { SeriesChart } from "./SeriesChart";

type Metric = "temperature" | "pm25";
type Settings = { metric: Metric; days: number };
type Profile = { display_name: string; settings: Settings; demo: boolean };
type Reading = { day: string; mean_value: number; hours: number };
type History = {
  unit: string;
  days: number;
  series: Reading[];
  provenance: string;
};
class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
async function request(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const response = await fetch("/api/v1/" + path, {
    method,
    signal,
    cache: "no-store",
    credentials: "same-origin",
    headers:
      method === "GET"
        ? {}
        : {
            "Content-Type": "application/json",
            "X-UrbanTwin-Request": "workspace",
          },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      typeof error.detail === "string"
        ? error.detail
        : "The workspace could not complete this request.",
    );
  }
  return response;
}
async function api<T>(...args: Parameters<typeof request>): Promise<T> {
  return (await request(...args)).json();
}
function message(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "Couldn’t reach the workspace. Try again.";
}

function AuthForm({ onLogin }: { onLogin: (user: Profile) => void }) {
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    if (
      signup &&
      new TextEncoder().encode(String(values.password)).length > 72
    ) {
      setError("Choose a password within 72 UTF-8 bytes.");
      return;
    }
    await open(signup ? "signup" : "signin", values);
  }
  async function open(action: string, body?: unknown) {
    setError("");
    setBusy(true);
    try {
      onLogin(await api<Profile>("auth/" + action, "POST", body));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="account-welcome">
      <div className="account-entry">
        <h1>{signup ? "Create an account" : "Welcome back"}</h1>
        <p>
          Save a metric and explore Bengaluru’s daily weather and air-quality
          history.
        </p>
        <form onSubmit={submit} key={String(signup)}>
          {signup && (
            <label>
              Display name
              <input
                name="display_name"
                autoComplete="nickname"
                maxLength={60}
                required
              />
            </label>
          )}
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={signup ? "new-password" : "current-password"}
              minLength={signup ? 12 : undefined}
              required
            />
          </label>
          {signup && (
            <small>Use at least 12 characters, up to 72 UTF-8 bytes.</small>
          )}
          <button className="primary" disabled={busy}>
            {signup ? "Create account" : "Sign in"}
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        <div className="account-alternatives">
          <button
            disabled={busy}
            onClick={() => {
              setSignup(!signup);
              setError("");
            }}
          >
            {signup ? "Use an existing account" : "Create an account"}
          </button>
          <button disabled={busy} onClick={() => open("demo")}>
            Try a demo
          </button>
        </div>
      </div>
      <CityStudy />
    </section>
  );
}

function DailyHistory({ data, metric }: { data: History; metric: Metric }) {
  const label =
    metric === "temperature" ? "Daily mean temperature" : "Daily mean PM2.5";
  const last = data.series.at(-1),
    byDay = new Map(data.series.map((row) => [row.day, row]));
  const slots = last
    ? Array.from({ length: data.days }, (_, i) => {
        const date = new Date(
          Date.parse(last.day + "T00:00Z") - (data.days - 1 - i) * 86400000,
        )
          .toISOString()
          .slice(0, 10);
        const row = byDay.get(date);
        return {
          label: date,
          value: row?.mean_value ?? null,
          hours: row?.hours ?? 0,
        };
      })
    : [];
  return (
    <section className="account-chart" aria-label={label}>
      <h2>{label}</h2>
      <p>West study cell · {data.provenance} · UTC</p>
      {last ? (
        <SeriesChart slots={slots} unit={data.unit} />
      ) : (
        <p>No accepted days for this metric yet.</p>
      )}
      <p>
        <a href="/#pipeline">Inspect pipeline evidence ↗</a>
      </p>
    </section>
  );
}

function PrivateView({
  user,
  onProfile,
  onExit,
}: {
  user: Profile;
  onProfile: (p: Profile) => void;
  onExit: () => void;
}) {
  const [data, setData] = useState<History | null>(null),
    [error, setError] = useState(""),
    [chartError, setChartError] = useState("");
  const [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [revision, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setChartError("");
    api<History>("analytics/history", "GET", undefined, controller.signal)
      .then(setData)
      .catch((e) => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) onExit();
        else setChartError(message(e));
      });
    return () => controller.abort();
  }, [user, revision, onExit]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const updated = await api<Profile>("users/me", "PUT", {
        display_name: fields.get("display_name"),
        settings: {
          metric: fields.get("metric"),
          days: Number(fields.get("days")),
        },
      });
      setData(null);
      onProfile(updated);
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onExit();
      else setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function signout() {
    setBusy(true);
    setError("");
    try {
      await request("auth/signout", "POST");
      onExit();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="workspace-title">
        <div>
          <h1>My workspace</h1>
          <p>
            {user.display_name}
            {user.demo ? " · Temporary demo account" : ""}
          </p>
        </div>
        <button disabled={busy} onClick={signout}>
          <LogOut size={15} /> Sign out
        </button>
      </div>
      <div className="private-grid">
        <div>
          {data ? (
            <DailyHistory
              key={user.settings.metric + "-" + user.settings.days}
              data={data}
              metric={user.settings.metric}
            />
          ) : chartError ? (
            <div role="alert">
              {chartError}{" "}
              <button onClick={() => retry((n) => n + 1)}>Retry</button>
            </div>
          ) : (
            <p role="status">Loading daily history…</p>
          )}
        </div>
        <section className="account-settings">
          <h2>Preferences</h2>
          <form onSubmit={save} onChange={() => setSaved(false)}>
            <label>
              Display name
              <input
                name="display_name"
                defaultValue={user.display_name}
                required
                maxLength={60}
              />
            </label>
            <label>
              Metric
              <select
                aria-label="Metric"
                name="metric"
                defaultValue={user.settings.metric}
              >
                <option value="temperature">Temperature</option>
                <option value="pm25">PM2.5</option>
              </select>
            </label>
            <label>
              History window
              <select
                aria-label="History window"
                name="days"
                defaultValue={user.settings.days}
              >
                {[7, 14, 30].map((n) => (
                  <option key={n} value={n}>
                    {n} days
                  </option>
                ))}
              </select>
            </label>
            <button disabled={busy} className="primary">
              Save preferences
            </button>
          </form>
          {saved && <p role="status">Preferences saved.</p>}
          {error && <p role="alert">{error}</p>}
        </section>
      </div>
    </>
  );
}

export function AccountWorkspace() {
  const [user, setUser] = useState<Profile | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [revision, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<Profile>("users/me", "GET", undefined, controller.signal)
      .then(setUser)
      .catch((e) => {
        if (
          !controller.signal.aborted &&
          !(e instanceof ApiError && e.status === 401)
        )
          setError(message(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);
  return (
    <>
      <header>
        <nav>
          <a className="brand" href="/">
            <Box size={28} />
            UrbanTwin <b>AI</b>
          </a>
          <a className="api" href="/">
            <ArrowLeft size={14} /> City overview
          </a>
        </nav>
      </header>
      <main className="account-page">
        {loading ? (
          <p role="status">Opening workspace…</p>
        ) : error ? (
          <div role="alert">
            {error} <button onClick={() => retry((n) => n + 1)}>Retry</button>
          </div>
        ) : user ? (
          <PrivateView user={user} onProfile={setUser} onExit={clearSession} />
        ) : (
          <AuthForm onLogin={setUser} />
        )}
      </main>
    </>
  );
  function clearSession() {
    setUser(null);
  }
}
