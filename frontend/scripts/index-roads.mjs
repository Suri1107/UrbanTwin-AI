// Build a directed graph from shared vertices in the installed map edition.
import { DatabaseSync } from "node:sqlite";
import { URL } from "node:url";
import console from "node:console";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { argv } from "node:process";
const walking = argv.includes("--walking");
const suffix = walking ? ".walk" : ".roads";
const root = new URL("../../data/city-map/", import.meta.url);
const {
  revision,
  bounds: [west, south, east, north],
} = JSON.parse(readFileSync(new URL("active.json", root), "utf8"));
const db = new DatabaseSync(new URL(revision + ".mbtiles", root), {
  readOnly: true,
});
const speeds = {
  motorway: 75,
  trunk: 55,
  primary: 45,
  secondary: 38,
  tertiary: 32,
  minor: 25,
  residential: 25,
  service: 15,
};
const ids = new Map(),
  points = [],
  out = [],
  incoming = [];
const scale = 2 ** 26;
function vertex(x, y) {
  const key = x * scale + y;
  if (ids.has(key)) return ids.get(key);
  const lon = (x / scale) * 360 - 180,
    lat =
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / scale))) * 180) / Math.PI;
  if (lon < west || lon > east || lat < south || lat > north) return -1;
  const id = points.length;
  ids.set(key, id);
  points.push([lon, lat]);
  out.push([]);
  incoming.push([]);
  return id;
}
function add(a, b, speed) {
  if (a === b || a < 0 || b < 0 || out[a].some((e) => e[0] === b)) return;
  const length = Math.round(
    Math.hypot(
      (points[a][0] - points[b][0]) * 108450,
      (points[a][1] - points[b][1]) * 110640,
    ) * 10,
  );
  if (!length) return;
  out[a].push([b, length, speed]);
  incoming[b].push([a, length, speed]);
}
// Tile simplification can drop an intermediate junction from the through road.
// Collect ground-level road endpoints first. Restore only those that round
// onto the same tile-grid line, never an arbitrary crossing of two lines.
const junctions = new Set();
function loadRoads(collect) {
  for (const row of db
    .prepare(
      "SELECT tile_column,tile_row,tile_data FROM tiles WHERE zoom_level=14",
    )
    .iterate()) {
    const layer = new VectorTile(new Pbf(gunzipSync(row.tile_data))).layers
      .transportation;
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        p = f.properties,
        speed = walking
          ? [
              "minor",
              "residential",
              "service",
              "primary",
              "secondary",
              "tertiary",
              "pedestrian",
              "path",
              "footway",
              "steps",
              "living_street",
            ].includes(p.class) &&
            !p.ramp &&
            !["no", "private"].includes(p.foot) &&
            !["cycleway", "bridleway"].includes(p.subclass)
            ? 5
            : 0
          : speeds[p.class];
      if (
        f.type !== 2 ||
        !speed ||
        ["no", "private"].includes(p.access) ||
        ["parking_aisle", "driveway"].includes(p.service)
      )
        continue;
      const ground =
        !p.brunnel && !Number(p.layer) && !p.ramp && p.class !== "motorway";
      if (collect && !ground) continue;
      for (const line of f.loadGeometry()) {
        let prev = -1;
        let lastX, lastY;
        function connect(v) {
          if (walking || Number(p.oneway) !== -1) add(prev, v, speed);
          if (walking || Number(p.oneway) !== 1) add(v, prev, speed);
          prev = v;
        }
        for (const pt of collect ? [line[0], line[line.length - 1]] : line) {
          const x =
            row.tile_column * 4096 + Math.round((pt.x * 4096) / f.extent);
          const y =
            (16383 - row.tile_row) * 4096 +
            Math.round((pt.y * 4096) / f.extent);
          if (collect) {
            junctions.add(x * scale + y);
            continue;
          }
          if (ground && prev !== -1) {
            const dx = x - lastX,
              dy = y - lastY;
            const steps = Math.max(Math.abs(dx), Math.abs(dy));
            for (let j = 1; j < steps; j++) {
              const px = lastX + Math.round((j * dx) / steps);
              const py = lastY + Math.round((j * dy) / steps);
              if (junctions.has(px * scale + py)) connect(vertex(px, py));
            }
          }
          connect(vertex(x, y));
          lastX = x;
          lastY = y;
        }
      }
    }
  }
}
loadRoads(true);
loadRoads(false);
junctions.clear();
db.close();
function visit(graph, start) {
  const seen = new Uint8Array(points.length),
    stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const v = stack.pop();
    for (const [w] of graph[v])
      if (!seen[w]) {
        seen[w] = 1;
        stack.push(w);
      }
  }
  return seen;
}
// Snap only to points with an outward and return path through central Bengaluru.
let seed = 0,
  best = Infinity;
points.forEach(([x, y], i) => {
  const gap = Math.hypot(x - 77.594, y - 12.977);
  if (out[i].length >= 3 && incoming[i].length >= 2 && gap < best) {
    best = gap;
    seed = i;
  }
});
const forward = visit(out, seed),
  back = visit(incoming, seed);
const valid = [],
  index = new Int32Array(points.length).fill(-1);
points.forEach((_, i) => {
  if (forward[i] && back[i]) {
    index[i] = valid.length;
    valid.push(i);
  }
});
if (valid.length < 10000) throw Error("Insufficient connected road coverage");
const coords = new Int32Array(valid.length * 2);
valid.forEach((i, j) => {
  coords[2 * j] = Math.round(points[i][0] * 1e6);
  coords[2 * j + 1] = Math.round(points[i][1] * 1e6);
});
function pack(graph) {
  const offsets = new Uint32Array(valid.length + 1),
    edges = [];
  valid.forEach((i, j) => {
    offsets[j] = edges.length / 3;
    for (const [v, length, speed] of graph[i])
      if (index[v] >= 0) edges.push(index[v], length, speed);
  });
  offsets[valid.length] = edges.length / 3;
  return [offsets, new Uint32Array(edges)];
}
const [offsets, edges] = pack(out),
  [reverse, revEdges] = pack(incoming);
const temp = new URL(revision + suffix + ".tmp", root);
writeFileSync(temp, new Uint32Array([valid.length, edges.length / 3]));
for (const block of [coords, offsets, edges, reverse, revEdges])
  writeFileSync(temp, block, { flag: "a" });
renameSync(temp, new URL(revision + suffix, root));
console.log({
  vertices: points.length,
  connected: valid.length,
  directedEdges: edges.length / 3,
});
