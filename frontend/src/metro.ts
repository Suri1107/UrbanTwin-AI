import type { Map as CityMap, Point } from "maplibre-gl";
import type {
  FeatureCollection,
  Feature,
  LineString,
  Point as GeoPoint,
} from "geojson";

type Coordinate = [number, number];
type Station = { id: string; name: string; point: Coordinate; lines: string[] };
type Timing = {
  arrival: number[];
  departure: number[];
  interval: number | null;
};
type Line = {
  forward?: Timing | null;
  reverse?: Timing | null;
  id: string;
  name: string;
  color: string;
  stops: string[];
  points: Coordinate[];
  indices: number[];
};
export type Network = {
  fare_paise?: (number | null)[][];
  transfers?: { station: string; from: string; to: string; seconds: number }[];
  stations: Station[];
  lines: Line[];
  version: string;
  checked_at: string;
  valid_until: string;
  source: string;
};
export type Leg = { line: Line; from: number; to: number };
const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function journeyFare(network: Network, from: string, to: string) {
  if (!from || !to || from === to) return null;
  // Matrix rows and columns follow the original feed order, not the sorted selectors.
  const i = network.stations.findIndex((s) => s.id === from);
  const j = network.stations.findIndex((s) => s.id === to);
  const paise = network.fare_paise?.[i]?.[j];
  return paise && Number.isSafeInteger(paise) && paise > 0
    ? rupees.format(paise / 100)
    : null;
}

export const stationName = (s: Station) =>
  s.id === "tavarekere" && s.name === "SG Palya"
    ? "SG Palya (Tavarekere)"
    : s.name;
export function track({ line, from, to }: Leg) {
  const segment = line.points.slice(
    line.indices[Math.min(from, to)],
    line.indices[Math.max(from, to)] + 1,
  );
  return to < from ? segment.reverse() : segment;
}

// Every edge represents one stop. Parent IDs join platforms at interchanges.
export function itinerary(network: Network, start: string, end: string): Leg[] {
  if (!start || !end || start === end) return [];
  const queue = [start],
    seen = new Set(queue);
  const previous = new Map<string, Leg>();
  for (const id of queue) {
    if (id === end) break;
    for (const line of network.lines) {
      const from = line.stops.indexOf(id);
      if (from < 0) continue;
      for (const to of [from - 1, from + 1]) {
        const next = line.stops[to];
        if (!next || seen.has(next)) continue;
        seen.add(next);
        previous.set(next, { line, from, to });
        queue.push(next);
      }
    }
  }
  const legs: Leg[] = [];
  for (let id = end; id !== start;) {
    const edge = previous.get(id);
    if (!edge) return [];
    if (legs[0]?.line === edge.line) legs[0].from = edge.from;
    else legs.unshift({ ...edge });
    id = edge.line.stops[edge.from];
  }
  return legs;
}

export type Phase = Leg & {
  kind: "ride" | "stop" | "walk" | "wait";
  start: number;
  end: number;
};

export function journeyTime(network: Network, legs: Leg[]) {
  if (!legs.length) return null;
  let riding = 0,
    walking = 0,
    waiting = 0;
  const rides: number[] = [];
  const phases: Phase[] = [];
  const add = (leg: Leg, kind: Phase["kind"], seconds: number) => {
    if (seconds <= 0) return;
    const start = phases.at(-1)?.end ?? 0;
    phases.push({ ...leg, kind, start, end: start + seconds });
  };
  for (const [i, { line, from, to }] of legs.entries()) {
    const reverse = from > to;
    const times = reverse ? line.reverse : line.forward;
    if (!times) return null;
    const last = line.stops.length - 1;
    const duration =
      times.arrival[reverse ? last - to : to] -
      times.departure[reverse ? last - from : from];
    if (!Number.isFinite(duration) || duration <= 0) return null;
    rides.push(duration);
    riding += duration;
    if (i > 0) {
      const change = network.transfers?.find(
        (t) =>
          t.station === line.stops[from] &&
          t.from === legs[i - 1].line.id &&
          t.to === line.id,
      );
      if (!change || !times.interval) return null;
      walking += change.seconds;
      // Typical connection wait assuming arrival at a random point in the interval.
      waiting += times.interval / 2;
      const platform = { line, from, to: from };
      add(platform, "walk", change.seconds);
      add(platform, "wait", times.interval / 2);
    }
    const step = reverse ? -1 : 1;
    for (let station = from; station !== to; station += step) {
      const k = reverse ? last - station : station;
      if (station !== from)
        add(
          { line, from: station, to: station },
          "stop",
          times.departure[k] - times.arrival[k],
        );
      add(
        { line, from: station, to: station + step },
        "ride",
        times.arrival[k + 1] - times.departure[k],
      );
    }
  }
  return {
    phases,
    rides,
    riding,
    walking,
    waiting,
    total: riding + walking + waiting,
  };
}

// Measure along the supplied bends between stations in local metre coordinates.
export function measure(phase: Phase) {
  const points = track(phase);
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      [lon, lat] = points[i];
    distances.push(
      distances[i - 1] + Math.hypot((lon - x) * 108450, (lat - y) * 110640),
    );
  }
  return { ...phase, points, distances };
}

export function position(
  segment: ReturnType<typeof measure>,
  seconds: number,
): Coordinate {
  const { points, distances, start, end } = segment;
  if (points.length === 1 || seconds <= start) return points[0];
  if (seconds >= end) return points[points.length - 1];
  const fraction = (seconds - start) / (end - start);
  // Accelerate and brake over the first and last 15% of each hop.
  const ramp = 0.15;
  const progress =
    fraction < ramp
      ? fraction ** 2 / (2 * ramp)
      : fraction > 1 - ramp
        ? 1 - ramp - (1 - fraction) ** 2 / (2 * ramp)
        : fraction - ramp / 2;
  const distance = (distances[distances.length - 1] * progress) / (1 - ramp);
  const i = distances.findIndex((d) => d > distance);
  if (i < 1) return points[points.length - 1];
  const portion =
    (distance - distances[i - 1]) / (distances[i] - distances[i - 1]);
  const [x, y] = points[i - 1];
  return [x + portion * (points[i][0] - x), y + portion * (points[i][1] - y)];
}

export function durationLabel(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60),
    rest = minutes % 60;
  return [hours && hours + " hr", rest && rest + " min"]
    .filter(Boolean)
    .join(" ");
}

const color = (line: Line) =>
  line.id === "purple"
    ? "#cb78ff"
    : line.id === "pink"
      ? "#ff468b"
      : line.id === "yellow"
        ? "#ffda36"
        : line.id === "green"
          ? "#43df91"
          : line.color;
export { color as lineColor };

export function features(
  network: Network,
  selected: string,
  legs: Leg[],
  a: string,
  b: string,
): FeatureCollection {
  const points = new Set<string>();
  const routes: Feature<LineString>[] = [];
  function add(line: Line, coordinates: Coordinate[]) {
    routes.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates },
      properties: { line: line.id, color: color(line) },
    });
  }
  if (legs.length) {
    for (const leg of legs) {
      add(leg.line, track(leg));
      leg.line.stops
        .slice(Math.min(leg.from, leg.to), Math.max(leg.from, leg.to) + 1)
        .forEach((id) => points.add(id));
    }
  } else {
    for (const line of network.lines) {
      if (selected && selected !== line.id) continue;
      add(line, line.points);
      line.stops.forEach((id) => points.add(id));
    }
  }
  const stops: Feature<GeoPoint>[] = network.stations
    .filter((s) => points.has(s.id))
    .map((s) => {
      const interchange = s.lines.length > 1;
      const endpoint = s.id === a ? "A" : s.id === b ? "B" : "";
      const terminal = network.lines.some(
        (l) => l.stops[0] === s.id || l.stops.at(-1) === s.id,
      );
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: s.point },
        properties: {
          station: s.id,
          name: (endpoint ? endpoint + " · " : "") + stationName(s),
          important: !!endpoint || interchange || terminal,
          rank: endpoint ? 0 : interchange ? 1 : terminal ? 2 : 3,
          color: endpoint ? "#ffde92" : interchange ? "#ffffff" : "#fff6e4",
        },
      };
    });
  return { type: "FeatureCollection", features: [...routes, ...stops] };
}
const layers = ["metro-halo", "metro-rail", "metro-station", "metro-label"];
export function installMetro(m: CityMap) {
  m.addSource("metro", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
    tolerance: 0,
  });
  for (const halo of [true, false]) {
    m.addLayer({
      id: halo ? "metro-halo" : "metro-rail",
      type: "line",
      source: "metro",
      filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": halo ? "#230f29" : ["get", "color"],
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          8,
          halo ? 6 : 3,
          14,
          halo ? 10 : 6,
        ],
      },
    });
  }
  m.addLayer({
    id: "metro-station",
    type: "circle",
    source: "metro",
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-color": ["get", "color"],
      "circle-stroke-color": "#2a1430",
      "circle-stroke-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        8,
        0.5,
        13,
        1.7,
      ],
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        8,
        ["case", ["get", "important"], 3, 0.8],
        11,
        ["case", ["get", "important"], 5, 2.2],
        14,
        ["case", ["get", "important"], 7, 4.5],
      ],
    },
  });
  m.addLayer({
    id: "metro-label",
    type: "symbol",
    source: "metro",
    filter: ["==", ["geometry-type"], "Point"],
    layout: {
      "text-field": [
        "step",
        ["zoom"],
        ["case", ["get", "important"], ["get", "name"], ""],
        11.8,
        ["get", "name"],
      ],
      "text-font": ["Arial"],
      "text-size": 12,
      "text-variable-anchor": ["top", "bottom", "right", "left"],
      "text-radial-offset": 0.72,
      "symbol-sort-key": ["get", "rank"],
      "text-padding": 3,
    },
    paint: {
      "text-color": "#fff6de",
      "text-halo-color": "#270c21",
      "text-halo-width": 2,
    },
  });
  return () => {
    if (!m.getContainer().contains(m.getCanvas()) || !m.getSource("metro"))
      return;
    for (const id of [...layers].reverse())
      if (m.getLayer(id)) m.removeLayer(id);
    m.removeSource("metro");
  };
}

export function metroHit(m: CityMap, point: Point) {
  if (!m.getLayer("metro-station")) return;
  const targets = ["metro-station", "metro-label", "metro-rail"];
  return m.queryRenderedFeatures(
    [
      [point.x - 4, point.y - 4],
      [point.x + 4, point.y + 4],
    ],
    { layers: targets },
  )[0]?.properties;
}
