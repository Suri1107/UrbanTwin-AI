"""Exercise the workspace across two actual API processes using a disposable PostGIS database."""

import json
import os
import secrets
import socket
import subprocess
from contextlib import contextmanager
from http.client import HTTPConnection
from http.cookies import SimpleCookie
from multiprocessing import get_context
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Thread
from time import monotonic, sleep

import psycopg
import pytest
import uvicorn
from app.accounts import COOKIE
from db_fixture import isolated_database
from psycopg import sql
from sqlalchemy import URL


def serve(listener, stop):
    server = uvicorn.Server(
        uvicorn.Config("app.main:app", log_level="error", access_log=False)
    )

    def wait_for_stop():
        stop.wait()
        server.should_exit = True

    Thread(target=wait_for_stop, daemon=True).start()
    server.run(sockets=[listener])


@contextmanager
def api_process():
    ctx = get_context("spawn")
    stop = ctx.Event()
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        address = listener.getsockname()
        process = ctx.Process(target=serve, args=(listener, stop))
        process.start()
    try:
        deadline = monotonic() + 20
        while process.is_alive() and monotonic() < deadline:
            try:
                request(address, "health")
                break
            except OSError:
                sleep(0.1)
        else:
            pytest.fail("Test API did not start")
        yield address
    finally:
        stop.set()
        process.join(10)
        if process.is_alive():
            process.terminate()
            process.join(5)
        assert process.exitcode == 0


def request(address, path, token=None, body=None, method=None, status=200):
    conn = HTTPConnection(*address, timeout=10)
    headers = {"Content-Type": "application/json", "X-UrbanTwin-Request": "workspace"}
    if token:
        headers["Cookie"] = COOKIE + "=" + token
    try:
        conn.request(
            method or ("GET" if body is None else "POST"),
            "/api/v1/" + path,
            None if body is None else json.dumps(body),
            headers,
        )
        response = conn.getresponse()
        data = response.read()
        assert response.status == status, (path, response.status)
        if path != "health":
            assert response.headers.get("cache-control") == "no-store"
            assert response.headers.get("x-content-type-options") == "nosniff"
        if "set-cookie" in response.headers and path != "auth/signout":
            morsel = SimpleCookie(response.headers["set-cookie"])[COOKIE]
            assert morsel["httponly"] and morsel["samesite"].lower() == "strict"
            return morsel.value
        return json.loads(data) if data else None
    finally:
        conn.close()


@contextmanager
def restart_database(monkeypatch, tmp_path):
    """Optional native check. Only ever control a fresh, test-owned data directory."""
    binaries = os.getenv("URBANTWIN_QA_PG_BIN")
    if not binaries:
        with isolated_database(monkeypatch):
            yield lambda: None
        return
    root = Path(binaries).resolve(strict=True)
    data = tmp_path / "restart-cluster"
    data.mkdir()
    password = secrets.token_urlsafe(32)
    reader_password = secrets.token_urlsafe(32)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with NamedTemporaryFile(dir=tmp_path, mode="w", delete_on_close=False) as bootstrap:
        bootstrap.write(password + "\n")
        bootstrap.close()
        subprocess.run(
            [
                root / "initdb",
                "-D",
                data,
                "-U",
                "postgres",
                "-A",
                "scram-sha-256",
                "-E",
                "UTF8",
                "--pwfile=" + bootstrap.name,
            ],
            check=True,
            timeout=60,
        )

    def control(action):
        args = [root / "pg_ctl", "-D", data, "-w"]
        if action != "stop":
            args.extend(
                ["-l", tmp_path / "restart.log", "-o", f"-h 127.0.0.1 -p {port}"]
            )
        subprocess.run([*args, action], check=True, timeout=90)

    control("start")
    try:
        admin = URL.create(
            "postgresql+psycopg",
            username="postgres",
            password=password,
            host="127.0.0.1",
            port=port,
            database="postgres",
        )
        monkeypatch.setenv("DATABASE_URL", admin.render_as_string(hide_password=False))
        with psycopg.connect(
            host="127.0.0.1",
            port=port,
            user="postgres",
            dbname="postgres",
            password=password,
        ) as conn:
            conn.execute(
                sql.SQL("CREATE ROLE urbantwin_reader LOGIN PASSWORD {}").format(
                    sql.Literal(reader_password)
                )
            )
        with isolated_database(monkeypatch) as db:
            reader = db.url.set(username="urbantwin_reader", password=reader_password)
            monkeypatch.setenv(
                "DATABASE_URL", reader.render_as_string(hide_password=False)
            )
            yield lambda: control("restart")
    finally:
        control("stop")


@pytest.mark.skipif(
    os.getenv("URBANTWIN_SPATIAL_TESTS") != "1", reason="Requires disposable PostGIS"
)
def test_persist_private_study_across_api_restart(monkeypatch, tmp_path):
    monkeypatch.delenv("TOMTOM_API_KEY", raising=False)
    creds = {"email": "restart@example.invalid", "password": secrets.token_urlsafe(24)}
    scenario = {
        "kind": "closure",
        "day": "2026-12-04",
        "road": "corridor-indiranagar--whitefield",
        "amount": 0,
    }
    prefs = {"display_name": "Restart test", "settings": {"metric": "pm25", "days": 14}}
    with restart_database(monkeypatch, tmp_path) as restart:
        with api_process() as api:
            token = request(
                api, "auth/signup", body={**creds, "display_name": "QA"}, status=201
            )
            request(api, "users/me", token, prefs, method="PUT")
            run = request(api, "simulations", token, scenario, status=201)
            assert run["outcome"][18]["unreachable"] == 1810
            turn = request(
                api,
                "copilot",
                token,
                {"question": "Summarize my latest simulation."},
                status=201,
            )
            answer = turn["answer"]
            assert answer["url"] == f"/api/v1/simulations/{run['id']}"
            report = request(api, "reports", token, {}, status=201)
            export = f"reports/{report['id']}/json"
            snapshot = request(api, export, token)
            section = next(
                s for s in snapshot["sections"] if s.get("tool") == "simulation"
            )
            assert section["text"] == answer["text"] and section["url"] == answer["url"]
        restart()
        with api_process() as api:
            assert request(api, "users/me", token) == {**prefs, "demo": False, "admin": False}
            assert request(api, "copilot", token)["turns"][-1]["answer"] == answer
            assert request(api, f"simulations/{run['id']}", token) == run
            assert request(api, export, token) == snapshot
            second = request(api, "auth/demo", body={}, status=201)
            request(api, export, second, status=404)
            assert request(api, "reports", second) == []
            request(api, "auth/signout", token, {}, status=204)
            request(api, export, token, status=401)
            new_token = request(api, "auth/signin", body=creds)
            assert new_token != token and request(api, export, new_token) == snapshot
