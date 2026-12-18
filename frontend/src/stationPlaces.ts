import type { Network, Leg } from "./metro";

export type Station = Network["stations"][number];
export type Kind = "hospital" | "police" | "hotel" | "restaurant" | "sights";
export type Venue = { name: string; point: Station["point"]; kind: Kind };
export type Directory = { revision: string; entries: Venue[] };

type Pixel = { x: number; y: number };
// Keep each 46 x 30 badge clear of the train and earlier badges. The
// connector stays anchored at the actual mapped point, even at low zoom.
export function pinOffsets(
  stop: Pixel,
  points: Pixel[],
  width: number,
  height: number,
) {
  const used = [stop];
  const candidates = [
    [0, -26],
    [0, 26],
    [-36, 0],
    [36, 0],
    [0, -43],
    [0, 43],
    [-55, 0],
    [55, 0],
    [-50, -40],
    [50, -40],
    [-50, 40],
    [50, 40],
    [0, -82],
    [0, 82],
  ];
  return points.map(({ x, y }) => {
    const [dx, dy] =
      candidates.find(([a, b]) => {
        const cx = x + a,
          cy = y + b;
        return (
          cx >= 25 &&
          cy >= 18 &&
          cx <= width - 25 &&
          cy <= height - 18 &&
          !(cx > width - 70 && cy < 125) &&
          used.every(
            (p) => Math.abs(p.x - cx) >= 50 || Math.abs(p.y - cy) >= 36,
          )
        );
      }) ?? candidates[0];
    used.push({ x: x + dx, y: y + dy });
    return { dx, dy };
  });
}

export function distance(
  [x, y]: Station["point"],
  [lon, lat]: Station["point"],
) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((lat - y) * rad) / 2) ** 2 +
    Math.cos(y * rad) *
      Math.cos(lat * rad) *
      Math.sin(((lon - x) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function nearestStop(stations: Station[], place: Venue) {
  return stations.reduce((best, s) =>
    distance(s.point, place.point) < distance(best.point, place.point)
      ? s
      : best,
  );
}

export function nearby(entries: Venue[], station: Station, kind: Kind | "all") {
  const ranked = entries
    .filter((v) => kind === "all" || v.kind === kind)
    .map((place) => ({ place, metres: distance(station.point, place.point) }))
    .filter((r) => r.metres <= 8000)
    .sort((a, b) => a.metres - b.metres);
  if (kind !== "all") return ranked.slice(0, 5);
  const seen = new Set<Kind>();
  return ranked.filter(({ place }) => {
    if (seen.has(place.kind)) return false;
    seen.add(place.kind);
    return true;
  });
}

export function tripStops(legs: Leg[]) {
  const stops = new Set<string>();
  for (const { line, from, to } of legs) {
    const step = from < to ? 1 : -1;
    for (let i = from; i !== to; i += step) stops.add(line.stops[i]);
    stops.add(line.stops[to]);
  }
  return [...stops];
}

const normalize = (text: string) =>
  text.toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
export function findPlaces(entries: Venue[], query: string) {
  const q = normalize(query);
  if (q.length < 2) return [];
  return entries
    .map((place) => ({ place, label: normalize(place.name) }))
    .filter(({ label }) => label.includes(q))
    .sort(
      (a, b) =>
        a.label.indexOf(q) - b.label.indexOf(q) ||
        a.label.length - b.label.length,
    )
    .slice(0, 10)
    .map(({ place }) => place);
}
