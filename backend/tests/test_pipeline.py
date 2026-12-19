import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime

import pytest
from db_fixture import isolated_database
from app.main import create_app
from app.pipeline.ingest import completed, ingest
from app.pipeline.provider import FEEDS, records, sample
from fastapi.testclient import TestClient
from sqlalchemy import text


def edited(download, edit):
    data = json.loads(download.body)
    edit(data)
    return replace(download, body=json.dumps(data).encode())


@pytest.mark.parametrize("name", ["weather", "air"])
def test_offline_samples_keep_exact_provider_bytes(name):
    download = sample(name)
    rows = list(records(FEEDS[name], download))
    assert len(rows) == 24
    assert all(row[1].date() == download.day and row[3] is None for row in rows)
    assert rows[0][1].tzinfo == UTC
    assert len({row[1] for row in rows}) == 24


def test_conversion_and_row_quarantine():
    def change(data):
        data["hourly_units"]["temperature_2m"] = "°F"
        data["hourly"]["time"] = [
            "2026-12-04T01:00+01:00",
            "invalid",
            "2026-12-04T02:00",
            "2026-12-04T03:00",
            "2026-12-04T04:00",
        ]
        data["hourly"]["temperature_2m"] = [68, 10, None, True, 1000]

    rows = list(records(FEEDS["weather"], edited(sample("weather"), change)))
    assert rows[0] == (0, datetime(2026, 12, 4, tzinfo=UTC), 20, None)
    assert [r[3] for r in rows[1:]] == [
        "invalid_hour",
        "missing_value",
        "invalid_number",
        "outside_range",
    ]


@pytest.mark.parametrize(
    "edit",
    [
        lambda p: p.update(longitude=200),
        lambda p: p.update(utc_offset_seconds=19800),
        lambda p: p["hourly_units"].update(pm2_5="ppm"),
        lambda p: p["hourly"].update(time=[]),
    ],
)
def test_structural_failures_reject_batch(edit):
    with pytest.raises(ValueError):
        list(records(FEEDS["air"], edited(sample("air"), edit)))


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Requires disposable PostGIS test database"
)
def test_pipeline_replay_lineage_quarantine_and_failure(monkeypatch):
    feed = FEEDS["weather"]
    original = sample("weather")

    # Omit one hour, retain one null, append an exact duplicate and a conflicting revision.
    def partial(p):
        times, values = p["hourly"]["time"], p["hourly"][feed.key]
        times.pop()
        values.pop()
        values[1] = None
        times.extend([times[0], times[0]])
        values.extend([values[0], values[0] + 1])

    first = edited(original, partial)
    with isolated_database(monkeypatch) as engine, TestClient(create_app()) as client:

        def run(download):
            return ingest(engine, feed, "test", lambda: download)

        first_run = run(first)
        audit = client.get(f"/api/v1/pipelines/runs/{first_run}").json()
        assert [
            audit["run"][k] for k in ("records_read", "records_written", "duplicates", "rejected")
        ] == [25, 22, 1, 2]
        assert [q["reason"] for q in audit["quarantine"]] == ["missing_value", "conflicting_value"]
        assert sum(c["failures"] for c in audit["checks"]) == 2
        assert not completed(engine, feed, original.day)
        with ThreadPoolExecutor(2) as pool:
            replays = list(pool.map(run, [original, original]))
        assert completed(engine, feed, original.day)
        writes = [
            client.get(f"/api/v1/pipelines/runs/{i}").json()["run"]["records_written"]
            for i in replays
        ]
        assert sorted(writes) == [0, 2]
        (row,) = client.get("/api/v1/pipelines/summaries").json()
        assert client.get("/api/v1/pipelines/summaries", params={"day":row["day"]}).json() == [row]
        assert client.get("/api/v1/pipelines/summaries?day=1999-01-01").json() == []
        assert row["hours"] == 24 and row["provenance"] == "modelled"
        detail = client.get(
            "/api/v1/pipelines/lineage", params={k: row[k] for k in ("source_id", "zone_id", "day")}
        ).json()
        totals = []
        for d in {h["download_id"] for h in detail}:
            payload = client.get(f"/api/v1/pipelines/downloads/{d}").content
            assert payload in (original.body, first.body)
            for hour in [h for h in detail if h["download_id"] == d]:
                assert hashlib.sha256(payload).hexdigest() == hour["sha256"]
                value = json.loads(payload)["hourly"][feed.key][hour["raw_index"]]
                assert value == hour["value"]
                totals.append(value)
        assert row["mean_value"] == pytest.approx(sum(totals) / len(totals))
        assert len({h["run_id"] for h in detail}) == 2
        malformed = replace(original, body=b"not a JSON download")
        with pytest.raises(ValueError):
            run(malformed)
        failed = client.get("/api/v1/pipelines/runs?limit=1").json()[0]
        assert failed["status"] == "failed" and failed["records_written"] == 0
        assert (
            client.get(f"/api/v1/pipelines/downloads/{failed['download_id']}").content
            == malformed.body
        )

        def invalid(p):
            p["hourly"][feed.key] = [None] * 24

        with pytest.raises(ValueError, match="all records quarantined"):
            run(edited(original, invalid))
        with pytest.raises(TimeoutError):
            ingest(engine, feed, "test", lambda: (_ for _ in ()).throw(TimeoutError()))
        failed = client.get("/api/v1/pipelines/runs?limit=1").json()[0]
        assert failed["download_id"] is None and failed["status"] == "failed"
        assert client.get("/api/v1/pipelines/summaries").json() == [row]
        with engine.connect() as db:
            assert db.scalar(text("SELECT count(*) FROM bronze.downloads")) == 4
            assert db.scalar(text("SELECT count(*) FROM bronze.quarantine")) == 26
            assert db.scalar(text("SELECT count(*) FROM silver.hourly_values")) == 24
            assert not db.scalar(
                text("SELECT has_table_privilege('urbantwin_reader','bronze.downloads','UPDATE')")
            )


def test_contract_drift():
    from app.pipeline.contract import inspect_schema

    feed = FEEDS["weather"]
    data = sample("weather")
    assert inspect_schema(feed, data) == []
    assert inspect_schema(FEEDS["air"], sample("air")) == []
    for change, expected in (
        (lambda d: d["hourly"].pop(feed.key), "Missing hourly.temperature_2m"),
        (lambda d: d["hourly"].update(extra=[]), "Added hourly.extra"),
        (lambda d: d["hourly_units"].update(temperature_2m="K"), "Changed unit"),
        (lambda d: d["hourly"][feed.key].__setitem__(2, "cold"), "Unexpected item type"),
    ):
        assert any(expected in s for s in inspect_schema(feed, edited(data, change)))


@pytest.mark.skipif(os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Needs PostGIS")
def test_owner_recovery(monkeypatch):
    from app.pipeline.recovery import work_once
    from sqlalchemy import create_engine
    from secrets import token_urlsafe

    feed = FEEDS["weather"]
    original = sample("weather")
    partial = edited(original, lambda d: d["hourly"][feed.key].__setitem__(4, None))
    url = "/api/v1/admin/recovery"
    headers = {"X-UrbanTwin-Request": "workspace"}
    creds = {"email": "recovery@example.invalid", "password": token_urlsafe(18)}
    with isolated_database(monkeypatch) as db, TestClient(create_app(), headers=headers) as owner:
        run = ingest(db, feed, "test", lambda: partial)
        detail = "/api/v1/admin/reconcile/" + str(run)
        retry = f"{url}/{run}/"
        assert owner.get(url).status_code == 401
        assert owner.post("/api/v1/auth/signup", json={**creds,"display_name":"Analyst"}).status_code == 201
        assert owner.get(detail).status_code == 403
        assert owner.post(retry + "replay").status_code == 403
        with db.begin() as c:
            c.execute(text("INSERT INTO accounts.owner(user_id) SELECT id FROM urban.users WHERE email=:email"), creds)
            worker_role = c.scalar(text("SELECT EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_environment')"))
        assert owner.post("/api/v1/auth/signin?admin=true", json=creds).json()["admin"]
        worker = create_engine(db.url,connect_args={"options":"-c role=urbantwin_environment"}) if worker_role else db
        try:
            assert owner.get(detail).json()["missing"] == [4]
            assert owner.post(retry + "replay").status_code == 202
            assert owner.post(retry + "replay").status_code == 409
            assert work_once(worker)
            job = owner.get(url).json()[0]
            assert job["state"] == "open" and job["attempts"] == 1, job
            assert job["reasons"] == [{"reason":"missing_value","total":1}]
            assert owner.post(retry+"fetch").status_code == 202
            assert work_once(worker, lambda f,d:original)
            assert not work_once(worker)
            job = owner.get(url).json()[0]
            assert job["state"] == "resolved" and job["attempts"] == 2, job
            fixed = "/api/v1/admin/reconcile/" + str(job["last_run"])
            report = owner.get(fixed).json()
            assert report["issues"] == [] and report["duplicates"] == 23, report
            with db.begin() as c:
                assert c.scalar(text("SELECT count(*) FROM silver.hourly_values")) == 24
                assert c.scalar(text("SELECT count(*) FROM bronze.downloads")) == 2
                c.execute(text("UPDATE urban.weather_observations SET temperature_c=temperature_c+2 WHERE raw_index=4"))
            assert owner.get(fixed).json()["mismatches"] == [4]
            with pytest.raises(TimeoutError):
                ingest(db, feed, "fetch", lambda: (_ for _ in ()).throw(TimeoutError()), requested_day=original.day)
            failed = owner.get(url).json()[0]
            assert failed["download_id"] is None
            assert owner.post(f"{url}/{failed['run_id']}/replay").status_code == 409
            assert owner.post(f"{url}/{failed['run_id']}/fetch").status_code == 202
            assert work_once(worker, lambda f,d:original)
            assert len(owner.get(url).json()) == 2
        finally:
            if worker is not db:
                worker.dispose()
