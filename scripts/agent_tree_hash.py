"""Hash the working tree so a commit can be proven to match what was audited.

The auditor writes the line this prints into its report; the orchestrator
recomputes it right before ``git add``. A different hash means something
changed after the audit and the delta must be audited again.

Only content is hashed — paths, their bytes and their deleted state. Nothing
is staged, stashed or written.

Usage::

    python scripts/agent_tree_hash.py --exclude docs/agents/runs --exclude <plan>

Exclusions are path prefixes relative to the repository root. The evidence
folder and the plan's progress row change after the audit, so they are excluded
by the caller.

Exit codes: 0 printed a hash, 2 not a git repository or git failed.
"""
from __future__ import annotations

import argparse
import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _git(root: Path, *args: str) -> bytes:
    result = subprocess.run(
        ["git", *args], cwd=root, capture_output=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(
            result.stderr.decode("utf-8", "replace").strip() or "git failed")
    return result.stdout


def _split_z(raw: bytes) -> list[str]:
    return [part.decode("utf-8", "surrogateescape")
            for part in raw.split(b"\0") if part]


def _excluded(path: str, excludes: list[str]) -> bool:
    for exclude in excludes:
        normalized = exclude.replace("\\", "/").rstrip("/")
        if not normalized:
            continue
        if path == normalized or path.startswith(normalized + "/"):
            return True
    return False


def changed_paths(root: Path) -> list[str]:
    paths: set[str] = set()
    paths.update(_split_z(_git(root, "ls-files", "-m", "-o", "--exclude-standard", "-z")))
    paths.update(_split_z(_git(root, "ls-files", "-d", "-z")))
    paths.update(_split_z(_git(root, "diff", "--cached", "--name-only", "-z")))
    return sorted(paths)


def tree_hash(root: Path = ROOT, excludes: list[str] | None = None) -> str:
    root = root.resolve()
    excludes = excludes or []
    manifest: list[str] = []
    for relative in changed_paths(root):
        if _excluded(relative, excludes):
            continue
        path = root / relative
        if path.is_file():
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            manifest.append(f"file {digest} {relative}")
        else:
            manifest.append(f"gone {relative}")
    payload = "\n".join(manifest).encode("utf-8", "surrogateescape")
    return "sha256:" + hashlib.sha256(payload).hexdigest()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", default=str(ROOT),
                        help="repository root (default: this script's parent)")
    parser.add_argument("--exclude", action="append", default=[],
                        metavar="PREFIX",
                        help="path prefix to ignore, repeatable")
    args = parser.parse_args(argv)
    try:
        print(tree_hash(Path(args.root), args.exclude))
    except (RuntimeError, OSError) as exc:
        print(f"agent tree hash: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
