"""Seed a synthetic ML demo project on :8010 so the promoted-model UI is reachable.

Run evidence, not product code. Writes only the demo DATA_ROOT database.

Why: on the project-31 fixture `walk: 1` refuses training (acceptance 1), so the
"model active / not active", `engine=ml` and the classifier branch of "recompute"
have no live state to look at. This project is built so the **rules are measurably
wrong** and a RandomForest can learn the real boundary:

    nose_drop < 0.8 -> stand,  nose_drop >= 0.8 -> eat

The shipped rule calls `eat` only at `nose_drop >= 1.0`, so it mislabels 0.8/0.9.
Five values below the boundary and seven above, times three animal groups:
36 labelled frames, 15 stand / 21 eat, 3 fold groups — every gate passes.

Usage:
    py -3.13 docs/agents/runs/2026-12-13-behavior-v2-s3/demo-seed-ml.py
    py -3.13 docs/agents/runs/2026-12-13-behavior-v2-s3/demo-seed-ml.py --drop
"""
import os
import sqlite3
import sys
from datetime import datetime, timezone

DB = os.path.join(os.environ["TEMP"], "pdb-baseline", "data", "dataset.db")
PROJECT_NAME = "S3 ML demo"
FRAME_FILE = os.path.join(os.environ["TEMP"], "pdb-baseline", "uploads", "s2demo",
                          "frame_000.jpg")
VALUES = (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4)
ANIMALS = (101, 102, 103)
# withers/hip fix the torso length at 0.3 and the spine line at y=0.2
WITHERS = (0.30, 0.20)
HIP = (0.60, 0.20)
SPINE = (0.45, 0.20)
TAIL = (0.70, 0.20)
LEG_Y = 0.35           # hoof_offset = (0.35 - 0.20) / 0.30 = 0.5 (stands)
BODY_LEN = 0.30


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")


def keypoints(nose_drop: float) -> list[tuple[str, float, float]]:
    nose_y = SPINE[1] + nose_drop * BODY_LEN
    return [
        ("nose", 0.20, nose_y),
        ("withers", *WITHERS),
        ("mid_spine", *SPINE),
        ("hip", *HIP),
        ("tail_base", *TAIL),
        ("hoof_FL", 0.32, LEG_Y),
        ("hoof_FR", 0.38, LEG_Y),
        ("hoof_RL", 0.55, LEG_Y),
        ("hoof_RR", 0.61, LEG_Y),
    ]


def main() -> int:
    drop = "--drop" in sys.argv
    if not os.path.exists(FRAME_FILE):
        raise SystemExit(f"missing demo frame {FRAME_FILE}")
    conn = sqlite3.connect(DB)
    cur = conn.cursor()

    row = cur.execute("select id from projects where name = ?", (PROJECT_NAME,)).fetchone()
    if row:
        pid = row[0]
        if not drop:
            print(f"project already seeded: id={pid}")
            return 0
        for (image_id,) in cur.execute(
                "select id from images where project_id = ?", (pid,)).fetchall():
            for (ann_id,) in cur.execute(
                    "select id from annotations where image_id = ?", (image_id,)).fetchall():
                cur.execute("delete from keypoints where annotation_id = ?", (ann_id,))
            cur.execute("delete from annotations where image_id = ?", (image_id,))
        cur.execute("delete from images where project_id = ?", (pid,))
        cur.execute("delete from settings where key = ?", (f"behavior_engine_{pid}",))
        cur.execute("delete from projects where id = ?", (pid,))
        conn.commit()
        print(f"dropped project {pid}")
        return 0

    cur.execute(
        "insert into projects (name, created_at, is_deleted, object_class, "
        "object_class_source) values (?, ?, 0, 'pig', 'list')",
        (PROJECT_NAME, now()))
    pid = cur.lastrowid

    samples = [(animal, value) for animal in ANIMALS for value in VALUES]
    per_image = 3
    for chunk_start in range(0, len(samples), per_image):
        chunk = samples[chunk_start:chunk_start + per_image]
        index = chunk_start // per_image
        cur.execute(
            "insert into images (project_id, filename, path, width, height, is_deleted, "
            "created_at, original_width, original_height, is_stream_frame, is_hard, "
            "review_status, revision) values (?,?,?,640,640,0,?,640,640,0,0,'unassigned',1)",
            (pid, f"s3-ml-{index:02d}.jpg", FRAME_FILE, now()))
        image_id = cur.lastrowid
        for animal, nose_drop in chunk:
            cur.execute(
                "insert into annotations (image_id, x, y, w, h, label, confidence, "
                "is_frozen, behavior, behavior_source, animal_id) "
                "values (?,?,?,?,?,'pig',NULL,0,?, 'manual', ?)",
                (image_id, 0.10, 0.10, 0.80, 0.50,
                 "eat" if nose_drop >= 0.8 else "stand", animal))
            ann_id = cur.lastrowid
            for name, x, y in keypoints(nose_drop):
                cur.execute(
                    "insert into keypoints (annotation_id, name, x, y, visibility) "
                    "values (?,?,?,?,1.0)", (ann_id, name, x, y))

    conn.commit()
    print(f"seeded project {pid}: {len(samples)} labelled boxes, "
          f"{len(samples) // per_image} images")
    for (behavior, count) in cur.execute(
            "select a.behavior, count(*) from annotations a join images i on i.id=a.image_id "
            "where i.project_id = ? group by a.behavior", (pid,)):
        print(f"  {behavior}: {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
