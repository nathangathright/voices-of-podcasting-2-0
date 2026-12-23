#!/bin/sh

set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
VENV_PYTHON="$ROOT_DIR/.venv-diarization/bin/python"
SYSTEM_PYTHON=${PYTHON:-python3}

if [ -x "$VENV_PYTHON" ]; then
  exec "$VENV_PYTHON" "$ROOT_DIR/tools/podcasting20_leaderboard/diarize.py" "$@"
fi

exec "$SYSTEM_PYTHON" "$ROOT_DIR/tools/podcasting20_leaderboard/diarize.py" "$@"
