import type {
  ExpressionSpecification,
  StyleSpecification,
  VectorSourceSpecification,
} from "maplibre-gl";
import { facadePattern, roofColour, wallColour } from "./buildingMaterials";

export const cityBounds: [number, number, number, number] = [
  77.34, 12.73, 77.9, 13.24,
];
export const neighbourhoods: Record<string, [number, number]> = {
  Whitefield: [77.7497, 12.9696],
  Yelahanka: [77.5963, 13.1007],
  Kengeri: [77.4843, 12.923],
  "Electronic City": [77.6687, 12.8436],
  Hebbal: [77.5919, 13.0382],
  Indiranagar: [77.6405, 12.9733],
  Jayanagar: [77.5824, 12.9293],
  Koramangala: [77.6241, 12.9357],
  Malleshwaram: [77.5703, 13.0027],
  "City centre": [77.585, 12.975],
};
export function linkedPlace(key: "from" | "point") {
  const value = new URLSearchParams(location.hash.slice(1)).get(key);
  if (!value || value.split(",").length !== 2) return null;
  const [x, y] = value.split(",").map(Number);
  if (!(
    x >= cityBounds[0] &&
    x <= cityBounds[2] &&
    y >= cityBounds[1] &&
    y <= cityBounds[3]
  ))
    return null;
  const name =
    Object.entries(neighbourhoods).find(
      ([, p]) => p[0] === x && p[1] === y,
    )?.[0] ?? (key === "point" ? "Selected point" : y + ", " + x);
  return { name, point: [x, y] as [number, number] };
}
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
  const height: ExpressionSpecification = [
    "to-number",
    ["get", "render_height"],
    0,
  ];
  return {
    version: 8,
    sources: {
      city: data,
      traffic: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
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
        paint: { "fill-color": roofColour, "fill-outline-color": "#714a5b" },
      },
      {
        id: "buildings-3d",
        type: "fill-extrusion",
        minzoom: 14,
        maxzoom: 16,
        source: "city",
        "source-layer": "building",
        filter: ["!=", ["get", "hide_3d"], true],
        paint: {
          "fill-extrusion-color": wallColour,
          "fill-extrusion-height": height,
          "fill-extrusion-base": ["to-number", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 1,
        },
      },
      {
        id: "building-windows",
        type: "fill-extrusion",
        minzoom: 16,
        source: "city",
        "source-layer": "building",
        filter: ["all", ["!=", ["get", "hide_3d"], true], [">", height, 0]],
        paint: {
          "fill-extrusion-pattern": facadePattern,
          "fill-extrusion-height": height,
          "fill-extrusion-base": ["to-number", ["get", "render_min_height"], 0],
        },
      },
      {
        id: "building-roofs",
        type: "fill-extrusion",
        minzoom: 16,
        source: "city",
        "source-layer": "building",
        filter: ["all", ["!=", ["get", "hide_3d"], true], [">", height, 0]],
        paint: {
          "fill-extrusion-color": roofColour,
          "fill-extrusion-height": height,
          "fill-extrusion-base": height,
        },
      },
      {
        id: "traffic-corridors",
        type: "line",
        source: "traffic",
        paint: {
          "line-color": [
            "step",
            ["get", "congestion"],
            "#62d3b1",
            20,
            "#f3cc71",
            40,
            "#fa9569",
            60,
            "#ef6391",
          ],
          "line-width": 5,
          "line-dasharray": [2, 1],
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
