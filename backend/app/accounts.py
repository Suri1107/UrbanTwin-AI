"""Cookie sessions, account-owned settings and modelled environmental history."""

import hashlib
import json
import re
import secrets
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from fastapi.security import APIKeyCookie
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from app.simulation import Scenario, simulate
from app.copilot import QUESTIONS, Question, answer, restore_context
from app import reports
from app import local_voice
from starlette.concurrency import run_in_threadpool
from app.route_conditions import enrich, point_vulnerability
from app.current_weather import Location, current_weather
from app.observed_traffic import observe
from app.routing import Trip, plan, station_routes

COOKIE = "urbantwin_session"
cookie = APIKeyCookie(name=COOKIE, auto_error=False)
LIFETIME = 86400
Metric = Literal["temperature", "pm25"]
SOURCES = {"temperature": "open-meteo-weather", "pm25": "cams-air"}


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Input):
    email: str = Field(max_length=254)
    password: SecretStr

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        email = value.strip().lower()
        if not re.fullmatch(r"[^\s@\x00]+@[^\s@\x00]+\.[^\s@\x00]+", email):
            raise ValueError("Enter an email address.")
        return email

    @field_validator("password")
    @classmethod
    def password_length(cls, value):
        password = value.get_secret_value()
        if (
            len(password) < 12
            or len(password.encode("utf-8")) > 72
            or "\x00" in password
        ):
            raise ValueError("Use at least 12 characters and at most 72 UTF-8 bytes.")
        return value


class Name(Input):
    display_name: str = Field(min_length=1, max_length=60)

    @field_validator("display_name")
    @classmethod
    def clean_name(cls, value):
        if not value.strip() or not value.isprintable():
            raise ValueError("Enter a display name.")
        return value.strip()


class Registration(Credentials, Name):
    pass


class Preferences(Input):
    metric: Metric = "temperature"
    days: Literal[7, 14, 30] = 7


class Settings(Name):
    settings: Preferences


class Profile(Settings):
    demo: bool
    admin: bool


class Interaction(Input):
    action: Literal[
        "overview", "map", "metro", "metro-guide", "traffic", "environment",
        "sensors", "simulations", "copilot", "predictions", "pipeline",
        "reports", "settings", "alerts", "offline", "metro_trip", "guide_place", "emergency", "saved", "language", "planner",
    ]


class Contact(Input):
    phone: SecretStr
    consent: bool


class Notice(Input):
    line: str = Field(min_length=1, max_length=80)
    message: str = Field(max_length=200)


class Favourite(Input):
    start: str = Field(min_length=1, max_length=120)
    end: str = Field(default="", max_length=120)


class Travel(Input):
    language: Literal["en","kn","hi"] = "en"
    saved: list[Favourite] = Field(default_factory=list, max_length=100)


class Day(BaseModel):
    day: date
    mean_value: float
    hours: int


class History(BaseModel):
    source_id: str
    zone_id: str
    unit: str
    provenance: str
    days: int
    series: list[Day]


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def require_write_header(x_urbantwin_request: str = Header(default="")):
    if x_urbantwin_request != "workspace":
        raise HTTPException(403, "A workspace request header is required.")


def routes(engine, environment: str, query):
    router = APIRouter(prefix="/api/v1", tags=["accounts"])
    writes = [Depends(require_write_header)]

    def execute(sql, **params):
        if engine is None:
            raise HTTPException(503, "The account database is unavailable.")
        try:
            with engine.begin() as conn:
                return conn.execute(text(sql), params).mappings().first()
        except SQLAlchemyError:
            raise HTTPException(503, "The account database is unavailable.") from None

    def budget(key, limit):
        # Independent transaction keeps failed attempts across workers and restarts.
        row = execute(
            "SELECT accounts.attempt(:key,:limit) AS ok", key=digest(key), limit=limit
        )
        if not row["ok"]:
            raise HTTPException(
                429,
                "Too many attempts. Try again in ten minutes.",
                headers={"Retry-After": "600"},
            )

    def throttle(request, email=None):
        budget("client:" + (request.client.host if request.client else "unknown"), 60)
        if email:
            budget("email:" + email, 8)

    def token_hash(raw: str | None = Depends(cookie)):
        if not raw or len(raw) != 43:
            raise HTTPException(401, "Sign in to open your workspace.")
        return digest(raw)

    def profile(key: str = Depends(token_hash)) -> Profile:
        row = execute(
            "SELECT p.*,accounts.is_owner(:key) AS admin FROM accounts.profile(:key) p",
            key=key,
        )
        if not row:
            raise HTTPException(401, "Your session has ended. Sign in again.")
        return Profile.model_validate(row)

    def record(key, kind, tab=None):
        return execute(
            "SELECT accounts.record_event(:key,:kind,:tab) AS ok",
            key=key, kind=kind, tab=tab,
        )["ok"]

    def note(key, kind):
        # Analytics outages must not block sign-out or retry an already saved operation.
        try:
            record(key, kind)
        except HTTPException as exc:
            if exc.status_code != 503:
                raise

    @router.post("/activity", dependencies=writes, status_code=204)
    def activity(body: Interaction, key: str = Depends(token_hash), user: Profile = Depends(profile)):
        budget("activity:" + key, 300)
        if body.action in ("metro_trip", "guide_place"):
            accepted = record(key, body.action)
        else:
            accepted = record(key, "view", body.action)
        if not accepted:
            raise HTTPException(401, "Your session has ended.")

    @router.get("/users/voice")
    def voice_status(request: Request, user: Profile = Depends(profile)):
        return {"available": local_voice.available(request, environment)}

    @router.post("/users/voice", dependencies=writes)
    async def voice_command(request: Request, key: str = Depends(token_hash),
                            user: Profile = Depends(profile)):
        if not local_voice.available(request, environment):
            raise HTTPException(404, "Local speech unavailable.")
        if request.headers.get("content-type") != "application/octet-stream":
            raise HTTPException(415, "Expected PCM audio.")
        await run_in_threadpool(budget, "speech:" + key, 90)
        audio = bytearray()
        async for chunk in request.stream():
            if len(audio) + len(chunk) > local_voice.LIMIT:
                raise HTTPException(413, "Command too long.")
            audio.extend(chunk)
        return await run_in_threadpool(local_voice.decode, bytes(audio))

    @router.get("/users/travel")
    def travel(key: str = Depends(token_hash)) -> Travel:
        data = execute("SELECT accounts.travel_data(:key,NULL) AS prefs",key=key)["prefs"]
        if data is None:
            raise HTTPException(401, "Session expired")
        return Travel.model_validate(data)

    @router.put("/users/travel",dependencies=writes)
    def save_travel(body: Travel,key: str = Depends(token_hash)) -> Travel:
        data = execute("SELECT accounts.travel_data(:key,CAST(:prefs AS jsonb)) AS prefs",
                       key=key,prefs=body.model_dump_json())["prefs"]
        if data is None:
            raise HTTPException(401, "Session expired")
        return body

    def contact_data(key, phone=None):
        suffix = execute("SELECT accounts.contact(:key,:phone) AS suffix", key=key, phone=phone)["suffix"]
        if suffix is None:
            raise HTTPException(403, "Registered account required.")
        return {"suffix": suffix}

    @router.get("/users/contact")
    def contact(key: str = Depends(token_hash)):
        return contact_data(key)

    @router.put("/users/contact", dependencies=writes)
    def change_contact(body: Contact, key: str = Depends(token_hash)):
        phone = body.phone.get_secret_value()
        if phone and (not body.consent or not re.fullmatch(r"[+]91[6-9][0-9]{9}", phone)):
            raise HTTPException(422, "Enter an Indian mobile number and opt in.")
        return contact_data(key, phone)

    @router.get("/users/notices")
    def notices(key: str = Depends(token_hash), user: Profile = Depends(profile)):
        return execute("SELECT accounts.notices(:key,NULL,NULL) AS data", key=key)["data"]

    @router.put("/admin/notices", dependencies=writes)
    def publish(body: Notice, key: str = Depends(token_hash), user: Profile = Depends(profile)):
        if not user.admin:
            raise HTTPException(403, "Owner required")
        return execute("SELECT accounts.notices(:key,:target,:msg) AS data", key=key,
                       target=body.line, msg=body.message.strip())["data"]

    @router.get("/admin/recovery")
    def recovery(user: Profile = Depends(profile)):
        if not user.admin:
            raise HTTPException(403, "Owner required")
        return query("""
            SELECT q.*,r.source_id,r.requested_day,r.download_id,r.rejected,r.error_message,
              last.error_message AS last_error,
              (SELECT jsonb_agg(x) FROM (SELECT reason,count(*) AS total FROM bronze.quarantine
                WHERE run_id=q.run_id GROUP BY reason) x) AS reasons
            FROM bronze.dead_letters q JOIN urban.pipeline_runs r ON r.id=q.run_id
            LEFT JOIN urban.pipeline_runs last ON last.id=q.last_run
            ORDER BY (q.state='resolved'),q.changed DESC,q.run_id DESC
        """)

    @router.get("/admin/reconcile")
    def run_index(user: Profile = Depends(profile)):
        if not user.admin:
            raise HTTPException(403, "Owner required")
        return query("""SELECT id,source_id,requested_day,status,
                     jsonb_array_length(drift) AS changes FROM urban.pipeline_runs
                     WHERE source_id IN ('open-meteo-weather','cams-air')
                     ORDER BY id DESC""")

    @router.get("/admin/reconcile/{run}")
    def reconcile_run(run: int, user: Profile = Depends(profile)):
        if not user.admin:
            raise HTTPException(403, "Owner required")
        from app.pipeline.reconcile import reconcile
        return reconcile(query, run)

    @router.post("/admin/recovery/{run}/{method}", dependencies=writes, status_code=202)
    def retry_load(run: int, method: Literal["replay", "fetch"],
                   key: str = Depends(token_hash), user: Profile = Depends(profile)):
        if not user.admin:
            raise HTTPException(403, "Owner required")
        budget("retry:" + key, 20)
        if not execute("SELECT accounts.request_retry(:key,:run,:method) AS ok",
                       key=key, run=run, method=method)["ok"]:
            raise HTTPException(409, "This retry is unavailable or already queued.")
        return {"queued": run}

    @router.get("/admin/hub")
    def hub(key: str = Depends(token_hash)):
        data = execute("SELECT accounts.hub(:key) AS data", key=key)["data"]
        if data is None:
            raise HTTPException(403, "Owner required")
        return data

    @router.get("/admin/operations")
    def operations(request: Request,key: str = Depends(token_hash), health: bool = False,
                   backup: bool = False):
        from app.backup_status import ROOT, inspect_backup, modified
        from app.monitoring import diagnostics
        data = execute("SELECT accounts.operations(:key) AS data",key=key)["data"]
        if data is None:
            raise HTTPException(403, "Owner required")
        samples = request.app.state.samples.copy()
        times = sorted(sample[1] for sample in samples)
        if backup:
            data["recovery"] = inspect_backup()
        auth = [status for status, _, route, _ in samples if route == "/api/v1/auth/signin"]
        data["security"] = {
            "failed": auth.count(401), "denied": auth.count(403),
            "limited": auth.count(429), "lifetime_hours": LIFETIME // 3600,
            "secure_cookie": environment == "production" or request.url.scheme == "https",
        }
        if health:
            data["monitor"] = diagnostics(query, samples, getattr(request.app.state, "weather_check", None))
        return {**data,"environment":environment,"version":request.app.version,
                "heartbeat":modified(ROOT / "backup-worker.txt"),
                "backup":data.get("recovery", {}).get("verified"),
                "requests":len(times),"errors":sum(s[0]>=500 for s in samples),
                "client_errors":sum(400<=s[0]<500 for s in samples),
                "p95":times[(95*len(times)-1)//100] if times else None}

    @router.post("/admin/revoke/{member}",dependencies=writes)
    def revoke(member:int,key: str = Depends(token_hash)):
        row=execute("SELECT accounts.end_sessions(:key,:member) AS ended",key=key,member=member)
        if row["ended"] is None:
            raise HTTPException(403, "Owner required")
        return row

    @router.get("/admin/overview")
    def overview(
        days: int = Query(7, ge=7, le=90),
        demos: bool = False,
        engagement: bool = False,
        member: int | None = Query(None, gt=0, le=2**63 - 1),
        accounts_offset: int = Query(0, ge=0, le=2**31 - 1),
        events_offset: int = Query(0, ge=0, le=2**31 - 1),
        key: str = Depends(token_hash),
        user: Profile = Depends(profile),
    ):
        if not user.admin:
            raise HTTPException(403, "Owner access required.")
        if days not in (7, 30, 90):
            raise HTTPException(422, "Choose 7, 30 or 90 days.")
        statement = "SELECT accounts.owner_overview(:key,:days,:demos,:member,:a,:e)"
        if engagement:
            statement += " || jsonb_build_object('engagement', accounts.engagement(:key,:days,:demos) || jsonb_build_object('calendar',accounts.visit_calendar(:key,:demos)))"
        result = execute(
            statement + " AS data",
            key=key, days=days, demos=demos, member=member, a=accounts_offset, e=events_offset,
        )["data"]
        if result is None:
            raise HTTPException(403, "Owner access required.")
        return result

    def signed_in(request, response, raw, event):
        note(digest(raw), event)
        # Replacing a browser cookie must also retire its previous database session.
        previous = request.cookies.get(COOKIE)
        if previous and len(previous) == 43 and previous != raw:
            execute("SELECT accounts.sign_out(:key)", key=digest(previous))
        response.set_cookie(
            COOKIE,
            raw,
            max_age=LIFETIME,
            path="/api/v1",
            secure=environment == "production" or request.url.scheme == "https",
            httponly=True,
            samesite="strict",
        )
        return profile(digest(raw))

    def enrol(request, response, email, password, name, demo):
        raw = secrets.token_urlsafe(32)
        row = execute(
            "SELECT accounts.enrol(:email,:password,:name,:key,:demo) AS ok",
            email=email,
            password=password,
            name=name,
            key=digest(raw),
            demo=demo,
        )
        if not row["ok"]:
            raise HTTPException(409, "Unable to create this account. Try signing in.")
        return signed_in(request, response, raw, "demo" if demo else "signup")

    @router.post("/auth/signup", dependencies=writes, status_code=201)
    def signup(body: Registration, request: Request, response: Response) -> Profile:
        throttle(request, body.email)
        return enrol(
            request,
            response,
            body.email,
            body.password.get_secret_value(),
            body.display_name,
            False,
        )

    @router.post("/auth/demo", dependencies=writes, status_code=201)
    def demo(request: Request, response: Response) -> Profile:
        if environment == "production":
            raise HTTPException(404, "Demo accounts are disabled.")
        throttle(request)
        return enrol(
            request,
            response,
            secrets.token_hex(16) + "@demo.invalid",
            secrets.token_urlsafe(32),
            "Demo explorer",
            True,
        )

    @router.post("/auth/signin", dependencies=writes)
    def signin(
        body: Credentials, request: Request, response: Response, admin: bool = False
    ) -> Profile:
        throttle(request, body.email)
        raw = secrets.token_urlsafe(32)
        row = execute(
            "SELECT accounts.sign_in(:email,:password,:key) AS ok",
            email=body.email,
            password=body.password.get_secret_value(),
            key=digest(raw),
        )
        if not row["ok"]:
            raise HTTPException(401, "Email or password is incorrect.")
        if admin and not profile(digest(raw)).admin:
            execute("SELECT accounts.sign_out(:key)", key=digest(raw))
            raise HTTPException(403, "This account has user access. Choose Sign in as user.")
        return signed_in(request, response, raw, "signin")

    @router.post("/auth/signout", dependencies=writes, status_code=204)
    def signout(request: Request, response: Response, raw: str | None = Depends(cookie)):
        if raw and len(raw) == 43:
            note(digest(raw), "signout")
            execute("SELECT accounts.sign_out(:key)", key=digest(raw))
        response.delete_cookie(
            COOKIE,
            path="/api/v1",
            httponly=True,
            samesite="strict",
            secure=environment == "production" or request.url.scheme == "https",
        )

    @router.get("/users/me")
    def me(user: Profile = Depends(profile)) -> Profile:
        return user

    @router.put("/users/me", dependencies=writes)
    def save(body: Settings, key: str = Depends(token_hash)) -> Profile:
        row = execute(
            "SELECT accounts.save_profile(:key,:name,CAST(:prefs AS jsonb)) AS ok",
            key=key,
            name=body.display_name,
            prefs=body.settings.model_dump_json(),
        )
        if not row["ok"]:
            raise HTTPException(401, "Your session has ended. Sign in again.")
        note(key, "preferences")
        return profile(key)

    @router.get("/analytics/history", tags=["analytics"])
    def history(user: Profile = Depends(profile)) -> History:
        """Daily Gold values for the saved metric, ending on its latest available UTC day."""
        settings = user.settings
        source = SOURCES[settings.metric]
        row = execute(
            """
            WITH daily AS (
                SELECT day,mean_value,hours FROM gold.daily_means
                WHERE source_id=:source AND zone_id='demo-west'
            )
            SELECT coalesce(jsonb_agg(to_jsonb(daily) ORDER BY day),'[]'::jsonb) AS series
            FROM daily WHERE day > (SELECT max(day) FROM daily) - CAST(:days AS integer)
        """,
            source=source,
            days=settings.days,
        )
        return History(
            source_id=source,
            zone_id="demo-west",
            days=settings.days,
            provenance="modelled",
            unit="°C" if settings.metric == "temperature" else "µg/m³",
            series=row["series"],
        )

    @router.post("/environment/current", dependencies=writes, tags=["environment"])
    def current(point: Location, request: Request, user: Profile = Depends(profile)):
        from app.monitoring import weather_summary
        try:
            from app.hub import meter_engine
            token = meter_engine.set(engine)
            try:
                result = current_weather(point)
            finally:
                meter_engine.reset(token)
        except HTTPException:
            request.app.state.weather_check = weather_summary(None)
            raise
        request.app.state.weather_check = weather_summary(result)
        return result

    @router.post("/environment/vulnerability", dependencies=writes, tags=["environment"])
    def vulnerability(point: Location, user: Profile = Depends(profile)):
        return point_vulnerability((point.longitude, point.latitude))

    @router.post("/users/station-route", dependencies=writes)
    def station_route(trip: Trip, key: str = Depends(token_hash), user: Profile = Depends(profile)):
        budget("guide:" + key, 100)
        return station_routes(trip)

    @router.post("/traffic/route", dependencies=writes, tags=["traffic"])
    def route(trip: Trip, user: Profile = Depends(profile), key: str = Depends(token_hash)):
        result = enrich(plan(trip, query), trip, query)
        if trip.hour is None and not result["live"]:
            result = observe(result)
        note(key, "route")
        return result

    @router.post("/simulations", dependencies=writes, status_code=201)
    def run_simulation(
        body: Scenario, key: str = Depends(token_hash), user: Profile = Depends(profile)
    ):
        result = simulate(engine, body)
        row = execute(
            "SELECT accounts.save_simulation(:key,CAST(:data AS jsonb)) AS id",
            key=key,
            data=json.dumps(result),
        )
        if row["id"] is None:
            raise HTTPException(401, "Your session has ended.")
        note(key, "simulation")
        return {**result, "id": row["id"]}

    @router.get("/simulations")
    def simulations(key: str = Depends(token_hash), user: Profile = Depends(profile)):
        return execute("SELECT accounts.sim_history(:key) AS runs", key=key)["runs"]

    @router.get("/simulations/{run_id}")
    def saved_simulation(
        run_id: int, key: str = Depends(token_hash), user: Profile = Depends(profile)
    ):
        result = execute(
            "SELECT accounts.sim_result(:key,:id) AS result", key=key, id=run_id
        )["result"]
        if result is None:
            raise HTTPException(404, "Unknown saved simulation.")
        return result

    @router.get("/copilot")
    def copilot_history(key: str = Depends(token_hash), user: Profile = Depends(profile)):
        turns = execute("SELECT accounts.read_turns(:key) AS turns", key=key)["turns"]
        return {"questions": list(QUESTIONS.values()), "turns": [restore_context(t) for t in turns]}

    @router.post("/copilot", dependencies=writes, status_code=201)
    def ask_copilot(body: Question, key: str = Depends(token_hash), user: Profile = Depends(profile)):
        question = body.question.strip()
        if not question:
            raise HTTPException(422, "Enter a question.")
        parent = None
        if body.reply_to is not None:
            # Resolve only exchanges visible to this session. Never accept study
            # references or evidence from the browser as conversation context.
            turns = execute("SELECT accounts.read_turns(:key) AS turns", key=key)["turns"]
            parent = next((t for t in turns if t["id"] == body.reply_to), None)
            if parent is None:
                raise HTTPException(404, "That answer is unavailable. Start a new question.")
        response = answer(question, execute, key, restore_context(parent) if parent else None)
        if response.get("reply_to"):
            response["in_reply_to"] = parent["question"]
        row = execute("SELECT accounts.save_turn(:key,:q,CAST(:answer AS jsonb)) AS id",
                      key=key, q=question, answer=json.dumps(response))
        if row["id"] is None:
            raise HTTPException(401, "Your session has ended.")
        note(key, "question")
        return {"id": row["id"], "question": question, "answer": response}

    @router.get("/pipelines/monitor")
    def monitor(user: Profile = Depends(profile)):
        return dict(execute(reports.MONITOR))

    @router.post("/pipelines/refresh", dependencies=writes, status_code=202)
    def refresh(key: str = Depends(token_hash), user: Profile = Depends(profile)):
        if user.demo:
            raise HTTPException(
                403, "Sign in with a registered account to request a refresh."
            )
        return execute("SELECT accounts.request_refresh(:key) AS queued", key=key)

    @router.post("/reports", dependencies=writes, status_code=201)
    def make_report(key: str = Depends(token_hash), user: Profile = Depends(profile)):
        try:
            report_id = reports.save(engine, key)
        except SQLAlchemyError:
            raise HTTPException(503, "Could not save this report.") from None
        if report_id is None:
            raise HTTPException(401, "Sign in again.")
        note(key, "report")
        return {"id": report_id}

    @router.get("/reports")
    def list_reports(key: str = Depends(token_hash), user: Profile = Depends(profile)):
        return execute("SELECT accounts.get_reports(:key,NULL) AS items", key=key)[
            "items"
        ]

    @router.get("/reports/{report_id}/{fmt}")
    def download_report(
        report_id: int,
        fmt: Literal["pdf", "csv", "json"],
        key: str = Depends(token_hash),
        user: Profile = Depends(profile),
    ):
        items = execute(
            "SELECT accounts.get_reports(:key,:id) AS items", key=key, id=report_id
        )["items"]
        if not items:
            raise HTTPException(404, "Unknown report.")
        result = reports.export(items[0]["snapshot"], report_id, fmt)
        note(key, "export")
        return result

    return router
