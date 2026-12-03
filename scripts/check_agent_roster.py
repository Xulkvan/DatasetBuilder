"""Keep the agent roster, the orchestrator allow-list and the files in sync.

The orchestrator can only launch agents that appear in its ``subagent``
allow-list, and OpenCode routes by ``description``. That is three places to
forget. This check fails loudly instead of letting an agent sit unused.

Rules (all must hold):

R1  every ``mode: subagent|all`` agent is allowed by the orchestrator
R2  every allow-listed id exists as a file (built-ins excluded)
R3  every subagent has a row in ``docs/agents/ROSTER.md``
R4  the roster has no row for an agent that does not exist
R5  a subagent description starts with "Use when" and is <= 300 characters
R6  no subagent may allow ``subagent: "*"`` (only the orchestrator delegates)
R7  an allow-listed agent is not ``hidden: true`` (hidden agents are not routed)
R8  an allow-listed agent is ``mode: subagent`` or ``mode: all``

Exit codes: 0 clean, 1 violations, 2 frontmatter that this parser cannot read.

The parser is deliberately a small YAML subset — the repository has no PyYAML
and a test dependency is not worth adding for seven files. It reads top-level
``key: value`` scalars and one level of ``- key: value`` list items, which is
exactly what agent frontmatter uses. Anything else raises with a line number.
"""
from __future__ import annotations

import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AGENTS_DIR = Path(".opencode") / "agents"
ORCHESTRATOR_ID = "orchestrator"
ROSTER_PATH = Path("docs") / "agents" / "ROSTER.md"
BUILTIN_SUBAGENTS = frozenset({"general", "explore"})
MAX_DESCRIPTION = 300
VALID_MODES = frozenset({"primary", "subagent", "all"})


class FrontmatterError(ValueError):
    """The frontmatter uses YAML this check cannot read."""


@dataclass
class Agent:
    id: str
    mode: str
    description: str
    permissions: list[dict[str, str]] = field(default_factory=list)
    hidden: bool = False
    path: Path | None = None


def _scalar(raw: str) -> object:
    raw = raw.strip()
    if len(raw) >= 2 and raw.startswith('"') and raw.endswith('"'):
        return raw[1:-1].replace('\\"', '"')
    if len(raw) >= 2 and raw.startswith("'") and raw.endswith("'"):
        return raw[1:-1].replace("''", "'")
    if raw in ("true", "True"):
        return True
    if raw in ("false", "False"):
        return False
    return raw


def parse_frontmatter(text: str) -> dict[str, object]:
    """Parse the YAML subset used by agent frontmatter."""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        raise FrontmatterError("missing opening '---'")
    try:
        end = next(i for i in range(1, len(lines)) if lines[i].strip() == "---")
    except StopIteration:
        raise FrontmatterError("missing closing '---'") from None

    data: dict[str, object] = {}
    i = 1
    while i < end:
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        if line[:1].isspace():
            raise FrontmatterError(f"line {i + 1}: unexpected indentation")
        match = re.match(r"^([A-Za-z0-9_.-]+):(.*)$", line)
        if match is None:
            raise FrontmatterError(f"line {i + 1}: expected 'key: value'")
        key, rest = match.group(1), match.group(2).strip()
        if rest:
            data[key] = _scalar(rest)
            i += 1
            continue

        items: list[object] = []
        i += 1
        while i < end:
            current = lines[i]
            if not current.strip():
                i += 1
                continue
            if not current.startswith("  "):
                break
            item_match = re.match(r"^  - (.*)$", current)
            if item_match is None:
                raise FrontmatterError(
                    f"line {i + 1}: expected a '  - key: value' list item")
            item: dict[str, object] = {}
            inner = item_match.group(1).strip()
            if inner:
                pair = re.match(r"^([A-Za-z0-9_.-]+):\s*(.*)$", inner)
                if pair is None:
                    raise FrontmatterError(
                        f"line {i + 1}: expected 'key: value' inside the item")
                item[pair.group(1)] = _scalar(pair.group(2))
            i += 1
            while i < end and lines[i].startswith("    ") and lines[i].strip():
                pair = re.match(r"^    ([A-Za-z0-9_.-]+):\s*(.*)$", lines[i])
                if pair is None:
                    raise FrontmatterError(
                        f"line {i + 1}: expected 'key: value' continuation")
                item[pair.group(1)] = _scalar(pair.group(2))
                i += 1
            items.append(item)
        data[key] = items
    return data


def _match(pattern: str, value: str) -> bool:
    regex = "^" + re.escape(pattern).replace(r"\*", ".*").replace(r"\?", ".") + "$"
    return re.fullmatch(regex, value) is not None


def _effective(rules: list[dict[str, str]], action: str, resource: str) -> str | None:
    effect: str | None = None
    for rule in rules:
        if _match(str(rule.get("action", "")), action) and _match(
                str(rule.get("resource", "")), resource):
            effect = str(rule.get("effect", ""))
    return effect


def load_agents(root: Path) -> dict[str, Agent]:
    agents: dict[str, Agent] = {}
    directory = root / AGENTS_DIR
    if not directory.is_dir():
        return agents
    for path in sorted(directory.rglob("*.md")):
        text = path.read_text(encoding="utf-8")
        try:
            meta = parse_frontmatter(text)
        except FrontmatterError as exc:
            raise FrontmatterError(f"{path.relative_to(root)}: {exc}") from exc
        agent_id = path.relative_to(directory).with_suffix("").as_posix()
        mode = str(meta.get("mode", "primary"))
        if mode not in VALID_MODES:
            raise FrontmatterError(
                f"{path.relative_to(root)}: mode '{mode}' is not one of "
                f"{sorted(VALID_MODES)}")
        raw_permissions = meta.get("permissions", [])
        if not isinstance(raw_permissions, list):
            raise FrontmatterError(
                f"{path.relative_to(root)}: permissions must be a list")
        permissions = [dict(item) for item in raw_permissions
                       if isinstance(item, dict)]
        agents[agent_id] = Agent(
            id=agent_id,
            mode=mode,
            description=str(meta.get("description", "")),
            permissions=permissions,
            hidden=bool(meta.get("hidden", False)),
            path=path,
        )
    return agents


def _subagent_allowlist(agent: Agent, known: set[str]) -> set[str]:
    allowed: set[str] = set()
    candidates = known | set(BUILTIN_SUBAGENTS)
    for rule in agent.permissions:
        action = str(rule.get("action", ""))
        if rule.get("effect") != "allow" or not _match(action, "subagent"):
            continue
        resource = str(rule.get("resource", ""))
        if "*" in resource or "?" in resource:
            allowed.update(kid for kid in candidates
                           if _match(resource, kid))
        else:
            # A literal id is reported even when no file exists, so a stale
            # allow-list entry cannot hide behind the candidate filter.
            allowed.add(resource)
    return allowed


def parse_roster(text: str) -> list[str]:
    ids: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped.startswith("|"):
            continue
        cells = [cell.strip() for cell in stripped.strip("|").split("|")]
        if not cells:
            continue
        first = cells[0]
        if not first or first.lower() == "agent" or set(first) <= {"-", ":"}:
            continue
        first = first.strip("`*_ ")
        if first:
            ids.append(first)
    return ids


def check(root: Path = ROOT) -> list[str]:
    agents = load_agents(root)
    orchestrator = agents.get(ORCHESTRATOR_ID)
    if orchestrator is None:
        return [f"R0: {ORCHESTRATOR_ID} is missing under "
                f"{AGENTS_DIR.as_posix()}/"]

    findings: list[str] = []
    known = set(agents)
    allowed = _subagent_allowlist(orchestrator, known)
    routable = {agent_id: agent for agent_id, agent in agents.items()
                if agent.mode in ("subagent", "all")}

    for agent_id in sorted(routable):
        if agent_id not in allowed:
            findings.append(
                f"R1: '{agent_id}' exists but the orchestrator does not allow "
                f"it — add {{ action: subagent, resource: \"{agent_id}\", "
                f"effect: allow }}")
    for agent_id in sorted(allowed):
        if agent_id not in agents and agent_id not in BUILTIN_SUBAGENTS:
            findings.append(
                f"R2: the orchestrator allows '{agent_id}' but no such agent "
                f"file exists")

    for agent_id, agent in sorted(routable.items()):
        if _effective(agent.permissions, "subagent", "*") == "allow":
            findings.append(
                f"R6: '{agent_id}' may launch every subagent — only the "
                f"orchestrator delegates")

    for agent_id in sorted(allowed):
        agent = agents.get(agent_id)
        if agent is None:
            continue
        if agent.hidden:
            findings.append(
                f"R7: '{agent_id}' is allow-listed but hidden — it never "
                f"appears in the routing catalog")
        if agent.mode == "primary":
            findings.append(
                f"R8: '{agent_id}' is allow-listed but mode: primary — only "
                f"subagent or all can be launched")

    for agent_id, agent in sorted(routable.items()):
        description = agent.description.strip()
        if not description:
            findings.append(f"R5: '{agent_id}' has no description")
        elif not description.startswith("Use when"):
            findings.append(
                f"R5: '{agent_id}' description must start with 'Use when'")
        elif len(description) > MAX_DESCRIPTION:
            findings.append(
                f"R5: '{agent_id}' description is {len(description)} "
                f"characters, limit is {MAX_DESCRIPTION}")

    roster_file = root / ROSTER_PATH
    if not roster_file.is_file():
        findings.append(f"R3: {ROSTER_PATH.as_posix()} is missing")
    else:
        roster_ids = parse_roster(roster_file.read_text(encoding="utf-8"))
        for agent_id in sorted(routable):
            if agent_id not in roster_ids:
                findings.append(
                    f"R3: '{agent_id}' has no row in {ROSTER_PATH.as_posix()}")
        for roster_id in roster_ids:
            if roster_id not in agents and roster_id not in BUILTIN_SUBAGENTS:
                findings.append(
                    f"R4: {ROSTER_PATH.as_posix()} lists '{roster_id}' but no "
                    f"such agent exists")

    return findings


def main() -> int:
    try:
        findings = check(ROOT)
    except FrontmatterError as exc:
        print(f"agent roster: cannot parse frontmatter: {exc}")
        return 2
    if findings:
        for finding in findings:
            print(f"FAIL {finding}")
        print(f"agent roster: {len(findings)} violation(s)")
        return 1
    agents = load_agents(ROOT)
    subagents = sum(1 for agent in agents.values()
                    if agent.mode in ("subagent", "all"))
    print(f"agent roster: clean ({len(agents)} agents, {subagents} subagents)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
