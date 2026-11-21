"""UI debt ratchet: the redesign must not add new legacy.

Runs ``scripts/check_ui_rules.py`` against the recorded baseline. A failing
test means a counter grew (new emoji, inline style, !important, patch tag,
raw hex colour, window global, or a longer ``js/main.js``).

Fixing debt lowers the baseline on purpose:
    python scripts/check_ui_rules.py --write-baseline
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location(
    "check_ui_rules", ROOT / "scripts" / "check_ui_rules.py")
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_no_ui_debt_regression():
    counts = MODULE.scan()
    baseline = MODULE.load_baseline()
    assert baseline, "scripts/ui_rules_baseline.json is missing"

    regressions = {
        rule: (value, baseline.get(rule))
        for rule, value in counts.items()
        if baseline.get(rule) is None or value > baseline[rule]
    }
    assert not regressions, (
        "UI debt increased (rule: now > baseline): "
        f"{regressions}. Remove the new debt or update the baseline deliberately."
    )


def test_baseline_is_not_stale():
    """A rule removed from the scanner must not linger in the baseline."""
    assert set(MODULE.load_baseline()) == set(MODULE.scan()), (
        "ui_rules_baseline.json and scripts/check_ui_rules.py disagree on rule names"
    )
