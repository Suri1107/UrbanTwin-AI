import type {
  ExpressionSpecification,
  FilterSpecification,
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
const major = ["motorway", "trunk", "primary", "secondary"];
const majorFilter: FilterSpecification = [
  "all",
  ["==", ["geometry-type"], "LineString"],
  ["in", ["get", "class"], ["literal", major]],
];
const streetFilter: FilterSpecification = [
  "all",
  ["==", ["geometry-type"], "LineString"],
  ["!", ["in", ["get", "class"], ["literal", [...major, "rail", "transit"]]]],
];
const roadLayout = { "line-cap": "round", "line-join": "round" } as const;

function roadWidth(edge: number): ExpressionSpecification {
  const width = (scale: number): ExpressionSpecification => [
    "match",
    ["get", "class"],
    ["motorway", "trunk"],
    scale * 1.35 + edge,
    "primary",
    scale + edge,
    "secondary",
    scale * 0.72 + edge,
    "tertiary",
    scale * 0.57 + edge,
    "minor",
    scale * 0.38 + edge,
    ["service", "busway"],
    scale * 0.26 + edge,
    scale * 0.14 + edge * 0.4,
  ];
  return [
    "interpolate",
    ["exponential", 1.4],
    ["zoom"],
    7,
    width(0.45),
    10,
    width(1.9),
    13,
    width(3.55),
    16,
    width(9),
    19,
    width(32),
  ];
}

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
      districts: {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: Object.entries({
            Bengaluru: [77.5901, 12.9768],
            ...neighbourhoods,
          })
            .filter(([name]) => name !== "City centre")
            .map(([name, coordinates], priority) => ({
              type: "Feature",
              geometry: { type: "Point", coordinates },
              properties: { name, priority },
            })),
        },
      },
      traffic: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: [
      {
        id: "ground",
        type: "background",
        paint: { "background-color": "#717e50" },
      },
      {
        id: "terrain",
        type: "background",
        paint: { "background-pattern": "terrain", "background-opacity": 0.95 },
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
            ["residential", "suburb", "neighbourhood", "quarter"],
            "#a49c7f",
            ["industrial", "railway", "garages"],
            "#928d80",
            ["hospital", "college", "university", "education", "school"],
            "#c4ac83",
            ["commercial", "retail"],
            "#b79973",
            ["cemetery", "recreation_ground", "playground", "pitch", "zoo"],
            "#66944b",
            ["military", "farmland"],
            "#7f8b52",
            "#aa9773",
          ],
          "fill-opacity": 0.64,
        },
      },
      {
        id: "parks",
        type: "fill",
        source: "city",
        "source-layer": "landcover",
        paint: {
          "fill-color": [
            "match",
            ["get", "class"],
            "wood",
            "#37532d",
            "grass",
            "#709445",
            "farmland",
            "#91904e",
            "wetland",
            "#4a8065",
            ["sand", "rock"],
            "#cbb586",
            "#6e8a47",
          ],
          "fill-opacity": 0.79,
        },
      },
      {
        id: "protected-greenery",
        type: "fill",
        source: "city",
        "source-layer": "park",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#396d3b", "fill-opacity": 0.55 },
      },
      {
        id: "tree-cover",
        type: "fill",
        source: "city",
        "source-layer": "landcover",
        filter: ["in", ["get", "class"], ["literal", ["grass", "wood"]]],
        paint: {
          "fill-pattern": "foliage",
          "fill-opacity": [
            "case",
            ["==", ["get", "class"], "wood"],
            0.9,
            ["==", ["get", "subclass"], "park"],
            0.61,
            0.18,
          ],
        },
      },
      {
        id: "reserve-canopy",
        type: "fill",
        source: "city",
        "source-layer": "park",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-pattern": "foliage", "fill-opacity": 0.68 },
      },
      {
        id: "waterways",
        type: "line",
        source: "city",
        "source-layer": "waterway",
        paint: {
          "line-color": "#518f9e",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9,
            0.7,
            14,
            1.5,
            18,
            4,
          ],
          "line-opacity": [
            "match",
            ["get", "class"],
            ["drain", "ditch"],
            0.54,
            1,
          ],
        },
      },
      {
        id: "shore",
        type: "line",
        source: "city",
        "source-layer": "water",
        paint: {
          "line-color": "#2b523d",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9,
            1.8,
            14,
            5,
            18,
            11,
          ],
          "line-blur": 2,
        },
      },
      {
        id: "lakes",
        type: "fill",
        source: "city",
        "source-layer": "water",
        paint: {
          "fill-color": [
            "match",
            ["get", "class"],
            "swimming_pool",
            "#70bec2",
            "pond",
            "#42899a",
            "#347f9e",
          ],
          "fill-outline-color": "#86c2ba",
        },
      },
      {
        id: "lake-light",
        type: "fill",
        source: "city",
        "source-layer": "water",
        minzoom: 11,
        paint: { "fill-pattern": "ripples", "fill-opacity": 0.85 },
      },
      {
        id: "rail",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        filter: ["==", ["get", "class"], "rail"],
        minzoom: 11,
        paint: {
          "line-color": "#443e31",
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.75, 17, 3],
          "line-dasharray": [3, 2],
        },
      },
      {
        id: "street-verges",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        minzoom: 12,
        filter: streetFilter,
        layout: roadLayout,
        paint: {
          "line-color": "#d8c8a9",
          "line-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            0.15,
            15,
            0.8,
          ],
          "line-width": roadWidth(1.25),
        },
      },
      {
        id: "roads",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        filter: streetFilter,
        layout: roadLayout,
        paint: {
          "line-color": [
            "match",
            ["get", "class"],
            ["path", "track"],
            "#cec49c",
            "minor",
            "#595b55",
            "#726f62",
          ],
          "line-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            0.4,
            14,
            0.83,
            16,
            1,
          ],
          "line-width": roadWidth(0),
        },
      },
      {
        id: "boulevard-verges",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        filter: majorFilter,
        layout: roadLayout,
        paint: {
          "line-color": [
            "match",
            ["get", "class"],
            ["motorway", "trunk"],
            "#f3d28a",
            "#e0d3b6",
          ],
          "line-width": roadWidth(1.65),
        },
      },
      {
        id: "boulevards",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        filter: majorFilter,
        layout: roadLayout,
        paint: { "line-color": "#474c4e", "line-width": roadWidth(0) },
      },
      {
        id: "lane-dividers",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        minzoom: 14,
        filter: majorFilter,
        layout: roadLayout,
        paint: {
          "line-color": "#f6dfa1",
          "line-opacity": 0.9,
          "line-dasharray": [5, 4],
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            14,
            0.45,
            18,
            1.45,
          ],
        },
      },
      {
        id: "building-shade",
        type: "fill",
        source: "city",
        "source-layer": "building",
        minzoom: 14,
        filter: ["all", ["!=", ["get", "hide_3d"], true], [">", height, 0]],
        paint: {
          "fill-color": "#19261c",
          "fill-opacity": 0.32,
          "fill-translate-anchor": "map",
          "fill-translate": [
            "interpolate",
            ["exponential", 2],
            ["zoom"],
            14,
            ["literal", [1, 1]],
            19,
            ["literal", [22, 18]],
          ],
        },
      },
      {
        id: "footprints",
        type: "fill",
        minzoom: 13,
        source: "city",
        "source-layer": "building",
        paint: { "fill-color": roofColour, "fill-outline-color": "#635948" },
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
        filter: ["==", ["geometry-type"], "LineString"],
        layout: {
          "symbol-placement": "line",
          "text-field": name,
          "text-font": ["Arial"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 13, 10, 17, 13],
          "symbol-spacing": 320,
          "text-padding": 5,
          "text-max-angle": 27,
          "symbol-sort-key": [
            "match",
            ["get", "class"],
            ["motorway", "trunk", "primary"],
            0,
            "secondary",
            1,
            2,
          ],
        },
        paint: {
          "text-color": "#fff7e1",
          "text-halo-color": "#35392f",
          "text-halo-width": 1.65,
        },
      },
      {
        id: "park-names",
        type: "symbol",
        source: "city",
        "source-layer": "park",
        minzoom: 11,
        filter: ["==", ["geometry-type"], "Point"],
        layout: {
          "text-field": name,
          "text-font": ["Arial"],
          "text-size": 12,
          "text-padding": 7,
          "text-max-width": 10,
        },
        paint: {
          "text-color": "#f6fccd",
          "text-halo-color": "#1a3b24",
          "text-halo-width": 1.75,
        },
      },
      {
        id: "lake-names",
        type: "symbol",
        source: "city",
        "source-layer": "water_name",
        minzoom: 12,
        layout: {
          "text-field": name,
          "text-font": ["Arial"],
          "text-size": 12,
          "text-padding": 9,
          "text-max-width": 10,
        },
        paint: {
          "text-color": "#e5fdff",
          "text-halo-color": "#124760",
          "text-halo-width": 1.75,
        },
      },
      {
        id: "place-names",
        type: "symbol",
        source: "city",
        "source-layer": "place",
        filter: [
          "step",
          ["zoom"],
          ["==", ["get", "class"], "town"],
          11,
          ["!=", ["get", "class"], "hamlet"],
          13,
          true,
        ],
        layout: {
          "text-field": name,
          "text-font": ["Arial"],
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            11,
            12,
            13,
            16,
            16,
          ],
          "text-padding": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9,
            16,
            12,
            9,
            15,
            5,
          ],
          "symbol-sort-key": [
            "+",
            [
              "match",
              ["get", "class"],
              "city",
              0,
              "suburb",
              30,
              "town",
              50,
              "quarter",
              70,
              "neighbourhood",
              90,
              120,
            ],
            ["to-number", ["get", "rank"], 10],
          ],
        },
        paint: {
          "text-color": "#fff4db",
          "text-halo-color": "#233226",
          "text-halo-width": 1.9,
        },
      },
      {
        id: "district-signs",
        type: "symbol",
        source: "districts",
        maxzoom: 11,
        layout: {
          "text-field": ["upcase", ["get", "name"]],
          "text-font": ["Arial"],
          "symbol-sort-key": ["get", "priority"],
          "text-size": ["case", ["==", ["get", "priority"], 0], 15, 11],
          "text-letter-spacing": 0.065,
          "text-max-width": 14,
          "text-padding": 5,
          "icon-image": [
            "case",
            ["==", ["get", "priority"], 0],
            "city-sign",
            "area-sign",
          ],
          "icon-text-fit": "both",
          "icon-text-fit-padding": [3, 7, 3, 7],
          "icon-padding": 4,
          "text-pitch-alignment": "viewport",
          "icon-pitch-alignment": "viewport",
        },
        paint: {
          "text-color": [
            "case",
            ["==", ["get", "priority"], 0],
            "#ffda82",
            "#fff7dc",
          ],
          "text-halo-color": [
            "case",
            ["==", ["get", "priority"], 0],
            "#ffda82",
            "#fff7dc",
          ],
          "text-halo-width": 0.22,
        },
      },
    ],
  };
}
