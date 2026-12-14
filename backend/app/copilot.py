"""Read-only study queries. Context comes exclusively from session-owned saved answers."""

import re
from datetime import UTC, datetime, timedelta, timezone
from urllib.parse import urlencode

from pydantic import BaseModel, ConfigDict, Field

from app.environment_ingest import SITES
from app.traffic_seed import SOURCE

QUESTIONS = {
    "traffic": "Which zone has the highest congestion?",
    "weather": "Compare the latest saved temperatures.",
    "air": "What is Bengaluru's latest available air quality?",
    "sensors": "Which sensors are reporting anomalies?",
    "simulation": "Summarize my latest simulation.",
    "forecast": "How accurate was the traffic forecast?",
    "quality": "How did the latest pipeline quality checks go?",
}
PATTERNS = {
    "simulation": r"\bsimulations?\b|road closure|road is closed|scenario|run\s*#",
    "forecast": r"forecast accuracy|how accurate|forecast error",
    "sensors": r"sensor",
    "quality": r"quality checks?|pipeline",
    "air": r"air quality|aqi|pm2\.?5|pm10",
    "weather": r"temperature|weather|environmental conditions|humidity|wind speed|\brain(?:fall)?\b|precipitation",
    "traffic": r"highest congestion|most congested|worst congestion|traffic study",
}
METHODS = {
    "traffic": "I grouped synthetic corridors by sector for the selected IST hour, averaged their percentage speed losses and kept all sectors tied for the highest mean.",
    "weather": "I read the saved Open-Meteo grid values at the cited model hour. Precipitation covers the preceding hour. A missing value stays unavailable.",
    "air": "I read the model grid for each selected locality at the cited hour. US AQI is an index. Particle concentrations use micrograms per cubic metre.",
    "sensors": "I checked each virtual device in the cited frame and listed every status other than Healthy.",
    "simulation": "The simulation assigns demand to paths in four rounds. Trips with no path count as unreachable. The baseline uses the same study hour before applying the scenario.",
    "forecast": "The mean absolute error averages the absolute difference between predicted and actual synthetic volumes on held-out corridor hours.",
    "quality": "I counted the checks for the cited pipeline run and summed their failure counts. One record can fail more than one check.",
}
METRICS = {
    "temperature_2m": ("temperature", "°C"),
    "relative_humidity_2m": ("humidity", "%"),
    "wind_speed_10m": ("wind speed", "km/h"),
    "precipitation": ("preceding-hour precipitation", "mm"),
    "us_aqi": ("air quality", "US AQI"),
    "pm2_5": ("PM2.5", "µg/m³"),
    "pm10": ("PM10", "µg/m³"),
}
TIME = re.compile(r"\b(\d{1,2})(?::(\d{2})\s*(am|pm)?|\s*(am|pm))\b")
RUN = re.compile(r"\b(?:simulation|run|scenario)\s*#\s*(\d+)\b")
MISSING = "No saved evidence is available for this question."
IST = timezone(timedelta(hours=5, minutes=30))


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=500)
    reply_to: int | None = Field(None, strict=True, gt=0, le=9223372036854775807)


def restore_context(turn):
    """Recover evidence references in pre-M18 answers without rewriting history."""
    saved = turn["answer"]
    if saved.get("context") or not saved.get("data_time") or not saved.get("url"):
        return turn
    stamp = datetime.fromisoformat(saved["data_time"])
    local = stamp.astimezone(IST)
    tool = saved["tool"]
    if tool == "simulation":
        match = re.fullmatch(r"/api/v1/simulations/(\d+)", saved["url"])
        if match:
            saved["context"] = {"run_id": int(match[1]), "hour": local.hour}
    elif tool == "traffic":
        day = local.date().isoformat()
        saved["context"] = {"day": day, "hour": local.hour}
        saved["url"] = f"/api/v1/traffic/snapshot?day={day}&hour={local.hour}"
    elif tool in ("weather", "air"):
        match = re.fullmatch(r"/api/v1/environment/downloads/(\d+)", saved["url"])
        if match:
            prompt = turn["question"].casefold()
            saved["context"] = {
                "download": int(match[1]),
                "stamp": stamp.astimezone(UTC).strftime("%Y-%m-%dT%H:%M"),
                "sites": [s for s in SITES if s.casefold() in prompt] or list(SITES),
                "field": "temperature_2m" if tool == "weather" else
                         ("pm2_5" if "pm2" in prompt else "us_aqi"),
            }
    return turn


def study_hour(match, default):
    if not match:
        return default
    hour = int(match[1])
    suffix = match[3] or match[4]
    if (match[2] or "00") != "00" or hour > 23 or (suffix and not 1 <= hour <= 12):
        return None
    if suffix:
        return hour % 12 + (12 if suffix == "pm" else 0)
    return hour


def simulation(result, prompt, execute, key, context, hour):
    requested = RUN.search(prompt)
    run_id = context.get("run_id")
    if requested:
        run_id = int(requested[1])
        if not 0 < run_id < 2**63:
            return
    if not run_id:
        history = execute("SELECT accounts.sim_history(:key) AS runs", key=key)["runs"]
        if not history:
            return
        run_id = history[0]["id"]
    run = execute(
        "SELECT accounts.sim_result(:key,:id) AS run", key=key, id=run_id
    )["run"]
    if not run:
        return
    frame = run["outcome"][hour]
    params = run["parameters"]
    scope = "across the study network"
    if params["kind"] in ("closure", "capacity"):
        road = next(r["name"] for r in run["network"] if r["id"] == params["road"])
        scope = f"on {road}"
    text = (
        f"Your saved {params['kind']} scenario {scope} routed {frame['routed']:,.0f} of "
        f"{frame['demand']:,} simulated trips at {hour:02}:00 IST. "
        f"{frame['unreachable']:,.0f} trips had no route."
    )
    if re.search(r"baseline|before|compare|difference|changed", prompt):
        base = run["baseline"][hour]
        delta = frame["unreachable"] - base["unreachable"]
        text += (
            f" The baseline had {base['unreachable']:,.0f} unreachable trips "
            f"and {base['routed']:,.0f} routed trips. Change in unreachable trips was {delta:+,.0f}."
        )
    if re.search(r"divert|rerout|travel time|journey time", prompt):
        mean = frame["mean_minutes"]
        duration = f"{mean:.2f} min" if mean is not None else "unavailable"
        text += f" Diverted trips totalled {frame['diverted']:,.0f}. Mean travel time for routed trips was {duration}."
    result.update(
        source=f"Saved simulation #{run_id}",
        url=f"/api/v1/simulations/{run_id}",
        data_time=f"{params['day']}T{hour:02}:00:00+05:30",
        text=text,
        context={"run_id": run_id, "hour": hour},
    )


def environment(result, prompt, execute, context, sites):
    feed = result["tool"]
    field = context.get("field", "temperature_2m" if feed == "weather" else "us_aqi")
    for token, metric in (
        ("humidity", "relative_humidity_2m"), ("wind speed", "wind_speed_10m"),
        ("rain", "precipitation"), ("precipitation", "precipitation"),
        ("temperature", "temperature_2m"), ("pm2", "pm2_5"),
        ("pm10", "pm10"), ("aqi", "us_aqi"),
    ):
        if token in prompt:
            field = metric
            break
    row = execute(
        """SELECT id,source_id,locations FROM environment.downloads
           WHERE feed=:feed AND id=coalesce(:download,id)
           ORDER BY fetched_at DESC,id DESC LIMIT 1""",
        feed=feed, download=context.get("download"),
    )
    if not row:
        return
    if not sites:
        sites = list(SITES) if "all" in prompt.split() else context.get("sites", list(SITES))
    cutoff = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M")
    series = {}
    for site in sites:
        cell = row["locations"].get(site, {})
        values = cell.get("values", {}).get(field, [])
        series[site] = {
            t: v for t, v in zip(cell.get("times", []), values)
            if t <= cutoff and v is not None
        }
    # Never advance a follow-up to another download or another model hour.
    stamp = context.get("stamp") or max((t for s in series.values() for t in s), default=None)
    result.update(source=row["source_id"], url=f"/api/v1/environment/downloads/{row['id']}")
    if stamp:
        label, unit = METRICS[field]
        readings = [
            f"{site} {s[stamp]} {unit}" if stamp in s else f"{site} unavailable"
            for site, s in series.items()
        ]
        result.update(
            data_time=stamp + "Z",
            text=f"Saved model · {label} · " + " · ".join(readings),
            context={"download": row["id"], "stamp": stamp, "sites": sites, "field": field},
        )


def traffic(result, execute, context, hour):
    row = execute(
        """WITH slot AS (
            SELECT day,hour FROM traffic.hours WHERE scenario=:src
            AND day=coalesce(CAST(:day AS date),day) AND hour=coalesce(:hour,hour)
            ORDER BY day DESC,hour DESC LIMIT 1
        ), sector_means AS (
            SELECT n.sector, h.observed_at, h.day, h.hour, avg(h.congestion) AS loss
            FROM traffic.hours h JOIN slot USING(day,hour)
            JOIN traffic.network n ON n.id=h.road_id AND n.scenario=h.scenario
            WHERE h.scenario=:src GROUP BY n.sector,h.observed_at,h.day,h.hour)
        SELECT string_agg(sector, ', ' ORDER BY sector) AS sectors, observed_at,day,hour,loss
        FROM sector_means WHERE loss=(SELECT max(loss) FROM sector_means)
        GROUP BY observed_at,day,hour,loss""",
        day=context.get("day"), hour=hour, src=SOURCE,
    )
    if row:
        result.update(
            source="Synthetic corridor study",
            url=f"/api/v1/traffic/snapshot?day={row['day']}&hour={row['hour']}",
            data_time=row["observed_at"].isoformat(),
            text=f"{row['sectors']} had the highest mean speed loss ({row['loss']:.1f}%) across its synthetic study corridors at {row['hour']:02}:00 IST.",
            context={"day": row["day"].isoformat(), "hour": row["hour"]},
        )


def answer(question, execute, key, parent=None):
    prompt = question.casefold().strip()
    previous = parent["answer"] if parent else {}
    result = dict(tool=None, source=None, url=None, data_time=None,
                  text="Choose a suggested question to explore the available study data.")
    if re.search(r"\b(live|current|currently|now)\b", prompt):
        result["text"] = "I use saved evidence only. Open Environment or Traffic intelligence for current estimates."
        return result
    if previous.get("url") and re.fullmatch(
        r"(how was (this|that|it) calculated|explain (this|that)|show (the )?(source|evidence)|why)[?.! ]*", prompt
    ):
        return {**previous, "text": METHODS[previous["tool"]], "reply_to": parent["id"]}

    tool = next((k for k, pattern in PATTERNS.items() if re.search(pattern, prompt)), None)
    sites = [s for s in SITES if s.casefold() in prompt]
    time = TIME.search(prompt)
    prior = previous.get("tool")
    if tool is None:
        if prior in ("weather", "air") and (sites or "all sites" in prompt):
            tool = prior
        elif prior in ("traffic", "simulation") and time:
            tool = prior
        elif prior == "simulation" and re.search(
            r"baseline|before|divert|rerout|travel time|journey time|unreachable|no route|what changed", prompt
        ):
            tool = prior
    if tool is None:
        return result

    context = {}
    if tool in ("weather", "air", "traffic", "simulation") and tool == prior and "latest" not in prompt and not RUN.search(prompt):
        context = previous.get("context", {})
        if not context:
            result["text"] = "This answer has no reusable study reference. Start a new question."
            return result
        result["reply_to"] = parent["id"]
    result.update(tool=tool, text=MISSING)
    if tool in ("weather", "air"):
        if time or "chance" in prompt or "probability" in prompt:
            result["text"] = "The saved lookup supports one model hour and precipitation amounts in mm. Open the hourly study to select another hour."
            return result
        environment(result, prompt, execute, context, sites)
    elif tool in ("simulation", "traffic"):
        hour = study_hour(time, context.get("hour", 18 if tool == "simulation" else None))
        if (time and hour is None) or len(TIME.findall(prompt)) > 1:
            result["text"] = "Choose one full study hour from 00:00 to 23:00 IST."
            return result
        if tool == "simulation":
            simulation(result, prompt, execute, key, context, hour)
        else:
            traffic(result, execute, context, hour)
    elif tool == "sensors":
        row = execute(
            "SELECT tick,simulated_at,devices,generator FROM iot.frames ORDER BY tick DESC LIMIT 1"
        )
        if row:
            alerts = [
                f"{d['label']} ({d['status']})"
                for d in row["devices"]
                if d["status"] != "Healthy"
            ]
            result.update(
                source=row["generator"],
                url=f"/api/v1/sensors?tick={row['tick']}",
                data_time=row["simulated_at"].isoformat(),
                text="Virtual sensor alerts at this tick: "
                + (", ".join(alerts) or "none")
                + ".",
            )
    elif tool == "forecast":
        row = execute("""SELECT a.report,r.trained_at FROM forecast.artifacts a JOIN forecast.runs r
                         ON r.id=a.model_id ORDER BY r.trained_at DESC,r.id DESC LIMIT 1""")
        if row:
            report = row["report"]
            metric = report["scores"]["test"]["tree"]
            result.update(
                source=report["model_id"],
                url="/api/v1/predictions?" + urlencode({"model_id": report["model_id"]}),
                data_time=row["trained_at"].isoformat(),
                text=f"The experimental forecast's mean absolute error was {metric['mae']:.2f} vehicles/hour across {metric['n']:,} held-out synthetic corridor hours.",
            )
    elif tool == "quality":
        row = execute("""SELECT r.id,r.source_id,r.finished_at,r.status,count(q.id) AS checks,
                         coalesce(sum(q.failures),0) AS failures FROM urban.pipeline_runs r
                         LEFT JOIN urban.quality_results q ON q.run_id=r.id WHERE r.finished_at IS NOT NULL
                         GROUP BY r.id ORDER BY r.finished_at DESC,r.id DESC LIMIT 1""")
        if row:
            result.update(
                source=f"{row['source_id']} · run #{row['id']}",
                url=f"/api/v1/pipelines/runs/{row['id']}",
                data_time=row["finished_at"].isoformat(),
                text=f"The latest finished run {row['status']}. It recorded {row['checks']} quality checks and {row['failures']} failures across those checks.",
            )
    return result
