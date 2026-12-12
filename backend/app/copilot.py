"""Fixed, read-only analytics tools for the offline City Copilot."""

import re
from datetime import UTC, datetime

from pydantic import BaseModel, Field
from app.environment_ingest import SITES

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
    "simulation": r"simulation|road closure|road is closed",
    "forecast": r"forecast accuracy|how accurate|forecast error",
    "sensors": r"sensor",
    "quality": r"quality checks?|pipeline",
    "air": r"air quality|aqi|pm2\.?5",
    "weather": r"temperature|weather|environmental conditions",
    "traffic": r"highest congestion|most congested|worst congestion",
}


class Question(BaseModel):
    question: str = Field(min_length=1, max_length=500)


def answer(question, execute, key):
    prompt = question.casefold()
    result = {
        "tool": None,
        "source": None,
        "url": None,
        "data_time": None,
        "text": "Choose a suggested question to explore the available study data.",
    }
    tool = next(
        (k for k, pattern in PATTERNS.items() if re.search(pattern, prompt)), None
    )
    if tool is None:
        return result
    result["tool"] = tool
    result["text"] = "No saved evidence is available for this question."
    if tool in ("weather", "air"):
        field, unit = (
            ("temperature_2m", "°C")
            if tool == "weather"
            else (("pm2_5", "µg/m³ PM2.5") if "pm2" in prompt else ("us_aqi", "US AQI"))
        )
        row = execute(
            """SELECT id,source_id,locations FROM environment.downloads
                         WHERE feed=:feed ORDER BY fetched_at DESC,id DESC LIMIT 1""",
            feed=tool,
        )
        if not row:
            return result
        sites = [s for s in SITES if s.casefold() in prompt] or list(SITES)
        cutoff = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M")
        series = {}
        for site in sites:
            cell = row["locations"].get(site, {})
            values = cell.get("values", {}).get(field, [])
            series[site] = {
                t: v
                for t, v in zip(cell.get("times", []), values)
                if t <= cutoff and v is not None
            }
        times = sorted(set().union(*(s.keys() for s in series.values())))
        result.update(
            source=row["source_id"], url=f"/api/v1/environment/downloads/{row['id']}"
        )
        if times:
            stamp = times[-1]
            readings = [
                f"{site}: {s[stamp]} {unit}" if stamp in s else f"{site}: unavailable"
                for site, s in series.items()
            ]
            result.update(
                data_time=stamp + "Z",
                text="Latest saved model hour. " + " · ".join(readings),
            )
    elif tool == "simulation":
        history = execute("SELECT accounts.sim_history(:key) AS runs", key=key)["runs"]
        if history:
            run_id = history[0]["id"]
            run = execute(
                "SELECT accounts.sim_result(:key,:id) AS run", key=key, id=run_id
            )["run"]
            frame = run["outcome"][18]
            result.update(
                source=f"Saved simulation #{run_id}",
                url=f"/api/v1/simulations/{run_id}",
                data_time=run["parameters"]["day"] + "T18:00:00+05:30",
                text=f"Your saved {run['parameters']['kind']} scenario routed {frame['routed']:,.0f} of {frame['demand']:,} simulated trips at 18:00 IST. {frame['unreachable']:,.0f} trips had no route.",
            )
    elif tool == "traffic":
        row = execute("""WITH sector_means AS (
            SELECT n.sector, h.observed_at, avg(h.congestion) AS loss FROM traffic.hours h
            JOIN traffic.network n ON n.id=h.road_id AND n.scenario=h.scenario
            WHERE h.observed_at=(SELECT max(observed_at) FROM traffic.hours)
            GROUP BY n.sector,h.observed_at)
            SELECT string_agg(sector, ', ' ORDER BY sector) AS sectors, observed_at,loss
            FROM sector_means WHERE loss=(SELECT max(loss) FROM sector_means) GROUP BY observed_at,loss""")
        if row:
            result.update(
                source="Synthetic corridor study",
                url="/workspace?view=traffic",
                data_time=row["observed_at"].isoformat(),
                text=f"{row['sectors']} had the highest mean speed loss ({row['loss']:.1f}%) across its study corridors in the latest stored hour.",
            )
    elif tool == "sensors":
        row = execute(
            "SELECT simulated_at,devices,generator FROM iot.frames ORDER BY tick DESC LIMIT 1"
        )
        if row:
            alerts = [
                f"{d['label']} ({d['status']})"
                for d in row["devices"]
                if d["status"] != "Healthy"
            ]
            result.update(
                source=row["generator"],
                url="/workspace?view=sensors",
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
                url="/workspace?view=predictions",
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
                url="/workspace?view=pipeline",
                data_time=row["finished_at"].isoformat(),
                text=f"The latest finished run {row['status']}. It recorded {row['checks']} quality checks and {row['failures']} failures across those checks.",
            )
    return result
