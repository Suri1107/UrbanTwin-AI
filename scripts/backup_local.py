"""Dump a consistent local snapshot, then verify a disposable restore."""

import hashlib
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

import psycopg
from psycopg import sql

BIN = Path(__file__).resolve().parents[1] / ".local" / "pgsql" / "bin"
TRANSIENT = ("accounts.sessions", "accounts.attempts")


def fingerprints(db):
    """Compare all persistent table rows, independent of physical row order."""
    db.execute("SET LOCAL TIME ZONE 'UTC'")
    tables = db.execute("""
        SELECT schemaname, tablename FROM pg_tables
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
          AND schemaname NOT LIKE 'pg_temp_%'
        ORDER BY 1,2
    """).fetchall()
    result = {}
    for schema, table in tables:
        name = f"{schema}.{table}"
        if name in TRANSIENT:
            continue
        query = sql.SQL("""
            SELECT sha256(convert_to(to_jsonb(t)::text,'UTF8'))
            FROM {} t ORDER BY 1
        """).format(sql.Identifier(schema, table))
        digest = hashlib.sha256()
        with db.cursor(name="verify_rows") as cursor:
            cursor.execute(query)
            for (row_hash,) in cursor:
                digest.update(row_hash)
        result[name] = digest.digest()
    return result


def backup(folder):
    archive = folder / "urbantwin.pgdump"
    if archive.exists():
        raise FileExistsError(archive)
    with psycopg.connect(dbname="urbantwin") as source:
        source.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        snapshot = source.execute("SELECT pg_export_snapshot()").fetchone()[0]
        subprocess.run([
            BIN / "pg_dump.exe", "-w", "-Fc", "--snapshot", snapshot,
            *[f"--exclude-table-data={name}" for name in TRANSIENT],
            "-f", archive, "urbantwin",
        ], check=True)
        expected = fingerprints(source)

    with archive.open("rb") as stream:
        before = hashlib.file_digest(stream, "sha256").hexdigest()
    # The only database removed is the one successfully created by this invocation.
    target = "urbantwin_check_" + uuid4().hex
    with psycopg.connect(dbname="postgres", autocommit=True) as admin:
        ident = sql.Identifier(target)
        admin.execute(sql.SQL("CREATE DATABASE {} TEMPLATE template0").format(ident))
        try:
            subprocess.run([
                BIN / "pg_restore.exe", "-w", "--single-transaction", "--exit-on-error",
                "-d", target, archive,
            ], check=True)
            with psycopg.connect(dbname=target) as restored:
                if fingerprints(restored) != expected:
                    raise RuntimeError("Restored contents differ from the source snapshot")
                if restored.execute("""
                    SELECT EXISTS (SELECT FROM accounts.sessions)
                        OR EXISTS (SELECT FROM accounts.attempts)
                        OR has_table_privilege('urbantwin_reader','accounts.owner','INSERT')
                        OR has_table_privilege('urbantwin_reader','accounts.activity','SELECT')
                        OR has_table_privilege('urbantwin_reader','urban.users','SELECT')
                """).fetchone()[0]:
                    raise RuntimeError("Unexpected sessions or private table access")
        finally:
            admin.execute(sql.SQL("DROP DATABASE {}").format(ident))

    with archive.open("rb") as stream:
        checksum = hashlib.file_digest(stream, "sha256").hexdigest()
    if checksum != before:
        raise RuntimeError("Archive changed during verification")
    (folder / "verified-tables.txt").write_text(str(len(expected)), encoding="ascii")
    pending = folder / "pending.sha256"
    pending.write_text(f"{checksum}  {archive.name}\n", encoding="ascii")
    pending.replace(folder / "verified.sha256")
    print(f"Verified {len(expected)} tables and private access checks. Archive: {archive}")


if __name__ == "__main__":
    backup(Path(sys.argv[1]))
