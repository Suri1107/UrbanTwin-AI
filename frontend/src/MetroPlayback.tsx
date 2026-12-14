import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Marker, type Map as CityMap } from "maplibre-gl";
import {
  TrainFront,
  Pause,
  Play,
  RotateCcw,
  Scan,
  SkipForward,
  Footprints,
  Clock3,
  LocateFixed,
} from "lucide-react";
import { measure, position, lineColor, type journeyTime } from "./metro";

type Estimate = NonNullable<ReturnType<typeof journeyTime>>;

function clock(seconds: number) {
  const s = Math.floor(seconds);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function TrainMarker({
  map,
  point,
  color,
  kind,
}: {
  map: CityMap;
  point: [number, number];
  color: string;
  kind: string;
}) {
  const [element] = useState(() => document.createElement("div"));
  const marker = useRef<Marker | null>(null);
  const initial = useRef(point);
  useEffect(() => {
    element.className = "metro-train";
    element.setAttribute("aria-hidden", "true");
    const pin = new Marker({ element, subpixelPositioning: true })
      .setLngLat(initial.current)
      .addTo(map);
    marker.current = pin;
    return () => {
      pin.remove();
      marker.current = null;
    };
  }, [map, element]);
  useEffect(() => {
    marker.current?.setLngLat(point);
  }, [point, map]);
  const Icon =
    kind === "walk" ? Footprints : kind === "wait" ? Clock3 : TrainFront;
  return createPortal(
    <span style={{ borderColor: color }}>
      <Icon size={19} />
    </span>,
    element,
  );
}

export function MetroPlayback({
  map,
  estimate,
  name,
  fitTrip,
}: {
  map: CityMap | null;
  estimate: Estimate;
  name: (id: string) => string;
  fitTrip: () => void;
}) {
  const { total, phases } = estimate;
  const segments = useMemo(() => phases.map(measure), [phases]);
  const [elapsed, setElapsed] = useState(0);
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(total <= 300 ? 15 : 60);
  const [following, follow] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const finished = elapsed >= total;
  const current =
    segments.find((s) => s.end > elapsed) ?? segments[segments.length - 1];
  const { line, from, to, kind } = current;
  const point = useMemo(() => position(current, elapsed), [current, elapsed]);
  useEffect(() => {
    if (!map || !following) return;
    function release() {
      follow(false);
    }
    function zoomed() {
      if (map && map.getZoom() < 13) release();
    }
    map.on("dragstart", release);
    map.on("zoomend", zoomed);
    return () => {
      map.off("dragstart", release);
      map.off("zoomend", zoomed);
    };
  }, [map, following]);
  useEffect(() => {
    if (map && following) map.setCenter(point);
  }, [map, following, point]);
  const origin = name(line.stops[from]);
  const destination = name(line.stops[to]);
  const next = segments.find((s) => s.kind === "ride" && s.end > elapsed);
  const message = finished
    ? "Arrived at " + destination
    : elapsed === 0
      ? "Board at " + origin
      : kind === "walk"
        ? "Change platforms at " + origin
        : kind === "wait"
          ? "Waiting at " + origin
          : kind === "stop"
            ? "Stopped at " + origin
            : origin + " → " + destination;

  useEffect(() => {
    if (!playing || finished) return;
    let last = performance.now(),
      frame: number;
    function advance(now: number) {
      const delta = Math.max(0, now - last);
      last = now;
      setElapsed((value) => Math.min(total, value + (speed * delta) / 1000));
      frame = requestAnimationFrame(advance);
    }
    function onVisibility() {
      if (document.hidden) play(false);
    }
    document.addEventListener("visibilitychange", onVisibility);
    frame = requestAnimationFrame(advance);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [playing, finished, speed, total]);

  function seek(seconds: number) {
    play(false);
    setElapsed(seconds);
  }
  function toggle() {
    if (playing && !finished) {
      play(false);
      return;
    }
    if (finished) setElapsed(0);
    if ((!elapsed || finished) && !following) fitTrip();
    play(true);
    controls.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }
  return (
    <div
      className="metro-playback"
      ref={controls}
      role="group"
      aria-label="Metro trip simulation"
    >
      <div className="metro-running">
        <span className="metro-tag">Simulation</span>
        <span>
          <i style={{ background: lineColor(line) }} /> {line.name}
        </span>
        <strong role="status">{message}</strong>
        <span className="metro-clock">
          {clock(elapsed)} / {clock(total)}
        </span>
      </div>
      <input
        aria-label="Journey progress"
        aria-valuetext={clock(elapsed) + " of " + clock(total)}
        type="range"
        min={0}
        max={total}
        step="any"
        value={elapsed}
        onChange={(e) => seek(Number(e.target.value))}
      />
      <div className="metro-actions">
        <button className="metro-start" onClick={toggle}>
          {playing && !finished ? <Pause size={16} /> : <Play size={16} />}
          {finished
            ? "Replay"
            : playing
              ? "Pause"
              : elapsed
                ? "Resume"
                : "Start simulation"}
        </button>
        <button
          onClick={() => seek(0)}
          aria-label="Reset simulation"
          title="Reset simulation"
        >
          <RotateCcw size={16} />
        </button>
        <button
          disabled={!next}
          onClick={() => next && seek(next.end)}
          title="Next station"
          aria-label="Next station"
        >
          <SkipForward size={16} />
        </button>
        <select
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
        >
          {[1, 15, 30, 60, 120].map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </select>
        {map && (
          <>
            <button
              aria-pressed={following}
              onClick={() => {
                if (!following) {
                  map.jumpTo({
                    center: point,
                    zoom: 15.6,
                    pitch: 52,
                    bearing: -12,
                  });
                  controls.current?.scrollIntoView({
                    block: "start",
                    behavior: "instant",
                  });
                }
                follow(!following);
              }}
            >
              <LocateFixed size={16} />
              Follow train
            </button>
            <button
              onClick={() => {
                follow(false);
                fitTrip();
              }}
            >
              <Scan size={16} />
              Fit trip
            </button>
          </>
        )}
      </div>
      {map && (
        <TrainMarker
          map={map}
          color={lineColor(line)}
          kind={kind}
          point={point}
        />
      )}
    </div>
  );
}
