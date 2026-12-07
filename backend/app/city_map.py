"""Read-only, bounded GeoJSON for the Bengaluru study twin."""

from datetime import date
from typing import Literal
from app.pipeline.provider import LAT, LON
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel


class MapFeature(BaseModel):
    type: Literal["Feature"] = "Feature"
    id: str
    geometry: dict
    properties: dict


class MapReading(BaseModel):
    source_id: str
    metric: str
    unit: str
    day: date
    hours: int
    mean_value: float
    provenance: str
    coordinates: tuple[float, float]


class MapCollection(BaseModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[MapFeature]
    readings: list[MapReading]
    attribution: list[str]


def routes(query):
    router = APIRouter(prefix="/api/v1/city", tags=["spatial"])

    @router.get("/map", response_model=MapCollection)
    def city_map(zone: str | None = None):
        """Study area or a single cell. Distances and areas describe clipped geometry."""
        if zone is not None and not query(
            "SELECT id FROM citymap.study WHERE kind='zone' AND id=:zone",
            {"zone": zone},
        ):
            raise HTTPException(404, "Unknown study cell.")
        rows = query(
            """
            WITH bounds AS (
              SELECT ST_Union(geom) AS geom FROM citymap.study
              WHERE kind='zone' AND (CAST(:zone AS text) IS NULL OR id=:zone)
            ), features AS (
              SELECT 'osm-'||kind||'-'||osm_id AS id,kind,
                coalesce(nullif(name,''),initcap(replace(class,'_',' '))||' · '||osm_id) AS name,
                class,'OpenStreetMap' AS source,geom,
                jsonb_build_object('osm_id',osm_id,'version',version,'edited_at',edited_at,
                       'height_m',height_m,'height_basis',height_basis,'sha256',sha256,'imported_at',imported_at) AS extra
              FROM citymap.features JOIN citymap.snapshot USING(sha256)
              UNION ALL
              SELECT CASE WHEN s.kind=\'road\' THEN \'fixture-road-\'||s.id ELSE s.id END,s.kind,s.name,'study','Synthetic study fixture',s.geom,
                jsonb_build_object('dataset_id','blr-demo-v1')
              FROM citymap.study s WHERE s.kind='zone' OR NOT EXISTS(SELECT 1 FROM citymap.features)
            )
            SELECT id,ST_AsGeoJSON(g,6)::jsonb AS geometry,
              extra || jsonb_build_object('kind',kind,'name',name,'class',class,'source',source,
                'length_m',CASE WHEN kind='road' THEN round(ST_Length(g::geography)::numeric,1) END,
                'area_m2',CASE WHEN kind!='road' THEN round(ST_Area(g::geography)::numeric,1) END) AS properties
            FROM features f CROSS JOIN bounds b CROSS JOIN LATERAL (
                SELECT CASE WHEN CAST(:zone AS text) IS NULL THEN f.geom
                  ELSE ST_CollectionExtract(ST_Intersection(f.geom,b.geom),CASE WHEN kind='road' THEN 2 ELSE 3 END) END AS g
            ) clipped WHERE f.geom && b.geom AND NOT ST_IsEmpty(g)
            ORDER BY kind,id
        """,
            {"zone": zone},
        )
        readings = (
            query("""
            SELECT DISTINCT ON(source_id) source_id,metric,unit,day,hours,mean_value,provenance
            FROM gold.daily_means WHERE zone_id='demo-west'
            ORDER BY source_id,day DESC
        """)
            if zone in (None, "demo-west")
            else []
        )
        attribution = ["Synthetic study cells · blr-demo-v1"]
        if any(row["properties"].get("osm_id") for row in rows):
            attribution.append(
                "© OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright"
            )
        return MapCollection(
            attribution=attribution,
            features=[MapFeature(**row) for row in rows],
            readings=[MapReading(**r, coordinates=(LON, LAT)) for r in readings],
        )

    return router
