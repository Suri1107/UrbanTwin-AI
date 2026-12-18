"""Short, in-memory English commands for the native Windows installation."""
import subprocess
import sys
from pathlib import Path
from threading import BoundedSemaphore

from fastapi import HTTPException

HELPER = Path(__file__).resolve().parents[2] / ".local" / "UrbanTwinVoice.exe"
LIMIT = 16000 * 2 * 8
slots = BoundedSemaphore(2)


def available(request, environment):
    return bool(
        sys.platform == "win32"
        and environment != "production"
        and request.client
        and request.client.host in {"127.0.0.1", "::1"}
        and request.url.hostname in {"127.0.0.1", "::1", "localhost"}
        and HELPER.is_file()
    )


def decode(audio):
    if not 3200 <= len(audio) <= LIMIT or len(audio) % 2:
        raise HTTPException(422, "Invalid command length.")
    if not slots.acquire(blocking=False):
        raise HTTPException(503, "Speech engine busy.")
    try:
        result = subprocess.run(
            [str(HELPER)], input=audio, capture_output=True, timeout=10,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.returncode:
            raise HTTPException(503, "Windows speech recognition unavailable.")
        return {"command": result.stdout.decode("ascii").strip()}
    except (OSError, subprocess.TimeoutExpired):
        raise HTTPException(503, "Local speech engine unavailable.") from None
    finally:
        slots.release()
