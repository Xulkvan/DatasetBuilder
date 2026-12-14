"""Rules v2 on the committed project-31 fixture: the owner-approved matrix.

``tests/fixtures/behavior_project31.json`` is one record per labelled frame of
project 31 (24 labels: 13 stand, 10 eat, 1 walk, 6 animals), dumped by
``scripts/behavior_eval.py --dump-fixture``. The numbers below are the ones the
plan's §3.4 formulas produce on it and the owner accepted them as the S2 contract
(run journal, 2026-12-13): **18/23 = 0.783** with five disagreements —
2 stand->eat, 1 stand->lie, 1 eat->stand, 1 walk->stand — plus one stand frame
whose nose is not visible (``predicted is None``, not a disagreement).

If a rule or a threshold moves, this file fails first and on purpose: tuning the
rules to fit project-31 labels is exactly what the plan forbids (§4), so the
matrix is pinned rather than hunted.
"""
from __future__ import annotations

import json
from collections import Counter, defaultdict
from pathlib import Path

import pytest

from services import behavior_rules as rules
from services.behavior_geometry import measure

FIXTURE = Path(__file__).parent / "fixtures" / "behavior_project31.json"

#: The pinned confusion matrix: human class -> predicted class -> count.
EXPECTED_CONFUSION = {
    "eat": {"eat": 9, "stand": 1},
    "stand": {"<none>": 1, "eat": 2, "lie": 1, "stand": 9},
    "walk": {"stand": 1},
}

#: The five frames the review mode must surface with default thresholds.
EXPECTED_DISAGREEMENTS = {
    (17765, "walk", "stand"),
    (17777, "stand", "lie"),
    (17782, "stand", "eat"),
    (17783, "stand", "eat"),
    (17785, "eat", "stand"),
}


def _records():
    with open(FIXTURE, encoding="utf-8") as fh:
        return json.load(fh)


def _predict(record, thresholds=None):
    measurement = measure(record["points"], bbox=record["bbox"])
    return rules.predict(measurement, thresholds or rules.DEFAULT_THRESHOLDS)


@pytest.fixture(scope="module")
def scored():
    rows = []
    for record in _records():
        result = _predict(record)
        rows.append({
            "annotation_id": record["annotation_id"],
            "human": record["behavior"],
            "predicted": result["behavior"],
            "reason": result["reason"],
            "disagreement": ((result["behavior"] is not None
                              and result["behavior"] != record["behavior"])
                             or record["behavior"] == "drink"),
        })
    return rows


def test_fixture_carries_the_expected_labels():
    labels = Counter(record["behavior"] for record in _records())
    assert labels == {"stand": 13, "eat": 10, "walk": 1}
    assert len({record["group"] for record in _records()}) == 6


def test_default_rules_reach_78_percent(scored):
    evaluated = [row for row in scored if row["predicted"] is not None]
    agree = sum(1 for row in evaluated if row["predicted"] == row["human"])
    assert len(scored) == 24
    assert len(evaluated) == 23
    assert agree == 18
    assert agree / len(evaluated) >= 0.78
    # The plan's stop rule: below 70 % the numbers go to the owner, not to a
    # threshold tweak. Pinned so a regression is loud, not gradual.
    assert agree / len(evaluated) == pytest.approx(18 / 23, abs=1e-6)


def test_confusion_matches_expected(scored):
    confusion = defaultdict(Counter)
    for row in scored:
        confusion[row["human"]][row["predicted"] or "<none>"] += 1
    assert {human: dict(sorted(cells.items()))
            for human, cells in sorted(confusion.items())} == EXPECTED_CONFUSION


def test_disagreements_are_the_owner_approved_five(scored):
    disagreements = {(row["annotation_id"], row["human"], row["predicted"])
                     for row in scored if row["disagreement"]}
    assert disagreements == EXPECTED_DISAGREEMENTS


def test_every_reason_carries_the_numbers_it_compared(scored):
    for row in scored:
        if row["predicted"] is None:
            assert row["reason"] == "need_nose_and_spine", row
            continue
        assert "=" in row["reason"] and " " in row["reason"], row


def test_drink_is_never_produced_on_the_fixture(scored):
    produced = {row["predicted"] for row in scored if row["predicted"] is not None}
    assert produced <= set(rules.PRODUCIBLE_CLASSES)
    assert "drink" not in produced
