import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Box,
  ChartNoAxesCombined,
  Clock3,
  CloudRain,
  Database,
  FileText,
  LayoutDashboard,
  MessageSquare as ChatIcon,
  LogOut,
  Map as MapIcon,
  MapPinned,
  TrainFront,
  Users,
  UserRound,
  UserPlus,
  Activity,
  ShieldCheck,
  RefreshCw,
  RadioTower,
  Settings2,
} from "lucide-react";
import { PipelinePanel } from "./PipelinePanel";
import { Traveller, useTraveller } from "./Traveller";
import { Voice } from "./Voice";
const JourneyPlanner = lazy(() => import("./JourneyPlanner"));
import { Languages, Star, PhoneCall, HardDrive, Server } from "lucide-react";
const ControlRoom = lazy(() => import("./ControlRoom"));
import { PipelineMonitor, Reports } from "./Operations";
import {
  recordActivity,
  sessionExpired,
  workspaceRequest,
} from "./workspaceRequest";
import "./motion.css";
import "./workspaceCursors.css";
const RoutePlanner = lazy(() => import("./RoutePlanner"));
import { EnvironmentPanel, type EnvironmentData } from "./EnvironmentPanel";
import { bengaluruTime } from "./bengaluruTime";
import { SensorPanel, type SensorFrame } from "./SensorPanel";
import { SimulationLab } from "./SimulationLab";
import { CityCopilot } from "./CityCopilot";
import { LocalityWeather, type Place } from "./LocalityWeather";
import { linkedPlace, neighbourhoods } from "./cityMapStyle";
import {
  Evaluation,
  ForecastPanel,
  type ForecastReport,
  type CorridorForecast,
} from "./ForecastPanel";
import {
  TrafficPanel,
  type TrafficHistory,
  type TrafficNetwork,
} from "./TrafficPanel";
import { GeoTwin, type MapCollection } from "./GeoTwin";
import { StreetMap, StudyNetwork, type Zone } from "./CityMap";
import { CityStudy } from "./CityStudy";

import { SeriesChart } from "./SeriesChart";

type Metric = "temperature" | "pm25";
const BengaluruMap = lazy(() => import("./BengaluruMap"));
const MetroWorkspace = lazy(() => import("./MetroPanel"));
const MetroGuide = lazy(() => import("./StationGuide"));
const AdminDashboard = lazy(() => import("./AdminDashboard"));
type Settings = { metric: Metric; days: number };
type Profile = {
  display_name: string;
  settings: Settings;
  demo: boolean;
  admin: boolean;
};
type Reading = { day: string; mean_value: number; hours: number };
type History = {
  source_id: string;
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
  const timeout = AbortSignal.timeout(12000);
  const response = await workspaceRequest(path, {
    method,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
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
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const admin = !signup && submitter?.getAttribute("value") === "admin";
    await open(signup ? "signup" : "signin", values, admin);
  }
  async function open(action: string, body?: unknown, admin = false) {
    setError("");
    setBusy(true);
    try {
      const profile = await api<Profile>(
        "auth/" + action + (admin ? "?admin=true" : ""),
        "POST",
        body,
      );
      const destination = admin ? "/admin" : "/workspace";
      // Keep a bookmarked tab only when it belongs to the selected dashboard.
      if (location.pathname.replace(/\/$/, "") !== destination) {
        window.history.replaceState(null, "", destination);
      }
      onLogin(profile);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="account-welcome">
      <div className="account-entry">
        <div className="eyebrow">
          <span /> Bengaluru · UrbanTwin AI
        </div>
        <h1>{signup ? "Create account" : "Sign in"}</h1>
        <p>
          {signup
            ? "Create a user account for your Bengaluru workspace."
            : "Enter your email and password, then choose your dashboard."}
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
          {signup ? (
            <button className="primary" disabled={busy}>
              <UserPlus size={17} /> Create account
            </button>
          ) : (
            <div className="signin-actions">
              <button
                className="primary"
                type="submit"
                value="user"
                disabled={busy}
              >
                <UserRound size={17} /> Sign in as user
              </button>
              <button type="submit" value="admin" disabled={busy}>
                <ShieldCheck size={17} /> Sign in as admin
              </button>
            </div>
          )}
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
            {signup ? (
              <>
                <ArrowLeft size={16} /> Back to sign in
              </>
            ) : (
              <>
                <UserPlus size={16} /> Create account
              </>
            )}
          </button>
          <button disabled={busy} onClick={() => open("demo")}>
            Try a demo
          </button>
        </div>
        <small className="signin-notice">
          The owner can see your account ID, name, login email and up to 90 days
          of sign-ins, tab visits and selected actions. Demo activity is
          anonymous. Activity logs exclude passwords, searches and locations.
        </small>
      </div>
      <CityStudy />
    </section>
  );
}

function evidenceUrl(day: string, source: string) {
  return (
    "/workspace?" +
    new URLSearchParams({ view: "pipeline", day, source }).toString()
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
        <a href="/workspace?view=pipeline">Inspect pipeline evidence ↗</a>
      </p>
    </section>
  );
}

const sections = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "map", label: "City map", icon: MapIcon },
  { id: "metro", label: "Namma Metro", icon: TrainFront },
  { id: "metro-guide", label: "Metro Guide", icon: MapPinned },
  { id: "traffic", label: "Traffic intelligence", icon: ChartNoAxesCombined },
  { id: "environment", label: "Environment", icon: CloudRain },
  { id: "sensors", label: "Sensor network", icon: RadioTower },
  { id: "simulations", label: "Simulation lab", icon: Settings2 },
  { id: "copilot", label: "City copilot", icon: ChatIcon },
  {
    id: "predictions",
    label: "Predictive analytics",
    icon: ChartNoAxesCombined,
  },
  { id: "pipeline", label: "Data engineering", icon: Database },
  { id: "reports", label: "Reports", icon: FileText },
  { id: "settings", label: "Preferences", icon: Settings2 },
  { id: "emergency", label: "Emergency assistance", icon: PhoneCall },
  { id: "language", label: "Language selection", icon: Languages },
  { id: "saved", label: "Saved places", icon: Star },
  { id: "planner", label: "AI trip planner", icon: MapPinned },
] as const;
const studyIds = new Set([
  "sensors",
  "simulations",
  "predictions",
  "pipeline",
  "reports",
]);
const adminSections = [
  { id: "insights", label: "Admin dashboard", icon: ChartNoAxesCombined },
  { id: "accounts", label: "User accounts", icon: Users },
  { id: "activity", label: "Activity history", icon: Activity },
  { id: "security", label: "Session security", icon: ShieldCheck },
  { id: "live", label: "Live users", icon: Users },
  { id: "warehouse", label: "Warehouse", icon: Database },
  { id: "health", label: "API performance", icon: Activity },
  { id: "backup", label: "Backup & recovery", icon: HardDrive },
  { id: "release", label: "Deployment", icon: Server },
  ...sections.filter((item) => studyIds.has(item.id)),
] as const;
const tabLabels = Object.fromEntries(
  sections.map((item) => [item.id, item.label]),
);

function LoadingPanel({ label }: { label: string }) {
  return (
    <div className="loading-panel" role="status">
      <span>{label}</span>
      <div aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

function LoadError({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="load-error" role="alert">
      <p>{error}</p>
      <button onClick={retry}>
        <RefreshCw size={14} /> Retry
      </button>
    </div>
  );
}

function usePanelData<T>(path: string, onExit: () => void) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    api<T>(path, "GET", undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) onExit();
        else setError(message(e));
      });
    return () => controller.abort();
  }, [path, revision, onExit]);
  return { data, error, retry: () => setRevision((n) => n + 1) };
}

function TwinLayer({ zone, onExit }: { zone: string; onExit: () => void }) {
  const { data, error, retry } = usePanelData<MapCollection>(
    "city/map" + (zone ? "?zone=" + encodeURIComponent(zone) : ""),
    onExit,
  );
  if (error) return <LoadError error={error} retry={retry} />;
  if (!data) return <LoadingPanel label="Loading geographic features…" />;
  if (!data.features.length)
    return <p>No geographic features in this study area.</p>;
  return <GeoTwin data={data} zone={zone} />;
}

function ForecastHistory({
  id,
  road,
  report,
  onExit,
}: {
  id: string;
  road: string;
  report: ForecastReport;
  onExit: () => void;
}) {
  const { data, error, retry } = usePanelData<CorridorForecast>(
    "predictions/" + encodeURIComponent(id) + "/" + encodeURIComponent(road),
    onExit,
  );
  if (error) return <LoadError error={error} retry={retry} />;
  return data ? (
    <ForecastPanel data={data} report={report} />
  ) : (
    <LoadingPanel label="Reading corridor forecasts…" />
  );
}
function ForecastView({ onExit }: { onExit: () => void }) {
  const { data, error, retry } = usePanelData<ForecastReport>(
    "predictions",
    onExit,
  );
  const [selection, select] = useState("");
  if (error) return <LoadError error={error} retry={retry} />;
  if (!data) return <LoadingPanel label="Loading forecast evaluation…" />;
  const road = selection || data.roads[0].id;
  return (
    <div className="env-panel forecast-page">
      <Evaluation report={data} />
      <label className="scope-control">
        Forecast corridor{" "}
        <select value={road} onChange={(e) => select(e.target.value)}>
          {data.roads.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <ForecastHistory
        key={road}
        id={data.model_id}
        report={data}
        road={road}
        onExit={onExit}
      />
    </div>
  );
}
function SimulationView({ onExit }: { onExit: () => void }) {
  const { data, error, retry } = usePanelData<TrafficNetwork>(
    "traffic/network",
    onExit,
  );
  if (error) return <LoadError error={error} retry={retry} />;
  return data ? (
    <SimulationLab network={data} api={api} />
  ) : (
    <LoadingPanel label="Loading the study network…" />
  );
}
function SensorView({ onExit }: { onExit: () => void }) {
  const { data, error, retry } = usePanelData<SensorFrame>("sensors", onExit);
  if (error) return <LoadError error={error} retry={retry} />;
  if (!data) return <LoadingPanel label="Reading the virtual network…" />;
  return <SensorPanel initial={data} />;
}

function EnvironmentView({ onExit }: { onExit: () => void }) {
  const [archive, setArchive] = useState(false);
  const [choice, setChoice] = useState<Place>(
    () =>
      linkedPlace("point") ?? {
        name: "City centre",
        point: neighbourhoods["City centre"],
      },
  );
  function choose(place: Place) {
    if (location.hash.startsWith("#point="))
      history.replaceState(null, "", location.pathname + location.search);
    setChoice(place);
  }
  return (
    <>
      <LocalityWeather choice={choice} choose={choose} />
      <details
        className="weather-archive"
        open={archive}
        onToggle={(e) => setArchive(e.currentTarget.open)}
      >
        <summary>
          Saved hourly study · Charts, air quality and waterlogging
        </summary>
        {archive && (
          <SavedEnvironment onExit={onExit} choice={choice} choose={choose} />
        )}
      </details>
    </>
  );
}
function SavedEnvironment({
  onExit,
  choice,
  choose,
}: {
  onExit: () => void;
  choice: Place;
  choose: (place: Place) => void;
}) {
  const [edition, setEdition] = useState("");
  const { data, error, retry } = usePanelData<EnvironmentData>(
    "environment" + (edition ? "?as_of=" + encodeURIComponent(edition) : ""),
    onExit,
  );
  if (error) return <LoadError error={error} retry={retry} />;
  if (!data) return <LoadingPanel label="Loading saved environment models…" />;
  return (
    <div className="env-panel">
      <div className="traffic-filters">
        <label>
          Saved edition
          <select value={edition} onChange={(e) => setEdition(e.target.value)}>
            <option value="">Latest available</option>
            {data.editions.map((e) => (
              <option key={e} value={e}>
                Through {bengaluruTime(e)}
              </option>
            ))}
          </select>
        </label>
        <button onClick={retry}>Reload saved data</button>
      </div>
      {Object.hasOwn(data.sites, choice.name) ? (
        <EnvironmentPanel
          data={data}
          archived={Boolean(edition)}
          site={choice.name}
          setSite={(name) => {
            const [lat, lon] = data.sites[name];
            choose({ name, point: neighbourhoods[name] ?? [lon, lat] });
          }}
        />
      ) : (
        <p>
          There is no archived neighbourhood study for {choice.name}. Select a
          study locality such as Kengeri to view its history.
        </p>
      )}
    </div>
  );
}
function CorridorStudy({ onExit }: { onExit: () => void }) {
  const [open, setOpen] = useState(() =>
    new URLSearchParams(location.search).has("road"),
  );
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Explore the synthetic corridor study</summary>
      {open && <TrafficView onExit={onExit} />}
    </details>
  );
}

function TrafficView({ onExit }: { onExit: () => void }) {
  const { data, error, retry } = usePanelData<TrafficNetwork>(
    "traffic/network",
    onExit,
  );
  if (error) return <LoadError error={error} retry={retry} />;
  if (!data) return <LoadingPanel label="Loading traffic network…" />;
  if (!data.roads.length) return <p>No traffic corridors are available.</p>;
  return <TrafficControls network={data} onExit={onExit} />;
}
function TrafficControls({
  network,
  onExit,
}: {
  network: TrafficNetwork;
  onExit: () => void;
}) {
  const params = new URLSearchParams(location.search);
  const [road, setRoad] = useState(
      network.roads.find((r) => r.id === params.get("road"))?.id ??
        network.roads[0].id,
    ),
    [day, setDay] = useState(network.last_day),
    [hour, setHour] = useState(
      /^([01]?\d|2[0-3])$/.test(params.get("hour") ?? "")
        ? Number(params.get("hour"))
        : 18,
    );
  const { data, error, retry } = usePanelData<TrafficHistory>(
    "traffic/history?" + new URLSearchParams({ day, road }),
    onExit,
  );
  return (
    <div className="traffic-view">
      <div className="traffic-filters">
        <label>
          Traffic corridor
          <select value={road} onChange={(e) => setRoad(e.target.value)}>
            {network.roads.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Study day (IST)
          <input
            type="date"
            min={network.first_day}
            max={network.last_day}
            value={day}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                setDay(e.target.value);
            }}
          />
        </label>
      </div>
      {error ? (
        <LoadError error={error} retry={retry} />
      ) : data && data.day === day && data.road === road ? (
        <TrafficPanel
          network={network}
          data={data}
          onRoad={setRoad}
          hour={hour}
          setHour={setHour}
        />
      ) : (
        <LoadingPanel label="Loading traffic history…" />
      )}
    </div>
  );
}
function CityMapView({ onExit }: { onExit: () => void }) {
  const [zone, setZone] = useState("city");
  const { data, error, retry } = usePanelData<Zone[]>("zones", onExit);
  return (
    <>
      <label className="scope-control">
        Map coverage
        <select value={zone} onChange={(e) => setZone(e.target.value)}>
          <option value="city">Entire Bengaluru</option>
          <option value="">Both study cells</option>
          {data?.map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
            </option>
          ))}
        </select>
      </label>
      {zone === "city" ? (
        <Suspense fallback={<LoadingPanel label="Loading city map…" />}>
          <BengaluruMap openStudy={() => setZone("")} />
        </Suspense>
      ) : (
        <TwinLayer key={zone} zone={zone} onExit={onExit} />
      )}
      {error ? (
        <LoadError error={error} retry={retry} />
      ) : data ? (
        <StudyNetwork zones={data} />
      ) : (
        <LoadingPanel label="Loading study cells…" />
      )}
      <details className="online-map">
        <summary>Open online street map</summary>
        <StreetMap />
      </details>
    </>
  );
}

function Overview({ user, onExit }: { user: Profile; onExit: () => void }) {
  const { data, error, retry } = usePanelData<History>(
    "analytics/history",
    onExit,
  );
  const latest = data?.series.at(-1);
  const network = usePanelData<SensorFrame>("sensors", onExit).data;
  const metric =
    user.settings.metric === "temperature" ? "temperature" : "PM2.5";
  return (
    <>
      <section className="command-hero">
        <div>
          <div className="eyebrow">BENGALURU · KARNATAKA</div>
          <h2>City overview</h2>
          <p>
            Explore the streets and environmental records behind the West study
            cell.
          </p>
          <a className="primary" href="/workspace?view=map">
            Explore city map <ArrowUpRight size={15} />
          </a>
        </div>
        <CityStudy />
      </section>
      {error ? (
        <LoadError error={error} retry={retry} />
      ) : !data ? (
        <LoadingPanel label="Loading daily history…" />
      ) : (
        <>
          {latest && (
            <dl className="command-metrics">
              <div
                className={metric === "temperature" ? "wind-panel" : undefined}
              >
                {metric === "temperature" && (
                  <div className="wind-light" aria-hidden="true" />
                )}
                <dt>
                  <ChartNoAxesCombined size={16} />
                  Latest mean {metric}
                </dt>
                <dd>
                  <a
                    aria-label={
                      "Trace latest mean " + metric + " for " + latest.day
                    }
                    href={evidenceUrl(latest.day, data.source_id)}
                  >
                    {latest.mean_value.toLocaleString("en-IN", {
                      maximumFractionDigits: 2,
                    })}{" "}
                    <small>{data.unit}</small> <ArrowUpRight size={15} />
                  </a>
                </dd>
                <span>
                  {latest.day} UTC · {data.provenance}
                </span>
              </div>
              <div>
                <dt>
                  <Clock3 size={16} />
                  Hourly coverage
                </dt>
                <dd>
                  {latest.hours}
                  <small> / 24 hours</small>
                </dd>
                <span>Accepted on the latest day</span>
              </div>
              <div>
                <dt>
                  <Database size={16} />
                  History coverage
                </dt>
                <dd>
                  {data.series.length}
                  <small> / {data.days} days</small>
                </dd>
                <span>Days with a daily mean</span>
              </div>
            </dl>
          )}
          {network && (
            <section className="traffic-card">
              <h2>Virtual sensor health</h2>
              <p>
                {network.devices.filter((d) => d.status === "Healthy").length}{" "}
                of {network.devices.length} healthy in the latest saved
                simulation tick.
              </p>
              <a href="/workspace?view=sensors">
                Inspect readings and alerts ↗
              </a>
            </section>
          )}
          <DailyHistory data={data} metric={user.settings.metric} />
        </>
      )}
    </>
  );
}

function PreferencesPanel({
  user,
  onProfile,
  onExit,
}: {
  user: Profile;
  onProfile: (p: Profile) => void;
  onExit: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [error, setError] = useState("");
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
      onProfile(updated);
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onExit();
      else setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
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
      {saved && (
        <p role="status">
          Preferences saved. <a href="/workspace">View updated overview ↗</a>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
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
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [revision, refresh] = useState(0);
  const tabs = useRef<HTMLElement>(null);
  const adminPage = location.pathname.replace(/\/$/, "") === "/admin";
  const travel = useTraveller(!adminPage);
  const requested = new URLSearchParams(location.search).get("view");
  const menu = adminPage
    ? adminSections
    : user.demo || studyIds.has(requested ?? "")
      ? sections
      : sections.filter((item) => !studyIds.has(item.id));
  const section = menu.find((item) => item.id === requested) ?? menu[0];
  const visited = useRef(false);
  useEffect(() => {
    if (!adminPage && !visited.current) {
      visited.current = true;
      recordActivity(section.id);
    }
  }, [section.id, adminPage]);
  useLayoutEffect(() => {
    const nav = tabs.current;
    if (!nav) return;
    const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
    const centreActive = () => {
      if (active && nav.scrollWidth > nav.clientWidth) {
        nav.scrollLeft =
          active.offsetLeft + (active.offsetWidth - nav.clientWidth) / 2;
      }
    };
    centreActive();
    const observer = new ResizeObserver(centreActive);
    observer.observe(nav);
    return () => observer.disconnect();
  }, []);
  function scrollTabs(direction: number) {
    const nav = tabs.current!;
    nav.scrollBy({
      left: direction * Math.max(90, nav.clientWidth - 90),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  async function signout() {
    setBusy(true);
    setError("");
    try {
      await request("auth/signout", "POST");
      window.history.replaceState(null, "", "/");
      onExit();
      if ("BroadcastChannel" in window) {
        const channel = new BroadcastChannel("urbantwin-session");
        channel.postMessage("signed-out");
        channel.close();
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (adminPage && !user.admin)
    return (
      <section className="account-settings">
        <h1>Owner access required</h1>
        <p>
          Sign out and sign back in with the owner account to open this
          dashboard.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="account-alternatives">
          <a href="/workspace">Return to workspace</a>
          <button disabled={busy} onClick={signout}>
            Sign out
          </button>
        </div>
      </section>
    );
  return (
    <div className="command-layout">
      {!adminPage && (
        <Voice
          changeLanguage={(language) => travel.update({ language })}
          tabs={menu.map((item) => ({
            id: item.id,
            english: item.label,
            name: travel.label(item.id, item.label),
          }))}
        />
      )}
      <aside className="command-rail">
        <div className="rail-city">
          {adminPage ? <ShieldCheck size={22} /> : <Box size={22} />}
          <span>{adminPage ? "Owner console" : "Bengaluru"}</span>
        </div>
        <button
          className="rail-step"
          type="button"
          aria-label="Previous sections"
          onClick={() => scrollTabs(-1)}
        >
          <ChevronLeft size={18} />
        </button>
        <nav className="command-nav" ref={tabs} aria-label="Workspace sections">
          {menu.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              href={
                adminPage
                  ? id === "insights"
                    ? "/admin"
                    : "/admin?view=" + id
                  : id === "overview"
                    ? "/workspace"
                    : "/workspace?view=" + id
              }
              aria-current={id === section.id ? "page" : undefined}
            >
              <Icon size={17} />
              {travel.label(id, label)}
            </a>
          ))}
        </nav>
        <button
          className="rail-step"
          type="button"
          aria-label="Next sections"
          onClick={() => scrollTabs(1)}
        >
          <ChevronRight size={18} />
        </button>
      </aside>
      <div className="command-main">
        <div className="workspace-title" key={section.id}>
          <div>
            <h1>
              {travel.label(
                section.id,
                section.id === "overview" ? "Command centre" : section.label,
              )}
            </h1>
            <p>
              {user.display_name}
              {user.demo ? " · Temporary demo account" : ""}
              {user.admin && (
                <span>
                  {" "}
                  ·{" "}
                  <a
                    style={{ textDecoration: "underline" }}
                    href={adminPage ? "/workspace" : "/admin"}
                  >
                    {adminPage ? "User dashboard" : "Admin dashboard"} ↗
                  </a>
                </span>
              )}
              {!adminPage && menu.length < sections.length && (
                <span>
                  {" "}
                  · <a href="/workspace?view=sensors">City studies ↗</a>
                </span>
              )}
            </p>
          </div>
          <button disabled={busy} onClick={signout}>
            <LogOut size={15} /> {travel.t("Sign out", "ನಿರ್ಗಮಿಸಿ", "साइन आउट")}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {adminPage &&
          (section.id === "insights" ||
            section.id === "accounts" ||
            section.id === "activity") && (
            <Suspense
              fallback={<LoadingPanel label="Opening admin dashboard…" />}
            >
              <AdminDashboard view={section.id} labels={tabLabels} />
            </Suspense>
          )}
        {["emergency", "language", "saved"].includes(section.id) && (
          <Traveller state={travel} view={section.id} />
        )}
        {adminPage &&
          [
            "security",
            "live",
            "warehouse",
            "health",
            "backup",
            "release",
          ].includes(section.id) && (
            <Suspense fallback={<LoadingPanel label="Loading…" />}>
              <ControlRoom view={section.id} />
            </Suspense>
          )}
        {section.id === "overview" && <Overview user={user} onExit={onExit} />}
        {section.id === "map" && <CityMapView onExit={onExit} />}
        {section.id === "planner" && (
          <Suspense fallback={<LoadingPanel label="Opening trip planner…" />}>
            <JourneyPlanner />
          </Suspense>
        )}
        {section.id === "metro" && (
          <Suspense fallback={<LoadingPanel label="Opening Namma Metro…" />}>
            <MetroWorkspace />
          </Suspense>
        )}
        {section.id === "metro-guide" && (
          <Suspense fallback={<LoadingPanel label="Opening Metro Guide…" />}>
            <MetroGuide />
          </Suspense>
        )}
        {section.id === "traffic" && (
          <>
            <Suspense
              fallback={<LoadingPanel label="Opening Bengaluru streets…" />}
            >
              <RoutePlanner />
            </Suspense>
            <CorridorStudy onExit={onExit} />
          </>
        )}
        {section.id === "environment" && <EnvironmentView onExit={onExit} />}
        {section.id === "sensors" && <SensorView onExit={onExit} />}
        {section.id === "copilot" && <CityCopilot api={api} />}
        {section.id === "simulations" && <SimulationView onExit={onExit} />}
        {section.id === "predictions" && <ForecastView onExit={onExit} />}
        {section.id === "reports" && <Reports api={api} />}
        {section.id === "pipeline" && (
          <>
            <PipelineMonitor key={revision} api={api} demo={user.demo} />
            <button
              className="refresh-pipeline"
              onClick={() => refresh((n) => n + 1)}
            >
              <RefreshCw size={14} /> Refresh pipeline
            </button>
            <PipelinePanel
              key={revision}
              initialDay={new URLSearchParams(location.search).get("day") ?? ""}
              initialSource={
                new URLSearchParams(location.search).get("source") ?? ""
              }
            />
          </>
        )}
        {section.id === "settings" && (
          <PreferencesPanel user={user} onProfile={onProfile} onExit={onExit} />
        )}
      </div>
    </div>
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
      .then((result) => {
        if (!controller.signal.aborted) setUser(result);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setUser(null);
        if (!(e instanceof ApiError && e.status === 401)) setError(message(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setLoading(true);
        retry((n) => n + 1);
      }
    };
    const channel =
      "BroadcastChannel" in window
        ? new BroadcastChannel("urbantwin-session")
        : null;
    if (channel)
      channel.onmessage = ({ data }) => {
        if (data === "signed-out") {
          setLoading(true);
          retry((n) => n + 1);
        }
      };
    const expire = () => setUser(null);
    window.addEventListener(sessionExpired, expire);
    window.addEventListener("pageshow", restore);
    return () => {
      channel?.close();
      window.removeEventListener(sessionExpired, expire);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  return (
    <>
      <header>
        <nav>
          <a className="brand" href="/">
            <Box size={28} />
            UrbanTwin <b>AI</b>
          </a>
          <a className="api" href="/city">
            <ArrowLeft size={14} /> City overview
          </a>
        </nav>
      </header>
      <main className="account-page">
        {loading ? (
          <LoadingPanel label="Opening workspace…" />
        ) : error ? (
          <LoadError error={error} retry={() => retry((n) => n + 1)} />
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
