import { ArrowUpRight } from "lucide-react";
export type Zone = {
  id: string;
  name: string;
  provenance: string;
  road_count: number;
  road_length_m: number;
};

export function StreetMap() {
  return (
    <section id="street-map" aria-labelledby="street-map-title">
      <div className="section-head">
        <h2 id="street-map-title">Bengaluru street map</h2>
        <a
          className="api"
          href="https://www.openstreetmap.org/#map=10/12.986/77.620"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open larger map <ArrowUpRight size={15} />
        </a>
      </div>
      <iframe
        className="street-map-frame"
        title="Interactive OpenStreetMap of Bengaluru"
        src="https://www.openstreetmap.org/export/embed.html?bbox=77.34,12.73,77.90,13.24&layer=mapnik"
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <p className="provenance">
        <a href="/workspace?view=map">Explore the 3D city map</a> · Online
        street map ·{" "}
        <a href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors
        </a>
      </p>
    </section>
  );
}

export function StudyNetwork({ zones }: { zones: Zone[] }) {
  return (
    <section aria-labelledby="network-title">
      <div className="section-head">
        <div>
          <div className="eyebrow">POSTGIS</div>
          <h2 id="network-title">Study network</h2>
        </div>
      </div>
      <p className="provenance">
        Road lengths are clipped to each cell. A crossing road counts in both
        cells.
      </p>
      <div className="cards">
        {zones.map((zone) => (
          <article className="card" style={{ padding: "18px" }} key={zone.id}>
            <span className="provider">{zone.provenance} geometry</span>
            <h3>{zone.name}</h3>
            <span className="provenance">
              {zone.road_count} road segments ·{" "}
              {(zone.road_length_m / 1000).toFixed(2)} km
            </span>
          </article>
        ))}
      </div>
      {zones.length === 0 && <p>No study cells have been loaded.</p>}
    </section>
  );
}
