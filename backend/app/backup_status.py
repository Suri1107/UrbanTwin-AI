"""Local backup checks shared by the owner dashboard and hourly worker."""
import hashlib
import re
import sys
from pathlib import Path
from time import time

ROOT = Path(__file__).resolve().parents[2] / ".local"
ARCHIVE = "urbantwin.pgdump"


def modified(path):
    try:
        return path.stat().st_mtime if path.is_file() else None
    except OSError:
        return None


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def inspect_backup(root=ROOT):
    report = dict(state="Missing", verified=None, size=None, tables=None,
                  heartbeat=modified(root / "backup-worker.txt"),
                  failure=modified(root / "backup-failed.txt"))
    try:
        markers = sorted((root / "backups").glob("*/verified.sha256"))
        if not markers:
            return report
        marker = markers[-1]
        archive = marker.parent / ARCHIVE
        if not archive.is_file():
            return report
        expected = marker.read_text(encoding="ascii").strip()
        if expected != f"{checksum(archive)}  {ARCHIVE}":
            return {**report, "state": "Checksum mismatch"}
        verified = marker.stat().st_mtime
        report.update(verified=verified, size=archive.stat().st_size, state="Verified")
        count = marker.parent / "verified-tables.txt"
        if count.is_file():
            value = count.read_text(encoding="ascii").strip()
            if re.fullmatch(r"[1-9][0-9]{0,5}", value):
                report["tables"] = int(value)
        if report["failure"] and report["failure"] <= verified:
            report["failure"] = None
        return report
    except (OSError, UnicodeError):
        return {**report, "state": "Unreadable"}


def needs_backup(report, now):
    return (report["state"] != "Verified" or bool(report["failure"])
            or not 0 <= now - report["verified"] < 86400)


if __name__ == "__main__":
    sys.exit(int(needs_backup(inspect_backup(), time())))
