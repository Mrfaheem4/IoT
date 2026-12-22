#!/usr/bin/env bash
# Velxio's MCP server over stdio, from the source checkout and its virtual environment.
set -euo pipefail
export VELXIO_SRC="${VELXIO_SRC:-/home/home/Documents/work/JS/velxio}"
exec "$VELXIO_SRC/backend/.venv-mcp/bin/python" "$(dirname "$(readlink -f "$0")")/mcp_server_local.py"
