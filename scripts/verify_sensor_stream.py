"""Verify new committed sensor events and SSE resume through the web proxy."""

import json
import time
from urllib.request import Request, urlopen

BASE = "http://127.0.0.1:5173/api/v1/sensors"


def next_frame(after, last_id=None):
    headers = {} if last_id is None else {"Last-Event-ID": str(last_id)}
    deadline = time.monotonic() + 30
    with urlopen(
        Request(f"{BASE}/events?after={after}", headers=headers), timeout=15
    ) as response:
        assert response.headers.get_content_type() == "text/event-stream"
        for chunk in response:
            if time.monotonic() > deadline:
                raise AssertionError("Sensor clock produced no frame within 30 seconds")
            if chunk.startswith(b"id:"):
                event_id = int(chunk[3:])
            if chunk.startswith(b"data:"):
                frame = json.loads(chunk[5:])
                assert frame["tick"] == event_id
                return frame
    raise AssertionError("Sensor stream closed without an event")


if __name__ == "__main__":
    with urlopen(BASE, timeout=8) as response:
        initial = json.load(response)
    frame = next_frame(initial["tick"])
    assert frame["tick"] == initial["tick"] + 1 and len(frame["devices"]) == 7
    resumed = next_frame(0, frame["tick"])
    assert resumed["tick"] == frame["tick"] + 1
    print(
        "Verified two new committed sensor ticks and Last-Event-ID resume:",
        frame["tick"],
        resumed["tick"],
    )
