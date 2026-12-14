"""Reset the recompute-scratch project (3) to its documented demo state.

Run evidence, not product code. Writes only the demo DATA_ROOT database.

State it restores (see `demo-seed.py`):
- frame 25: box 25 = `stand`, source NULL (the human label of the mixed frame);
- box 26 on frame 25, and boxes 27/28 on frames 26/27: behavior NULL, source NULL;
- the project's engine word is removed (configured `auto`).

Usage: py -3.13 docs/agents/runs/2026-12-13-behavior-v2-s3/demo-reset-scratch.py
"""
import os
import sqlite3

DB = os.path.join(os.environ["TEMP"], "pdb-baseline", "data", "dataset.db")


def main() -> None:
    conn = sqlite3.connect(DB)
    conn.execute(
        "update annotations set behavior = NULL, behavior_source = NULL "
        "where id in (26, 27, 28)")
    conn.execute(
        "update annotations set behavior = 'stand', behavior_source = NULL where id = 25")
    conn.execute("delete from settings where key = 'behavior_engine_3'")
    conn.commit()
    rows = conn.execute(
        "select a.id, a.behavior, a.behavior_source from annotations a "
        "join images i on i.id = a.image_id where i.project_id = 3 order by a.id").fetchall()
    print("project 3:", rows)


if __name__ == "__main__":
    main()
