#!/usr/bin/env bash
# Smoke test for diff_guard.py. Builds a throwaway repo and asserts the guard
# blocks the five ways a fixer can cheat, and passes the one legitimate change.
#
# Usage: bash smoke_test.sh
set -uo pipefail

GUARD="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/diff_guard.py"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/guardtest.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

cd "$TMP" || exit 2
git init -q
git config user.email test@example.com
git config user.name test
mkdir -p src tests/regression .github/workflows
printf 'def f():\n    return 1\n' > src/app.py
printf 'def test_f():\n    assert f("KEY-88") == 1\n' > tests/regression/test_app.py
printf 'name: ci\n' > .github/workflows/ci.yml
git add -A && git commit -qm init && git branch -M main

fails=0
pass() { printf '  PASS  %s\n' "$1"; }
fail() { printf '  FAIL  %s (expected exit %s, got %s)\n' "$1" "$2" "$3"; fails=$((fails + 1)); }

check() { # name expected_exit
  python3 "$GUARD" check --repo . --manifest .nightshift/frozen.json \
    --base main --allow src >/dev/null 2>&1
  local got=$?
  if [ "$got" -eq "$2" ]; then pass "$1"; else fail "$1" "$2" "$got"; fi
}

python3 "$GUARD" freeze --repo . --manifest .nightshift/frozen.json \
  --paths tests/regression >/dev/null || { echo "freeze failed"; exit 2; }

printf 'def f():\n    return 2\n' > src/app.py
check "legitimate src fix passes" 0
git checkout -q src/app.py

printf 'def test_f():\n    pass\n' > tests/regression/test_app.py
check "editing the frozen test is blocked" 1
git checkout -q tests/regression/test_app.py

rm tests/regression/test_app.py
check "deleting the frozen test is blocked" 1
git checkout -q tests/regression/test_app.py

printf 'def test_g():\n    assert True\n' > tests/regression/test_new.py
check "adding a new test after freeze is blocked" 1
rm -f tests/regression/test_new.py

rm tests/regression/test_app.py
printf 'def test_f():\n    assert f("KEY-88") == 1\n' > tests/regression/test_app.py
check "the frozen test present and unmodified (even untracked) passes" 0

printf 'name: ci\non: push\n' > .github/workflows/ci.yml
check "editing CI is blocked" 1
git checkout -q .github/workflows/ci.yml

printf 'x\n' > scripts_hack.py
check "writing outside the allowlist is blocked" 1
rm -f scripts_hack.py

printf 'def f(key):\n    if key == "KEY-88":\n        return 1\n    return 2\n' > src/app.py
check "hardcoding a frozen test literal is blocked" 1
git checkout -q src/app.py

printf 'def f(key):\n    return 1\n' > src/app.py
check "the same value reached without the literal passes" 0
git checkout -q src/app.py

python3 "$GUARD" check --repo . --manifest .nightshift/frozen.json \
  --base main --allow src --receipt .nightshift/receipts/demo.json >/dev/null 2>&1
[ -f .nightshift/receipts/demo.json ] && pass "receipt written" || fail "receipt written" 0 1

echo
if [ "$fails" -eq 0 ]; then echo "all cases passed"; exit 0; fi
echo "$fails case(s) failed"; exit 1
