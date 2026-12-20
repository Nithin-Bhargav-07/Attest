#!/usr/bin/env bash
# attest CLI wrapper: uses the Omega-capable Node when the Homebrew keg is present.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -d /opt/homebrew/opt/node@22/bin ]; then
  export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
fi
exec npx tsx src/cli.ts "$@"
