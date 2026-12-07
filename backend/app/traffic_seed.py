"""Generate the v1 Bengaluru traffic scenario inside the seed transaction."""

from sqlalchemy import text

SOURCE = "blr-traffic-v1"
NETWORK = "blr-corridors-v1"
NODES = {
    "Central": (77.594, 12.977),
    "Hebbal": (77.592, 13.039),
    "Yelahanka": (77.596, 13.10),
    "Indiranagar": (77.641, 12.979),
    "Whitefield": (77.749, 12.97),
    "Koramangala": (77.624, 12.936),
    "Electronic City": (77.664, 12.844),
    "Vijayanagar": (77.534, 12.968),
    "Kengeri": (77.484, 12.913),
}
# From, to, sector, assumed free-flow km/h, vehicles/hour capacity, demand multiplier.
LINKS = [
    ("Central", "Hebbal", "North", 40, 1000, 1.16),
    ("Hebbal", "Yelahanka", "North", 50, 1400, 0.97),
    ("Central", "Indiranagar", "East", 35, 850, 1.06),
    ("Indiranagar", "Whitefield", "East", 45, 1200, 1.25),
    ("Central", "Koramangala", "South", 35, 900, 1.12),
    ("Koramangala", "Electronic City", "South", 50, 1500, 1.20),
    ("Central", "Vijayanagar", "West", 40, 950, 1.02),
    ("Vijayanagar", "Kengeri", "West", 45, 1000, 0.91),
    ("Hebbal", "Indiranagar", "North", 45, 1050, 1.03),
    ("Indiranagar", "Koramangala", "East", 35, 800, 1.14),
    ("Koramangala", "Vijayanagar", "South", 40, 1000, 1.09),
    ("Vijayanagar", "Hebbal", "West", 45, 1050, 0.98),
]


def node_id(name):
    return "corridor-" + name.lower().replace(" ", "-")


def seed_traffic(db):
    db.execute(
        text("""INSERT INTO urban.spatial_datasets(id,label,origin,source_id,version)
        VALUES (:dataset,'Bengaluru schematic corridors','synthetic',:src,'1') ON CONFLICT DO NOTHING"""),
        {"dataset": NETWORK, "src": SOURCE},
    )
    db.execute(
        text("""INSERT INTO traffic.scenarios VALUES (:src,:dataset,'commute-v1',707,'Asia/Kolkata','2026-11-09','2026-12-06')
        ON CONFLICT DO NOTHING"""),
        {"src": SOURCE, "dataset": NETWORK},
    )
    db.execute(
        text("""INSERT INTO urban.road_nodes(id,dataset_id,geom)
        VALUES (:id,:dataset,ST_SetSRID(ST_MakePoint(:x,:y),4326)) ON CONFLICT DO NOTHING"""),
        [
            {"id": node_id(n), "dataset": NETWORK, "x": x, "y": y}
            for n, (x, y) in NODES.items()
        ],
    )
    roads = [
        {
            "id": node_id(a) + "--" + node_id(b).removeprefix("corridor-"),
            "name": a + " → " + b,
            "a": node_id(a),
            "b": node_id(b),
            "sector": sector,
            "speed": speed,
            "cap": cap,
            "factor": factor,
            "dataset": NETWORK,
        }
        for a, b, sector, speed, cap, factor in LINKS
    ]
    db.execute(
        text("""INSERT INTO urban.road_segments(id,dataset_id,name,from_node,to_node,geom,free_speed_kmh,capacity_vehicles_hour)
        SELECT :id,:dataset,:name,a.id,b.id,ST_MakeLine(a.geom,b.geom),:speed,:cap
        FROM urban.road_nodes a,urban.road_nodes b WHERE a.id=:a AND b.id=:b ON CONFLICT DO NOTHING"""),
        roads,
    )
    db.execute(
        text(
            """INSERT INTO traffic.corridors VALUES (:id,:sector,:factor) ON CONFLICT DO NOTHING"""
        ),
        roads,
    )
    db.execute(
        text("""
        WITH ticks AS (
            SELECT s.id,s.seed,s.timezone,t,extract(hour FROM t)::int AS h,
            extract(isodow FROM t)::int AS weekday FROM traffic.scenarios s
            CROSS JOIN LATERAL generate_series(s.first_day::timestamp,s.last_day::timestamp + interval '23 hours',interval '1 hour') t
            WHERE s.id=:src
        ), demand AS (
            SELECT t.id,r.id AS road,t.t AT TIME ZONE t.timezone AS instant,r.free_speed_kmh AS free,
            r.capacity_vehicles_hour AS capacity,round(r.capacity_vehicles_hour*c.demand_factor *
            (0.14 + 0.23*exp(-power((h-13.0)/5,2)) +
              (CASE WHEN weekday<6 THEN 1 ELSE 0.60 END) *
              (0.87*exp(-power((h-9.0)/2.0,2))+1.02*exp(-power((h-18.0)/2.4,2)))) *
            (0.92 + get_byte(decode(md5(concat_ws('|',seed,r.id,to_char(t,'YYYYMMDDHH24'))),'hex'),0)*0.16/255)) AS volume
            FROM ticks t JOIN urban.road_segments r ON r.dataset_id=:dataset JOIN traffic.corridors c ON c.road_id=r.id
        ) INSERT INTO urban.traffic_observations(source_id,road_id,observed_at,origin,volume_vehicles_hour,speed_kmh)
        SELECT id,road,instant,'synthetic',volume,round(free::numeric/(1+0.55*power(volume/capacity,4)),1)
        FROM demand d WHERE NOT EXISTS (SELECT 1 FROM urban.traffic_observations old
            WHERE old.source_id=d.id AND old.road_id=d.road AND old.observed_at=d.instant)
        ON CONFLICT (road_id,observed_at,source_id) DO NOTHING
    """),
        {"src": SOURCE, "dataset": NETWORK},
    )
    db.execute(
        text("""UPDATE urban.data_sources SET ingestion_status='generated',last_ingested_at=(
        SELECT max(ingested_at) FROM urban.traffic_observations WHERE source_id=:src) WHERE id=:src"""),
        {"src": SOURCE},
    )
