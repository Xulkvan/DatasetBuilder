"""Inspect the :8010 demo SQLite database (read-only). Run evidence, not product code.

Usage: py -3.13 docs/agents/runs/2026-12-13-behavior-v2-s3/demo-inspect.py
"""
import os
import sqlite3

DB = os.path.join(os.environ["TEMP"], "pdb-baseline", "data", "dataset.db")


def main() -> None:
    conn = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    q = lambda sql: conn.execute(sql).fetchall()  # noqa: E731
    print("db:", DB)
    print("tables:", [r[0] for r in q(
        "select name from sqlite_master where type='table' order by name")])
    print("projects:", q("select id,name,object_class,is_deleted from projects"))
    print("images by project:", q("select project_id,count(*) from images group by project_id"))
    print("annotations:", q(
        "select i.project_id, count(*), "
        "sum(case when a.behavior is null then 0 else 1 end) "
        "from annotations a join images i on i.id=a.image_id group by i.project_id"))
    print("behavior_source:", q(
        "select behavior_source, count(*) from annotations group by behavior_source"))
    print("settings:", q("select key, substr(value,1,80) from settings"))
    for table in ("projects", "images", "annotations", "keypoints", "videos"):
        print(f"{table} cols:", [r[1] for r in q(f"pragma table_info({table})")])
    print("image sample:", q("select * from images order by id limit 1"))
    print("ann sample:", q("select * from annotations order by id limit 1"))
    print("kp sample:", q("select * from keypoints order by id limit 3"))


if __name__ == "__main__":
    main()
