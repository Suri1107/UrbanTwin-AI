import type { ExpressionSpecification, Map as VectorMap } from "maplibre-gl";

// Architectural finishes for display. The map source supplies geometry and height.
export const materials = [
  {
    name: "lagoon",
    wall: "#277780",
    roof: "#81aaa6",
    glass: "#174c62",
    sky: "#a5ebde",
    curtain: true,
  },
  {
    name: "sapphire",
    wall: "#45739c",
    roof: "#97acc1",
    glass: "#273e68",
    sky: "#bddbf7",
    curtain: true,
  },
  {
    name: "sandstone",
    wall: "#dba77a",
    roof: "#d9c1a0",
    glass: "#365666",
    sky: "#b2d6d7",
    curtain: false,
  },
  {
    name: "terracotta",
    wall: "#c87257",
    roof: "#be9483",
    glass: "#294e5b",
    sky: "#9dcacc",
    curtain: false,
  },
  {
    name: "limestone",
    wall: "#eee1bd",
    roof: "#d4cab0",
    glass: "#426071",
    sky: "#a8d2de",
    curtain: false,
  },
  {
    name: "bronze",
    wall: "#956852",
    roof: "#ba9e8c",
    glass: "#644a50",
    sky: "#f4cba1",
    curtain: true,
  },
];
const variation: ExpressionSpecification = [
  "%",
  [
    "coalesce",
    ["get", "facade_seed"],
    ["floor", ["/", ["to-number", ["id"], 0], 10]],
  ],
  materials.length,
];

function byMaterial(values: string[]): ExpressionSpecification {
  const branches = values
    .slice(0, -1)
    .flatMap((value, index) => [index, value]);
  return [
    "match",
    variation,
    ...branches,
    values[values.length - 1],
  ] as ExpressionSpecification;
}
export const roofColour = byMaterial(materials.map((m) => m.roof));
export const wallColour = byMaterial(materials.map((m) => m.wall));

function facadeImage(material: (typeof materials)[number]) {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = material.wall;
  ctx.fillRect(0, 0, 96, 64);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const inset = material.curtain ? 1 : 4;
      const x = col * 24 + inset,
        y = row * 32 + (material.curtain ? 2 : 6);
      const w = 24 - 2 * inset,
        h = material.curtain ? 27 : 19;
      const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
      gradient.addColorStop(0, material.sky);
      gradient.addColorStop(0.48, material.glass);
      gradient.addColorStop(
        0.55,
        (row + col) % 3 === 0 ? material.sky : material.glass,
      );
      gradient.addColorStop(1, material.glass);
      ctx.fillStyle = gradient;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "rgba(24,33,45,0.48)";
      ctx.fillRect(x, y, w, 2);
      ctx.fillRect(x + w / 2, y, 1, h);
      ctx.fillStyle = "rgba(255,248,225,0.58)";
      ctx.fillRect(x, y + h, w, 1);
    }
    ctx.fillStyle = "rgba(43,32,36,0.25)";
    ctx.fillRect(0, row * 32 + 30, 96, 2);
  }
  return ctx.getImageData(0, 0, 96, 64);
}

// Double the display size at each street-scale zoom so window bays stay close to floor scale.
const streetZooms = [16, 17, 18, 19];
const patternsAt = (zoom: number) =>
  byMaterial(materials.map((m) => m.name + "-" + zoom));
export const facadePattern: ExpressionSpecification = [
  "step",
  ["zoom"],
  patternsAt(16),
  17,
  patternsAt(17),
  18,
  patternsAt(18),
  19,
  patternsAt(19),
];

export function installFacadeImages(map: VectorMap) {
  for (const material of materials) {
    const pixels = facadeImage(material);
    for (const zoom of streetZooms) {
      map.addImage(material.name + "-" + zoom, pixels, {
        pixelRatio: 2 ** (19 - zoom),
      });
    }
  }
}
