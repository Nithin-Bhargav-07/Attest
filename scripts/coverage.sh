#!/usr/bin/env bash
# Run every test under tests/ with V8 coverage mapped back to app/src/*.ts, and write coverage/lcov.info
# for SonarQube Cloud. bash 3.2 compatible (macOS).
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
rm -rf coverage
mkdir -p coverage
exec npx c8 --reporter=lcov --reporter=text --reports-dir=coverage \
  --include='app/src/**' --all npx tsx --test "${files[@]}"
