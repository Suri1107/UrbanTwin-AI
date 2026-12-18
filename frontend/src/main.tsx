import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowDown,
  Map,
  ArrowUpRight,
  Box,
  ChevronDown,
  CloudSun,
  Database,
  Layers3,
  MapPin,
  Network,
  Radio,
  RefreshCw,
  Wind,
} from "lucide-react";
import { AccountWorkspace } from "./AccountWorkspace";
import { StreetMap, StudyNetwork, type Zone } from "./CityMap";
import { CityStudy } from "./CityStudy";
import { PipelinePanel } from "./PipelinePanel";
import "./style.css";

type Source = {
  id: string;
  name: string;
  provider: string;
  category: string;
  provenance: string;
  source_url: string;
  license: string;
  coverage: string;
  planned_frequency: string;
  description: string;
  last_ingested_at: string | null;
};
type Health = {
  checked_at: string;
  environment: string;
  version: string;
  spatial_database_configured: boolean;
};

type Snapshot = { health: Health; sources: Source[]; zones: Zone[] };
const icons = { geography: Network, weather: CloudSun, environment: Wind };
const formatTime = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));

function SourceCard({ source }: { source: Source }) {
  const Icon = icons[source.category as keyof typeof icons] || Database;
  return (
    <details className="card">
      <summary>
        <span className={"icon " + source.category}>
          <Icon size={21} />
        </span>
        <span className="provider">{source.provider}</span>
        <h3>{source.name}</h3>
        <span className="provenance">{source.provenance}</span>
        <ChevronDown className="expand" size={17} />
      </summary>
      <div className="details">
        <p>{source.description}</p>
        <dl>
          <dt>Coverage</dt>
          <dd>{source.coverage}</dd>
          <dt>Planned refresh</dt>
          <dd>{source.planned_frequency}</dd>
          <dt>Last ingestion</dt>
          <dd>
            {source.last_ingested_at
              ? formatTime(source.last_ingested_at)
              : "Awaiting first run"}
          </dd>
        </dl>
        <a href={source.source_url} target="_blank" rel="noreferrer">
          Source and licence · {source.license} <ArrowUpRight size={14} />
        </a>
      </div>
    </details>
  );
}

function App() {
  const [revision, refresh] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [category, setCategory] = useState("all");
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    let active = true;
    async function get(path: string) {
      const response = await fetch("/api/v1/" + path, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Service unavailable");
      return response.json();
    }
    setLoading(true);
    setFailed(false);
    Promise.all([get("health"), get("sources")])
      .then(async ([health, sources]) => {
        const zones = health.spatial_database_configured
          ? await get("zones")
          : [];
        if (active) setSnapshot({ health, sources, zones });
      })
      .catch(() => {
        if (active) {
          setFailed(true);
          setSnapshot(null);
        }
      })
      .finally(() => {
        clearTimeout(timeout);
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [revision]);
  const sources = snapshot?.sources || [];
  const categories = [...new Set(sources.map((s) => s.category))];
  const status = failed
    ? "API unavailable"
    : loading
      ? "Checking API"
      : "API online";
  return (
    <>
      <header>
        <nav>
          <a className="brand" href="#overview">
            <Box size={28} /> UrbanTwin <b>AI</b>
          </a>
          {snapshot?.health.spatial_database_configured && (
            <a className="nav-link" href="#pipeline">
              Pipeline
            </a>
          )}
          <a className="nav-link" href="#registry">
            Source registry
          </a>
          <a className="account-link" href="/">
            My workspace
          </a>
          <a className="api" href="/api/docs">
            API docs <ArrowUpRight size={15} />
          </a>
        </nav>
      </header>
      <main id="overview">
        <section className="hero">
          <div className="intro">
            <div className="eyebrow">
              <span /> BENGALURU CITY WORKSPACE
            </div>
            <h1>
              Bengaluru<span>.</span>
            </h1>
            <p className="lead">Urban digital twin</p>
            <p className="sub">
              Explore Bengaluru’s streets and trace its daily weather and
              air-quality figures back to their hourly records.
            </p>
            <div className="hero-actions">
              <a className="primary" href="/">
                Open command centre <ArrowUpRight size={16} />
              </a>
              <a className="map-link" href="#registry">
                Explore sources <ArrowDown size={16} />
              </a>
              <a className="map-link" href="#street-map">
                <Map size={16} /> Street map
              </a>
            </div>
          </div>
          <CityStudy />
        </section>
        <div className="metrics" aria-live="polite">
          <div>
            <span>
              <Activity size={15} /> Service status
            </span>
            <strong className={failed ? "warn" : "ok"}>{status}</strong>
          </div>
          <div>
            <span>
              <Layers3 size={15} /> <a href="#registry">Registered sources</a>
            </span>
            <strong>
              {snapshot ? sources.length.toString().padStart(2, "0") : "—"}
            </strong>
          </div>
          <div>
            <span>
              <MapPin size={15} /> Study region
            </span>
            <strong>Karnataka, IN</strong>
          </div>
          <div>
            <span>
              <Radio size={15} />{" "}
              {snapshot?.health.spatial_database_configured ? (
                <a href="#pipeline">Ingestion evidence ↓</a>
              ) : (
                "Ingestion"
              )}
            </span>
            <strong>
              {snapshot
                ? `${sources.filter((s) => s.last_ingested_at).length}/${sources.length} sources`
                : "—"}
            </strong>
          </div>
        </div>
        {snapshot?.health.spatial_database_configured && (
          <PipelinePanel key={revision} />
        )}
        <StreetMap />
        <section id="registry">
          <div className="section-head">
            <div>
              <div className="eyebrow">DATA ENGINEERING</div>
              <h2>Source registry</h2>
            </div>
            <label>
              Domain{" "}
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="all">All domains</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {failed && (
            <p role="alert">
              Couldn’t reach the foundation API. Check the service and refresh.
            </p>
          )}
          {loading && <p role="status">Reading the source registry…</p>}
          <div className="cards">
            {sources
              .filter((s) => category === "all" || s.category === category)
              .map((s) => (
                <SourceCard key={s.id} source={s} />
              ))}
          </div>
        </section>
        {snapshot?.health.spatial_database_configured && (
          <StudyNetwork zones={snapshot.zones} />
        )}
        <footer>
          <span>
            {snapshot
              ? "Checked " + formatTime(snapshot.health.checked_at) + " IST"
              : "No service timestamp available"}
          </span>
          <button disabled={loading} onClick={() => refresh((n) => n + 1)}>
            <RefreshCw size={14} /> Refresh
          </button>
        </footer>
      </main>
    </>
  );
}
const path = location.pathname.replace(/\/$/, "");
const city =
  path === "/city" ||
  (path === "" &&
    ["#overview", "#registry", "#pipeline", "#street-map"].includes(
      location.hash,
    ));
createRoot(document.getElementById("root")!).render(
  city ? <App /> : <AccountWorkspace />,
);
