#!/usr/bin/env bash
# Run every test file under tests/ (unit + regression). bash 3.2 compatible (macOS).
set -uo pipefail
cd "$(dirname "$0")/.."
if [ -d /opt/homebrew/opt/node@22/bin ]; then
  export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
fi
files=()
while IFS= read -r f; do files+=("$f"); done < <(find tests -name '*.test.ts' -type f | sort)
if [ "${#files[@]}" -eq 0 ]; then
  echo "no test files found" >&2
  exit 1
fi
exec npx tsx --test "${files[@]}"
