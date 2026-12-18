// Extract only labelled places from the locally imported OpenFreeMap edition.
import { DatabaseSync } from "node:sqlite";
import { URL } from "node:url";
import console from "node:console";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
const root = new URL("../../data/city-map/", import.meta.url);
const {
  revision,
  bounds: [west, south, east, north],
} = JSON.parse(readFileSync(new URL("active.json", root), "utf8"));
const db = new DatabaseSync(new URL(revision + ".mbtiles", root), {
  readOnly: true,
});
const places = new Map();
const venues = new Map();
function category({ subclass }, name) {
  switch (subclass) {
    case "police":
      return /police station/i.test(name) &&
        !/traffic|trafic|cyber|^police station$/i.test(name)
        ? "police"
        : null;
    case "hospital":
      return /hospital/i.test(name) &&
        !/veterinary|animal hospital|pet hospital|^hospital$/i.test(name)
        ? "hospital"
        : null;
    case "hotel":
    case "restaurant":
      return name.toLowerCase() === subclass ||
        /\b(bar|brewery|brewpub|pub|wines|liquor)\b/i.test(name)
        ? null
        : subclass;
    case "museum":
    case "monument":
    case "attraction":
    case "mall":
    case "park":
    case "theme_park":
    case "zoo":
      return "sights";
  }
}
for (const row of db
  .prepare(
    "SELECT tile_column,tile_row,tile_data FROM tiles WHERE zoom_level=14 ORDER BY tile_column,tile_row",
  )
  .iterate()) {
  const { place: layer, poi } = new VectorTile(
    new Pbf(gunzipSync(row.tile_data)),
  ).layers;
  for (let i = 0; poi && i < poi.length; i++) {
    const feature = poi.feature(i),
      p = feature.properties;
    const name = (p["name:en"] || p["name:latin"] || p.name || "").trim();
    if (feature.type !== 1 || !name) continue;
    const kind = category(p, name);
    if (!kind) continue;
    const [lon, lat] = feature.toGeoJSON(
      row.tile_column,
      16383 - row.tile_row,
      14,
    ).geometry.coordinates;
    if (lon < west || lon > east || lat < south || lat > north) continue;
    const point = [+lon.toFixed(6), +lat.toFixed(6)];
    // Buffered tiles repeat points. Merge nearby duplicate labels without merging branches across town.
    const key =
      kind + "|" + name.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    const matches = venues.get(key) || [];
    if (
      matches.some(
        ({ point: [x, y] }) =>
          Math.hypot((x - lon) * 108450, (y - lat) * 110640) < 60,
      )
    )
      continue;
    matches.push({ name, point, kind });
    venues.set(key, matches);
  }
  if (!layer) continue;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i),
      p = f.properties;
    if (f.type !== 1) continue;
    const name = p["name:en"] || p["name:latin"] || p.name;
    if (!name) continue;
    const [lon, lat] = f.toGeoJSON(
      row.tile_column,
      2 ** 14 - 1 - row.tile_row,
      14,
    ).geometry.coordinates;
    if (lon < west || lon > east || lat < south || lat > north) continue;
    const point = [+lon.toFixed(4), +lat.toFixed(4)];
    places.set(name + "|" + point.join(","), { name, point });
  }
}
db.close();
const output = new URL(revision + ".places.json", root),
  temp = new URL(revision + ".places.tmp", root);
writeFileSync(
  temp,
  JSON.stringify(
    [...places.values()].sort((a, b) => a.name.localeCompare(b.name)),
  ),
);
renameSync(temp, output);
const entries = [...venues.values()]
  .flat()
  .sort((a, b) => a.name.localeCompare(b.name));
const guideTemp = new URL(revision + ".venues.tmp", root);
writeFileSync(guideTemp, JSON.stringify({ revision, entries }));
renameSync(guideTemp, new URL(revision + ".venues.json", root));
console.log(entries.length + " named venues indexed from " + revision);
console.log(places.size + " named points indexed from " + revision);
