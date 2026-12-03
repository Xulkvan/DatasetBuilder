# fix-0 — import-pose-datasets

- **Run:** 2026-12-01-import-pose-datasets
- **Brief:** `docs/agents/runs/2026-12-01-import-pose-datasets/brief.md`
- **Branch / worktree:** `feat/import-pose-datasets` at
  `C:\Users\shsak\PycharmProjects\PythonProject\pdb-pose-import` (base `23fb1e5`)
- **Round:** 0 (pre-audit completion item; no audit findings exist yet)

## Status
done

## Findings closed

No audit findings exist yet — this round closes one pre-audit completion item
handed down by the orchestrator.

`pre-audit` — `README.md:25` — applied the one-line README patch required by
brief §Work item 16 ("`README.md` import line") and by brief §Ownership
(`server` — `README.md`). The patch was produced and verified by the server half
but could not be applied there, because `edit` on `README.md` is outside both
implementers' `.opencode/agents/` allow-lists. Applied byte-exactly as supplied;
nothing else in the file changed.

Diff applied:

```diff
@@ -22,7 +22,7 @@
 **DatasetBuilder** — веб-приложение и B2B-платформа для быстрой разметки датасетов с полным циклом. Работает как в локальном режиме (один пользователь, SQLite), так и в командном режиме (Team Edition с PostgreSQL, ролями и назначением задач).
 
 0. **🚀 Full Pipeline** — нажатие одной кнопки прогоняет весь проект по 4 этапам (рамки → скелеты → треки → поведение) и выдает готовый датасет.
-1. **Загрузка** фото, RTSP-потоков, видео или импорт готового датасета (COCO / YOLO / CVAT / Label Studio / Roboflow / Supervisely / Labelbox / Scale AI / V7 Darwin).
+1. **Загрузка** фото, RTSP-потоков, видео или импорт готового датасета (COCO / COCO-keypoints / YOLO / YOLO-pose / CVAT / Label Studio / Roboflow / Supervisely / Labelbox / Scale AI / V7 Darwin). Рамки и точки скелета пересчитываются в 640-пространство, схема скелета при необходимости создаётся из датасета.
 2. **Авторазметка** — YOLOv8 рисует рамки сам, ты правишь.
 3. **Скелет (17 точек)** — разметка позы животного, обучение pose-модели YOLOv8, авто-скелет одним кликом, **кастомные схемы скелета**.
 4. **Поведение** — эвристика по геометрии или **ML-классификатор** (RandomForest), обученный на ваших данных.
```

`git diff --stat` / `--numstat` confirm exactly one changed line
(`1 insertion(+), 1 deletion(-)`, blob `0b8a96a..d5089d3`).

Verified by decoding the working file as strict UTF-8 and comparing it line by
line against `HEAD:README.md` (newlines normalised): 842 lines before and after,
line 25 is the only differing line, the old line no longer occurs, no U+FFFD, no
mojibake markers (`Ð`/`Ñ`/`â€`/`Ã`), CRLF line endings preserved (841 CRLF
pairs, 0 bare LF, 0 bare CR), no BOM. File grew 64 946 → 65 181 bytes, which is
exactly the length delta of the replaced line (166 → 308 characters).

## Findings rejected

None.

## Files changed

`README.md` — line 25 replaced with the approved import line; no other change.

## Verification

```
$ git diff --numstat -- README.md
1       1       README.md

$ git diff --stat -- README.md
 README.md | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)
```

```
$ python <verify_readme.py>          # project venv interpreter
bytes: 65181
bom: False
strict utf-8 decode: OK
U+FFFD replacement chars: 0
CRLF pairs: 841 bare LF: 0 bare CR: 0
total lines: 842
line25 chars: 308
cyrillic chars total: 18715
HEAD lines: 842 same line count: True
differing line numbers: [25]
old line 25 still present: False
ends with target sentence: True
contains 'COCO-keypoints / YOLO / YOLO-pose': True
no mojibake markers: True
normalised-equal-except-line25: True
```

```
$ python scripts/check_ui_rules.py
rule                   now  baseline   delta
--------------------------------------------
emoji                    0         0       0
inline_css             286       300     -14
important_css           64        64       0
patch_tags             266       267      -1
raw_hex_css             48        79     -31
cyrillic_html            0         0       0
window_globals         513       516      -3
main_js_lines        11933     12306    -373

OK: no UI debt regression.
exit=0

$ python scripts/check_i18n.py
OK: no new untranslated strings (legacy baseline: 0).
exit=0
```

`main_js_lines` = 11 933, unchanged from the brief's preflight hard maximum.
`scripts/check_ui_rules.py --write-baseline` was not run. `ruff check .` was not
re-run: no Python file moved in this round.

## New risk introduced

none
