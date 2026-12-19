import { useLayoutEffect, useRef, useState } from "react";

export type CalendarData = {
  since: string;
  days: { day: string; tab: string; visits: number }[];
};
const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const full = format({
  weekday: "short",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const monthName = format({ month: "long", year: "numeric" });
const short = format({ month: "short" });
const dayMs = 86400000;
const quantity = (n: number) =>
  n.toLocaleString("en-IN") + (n === 1 ? " visit" : " visits");

export default function VisitCalendar({
  calendar,
  end,
  scope,
  demos,
  shades,
}: {
  calendar: CalendarData;
  end: string;
  scope: string;
  demos: boolean;
  shades: string[];
}) {
  const [month, setMonth] = useState("");
  const [selected, select] = useState(end);
  const [hover, preview] = useState<string>();
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = scroll.current.scrollWidth;
  }, [end, month]);
  const totals = new Map<string, number>();
  for (const row of calendar.days) {
    if (scope === "all" || row.tab === scope)
      totals.set(row.day, (totals.get(row.day) ?? 0) + row.visits);
  }
  // Treat the API's IST date strings as calendar days without browser timezone shifts.
  const year = Array.from({ length: 365 }, (_, i) => {
    const date = new Date(Date.parse(end) - (364 - i) * dayMs);
    const day = date.toISOString().slice(0, 10);
    const visits = day < calendar.since ? null : (totals.get(day) ?? 0);
    return {
      date,
      day,
      visits,
      month: day.slice(0, 7),
      label:
        full.format(date) +
        " · " +
        (visits === null ? "No data" : quantity(visits)),
    };
  });
  const months = new Map(year.map((d) => [d.month, monthName.format(d.date)]));
  const days = year.filter((d) => !months.has(month) || d.month === month);
  const offset = (days[0].date.getUTCDay() + 6) % 7;
  const columns = Math.ceil((days.length + offset) / 7);
  const sum = days.reduce((n, d) => n + (d.visits ?? 0), 0);
  const max = Math.max(...days.map((d) => d.visits ?? 0));
  const current = days.find((d) => d.day === selected) ?? days.at(-1)!;
  const inspected = days.find((d) => d.day === hover) ?? current;
  const starts = days.flatMap((d, i) =>
    i === 0 || days[i - 1].month !== d.month
      ? [{ col: Math.floor((i + offset) / 7), name: short.format(d.date) }]
      : [],
  );
  return (
    <div className="visit-calendar">
      <div className="owner-row">
        <h3>
          {days.some((d) => d.visits !== null) ? quantity(sum) : "No data"} ·{" "}
          {months.get(month) ?? "Last 365 days"}
        </h3>
        <select
          aria-label="Visit calendar month"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            preview(undefined);
            select(
              year
                .filter((d) => !e.target.value || d.month === e.target.value)
                .at(-1)!.day,
            );
          }}
        >
          <option value="">Last 365 days</option>
          {[...months].reverse().map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <small>
        Bengaluru time ·{" "}
        {demos ? "Includes demo visits" : "Registered visitors only"} · Today is
        partial
      </small>
      <div className="calendar-scroll" ref={scroll}>
        <div
          className="calendar-grid"
          role="group"
          aria-label="Daily visits. Use arrow keys to inspect dates."
          style={{
            gridTemplateColumns:
              "36px repeat(" + columns + ",minmax(12px, 1fr))",
            maxWidth: 42 + columns * 27,
          }}
        >
          {starts.map(({ col, name }, i) =>
            starts[i + 1] && starts[i + 1].col - col < 2 ? null : (
              <span
                key={col}
                className="calendar-month"
                style={{ gridColumn: col + 2, gridRow: 1 }}
              >
                {name}
              </span>
            ),
          )}
          {["Mon", "", "Wed", "", "Fri", "", "Sun"].map((day, i) => (
            <span
              key={i}
              className="calendar-weekday"
              style={{ gridColumn: 1, gridRow: i + 2 }}
            >
              {day}
            </span>
          ))}
          {days.map((d, i) => {
            const value = d.visits;
            return (
              <button
                key={d.day}
                aria-label={d.label}
                title={d.label}
                aria-pressed={current === d}
                tabIndex={current === d ? 0 : -1}
                style={{
                  gridColumn: Math.floor((i + offset) / 7) + 2,
                  gridRow: ((i + offset) % 7) + 2,
                  background:
                    value === null
                      ? "transparent"
                      : shades[value ? Math.ceil((value * 5) / max) : 0],
                }}
                className={value === null ? "no-record" : ""}
                onMouseEnter={() => preview(d.day)}
                onMouseLeave={() => preview(undefined)}
                onClick={() => select(d.day)}
                onFocus={() => {
                  preview(undefined);
                  select(d.day);
                }}
                onKeyDown={(e) => {
                  const delta = (
                    {
                      ArrowUp: -1,
                      ArrowDown: 1,
                      ArrowLeft: -7,
                      ArrowRight: 7,
                    } as Record<string, number>
                  )[e.key];
                  if (!delta) return;
                  e.preventDefault();
                  const buttons =
                    e.currentTarget.parentElement?.querySelectorAll("button");
                  buttons?.[i + delta]?.focus();
                }}
              />
            );
          })}
        </div>
      </div>
      <div className="owner-row">
        <strong aria-live="polite">{inspected.label}</strong>
        <span className="engage-scale">
          Less{" "}
          {shades.map((s) => (
            <i key={s} style={{ background: s }} />
          ))}{" "}
          More
        </span>
      </div>
      <small>
        Outlined empty squares predate available records. Select a month for its
        total within the last 365 days.
      </small>
    </div>
  );
}
