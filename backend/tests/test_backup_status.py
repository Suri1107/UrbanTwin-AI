import hashlib

from app.backup_status import ARCHIVE, inspect_backup, needs_backup


def test_worker_replaces_broken_or_overdue_backup(tmp_path):
    folder = tmp_path / "backups" / "20261218-120000-000"
    folder.mkdir(parents=True)
    assert needs_backup(inspect_backup(tmp_path), 0)
    archive = folder / ARCHIVE
    archive.write_bytes(b"test")
    marker = folder / "verified.sha256"
    marker.write_text(hashlib.sha256(b"test").hexdigest() + "  " + ARCHIVE + "\n")
    (folder / "verified-tables.txt").write_text("42")
    now = marker.stat().st_mtime
    report = inspect_backup(tmp_path)
    assert report["tables"] == 42 and report["size"] == 4
    assert not needs_backup(report, now)
    assert needs_backup(report, now + 86400)
    assert needs_backup(report, now - 2)
    archive.write_bytes(b"tEst")
    damaged = inspect_backup(tmp_path)
    assert damaged["state"] == "Checksum mismatch"
    assert needs_backup(damaged, now)
    archive.unlink()
    assert inspect_backup(tmp_path)["state"] == "Missing"


def test_unreadable_marker_and_failed_verification(tmp_path):
    folder = tmp_path / "backups" / "20261218-120000-000"
    folder.mkdir(parents=True)
    (folder / ARCHIVE).write_bytes(b"test")
    (folder / "verified.sha256").write_bytes(b"\xff")
    assert inspect_backup(tmp_path)["state"] == "Unreadable"
    assert needs_backup({"state":"Verified", "verified":10, "failure":12}, 15)
