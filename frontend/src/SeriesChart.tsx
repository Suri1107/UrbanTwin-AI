import { useId, useState } from "react";
import {
  AreaChart,
  ChartColumn,
  ChartLine,
  ChartPie,
  ChartScatter,
} from "lucide-react";

export type Slot = { label: string; value: number | null; hours: number };
const views = [
  { name: "Line", icon: ChartLine },
  { name: "Scatter", icon: ChartScatter },
  { name: "Bar", icon: ChartColumn },
  { name: "Area", icon: AreaChart },
  { name: "Pie", icon: ChartPie },
] as const;
type View = (typeof views)[number]["name"];
const colours = [
  "#ff906e",
  "#ffca71",
  "#79d7bd",
  "#85bafa",
  "#cba2fc",
  "#fc96bd",
];
const number = (v: number) =>
  v.toLocaleString("en-IN", { maximumFractionDigits: 2 });

function Coverage({
  slots,
  hourly,
  timezone,
}: {
  slots: Slot[];
  hourly: boolean;
  timezone: string;
}) {
  const groups = hourly
    ? ["00–05", "06–11", "12–17", "18–23"].map((name, i) => ({
        name: name + " " + timezone,
        count: slots.slice(i * 6, i * 6 + 6).filter((s) => s.value !== null)
          .length,
        colour: colours[i],
      }))
    : [
        {
          name: "Complete days",
          count: slots.filter((s) => s.hours === 24).length,
          colour: colours[2],
        },
        {
          name: "Partial days",
          count: slots.filter((s) => s.hours > 0 && s.hours < 24).length,
          colour: colours[0],
        },
      ];
  groups.push({
    name: hourly ? "Missing hours" : "Missing days",
    count: slots.filter((s) => s.value === null).length,
    colour: colours[4],
  });
  const [choice, setChoice] = useState<number | null>(null);
  const total = slots.length;
  const slices = groups.map((group, i) => {
    const fraction = group.count / total;
    const start =
      (groups.slice(0, i).reduce((n, g) => n + g.count, 0) / total) *
        Math.PI *
        2 -
      Math.PI / 2;
    const end = start + fraction * Math.PI * 2;
    const at = (angle: number) =>
      [100 + 92 * Math.cos(angle), 100 + 92 * Math.sin(angle)].join(" ");
    return {
      ...group,
      percent: number(100 * fraction),
      full: group.count === total,
      path:
        "M100 100 L" +
        at(start) +
        " A92 92 0 " +
        (fraction > 0.5 ? 1 : 0) +
        " 1 " +
        at(end) +
        " Z",
    };
  });
  return (
    <div className="coverage-chart">
      <svg
        viewBox="0 0 200 200"
        role="img"
        aria-label={
          hourly
            ? "Coverage of 24 " + timezone + " hours"
            : "Coverage of the selected days"
        }
      >
        {slices.map(
          (g, i) =>
            g.count > 0 && (
              <g
                key={g.name}
                fill={g.colour}
                opacity={choice === null || choice === i ? 1 : 0.48}
                onClick={() => setChoice(choice === i ? null : i)}
              >
                <title>
                  {g.name + " · " + g.count + " (" + g.percent + "%)"}
                </title>
                {g.full ? (
                  <circle cx="100" cy="100" r="92" />
                ) : (
                  <path d={g.path} stroke="var(--surface)" strokeWidth="1.5" />
                )}
              </g>
            ),
        )}
      </svg>
      <div>
        <h4>
          {hourly
            ? "Coverage of 24 " + timezone + " hours"
            : "Coverage of " + total + " days"}
        </h4>
        <ul>
          {slices.map((g, i) => (
            <li key={g.name}>
              <button
                aria-pressed={choice === i}
                onClick={() => setChoice(choice === i ? null : i)}
              >
                <i style={{ background: g.colour }} />
                {g.name}
                <b>
                  {g.count} · {g.percent}%
                </b>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function SeriesChart({
  slots,
  unit,
  hourly = false,
  timezone = "UTC",
  selectedIndex,
  onSelectIndex,
}: {
  slots: Slot[];
  unit: string;
  hourly?: boolean;
  timezone?: string;
  selectedIndex?: number;
  onSelectIndex?: (index: number) => void;
}) {
  const id = useId();
  const [view, setView] = useState<View>(hourly ? "Bar" : "Line");
  const [localIndex, setLocalIndex] = useState(() =>
    hourly
      ? Math.max(
          0,
          slots.findIndex((s) => s.value !== null),
        )
      : slots.length - 1,
  );
  const index = selectedIndex ?? localIndex;
  const setIndex = onSelectIndex ?? setLocalIndex;
  const values = slots.flatMap((s) => (s.value === null ? [] : [s.value]));
  const barLike = view === "Bar" || view === "Area";
  const min = Math.min(...values),
    max = Math.max(...values);
  const pad = (max - min) * 0.12 || Math.max(Math.abs(max) * 0.04, 1);
  const low = barLike ? Math.min(0, min) : min - pad;
  const high = barLike ? Math.max(0, max) || 1 : max + pad;
  const x = (i: number) => ((i + 0.5) / slots.length) * 640;
  const y = (v: number) => 8 + ((high - v) / (high - low || 1)) * 134;
  const colour = (i: number) => colours[i % colours.length];
  const runs: number[][] = [];
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].value === null) continue;
    if (i === 0 || slots[i - 1].value === null) runs.push([]);
    runs[runs.length - 1].push(i);
  }
  const current = slots[index];
  const reading =
    current.label +
    " · " +
    (current.value === null
      ? "No accepted record"
      : number(current.value) +
        " " +
        unit +
        (hourly ? "" : " · " + current.hours + "/24 hours"));
  return (
    <div className="series-chart">
      <div className="chart-picker" role="group" aria-label="Chart type">
        {views.map(({ name, icon: Icon }) => (
          <button
            type="button"
            key={name}
            aria-pressed={name === view}
            onClick={() => setView(name)}
          >
            <Icon size={15} />
            {name}
          </button>
        ))}
      </div>
      {view === "Pie" ? (
        <Coverage slots={slots} hourly={hourly} timezone={timezone} />
      ) : (
        <>
          <output htmlFor={id}>{reading}</output>
          <div className="plot-body">
            <div className="plot-scale" aria-hidden="true">
              <span>{number(high)}</span>
              <span>{number((high + low) / 2)}</span>
              <span>{number(low)}</span>
            </div>
            <div className="plot-field">
              <svg
                viewBox="0 0 640 150"
                preserveAspectRatio="none"
                role="img"
                aria-label={view + " chart in " + unit}
              >
                <defs>
                  <linearGradient
                    id={id + "-ink"}
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    x2="640"
                    y1="0"
                    y2="0"
                  >
                    <stop stopColor={colours[0]} />
                    <stop offset="35%" stopColor={colours[1]} />
                    <stop offset="65%" stopColor={colours[2]} />
                    <stop offset="100%" stopColor={colours[4]} />
                  </linearGradient>
                </defs>
                {[8, 75, 142].map((h) => (
                  <line
                    key={h}
                    x1={0}
                    x2={640}
                    y1={h}
                    y2={h}
                    className="grid-rule"
                  />
                ))}
                {runs.map((run) => {
                  const pts = run
                    .map((i) => x(i) + "," + y(slots[i].value!))
                    .join(" ");
                  return (
                    <g key={run[0]}>
                      {view === "Area" && (
                        <polygon
                          points={
                            x(run[0]) +
                            "," +
                            y(0) +
                            " " +
                            pts +
                            " " +
                            x(run[run.length - 1]) +
                            "," +
                            y(0)
                          }
                          fill={"url(#" + id + "-ink)"}
                          opacity=".42"
                        />
                      )}
                      {(view === "Line" || view === "Area") && (
                        <polyline
                          points={pts}
                          fill="none"
                          stroke={"url(#" + id + "-ink)"}
                          strokeWidth="2.6"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                      {run.map((i) => {
                        const val = slots[i].value!;
                        return view === "Bar" ? (
                          <rect
                            key={i}
                            x={x(i) - 210 / slots.length}
                            width={420 / slots.length}
                            y={Math.min(y(0), y(val)) - (val === 0 ? 1 : 0)}
                            height={Math.max(2, Math.abs(y(0) - y(val)))}
                            rx={2}
                            fill={colour(i)}
                          />
                        ) : (
                          <circle
                            key={i}
                            cx={x(i)}
                            cy={y(val)}
                            r={view === "Scatter" ? 5 : 3.5}
                            fill={colour(i)}
                          />
                        );
                      })}
                    </g>
                  );
                })}
                <line
                  x1={x(index)}
                  x2={x(index)}
                  y1="2"
                  y2="148"
                  stroke="var(--cream)"
                  opacity=".7"
                  strokeDasharray="3 4"
                />
              </svg>
              <input
                id={id}
                type="range"
                min={0}
                max={slots.length - 1}
                value={index}
                aria-label={
                  hourly ? "Explore hourly values" : "Explore daily values"
                }
                aria-valuetext={reading}
                onChange={(e) => setIndex(Number(e.target.value))}
                onPointerMove={(e) => {
                  if (e.pointerType === "mouse" && !e.buttons) {
                    const box = e.currentTarget.getBoundingClientRect();
                    setIndex(
                      Math.max(
                        0,
                        Math.min(
                          slots.length - 1,
                          Math.floor(
                            (slots.length * (e.clientX - box.left)) / box.width,
                          ),
                        ),
                      ),
                    );
                  }
                }}
              />
            </div>
          </div>
          <div className="profile-axis" aria-hidden="true">
            <span>{slots[0].label}</span>
            <span>{slots[slots.length - 1].label}</span>
          </div>
        </>
      )}
    </div>
  );
}
