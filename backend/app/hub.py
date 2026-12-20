"""Aggregate reports and counters for outbound neighbourhood weather calls."""
import logging
import threading
from contextvars import ContextVar
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

meter_engine = ContextVar("meter_engine", default=None)
log = logging.getLogger(__name__)


def meter(provider):
    engine = meter_engine.get()
    if engine is not None:
        try:
            with engine.begin() as c:
                c.execute(text("SELECT accounts.meter(:p)"), {"p": provider})
        except SQLAlchemyError:
            log.warning("Weather call meter unavailable")


def start_reports(engine):
    stop = threading.Event()
    worker = None

    def run():
        while not stop.is_set():
            try:
                with engine.begin() as c:
                    c.execute(text("SELECT accounts.roll_report()"))
            except SQLAlchemyError:
                log.warning("Daily report refresh unavailable")
            stop.wait(3600)

    if engine is not None:
        worker = threading.Thread(target=run, daemon=True, name="urban-reports")
        worker.start()

    def shutdown():
        stop.set()
        if worker is not None and worker is not threading.current_thread():
            worker.join(timeout=5)

    return shutdown
