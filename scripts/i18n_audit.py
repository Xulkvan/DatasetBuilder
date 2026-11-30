#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
i18n_audit.py — Комплексный анализатор локализации DatasetBuilder (v2).

Улучшения:
1. Использует AST (Abstract Syntax Tree) для Python-файлов.
2. Игнорирует docstrings, комментарии, логи (logger, print, log_status).
3. Игнорирует первый аргумент (fallback) в HTTPException.
4. Использует лексер для JS/HTML, игнорируя блочные комментарии и console.*.
"""

import re
import ast
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
I18N_PATH = ROOT / "i18n.js"

# Директории и файлы, которые не проверяем
IGNORE_DIRS = {".git", "venv", ".venv", "node_modules", "dist", "build", "__pycache__", "tests", "scripts",
               "edge_runtime", "sdk"}
IGNORE_FILES = {"i18n-fallback.js", "purify.min.js", "changelog.js"}

CYRILLIC_RE = re.compile(r'[\u0400-\u04FF]')
JS_STRING_RE = re.compile(r'([\'"`])((?:\\.|(?!\1).)*?)\1', re.DOTALL)


def extract_js_dict(content, dict_name):
    """Парсит объект из i18n.js с помощью подсчета скобок."""
    start_match = re.search(rf'\b{dict_name}\s*:\s*\{{', content)
    if not start_match:
        return {}

    start_idx = start_match.end() - 1
    depth = 1
    i = start_idx + 1

    while i < len(content) and depth > 0:
        if content[i] == '{':
            depth += 1
        elif content[i] == '}':
            depth -= 1
        elif content[i] in ("'", '"', '`'):
            quote = content[i]
            i += 1
            while i < len(content) and content[i] != quote:
                if content[i] == '\\':
                    i += 1
                i += 1
        i += 1

    dict_body = content[start_idx:i]
    kv_re = re.compile(r"""['"]([^'"]+)['"]\s*:\s*(['"])((?:\\.|(?!\2).)*?)\2""", re.DOTALL)
    result = {}
    for match in kv_re.finditer(dict_body):
        result[match.group(1)] = match.group(3)
    return result


def check_i18n_js():
    print("=" * 70)
    print("1. АНАЛИЗ i18n.js")
    print("=" * 70)
    if not I18N_PATH.exists():
        print(f"[ERR] Файл {I18N_PATH} не найден!")
        return

    content = I18N_PATH.read_text(encoding="utf-8")
    ru_dict = extract_js_dict(content, "ru")
    en_dict = extract_js_dict(content, "en")

    print(f"Найдено ключей: RU = {len(ru_dict)}, EN = {len(en_dict)}\n")

    ru_keys = set(ru_dict.keys())
    en_keys = set(en_dict.keys())
    missing_en = ru_keys - en_keys
    extra_en = en_keys - ru_keys

    if missing_en:
        print(f"[ERR] ОТСУТСТВУЮТ в EN ({len(missing_en)}):")
        for k in sorted(missing_en):
            print(f"   - {k} (RU: {ru_dict[k][:40]}...)")
    if extra_en:
        print(f"[WARN] ЛИШНИЕ в EN ({len(extra_en)}):")
        for k in sorted(extra_en):
            print(f"   - {k} (EN: {en_dict[k][:40]}...)")
    if not missing_en and not extra_en:
        print("[OK] Наборы ключей в RU и EN полностью совпадают.")

    print("-" * 70)
    ru_in_en = [(k, v) for k, v in en_dict.items() if CYRILLIC_RE.search(v)]
    if ru_in_en:
        print(f"[ERR] НАЙДЕНА КИРИЛЛИЦА В EN ({len(ru_in_en)}):")
        for k, v in ru_in_en:
            print(f"   - {k}: {v}")
    else:
        print("[OK] В английском словаре нет кириллицы.")
    print()


# ==============================================================================
# СКАНИРОВАНИЕ PYTHON (AST PARSER)
# ==============================================================================
class PythonI18nVisitor(ast.NodeVisitor):
    def __init__(self):
        self.parents = []
        self.issues = []
        self.ignored_loggers = {'print', 'log_status', 'info', 'warning', 'error', 'debug', 'exception', 'critical'}

    def generic_visit(self, node):
        self.parents.append(node)
        super().generic_visit(node)
        self.parents.pop()

    def visit_Constant(self, node):
        if isinstance(node.value, str) and CYRILLIC_RE.search(node.value):
            skip = False
            parent = self.parents[-1] if self.parents else None

            # 1. Игнорируем docstrings
            if isinstance(parent, ast.Expr) and isinstance(parent.value, ast.Constant):
                if len(self.parents) > 2 and isinstance(self.parents[-2], (ast.Module, ast.ClassDef, ast.FunctionDef,
                                                                           ast.AsyncFunctionDef)):
                    skip = True

            # 2. Игнорируем логи и принты
            if not skip and isinstance(parent, ast.Call):
                func_name = ""
                if isinstance(parent.func, ast.Name):
                    func_name = parent.func.id
                elif isinstance(parent.func, ast.Attribute):
                    func_name = parent.func.attr

                if func_name in self.ignored_loggers or func_name == 'logger' or func_name == 'log':
                    skip = True

            # 3. Игнорируем первый аргумент (fallback) в HTTPException
            if not skip and isinstance(parent, ast.Call):
                is_http_exc = False
                if isinstance(parent.func, ast.Name) and parent.func.id == 'HTTPException':
                    is_http_exc = True
                elif isinstance(parent.func, ast.Attribute) and parent.func.attr == 'HTTPException':
                    is_http_exc = True

                if is_http_exc and len(parent.args) >= 2:
                    if parent.args[1] == node:
                        skip = True

            if not skip:
                self.issues.append((node.lineno, node.value[:80]))

        self.generic_visit(node)


def scan_python_file(filepath):
    try:
        source = filepath.read_text(encoding="utf-8")
        tree = ast.parse(source)
        visitor = PythonI18nVisitor()
        visitor.visit(tree)
        return visitor.issues
    except Exception:
        # Не выводим ошибку парсинга, чтобы не спамить, если файл битый
        return []


# ==============================================================================
# СКАНИРОВАНИЕ JS / HTML (CUSTOM LEXER)
# ==============================================================================
def scan_js_code(code):
    issues = []
    i = 0
    line = 1
    in_block_comment = False
    in_line_comment = False

    while i < len(code):
        c = code[i]

        if c == '\n':
            line += 1
            in_line_comment = False
            i += 1
            continue

        if in_line_comment:
            i += 1
            continue

        if in_block_comment:
            if c == '*' and i + 1 < len(code) and code[i + 1] == '/':
                in_block_comment = False
                i += 2
            else:
                i += 1
            continue

        if c == '/' and i + 1 < len(code) and code[i + 1] == '/':
            in_line_comment = True
            i += 2
            continue

        if c == '/' and i + 1 < len(code) and code[i + 1] == '*':
            in_block_comment = True
            i += 2
            continue

        if c in ('"', "'", '`'):
            quote = c
            i += 1
            start = i
            while i < len(code):
                if code[i] == '\\':
                    i += 2
                elif code[i] == quote:
                    break
                elif code[i] == '\n':
                    line += 1
                    i += 1
                else:
                    i += 1

            text = code[start:i]
            if CYRILLIC_RE.search(text):
                # Проверяем префикс: если это console.log("..."), пропускаем
                prefix = code[max(0, start - 40):start]
                clean_prefix = re.sub(r'\s+', '', prefix)
                if 'console.' in clean_prefix and ')' not in clean_prefix:
                    pass  # Skip
                else:
                    issues.append((line, text[:80]))
            i += 1  # skip closing quote
            continue

        i += 1
    return issues


def scan_html_file(filepath):
    try:
        content = filepath.read_text(encoding="utf-8")
        # Убираем HTML-комментарии
        content = re.sub(r'<!--.*?-->', '', content, flags=re.DOTALL)

        issues = []
        lines = content.splitlines()

        for idx, line in enumerate(lines, 1):
            # Игнорируем теги script и style
            if "<script" in line.lower() or "<style" in line.lower():
                continue

            # Текст между тегами
            for match in re.finditer(r'>([^<]+)<', line):
                text = match.group(1).strip()
                if CYRILLIC_RE.search(text):
                    issues.append((idx, text[:80]))

            # Атрибуты
            attr_re = re.compile(r'\b(placeholder|title|aria-label|data-tooltip)=[\'"]([^\'"]+)[\'"]')
            for match in attr_re.finditer(line):
                if CYRILLIC_RE.search(match.group(2)) and "data-i18n" not in line:
                    issues.append((idx, f"Attr {match.group(1)}: {match.group(2)[:50]}"))

        return issues
    except Exception:
        return []


def scan_codebase():
    print("=" * 70)
    print("2. ПОИСК ХАРДКОДНЫХ СТРОК В КОДЕ")
    print("=" * 70)

    total_issues = 0

    # JS
    for p in ROOT.glob("js/**/*.js"):
        if p.name in IGNORE_FILES or "vendor" in p.parts:
            continue
        try:
            issues = scan_js_code(p.read_text(encoding="utf-8"))
            if issues:
                print(f"\n[FILE] {p.relative_to(ROOT)}")
                for idx, t in issues:
                    print(f"  [{idx:4}] {t}")
                    total_issues += 1
        except Exception:
            pass

    # HTML
    for p in ROOT.glob("*.html"):
        issues = scan_html_file(p)
        if issues:
            print(f"\n[FILE] {p.relative_to(ROOT)}")
            for idx, t in issues:
                print(f"  [{idx:4}] {t}")
                total_issues += 1

    # Python
    py_files = [ROOT / "app.py"] + list(ROOT.glob("routers/*.py")) + list(ROOT.glob("services/*.py"))
    for p in py_files:
        if p.name in IGNORE_FILES:
            continue
        issues = scan_python_file(p)
        if issues:
            print(f"\n[FILE] {p.relative_to(ROOT)}")
            for idx, t in issues:
                print(f"  [{idx:4}] {t}")
                total_issues += 1

    if total_issues == 0:
        print("\n[OK] Хардкодных строк не найдено!")
    else:
        print(f"\n[WARN] Найдено {total_issues} потенциальных хардкодных строк.")


if __name__ == "__main__":
    check_i18n_js()
    scan_codebase()
