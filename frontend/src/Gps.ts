import { useEffect, useRef, useState } from "react";
import { Marker, type Map as CityMap } from "maplibre-gl";
import { distance } from "./stationPlaces";
type Point = [number, number];
type Path = {
  points: Point[];
  steps: { point: Point; instruction: string; metres: number }[];
};
export function progress(point: Point, path: Path) {
  let best = Infinity,
    index = 0,
    remaining = 0,
    total = 0;
  for (let i = path.points.length - 2; i >= 0; i--) {
    const a = path.points[i],
      b = path.points[i + 1];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const fraction = Math.max(
      0,
      Math.min(
        1,
        ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) /
          (dx * dx + dy * dy || 1),
      ),
    );
    const gap = distance(point, [a[0] + fraction * dx, a[1] + fraction * dy]);
    const length = distance(a, b);
    if (gap < best) {
      index = i;
      best = gap;
      remaining = total + (1 - fraction) * length;
    }
    total += length;
  }
  let step = 0;
  for (let i = 0; i <= index; i++) {
    const next = path.steps[step + 1]?.point;
    if (next && next[0] === path.points[i][0] && next[1] === path.points[i][1])
      step++;
  }
  return { step, remaining, gap: best };
}
export function useGps(
  map: CityMap | null,
  path: Path | undefined | null,
  reroute: (p: Point | null) => void,
  advance: (n: number) => void,
) {
  const [enabled, enable] = useState(false),
    [message, tell] = useState("");
  const state = useRef({ path, reroute, advance });
  const lastPoint = useRef<Point | null>(null);
  useEffect(() => {
    if (!enabled || !path || !lastPoint.current) return;
    const { gap, remaining } = progress(lastPoint.current, path);
    tell(
      gap > 80
        ? "Route starts away from your position. Check access."
        : Math.round(remaining) + " m left on route",
    );
  }, [enabled, path]);
  state.current = { path, reroute, advance };
  useEffect(() => {
    if (!enabled) return;
    if (!navigator.geolocation) {
      tell("GPS unavailable on this device.");
      enable(false);
      return;
    }
    let marker: Marker | undefined,
      last = 0,
      active = true;
    tell("Waiting for your location…");
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (!active) return;
        const p: Point = [coords.longitude, coords.latitude];
        if (p[0] < 77.34 || p[0] > 77.9 || p[1] < 12.73 || p[1] > 13.24) {
          tell("Outside Bengaluru map coverage.");
          return;
        }
        if (coords.accuracy > 75) {
          tell("GPS accuracy is low. Waiting for a better fix.");
          return;
        }
        if (map) {
          if (!marker)
            marker = new Marker({ color: "#408aff" }).setLngLat(p).addTo(map);
          marker.setLngLat(p);
        }
        const { path, advance, reroute } = state.current;
        const pos = path && progress(p, path);
        if (
          !last ||
          (pos &&
            pos.gap > Math.max(60, coords.accuracy * 2) &&
            Date.now() - last > 25000)
        ) {
          last = Date.now();
          lastPoint.current = p;
          reroute(p);
          tell("Routing from your GPS location…");
          return;
        }
        if (!pos || !path) {
          tell("Waiting for a mapped route.");
          return;
        }
        if (pos.gap > 80) {
          tell("Away from mapped route. Check your surroundings.");
          return;
        }
        advance(pos.step);
        tell(
          (pos.remaining < 15
            ? "Near the end of the mapped route"
            : Math.round(pos.remaining) + " m left on route") +
            " · GPS ±" +
            Math.ceil(coords.accuracy) +
            " m",
        );
      },
      (e) => {
        if (active) {
          tell(
            e.code === 1
              ? "Location permission denied."
              : "GPS unavailable. Check location settings.",
          );
          if (e.code === 1) enable(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 4000, timeout: 15000 },
    );
    return () => {
      active = false;
      lastPoint.current = null;
      navigator.geolocation.clearWatch(watch);
      marker?.remove();
    };
  }, [enabled, map]);
  return {
    enabled,
    message,
    toggle: () => {
      if (enabled) {
        reroute(null);
        tell("");
      }
      enable(!enabled);
    },
  };
}
