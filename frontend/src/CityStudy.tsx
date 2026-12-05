import { useEffect, useRef } from "react";

// Architectural illustration in an isometric projection. No measured geometry.
export function CityStudy() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const { width, height } = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const scale = width / 570;
      ctx.setTransform(
        scale * ratio,
        0,
        0,
        scale * ratio,
        width * ratio * 0.53,
        height * ratio * 0.54,
      );
      const point = (x: number, y: number, z = 0) => [
        (x - y) * 17,
        (x + y) * 8 - z,
      ];
      const face = (vertices: number[][], fill: string, line = "#448e91") => {
        ctx.beginPath();
        vertices.forEach(([x, y], i) =>
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y),
        );
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = line;
        ctx.lineWidth = 0.65;
        ctx.stroke();
      };
      face([point(-8, -7), point(8, -7), point(8, 7), point(-8, 7)], "#14353a");
      for (let x = -8; x < 8; x++) {
        for (let y = -7; y < 7; y++) {
          if (x === 0 || y === 1 || (x + y) % 11 === 0) continue;
          const n = Math.abs(Math.sin(x * 72.1 + y * 17.2));
          const h =
            3 +
            n * 15 +
            (1 - Math.min(1, Math.hypot(x / 6, y / 5))) ** 3 * n * 95;
          const a = x + 0.13,
            b = y + 0.13,
            extent = 0.53 + n * 0.24;
          const roof = [
            point(a, b, h),
            point(a + extent, b, h),
            point(a + extent, b + extent, h),
            point(a, b + extent, h),
          ];
          face(
            [
              roof[1],
              roof[2],
              point(a + extent, b + extent),
              point(a + extent, b),
            ],
            "#17484e",
          );
          face(
            [
              roof[2],
              roof[3],
              point(a, b + extent),
              point(a + extent, b + extent),
            ],
            "#225f64",
          );
          face(roof, h > 27 ? "#64b7b4" : "#397c7e");
          for (let floor = 5; floor < h - 2; floor += 5) {
            const [sx, sy] = point(a + 0.08, b + extent, floor);
            const [ex, ey] = point(a + extent - 0.08, b + extent, floor);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(ex, ey);
            ctx.strokeStyle = "#6da8a5";
            ctx.stroke();
          }
        }
      }
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, []);
  return (
    <canvas
      ref={ref}
      aria-label="Illustrative isometric city blocks"
      role="img"
    />
  );
}
