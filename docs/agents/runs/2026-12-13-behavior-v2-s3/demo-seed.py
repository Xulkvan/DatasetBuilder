"""Seed the :8010 demo database with a recompute sandbox (run evidence, not product code).

Why: acceptance 8 needs "Recompute behaviour" to have empty frames to fill without touching
project 1's 24 labelled frames (its label set is the S2/S4 eval baseline). This script only
writes to the demo DATA_ROOT database (`%TEMP%\\pdb-baseline/data/dataset.db`), never to the
repository or to an uploaded file.

What it creates, idempotently:

- project "S3 recompute scratch" (object_class pig);
- 3 frames copied from project 1 (same files on disk, no new uploads);
- frame 1: two boxes, one labelled `stand` with no source, one empty  -> mixed frame;
- frame 2: one empty box                                             -> the automatic path;
- frame 3: one empty box.

Usage: py -3.13 docs/agents/runs/2026-12-13-behavior-v2-s3/demo-seed.py [--drop]
"""
import os
import sqlite3
import sys
from datetime import datetime, timezone

DB = os.path.join(os.environ["TEMP"], "pdb-baseline", "data", "dataset.db")
PROJECT_NAME = "S3 recompute scratch"


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")


def main() -> int:
    drop = "--drop" in sys.argv
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    existing = cur.execute(
        "select id from projects where name = ?", (PROJECT_NAME,)).fetchone()
    if existing and drop:
        pid = existing["id"]
        ids = [r[0] for r in cur.execute(
            "select id from images where project_id = ?", (pid,))]
        for image_id in ids:
            ann = [r[0] for r in cur.execute(
                "select id from annotations where image_id = ?", (image_id,))]
            for ann_id in ann:
                cur.execute("delete from keypoints where annotation_id = ?", (ann_id,))
            cur.execute("delete from annotations where image_id = ?", (image_id,))
        cur.execute("delete from images where project_id = ?", (pid,))
        cur.execute("delete from settings where key = ?", (f"behavior_engine_{pid}",))
        cur.execute("delete from behavior_calibrations where project_id = ?", (pid,))
        cur.execute("delete from projects where id = ?", (pid,))
        conn.commit()
        print(f"dropped project {pid}")
        return 0
    if existing:
        print(f"project already seeded: id={existing['id']}")
        return 0

    cur.execute(
        "insert into projects (name, created_at, is_deleted, object_class, "
        "object_class_source) values (?, ?, 0, 'pig', 'list')",
        (PROJECT_NAME, now()))
    pid = cur.lastrowid

    sources = [r for r in cur.execute(
        "select * from images where project_id = 1 and is_deleted = 0 order by id limit 3")]
    if len(sources) < 3:
        raise SystemExit("project 1 has fewer than 3 images; refusing to seed")

    for index, image in enumerate(sources):
        values = {k: image[k] for k in image.keys()
                  if k not in ("id", "project_id", "filename", "created_at")}
        values["project_id"] = pid
        values["filename"] = f"s3-scratch-{index}.jpg"
        values["created_at"] = now()
        cols = ", ".join(values)
        marks = ", ".join("?" for _ in values)
        cur.execute(f"insert into images ({cols}) values ({marks})", tuple(values.values()))
        new_image = cur.lastrowid

        anns = [r for r in cur.execute(
            "select * from annotations where image_id = ? order by id", (image["id"],))]
        copies = anns[:1]
        if index == 0 and anns:
            copies = [anns[0], anns[0]]  # second box on frame 1: the mixed frame
        for position, ann in enumerate(copies):
            offset = 0.02 * position
            cur.execute(
                "insert into annotations (image_id, x, y, w, h, label, confidence, "
                "is_frozen, behavior, behavior_source, animal_id) "
                "values (?,?,?,?,?,?,NULL,0,NULL,NULL,NULL)",
                (new_image, min(ann["x"] + offset, 0.9), min(ann["y"] + offset, 0.9),
                 ann["w"], ann["h"], ann["label"]))
            new_ann = cur.lastrowid
            # fetchall() before inserting: re-using the cursor inside its own
            # iteration ended the keypoint copy after the first row (the first
            # seed wrote one point per box and the behaviour stage had no spine).
            points = cur.execute(
                "select name, x, y, visibility from keypoints where annotation_id = ?",
                (ann["id"],)).fetchall()
            for kp in points:
                cur.execute(
                    "insert into keypoints (annotation_id, name, x, y, visibility) "
                    "values (?,?,?,?,?)",
                    (new_ann, kp["name"], kp["x"] + offset, kp["y"] + offset,
                     kp["visibility"]))
            if index == 0 and position == 0:
                cur.execute(
                    "update annotations set behavior = 'stand', behavior_source = null "
                    "where id = ?", (new_ann,))

    conn.commit()
    print(f"seeded project {pid}: images {[r[0] for r in cur.execute(
        'select id from images where project_id = ?', (pid,))]}")
    for row in cur.execute(
            "select a.id, a.image_id, a.x, a.behavior, a.behavior_source "
            "from annotations a join images i on i.id=a.image_id "
            "where i.project_id = ? order by a.id", (pid,)):
        print(dict(row))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
