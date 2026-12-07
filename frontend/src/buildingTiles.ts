import { classifyRings, VectorTile } from "@mapbox/vector-tile";
import { fromVectorTileJs, type VectorTileFeatureLike } from "@maplibre/vt-pbf";
import Pbf from "pbf";
import { addProtocol, type RequestTransformFunction } from "maplibre-gl";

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
      ...tile.layers,
      building: {
        name: layer.name,
        version: layer.version,
        extent: layer.extent,
        length: features.length,
        feature: (i) => features[i],
      },
    },
  });
  return new Uint8Array(bytes).buffer;
}

addProtocol("cityfacade", async (params, controller) => {
  const url = params.url.slice("cityfacade://".length);
  const response = await fetch(url, { signal: controller.signal });
  if (!response.ok) throw new Error("Unable to load the building tile.");
  const bytes = await response.arrayBuffer();
  const path = new URL(url).pathname.split("/");
  return {
    data: bytes.byteLength
      ? separateFootprints(
          bytes,
          Number(path.at(-2)),
          parseInt(path.at(-1)!, 10),
        )
      : bytes,
    cacheControl: response.headers.get("Cache-Control"),
    expires: response.headers.get("Expires"),
  };
});

export const prepareBuildingTile: RequestTransformFunction = (url, type) => ({
  url:
    type === "Tile" && /\/14\/\d+\/\d+\.pbf(?:\?|$)/.test(url)
      ? "cityfacade://" + url
      : url,
});
