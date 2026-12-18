"""Bounded representations for public map files only."""
import gzip
import hashlib
from functools import lru_cache

from fastapi import Request, Response


@lru_cache(maxsize=6)
def _read(path, version):
    return path.read_bytes()


def file_bytes(path):
    stat = path.stat()
    return _read(path, (stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns))


def accepts_gzip(request):
    for part in request.headers.get("accept-encoding", "").lower().split(","):
        coding, _, params = part.strip().partition(";")
        if coding.strip() == "gzip":
            if not params:
                return True
            try:
                return float(params.strip().removeprefix("q=")) > 0
            except ValueError:
                return False
    return False


@lru_cache(maxsize=12)
def _representation(data, compress):
    encoded = gzip.compress(data, compresslevel=4, mtime=0) if compress else data
    return encoded, '"' + hashlib.sha256(encoded).hexdigest() + '"'


def public_json(request: Request, data: bytes):
    compress = accepts_gzip(request)
    body, tag = _representation(data, compress)
    headers = {"ETag": tag, "Cache-Control": "public, no-cache", "Vary": "Accept-Encoding"}
    validators = request.headers.get("if-none-match", "").split(",")
    if any(v.strip().removeprefix("W/") in (tag, "*") for v in validators):
        return Response(status_code=304, headers=headers)
    if compress:
        headers["Content-Encoding"] = "gzip"
    return Response(body, media_type="application/json", headers=headers)
