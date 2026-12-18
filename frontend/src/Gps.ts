import { useEffect, useRef, useState } from "react";
import { distance } from "./stationPlaces";
import { progress, type Match, type Point, type Path } from "./routeProgress";
type Fix = { point: Point; accuracy: number };
export function useGps(
  path: Path | undefined | null,
  reroute: (p: Point | null) => void,
  advance: (n: number) => void,
) {
  const [enabled, enable] = useState(false),
    [message, tell] = useState(""),
    [fix, locate] = useState<Fix>(),
    [position, show] = useState<{ path: Path; match: Match }>();
  const state = useRef({ reroute, advance });
  state.current = { reroute, advance };
  const last = useRef(0);
  const previous = useRef<{ path: Path; match: Match } | undefined>(undefined);
  const clear = () => {
    last.current = 0;
    previous.current = undefined;
    show(undefined);
    locate(undefined);
  };
  useEffect(() => {
    if (!enabled || !fix || !path) return;
    const prior =
      previous.current?.path === path ? previous.current.match : undefined;
    const match = progress(fix.point, path, prior);
    if (match.gap > Math.max(20, Math.min(45, fix.accuracy * 1.5))) {
      const startGap = distance(fix.point, path.points[0]);
      if (!prior && startGap < 100) {
        tell("GPS location is outside the mapped streets.");
        return;
      }
      if (
        match.gap > Math.max(60, fix.accuracy * 2) &&
        Date.now() - last.current > 25000
      ) {
        last.current = Date.now();
        state.current.reroute(fix.point);
        tell("Updating the route from your GPS location…");
      } else tell("Away from the mapped route. Check your surroundings.");
      return;
    }
    const update = { path, match };
    previous.current = update;
    show(update);
    state.current.advance(match.step);
    tell(
      (match.remaining < 15
        ? "Near the end of the mapped route"
        : Math.round(match.remaining) + " m left on route") +
        " · GPS ±" +
        Math.ceil(fix.accuracy) +
        " m",
    );
  }, [enabled, fix, path]);
  useEffect(() => {
    if (!enabled) return;
    if (!navigator.geolocation) {
      tell("GPS unavailable on this device.");
      enable(false);
      return;
    }
    let active = true;
    tell("Waiting for your location…");
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (!active) return;
        const point: Point = [coords.longitude, coords.latitude];
        if (
          point[0] < 77.34 ||
          point[0] > 77.9 ||
          point[1] < 12.73 ||
          point[1] > 13.24
        ) {
          tell("Outside Bengaluru map coverage.");
          return;
        }
        if (coords.accuracy > 75) {
          tell("GPS accuracy is low. Waiting for a better fix.");
          return;
        }
        if (!last.current) {
          last.current = Date.now();
          state.current.reroute(point);
          tell("Routing from your GPS location…");
        }
        locate({ point, accuracy: coords.accuracy });
      },
      (e) => {
        if (!active) return;
        tell(
          e.code === 1
            ? "Location permission denied."
            : "GPS unavailable. Check location settings.",
        );
        if (e.code === 1) {
          clear();
          enable(false);
          state.current.reroute(null);
        }
      },
      { enableHighAccuracy: true, maximumAge: 4000, timeout: 15000 },
    );
    return () => {
      active = false;
      navigator.geolocation.clearWatch(watch);
    };
  }, [enabled]);
  const match = position && position.path === path ? position.match : undefined;
  const point =
    fix &&
    match &&
    distance(fix.point, match.point) <=
      Math.max(20, Math.min(45, fix.accuracy * 1.5))
      ? match.point
      : fix?.point;
  return {
    enabled,
    message,
    match,
    startGap:
      fix && path && !match ? distance(fix.point, path.points[0]) : undefined,
    point,
    latest: fix?.point,
    toggle: () => {
      if (enabled) {
        clear();
        state.current.reroute(null);
        tell("");
      }
      enable(!enabled);
    },
  };
}
