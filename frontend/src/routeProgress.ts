import { distance } from "./stationPlaces";

export type Point = [number, number];
export type Path = {
  points: Point[];
  steps: { point: Point; instruction: string; metres: number }[];
};
export type Match = {
  point: Point;
  index: number;
  gap: number;
  remaining: number;
  step: number;
};

export function progress(point: Point, path: Path, previous?: Match): Match {
  const { points, steps } = path;
  const scale = Math.cos((point[1] * Math.PI) / 180);
  let best: Match | undefined;
  let travelled = 0,
    step = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1];
    const next = steps[step + 1]?.point;
    if (next && next[0] === a[0] && next[1] === a[1]) step++;
    const x = (b[0] - a[0]) * scale,
      y = b[1] - a[1];
    const length = distance(a, b);
    if (!length) continue;
    const fraction = Math.max(
      0,
      Math.min(
        1,
        ((point[0] - a[0]) * scale * x + (point[1] - a[1]) * y) /
          (x * x + y * y),
      ),
    );
    const projected: Point = [
      a[0] + fraction * (b[0] - a[0]),
      a[1] + fraction * y,
    ];
    const gap = distance(point, projected);
    // Prefer the earlier branch at a crossing, but advance at shared vertices.
    if (
      i >= (previous?.index ?? 0) &&
      (!best ||
        gap < best.gap ||
        (gap === best.gap && i === best.index + 1 && fraction === 0))
    ) {
      best = {
        point: projected,
        index: i,
        step,
        gap,
        remaining: travelled + fraction * length,
      };
    }
    travelled += length;
  }
  if (!best) return { point, index: 0, step: 0, gap: Infinity, remaining: 0 };
  best.remaining = Math.max(0, travelled - best.remaining);
  // A noisy fix behind the last confirmed point must not repaint completed streets.
  if (previous && best.remaining > previous.remaining)
    return { ...previous, gap: distance(point, previous.point) };
  return best;
}

export function remainingLine(path: Path, match: Match) {
  if (match.remaining < 1) return [];
  return [match.point, ...path.points.slice(match.index + 1)];
}
