import { useEffect, useState } from "react";
import { CorridorMap, type TrafficNetwork } from "./TrafficPanel";
import { SeriesChart } from "./SeriesChart";

type Kind = "closure" | "surge" | "rainfall" | "capacity";
type Params = { kind: Kind; road: string; day: string; amount: number };
type Reading = {
  road_id: string;
  speed: number;
  volume: number;
  congestion: number;
  utilization: number | null;
  closed: boolean;
};
type Frame = {
  roads: Reading[];
  demand: number;
  routed: number;
  unreachable: number;
  diverted: number;
  vehicle_minutes: number;
  mean_minutes: number | null;
  excess_mm: number;
};
type Saved = { id: number; parameters: Params };
type Run = Saved & {
  baseline: Frame[];
  outcome: Frame[];
  network: TrafficNetwork["roads"];
  engine: string;
};
type Api = <T>(
  path: string,
  method?: string,
  body?: unknown,
  signal?: AbortSignal,
) => Promise<T>;
const names: Record<Kind, string> = {
  closure: "Road closure",
  surge: "Demand surge",
  rainfall: "Heavy rainfall",
  capacity: "Capacity improvement",
};
const fmt = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export function SimulationLab({
  network,
  api,
}: {
  network: TrafficNetwork;
  api: Api;
}) {
  const initial: Params = {
    kind: "closure",
    road: network.roads[0].id,
    day: network.last_day,
    amount: 0,
  };
  const [form, setForm] = useState(initial),
    [run, setRun] = useState<Run | null>(null),
    [history, setHistory] = useState<Saved[]>([]);
  const [hour, setHour] = useState(18),
    [playing, play] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [inspect, setInspect] = useState(initial.road);
  useEffect(() => {
    const c = new AbortController();
    api<Saved[]>("simulations", "GET", undefined, c.signal)
      .then((h) => {
        if (!c.signal.aborted)
          setHistory((old) => [
            ...old,
            ...h.filter((r) => !old.some((i) => i.id === r.id)),
          ]);
      })
      .catch(() => {
        if (!c.signal.aborted)
          setError("Could not load saved runs. Reload to retry.");
      });
    return () => c.abort();
  }, [api]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      if (hour >= 23) play(false);
      else setHour(hour + 1);
    }, 750);
    return () => clearTimeout(timer);
  }, [playing, hour]);
  async function open(id?: number) {
    setBusy(true);
    play(false);
    setError("");
    try {
      const result = id
        ? await api<Run>("simulations/" + id)
        : await api<Run>("simulations", "POST", form);
      setRun(result);
      setForm(result.parameters);
      setInspect(result.parameters.road);
      setHour(18);
      setHistory((old) => [result, ...old.filter((r) => r.id !== result.id)]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to open simulation.");
    } finally {
      setBusy(false);
    }
  }
  const baseline = run?.baseline[hour],
    outcome = run?.outcome[hour];
  const r = outcome?.roads.find((v) => v.road_id === inspect),
    b = baseline?.roads.find((v) => v.road_id === inspect);
  function reset() {
    play(false);
    setRun(null);
    setForm(initial);
    setHour(18);
    setError("");
  }
  return (
    <div className="env-panel">
      <section className="traffic-card">
        <div className="eyebrow">
          Bengaluru · 12 synthetic directional corridors
        </div>
        <h2>What changes on the network?</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
        >
          <fieldset disabled={busy} className="traffic-filters">
            <label>
              Scenario{" "}
              <select
                value={form.kind}
                onChange={(e) => {
                  const kind = e.target.value as Kind;
                  setForm({
                    ...form,
                    kind,
                    amount: kind === "closure" ? 0 : 25,
                  });
                }}
              >
                {Object.entries(names).map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Study date (IST){" "}
              <input
                type="date"
                required
                min={network.first_day}
                max={network.last_day}
                value={form.day}
                onChange={(e) => setForm({ ...form, day: e.target.value })}
              />
            </label>
            <label>
              {form.kind === "closure" || form.kind === "capacity"
                ? "Affected corridor"
                : "Inspect corridor"}{" "}
              <select
                value={form.road}
                onChange={(e) => setForm({ ...form, road: e.target.value })}
              >
                {network.roads.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            {form.kind !== "closure" && (
              <label>
                {form.kind === "rainfall" ? "Rain intensity" : "Increase"} ·{" "}
                {form.amount} {form.kind === "rainfall" ? "mm/h" : "%"}{" "}
                <input
                  type="range"
                  aria-label="Scenario magnitude"
                  min="0"
                  max={form.kind === "rainfall" ? 60 : 100}
                  value={form.amount}
                  onChange={(e) =>
                    setForm({ ...form, amount: +e.target.value })
                  }
                />
              </label>
            )}
            <button type="submit">
              {busy ? "Opening simulation…" : "Run and save scenario"}
            </button>
          </fieldset>
        </form>
        <label className="scope-control">
          Saved runs{" "}
          <select
            disabled={busy}
            value={run?.id ?? ""}
            onChange={(e) => void open(+e.target.value)}
          >
            <option value="" disabled>
              Choose a saved run
            </option>
            {history.map((h) => (
              <option key={h.id} value={h.id}>
                #{h.id} · {names[h.parameters.kind]} · {h.parameters.day}
              </option>
            ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
      </section>
      {run && outcome && baseline && r && b && (
        <>
          <section className="traffic-card">
            <div className="eyebrow">
              Saved run #{run.id} · {run.engine}
            </div>
            <h2>
              {names[run.parameters.kind]} · {run.parameters.day}
            </h2>
            <p>
              {run.parameters.kind === "closure"
                ? "Closed"
                : run.parameters.kind === "capacity"
                  ? "Improved"
                  : "Study corridor"}{" "}
              · {run.network.find((n) => n.id === run.parameters.road)?.name}
              {run.parameters.kind !== "closure" &&
                " · " +
                  run.parameters.amount +
                  (run.parameters.kind === "rainfall" ? " mm/h" : "%")}
            </p>
            <div className="traffic-filters">
              <label>
                Playback hour · {String(hour).padStart(2, "0")}:00 IST{" "}
                <input
                  type="range"
                  aria-label="Playback hour"
                  min="0"
                  max="23"
                  value={hour}
                  onChange={(e) => {
                    play(false);
                    setHour(+e.target.value);
                  }}
                />
              </label>
              <button
                onClick={() => {
                  if (!playing && hour === 23) setHour(0);
                  play(!playing);
                }}
              >
                {playing ? "Pause" : "Play"}
              </button>
              <button
                onClick={() => {
                  play(false);
                  setHour(0);
                }}
              >
                Stop
              </button>
              <button disabled={busy} onClick={reset}>
                Reset view
              </button>
            </div>
            <div className="traffic-map-grid">
              <CorridorMap
                roads={run.network}
                selected={inspect}
                atHour={outcome.roads}
                onRoad={setInspect}
              />
              <div>
                <h3>{run.network.find((n) => n.id === inspect)?.name}</h3>
                <p>
                  {r.closed ? "Closed to trips" : "Open"} ·{" "}
                  {r.utilization === null
                    ? "No usable capacity"
                    : fmt(r.utilization * 100) + "% capacity used"}
                </p>
                <p>
                  Assigned vehicles/hour · {fmt(b.volume)} → {fmt(r.volume)}
                </p>
                <p>
                  Speed · {fmt(b.speed)} → {fmt(r.speed)} km/h
                </p>
                <p>Map colours show speed loss from free flow.</p>
              </div>
            </div>
            <div className="traffic-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Network metric</th>
                    <th>Baseline</th>
                    <th>Scenario</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Demand (trips/h)", "demand"],
                      ["Routed trips/h", "routed"],
                      ["Unreachable trips/h", "unreachable"],
                      ["Trips using alternative paths/h", "diverted"],
                      ["Mean routed journey (min)", "mean_minutes"],
                      ["Total vehicle-minutes", "vehicle_minutes"],
                    ] as const
                  ).map(([label, k]) => (
                    <tr key={k}>
                      <th>{label}</th>
                      <td>{fmt(baseline[k])}</td>
                      <td>{fmt(outcome[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {run.parameters.kind === "rainfall" && (
              <p>
                Experimental surface-water excess · {fmt(outcome.excess_mm)} mm
                per hour across all four sectors under uniform assumed rainfall
                and drainage.
              </p>
            )}
            <h3>
              {run.parameters.kind === "closure"
                ? "Unreachable trips"
                : "Change in total vehicle-minutes"}{" "}
              by hour
            </h3>
            <SeriesChart
              hourly
              timezone="IST"
              unit={
                run.parameters.kind === "closure" ? "trips/h" : "vehicle-min"
              }
              selectedIndex={hour}
              onSelectIndex={(h) => {
                play(false);
                setHour(h);
              }}
              slots={run.outcome.map((f, i) => ({
                label: String(i).padStart(2, "0") + ":00 IST",
                value:
                  run.parameters.kind === "closure"
                    ? f.unreachable
                    : f.vehicle_minutes - run.baseline[i].vehicle_minutes,
                hours: 1,
              }))}
            />
            <a
              href={"/api/v1/simulations/" + run.id}
              download={"bengaluru-simulation-" + run.id + ".json"}
            >
              Download scenario and baseline (JSON)
            </a>
          </section>
        </>
      )}
    </div>
  );
}
