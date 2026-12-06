import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  MoveHorizontal,
  Pause,
  Play,
} from "lucide-react";

type Point = [number, number];
const motionQuery = "(prefers-reduced-motion: reduce)";
const blocks = Array.from({ length: 15 * 13 }, (_, index) => {
  const x = (index % 15) - 7;
  const y = Math.floor(index / 15) - 6;
  const seed = Math.abs(Math.sin(x * 72.1 + y * 17.2));
  const center = Math.max(0, 1 - Math.hypot((x + 1) / 6, y / 5));
  return {
    x,
    y,
    size: 0.46 + seed * 0.32,
    height: 4 + seed * 16 + center ** 2 * seed * 114,
  };
}).filter(({ x, y }) => x !== 2 && y !== 1 && (x - y) % 9 !== 0);

// Concept geometry. Rotation changes both the projection and the drawing order.
function drawCity(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  ratio: number,
  angle: number,
) {
  const scale = Math.min(width / 498, height / 285);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(width / 2, height * 0.55);
  ctx.scale(scale, scale);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const project = (x: number, y: number, z = 0): Point => [
    (x * c - y * s) * 21,
    (x * s + y * c) * 8.4 - z,
  ];
  const face = (points: Point[], fill: string, stroke: string) => {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const p of points.slice(1)) ctx.lineTo(...p);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  };
  const line = (a: Point, b: Point, color: string) => {
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  for (const radius of [221, 235]) {
    ctx.beginPath();
    ctx.ellipse(0, 11, radius, radius * 0.4, 0, 0, 2 * Math.PI);
    ctx.strokeStyle = "#519bba55";
    ctx.stroke();
  }
  for (let i = 0; i < 60; i++) {
    const a = (i * Math.PI) / 30;
    const r = i % 5 === 0 ? 227 : 232;
    line(
      [r * Math.cos(a), 11 + r * 0.4 * Math.sin(a)],
      [235 * Math.cos(a), 11 + 94 * Math.sin(a)],
      "#6ca8bf80",
    );
  }
  const plane = (z: number) =>
    [
      [-7.5, -6.5],
      [7.9, -6.5],
      [7.9, 6.9],
      [-7.5, 6.9],
    ].map(([x, y]) => project(x, y, z));
  for (const z of [-8, -4, 0])
    face(plane(z), "#122940", z === 0 ? "#9edbdc" : "#478494");
  for (let x = -7; x <= 7; x++)
    line(
      project(x - 0.12, -6.5),
      project(x - 0.12, 6.9),
      x === 2 ? "#f0bd7f" : "#467587",
    );
  for (let y = -6; y <= 6; y++)
    line(
      project(-7.5, y - 0.12),
      project(7.9, y - 0.12),
      y === 1 ? "#f0bd7f" : "#467587",
    );
  const depth = (b: (typeof blocks)[number]) =>
    (b.x + b.size / 2) * s + (b.y + b.size / 2) * c;
  const ordered = [...blocks].sort((a, b) => depth(a) - depth(b));
  for (const { x, y, size, height: h } of ordered) {
    const xx = x + size,
      yy = y + size;
    const frontX = s >= 0 ? xx : x,
      frontY = c >= 0 ? yy : y;
    const tower = h > 31;
    const outline = tower ? "#7eaccc" : "#598399";
    face(
      [
        project(frontX, y),
        project(frontX, yy),
        project(frontX, yy, h),
        project(frontX, y, h),
      ],
      tower ? "#315379" : "#30465d",
      outline,
    );
    face(
      [
        project(x, frontY),
        project(xx, frontY),
        project(xx, frontY, h),
        project(x, frontY, h),
      ],
      tower ? "#447e8f" : "#416a75",
      outline,
    );
    for (let z = 5; tower && z < h - 2; z += 6) {
      line(
        project(x + 0.04, frontY, z),
        project(xx - 0.04, frontY, z),
        "#9de8db",
      );
      line(
        project(frontX, y + 0.04, z),
        project(frontX, yy - 0.04, z),
        "#87afe0",
      );
    }
    face(
      [
        project(x, y, h),
        project(xx, y, h),
        project(xx, yy, h),
        project(x, yy, h),
      ],
      tower ? "#b3f6e4" : "#84aeb4",
      "#c4e7e7",
    );
  }
}

export function CityStudy() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const angle = useRef(0.72);
  const render = useRef<() => void>(() => {});
  const drag = useRef<number | null>(null);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia(motionQuery).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(motionQuery);
    const change = () => setPlaying(!media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let frame = 0,
      previous = 0,
      visible = false;
    let width = 0,
      height = 0,
      ratio = 1;
    const paint = () => drawCity(ctx, width, height, ratio, angle.current);
    render.current = paint;
    const resize = () => {
      ({ width, height } = canvas.getBoundingClientRect());
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      paint();
    };
    const tick = (time: number) => {
      if (!previous) previous = time;
      const elapsed = time - previous;
      if (elapsed >= 1000 / 24) {
        angle.current += Math.min(elapsed, 100) * 0.00016;
        previous = time;
        paint();
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      if (playing && visible && !document.hidden)
        frame = requestAnimationFrame(tick);
    };
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    const size = new ResizeObserver(resize);
    intersection.observe(canvas);
    size.observe(canvas);
    document.addEventListener("visibilitychange", sync);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      intersection.disconnect();
      size.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [playing]);
  const turn = (delta: number) => {
    setPlaying(false);
    angle.current += delta;
    render.current();
  };
  return (
    <figure className="city-stage">
      <figcaption>
        <span className="model-dot" />
        Concept model
      </figcaption>
      <div className="model-viewport">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Rotatable architectural illustration of city blocks"
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = e.clientX;
            setPlaying(false);
          }}
          onPointerMove={(e) => {
            if (drag.current === null || !e.isPrimary) return;
            turn((e.clientX - drag.current) * 0.009);
            drag.current = e.clientX;
          }}
          onLostPointerCapture={(e) => {
            if (e.isPrimary) drag.current = null;
          }}
        />
      </div>
      <div className="camera-bar">
        <span>
          <MoveHorizontal size={15} />
          Drag to rotate
        </span>
        <div role="group" aria-label="Model controls">
          <button
            aria-label="Turn model left"
            onClick={() => turn(-Math.PI / 12)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            aria-label={playing ? "Pause rotation" : "Resume rotation"}
            onClick={() => setPlaying(!playing)}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button
            aria-label="Turn model right"
            onClick={() => turn(Math.PI / 12)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
    </figure>
  );
}
