"""Shared test helper: clear auth rows that block `/api/setup/admin`.

The suite shares one SQLite file (`tests/conftest.py` points `DB_PATH` at a
single temp `test.db`). `clean_auth_db` deletes users with a bulk query, which
rolls back while sessions, project-access rows or image assignments still
reference those users; the next `/api/setup/admin` then answers 409. Null the
references first, then delete the users, and drop the setup cache.

Missing tables are normal on the first test of a fresh process, so a schema
error is tolerated. Anything else is a real ordering problem and must surface
instead of being swallowed.
"""
from __future__ import annotations

from sqlalchemy.exc import OperationalError, ProgrammingError

_EXPECTED_MISSING_MODULES = {"database", "models"}


def _is_missing_table_error(exc: Exception) -> bool:
    """True only for SQLite's "no such table" schema error."""
    return "no such table" in str(exc).lower()


def clear_auth_state() -> None:
    try:
        from database import SessionLocal
        from models import (
            ImageModel, Session as SessionOrm, User, UserProjectAccess,
        )
    except ModuleNotFoundError as exc:
        # Only the app package itself may be absent (first import of a process).
        # A missing third-party module or adapter means the app is broken.
        if exc.name not in _EXPECTED_MISSING_MODULES:
            raise
        return

    db = SessionLocal()
    try:
        try:
            db.query(SessionOrm).delete()
            db.query(UserProjectAccess).delete()
            db.query(ImageModel).update(
                {ImageModel.assigned_to: None, ImageModel.reviewed_by: None})
            db.query(User).delete()
            db.commit()
        except (OperationalError, ProgrammingError) as exc:
            # Tables do not exist yet on the first test in a fresh process.
            # A locked database, an I/O error or a real schema mismatch is an
            # ordering bug and must surface.
            if not _is_missing_table_error(exc):
                raise
            db.rollback()
    finally:
        db.close()

    from services.auth_service import invalidate_setup_cache
    invalidate_setup_cache()
