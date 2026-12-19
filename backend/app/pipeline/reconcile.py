"""Owner-only, read-only comparisons against a single committed snapshot."""
from math import isclose

from fastapi import HTTPException
from .contract import inspect_schema
from .provider import records
from .recovery import BY_SOURCE, archived


def reconcile(query, run):
    results = query("""
        SELECT r.*,b.body,b.request_url,b.fetched_at,b.sha256,
          (SELECT count(*) FROM silver.hourly_values WHERE run_id=r.id) AS stored,
          (SELECT coalesce(jsonb_agg(raw_index),'[]') FROM bronze.quarantine WHERE run_id=r.id) AS blocked,
          (SELECT coalesce(jsonb_agg(jsonb_build_array(extract(hour FROM observed_at AT TIME ZONE 'UTC'),
                value,run_id,raw_index)),'[]') FROM silver.hourly_values
            WHERE source_id=r.source_id AND zone_id='demo-west'
              AND (observed_at AT TIME ZONE 'UTC')::date=r.requested_day) AS silver,
          (SELECT jsonb_build_object('mean',mean_value,'total',total,'hours',hours) FROM gold.daily_means
            WHERE source_id=r.source_id AND zone_id='demo-west' AND day=r.requested_day) AS gold
        FROM urban.pipeline_runs r LEFT JOIN bronze.downloads b ON b.id=r.download_id
        WHERE r.id=:id
    """, {"id": run})
    if not results:
        raise HTTPException(404, "Unknown run")
    row = results[0]
    feed = BY_SOURCE.get(row["source_id"])
    problems = []
    drift = row["drift"]
    raw = None
    if feed is None or row["body"] is None:
        problems.append("No registered Bronze response to compare")
    else:
        try:
            download = archived(row)
            if drift is None:
                drift = inspect_schema(feed, download)
            raw = list(records(feed, download))
        except (TypeError, ValueError, OverflowError, RecursionError):
            problems.append("Bronze checksum or provider contract failed")
    blocked = set(row["blocked"])
    silver = {hour: (value, owner, index) for hour, value, owner, index in row["silver"]}
    gold = row["gold"]
    if row["status"] != "succeeded":
        problems.append("Run " + row["status"])
    if row["records_read"] != row["records_written"] + row["duplicates"] + row["rejected"]:
        problems.append("Read count differs from written + duplicates + rejected")
    if row["stored"] != row["records_written"] or len(blocked) != row["rejected"]:
        problems.append("Saved rows or quarantine counts differ from the run")
    mismatches = []
    if raw is not None:
        if len(raw) != row["records_read"]:
            problems.append("Bronze row count differs from read count")
        for index, at, value, reason in raw:
            if index in blocked:
                continue
            found = silver.get(at.hour) if at else None
            if (reason or not found or found[0] is None or not isclose(value, found[0], rel_tol=0.000005)):
                mismatches.append(index)
        if mismatches:
            problems.append("Accepted Bronze rows do not match Silver")
        if any(owner == run and (i is None or i >= len(raw) or i in blocked
                or raw[i][1] is None or raw[i][1].hour != h) for h, (_, owner, i) in silver.items()):
            problems.append("Incorrect Silver row lineage")
    missing = sorted(set(range(24)) - silver.keys())
    if missing:
        problems.append("Incomplete UTC day")
    if blocked:
        problems.append("Quarantined rows require review")
    total = sum(v for v, _, _ in silver.values() if v is not None)
    if not gold or not silver or gold["hours"] != len(silver) or any(
        gold[k] is None or not isclose(gold[k], expected, abs_tol=1e-6)
        for k, expected in (("total",total), ("mean",total/len(silver)))
    ):
        problems.append("Gold summary missing or inconsistent with Silver")
    return {
        "run": run, "day": row["requested_day"], "source": row["source_id"],
        "bronze": len(raw) if raw is not None else None, "read": row["records_read"],
        "written": row["records_written"], "duplicates": row["duplicates"],
        "rejected": row["rejected"], "stored": row["stored"], "hours": len(silver),
        "missing": missing, "mismatches": mismatches[:24], "gold": gold,
        "drift": drift, "issues": problems, "mean": total / len(silver) if silver else None,
    }
