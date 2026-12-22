"""Velxio's own MCP server (stdio), with ESP32 builds sent to the local container.

Upstream's compile_project calls arduino-cli on the machine the MCP server runs on,
with an ESP32 core that neither this computer nor the Velxio image has. Velxio's
editor builds ESP32 sketches with ESP-IDF inside the container instead. This launcher
imports the unmodified server and points ESP32 compiles at that same build API, so
MCP and the editor's Run button use one toolchain and one build cache.
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, os.environ.get("VELXIO_SRC", str(Path(__file__).resolve().parent)) + "/backend")

import httpx  # noqa: E402
from app.mcp import server  # noqa: E402

BASE = os.environ.get("VELXIO_URL", "http://127.0.0.1:3080")
upstream_compile = server._arduino.compile


async def compile_(files, board_fqbn="arduino:avr:uno", **kw):
    if not board_fqbn.startswith("esp32:"):
        return await upstream_compile(files, board_fqbn, **kw)
    body = dict(files=files, board_fqbn=board_fqbn, for_hardware=bool(kw.get("for_hardware")))
    async with httpx.AsyncClient(timeout=1200) as http:
        reply = await http.post(f"{BASE}/api/compile/", json=body)
        reply.raise_for_status()
        return reply.json()


server._arduino.compile = compile_

if __name__ == "__main__":
    server.mcp.run(transport="stdio")
