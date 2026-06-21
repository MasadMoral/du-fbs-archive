#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

PID=$(lsof -t -i:${PORT:-5000} 2>/dev/null)
if [ -n "$PID" ]; then
    kill "$PID" 2>/dev/null
    echo "Killed old server (PID $PID)"
    sleep 1
fi

bash run.sh
