#!/usr/bin/env python3
"""Build and compile the simulated scale through Velxio's MCP server (stdio).

    <velxio>/backend/.venv-mcp/bin/python simulations/velxio/build_sensor.py [prefix] [-o out.vlx]

The parts, wires and sketch come from firmware/velxio/make-vlx.js, so there is
one definition of the circuit. Tools used: create_circuit, compile_project,
export_vlx, import_vlx and export_wokwi_json.
"""
import argparse
import asyncio
import json
import subprocess
import sys
import time
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
FQBN = "esp32:esp32:esp32"


def unwrap(result):
    text = "".join(c.text for c in result.content if c.type == "text")
    if result.isError:
        raise RuntimeError(text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


def circuit_args(vlx):
    board = vlx["boards"][0]
    parts = [dict(id=board["id"], type="wokwi-esp32-devkit-v1", left=board["x"], top=board["y"])]
    parts += [dict(id=c["id"], type="wokwi-" + c["metadataId"], left=c["x"], top=c["y"], attrs=c["properties"])
              for c in vlx["components"]]
    wires = [dict(from_part=w["start"]["componentId"], from_pin=w["start"]["pinName"],
                  to_part=w["end"]["componentId"], to_pin=w["end"]["pinName"], color=w["color"])
             for w in vlx["wires"]]
    return dict(board_fqbn=FQBN, components=parts, connections=wires)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("prefix", nargs="?", default="ecs-demo-0000000000")
    ap.add_argument("-o", "--out", default=str(HERE / "out" / "ecs-scale-mcp.vlx"))
    ap.add_argument("--no-compile", action="store_true")
    a = ap.parse_args()

    vlx = json.loads(subprocess.check_output(["node", str(ROOT / "firmware/velxio/make-vlx.js"), a.prefix]))
    files = vlx["fileGroups"]["group-esp32"]

    server = StdioServerParameters(command=str(HERE / "mcp-server.sh"))
    async with stdio_client(server) as (r, w), ClientSession(r, w) as s:
        info = await s.initialize()
        tools = [t.name for t in (await s.list_tools()).tools]
        print(f"MCP server {info.serverInfo.name}, tools: {', '.join(tools)}")

        circuit = unwrap(await s.call_tool("create_circuit", circuit_args(vlx)))
        print(f"create_circuit: {len(circuit['components'])} parts, {len(circuit['connections'])} wires")

        if not a.no_compile:
            t0 = time.time()
            res = unwrap(await s.call_tool("compile_project", dict(files=files, board=FQBN)))
            size = len(res.get("binary_content") or "") * 3 // 4
            print(f"compile_project: success={res.get('success')} image={size} bytes in {time.time() - t0:.0f} s")
            if not res.get("success"):
                print((res.get("error") or "") + "\n" + (res.get("stderr") or "")[-3000:], file=sys.stderr)
                return 1

        out = unwrap(await s.call_tool("export_vlx", dict(circuit=circuit, files=files, name="ecs-scale-mcp")))
        project = out if isinstance(out, dict) else json.loads(out)
        back = unwrap(await s.call_tool("import_vlx", dict(vlx_json=json.dumps(project))))
        assert back["circuit"]["connections"] == circuit["connections"], "wires changed in the round trip"
        assert back["files"] == files, "sketch changed in the round trip"
        wokwi = unwrap(await s.call_tool("export_wokwi_json", dict(circuit=circuit)))
        print(f"export_vlx round trip ok; export_wokwi_json: {len(wokwi['parts'])} parts")

        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text(json.dumps(project, indent=2) + "\n")
        print("wrote", a.out)


sys.exit(asyncio.run(main()))
