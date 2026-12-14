import type { Map as CityMap } from "maplibre-gl";

// Seamless, seeded materials stay anchored to the map during pan and zoom.
// These are surface textures, not surveyed tree positions or aerial imagery.
function canvas(size: number) {
  const el = document.createElement("canvas");
  el.width = el.height = size;
  return el.getContext("2d")!;
}

function materials() {
  let seed = 421;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const size = 256;
  const pixels = new ImageData(size, size);
  const foliage = new ImageData(size, size);
  const heights = new Float32Array(size * size);
  // Periodic value noise at several scales keeps the ground from looking flat.
  const fields = [8, 16, 32, 64, 128].map((n) => {
    const values = Float32Array.from({ length: n * n }, () => random() - 0.5);
    return (x: number, y: number) => {
      const u = (x * n) / size,
        v = (y * n) / size;
      const i = Math.floor(u),
        j = Math.floor(v);
      const row = (r: number) =>
        values[(r % n) * n + i] * (1 - u + i) +
        values[(r % n) * n + ((i + 1) % n)] * (u - i);
      return row(j) * (1 - v + j) + row(j + 1) * (v - j);
    };
  });
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const p = 4 * (y * size + x);
      const tone = fields.reduce((s, field) => s + field(x, y), 0);
      const grain = (random() - 0.5) * 40;
      pixels.data[p] = 95 + tone * 30 + grain;
      pixels.data[p + 1] = 113 + tone * 28 + grain;
      pixels.data[p + 2] = 69 + tone * 18 + grain;
      pixels.data[p + 3] = 255;
      heights[y * size + x] = tone + fields[4](x, y) * 0.8 + grain / 100;
    }

  // Shade small variations in canopy height from the north-west.
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const h = heights[i];
      const slope =
        h - heights[((y + size - 1) % size) * size + ((x + size - 1) % size)];
      const light = 18 * h + 27 * slope;
      foliage.data[4 * i] = 55 + light;
      foliage.data[4 * i + 1] = 88 + light;
      foliage.data[4 * i + 2] = 45 + light * 0.55;
      foliage.data[4 * i + 3] = 255;
    }
  const water = canvas(size);
  for (let i = 0; i < 2300; i++) {
    water.fillStyle = random() > 0.45 ? "#cdf7ed46" : "#0a3b5660";
    water.fillRect(
      random() * size,
      random() * size,
      1 + random() * 11,
      random(),
    );
  }
  return {
    terrain: pixels,
    foliage,
    ripples: water.getImageData(0, 0, size, size),
  };
}

function plaque(gold: boolean) {
  const ctx = canvas(48);
  ctx.beginPath();
  ctx.roundRect(2, 2, 44, 44, 10);
  ctx.fillStyle = gold ? "#0d291f" : "#102c22ed";
  ctx.fill();
  ctx.strokeStyle = gold ? "#ffcf71" : "#ced3a9c9";
  ctx.lineWidth = gold ? 2.6 : 1.6;
  ctx.stroke();
  return ctx.getImageData(0, 0, 48, 48);
}

let cached: ReturnType<typeof materials> | undefined;
export function installLandscape(map: CityMap) {
  cached ??= materials();
  for (const [name, image] of Object.entries(cached)) map.addImage(name, image);
  for (const gold of [false, true]) {
    map.addImage(gold ? "city-sign" : "area-sign", plaque(gold), {
      pixelRatio: 2,
      stretchX: [[14, 34]],
      stretchY: [[14, 34]],
      content: [6, 6, 42, 42],
    });
  }
}
