import { useEffect, useRef, useState } from "react";
import { api } from "./workspaceApi";
import { MetroFeed } from "./MetroFeed";
import { itinerary, stationName, type Network } from "./metro";
import { nearby, type Directory } from "./stationPlaces";
import { bengaluruTime } from "./bengaluruTime";

type Favourite = { start: string; end: string };
type Notice = { line: string; message: string; expires: string };
type Road = {
  live: boolean;
  routes: { covered_m?: number; parts: { level: string; metres: number }[] }[];
};
type Weather = {
  chance: number | null;
  amount: number | null;
  time: string;
  provider: string;
};
export function saveFile(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function Guide({ network: n }: { network: Network }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dir, set] = useState<Directory | null>();
  useEffect(() => {
    api<Directory>("city/tiles/venues")
      .then(set)
      .catch(() => set(null));
  }, []);
  const coords = n.stations.map((s) => s.point);
  const [xmin, ymin] = [0, 1].map((i) => Math.min(...coords.map((p) => p[i])));
  const [dx, dy] = [0, 1].map(
    (i) => Math.max(...coords.map((p) => p[i])) - [xmin, ymin][i],
  );
  const scale = 850 / Math.max(dx, dy, 0.01);
  const xy = ([x, y]: number[]) => [
    60 + (x - xmin) * scale,
    910 - (y - ymin) * scale,
  ];
  const stations = [...n.stations].sort((a, b) =>
    stationName(a).localeCompare(stationName(b)),
  );
  return (
    <section className="owner-panel">
      <h2>Take Bengaluru with you</h2>
      <p>
        Download a standalone HTML file. Open it in your browser without
        internet and use Find to search for a station. Download again for
        updates.
      </p>
      <button
        disabled={dir === undefined}
        onClick={() =>
          saveFile(
            "Bengaluru-guide.html",
            '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bengaluru metro guide</title><style>body{font:16px/1.55 system-ui;background:#351324;color:#fff1dd;margin:auto;max-width:900px;padding:20px}a{color:#ffd09a}section{border-top:1px solid #946879;padding:12px 0}svg{width:100%;min-width:680px}aside{overflow:auto}</style><body>' +
              ref.current!.innerHTML +
              "</body></html>",
            "text/html",
          )
        }
      >
        Download offline guide
      </button>
      <div ref={ref}>
        <h2 id="rail-map">Namma Metro · Bengaluru</h2>
        <p>
          {stations.length} stations · Schedule valid through {n.valid_until} ·
          Snapshot {bengaluruTime(n.checked_at)}. Check for service changes
          before travel.
        </p>
        <p>
          <a href="https://www.india.gov.in/directory/helpline">
            Emergency assistance
          </a>{" "}
          <a href="tel:112">112</a> · Calls require network service.
        </p>
        <p>
          {dir
            ? "Nearby places are straight-line estimates from OpenStreetMap contributors. Verify availability locally."
            : "Nearby directory unavailable. Map and station list only."}
        </p>
        <p>
          <a href="https://github.com/reclaimchennai/India_GTFS">
            Reclaim City GTFS
          </a>{" "}
          · {n.version} ·{" "}
          <a href="https://www.openstreetmap.org/copyright">
            © OpenStreetMap contributors
          </a>
        </p>
        <aside>
          <svg
            viewBox="0 0 980 980"
            role="img"
            aria-label="Metro lines with numbered stops"
          >
            {n.lines.map((l) => (
              <polyline
                key={l.id}
                fill="none"
                stroke={l.color}
                strokeWidth="8"
                points={l.points.map((p) => xy(p).join(",")).join(" ")}
              />
            ))}
            {stations.map((s, i) => {
              const [x, y] = xy(s.point);
              return (
                <a key={s.id} href={"#station-" + i}>
                  <title>{stationName(s)}</title>
                  <circle cx={x} cy={y} r="9" fill="#fff1dd" />
                  <text
                    x={x}
                    y={y + 4}
                    fontSize="11"
                    fontWeight="bold"
                    fill="#331020"
                    textAnchor="middle"
                  >
                    {i + 1}
                  </text>
                </a>
              );
            })}
          </svg>
        </aside>
        {n.lines.map((l) => (
          <p key={l.id}>
            <strong
              style={{ borderLeft: "8px solid " + l.color, paddingLeft: 8 }}
            >
              {l.name}
            </strong>{" "}
            ·{" "}
            {l.stops
              .map((id) => stations.findIndex((s) => s.id === id) + 1)
              .join(" → ")}
          </p>
        ))}
        {stations.map((s, i) => (
          <section id={"station-" + i} key={s.id}>
            <b>
              {i + 1}. {stationName(s)}
            </b>{" "}
            ·{" "}
            {n.lines
              .filter((l) => l.stops.includes(s.id))
              .map((l) => l.name)
              .join(" / ")}
            {dir &&
              nearby(dir.entries, s, "all").map(({ place, metres }) => (
                <div key={place.kind}>
                  {place.kind} · {place.name} · {Math.round(metres)} m
                </div>
              ))}
            <a href="#rail-map">Back to map</a>
          </section>
        ))}
      </div>
    </section>
  );
}
function Contact() {
  const [suffix, set] = useState<string>(),
    [error, note] = useState(
      location.search.includes("contactFailed") ? "Number was not saved." : "",
    );
  useEffect(() => {
    api<{ suffix: string }>("users/contact")
      .then((d) => set(d.suffix))
      .catch(() => note("Contact settings unavailable."));
  }, []);
  async function save(phone: string) {
    try {
      const result = await api<{ suffix: string }>("users/contact", "PUT", {
        phone,
        consent: !!phone,
      });
      set(result.suffix);
      note(phone ? "Number saved." : "Number removed.");
    } catch {
      note("Could not update your number.");
    }
  }
  return (
    <section className="owner-panel">
      <h3>Mobile contact</h3>
      <p>
        SMS delivery is unavailable. Device notifications work without a number.
      </p>
      {suffix ? (
        <>
          <span>+91 ••••••{suffix} </span>
          <button onClick={() => save("")}>Remove number</button>
        </>
      ) : (
        suffix === "" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save("+91" + new FormData(e.currentTarget).get("phone"));
            }}
          >
            <label>
              +91{" "}
              <input
                type="tel"
                name="phone"
                pattern="[6-9][0-9]{9}"
                placeholder="10 digits"
                required
              />
            </label>{" "}
            <label>
              <input type="checkbox" required /> Save for SMS route alerts
            </label>{" "}
            <button>Save number</button>
          </form>
        )
      )}
      <p role="status">{error}</p>
    </section>
  );
}
function Watch({
  network: n,
  saved,
}: {
  network: Network;
  saved: Favourite[];
}) {
  const params = new URLSearchParams(location.search);
  const [start, a] = useState(params.get("from") || saved[0]?.start || ""),
    [end, b] = useState(params.get("to") || saved[0]?.end || "");
  const [watch, toggle] = useState(false),
    [device, notify] = useState(false),
    [status, show] = useState<string[]>([]),
    [tick, reload] = useState(0),
    [warning, warn] = useState("");
  const last = useRef("");
  const from = n.stations.find((s) => s.id === start),
    to = n.stations.find((s) => s.id === end);
  const options = n.stations.map((s) => (
    <option key={s.id} value={s.id}>
      {stationName(s)}
    </option>
  ));
  function change(x: string, y: string) {
    a(x);
    b(y);
    toggle(false);
    show([]);
    last.current = "";
  }
  useEffect(() => {
    if (!watch || !from || !to || from === to) return;
    const controller = new AbortController(),
      signal = controller.signal;
    let pending = false;
    async function check(
      origin: NonNullable<typeof from>,
      destination: NonNullable<typeof to>,
    ) {
      if (pending || signal.aborted) return;
      pending = true;
      const alerts: string[] = [],
        info: string[] = [];
      const legs = itinerary(n, origin.id, destination.id);
      const [notices, road, ...weather] = await Promise.all([
        api<Notice[]>("users/notices", "GET", undefined, signal).catch(
          () => null,
        ),
        api<Road>(
          "traffic/route",
          "POST",
          { start: origin.point, end: destination.point },
          signal,
        ).catch(() => null),
        ...[origin, destination].map((s) =>
          api<Weather>(
            "environment/current",
            "POST",
            { longitude: s.point[0], latitude: s.point[1] },
            signal,
          ).catch(() => null),
        ),
      ] as const);
      pending = false;
      if (signal.aborted) return;
      if (notices && legs.length) {
        const affected = notices.filter(
          (m) =>
            legs.some((l) => l.line.id === m.line) &&
            Date.parse(m.expires) > Date.now(),
        );
        for (const m of affected)
          alerts.push(
            "Metro · " +
              n.lines.find((l) => l.id === m.line)?.name +
              " · " +
              m.message,
          );
        info.push(
          "Metro checks use admin notices only. No live operator feed.",
        );
      } else info.push("Metro notices unavailable.");
      const route = road?.routes[0];
      if (route && (road?.live || route.covered_m)) {
        const heavy = route.parts
          .filter((p) => ["Heavy", "Indefinite", "Delay"].includes(p.level))
          .reduce((sum, p) => sum + p.metres, 0);
        if (heavy)
          alerts.push(
            "Road delays · " + Math.round(heavy) + " m on the first route",
          );
        info.push(
          road?.live
            ? "Road traffic feed"
            : "Partial road coverage from bus observations",
        );
      } else info.push("No observed road coverage.");
      weather.forEach((w, i) => {
        const name = stationName(i ? destination : origin);
        if (!w) {
          info.push(name + " · Weather unavailable");
          return;
        }
        if ((w.amount ?? 0) > 0 || (w.chance ?? 0) >= 60)
          alerts.push(
            name +
              " · " +
              ((w.amount ?? 0) > 0
                ? "Rain indicated"
                : w.chance + "% rain chance"),
          );
        info.push(
          name +
            " · " +
            w.provider +
            " · " +
            bengaluruTime(w.time) +
            " · " +
            (w.chance == null
              ? "Chance unavailable"
              : w.chance + "% rain chance"),
        );
      });
      const key = alerts.join(" · ");
      if (device && key && last.current !== key)
        try {
          const title = "UrbanTwin · Travel alert";
          const options = { body: key, tag: "urbantwin-trip" };
          if ("serviceWorker" in navigator) {
            await navigator.serviceWorker.register("/route-notifications.js");
            const worker = await navigator.serviceWorker.ready;
            if (signal.aborted) return;
            await worker.showNotification(title, options);
          } else new Notification(title, options);
        } catch {
          warn("System notifications unavailable. Alerts are shown here.");
        }
      last.current = key;
      show([
        ...alerts,
        ...info,
        "Checked " + bengaluruTime(new Date().toISOString()),
      ]);
    }
    const run = () => void check(from, to);
    run();
    const id = window.setInterval(run, 15 * 60000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [watch, from, to, n, tick, device]);
  return (
    <section className="owner-panel">
      <h2>Watch a journey</h2>
      <small>
        Device notifications can appear on your lock screen with station names.
        Browser support varies.
      </small>
      <p>
        Checks both stations for rain, the connecting road for delays and metro
        lines for admin notices every 15 minutes while this page is open. Rain
        alerts start at 60% chance or a positive amount.
      </p>
      {saved
        .filter((s) => s.end)
        .map((s) => (
          <button key={s.start + s.end} onClick={() => change(s.start, s.end)}>
            {n.stations.find((v) => v.id === s.start)?.name} →{" "}
            {n.stations.find((v) => v.id === s.end)?.name}
          </button>
        ))}
      <div className="hub-tools">
        <label>
          From station
          <select value={start} onChange={(e) => change(e.target.value, end)}>
            <option value="">Choose station</option>
            {options}
          </select>
        </label>
        <label>
          To station
          <select value={end} onChange={(e) => change(start, e.target.value)}>
            <option value="">Choose station</option>
            {options}
          </select>
        </label>
      </div>
      <div className="hub-tools">
        <button
          disabled={!from || !to || start === end}
          onClick={() => {
            toggle(!watch);
            show([]);
            last.current = "";
          }}
        >
          {watch ? "Stop checks" : "Start checks"}
        </button>
        {watch && (
          <button onClick={() => reload((t) => t + 1)}>Check now</button>
        )}
        <button
          onClick={async () => {
            if (device) {
              notify(false);
              return;
            }
            try {
              if ((await Notification.requestPermission()) === "granted") {
                notify(true);
                warn("");
                last.current = "";
                return;
              }
            } catch {
              /* unsupported */
            }
            warn("Device notifications unavailable. You can still check here.");
          }}
        >
          {device ? "Mute device" : "Enable device notifications"}
        </button>
        {from && to && start !== end && (
          <a
            href={
              "/workspace?" +
              new URLSearchParams({ view: "alerts", from: start, to: end })
            }
          >
            Shareable route link ↗
          </a>
        )}
      </div>
      <div role="status">
        {warning}
        {watch && !status.length && "Checking route…"}
        {status.map((s, i) => (
          <p key={i}>{s}</p>
        ))}
      </div>
    </section>
  );
}
export function TravelTools({
  offline,
  saved,
  demo,
}: {
  offline: boolean;
  saved: Favourite[];
  demo: boolean;
}) {
  return (
    <div className="owner hub">
      {!offline && !demo && <Contact />}
      <MetroFeed>
        {(n) =>
          offline ? <Guide network={n} /> : <Watch network={n} saved={saved} />
        }
      </MetroFeed>
    </div>
  );
}
