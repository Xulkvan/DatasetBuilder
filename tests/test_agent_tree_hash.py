"""The tree hash is what proves "the commit equals what was audited"."""
from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location(
    "agent_tree_hash", ROOT / "scripts" / "agent_tree_hash.py")
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def _git(repo: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=repo, check=True,
                   capture_output=True, text=True)


def _repo(tmp_path: Path) -> Path:
    repo = tmp_path / "repo"
    repo.mkdir()
    _git(repo, "init")
    _git(repo, "config", "user.email", "test@example.com")
    _git(repo, "config", "user.name", "test")
    (repo / "a.txt").write_text("one\n", encoding="utf-8")
    _git(repo, "add", "a.txt")
    _git(repo, "commit", "-m", "init")
    return repo


def test_hash_is_stable_for_an_unchanged_tree(tmp_path):
    repo = _repo(tmp_path)
    assert MODULE.tree_hash(repo) == MODULE.tree_hash(repo)


def test_hash_changes_with_tracked_content(tmp_path):
    repo = _repo(tmp_path)
    before = MODULE.tree_hash(repo)
    (repo / "a.txt").write_text("two\n", encoding="utf-8")
    assert MODULE.tree_hash(repo) != before


def test_hash_changes_with_an_untracked_file(tmp_path):
    repo = _repo(tmp_path)
    before = MODULE.tree_hash(repo)
    (repo / "new.txt").write_text("x\n", encoding="utf-8")
    assert MODULE.tree_hash(repo) != before


def test_hash_changes_with_a_deleted_file(tmp_path):
    repo = _repo(tmp_path)
    before = MODULE.tree_hash(repo)
    (repo / "a.txt").unlink()
    assert MODULE.tree_hash(repo) != before


def test_hash_sees_a_file_that_is_only_staged(tmp_path):
    repo = _repo(tmp_path)
    before = MODULE.tree_hash(repo)
    (repo / "staged.txt").write_text("x\n", encoding="utf-8")
    _git(repo, "add", "staged.txt")
    assert MODULE.tree_hash(repo) != before


def test_exclude_ignores_a_path_prefix(tmp_path):
    repo = _repo(tmp_path)
    (repo / "a.txt").write_text("two\n", encoding="utf-8")
    with_change = MODULE.tree_hash(repo)
    (repo / "evidence").mkdir()
    (repo / "evidence" / "gate.md").write_text("x\n", encoding="utf-8")
    assert MODULE.tree_hash(repo) != with_change
    assert MODULE.tree_hash(repo, ["evidence"]) == with_change
