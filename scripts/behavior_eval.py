"""[BEHAVIOR-V2] Offline evaluation of the behaviour engine on one project.

Read-only by construction: it opens one session, issues ``SELECT`` only, and
ends with ``rollback()`` + ``close()``. Nothing here may be called from a
request path — the numbers exist so S2/S3 can compare "before" and "after"
without a model, a browser or the UI.

Engines
-------
``--engine legacy`` calls the pre-v2 heuristic
(:func:`services.behavior_service._predict_behavior_from_keypoints_orig`)
**directly**, not the public wrapper: the wrapper prefers a trained
``models/behavior_clf_project_<id>.pkl`` when one exists, so it would measure the
classifier and silently change the baseline. The legacy path mirrors what
``services.pipeline_service`` feeds the predictor today:

* ``bbox`` = the annotation's own box, as ``services.pipeline_service`` passes
  it (bug 1: without it the rules cannot normalise and the run is not comparable
  with "before");
* ``thresholds`` and the ADR-0025 ``canonical_by_name`` map are the project's,
  resolved exactly as ``predict_behavior_from_keypoints`` resolves them.

``--engine rules`` (S2) measures every frame with
``services.behavior_geometry.measure`` and asks ``services.behavior_rules``
directly, so a trained classifier on disk cannot move the number. It is the
engine the product ships on the request path when no model is promoted.

``--engine auto`` resolves to ``rules`` while S2 has no ML engine and says so;
``--engine ml`` is refused with exit 2 instead of faking a path S3 owns.

Motion has two shipped call paths, and they disagree on project 31:

* ``--motion audit`` (default) — no motion, the way
  ``POST /api/images/{id}/behavior_audit`` evaluates a project,
  ``GET /behavior/review`` judges a frame, and the way
  ``docs/behavior-v2-plan.md`` §0.2 defines the legacy baseline
  (``4/23 = 17.4 %`` with the bbox). This is the "before" number.
* ``--motion predict`` — ``_check_motion`` per annotation, only when it has an
  ``animal_id`` and the image belongs to a video, the way
  ``POST /api/images/{id}/predict_behavior`` does. On project 31 that answers
  ``walk`` for standing frames under the legacy rules and the agreement is
  ``1/23 = 0.043``.

Both numbers are printed, because rules v2 emit ``walk``/``active`` only when
motion is present.

``--folds`` prints the grouped cross-validation of the effective thresholds and
of the defaults (macro-F1, accuracy, folds, excluded classes) without writing
anything: it is how acceptance 2 ("saved=true|false is justified by metrics") is
checked without a settings write.

Agreement denominator
---------------------
``agreement = agree / evaluated`` where ``evaluated`` counts **labelled
annotations for which the engine produced a class**. A frame whose anchors are
too few to answer is reported as unmeasurable, not as a wrong answer: on project
31 that is 24 labelled annotations / 23 evaluable, i.e. the plan's
``4/23 = 17.4 %`` for legacy and ``18/23 = 78.3 %`` for rules v2. Both the
labelled total and the denominator are printed, so a reader can compute either
fraction.

Usage
-----
    py -3.13 scripts/behavior_eval.py --project 31 --engine rules
    py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
    py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
    py -3.13 scripts/behavior_eval.py --project 31 --engine rules --json
    py -3.13 scripts/behavior_eval.py --project 31 --engine legacy \\
        --dump-fixture tests/fixtures/behavior_project31.json
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from database import SessionLocal  # noqa: E402
from models import Annotation, ImageModel, Keypoint  # noqa: E402
from services import behavior_rules as rules  # noqa: E402
from services.behavior_geometry import measure  # noqa: E402
from services.behavior_service import (  # noqa: E402
    _CALIB_MAX_FOLDS,
    _class_support,
    _get_thresholds_cached,
    _grouped_folds,
    _labelled_samples,
    _macro_f1,
    _predict_behavior_from_keypoints_orig,
    _target_classes,
)
from services.keypoint_schema_service import canonical_overrides_cached  # noqa: E402
from services.motion_service import _check_motion  # noqa: E402

#: Chunk size for the keypoint lookup. AGENTS.md §6: batch in 500s, never one
#: ``IN (...)`` over a whole project.
CHUNK = 500

ENGINES = ("auto", "rules", "legacy", "ml")
#: The two shipped call paths that differ in whether motion is passed.
MOTION_PATHS = ("audit", "predict")


def _keypoints_by_annotation(db, annotation_ids):
    """``{annotation_id: [{"name", "x", "y", "visibility"}]}`` in 500-row chunks."""
    out: dict[int, list[dict]] = defaultdict(list)
    ids = list(annotation_ids)
    for start in range(0, len(ids), CHUNK):
        chunk = ids[start:start + CHUNK]
        for row in (db.query(Keypoint)
                      .filter(Keypoint.annotation_id.in_(chunk))
                      .order_by(Keypoint.annotation_id, Keypoint.id).all()):
            out[row.annotation_id].append({
                "name": row.name, "x": row.x, "y": row.y,
                "visibility": row.visibility,
            })
    return out


def _group_key(annotation, image):
    """Fold group for calibration/CV: the animal, else the video, else the frame.

    Prefixed so an ``animal_id`` and a ``video_id`` that happen to share a
    number never land in the same fold — a leak the plan forbids (§3.5).
    """
    if annotation.animal_id is not None:
        return f"animal:{int(annotation.animal_id)}"
    if image.video_id is not None:
        return f"video:{int(image.video_id)}"
    return f"image:{int(image.id)}"


def _collect(db, project_id):
    """Load every annotated box of the project with its image and keypoints."""
    pairs = (db.query(Annotation, ImageModel)
               .join(ImageModel, Annotation.image_id == ImageModel.id)
               .filter(ImageModel.project_id == project_id,
                       ImageModel.is_deleted.is_(False),
                       Annotation.behavior.isnot(None))
               .order_by(Annotation.id).all())
    kps_by_ann = _keypoints_by_annotation(db, [a.id for a, _ in pairs])
    samples = []
    for annotation, image in pairs:
        samples.append({
            "annotation_id": int(annotation.id),
            "image_id": int(image.id),
            "in_video": image.video_id is not None,
            "animal_id": annotation.animal_id,
            "behavior": annotation.behavior,
            "bbox": {"x": annotation.x, "y": annotation.y,
                     "w": annotation.w, "h": annotation.h},
            "group": _group_key(annotation, image),
            "points": kps_by_ann.get(annotation.id, []),
        })
    return samples


def _predict_sample(db, sample, engine, thresholds, canonical_by_name, use_motion):
    """One sample through the chosen engine, plus the motion block it used."""
    motion = None
    if use_motion and sample["animal_id"] is not None and sample["in_video"]:
        try:
            motion = _check_motion(db, sample["image_id"], sample["animal_id"])
        except Exception:  # a broken frame must not abort the whole run
            motion = None
    if engine == "legacy":
        result = _predict_behavior_from_keypoints_orig(
            sample["points"], motion=motion, bbox=sample["bbox"],
            thresholds=thresholds, canonical_by_name=canonical_by_name)
    else:
        measured = measure(sample["points"], bbox=sample["bbox"],
                           motion=motion, canonical_by_name=canonical_by_name)
        result = rules.predict(measured, thresholds)
    return result, motion


def evaluate(db, project_id, engine="legacy", motion="audit"):
    """Run one engine over the project and return the report dict."""
    if engine not in ENGINES:
        raise ValueError(f"unknown engine {engine!r}; use {ENGINES}")
    if motion not in MOTION_PATHS:
        raise ValueError(f"unknown motion path {motion!r}; use {MOTION_PATHS}")

    images_total = (db.query(ImageModel)
                      .filter(ImageModel.project_id == project_id,
                              ImageModel.is_deleted.is_(False))
                      .count())
    annotations_total = (db.query(Annotation)
                           .join(ImageModel, Annotation.image_id == ImageModel.id)
                           .filter(ImageModel.project_id == project_id,
                                   ImageModel.is_deleted.is_(False))
                           .count())

    thresholds = _get_thresholds_cached(project_id, db)
    canonical_by_name = canonical_overrides_cached(db, project_id)
    use_motion = (motion == "predict")

    samples = _collect(db, project_id)
    human_counts = Counter(s["behavior"] for s in samples)
    predicted_counts: Counter = Counter()
    confusion: dict[str, Counter] = defaultdict(Counter)
    rows = []
    agree = 0
    evaluated = 0
    motion_used = 0
    for sample in samples:
        result, sample_motion = _predict_sample(
            db, sample, engine, thresholds, canonical_by_name, use_motion)
        predicted = result.get("behavior")
        if sample_motion is not None:
            motion_used += 1
        confusion[sample["behavior"]][predicted or "<none>"] += 1
        predicted_counts[predicted or "<none>"] += 1
        if predicted is not None:
            evaluated += 1
            if predicted == sample["behavior"]:
                agree += 1
        rows.append({
            "annotation_id": sample["annotation_id"],
            "image_id": sample["image_id"],
            "group": sample["group"],
            "human": sample["behavior"],
            "predicted": predicted,
            "confidence": result.get("confidence"),
            "reason": result.get("reason"),
            "agrees": predicted == sample["behavior"],
            "had_motion": sample_motion is not None,
        })

    return {
        "project_id": project_id,
        "engine": engine,
        "motion": motion,
        "images_total": images_total,
        "annotations_total": annotations_total,
        "labelled": len(samples),
        "evaluated": evaluated,
        "unmeasurable": len(samples) - evaluated,
        "agree": agree,
        "agreement": (agree / evaluated) if evaluated else 0.0,
        "human_classes": dict(sorted(human_counts.items())),
        "predicted_classes": dict(sorted(predicted_counts.items())),
        "confusion": {human: dict(sorted(row.items()))
                      for human, row in sorted(confusion.items())},
        "motion_used": motion_used,
        "bbox_provided": True,
        "thresholds": dict(thresholds),
        "rows": rows,
    }


def _fold_report(db, project_id):
    """Grouped CV of the effective thresholds and of the defaults. Read-only.

    ``GroupKFold`` over the same groups the calibration uses (animal, else
    video, else frame), so the number a reviewer reads here is the number the
    save guard compared. Nothing is fitted and nothing is written: the
    thresholds are fixed, and the folds exist to show the per-fold spread a
    single aggregate would hide.
    """
    canonical_by_name = canonical_overrides_cached(db, project_id)
    samples = [s for s in _labelled_samples(db, project_id, canonical_by_name)
               if s["measurements"].nose_drop is not None]
    if not samples:
        return {"n_samples": 0, "groups": 0, "folds": 0,
                "excluded_classes": [], "effective": None, "defaults": None}
    support = _class_support(samples)
    target_classes = _target_classes(support)
    excluded = sorted(set(support) - set(target_classes))
    folds = (_grouped_folds(samples, _CALIB_MAX_FOLDS)
             if len({s["group"] for s in samples}) >= 2 else [])

    def _report(thresholds):
        predictions = [rules.predict(s["measurements"], thresholds)["behavior"]
                       for s in samples]
        truth = [s["human"] for s in samples]
        per_fold = []
        for _train, test_index in folds:
            hits = sum(1 for i in test_index if predictions[i] == truth[i])
            count = len(test_index)
            per_fold.append(round(hits / count, 4) if count else 0.0)
        return {
            "macro_f1": round(_macro_f1(truth, predictions, target_classes), 4),
            "accuracy": round(sum(1 for a, b in zip(truth, predictions) if a == b)
                              / len(truth), 4),
            "per_fold_accuracy": per_fold,
        }

    effective = _get_thresholds_cached(project_id, db)
    return {
        "n_samples": len(samples),
        "groups": len({s["group"] for s in samples}),
        "folds": len(folds),
        "target_classes": target_classes,
        "excluded_classes": excluded,
        "effective": _report(effective),
        "defaults": _report(rules.DEFAULT_THRESHOLDS),
        "thresholds_effective": dict(effective),
        "thresholds_default": dict(rules.DEFAULT_THRESHOLDS),
    }


def _fixture_records(db, project_id):
    """The committed fixture shape: one record per labelled frame."""
    samples = _collect(db, project_id)
    return [{
        "annotation_id": s["annotation_id"],
        "image_id": s["image_id"],
        "group": s["group"],
        "behavior": s["behavior"],
        "bbox": s["bbox"],
        "points": s["points"],
    } for s in samples]


def _print_text(report, other=None):
    print(f"project {report['project_id']} — engine {report['engine']} "
          f"({report['motion']} motion path)")
    print(f"images {report['images_total']} | annotations {report['annotations_total']} "
          f"| labelled {report['labelled']} | evaluated {report['evaluated']} "
          f"| unmeasurable {report['unmeasurable']}")
    print("labels: " + (", ".join(f"{k} {v}"
                                  for k, v in report["human_classes"].items()) or "-"))
    print("predicted: " + (", ".join(f"{k} {v}"
                                     for k, v in report["predicted_classes"].items()) or "-"))
    print(f"agreement {report['agree']}/{report['evaluated']} = "
          f"{report['agreement']:.3f}")
    print(f"motion used for {report['motion_used']}/{report['labelled']} samples"
          f" | bbox passed for {report['labelled']}/{report['labelled']}")
    print("confusion (human -> predicted):")
    for human, row in report["confusion"].items():
        cells = ", ".join(f"{predicted} {count}" for predicted, count in row.items())
        print(f"  {human:<6}: {cells}")
    if other is not None:
        print(f"other motion path ({other['motion']}): agreement "
              f"{other['agree']}/{other['evaluated']} = {other['agreement']:.3f}")


def _print_folds(folds):
    print(f"grouped CV: {folds['folds']} folds | {folds['n_samples']} samples "
          f"| {folds['groups']} groups")
    print("excluded from the metric: "
          + (", ".join(folds["excluded_classes"]) or "-"))
    for label in ("effective", "defaults"):
        report = folds[label]
        if report is None:
            continue
        per_fold = " ".join(f"{value:.2f}" for value in report["per_fold_accuracy"])
        print(f"  {label:<9}: macro_f1 {report['macro_f1']:.4f} | "
              f"accuracy {report['accuracy']:.4f} | per fold {per_fold}")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", type=int, required=True,
                        help="project id to evaluate")
    parser.add_argument("--engine", choices=ENGINES, default="auto",
                        help="auto = rules while S2 has no ML engine; rules = "
                             "rules v2; legacy = pre-v2 heuristic with the "
                             "annotation bbox (the S1 baseline); ml = S3")
    parser.add_argument("--motion", choices=MOTION_PATHS, default="audit",
                        help="audit = no motion (plan §0.2 baseline); "
                             "predict = motion like /predict_behavior")
    parser.add_argument("--folds", action="store_true",
                        help="print the grouped CV of the effective thresholds "
                             "and of the defaults (read-only)")
    parser.add_argument("--json", action="store_true",
                        help="print the same report as JSON")
    parser.add_argument("--dump-fixture", metavar="PATH", default=None,
                        help="write the labelled-frame fixture records to PATH")
    args = parser.parse_args(argv)
    other_motion = "predict" if args.motion == "audit" else "audit"

    engine = args.engine
    if engine == "ml":
        # S3 owns the ML engine. Saying so is honest; faking a rules run as
        # "ml" would make the S3 gate compare the wrong number.
        print("engine ml is not available in this stage (S3); "
              "use --engine rules", file=sys.stderr)
        return 2

    # Read-only: one session, SELECTs only, rollback() then close() at the end.
    db = SessionLocal()
    try:
        if engine == "auto":
            # S2 has no ML engine at all: `auto` is the rules engine, and saying
            # so is the point of the note. S3 resolves auto against the artifact.
            engine = "rules"
            print("engine auto -> rules (no model in S2)")
        report = evaluate(db, args.project, engine=engine,
                          motion=args.motion)
        other = evaluate(db, args.project, engine=engine,
                         motion=other_motion)
        folds = _fold_report(db, args.project) if args.folds else None
        records = _fixture_records(db, args.project) if args.dump_fixture else None
    finally:
        db.rollback()
        db.close()

    if args.dump_fixture:
        path = Path(args.dump_fixture)
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(records, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        print(f"fixture: {len(records)} records -> {path}")
    if args.json:
        report = dict(report)
        report["agreement_other_motion"] = {
            "motion": other["motion"],
            "agree": other["agree"],
            "evaluated": other["evaluated"],
            "agreement": other["agreement"],
            "confusion": other["confusion"],
        }
        if folds is not None:
            report["folds"] = folds
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        _print_text(report, other)
        if folds is not None:
            _print_folds(folds)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
