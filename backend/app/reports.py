"""Render all formats from the same persisted study snapshot."""

import csv
import json
from datetime import UTC
from io import BytesIO, StringIO
from xml.sax.saxutils import escape

from fastapi import Response
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer
from sqlalchemy import text

from app.copilot import QUESTIONS, answer

MONITOR = """
SELECT now() AS checked_at,
 (SELECT count(*) FROM bronze.downloads) bronze,
 (SELECT count(*) FROM silver.hourly_values) silver,
 (SELECT count(*) FROM gold.daily_means) gold,
 (SELECT coalesce(sum(failures),0) FROM urban.quality_results WHERE rule='missing_value') missing,
 (SELECT jsonb_agg(to_jsonb(f) ORDER BY feed) FROM (
    SELECT d.feed,d.fetched_at,r.attempted_at,r.ok,r.requested_at
    FROM (SELECT DISTINCT ON(feed) feed,fetched_at FROM environment.downloads
          ORDER BY feed,fetched_at DESC) d FULL JOIN environment.refresh r USING(feed)
 ) f) feeds,
 count(*) FILTER (WHERE status='failed') failed,
 count(*) FILTER (WHERE status='running') running,
 max(finished_at) FILTER (WHERE status='succeeded') last_success,
 coalesce(sum(records_read),0) AS total, coalesce(sum(records_written),0) AS written,
 coalesce(sum(rejected),0) AS rejected, coalesce(sum(duplicates),0) AS duplicates,
 round(100.0 * sum(records_written)/nullif(sum(records_read-duplicates),0),1) AS quality
FROM urban.pipeline_runs
"""
DISCLAIMER = "Traffic and sensors are synthetic. Simulation and runoff estimates are illustrative and cannot determine road safety or flood depth."
TITLES = {
    "traffic": "Traffic",
    "weather": "Weather",
    "air": "Air quality",
    "sensors": "Virtual sensors",
    "simulation": "Latest simulation",
    "forecast": "Forecast evaluation",
    "quality": "Latest pipeline run",
}


def save(engine, key):
    with (
        engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn,
        conn.begin(),
    ):

        def read(sql, **params):
            return conn.execute(text(sql), params).mappings().first()

        m = read(MONITOR)
        stamp = m["checked_at"].isoformat()
        sections = [
            {
                "title": "Bengaluru overview",
                "text": f"{m['bronze']} original downloads, {m['silver']} validated hourly values and {m['gold']} daily summaries. "
                f"{m['total']} inputs, {m['written']} accepted, {m['duplicates']} duplicates, {m['rejected']} rejected and {m['missing']} missing values.",
                "source": "UrbanTwin pipeline ledger",
                "data_time": stamp,
            }
        ]
        for tool, question in QUESTIONS.items():
            item = answer(question, read, key)
            sections.append({"title": TITLES[tool], **item})
        row = read("""SELECT id,locations FROM environment.downloads WHERE feed='weather'
                    ORDER BY fetched_at DESC,id DESC LIMIT 1""")
        flood = {
            "title": "Surface water assessment",
            "source": "Open-Meteo · City centre",
            "data_time": None,
            "text": "No saved rainfall available for the City centre study point.",
        }
        if row:
            cell = row["locations"].get("City centre", {})
            times = cell.get("times", [])
            rain = cell.get("values", {}).get("precipitation", [])
            limit = m["checked_at"].astimezone(UTC).strftime("%Y-%m-%dT%H:%M")
            sample = next(
                (
                    (t, r)
                    for t, r in reversed(list(zip(times, rain)))
                    if t <= limit and r is not None
                ),
                None,
            )
            if sample:
                t, r = sample
                excess = max(0, r * 0.6725 - 8)
                band = "High" if excess >= 10 else "Elevated" if excess else "Low"
                flood.update(
                    data_time=t + "Z",
                    url=f"/api/v1/environment/downloads/{row['id']}",
                    text=f"{band} simulated excess · {excess:.2f} mm from {r} mm of hourly model rainfall at 65% sealed surface and 8 mm/h drainage.",
                )
        sections.append(flood)
        snapshot = {
            "generated_at": stamp,
            "disclaimer": DISCLAIMER,
            "sections": sections,
        }
        return read(
            "SELECT accounts.save_report(:key,CAST(:payload AS jsonb)) AS id",
            key=key,
            payload=json.dumps(snapshot),
        )["id"]


def pdf(report):
    stream = BytesIO()
    doc = SimpleDocTemplate(
        stream,
        pagesize=(595, 842),
        leftMargin=40,
        rightMargin=40,
        topMargin=86,
        bottomMargin=43,
        title="UrbanTwin | Bengaluru study",
    )

    def header(canvas, doc):
        canvas.setFillColor(colors.HexColor("#42162b"))
        canvas.rect(0, 775, 595, 67, fill=1, stroke=0)
        canvas.setFillColor(colors.HexColor("#ffefd6"))
        canvas.setFont("Helvetica-Bold", 18)
        canvas.drawString(40, 810, "UrbanTwin   /   Bengaluru study")
        canvas.setFont("Helvetica", 9)
        canvas.drawString(40, 790, "Generated " + report["generated_at"])
        canvas.setFillColor(colors.HexColor("#5d3546"))
        canvas.drawRightString(552, 22, f"UrbanTwin AI     /     {doc.page}")

    title = ParagraphStyle(
        "heading",
        fontName="Helvetica-Bold",
        fontSize=12,
        leading=15,
        textColor=colors.HexColor("#721c40"),
    )
    body = ParagraphStyle("body", fontSize=10, leading=13, spaceBefore=3)
    meta = ParagraphStyle(
        "meta",
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#694856"),
        spaceBefore=3,
    )
    story = []
    for item in report["sections"]:
        evidence = "  ·  ".join(
            str(item[k]) for k in ("source", "data_time", "url") if item.get(k)
        )
        story.append(
            KeepTogether(
                [
                    Paragraph(escape(item["title"]), title),
                    Paragraph(escape(item["text"]), body),
                    Paragraph(escape(evidence), meta),
                    Spacer(1, 11),
                ]
            )
        )
    story.append(Paragraph(escape(report["disclaimer"]), meta))
    doc.build(story, onFirstPage=header, onLaterPages=header)
    return stream.getvalue()


def export(report, report_id, fmt):
    if fmt == "pdf":
        data = pdf(report)
        mime = "application/pdf"
    elif fmt == "csv":
        output = StringIO()
        writer = csv.writer(output)
        columns = ["title", "text", "source", "data_time", "url"]
        writer.writerow(["generated_at", *columns, "disclaimer"])
        for item in report["sections"]:
            writer.writerow(
                [
                    report["generated_at"],
                    *(item.get(k) for k in columns),
                    report["disclaimer"],
                ]
            )
        data = output.getvalue().encode("utf-8-sig")
        mime = "text/csv"
    else:
        data = json.dumps(report, ensure_ascii=False, indent=2)
        mime = "application/json"
    return Response(
        data,
        media_type=mime,
        headers={
            "Content-Disposition": f'attachment; filename="bengaluru-{report_id}.{fmt}"'
        },
    )
