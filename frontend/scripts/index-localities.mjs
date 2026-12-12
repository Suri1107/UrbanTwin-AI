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
for (const row of db
  .prepare(
    "SELECT tile_column,tile_row,tile_data FROM tiles WHERE zoom_level=14 ORDER BY tile_column,tile_row",
  )
  .iterate()) {
  const layer = new VectorTile(new Pbf(gunzipSync(row.tile_data))).layers.place;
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
console.log(places.size + " named points indexed from " + revision);
