import { useState } from "react";

// Dimensions are illustrative. Each solid has independent faces in CSS 3D space.
type Solid = [number, number, number, number, number, number, string, number?];
const shell = "#344450",
  steel = "#acbec9",
  pcb = "#197666",
  white = "#f8ebce",
  dark = "#18232c";
const shapes: Record<string, Solid[]> = {
  volume: [
    [0, 0, 0, 70, 106, 54, shell],
    [0, -60, 0, 56, 16, 42, dark],
    [-17, -16, 29, 22, 32, 5, dark],
    [15, 22, 30, 17, 9, 6, steel],
  ],
  speed: [
    [0, 0, 0, 118, 78, 7, pcb],
    [0, -7, 12, 76, 46, 20, steel],
    ...[-36, -20, -4, 12, 28].map(
      (x) => [x, 43, 3, 5, 26, 5, "#dfbd73"] as Solid,
    ),
  ],
  pm25: [
    [0, 0, 0, 114, 74, 50, "#348db7"],
    [24, 5, 27, 36, 36, 6, dark, 18],
    [-27, 6, 27, 29, 20, 6, shell],
  ],
  humidity: [
    [0, 15, 0, 66, 92, 7, pcb],
    [0, -8, 17, 54, 69, 30, white],
    ...[-28, -16, -4, 8].map((y) => [0, y, 33, 39, 6, 2, shell] as Solid),
    ...[-16, 0, 16].map((x) => [x, 65, 0, 4, 23, 4, "#dfbd73"] as Solid),
  ],
  temp: [
    [0, -39, 0, 9, 54, 9, dark, 14],
    [0, 17, 0, 28, 80, 28, steel, 24],
    [0, -22, 0, 30, 15, 30, dark, 24],
  ],
  rain: [
    [0, 23, 0, 108, 37, 108, dark, 28],
    [0, -7, 0, 46, 25, 46, shell, 24],
    [0, -26, 0, 78, 16, 78, shell, 24],
    [0, -42, 0, 103, 18, 103, dark, 28],
    [0, -52, 0, 92, 2, 92, "#476879", 28],
  ],
  level: [
    [0, 26, 0, 53, 54, 55, steel, 24],
    [0, 0, 0, 58, 12, 58, dark, 24],
    [0, -27, 0, 13, 52, 13, dark, 16],
    [0, -52, 0, 76, 5, 49, pcb],
  ],
};
function SolidShape({ part: [x, y, z, w, h, d, color, n] }: { part: Solid }) {
  const count = n ?? 4;
  const faces = Array.from({ length: count }, (_, i) => {
    const angle = (i * 360) / count;
    const width = n ? w * Math.tan(Math.PI / n) : i % 2 ? d : w;
    return (
      <i
        key={i}
        style={{
          width: width + 0.4,
          height: h,
          background: color,
          filter:
            "brightness(" +
            (0.77 + 0.27 * Math.cos(((angle + 35) * Math.PI) / 180)) +
            ")",
          transform:
            "translate(-50%,-50%) rotateY(" +
            angle +
            "deg) translateZ(" +
            (i % 2 ? w : d) / 2 +
            "px)",
        }}
      />
    );
  });
  return (
    <div
      style={{ transform: "translate3d(" + x + "px," + y + "px," + z + "px)" }}
    >
      {faces}
      {[-1, 1].map((side) => (
        <i
          key={side}
          style={{
            width: w,
            height: d,
            borderRadius: n ? "50%" : 0,
            background: color,
            transform:
              "translate(-50%,-50%) rotateX(" +
              90 * side +
              "deg) translateZ(" +
              h / 2 +
              "px)",
          }}
        />
      ))}
    </div>
  );
}
export function Model({ file, healthy }: { file: string; healthy: boolean }) {
  const [turn, rotate] = useState(24);
  return (
    <>
      <div
        className="twin-stage"
        aria-label="Rotatable sensor schematic"
        role="img"
      >
        <div style={{ transform: "rotateX(-19deg) rotateY(" + turn + "deg)" }}>
          {shapes[file]?.map((part, i) => (
            <SolidShape key={i} part={part} />
          ))}
          <SolidShape
            part={[0, 78, 0, 120, 4, 120, healthy ? "#69debe" : "#f99076", 32]}
          />
        </div>
      </div>
      <label>
        Rotate 3D schematic{" "}
        <input
          type="range"
          min="0"
          max="360"
          value={turn}
          onChange={(e) => rotate(+e.target.value)}
        />
      </label>
    </>
  );
}
