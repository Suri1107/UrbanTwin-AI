import type {
  ExpressionSpecification,
  StyleSpecification,
  VectorSourceSpecification,
} from "maplibre-gl";

export const cityBounds: [number, number, number, number] = [
  77.34, 12.73, 77.9, 13.24,
];
export const neighbourhoods: Record<string, [number, number]> = {
  Whitefield: [77.749, 12.97],
  Yelahanka: [77.596, 13.1],
  Kengeri: [77.484, 12.913],
  "Electronic City": [77.664, 12.844],
  Hebbal: [77.592, 13.039],
  Indiranagar: [77.641, 12.979],
  Jayanagar: [77.583, 12.929],
  Koramangala: [77.624, 12.936],
  Malleshwaram: [77.57, 13.003],
  "City centre": [77.591, 12.977],
};
export type TileSource = {
  mode: "local" | "online";
  revision?: string;
  url?: string;
  tiles?: string[];
  minzoom?: number;
  maxzoom?: number;
};
export function cityMapStyle(source: TileSource): StyleSpecification {
  const data: VectorSourceSpecification =
    source.mode === "local"
      ? {
          type: "vector",
          tiles: source.tiles!.map((path) => location.origin + path),
          minzoom: source.minzoom,
          maxzoom: source.maxzoom,
          bounds: cityBounds,
        }
      : { type: "vector", url: source.url, bounds: cityBounds };
  const name: ExpressionSpecification = [
    "coalesce",
    ["get", "name:en"],
    ["get", "name:latin"],
    ["get", "name"],
    "",
  ];
  const walls: ExpressionSpecification = [
    "match",
    ["%", ["floor", ["/", ["to-number", ["id"], 0], 10]], 5],
    0,
    "#dea38e",
    1,
    "#d4ae76",
    2,
    "#ac9ac6",
    3,
    "#8fbda7",
    "#99b5c2",
  ];
  return {
    version: 8,
    sources: { city: data },
    layers: [
      {
        id: "ground",
        type: "background",
        paint: { "background-color": "#402535" },
      },
      {
        id: "land",
        type: "fill",
        source: "city",
        "source-layer": "landuse",
        paint: {
          "fill-color": [
            "match",
            ["get", "class"],
            "residential",
            "#553447",
            "industrial",
            "#584353",
            "cemetery",
            "#3e5b51",
            "school",
            "#69504e",
            "#503746",
          ],
        },
      },
      {
        id: "parks",
        type: "fill",
        source: "city",
        "source-layer": "landcover",
        paint: { "fill-color": "#416856", "fill-opacity": 0.82 },
      },
      {
        id: "lakes",
        type: "fill",
        source: "city",
        "source-layer": "water",
        paint: { "fill-color": "#497d8b" },
      },
      {
        id: "waterways",
        type: "line",
        source: "city",
        "source-layer": "waterway",
        paint: { "line-color": "#67909b", "line-width": 1.2 },
      },
      {
        id: "roads",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": [
            "match",
            ["get", "class"],
            ["motorway", "trunk"],
            "#eebc7e",
            ["primary", "secondary"],
            "#dca89a",
            "#aa8494",
          ],
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            0.55,
            12,
            1.4,
            17,
            5.5,
          ],
        },
      },
      {
        id: "footprints",
        type: "fill",
        minzoom: 13,
        source: "city",
        "source-layer": "building",
        paint: { "fill-color": walls, "fill-outline-color": "#714a5b" },
      },
      {
        id: "buildings-3d",
        type: "fill-extrusion",
        minzoom: 14,
        source: "city",
        "source-layer": "building",
        filter: ["!=", ["get", "hide_3d"], true],
        paint: {
          "fill-extrusion-color": walls,
          "fill-extrusion-height": ["to-number", ["get", "render_height"], 0],
          "fill-extrusion-base": ["to-number", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.97,
        },
      },
      {
        id: "road-names",
        type: "symbol",
        source: "city",
        "source-layer": "transportation_name",
        minzoom: 13,
        layout: {
          "symbol-placement": "line",
          "text-field": name,
          "text-font": ["Arial"],
          "text-size": 11,
          "symbol-spacing": 260,
        },
        paint: {
          "text-color": "#ffedd6",
          "text-halo-color": "#4c2c3c",
          "text-halo-width": 1.5,
        },
      },
      {
        id: "place-names",
        type: "symbol",
        source: "city",
        "source-layer": "place",
        layout: {
          "text-field": name,
          "text-font": ["Arial"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 8, 13, 14, 16],
          "text-padding": 5,
          "symbol-sort-key": ["coalesce", ["get", "rank"], 10],
        },
        paint: {
          "text-color": "#fff0d8",
          "text-halo-color": "#3b2231",
          "text-halo-width": 2,
        },
      },
    ],
  };
}
