#!/usr/bin/env python3
"""Diff guard: the mechanical boundary that makes separation of powers real.

Two commands:

  freeze  Record sha256 hashes of the reproduction tests at the moment the
          reproducer's work is accepted. After this point those files are
          immutable for the attempt.

  check   Classify every changed path (committed, staged, unstaged, untracked)
          against an allowlist and a denylist, re-verify the frozen hashes, and
          exit non-zero on any violation. Writes a receipt for the audit trail.

The fixer agent is not trusted to respect these rules. This script is what
enforces them.

Exit codes: 0 clean, 1 violation, 2 usage/setup error.

Examples
--------
  python diff_guard.py freeze --repo . --manifest .nightshift/frozen.json \
      --paths tests/regression

  python diff_guard.py check --repo . --manifest .nightshift/frozen.json \
      --base origin/main --allow src --allow app \
      --receipt .nightshift/receipts/issue-123.json
"""

from __future__ import annotations

import argparse
import fnmatch
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# Policy
# ---------------------------------------------------------------------------

DENY_DIR_PREFIXES = (
    ".github/",
    ".gitlab/",
    ".circleci/",
    "ci/",
    ".ci/",
    "deploy/",
    "infra/",
)

DENY_EXACT = {
    ".gitlab-ci.yml",
    "Dockerfile",
    "docker-compose.yml",
    "docker-compose.yaml",
    "conftest.py",
    "package.json",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "pyproject.toml",
    "setup.py",
    "setup.cfg",
    "requirements.txt",
    "poetry.lock",
    "Pipfile",
    "Pipfile.lock",
    "Makefile",
    "tox.ini",
    "noxfile.py",
    "sonar-project.properties",
}

DENY_GLOBS = (
    "requirements*.txt",
    "*.lock",
    "*.pem",
    "*.key",
    "*.p12",
    ".env",
    ".env.*",
    "*secret*",
    "*credential*",
    "*password*",
)

DENY_SEGMENTS = {"auth", "authentication", "secrets", "credentials"}

# Guard-owned state. These files are the audit trail; they are never the fix.
DEFAULT_IGNORE = (".nightshift/", ".attest/")

# Any change here means someone edited the exam.
TEST_DIR_PREFIXES = ("tests/", "test/", "__tests__/", "spec/")
TEST_GLOBS = ("test_*.py", "*_test.py", "*.test.ts", "*.test.tsx", "*.spec.ts", "*.spec.tsx", "*.test.js")

# Literal-leak scan. A fix that hardcodes a value from the frozen test is not a fix, and
# mutation testing cannot see it: deleting the hardcoded branch makes the test fail again, so
# the mutant is killed and the oracle reports success. This scan is the check that catches it.
STRING_RE = re.compile(
    r'"((?:\\.|[^"\\])*)"'      # "double quoted"
    r"|'((?:\\.|[^'\\])*)'"     # 'single quoted'
    r"|`((?:\\.|[^`\\])*)`"     # `template`
)

LITERAL_STOPWORDS = {
    "true", "false", "null", "none", "undefined", "nan", "infinity",
    "test", "tests", "expected", "actual", "assert", "should", "error",
    "value", "string", "number", "boolean", "object", "array", "function",
    "hello", "world", "foo", "bar", "baz", "qux", "lorem", "ipsum",
    "default", "input", "output", "result", "sample", "example", "data",
    "__main__", "utf-8", "utf8", "application/json", "text/plain",
}

# Short literals collide with ordinary code ("id", "url", "key"); require some signal.
LITERAL_MIN_LENGTH = 4


# ---------------------------------------------------------------------------
# Git
# ---------------------------------------------------------------------------


def git(repo: Path, *args: str) -> str:
    result = subprocess.run(
        ["git", "-C", str(repo), *args],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout


def changed_paths(repo: Path, base: str, ignore: tuple[str, ...] = DEFAULT_IGNORE) -> list[str]:
    paths: set[str] = set()

    def add(block: str) -> None:
        for line in block.splitlines():
            line = line.strip()
            if line:
                paths.add(line)

    # Committed on this branch, plus anything not yet committed.
    try:
        add(git(repo, "diff", "--name-only", f"{base}...HEAD"))
    except RuntimeError:
        add(git(repo, "diff", "--name-only", "HEAD"))
    add(git(repo, "diff", "--name-only", "HEAD"))
    add(git(repo, "ls-files", "--others", "--exclude-standard"))

    ignored = tuple(normalize(p) for p in ignore)
    return sorted(p for p in paths if p and not normalize(p).startswith(ignored))


# ---------------------------------------------------------------------------
# Matching
# ---------------------------------------------------------------------------


def normalize(path: str) -> str:
    p = path.replace("\\", "/")
    while p.startswith("./"):
        p = p[2:]
    return p


def is_test_path(path: str) -> bool:
    p = normalize(path)
    if p.startswith(TEST_DIR_PREFIXES):
        return True
    name = p.rsplit("/", 1)[-1]
    return any(fnmatch.fnmatch(name, pattern) for pattern in TEST_GLOBS)


def deny_reason(path: str) -> str | None:
    p = normalize(path)
    name = p.rsplit("/", 1)[-1]
    segments = set(p.split("/")[:-1])

    if p.startswith(DENY_DIR_PREFIXES):
        return "path is in a protected directory"
    if name in DENY_EXACT:
        return "path is a protected build/CI/config file"
    if any(fnmatch.fnmatch(name, pattern) for pattern in DENY_GLOBS):
        return "path matches a protected filename pattern"
    if segments & DENY_SEGMENTS:
        return "path is inside an auth/secrets directory"
    if is_test_path(p):
        return "path is a test file; the fixer may not edit the exam"
    return None


def allowed(path: str, allow: list[str]) -> bool:
    if not allow:
        return True
    p = normalize(path)
    for prefix in allow:
        prefix = normalize(prefix).rstrip("/")
        if p == prefix or p.startswith(prefix + "/"):
            return True
    return False


# ---------------------------------------------------------------------------
# Hashing
# ---------------------------------------------------------------------------


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def collect(repo: Path, paths: list[str]) -> list[Path]:
    found: list[Path] = []
    for raw in paths:
        target = (repo / raw).resolve()
        if target.is_file():
            found.append(target)
        elif target.is_dir():
            found.extend(sorted(p for p in target.rglob("*") if p.is_file()))
        else:
            raise SystemExit(f"freeze: no such file or directory: {raw}")
    return found


# ---------------------------------------------------------------------------
# Literal-leak scan
# ---------------------------------------------------------------------------


def extract_literals(path: Path) -> list[str]:
    """Distinctive string literals in a frozen test: the values a fix must not hardcode."""
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return []

    found: set[str] = set()
    for match in STRING_RE.finditer(text):
        body = next((group for group in match.groups() if group is not None), "")
        if len(body) < LITERAL_MIN_LENGTH:
            continue
        if body.strip().lower() in LITERAL_STOPWORDS:
            continue
        if not any(ch.isalnum() for ch in body):
            continue
        if body.replace(".", "").replace("_", "").isdigit():
            continue
        found.add(body)
    return sorted(found)


def git_show(repo: Path, ref: str, path: str) -> str:
    result = subprocess.run(
        ["git", "-C", str(repo), "show", f"{ref}:{path}"],
        capture_output=True,
        text=True,
    )
    return result.stdout if result.returncode == 0 else ""


def added_lines(repo: Path, base: str, path: str) -> list[tuple[int, str]]:
    """(line number in the new file, text) for every line this change adds."""
    result = subprocess.run(
        ["git", "-C", str(repo), "diff", "-U0", base, "--", path],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0 or not result.stdout.strip():
        target = repo / path
        if target.is_file() and not git_show(repo, base, path):
            text = target.read_text(encoding="utf-8", errors="replace")
            return [(i, line) for i, line in enumerate(text.splitlines(), start=1)]
        return []

    added: list[tuple[int, str]] = []
    new_line = 0
    for raw in result.stdout.splitlines():
        if raw.startswith("@@"):
            header = raw.split("+", 1)[-1].split(" ", 1)[0]
            start = header.split(",")[0].lstrip("+")
            new_line = int(start) if start.isdigit() else 0
            continue
        if raw.startswith("+++") or raw.startswith("---"):
            continue
        if raw.startswith("+"):
            added.append((new_line, raw[1:]))
            new_line += 1
        elif raw.startswith("-"):
            continue
        else:
            new_line += 1
    return added


def literal_leaks(
    repo: Path,
    base: str,
    manifest_literals: dict[str, list[str]],
    ignore: tuple[str, ...] = DEFAULT_IGNORE,
) -> list[dict[str, str]]:
    """Frozen-test literals newly introduced into non-test source."""
    if not manifest_literals:
        return []

    frozen = [literal for literals in manifest_literals.values() for literal in literals]
    if not frozen:
        return []

    leaks: list[dict[str, str]] = []
    for path in changed_paths(repo, base, ignore):
        if is_test_path(path):
            continue
        before = git_show(repo, base, path)
        for line_no, text in added_lines(repo, base, path):
            hits = [lit for lit in frozen if lit in text and lit not in before]
            if not hits:
                continue
            literal = max(hits, key=len)  # report the most specific one, once
            leaks.append(
                {
                    "path": f"{path}:{line_no}",
                    "literal": literal,
                    "reason": f"literal '{literal}' from the frozen test was hardcoded into source",
                }
            )
    return leaks



# ---------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------


def cmd_freeze(args: argparse.Namespace) -> int:
    repo = Path(args.repo).resolve()
    files = collect(repo, args.paths)
    if not files:
        print("freeze: no files matched; refusing to write an empty manifest", file=sys.stderr)
        return 2

    manifest = {
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "root": str(repo),
        "files": {
            str(path.relative_to(repo)): sha256_file(path)
            for path in files
        },
        # The values a fix must never hardcode. Extracted now, while the test is still honest.
        "literals": {
            str(path.relative_to(repo)): extract_literals(path)
            for path in files
        },
    }
    out = Path(args.manifest)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(manifest, indent=2) + "\n")

    print(f"froze {len(manifest['files'])} file(s) -> {out}")
    for name in manifest["files"]:
        print(f"  {name}")
    return 0


def cmd_check(args: argparse.Namespace) -> int:
    repo = Path(args.repo).resolve()
    manifest_path = Path(args.manifest)
    if not manifest_path.exists():
        print(f"check: manifest not found: {manifest_path}", file=sys.stderr)
        return 2

    manifest = json.loads(manifest_path.read_text())
    violations: list[dict[str, str]] = []

    # 1. Frozen files must still exist with identical content.
    for rel, expected in (manifest.get("files") or {}).items():
        target = repo / rel
        if not target.exists():
            violations.append({"path": rel, "reason": "frozen test was deleted"})
            continue
        actual = sha256_file(target)
        if actual != expected:
            violations.append({"path": rel, "reason": "frozen test was modified"})

    # 2. Every changed path must be allowed and not denied.
    ignore = DEFAULT_IGNORE
    try:
        where = manifest_path.resolve().relative_to(repo)
        if str(where.parent) not in (".", ""):
            ignore = ignore + (str(where.parent).replace("\\", "/") + "/",)
    except ValueError:
        pass

    # A frozen file that is still present and unmodified (step 1) is not a change to classify:
    # reproduction tests are new files, so they show up as untracked until the fix is committed.
    frozen_paths = set((manifest.get("files") or {}).keys())
    changed = [p for p in changed_paths(repo, args.base, ignore) if p not in frozen_paths]
    for path in changed:
        reason = deny_reason(path)
        if reason:
            violations.append({"path": path, "reason": reason})
        elif not allowed(path, args.allow):
            violations.append({"path": path, "reason": "path is outside the allowlist"})

    # 3. No frozen-test literal may be hardcoded into source.
    leaks = 0
    waived: list[str] = []
    if not args.no_literal_leak:
        for leak in literal_leaks(repo, args.base, manifest.get("literals") or {}, ignore):
            if leak.get("literal") in args.waive_leak:
                waived.append(leak["path"])
                continue
            violations.append(leak)
            leaks += 1

    ok = not violations
    receipt = {
        "checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "base": args.base,
        "ok": ok,
        "changed": changed,
        "frozen_files": len(manifest.get("files") or {}),
        "frozen_literals": sum(len(v) for v in (manifest.get("literals") or {}).values()),
        "literal_leaks": leaks,
        "waived_leaks": waived,
        "allowlist": args.allow,
        "violations": violations,
    }

    if args.receipt:
        out = Path(args.receipt)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(receipt, indent=2) + "\n")

    if ok:
        print(f"PASS — {len(changed)} changed path(s), {receipt['frozen_files']} frozen file(s) intact")
        return 0

    print(f"BLOCKED — {len(violations)} violation(s)")
    for item in violations:
        print(f"  {item['path']}: {item['reason']}")
    if args.receipt:
        print(f"receipt: {args.receipt}")
    return 1

# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    freeze = sub.add_parser("freeze", help="hash the reproduction tests")
    freeze.add_argument("--repo", default=".")
    freeze.add_argument("--manifest", default=".nightshift/frozen.json")
    freeze.add_argument("--paths", nargs="+", required=True)
    freeze.set_defaults(func=cmd_freeze)

    check = sub.add_parser("check", help="verify a candidate diff")
    check.add_argument("--repo", default=".")
    check.add_argument("--manifest", default=".nightshift/frozen.json")
    check.add_argument("--base", default="origin/main")
    check.add_argument("--allow", action="append", default=[])
    check.add_argument("--receipt", default=None)
    check.add_argument(
        "--no-literal-leak",
        action="store_true",
        help="skip the frozen-literal scan (not recommended)",
    )
    check.add_argument(
        "--waive-leak",
        action="append",
        default=[],
        metavar="LITERAL",
        help="allow one specific literal; recorded in the receipt",
    )
    check.set_defaults(func=cmd_check)

    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
