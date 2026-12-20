import { useState, useEffect } from "react";
import { MetroFeed } from "./MetroFeed";
import {
  journeyFare,
  journeyTime,
  itinerary,
  stationName,
  type Network,
} from "./metro";
import { workspaceRequest } from "./workspaceRequest";
type Road = { minutes: number; metres: number };
type Options = { vehicle: Road | null; walking: Road | null };
// Small multinomial Naive Bayes intent model. No trip requests leave the browser as text.
const examples = [
  [
    "fastest way",
    "quick trip",
    "shortest time",
    "in a hurry",
    "quickest route",
    "arrive early",
    "save time",
    "fast journey",
  ],
  [
    "cheapest way",
    "low cost",
    "budget trip",
    "save money",
    "cheap tickets",
    "lowest fare",
    "affordable journey",
    "least expensive",
    "economical route",
  ],
];
const training = examples.map((rows) => rows.join(" ").split(" "));
const vocabulary = new Set(training.flat());
function priority(input: string) {
  const words = input
    .toLowerCase()
    .split(/\W+/)
    .filter((token) => vocabulary.has(token));
  const scores = training.map((tokens) =>
    words.reduce(
      (score, word) =>
        score +
        Math.log(
          (1 + tokens.filter((t) => t === word).length) /
            (tokens.length + vocabulary.size),
        ),
      0,
    ),
  );
  return scores[1] > scores[0] ? "cheapest" : "fastest";
}
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function grams(s: string) {
  return new Set(Array.from(s.slice(1), (_, i) => s.slice(i, i + 2)));
}
// Character bigram similarity tolerates small spelling differences in station names.
export function matchStation(net: Network, phrase: string) {
  const query = clean(phrase),
    q = grams(query);
  if (query.length < 3) return "";
  const ranks = net.stations
    .map((s) => {
      const score = Math.max(
        ...[stationName(s), s.id].map((n) => {
          const word = clean(n),
            g = grams(word);
          return query === word
            ? 2
            : word.startsWith(query)
              ? 1 + query.length / word.length
              : (2 * [...q].filter((x) => g.has(x)).length) / (q.size + g.size);
        }),
      );
      return { id: s.id, score };
    })
    .sort((a, b) => b.score - a.score);
  return ranks[0]?.score >= 0.55 && ranks[0].score !== ranks[1]?.score
    ? ranks[0].id
    : "";
}
function Planner({ net }: { net: Network }) {
  const [start, from] = useState(""),
    [end, to] = useState(""),
    [text, write] = useState(""),
    [note, say] = useState("");
  const [goal, prefer] = useState("fastest"),
    [rates, price] = useState([35, 15, 60, 20]),
    [roads, set] = useState<Options | null>();
  const station = (id: string) => net.stations.find((s) => s.id === id);
  const a = station(start),
    b = station(end),
    valid = a && b && a !== b;
  const legs = valid ? itinerary(net, start, end) : [],
    time = journeyTime(net, legs);
  const fare = journeyFare(net, start, end);
  const cost =
    net.fare_paise?.[net.stations.indexOf(a!)]?.[net.stations.indexOf(b!)];
  const options = [...net.stations]
    .sort((a, b) => stationName(a).localeCompare(stationName(b)))
    .map((s) => (
      <option key={s.id} value={s.id}>
        {stationName(s)}
      </option>
    ));
  useEffect(() => {
    set(undefined);
    if (!a || !b || a === b) return;
    const c = new AbortController();
    workspaceRequest("users/station-route", {
      method: "POST",
      signal: AbortSignal.any([c.signal, AbortSignal.timeout(90000)]),
      body: JSON.stringify({ start: a.point, end: b.point }),
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((v) => {
        if (!c.signal.aborted) set(v);
      })
      .catch(() => {
        if (!c.signal.aborted) set(null);
      });
    return () => c.abort();
  }, [a, b]);
  function parse(input: string) {
    write(input);
    const parts = input
      .toLowerCase()
      .replace(/^.*?\bfrom\s+/, "")
      .replace(
        /\b(plan|trip|cheap|cheapest|fastest|quickest|budget|please|station|metro)\b/g,
        " ",
      )
      .trim()
      .split(/\s+to\s+/);
    const x = matchStation(net, parts[0]),
      y = matchStation(net, parts[1] ?? "");
    from(x);
    to(y);
    prefer(priority(input));
    say(
      x && y && x !== y
        ? "Check the matched stations before travelling."
        : "Choose two different stations below.",
    );
  }
  useEffect(() => {
    const receive = (e: Event) => parse((e as CustomEvent<string>).detail);
    window.addEventListener("travel-plan", receive);
    return () => window.removeEventListener("travel-plan", receive);
  });
  const road = roads?.vehicle;
  const rows = [
    {
      name: "Metro",
      minutes: time ? Math.ceil(time.total / 60) : null,
      price: cost ? cost / 100 : null,
    },
    ...["Auto", "Cab"].map((name, i) => ({
      name,
      minutes: road?.minutes ?? null,
      price: road
        ? Math.round(rates[i * 2] + (rates[i * 2 + 1] * road.metres) / 1000)
        : null,
    })),
    {
      name: "Walking",
      minutes: roads?.walking?.minutes ?? null,
      price: roads?.walking ? 0 : null,
    },
  ];
  const score = (r: (typeof rows)[number]) =>
    goal === "fastest" ? r.minutes : r.price;
  const best = rows
    .filter(
      (r) => score(r) != null && !(goal === "cheapest" && r.name === "Walking"),
    )
    .sort((x, y) => score(x)! - score(y)!)[0];
  return (
    <div className="journey">
      <section>
        <h2>Plan a station-to-station trip</h2>
        <p>
          Type your journey or use Voice assistant. Local text matching suggests
          stops. The planner ranks available routes by time or cost.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            parse(text);
          }}
        >
          <label>
            Journey request
            <input
              placeholder="Cheapest trip from Kengeri to Lalbagh"
              value={text}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <button className="primary">Plan trip</button>
        </form>
        <div role="status">{note}</div>
        <div className="plan-grid">
          {["From", "To"].map((n, i) => (
            <label key={n}>
              {n}
              <select
                data-voice-station={i ? "to" : "from"}
                value={i ? end : start}
                onChange={(e) => (i ? to : from)(e.target.value)}
              >
                <option value="">Choose station</option>
                {options}
              </select>
            </label>
          ))}
        </div>
        <label>
          Priority
          <select value={goal} onChange={(e) => prefer(e.target.value)}>
            <option value="fastest">Fastest</option>
            <option value="cheapest">Lowest motorised cost</option>
          </select>
        </label>
        {valid && (
          <div className="plan-results" aria-live="polite">
            <h2>Travel cost comparison</h2>
            {roads === undefined ? (
              <p>Calculating street routes…</p>
            ) : (
              best && (
                <p>
                  Suggested for this priority · <strong>{best.name}</strong>
                </p>
              )
            )}
            {rows.map((r) => (
              <div key={r.name} className="journey-row">
                <b>{r.name}</b>
                <span>
                  {r.minutes ? r.minutes + " min" : "Time unavailable"}
                </span>
                <strong>
                  {r.name === "Metro"
                    ? (fare ?? "Fare unavailable")
                    : r.price === null
                      ? "Unavailable"
                      : "₹" + r.price}
                </strong>
              </div>
            ))}
            <p>
              Metro uses the saved fare table. Auto and cab use editable sample
              rates, not live quotes. Times exclude initial waits, pickup,
              access gaps and live traffic.
            </p>
            <details>
              <summary>Edit example rates · base + distance</summary>
              {["Auto base ₹", "Auto ₹/km", "Cab base ₹", "Cab ₹/km"].map(
                (n, i) => (
                  <label key={n}>
                    {n}
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      value={rates[i]}
                      onChange={(e) =>
                        price(
                          rates.map((v, j) =>
                            i === j
                              ? Math.min(9999, Math.max(0, +e.target.value))
                              : v,
                          ),
                        )
                      }
                    />
                  </label>
                ),
              )}
            </details>
            <ol>
              {legs.map((leg, i) => (
                <li key={i}>
                  {i ? "Change at " : "Board at "}
                  {stationName(station(leg.line.stops[leg.from])!)} ·{" "}
                  {leg.line.name} →{" "}
                  {stationName(station(leg.line.stops[leg.to])!)}
                </li>
              ))}
            </ol>
            <a
              href={
                "/workspace?" +
                new URLSearchParams({ view: "metro", from: start, to: end })
              }
            >
              Open metro route ↗
            </a>
          </div>
        )}
      </section>
    </div>
  );
}
export default function JourneyPlanner() {
  return <MetroFeed>{(net) => <Planner net={net} />}</MetroFeed>;
}
