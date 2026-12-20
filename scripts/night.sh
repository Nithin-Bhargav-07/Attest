#!/usr/bin/env bash
# The overnight crew. Supervised loop around Omega durable runs; safe to kill and start again.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -d /opt/homebrew/opt/node@22/bin ]; then
  export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
fi
mkdir -p runs

# caffeinate keeps the machine awake while this process lives; harmless if unavailable.
# `node --import tsx` runs the supervisor in this one process: no tsx/npx wrapper child to miss
# with a kill -9, so the durable-run crash recovery starts from the state on disk, as designed.
if command -v caffeinate >/dev/null 2>&1; then
  exec caffeinate -dimsu node --import tsx src/crew.ts
else
  exec node --import tsx src/crew.ts
fi
