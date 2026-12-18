import { useEffect, useRef, useState } from "react";
import {
  Map as VectorMap,
  NavigationControl,
  Marker,
  ScaleControl,
  type GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { installFacadeImages } from "./buildingMaterials";
import { installLandscape } from "./landscape";
import { CityLayers } from "./CityLayers";
import { prepareBuildingTile, releaseBuildingWorker } from "./buildingTiles";
import { NeighbourhoodWeather } from "./NeighbourhoodWeather";
import type { SensorFrame } from "./SensorPanel";
import {
  cityBounds,
  cityMapStyle,
  neighbourhoods,
  type TileSource,
} from "./cityMapStyle";
import type { ComponentType } from "react";

function overview(map: VectorMap) {
  map.fitBounds(cityBounds, { padding: 22, pitch: 0, bearing: 0, duration: 0 });
}

export default function BengaluruMap({
  openStudy,
  transit: Transit,
  mapOnly = false,
}: {
  mapOnly?: boolean;
  openStudy?: () => void;
  transit?: ComponentType<{ map: VectorMap | null }>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<VectorMap | null>(null);
  const weatherMarker = useRef<Marker | null>(null);
  const [weatherPoint, setWeatherPoint] = useState<[number, number] | null>(
    null,
  );
  const [attempt, retry] = useState(0),
    [area, setArea] = useState(""),
    [pitched, setPitched] = useState(false);
  const [status, setStatus] = useState("Loading city map…"),
    [problem, setProblem] = useState(""),
    [edition, setEdition] = useState("");
  const [ready, setReady] = useState(false),
    [sensors, setSensors] = useState(
      !Transit && new URLSearchParams(location.search).has("sensor"),
    ),
    [sensorNote, setSensorNote] = useState(""),
    [traffic, setTraffic] = useState(false),
    [trafficNote, setTrafficNote] = useState("");
  const [selection, select] = useState<{
    name: string;
    kind: string;
    detail: string;
    link?: string;
  } | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const controller = new AbortController();
    let instance: VectorMap | undefined, resize: ResizeObserver | undefined;
    async function start() {
      try {
        const res = await fetch("/api/v1/city/tiles/source", {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Could not load the city map source.");
        const source: TileSource = await res.json();
        if (controller.signal.aborted) return;
        setEdition(
          source.mode === "local"
            ? "Local map · " +
                source
                  .revision!.slice(0, 8)
                  .replace(/^(....)(..)(..)$/, "$1-$2-$3")
            : "Online map · OpenFreeMap",
        );
        const m = new VectorMap({
          container: host.current!,
          style: cityMapStyle(source),
          transformRequest: prepareBuildingTile,
          bounds: cityBounds,
          fitBoundsOptions: { padding: 22 },
          minZoom: 7,
          maxZoom: 19,
          maxPitch: 70,
          renderWorldCopies: false,
          attributionControl: false,
          maxBounds: [77.03, 12.48, 78.2, 13.52],
          canvasContextAttributes: { antialias: true },
        });
        instance = m;
        m.once("style.load", () => {
          installLandscape(m);
          // The overview has no facade layers. Prepare the images on the first
          // approach to street level, before the first textured frame.
          const prepareWindows = () => {
            if (m.getZoom() < 15) return;
            m.off("zoom", prepareWindows);
            installFacadeImages(m);
          };
          m.on("zoom", prepareWindows);
          prepareWindows();
          setReady(true);
        });
        map.current = m;
        resize = new ResizeObserver(() => m.resize());
        resize.observe(host.current!);
        m.addControl(
          new NavigationControl({ visualizePitch: true }),
          "top-right",
        );
        m.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
        let hadError = false;
        m.on("error", () => {
          hadError = true;
          setProblem("Some map detail could not load. Retry to reconnect.");
          setStatus("");
        });
        m.on("idle", () => {
          setStatus("");
          if (
            hadError &&
            m.queryRenderedFeatures({ layers: ["roads", "boulevards"] }).length
          ) {
            hadError = false;
            setProblem("");
          }
        });
        m.on("pitchend", () => setPitched(m.getPitch() > 1));
        m.on("dragstart", () => setArea(""));
        m.on("click", (e) => {
          if (Transit) return;
          const { lng, lat } = e.lngLat;
          if (
            lng >= cityBounds[0] &&
            lng <= cityBounds[2] &&
            lat >= cityBounds[1] &&
            lat <= cityBounds[3]
          ) {
            setWeatherPoint([+lng.toFixed(5), +lat.toFixed(5)]);
            weatherMarker.current?.remove();
            const element = document.createElement("span");
            element.className = "weather-point-marker";
            element.setAttribute("aria-hidden", "true");
            weatherMarker.current = new Marker({ element, color: "#a33f5d" })
              .setLngLat([lng, lat])
              .addTo(m);
          } else {
            setWeatherPoint(null);
            weatherMarker.current?.remove();
            weatherMarker.current = null;
          }
          const hits = m.queryRenderedFeatures(
            [
              [e.point.x - 3, e.point.y - 3],
              [e.point.x + 3, e.point.y + 3],
            ],
            {
              layers: [
                "traffic-corridors",
                "building-roofs",
                "building-windows",
                "buildings-3d",
                "footprints",
                "road-names",
                "roads",
                "boulevards",
                "place-names",
                "district-signs",
                "lake-names",
                "park-names",
              ],
            },
          );
          const feature =
            hits.find((f) => f.layer.id === "traffic-corridors") ||
            hits.find((f) =>
              ["district-signs", "lake-names", "park-names"].includes(
                f.layer.id,
              ),
            ) ||
            hits.find((f) => f.sourceLayer === "building") ||
            hits.find((f) => f.sourceLayer === "transportation_name") ||
            hits[0];
          if (!feature) {
            select(null);
            return;
          }
          const p = feature.properties,
            building = feature.sourceLayer === "building";
          if (feature.layer.id === "traffic-corridors") {
            select({
              name: p.name,
              kind: "Synthetic corridor",
              detail:
                p.day +
                " · 18:00 IST · " +
                p.speed +
                " km/h · " +
                p.congestion +
                "% speed loss",
              link:
                "/workspace?" +
                new URLSearchParams({
                  view: "traffic",
                  road: p.id,
                  hour: "18",
                }),
            });
            return;
          }
          const name =
            p["name:en"] ||
            p.name ||
            p["name:latin"] ||
            (building
              ? "Building footprint"
              : p.class?.replaceAll("_", " ") || "Map feature");
          const height = Number(p.render_height);
          select({
            name,
            kind: building
              ? "Building"
              : feature.sourceLayer === "water_name"
                ? "Lake"
                : feature.sourceLayer === "park"
                  ? "Park"
                  : feature.sourceLayer === "place" ||
                      feature.source === "districts"
                    ? "Place"
                    : "Road or path",
            detail:
              building && height > 0
                ? "Map display height " +
                  height +
                  " m · estimated cartographic height"
                : e.lngLat.lat.toFixed(5) +
                  "° N, " +
                  e.lngLat.lng.toFixed(5) +
                  "° E",
          });
        });
      } catch (err) {
        if (!controller.signal.aborted) {
          setStatus("");
          setProblem(
            err instanceof Error && err.message.includes("source")
              ? err.message
              : "The city map could not start. Check that your browser supports WebGL.",
          );
        }
      }
    }
    void start();
    return () => {
      controller.abort();
      resize?.disconnect();
      weatherMarker.current?.remove();
      weatherMarker.current = null;
      instance?.remove();
      releaseBuildingWorker();
      map.current = null;
    };
  }, [attempt, Transit]);
  useEffect(() => {
    // Reserve the space for stations, corridors or sensor markers when active.
    if (ready)
      map.current?.setLayoutProperty(
        "district-signs",
        "visibility",
        Transit || traffic || sensors ? "none" : "visible",
      );
  }, [ready, Transit, traffic, sensors]);
  useEffect(() => {
    const source = ready
      ? map.current?.getSource<GeoJSONSource>("traffic")
      : null;
    if (!source) return;
    if (!traffic) {
      source.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    const controller = new AbortController();
    fetch("/api/v1/traffic/snapshot", { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data = await r.json();
        if (controller.signal.aborted) return;
        source.setData(data);
        const date = data.features[0]?.properties.day;
        setTrafficNote(
          date
            ? date +
                " · 18:00 IST · dashed lines show synthetic corridor speed loss"
            : "No generated traffic available.",
        );
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setTrafficNote("Traffic unavailable. Toggle the layer to retry.");
      });
    return () => controller.abort();
  }, [traffic, ready]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !sensors || !m) return;
    const controller = new AbortController();
    const markers: Marker[] = [];
    fetch("/api/v1/sensors", { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: SensorFrame = await r.json();
        if (controller.signal.aborted) return;
        const target = data.devices.find(
          (d) => d.id === new URLSearchParams(location.search).get("sensor"),
        );
        for (const device of data.devices) {
          const link = document.createElement("a");
          link.className = "sensor-marker";
          link.setAttribute("role", "link");
          link.href =
            "/workspace?view=sensors&sensor=" + encodeURIComponent(device.id);
          link.setAttribute("aria-label", "Inspect " + device.label);
          link.title = device.label + " · " + device.kind;
          markers.push(
            new Marker({ element: link })
              .setLngLat([device.lon, device.lat])
              .addTo(m),
          );
        }
        if (target)
          m.jumpTo({ center: [target.lon, target.lat], zoom: 16, pitch: 0 });
        else if (data.devices.length)
          m.fitBounds(
            [
              [
                Math.min(...data.devices.map((d) => d.lon)),
                Math.min(...data.devices.map((d) => d.lat)),
              ],
              [
                Math.max(...data.devices.map((d) => d.lon)),
                Math.max(...data.devices.map((d) => d.lat)),
              ],
            ],
            { padding: 45, duration: 0 },
          );
        setSensorNote(
          data.devices.length +
            " synthetic locations · select a marker for readings",
        );
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setSensorNote("Sensors unavailable. Toggle the layer to retry.");
      });
    return () => {
      controller.abort();
      markers.forEach((marker) => marker.remove());
    };
  }, [sensors, ready]);
  function navigate(value: string) {
    weatherMarker.current?.remove();
    weatherMarker.current = null;
    setWeatherPoint(null);
    setArea(value);
    select(null);
    const m = map.current;
    if (!m || !ready) return;
    setStatus(value ? "Loading neighbourhood…" : "Loading city map…");
    if (value)
      m.jumpTo({
        center: neighbourhoods[value],
        zoom: 17.2,
        pitch: 60,
        bearing: -12,
      });
    else overview(m);
  }
  function showBuildings() {
    const m = map.current;
    if (!m) return;
    if (m.getZoom() < 14) {
      if (!weatherPoint && m.getZoom() < 11) {
        navigate("City centre");
        return;
      }
      setStatus("Loading neighbourhood…");
      m.jumpTo({
        center: weatherPoint ?? m.getCenter(),
        zoom: 17.2,
        pitch: 60,
        bearing: -12,
      });
    } else m.jumpTo({ pitch: 52 });
  }
  return (
    <section
      className="geo-twin citywide"
      aria-label={Transit ? "Bengaluru Metro map" : "Citywide Bengaluru map"}
    >
      {!mapOnly && (
        <div className="geo-title">
          <div>
            <h2>{Transit ? "Bengaluru rail network" : "Bengaluru"}</h2>
            <p className="geo-counts">{edition || "City map"}</p>
          </div>
          <div role="group" aria-label="City perspective">
            {Transit && (
              <button disabled={!ready} onClick={() => navigate("")}>
                Fit entire city
              </button>
            )}
            <button
              aria-pressed={!pitched}
              disabled={!ready}
              onClick={() => map.current?.jumpTo({ pitch: 0, bearing: 0 })}
            >
              2D
            </button>
            <button
              aria-pressed={pitched}
              disabled={!ready}
              onClick={showBuildings}
            >
              3D
            </button>
          </div>
        </div>
      )}
      {!Transit && <CityLayers map={ready ? map.current : null} />}
      {Transit ? (
        <Transit map={ready ? map.current : null} />
      ) : (
        <div className="city-destinations">
          <label>
            Go to neighbourhood{" "}
            <select
              disabled={!ready && !problem}
              value={area}
              onChange={(e) => navigate(e.target.value)}
            >
              <option value="">All Bengaluru</option>
              {Object.keys(neighbourhoods)
                .sort()
                .map((n) => (
                  <option key={n}>{n}</option>
                ))}
            </select>
          </label>
          <button disabled={!ready && !problem} onClick={() => navigate("")}>
            Fit entire city
          </button>
          <label>
            <input
              type="checkbox"
              disabled={!ready}
              checked={traffic}
              onChange={(e) => {
                setTraffic(e.target.checked);
                setTrafficNote("Loading traffic…");
                select(null);
              }}
            />{" "}
            Synthetic traffic
          </label>
          {traffic && <small role="status">{trafficNote}</small>}
          <label>
            <input
              type="checkbox"
              checked={sensors}
              disabled={!ready}
              onChange={(e) => {
                setSensors(e.target.checked);
                setSensorNote("Loading sensor locations…");
              }}
            />{" "}
            Virtual sensors
          </label>
          {sensors && <small role="status">{sensorNote}</small>}
        </div>
      )}
      <div className="city-stage">
        <div
          ref={host}
          className="city-canvas"
          aria-label="Pan and zoom the Bengaluru map"
        />
        {status && (
          <div className="city-notice" role="status">
            {status}
          </div>
        )}
        {problem && (
          <div className="city-notice" role="alert">
            {problem}{" "}
            <button
              onClick={() => {
                setProblem("");
                setStatus("Loading city map…");
                select(null);
                setArea("");
                setWeatherPoint(null);
                setPitched(false);
                retry((n) => n + 1);
                setReady(false);
                setTraffic(false);
              }}
            >
              Retry
            </button>{" "}
            {openStudy && <button onClick={openStudy}>Open study map</button>}
          </div>
        )}
      </div>
      {!Transit && (
        <>
          <div className="city-inspector" aria-live="polite">
            {selection ? (
              <>
                <strong>{selection.name}</strong>
                <span>
                  {selection.kind} · {selection.detail}
                </span>
                {selection.link && (
                  <a href={selection.link}>Explore traffic history ↗</a>
                )}
              </>
            ) : (
              <span>
                Zoom into a neighbourhood, then select a road or building to
                inspect it.
              </span>
            )}
          </div>
          <p>
            <a
              href={
                "/workspace?view=traffic" +
                (weatherPoint || area
                  ? "#from=" + (weatherPoint ?? neighbourhoods[area]).join(",")
                  : "")
              }
            >
              {weatherPoint
                ? "Plan a drive from this point"
                : area
                  ? "Plan a drive from " + area
                  : "Plan a drive across Bengaluru"}{" "}
              ↗
            </a>
          </p>
          <NeighbourhoodWeather
            key={weatherPoint?.join() ?? area}
            area={weatherPoint ? "Selected map point" : area || "City centre"}
            point={weatherPoint ?? undefined}
          />
          <small>
            Click a point inside the Bengaluru map to check its weather.
          </small>
        </>
      )}
      <p className="geo-credit">
        <a href="https://openfreemap.org/">OpenFreeMap</a> ·{" "}
        <a href="https://openmaptiles.org/">OpenMapTiles</a> ·{" "}
        <a href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors · ODbL
        </a>
      </p>
    </section>
  );
}
