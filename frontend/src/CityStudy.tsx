import { useEffect, useRef } from "react";

type Point = [number, number];
const motionQuery = "(prefers-reduced-motion: reduce)";
// Glass, masonry and metal façades in evening light.
const materials = [
  { wall: "#377bab", glass: "#205079", roof: "#87afce", glint: "#b6dfed" },
  { wall: "#32978c", glass: "#145e63", roof: "#80c6b5", glint: "#a2e3d6" },
  { wall: "#cb7854", glass: "#674954", roof: "#e8ad84", glint: "#ffd3a6" },
  { wall: "#d0a65e", glass: "#776350", roof: "#eccc8c", glint: "#ffe5ad" },
  { wall: "#8773ab", glass: "#49486e", roof: "#b5a4c9", glint: "#dcd0ed" },
  { wall: "#b0bbc5", glass: "#4d6278", roof: "#d2d6d7", glint: "#e7e6d9" },
];
function noise(x: number, y: number, salt: number) {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 43.9) * 43758.5453;
  return n - Math.floor(n);
}
type Section = { base: number; top: number; footprint: Point[] };
function floorPlan(
  x: number,
  y: number,
  w: number,
  d: number,
  bevel: number,
): Point[] {
  return bevel
    ? [
        [x + bevel, y],
        [x + w - bevel, y],
        [x + w, y + bevel],
        [x + w, y + d - bevel],
        [x + w - bevel, y + d],
        [x + bevel, y + d],
        [x, y + d - bevel],
        [x, y + bevel],
      ]
    : [
        [x, y],
        [x + w, y],
        [x + w, y + d],
        [x, y + d],
      ];
}
const blocks = Array.from({ length: 15 * 13 }, (_, i) => {
  const x = (i % 15) - 7,
    y = Math.floor(i / 15) - 6;
  const seed = noise(x, y, 1);
  const w = 0.6 + 0.28 * noise(x, y, 2),
    d = 0.56 + 0.32 * noise(x, y, 3);
  const core = Math.max(0, 1 - Math.hypot(x / 6.8, (y + 0.6) / 5.8));
  const h = 7 + seed * 17 + core ** 1.4 * (26 + seed ** 2 * 122);
  const stepped = h > 48 && seed > 0.59;
  const bevel = h > 55 && noise(x, y, 5) > 0.48 ? 0.11 : 0;
  const sections: Section[] = [
    {
      base: 0,
      top: stepped ? h * 0.78 : h,
      footprint: floorPlan(x, y, w, d, bevel),
    },
  ];
  if (stepped)
    sections.push({
      base: h * 0.78,
      top: h,
      footprint: floorPlan(
        x + w * 0.09,
        y + d * 0.09,
        w * 0.82,
        d * 0.82,
        bevel * 0.8,
      ),
    });
  if (h > 30 && noise(x, y, 9) > 0.4)
    sections.push({
      base: h,
      top: h + 3 + seed * 5,
      footprint: floorPlan(x + w * 0.25, y + d * 0.24, w * 0.5, d * 0.52, 0),
    });
  return {
    x: x + w / 2,
    y: y + d / 2,
    sections,
    material: Math.floor(noise(x, y, 6) * materials.length),
    style: Math.floor(noise(x, y, 7) * 3),
  };
}).filter((_, i) => i % 15 !== 9 && Math.floor(i / 15) !== 7);

// Cache the window patterns so orbiting never regenerates individual panes.
function facadeTextures() {
  return materials.map((m) =>
    Array.from({ length: 3 }, (_, style) => {
      const tile = document.createElement("canvas");
      tile.width = 48;
      tile.height = 256;
      const g = tile.getContext("2d")!;
      const light = g.createLinearGradient(0, 0, 32, 256);
      light.addColorStop(0, m.wall);
      light.addColorStop(0.4, m.wall);
      light.addColorStop(1, m.glass);
      g.fillStyle = light;
      g.fillRect(0, 0, 48, 256);
      for (let row = 0; row < 32; row++) {
        for (let col = 0; col < 6; col++) {
          const n = noise(col, row, style + 3);
          g.fillStyle = n > 0.91 ? "#ffd897" : n > 0.42 ? m.glass : m.glint;
          g.globalAlpha = n > 0.91 ? 0.84 : 0.25 + 0.35 * n;
          g.fillRect(
            col * 8 + 1,
            row * 8 + 1,
            style === 1 ? 4 : 6,
            style === 2 ? 4 : 6,
          );
        }
      }
      return tile;
    }),
  );
}

// Concept geometry. Rotation changes both the projection and the drawing order.
function drawCity(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  ratio: number,
  angle: number,
  textures: HTMLCanvasElement[][],
) {
  const scale = Math.min(width / 498, height / 305);
  const localHour = (Date.now() / 3600000 + 5.5) % 24;
  const azimuth = ((localHour - 12) * Math.PI) / 12;
  const shade = 0.19 + 0.19 * Math.max(0, -Math.cos(azimuth));
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(width / 2, height * 0.59);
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
  const ordered = [...blocks].sort((a, b) => (a.x - b.x) * s + (a.y - b.y) * c);
  for (const block of ordered) {
    const m = materials[block.material];
    const texture = textures[block.material][block.style];
    for (const { base, top, footprint } of block.sections) {
      const roof = footprint.map(([x, y]) => project(x, y, top));
      for (let i = 0; i < footprint.length; i++) {
        const [x, y] = footprint[i],
          [xx, yy] = footprint[(i + 1) % footprint.length];
        const dx = xx - x,
          dy = yy - y;
        if (dy * s - dx * c <= 0) continue;
        const a = roof[i],
          b = roof[(i + 1) % roof.length];
        const length = Math.hypot(dx, dy),
          h = top - base;
        ctx.save();
        ctx.transform(b[0] - a[0], b[1] - a[1], 0, h, a[0], a[1]);
        const sourceHeight = Math.min(256, Math.max(8, Math.round(h / 3) * 8));
        const sourceWidth = Math.min(
          48,
          Math.max(4, Math.round(length * 6) * 8),
        );
        ctx.drawImage(texture, 0, 0, sourceWidth, sourceHeight, 0, 0, 1, 1);
        // Approximate daily lighting in Bengaluru time.
        ctx.fillStyle =
          "rgba(13,23,47," +
          (shade +
            (0.15 * (dy * Math.cos(azimuth) + dx * Math.sin(azimuth))) /
              length) +
          ")";
        ctx.fillRect(0, 0, 1, 1);
        ctx.restore();
      }
      face(roof, m.roof, m.glint);
    }
  }
}

export function CityStudy() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const angle = useRef(0.72);
  const render = useRef<() => void>(() => {});
  const drag = useRef<number | null>(null);
  const orbit = useRef<() => void>(() => {});
  const keyboardPaused = useRef(false);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const textures = facadeTextures();
    const media = window.matchMedia(motionQuery);
    let frame = 0,
      previous = 0,
      visible = false;
    let width = 0,
      height = 0,
      ratio = 1;
    const paint = () =>
      drawCity(ctx, width, height, ratio, angle.current, textures);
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
      if (
        !media.matches &&
        !keyboardPaused.current &&
        drag.current === null &&
        visible &&
        !document.hidden
      )
        frame = requestAnimationFrame(tick);
    };
    orbit.current = sync;
    media.addEventListener("change", sync);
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
      media.removeEventListener("change", sync);
      intersection.disconnect();
      size.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const turn = (delta: number) => {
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
          tabIndex={0}
          aria-label="Colourful concept skyline. Drag or use the left and right arrow keys to rotate. Space pauses or resumes the orbit."
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              turn(e.key === "ArrowLeft" ? -Math.PI / 16 : Math.PI / 16);
            } else if (e.key === " ") {
              e.preventDefault();
              if (!e.repeat) {
                keyboardPaused.current = !keyboardPaused.current;
                orbit.current();
              }
            }
          }}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = e.clientX;
            orbit.current();
          }}
          onPointerMove={(e) => {
            if (drag.current === null || !e.isPrimary) return;
            turn((e.clientX - drag.current) * 0.009);
            drag.current = e.clientX;
          }}
          onLostPointerCapture={(e) => {
            if (e.isPrimary) {
              drag.current = null;
              orbit.current();
            }
          }}
        />
      </div>
    </figure>
  );
}
