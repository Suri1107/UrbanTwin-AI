import { useId, useMemo, useRef, useState } from "react";
import { Box, ArrowUp, Layers3, Minus, Plus, RotateCcw } from "lucide-react";
import { materials } from "./buildingMaterials";

type Point = [number, number];
type Geometry =
  | { type: "LineString"; coordinates: Point[] }
  | { type: "MultiLineString" | "Polygon"; coordinates: Point[][] }
  | { type: "MultiPolygon"; coordinates: Point[][][] };
type Kind = "zone" | "road" | "building";
type Feature = {
  id: string;
  geometry: Geometry;
  properties: {
    kind: Kind;
    name: string;
    source: string;
    class: string;
    osm_id?: number;
    version?: number;
    edited_at?: string;
    imported_at?: string;
    height_m?: number | null;
    height_basis?: string;
    area_m2: number | null;
    length_m: number | null;
    sha256?: string;
  };
};
type Reading = {
  source_id: string;
  metric: string;
  unit: string;
  day: string;
  hours: number;
  mean_value: number;
  provenance: string;
  coordinates: Point;
};
export type MapCollection = {
  type: "FeatureCollection";
  features: Feature[];
  readings: Reading[];
};
const kinds: Kind[] = ["zone", "road", "building"];
const labels = { zone: "Study zones", road: "Roads", building: "Buildings" };
const paints = [
  "#e8ae86",
  "#ad9fc8",
  "#7fc6b0",
  "#edcd8b",
  "#93b5cd",
  "#da9c9f",
];
const W = 820,
  H = 425;
const digits = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 1 });

function polygons(g: Geometry): Point[][][] {
  if (g.type === "Polygon") return [g.coordinates];
  if (g.type === "MultiPolygon") return g.coordinates;
  return [];
}

function MapDrawing({
  features,
  bearing,
  pitch,
  selected,
  visible,
  reading,
}: {
  reading?: Reading;
  features: Feature[];
  bearing: number;
  pitch: number;
  selected: string;
  visible: Record<Kind, boolean>;
}) {
  const facadeId = useId();
  return useMemo(() => {
    const zones = features.filter((f) => f.properties.kind === "zone");
    const corners = zones.flatMap((f) => polygons(f.geometry).flat(2));
    if (!corners.length) return null;
    const lons = corners.map((p) => p[0]),
      lats = corners.map((p) => p[1]);
    const cx = (Math.min(...lons) + Math.max(...lons)) / 2,
      cy = (Math.min(...lats) + Math.max(...lats)) / 2;
    const lonMetres = 111320 * Math.cos((cy * Math.PI) / 180),
      latMetres = 110620;
    const angle = (bearing * Math.PI) / 180,
      tilt = (pitch * Math.PI) / 180;
    const depth = (p: Point) =>
      (p[0] - cx) * lonMetres * Math.sin(angle) -
      (p[1] - cy) * latMetres * Math.cos(angle);
    const east = (p: Point) =>
      (p[0] - cx) * lonMetres * Math.cos(angle) +
      (p[1] - cy) * latMetres * Math.sin(angle);
    const scale = Math.min(
      (W - 60) / (2 * Math.max(1, ...corners.map((p) => Math.abs(east(p))))),
      (H - 60) /
        (2 *
          Math.max(
            1,
            ...corners.map((p) => Math.abs(depth(p) * Math.cos(tilt))),
          )),
    );
    const pos = (p: Point, z = 0) =>
      [
        (W / 2 + east(p) * scale).toFixed(2),
        (
          H / 2 +
          (depth(p) * Math.cos(tilt) - z * Math.sin(tilt)) * scale
        ).toFixed(2),
      ].join(",");
    const path = (p: Point[], close: boolean, z = 0) =>
      "M" + p.map((v) => pos(v, z)).join("L") + (close ? "Z" : "");
    const sorted = features
      .filter((f) => visible[f.properties.kind])
      .map((f) => {
        const ring = polygons(f.geometry)[0]?.[0];
        const d = ring
          ? ring.reduce((a, p) => a + depth(p), 0) / ring.length
          : 0;
        return { f, d };
      })
      .sort(
        (a, b) =>
          kinds.indexOf(a.f.properties.kind) -
            kinds.indexOf(b.f.properties.kind) || a.d - b.d,
      );
    const shapes = sorted.map(({ f }) => {
      const p = f.properties,
        g = f.geometry,
        active = f.id === selected;
      const edge = active ? "#fff4cc" : undefined;
      if (g.type === "LineString" || g.type === "MultiLineString") {
        const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
        const major = ["trunk", "primary", "secondary", "tertiary"].includes(
          p.class,
        );
        const d = lines.map((l) => path(l, false)).join(" ");
        return (
          <g key={f.id} data-feature={f.id}>
            <path
              d={d}
              fill="none"
              stroke={edge ?? (major ? "#ffcb84" : "#d19a9e")}
              strokeWidth={active ? 4 : major ? 2.1 : 1.1}
            />
            <path d={d} fill="none" stroke="transparent" strokeWidth={5} />
          </g>
        );
      }
      const roof = paints[(p.osm_id ?? 0) % paints.length],
        ht = p.kind === "building" && pitch ? (p.height_m ?? 0) : 0;
      const material = materials[(p.osm_id ?? 0) % materials.length];
      return (
        <g data-feature={f.id} key={f.id}>
          {polygons(g).map((poly, i) => {
            const walls = ht
              ? poly[0]
                  .slice(1)
                  .map((b, j) => ({ a: poly[0][j], b }))
                  .sort(
                    (u, v) => depth(u.a) + depth(u.b) - depth(v.a) - depth(v.b),
                  )
              : [];
            return (
              <g key={i}>
                {walls.map(({ a, b }, j) => {
                  const length = Math.hypot(
                    (b[0] - a[0]) * lonMetres,
                    (b[1] - a[1]) * latMetres,
                  );
                  if (!length) return null;
                  const dx = ((east(b) - east(a)) * scale) / length;
                  const dy =
                    ((depth(b) - depth(a)) * Math.cos(tilt) * scale) / length;
                  return (
                    <g key={j}>
                      <path
                        d={
                          "M" +
                          pos(a) +
                          "L" +
                          pos(b) +
                          "L" +
                          pos(b, ht) +
                          "L" +
                          pos(a, ht) +
                          "Z"
                        }
                        fill={material.wall}
                        stroke="#553644"
                        strokeWidth=".35"
                      />
                      <rect
                        width={length}
                        height={ht}
                        transform={`translate(${pos(a, ht)}) matrix(${dx} ${dy} 0 ${Math.sin(tilt) * scale} 0 0)`}
                        fill={`url(#${facadeId}-${material.name})`}
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
                <path
                  d={poly.map((r) => path(r, true, ht)).join(" ")}
                  fillRule="evenodd"
                  fill={
                    p.kind === "zone" ? (active ? "#88526b" : "#573248") : roof
                  }
                  fillOpacity={p.kind === "zone" ? 0.7 : 1}
                  stroke={edge ?? (p.kind === "zone" ? "#e4b4a0" : "#6d4352")}
                  strokeWidth={active ? 2.7 : p.kind === "zone" ? 1.4 : 0.45}
                  strokeDasharray={p.kind === "zone" ? "6 4" : undefined}
                />
              </g>
            );
          })}
        </g>
      );
    });
    return (
      <>
        <defs>
          {materials.map((m) => (
            <g key={m.name}>
              <linearGradient
                id={facadeId + "-glass-" + m.name}
                x2="1"
                y2="1"
                gradientUnits="objectBoundingBox"
              >
                <stop stopColor={m.sky} />
                <stop offset=".72" stopColor={m.glass} />
              </linearGradient>
              <pattern
                id={facadeId + "-" + m.name}
                width="3"
                height="3.2"
                patternUnits="userSpaceOnUse"
              >
                <rect
                  x={m.curtain ? 0.1 : 0.45}
                  y=".35"
                  width={m.curtain ? 2.8 : 2.1}
                  height={m.curtain ? 2.7 : 1.95}
                  fill={`url(#${facadeId}-glass-${m.name})`}
                />
              </pattern>
            </g>
          ))}
        </defs>
        {shapes}
        {reading && (
          <g
            transform={"translate(" + pos(reading.coordinates) + ")"}
            pointerEvents="none"
          >
            <circle r="7" fill="#ffcb84" stroke="#4b263d" strokeWidth="2" />
            <rect
              x="10"
              y="-23"
              width="120"
              height="23"
              rx="5"
              fill="#381626"
            />
            <text x="17" y="-7" fill="#fff0d6" fontSize="12">
              {digits(reading.mean_value)} {reading.unit}
            </text>
          </g>
        )}
      </>
    );
  }, [features, bearing, pitch, selected, visible, reading, facadeId]);
}

export function GeoTwin({ data, zone }: { data: MapCollection; zone: string }) {
  const [visible, setVisible] = useState({
    zone: true,
    road: true,
    building: true,
  });
  const [pitch, setPitch] = useState(38),
    [bearing, setBearing] = useState(0),
    [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>([0, 0]),
    [selected, setSelected] = useState(""),
    [search, setSearch] = useState("");
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    start: Point;
    feature: string;
    moved: boolean;
  } | null>(null);
  const [overlay, setOverlay] = useState("");
  const reading = data.readings.find((r) => r.source_id === overlay);
  const gridId = useId();
  const feature = data.features.find(
    (f) => f.id === selected && visible[f.properties.kind],
  );
  const matches = useMemo(
    () =>
      data.features
        .filter(
          (f) =>
            visible[f.properties.kind] &&
            (f.properties.name + " " + f.id)
              .toLowerCase()
              .includes(search.toLowerCase()),
        )
        .sort(
          (a, b) =>
            kinds.indexOf(a.properties.kind) -
              kinds.indexOf(b.properties.kind) ||
            a.properties.name.localeCompare(b.properties.name),
        ),
    [data, visible, search],
  );
  const p = feature?.properties;
  const osm = data.features.some((f) => f.properties.osm_id);
  function reset() {
    setZoom(1);
    setPan([0, 0]);
    setBearing(0);
    setPitch(0);
  }
  return (
    <section className="geo-twin" aria-label="Interactive geospatial twin">
      <div className="geo-title">
        <div>
          <div className="eyebrow">BENGALURU · STUDY AREA</div>
          <h2>Geospatial twin</h2>
          <p className="geo-counts">
            {data.features
              .filter((f) => f.properties.kind === "road")
              .length.toLocaleString()}{" "}
            roads ·{" "}
            {data.features
              .filter((f) => f.properties.kind === "building")
              .length.toLocaleString()}{" "}
            footprints
          </p>
        </div>
        <div role="group" aria-label="Map perspective">
          <button aria-pressed={pitch === 0} onClick={() => setPitch(0)}>
            2D
          </button>
          <button aria-pressed={pitch > 0} onClick={() => setPitch(40)}>
            <Box size={14} /> 3D
          </button>
        </div>
      </div>
      <div className="geo-layers" role="group" aria-label="Map layers">
        <Layers3 size={16} />
        {kinds.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={visible[k]}
              onChange={() => {
                setVisible({ ...visible, [k]: !visible[k] });
                if (p?.kind === k) setSelected("");
              }}
            />
            {labels[k]}
          </label>
        ))}
      </div>
      {data.readings.length > 0 && (
        <div className="geo-overlay">
          <label>
            Modelled field
            <select
              value={overlay}
              onChange={(e) => setOverlay(e.target.value)}
            >
              <option value="">None</option>
              {data.readings.map((r) => (
                <option key={r.source_id} value={r.source_id}>
                  {r.metric}
                </option>
              ))}
            </select>
          </label>
          {reading && (
            <a
              href={
                "/workspace?" +
                new URLSearchParams({
                  view: "pipeline",
                  day: reading.day,
                  source: reading.source_id,
                })
              }
            >
              {reading.day} UTC · {reading.hours}/24 hours · Inspect inputs ↗
            </a>
          )}
        </div>
      )}
      <div className="geo-surface">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          tabIndex={0}
          role="group"
          aria-label="Study map. Drag to pan or use arrow keys. Select a feature on the map or from the list."
          onKeyDown={(e) => {
            const step: Record<string, Point> = {
              ArrowLeft: [36, 0],
              ArrowRight: [-36, 0],
              ArrowUp: [0, 36],
              ArrowDown: [0, -36],
            };
            const delta = step[e.key];
            if (delta) {
              e.preventDefault();
              setPan(([x, y]) => [x + delta[0], y + delta[1]]);
            }
          }}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            drag.current = {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              start: pan,
              feature:
                (e.target as Element)
                  .closest("[data-feature]")
                  ?.getAttribute("data-feature") ?? "",
              moved: false,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            const dx = e.clientX - d.x,
              dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 4) return;
            d.moved = true;
            const factor = e.currentTarget.getScreenCTM()?.a ?? 1;
            setPan([d.start[0] + dx / factor, d.start[1] + dy / factor]);
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            if (d?.id === e.pointerId && !d.moved) {
              setSelected(d.feature);
              setSearch("");
            }
            drag.current = null;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        >
          <defs>
            <pattern
              id={gridId}
              width="18"
              height="18"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="1" cy="1" r=".8" fill="#92556a" />
            </pattern>
          </defs>
          <rect width={W} height={H} fill={"url(#" + gridId + ")"} />
          <g
            transform={`translate(${pan[0] + W / 2} ${pan[1] + H / 2}) scale(${zoom}) translate(${-W / 2} ${-H / 2})`}
          >
            <MapDrawing
              features={data.features}
              bearing={bearing}
              pitch={pitch}
              selected={selected}
              visible={visible}
              reading={reading}
            />
          </g>
        </svg>
        <div
          className="geo-north"
          aria-label={"Map bearing " + bearing + " degrees"}
        >
          <ArrowUp
            size={18}
            style={{ transform: "rotate(" + bearing + "deg)" }}
          />{" "}
          N · {bearing}°
        </div>
        {osm && (
          <a
            className="geo-attribution"
            href="https://www.openstreetmap.org/copyright"
          >
            © OpenStreetMap contributors
          </a>
        )}
        <div className="geo-zoom">
          <button
            aria-label="Zoom in"
            disabled={zoom >= 8}
            onClick={() => setZoom(Math.min(8, zoom * 1.5))}
          >
            <Plus size={15} />
          </button>
          <button
            aria-label="Zoom out"
            disabled={zoom <= 0.66}
            onClick={() => setZoom(Math.max(0.66, zoom / 1.5))}
          >
            <Minus size={15} />
          </button>
          <button aria-label="Reset map view" onClick={reset}>
            <RotateCcw size={15} />
          </button>
        </div>
      </div>
      <div className="geo-camera">
        <label>
          Rotation{" "}
          <input
            aria-label="Map rotation"
            type="range"
            min="-180"
            max="180"
            step="5"
            value={bearing}
            onChange={(e) => setBearing(Number(e.target.value))}
          />
        </label>
        <label>
          Tilt{" "}
          <input
            aria-label="Map tilt"
            type="range"
            min="0"
            max="65"
            value={pitch}
            onChange={(e) => setPitch(Number(e.target.value))}
          />{" "}
          {pitch}°
        </label>
      </div>
      <div className="geo-inspection">
        <div>
          <label>
            Find a feature
            <input
              type="search"
              placeholder="Road, building or study cell"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label>
            Map feature
            <select
              value={matches.some((f) => f.id === selected) ? selected : ""}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">{matches.length} matching features</option>
              {matches.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.properties.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="geo-details" aria-live="polite">
          {p ? (
            <>
              <h3>{p.name}</h3>
              <p>
                {p.source} · {p.kind} {p.class !== "study" && "· " + p.class}
              </p>
              <p>
                {p.length_m != null &&
                  digits(p.length_m) + " m in study extent"}
                {p.area_m2 != null && digits(p.area_m2) + " m² in study extent"}
              </p>
              {p.kind === "building" && (
                <p>
                  {p.height_m != null && digits(p.height_m) + " m · "}
                  {p.height_basis}
                </p>
              )}
              {p.imported_at && (
                <p>Extract imported {p.imported_at.slice(0, 10)} UTC</p>
              )}
              {p.osm_id && (
                <a
                  href={`https://www.openstreetmap.org/way/${p.osm_id}/history/${p.version}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  OSM way {p.osm_id} · v{p.version} ↗
                </a>
              )}
            </>
          ) : (
            <>
              <h3>Feature details</h3>
              <p>
                Select a road, footprint or zone to inspect its geometry and
                source.
              </p>
            </>
          )}
        </div>
      </div>
      <p className="geo-credit">
        {osm ? (
          <>
            <a href="https://www.openstreetmap.org/copyright">
              © OpenStreetMap contributors · ODbL 1.0
            </a>{" "}
            ·{" "}
            <a
              href={
                "/api/v1/city/map" +
                (zone ? "?zone=" + encodeURIComponent(zone) : "")
              }
            >
              GeoJSON
            </a>
          </>
        ) : (
          "Local study fixture · OSM extract has not been imported."
        )}{" "}
        · Study zones are synthetic.
      </p>
    </section>
  );
}
