"""Generate private local Compose credentials without changing existing values."""
import os
import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[1]
env_file = root / ".env"
if not env_file.exists():
    try:
        with env_file.open("x", encoding="utf-8") as handle:
            handle.write("WEB_PORT=5173\nAPI_PORT=8000\nURBANTWIN_ENV=development\n")
    except FileExistsError:
        pass

with env_file.open("r+", encoding="utf-8") as handle:
    contents = handle.read()
    lines = contents.splitlines()
    for key in ("DB_ADMIN_PASSWORD", "DB_READER_PASSWORD", "DB_ENV_WRITER_PASSWORD"):
        matches = [i for i, line in enumerate(lines) if line.startswith(key + "=")]
        if len(matches) > 1:
            raise SystemExit(f"Multiple entries for {key} in .env. Resolve them before setup.")
        if matches and lines[matches[0]].split("=", 1)[1].strip():
            continue
        entry = f"{key}={secrets.token_hex(32)}"
        if matches:
            lines[matches[0]] = entry
        else:
            lines.append(entry)
    result = "\n".join(lines) + "\n"
    if contents != result:
        handle.seek(0)
        handle.write(result)
        handle.truncate()
if os.name == "posix":
    env_file.chmod(0o600)
print("Local database credentials configured in .env.")
