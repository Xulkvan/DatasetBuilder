"""The agent roster must stay honest as subagents are added.

``scripts/check_agent_roster.py`` is the single source of truth for R1-R8; this
test runs it against the repository and exercises every rule on a throwaway
tree so a broken rule fails loudly instead of silently passing.
"""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location(
    "check_agent_roster", ROOT / "scripts" / "check_agent_roster.py")
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
# Python 3.13's dataclasses resolves ``sys.modules[cls.__module__]`` while
# processing ``@dataclass``, so the module must be registered before
# exec_module runs; an unregistered module there crashes with
# ``AttributeError: 'NoneType' object has no attribute '__dict__'``.
sys.modules[SPEC.name] = MODULE
try:
    SPEC.loader.exec_module(MODULE)
except BaseException:
    sys.modules.pop(SPEC.name, None)
    raise


def _agent_text(mode: str, description: str,
                permissions: list[tuple[str, str, str]] | None = None,
                hidden: bool = False) -> str:
    lines = ["---", f"mode: {mode}"]
    if description:
        lines.append(f"description: {description}")
    if hidden:
        lines.append("hidden: true")
    if permissions:
        lines.append("permissions:")
        for action, resource, effect in permissions:
            lines.append(f"  - action: {action}")
            lines.append(f"    resource: \"{resource}\"")
            lines.append(f"    effect: {effect}")
    lines.extend(["---", "", "Body."])
    return "\n".join(lines) + "\n"


def _roster(ids: list[str]) -> str:
    rows = "".join(f"| `{agent}` | x |\n" for agent in ids)
    return "| Agent | Use when |\n| --- | --- |\n" + rows


def _tree(tmp_path: Path, agents: dict[str, str], roster: list[str]) -> Path:
    root = tmp_path / "repo"
    agents_dir = root / ".opencode" / "agents"
    agents_dir.mkdir(parents=True)
    for agent_id, text in agents.items():
        (agents_dir / f"{agent_id}.md").write_text(text, encoding="utf-8")
    docs = root / "docs" / "agents"
    docs.mkdir(parents=True)
    (docs / "ROSTER.md").write_text(_roster(roster), encoding="utf-8")
    return root


def _orchestrator(allow: list[str]) -> str:
    permissions = [("edit", "*", "deny"), ("subagent", "*", "deny")]
    permissions += [("subagent", agent, "allow") for agent in allow]
    return _agent_text("primary", "Owns delivery.", permissions)


def _implementer(extra: list[tuple[str, str, str]] | None = None) -> str:
    permissions = [("subagent", "*", "deny")]
    permissions += extra or []
    return _agent_text(
        "subagent", "Use when a brief defines a change.", permissions)


def test_repo_roster_is_clean():
    assert MODULE.check(ROOT) == []


def test_repo_agents_are_parsed_with_real_frontmatter():
    agents = MODULE.load_agents(ROOT)
    assert MODULE.ORCHESTRATOR_ID in agents
    assert agents[MODULE.ORCHESTRATOR_ID].mode == "primary"
    subagents = {aid for aid, agent in agents.items()
                 if agent.mode in ("subagent", "all")}
    assert subagents == {
        "frontend-implementer",
        "backend-implementer",
        "researcher",
        "code-auditor",
        "visual-auditor",
        "security-auditor",
        "fixer",
    }


def test_clean_minimal_tree_has_no_findings(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["implementer"]),
        "implementer": _implementer(),
    }, ["implementer"])
    assert MODULE.check(root) == []


def test_orphan_subagent_is_reported(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator([]),
        "implementer": _implementer(),
    }, ["implementer"])
    findings = MODULE.check(root)
    assert any(f.startswith("R1") and "implementer" in f for f in findings)


def test_stale_allowlist_entry_is_reported(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["ghost"]),
    }, [])
    findings = MODULE.check(root)
    assert any(f.startswith("R2") and "ghost" in f for f in findings)


def test_recursive_subagent_is_reported(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["implementer"]),
        "implementer": _implementer([("subagent", "*", "allow")]),
    }, ["implementer"])
    findings = MODULE.check(root)
    assert any(f.startswith("R6") and "implementer" in f for f in findings)


def test_hidden_allowlisted_agent_is_reported(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["implementer"]),
        "implementer": _agent_text(
            "subagent", "Use when a brief defines a change.", hidden=True),
    }, ["implementer"])
    findings = MODULE.check(root)
    assert any(f.startswith("R7") and "implementer" in f for f in findings)


def test_primary_allowlisted_agent_is_reported(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["helper"]),
        "helper": _agent_text("primary", "Use when nothing."),
    }, ["helper"])
    findings = MODULE.check(root)
    assert any(f.startswith("R8") and "helper" in f for f in findings)


def test_description_contract_is_enforced(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["implementer"]),
        "implementer": _agent_text("subagent", "Does the thing."),
    }, ["implementer"])
    findings = MODULE.check(root)
    assert any(f.startswith("R5") and "Use when" in f for f in findings)


def test_description_length_limit_is_enforced(tmp_path):
    too_long = "Use when " + "a" * 300
    assert len(too_long) > MODULE.MAX_DESCRIPTION
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["implementer"]),
        "implementer": _agent_text("subagent", too_long),
    }, ["implementer"])
    findings = MODULE.check(root)
    assert any(f.startswith("R5") and "characters" in f for f in findings)


def test_missing_roster_row_is_reported(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["implementer"]),
        "implementer": _implementer(),
    }, [])
    findings = MODULE.check(root)
    assert any(f.startswith("R3") and "implementer" in f for f in findings)


def test_roster_row_for_missing_agent_is_reported(tmp_path):
    root = _tree(tmp_path, {
        "orchestrator": _orchestrator(["implementer"]),
        "implementer": _implementer(),
    }, ["implementer", "ghost"])
    findings = MODULE.check(root)
    assert any(f.startswith("R4") and "ghost" in f for f in findings)


def test_parser_rejects_indentation_it_cannot_read(tmp_path):
    text = "---\nmode: subagent\n  description: bad\n---\n"
    try:
        MODULE.parse_frontmatter(text)
    except MODULE.FrontmatterError as exc:
        assert "line 3" in str(exc)
    else:  # pragma: no cover - the assertion above is the point
        raise AssertionError("FrontmatterError was not raised")
