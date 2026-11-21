# Как безопасно вычистить комменты-якоря

`sed -i '/\[STAGE/d'` — **нельзя**. Причин четыре, и все реальные в вашем коде:

1. **Парные маркеры** `# [PATCH:X] … # [/PATCH:X]` — удалять нужно **оба**, иначе останется «висячий» закрывающий.
2. **Inline-якоря на строке с кодом**: `("audit_logs", "user_id", "INTEGER NULL"),  # [STAGE2:audit-migrations-fixed]` — `sed` снесёт всю строку → сломается `_MIGRATIONS`, тесты покажут каскад.
3. **Маркер + полезный хвост**: `# [STAGE3:cvat-case] сохраняем регистр из проекта` — тег убрать, «сохраняем регистр» оставить.
4. **Теги в строках / docstring**: `"""[PATCH:STAGE5-T13] C13: …"""` — это осмысленные описания тестов, их трогать нельзя; а `print("hi # [PATCH:X]")` — валидный Python, который жалко.

Плюс: часть тегов **намеренно** используется в перекрёстных ссылках (`# [PATCH:RECOMMENDATIONS-…]` в `services/zip_import_service.py` — упомянуто в `_resolve_limits`-комментарии; `[STAGE5-T13]` в docstring теста — на него ссылается план этапа). Сначала аудит — потом удаление.

---

## Шаг 1. Аудит (2 минуты)

Посмотрите, что у вас реально лежит и на что ссылаются:

```bash
# Все уникальные теги и их количество
grep -rhoE '\[(PATCH|STAGE[0-9.]*|FIX|V[0-9.]+|PERF|REFACTOR|RECOMMENDATIONS)[^]]*\]' \
  --include='*.py' --include='*.js' --include='*.html' --include='*.md' . \
  | sort | uniq -c | sort -rn | head -100
```

```bash
# На какие теги есть ссылки ВНЕ комментариев (в строках, docstring, .md)?
# Пример для конкретного тега:
grep -R 'STAGE5-T13' --include='*.py' --include='*.md' .
# Если находит только строку с тегом-комментарием — тег «мёртвый», можно сносить.
# Если находит внутри docstring теста / README / ADR — оставьте (полезная трассировка).
```

Простая проверка после скрипта (см. ниже): `git diff` должен содержать **только** строки, которые целиком являются комментариями, или где удалён только фрагмент после `#`/`//`.

---

## Шаг 2. Политика (что делаем с каждым типом)

| Тип строки | Пример | Действие |
|---|---|---|
| Full-line, только тег | `# [PATCH:STAGE4-AUTH-MIDDLEWARE-REMOVED]` | **удалить строку** |
| Full-line, тег + текст | `# [STAGE3:cvat-case] сохраняем регистр` | **`# сохраняем регистр`** |
| Inline, тег в конце | `x = 1  # [PATCH:FIX_X]` | **`x = 1`** |
| Inline, тег + текст | `x = 1  # [PATCH:FIX_X] важно` | **`x = 1  # важно`** |
| Section header | `# ===== [STAGE5] =====` | обычно **удалить**, но если реально разделяет блоки — оставить (см. скрипт, он трогает только чистые маркеры) |
| HTML | `<!-- [STAGE:...] -->` | как full-line / inline |
| Docstring / строки | `"""[STAGE5-T13] …"""`, `print("x # [STAGE]")` | **не трогать** (скрипт пропускает) |
| Markdown / README / ADR | `docs/adr/0001-….md` | **не трогать** в этом прогоне (это человеческая документация) |

**Не удаляйте:**
- `_MIGRATIONS` в `app.py` — там якоря на `STAGE2:audit-migrations-fixed` и т.п. полезны как ссылка на этап, но если хочется — можно, они продублированы в `git log`.
- `# [PATCH:RECOMMENDATIONS-…]` в `services/zip_import_service.py::_resolve_limits` — этот тег упомянут в тексте функции, удалять только вместе с текстом.
- Теги в docstring тестов (`tests/test_*.py`) — там они объясняют, **почему** тест существует.

---

## Шаг 3. Скрипт (dry-run по умолчанию)

Положить как `scripts/strip_patch_tags.py`. Работает только с `.py`, `.js/.mjs/.cjs/.ts/.tsx`,
  `.html/.htm`. `.md` и `.css` не трогает.


Что он делает правильно в **вашем** коде:

- `# [PATCH:STAGE4_APP_TRACK_BLOCK]` + `# [/PATCH:STAGE4_APP_TRACK_BLOCK]` → обе строки удаляются (парные маркеры).
- `# [STAGE3:cvat-case] сохраняем регистр из проекта` → `# сохраняем регистр из проекта`.
- `("audit_logs", "user_id", "INTEGER NULL"),  # [STAGE2:audit-migrations-fixed]` → `("audit_logs", "user_id", "INTEGER NULL"),` (строка в списке `_MIGRATIONS` остаётся).
- `# [STAGE2:keypoint-schema-migration] CREATE TABLE IF NOT EXISTS` → `# CREATE TABLE IF NOT EXISTS` (внутри блока `# ===` останется объяснение).
- `"""…[STAGE5-T13] …"""` в тестах → **не трогает** (внутри docstring).
- `# [PATCH:AUTH-MODE-FIX-V22]` на отдельной строке → удаляется.
- `# ============ … ============` (без тега) → **не трогает**.
- `# [FRONTEND:new-features-i18n]` в `i18n.js` → `FRONTEND` нет в `PREFIX` → не матчится. Если хотите и его — добавьте `FRONTEND` в `PREFIX`. Но, судя по коду, это осмысленный маркер секции; лучше оставить.

---

## Шаг 4. Прогон и верификация

```bash
git checkout -b chore/strip-patch-tags

# 1. Dry-run — посмотреть список файлов и статистику
python scripts/strip_patch_tags.py

# 2. Применить
python scripts/strip_patch_tags.py --apply

# 3. Diff — глазами
git diff --stat                     # только .py/.js/.html
git diff | grep -E '^[+-][^+-]' | grep -vE '^[+-]\s*(#|//|<!--)' | head -50
# ↑ в выводе не должно быть строк, начинающихся с кода. Если есть —
#   значит паттерн сработал на строковом литерале; откатите и добавьте
#   тег в исключения.

# 4. Тесты
pytest -q -m "not slow and not ml"
ruff check .
mypy .                              # не хуже mypy-baseline.txt
npx tsc --noEmit                    # если меняли js
```

Если на шаге 3 в выводе мелькает `+` или `-` на строке с кодом (не только комментарий) — **не коммитьте**, а точечно разберитесь: либо добавьте конкретный файл/тег в исключения скрипта, либо оставьте как есть (обычно это 5–10 строк).

Откат за 2 секунды:

```bash
git checkout -- .          # откатить все изменения
# или полностью:
git reset --hard HEAD
```

---

## Шаг 5. Что оставить (или обработать вручную)

Эти категории — **не для автомата**:

1. **`_MIGRATIONS` в `app.py`** — если убираете комментарий, убедитесь, что смысл колонки понятен из имени (у вас да — `data_retention_days`, `must_change_password`, `is_stream_frame` — понятны).
2. **`services/zip_import_service.py::_resolve_limits`** — там `[PATCH:RECOMMENDATIONS-LIMITS-FROM-CONFIG]` дважды упоминается в тексте (в docstring и в комментарии внутри функции). Если снести один — второй станет «висячей ссылкой». Удаляйте **оба** вместе или **ни одного**.
3. **`tests/test_*.py` docstring** — `"""[STAGE5-T13] C13: …` — оставьте, это объяснение теста.
4. **`js/changelog.js`** — `[STAGE1:webhook-train-completed]` и подобные — это часть пользовательской истории изменений, а не «якорь патчера». Не трогать.
5. **`README.md`, `docs/adr/*.md`** — вообще не в этом прогоне. Если хочется — отдельный маленький скрипт для markdown, но там теги обычно в тексте, и они полезны.
6. **`i18n.js` / `index.html`** — якоря `[FRONTEND:…]` в JS не матчатся (нет `FRONTEND` в `PREFIX`), в HTML — если там `<!-- [STAGE…] -->`, скрипт их уберёт. Проверьте `git diff` на `index.html` — если что-то поменялось, глазами.

---

## Мини-план на 10 минут

```bash
git checkout -b chore/strip-patch-tags
python scripts/strip_patch_tags.py            # аудит цифр
python scripts/strip_patch_tags.py --apply
git diff --stat
pytest -q -m "not slow and not ml"            # ~30 сек
ruff check . && mypy .
# Если всё зелёное:
git add -A && git commit -m "chore: strip auto-patcher anchor comments"
git push -u origin chore/strip-patch-tags
```
