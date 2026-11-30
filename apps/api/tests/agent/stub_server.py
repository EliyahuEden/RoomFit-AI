"""The stub model API over real HTTP, for browser tests. FOR TESTS ONLY.

The application connects to it with the real SDK. What it "decides" is a fixed
script chosen by words in the request, so it demonstrates nothing about a model.

    python -m tests.agent.stub_server 8111
"""

import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from tests.agent.stub_api import calls, says, submit, tool_use


def reply_to(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    request = str(body["messages"][0]["content"]).lower()
    turn = sum(m["role"] == "assistant" for m in body["messages"])
    if "fail please" in request:
        return 529, {"type": "error", "error": {"type": "overloaded_error", "message": "stub"}}
    if "just reply" in request:
        return 200, says("What size is the desk? <b>not markup</b>")
    if "slow please" in request:
        time.sleep(3)
        return 200, calls(tool_use("check_fit"))
    steps = [
        calls(tool_use("get_room_scene")),
        calls(tool_use("remove_furniture", {"item": "f1"})),  # refused: no such tool
        calls(tool_use("move_furniture", {"item": "f1", "x_mm": 2000, "y_mm": 2000})),
        calls(submit("Move the shelf out of the corner", ("f1", "It frees up the corner."))),
    ]
    return 200, steps[min(turn, len(steps) - 1)]


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:  # readiness probe
        self._send(200, {"ok": True})

    def do_POST(self) -> None:
        length = int(self.headers.get("content-length", "0"))
        self._send(*reply_to(json.loads(self.rfile.read(length))))

    def _send(self, status: int, body: dict[str, Any]) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_: object) -> None:
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
