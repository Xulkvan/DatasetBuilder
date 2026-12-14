# Final evaluation — behaviour engine v2 on project 31

- **Run:** `2026-12-13-behavior-v2-s4` (release V16.2.0)
- **Date of the runs below:** 2026-12-14
- **Interpreter:** `py -3.13` (3.13.1), repository root
- **Database read:** the local **MySQL `pig_dataset`** database (the repository `.env` pins
  `DB_ENGINE=mysql`), **read-only**. Every number below was produced by
  `scripts/behavior_eval.py`, which opens one session, issues `SELECT` only, and ends with
  `rollback()` + `close()` (`scripts/behavior_eval.py:388-404`). Nothing was written: no API
  call, no calibration save, no training, no recompute, no `create_all`.
- The `DB_PASSWORD` warning line that `database.py` prints on stderr before the report is
  expected on this machine and is part of every command's output.

The project holds 24 images, 61 annotations and 24 behaviour labels
(`eat 10 / stand 13 / walk 1`); 23 of the 24 labelled frames are measurable — one frame has no
nose. `agreement = agree / evaluated` counts only frames where the engine produced a class, so
the denominators below are 23, not 24.

## 1. Legacy engine (pre-v2 heuristic, the "before" number)

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
project 31 - engine legacy (audit motion path)
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, drink 14, eat 4, stand 5
agreement 4/23 = 0.174
motion used for 0/24 samples | bbox passed for 24/24
confusion (human -> predicted):
  eat   : drink 10
  stand : <none> 1, drink 4, eat 4, stand 4
  walk  : stand 1
other motion path (predict): agreement 1/23 = 0.043
```

**4/23 = 0.174.** Ten of ten `eat` labels come back as `drink`: the retired bbox-relative
`drink` threshold (`nose_y > bbox.y + 0.8 * bbox.h`) fires on every head-down pose. This is the
defect ADR-0026 §6 removes.

## 2. Rules engine v2 (the shipped default on the request path)

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine rules
project 31 - engine rules (audit motion path)
images 24 | annotations 61 | labelled 24 | evaluated 23 | unmeasurable 1
labels: eat 10, stand 13, walk 1
predicted: <none> 1, eat 11, lie 1, stand 11
agreement 18/23 = 0.783
motion used for 0/24 samples | bbox passed for 24/24
confusion (human -> predicted):
  eat   : eat 9, stand 1
  stand : <none> 1, eat 2, lie 1, stand 9
  walk  : stand 1
other motion path (predict): agreement 13/23 = 0.565
```

**18/23 = 0.783.** Five disagreements (2 `stand`→`eat`, 1 `stand`→`lie`, 1 `eat`→`stand`,
1 `walk`→`stand`) plus one frame without a nose — the owner-approved S2 contract of
2026-12-13. `drink` is never predicted (`excluded_classes: ["drink"]`).

JSON form (same run, `--json`), keys that do not depend on row order:

```
agreement 0.782608695652174 | agree 18 | evaluated 23 | unmeasurable 1
predicted_classes {"<none>": 1, "eat": 11, "lie": 1, "stand": 11}
thresholds {"head_down": 1.0, "lie_hoof": 0.35, "lie_extent": 1.1,
            "walk_speed": 0.25, "active_speed": 1.0, "active_displacement": 0.6}
```

## 3. Calibrated engine (project 31)

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
grouped CV: 5 folds | 23 samples | 5 groups
excluded from the metric: walk
  effective: macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
  defaults : macro_f1 0.8199 | accuracy 0.7826 | per fold 0.91 0.86 0.33 0.00 1.00
```

**Calibrated = rules = 18/23 = 0.783, macro-F1 0.8199.** The effective thresholds are
byte-identical to the defaults, because no calibration is stored for project 31: the fit does
not clear the save guard. The grouped-CV macro-F1 of the fitted set equals the baseline
(0.8199 vs 0.8199), the gain is 0.0, and `BEHAVIOR_CALIB_MIN_GAIN = 0.02`, so
`POST /behavior/calibrate` answers `saved=false`, `reason="no_improvement"` and writes nothing
(`services/behavior_service.py:901-947`). This was measured read-only by the S2 code and
security auditors against the live database and is recorded in
`docs/agents/runs/2026-12-13-behavior-v2-s2/gate.md:147-149`; no `POST /calibrate` was issued
for this document, because a calibration call is a write path and this run may not write.

`walk` is excluded from the metric (support 1 < `_CALIB_MIN_CLASS_SUPPORT = 3`), which is why
the metric is computed over `eat` and `stand` only.

## 4. ML engine (project 31)

The offline script refuses the ML engine by design:

```
> py -3.13 scripts/behavior_eval.py --project 31 --engine ml
engine ml is not available in this stage (S3); use --engine rules
exit=2
```

The substantive answer on project 31 is a **training refusal**, not a number: the label support
printed by the eval above is `walk 1`, and `config.BEHAVIOR_ML_MIN_PER_CLASS = 5`, so a fit is
refused with `missing={"walk": 1}` before a single tree is built and before any file is written
(`services/behavior_model.py:507-516`). That is the correct, verifiable answer for this project,
not a defect.

Evidence that the refusal is the pinned contract:

- `tests/test_behavior_model.py:183-195` — the weak-class case: one `walk` sample next to
  `eat 10` and `stand 10` gives HTTP 400, `detail["key"] == "error.mlNotEnoughClassSamples"`,
  `detail["missing"] == {"walk": 1}`, `min_per_class == 5`, and neither the `.pkl` nor the
  `.meta.json` exists afterwards.
- The live `:8010` gate of S3 recorded the same 400 on project 1 (identical label matrix):
  `docs/agents/runs/2026-12-13-behavior-v2-s3/gate.md:51-54` and the acceptance row
  `gate.md:184`.

No fit was attempted for this run: training is out of scope here and `POST
/api/projects/31/behavior/train_classifier` is a write endpoint.

## Reproduce

```
py -3.13 scripts/behavior_eval.py --project 31 --engine legacy
py -3.13 scripts/behavior_eval.py --project 31 --engine rules
py -3.13 scripts/behavior_eval.py --project 31 --engine rules --folds
py -3.13 scripts/behavior_eval.py --project 31 --engine rules --json
py -3.13 scripts/behavior_eval.py --project 31 --engine ml     # exits 2 by design
```

All five read the local MySQL `pig_dataset` read-only; the first four print a report, the last
refuses. The expected `DB_PASSWORD` warning precedes every report.
