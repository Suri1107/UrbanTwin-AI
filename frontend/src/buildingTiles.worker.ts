import { classifyRings, VectorTile } from "@mapbox/vector-tile";
import { fromVectorTileJs, type VectorTileFeatureLike } from "@maplibre/vt-pbf";
import Pbf from "pbf";

// OpenMapTiles can merge many independent footprints into a single building feature.
// Split those polygons for drawing, retaining the source ID, holes, tags and heights.
function separateFootprints(
  buffer: ArrayBuffer,
  x: number,
  y: number,
): ArrayBuffer {
  const tile = new VectorTile(new Pbf(new Uint8Array(buffer)));
  const layer = tile.layers.building;
  if (!layer) return buffer;
  const features: VectorTileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    if (feature.type !== 3) {
      features.push(feature);
      continue;
    }
    const polygons = classifyRings(feature.loadGeometry());
    for (const rings of polygons) {
      const outline = rings[0];
      let anchor = outline[0],
        clipped = false;
      for (const p of outline) {
        if (p.x < anchor.x || (p.x === anchor.x && p.y < anchor.y)) anchor = p;
        if (p.x <= 0 || p.y <= 0 || p.x >= layer.extent || p.y >= layer.extent)
          clipped = true;
      }
      const hash = clipped
        ? Math.floor((feature.id ?? 0) / 10)
        : Math.imul(x * layer.extent + anchor.x, 73856093) ^
          Math.imul(y * layer.extent + anchor.y, 19349663);
      features.push({
        type: 3,
        extent: feature.extent,
        id: feature.id,
        properties: { ...feature.properties, facade_seed: hash >>> 0 },
        loadGeometry: () => rings,
      });
    }
  }
  const bytes = fromVectorTileJs({
    layers: {
      building: {
        name: layer.name,
        version: layer.version,
        extent: layer.extent,
        length: features.length,
        feature: (i) => features[i],
      },
    },
  });
  // A tile is a sequence of length-delimited layers. Replace only the
  // building field, keeping street names, roads and other fields byte-for-byte.
  const fields = new Pbf(buffer);
  while (fields.pos < fields.length) {
    const start = fields.pos;
    const key = fields.readVarint();
    if (key !== 26) {
      // field 3, wire type 2
      fields.skip(key);
      continue;
    }
    const entry = fields.readMessage(
      (tag, value, reader) => {
        if (tag === 1) value.name = reader.readString();
      },
      { name: "" },
    );
    if (entry.name !== "building") continue;
    const result = new Uint8Array(
      start + bytes.length + buffer.byteLength - fields.pos,
    );
    result.set(new Uint8Array(buffer, 0, start));
    result.set(bytes, start);
    result.set(new Uint8Array(buffer, fields.pos), start + bytes.length);
    return result.buffer;
  }
  return buffer;
}

self.onmessage = (
  event: MessageEvent<{
    id: number;
    buffer: ArrayBuffer;
    x: number;
    y: number;
  }>,
) => {
  const { id, buffer, x, y } = event.data;
  try {
    const data = separateFootprints(buffer, x, y);
    self.postMessage({ id, data }, { transfer: [data] });
  } catch {
    // Let MapLibre render the original geometry if a tile cannot be split.
    self.postMessage({ id, data: buffer }, { transfer: [buffer] });
  }
};
