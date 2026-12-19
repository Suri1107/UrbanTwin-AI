import { useState } from "react";
import { Download } from "lucide-react";
import "./engagement.css";
import VisitCalendar, { type CalendarData } from "./VisitCalendar";

export type EngagementData = {
  calendar?: CalendarData;
  audience: { scope: string; people: number; returning_count: number }[];
  cells: { tab: string; weekday: number; hour: number; visits: number }[];
};
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const shades = [
  "#361528",
  "#784060",
  "#b55e87",
  "#f18c89",
  "#ffc379",
  "#92ead5",
];
const hour = (n: number) => String(n).padStart(2, "0") + ":00";
const slot = (i: number) =>
  weekdays[Math.floor(i / 24)] +
  " · " +
  hour(i % 24) +
  "–" +
  hour((i % 24) + 1);
const count = (n: number) => n.toLocaleString("en-IN");
const quantity = (n: number) => count(n) + (n === 1 ? " visit" : " visits");

export default function Engagement({
  stats,
  filter,
  choose,
  labels,
  start,
  end,
  demos,
}: {
  stats: EngagementData;
  filter: string;
  choose: (tab: string) => void;
  labels: Record<string, string>;
  start: string;
  end: string;
  demos: boolean;
}) {
  const tabs = Object.keys(labels).map((tab) => ({ tab }));
  const [hourly, setHourly] = useState(false);
  const [selection, select] = useState<number>();
  const scope = tabs.some((t) => t.tab === filter) ? filter : "all";
  const grid = Array<number>(168).fill(0);
  for (const cell of stats.cells) {
    if (scope === "all" || cell.tab === scope)
      grid[(cell.weekday - 1) * 24 + cell.hour] += cell.visits;
  }
  const total = grid.reduce((a, b) => a + b, 0);
  const max = Math.max(...grid);
  const peak = grid.indexOf(max);
  const active = selection ?? peak;
  const group = stats.audience.find((a) => a.scope === scope);
  const people = group?.people ?? 0;
  const repeats = group?.returning_count ?? 0;
  const share = people ? Math.round((repeats * 100) / people) : 0;
  function download() {
    const rows = grid.map((v, i) =>
      [start, end, scope, demos, weekdays[Math.floor(i / 24)], i % 24, v].join(
        ",",
      ),
    );
    const csv = [
      "start_ist,end_ist,tab,includes_demos,weekday,hour_ist,visits",
      ...rows,
    ].join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "visits-" + scope + "-" + start + "-" + end + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="owner-panel engagement">
      <div className="owner-row">
        <h2>Visit patterns</h2>
        <div className="engage-tools">
          <select
            aria-label="Filter visit patterns by tab"
            value={scope}
            onChange={(e) => {
              choose(e.target.value);
              select(undefined);
            }}
          >
            <option value="all">All tabs</option>
            {tabs.map((t) => (
              <option key={t.tab} value={t.tab}>
                {labels[t.tab] ?? t.tab}
              </option>
            ))}
          </select>
          {stats.calendar && (
            <button aria-expanded={hourly} onClick={() => setHourly(!hourly)}>
              {hourly ? "Hide hourly" : "Show hourly"}
            </button>
          )}
          <button onClick={download} disabled={!total}>
            <Download size={15} aria-hidden />
            Hourly CSV
          </button>
        </div>
      </div>
      {stats.calendar && (
        <VisitCalendar
          calendar={stats.calendar}
          scope={scope}
          end={end}
          shades={shades}
          demos={demos}
        />
      )}
      {!total ? (
        <p>No tab visits recorded for the selected dashboard period.</p>
      ) : (
        <>
          <p>
            {quantity(total)} · {start} to {end} · Bengaluru time ·{" "}
            {demos ? "Includes demo visits" : "Registered visitors only"}
          </p>
          <div
            className={
              hourly || !stats.calendar
                ? "engage-layout"
                : "engage-layout repeat-only"
            }
          >
            <div className="engage-time" hidden={!hourly && !!stats.calendar}>
              <h3>
                Busiest slot · {slot(peak)} · {quantity(max)}
              </h3>
              <div className="engage-scroll">
                <div
                  className="engage-map"
                  role="group"
                  aria-label="Hourly tab visits. Use arrow keys to inspect."
                >
                  <span />
                  {grid.slice(0, 24).map((_, i) => (
                    <small key={i}>
                      {i % 3 === 0 ? hour(i).slice(0, 2) : ""}
                    </small>
                  ))}
                  {weekdays.map((day, d) => (
                    <div key={day} className="engage-weekday">
                      <small>{day}</small>
                      {grid.slice(d * 24, d * 24 + 24).map((v, h) => {
                        const index = d * 24 + h;
                        const label = slot(index) + " · " + quantity(v);
                        return (
                          <button
                            key={index}
                            title={label}
                            aria-label={label}
                            aria-pressed={active === index}
                            style={{
                              background: shades[Math.ceil((v * 5) / max)],
                            }}
                            tabIndex={index === active ? 0 : -1}
                            onFocus={() => select(index)}
                            onClick={() => select(index)}
                            onKeyDown={(e) => {
                              const step = (
                                {
                                  ArrowLeft: -1,
                                  ArrowRight: 1,
                                  ArrowUp: -24,
                                  ArrowDown: 24,
                                } as Record<string, number>
                              )[e.key];
                              if (!step) return;
                              e.preventDefault();
                              const buttons = e.currentTarget
                                .closest(".engage-map")
                                ?.querySelectorAll("button");
                              buttons?.[index + step]?.focus();
                            }}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
              <div className="owner-row">
                <strong aria-live="polite">
                  {slot(active)} · {quantity(grid[active])}
                </strong>
                <span className="engage-scale">
                  0{" "}
                  {shades.map((s) => (
                    <i key={s} style={{ background: s }} />
                  ))}{" "}
                  {count(max)}
                </span>
              </div>
              <small>
                Select a cell to inspect visits summed across matching weekdays.
                Today is partial.
              </small>
            </div>
            <div className="engage-repeat">
              <h3>Repeat visitors</h3>
              {people ? (
                <>
                  <div
                    className="engage-ring"
                    style={{
                      background:
                        "conic-gradient(#92ead5 " + share + "%,#bfa4ff 0)",
                    }}
                  >
                    <strong>{share}%</strong>
                  </div>
                  <div className="owner-row">
                    <span>2+ days</span>
                    <b>{count(repeats)}</b>
                  </div>
                  <div className="owner-row">
                    <span>One day</span>
                    <b>{count(people - repeats)}</b>
                  </div>
                  <small>
                    Of {count(people)} registered visitors to this selection.
                    Repeat visits must fall on different days.
                  </small>
                </>
              ) : (
                <p>
                  No registered visitors. Demo visits cannot be linked across
                  days.
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
