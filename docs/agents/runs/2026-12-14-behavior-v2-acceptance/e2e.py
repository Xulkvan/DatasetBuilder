"""Client for the plan §7 end-to-end acceptance run on the isolated :8010 instance.

Run evidence, not product code: it speaks to `http://127.0.0.1:8010` only, holds the
CSRF cookie/header pair the shipped UI sends, and prints the JSON it got. `:8000`
is never referenced. `db` reads the demo SQLite file read-only for state checks.

Usage (from the repository root):
    py -3.13 docs/agents/runs/2026-12-14-behavior-v2-acceptance/e2e.py summary 1
    py -3.13 .../e2e.py review 1
    py -3.13 .../e2e.py thresholds 1
    py -3.13 .../e2e.py calibrate 1
    py -3.13 .../e2e.py reset 1
    py -3.13 .../e2e.py train 1
    py -3.13 .../e2e.py meta 1
    py -3.13 .../e2e.py recompute 3 empty
    py -3.13 .../e2e.py pipeline 3
    py -3.13 .../e2e.py predict 17777            # first annotation of project 1
    py -3.13 .../e2e.py db
"""
from __future__ import annotations

import http.cookiejar
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8010"
DEMO_ROOT = os.path.join(os.environ["TEMP"], "pdb-baseline")
DB = os.path.join(DEMO_ROOT, "data", "dataset.db")

_jar = http.cookiejar.CookieJar()
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_jar))


def _csrf() -> str | None:
    for cookie in _jar:
        if cookie.name == "pdb_csrf":
            return cookie.value
    return None


def call(method: str, path: str, body: dict | None = None) -> tuple[int, object]:
    if not _csrf():
        # The shipped page sets the double-submit cookie on the first GET.
        try:
            _opener.open(BASE + "/", timeout=10).read()
        except urllib.error.HTTPError:
            pass
    data = None
    headers = {"Accept": "application/json",
               # The shipped middleware's CSRF gate is this header/value pair
               # (security.py: CSRF_HEADER / CSRF_VALUE), not only the cookie.
               "X-Requested-With": "DatasetBuilder"}
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    token = _csrf()
    if token:
        headers["X-CSRF-Token"] = token
    request = urllib.request.Request(BASE + path, data=data, headers=headers,
                                     method=method)
    try:
        with _opener.open(request, timeout=120) as response:
            raw = response.read()
            return response.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        try:
            return exc.code, json.loads(raw)
        except ValueError:
            return exc.code, raw.decode(errors="replace")[:300]


def show(label: str, value: object) -> None:
    print(f"== {label}")
    print(json.dumps(value, ensure_ascii=False, indent=2, default=str))


def db_report() -> None:
    con = sqlite3.connect("file:" + DB + "?mode=ro", uri=True)
    print("projects:", con.execute(
        "select id, name from projects order by id").fetchall())
    print("labels:", con.execute("""
        select i.project_id, a.behavior, a.behavior_source, count(*)
        from annotations a join images i on i.id = a.image_id
        where i.is_deleted = 0 group by 1, 2, 3 order by 1""").fetchall())
    print("calibrations:", con.execute(
        "select project_id, length(payload) from behavior_calibrations").fetchall())
    print("engines:", con.execute(
        "select `key`, value from settings where `key` like 'behavior_engine_%'").fetchall())
    con.close()
    models = os.path.join(DEMO_ROOT, "models")
    for directory, _, files in os.walk(models):
        for name in files:
            if name.startswith("behavior"):
                print("artifact:", os.path.relpath(os.path.join(directory, name), models))


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 2
    command = argv[1]
    if command == "db":
        db_report()
        return 0
    if command == "pipeline":
        code, body = call("GET", f"/api/projects/{argv[2]}/pipeline/status")
        show(f"pipeline {argv[2]}", {"status": code, "body": body})
        return 0 if code == 200 else 1

    project = argv[2]
    paths = {
        "summary": ("GET", f"/api/projects/{project}/behavior/summary"),
        "thresholds": ("GET", f"/api/projects/{project}/behavior/thresholds"),
        "review": ("GET", f"/api/projects/{project}/behavior/review?limit=100"),
        "review-disagreements": (
            "GET", f"/api/projects/{project}/behavior/review?limit=100&only_disagreements=true"),
        "calibrate": ("POST", f"/api/projects/{project}/behavior/calibrate"),
        "reset": ("DELETE", f"/api/projects/{project}/behavior/calibrate"),
        "train": ("POST", f"/api/projects/{project}/behavior/train_classifier"),
        "meta": ("GET", f"/api/projects/{project}/behavior/classifier_meta"),
    }
    if command == "recompute":
        mode = argv[3] if len(argv) > 3 else "empty"
        code, body = call("POST", f"/api/projects/{project}/behavior/recompute",
                          {"mode": mode})
        show(f"recompute {project} {mode}", {"status": code, "body": body})
        return 0 if code == 200 else 1
    if command == "predict":
        # What the inspector's "behaviour" button sends: the first box's points,
        # its bbox and the animal id.
        code, boxes = call("GET", f"/api/images/{project}/annotations")
        if code != 200 or not isinstance(boxes, list) or not boxes:
            show("predict: no boxes", {"status": code, "body": boxes})
            return 1
        box = boxes[0]
        payload = {
            "keypoints": [{"name": p["name"], "x": p["x"], "y": p["y"],
                           "visibility": p.get("visibility", 1.0)}
                          for p in box.get("keypoints", [])],
            "bbox": {"x": box["x"], "y": box["y"], "w": box["w"], "h": box["h"]},
            "animal_id": box.get("animal_id"),
        }
        code, body = call("POST", f"/api/images/{project}/predict_behavior", payload)
        show(f"predict image {project}", {"status": code, "body": body})
        return 0 if code == 200 else 1
    if command == "label":
        # `label <image_id> <behavior>` — what the canvas does: read the boxes,
        # change one behaviour, send the list back WITHOUT behavior_source, so the
        # server derives `manual` (routers/images.py::_behavior_source_for_save).
        image_id, behavior = argv[2], argv[3]
        code, boxes = call("GET", f"/api/images/{image_id}/annotations")
        if code != 200 or not isinstance(boxes, list):
            show("label: read failed", {"status": code, "body": boxes})
            return 1
        if len(boxes) != 1:
            show("label: expected one box", {"count": len(boxes)})
            return 1
        boxes[0]["behavior"] = behavior
        code, saved = call("POST", f"/api/images/{image_id}/annotations", boxes)
        show(f"label image {image_id} -> {behavior}",
             {"status": code, "body": saved})
        return 0 if code == 200 else 1
    if command not in paths:
        print(f"unknown command {command!r}")
        return 2
    method, path = paths[command]
    body = {} if method == "POST" else None
    code, payload = call(method, path, body)
    show(f"{command} project {project}", {"status": code, "body": payload})
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
