# Architecture Decision Records

Архитектурные решения проекта DatasetBuilder. Формат — [Michael Nygard ADR](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions).

| ID | Решение | Статус |
|----|---------|--------|
| [0001](0001-local-vs-team-mode.md) | Local vs Team режим | Accepted |
| [0002](0002-image-letterbox-640.md) | Letterbox 640×640 | Accepted |
| [0003](0003-sqlite-vs-postgres.md) | SQLite vs PostgreSQL | Accepted |
| [0004](0004-csrf-double-submit.md) | CSRF double-submit cookie | Accepted |
| [0005](0005-ssrf-protection.md) | SSRF protection | Accepted |
| [0006](0006-api-v2-fail-closed.md) | API v2 fail-closed | Accepted |
| [0007](0007-ssrf-stream-protection.md) | SSRF для RTSP/HTTP стримов | Accepted |
| [0008](0008-rate-limiter-multiworker.md) | Rate limiter multi-worker | Accepted |
| [0009](0009-model-supply-chain.md) | Model SHA256 supply-chain | Accepted |
| [0010](0010-rbac-fail-closed.md) | RBAC fail-closed | Accepted |
| [0011](0011-full-backup-format.md) | Full project backup format | Accepted |
| [0012](0012-api-v2-project-scoping.md) | API v2 project scoping | Accepted |
| [0013](0013-ssrf-dns-pinning.md) | SSRF DNS pinning | Accepted |
| [0014](0014-model-vs-display-image.md) | Model assets vs display assets | Accepted (V16.0) |
| [0015](0015-motion-system.md) | Motion system and tokens | Accepted (V16.0) |
| [0016](0016-i18n-contract.md) | i18n contract and strict enforcement | Accepted (V16.0) |
| [0017](0017-icon-system.md) | Icon system and emoji removal | Accepted (V16.0) |
| [0018](0018-request-dedupe.md) | Дедупликация холодных GET-запросов на границе fetch | Accepted (V16.0, W2a) |
| [0019](0019-fixed-chrome-scrolling-canvas.md) | Неподвижный chrome, прокручиваемый канвас | Accepted (V16.0, W2a) |
| [0020](0020-audit-followup-scope.md) | Что остаётся вне 16.0.0 после аудита M6 | Accepted (V16.0) |
| [0021](0021-apple-pro-shell.md) | Apple Pro shell: единый тулбар, rail, инспектор справа | Accepted (V16.0.0, implemented) |
| [0022](0022-dataset-import-keypoints.md) | Импорт COCO/YOLO-pose: пересчёт в 640, схема из датасета, алиасы | Accepted (V16.1, Phase 1) |
| [0023](0023-import-schema-conflict-ux.md) | Конфликт схемы при импорте: inspect / commit / cancel, orphan-политика | Accepted (V16.1, Phase 2) |
| [0024](0024-keypoint-schema-edges.md) | Точный граф скелета (`edges`) в схеме проекта | Accepted (V16.1, Phase 3) |
| [0025](0025-keypoint-canonical.md) | Явное каноническое имя точки (`canonical`) в схеме проекта | Accepted (V16.1, Phase 3) |
| [0026](0026-behavior-engine-v2.md) | Движок поведения v2: длины торса, правила, калибровка, гейт ML | Accepted (V16.2.0) |

## Шаблон нового ADR

```markdown
# ADR-NNNN: <Решение>

## Статус
Proposed

## Контекст
<Почему возник вопрос>

## Решение
<Что решили>

## Последствия
<Плюсы, минусы, риски>

## Альтернативы
<Что рассматривали>
```
