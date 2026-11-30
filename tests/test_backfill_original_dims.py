"""Blocker 3 (V16): the backfill script is diagnostic only.

`original_*` is the pre-letterbox source size. The script can only measure the
*content* size of the stored 640x640 asset, so writing it would corrupt export
metadata. These tests pin the refusal and prove nothing in the DB or in
`_build_letterbox_meta` moves.
"""
import importlib.util
import logging
from datetime import datetime
from pathlib import Path

import pytest
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from config import FIXED_SIZE, LETTERBOX_FILL
from models import Base, ImageModel, Project
from services.export_service import _build_letterbox_meta

ROOT = Path(__file__).resolve().parents[1]


def _load_module():
    path = ROOT / "scripts" / "backfill_original_dims.py"
    spec = importlib.util.spec_from_file_location("backfill_original_dims", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _letterboxed_jpeg(path: Path, content: tuple[int, int]) -> None:
    """A stored model asset: content on the (114,114,114) fill, centred."""
    canvas = Image.new("RGB", FIXED_SIZE, LETTERBOX_FILL)
    w = min(content[0], FIXED_SIZE[0])
    h = min(content[1], FIXED_SIZE[1])
    tile = Image.new("RGB", (w, h), (30, 120, 60))
    canvas.paste(tile, ((FIXED_SIZE[0] - w) // 2, (FIXED_SIZE[1] - h) // 2))
    canvas.save(path, "JPEG", quality=95)


@pytest.fixture
def db_env(monkeypatch, tmp_path):
    module = _load_module()
    engine = create_engine(f"sqlite:///{tmp_path / 'backfill.db'}")
    Base.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine)

    img_dir = tmp_path / "data"
    img_dir.mkdir()
    asset = img_dir / "a.jpg"
    _letterboxed_jpeg(asset, (640, 360))

    db = SessionLocal()
    try:
        p = Project(name="backfill", created_at=datetime.utcnow(), is_deleted=False,
                    object_class="pig", object_class_source="list")
        db.add(p)
        db.commit()
        db.refresh(p)
        db.add_all([
            ImageModel(project_id=p.id, filename="a.jpg", path=str(asset),
                       width=640, height=640, is_deleted=False,
                       created_at=datetime.utcnow()),
            ImageModel(project_id=p.id, filename="half.jpg", path=str(asset),
                       width=640, height=640, is_deleted=False,
                       original_width=400, created_at=datetime.utcnow()),
            ImageModel(project_id=p.id, filename="half_h.jpg", path=str(asset),
                       width=640, height=640, is_deleted=False,
                       original_height=300, created_at=datetime.utcnow()),
        ])
        db.commit()
    finally:
        db.close()

    monkeypatch.setattr(module, "SessionLocal", SessionLocal)
    monkeypatch.setattr(module, "DATA_ROOT", str(tmp_path))
    return module, SessionLocal


def _state(SessionLocal):
    db = SessionLocal()
    try:
        rows = db.query(ImageModel).order_by(ImageModel.id).all()
        return [(r.filename, r.original_width, r.original_height)
                for r in rows], _build_letterbox_meta(rows)
    finally:
        db.close()


def test_apply_is_refused_and_writes_nothing(db_env, monkeypatch):
    module, SessionLocal = db_env
    before_rows, before_meta = _state(SessionLocal)

    monkeypatch.setattr("sys.argv", ["backfill_original_dims.py", "--apply"])
    rc = module.main()

    assert rc == 2, "--apply must refuse with exit code 2"
    after_rows, after_meta = _state(SessionLocal)
    assert after_rows == before_rows
    assert all(w is None and h is None for name, w, h in after_rows
               if name == "a.jpg"), after_rows
    assert after_meta == before_meta


def test_dry_run_counts_confident_rows_and_writes_nothing(db_env, monkeypatch, caplog):
    module, SessionLocal = db_env
    before_rows, before_meta = _state(SessionLocal)

    monkeypatch.setattr("sys.argv", ["backfill_original_dims.py"])
    with caplog.at_level(logging.INFO, logger="db"):
        rc = module.main()

    assert rc == 0
    messages = [rec.getMessage() for rec in caplog.records]
    # One fully-null row is measurable; the two half-filled rows are not.
    assert any("confident=1" in m and "partial=2" in m for m in messages), messages
    after_rows, after_meta = _state(SessionLocal)
    assert after_rows == before_rows
    assert after_meta == before_meta


def test_half_filled_rows_are_partial_and_left_alone(db_env, monkeypatch, caplog):
    """The dry run reads the DB, so this is not short-circuited by `--apply`."""
    module, SessionLocal = db_env
    monkeypatch.setattr("sys.argv", ["backfill_original_dims.py"])
    with caplog.at_level(logging.INFO, logger="db"):
        assert module.main() == 0

    messages = [rec.getMessage() for rec in caplog.records]
    assert any("confident=1" in m and "partial=2" in m for m in messages), messages
    db = SessionLocal()
    try:
        rows = {r.filename: (r.original_width, r.original_height)
                for r in db.query(ImageModel).all()}
    finally:
        db.close()
    assert rows["a.jpg"] == (None, None), rows
    assert rows["half.jpg"] == (400, None), rows
    assert rows["half_h.jpg"] == (None, 300), rows


def test_limit_is_still_honoured(db_env, monkeypatch, caplog):
    module, SessionLocal = db_env
    monkeypatch.setattr("sys.argv", ["backfill_original_dims.py", "--limit", "1"])
    with caplog.at_level(logging.INFO, logger="db"):
        assert module.main() == 0
    assert any("total=1" in rec.getMessage() for rec in caplog.records), \
        [rec.getMessage() for rec in caplog.records]
