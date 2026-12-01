"""[PATCH:STAGE5-T8] C7+C10: CVAT XML 1.1 — skeleton без xtl/ytl."""
from datetime import datetime
from xml.etree import ElementTree as ET

import pytest

from app import (
    SessionLocal, Project, ImageModel, Annotation, Keypoint,
)
from services import zip_import_service as zis
from services.cvat_service import export_cvat_xml, parse_cvat_xml


def _mk_project(name):
    db = SessionLocal()
    try:
        p = Project(name=name, created_at=datetime.utcnow(),
                    is_deleted=False, object_class="pig",
                    object_class_source="list")
        db.add(p); db.commit(); db.refresh(p)
        return p.id
    finally:
        db.close()


def _mk_image(pid, filename="a.jpg"):
    db = SessionLocal()
    try:
        im = ImageModel(project_id=pid, filename=filename,
                        path="/tmp/_t8_" + filename,
                        width=640, height=480, is_deleted=False)
        db.add(im); db.commit(); db.refresh(im)
        return im.id
    finally:
        db.close()


def _mk_ann(iid):
    db = SessionLocal()
    try:
        a = Annotation(image_id=iid, x=0.1, y=0.1, w=0.2, h=0.2,
                       label="pig", behavior="eat", animal_id=42)
        db.add(a); db.commit(); db.refresh(a)
        return a.id
    finally:
        db.close()


def _mk_kp(aid, name, x, y, vis=1.0):
    db = SessionLocal()
    try:
        kp = Keypoint(annotation_id=aid, name=name, x=x, y=y, visibility=vis)
        db.add(kp); db.commit(); db.refresh(kp)
        return kp.id
    finally:
        db.close()


class TestCvatRoundTrip:
    def test_cvat_round_trip_with_real_format(self):
        pid = _mk_project("t8_rt")
        iid = _mk_image(pid, "pic.jpg")
        aid = _mk_ann(iid)
        _mk_kp(aid, "nose", 0.15, 0.15, 1.0)
        _mk_kp(aid, "withers", 0.20, 0.18, 0.9)

        db = SessionLocal()
        try:
            xml_bytes = export_cvat_xml(db, pid)
        finally:
            db.close()

        assert b"<annotations>" in xml_bytes
        root = ET.fromstring(xml_bytes)
        img_el = root.find("image")
        assert img_el is not None
        skel = img_el.find("skeleton")
        assert skel is not None, "skeleton отсутствует в экспорте"
        # CVAT 1.1: skeleton НЕ должен иметь xtl/ytl/xbr/ybr
        for attr in ("xtl", "ytl", "xbr", "ybr"):
            assert skel.get(attr) is None, (
                f"skeleton не должен содержать {attr} (CVAT 1.1)"
            )
        points = skel.findall("points")
        names = {p.get("label") for p in points}
        assert names == {"nose", "withers"}
        # db_bbox сохраняется для round-trip
        db_bbox_attr = None
        for attr in skel.findall("attribute"):
            if attr.get("name") == "db_bbox":
                db_bbox_attr = attr.text
                break
        assert db_bbox_attr is not None
        assert len(db_bbox_attr.split(",")) == 4

    def test_cvat_import_real_skeleton_no_xtl(self, tmp_path):
        """Реальный CVAT 1.1: skeleton без bbox-атрибутов -> bbox из points."""
        xml = """<?xml version="1.0" encoding="utf-8"?>
<annotations>
  <version>1.1</version>
  <image id="0" name="real.jpg" width="640" height="480">
    <box label="pig" xtl="64.0" ytl="48.0" xbr="192.0" ybr="144.0"/>
    <skeleton label="skeleton">
      <points label="nose" points="96.0,96.0" visibility="1"/>
      <points label="withers" points="128.0,120.0" visibility="1"/>
      <points label="hip" points="160.0,120.0" visibility="0"/>
    </skeleton>
  </image>
</annotations>"""
        p = tmp_path / "real_cvat.xml"
        p.write_text(xml, encoding="utf-8")
        parsed = parse_cvat_xml(str(p))
        assert "real" in parsed
        boxes = parsed["real"]
        assert len(boxes) >= 1
        with_kp = [b for b in boxes if b.get("keypoints")]
        assert with_kp, f"keypoints не найдены: {boxes}"
        kp_names = {k["name"] for k in with_kp[0]["keypoints"]}
        assert "nose" in kp_names
        assert "withers" in kp_names
        # bbox вычислен из точек: min_x=96/640=0.15
        b = with_kp[0]
        assert abs(b["x"] - 96.0 / 640) < 0.01
        assert abs(b["y"] - 96.0 / 480) < 0.01


class TestCvatHostileFrameSize:
    """S-3: a non-finite ``<image width>`` is skipped, never converted to int.

    ``int(1e400)`` raised ``OverflowError`` and ``int(nan)`` ``ValueError`` from
    the ``_src_w``/``_src_h`` line; the import answered 500 *after* its images
    were committed, leaving a half-imported project (audit-2 P1 / security-2 F-2).
    """

    _XML = """<?xml version="1.0" encoding="utf-8"?>
<annotations>
  <version>1.1</version>
  <image id="0" name="frame1.jpg" width="{width}" height="720">
    <box label="pig" xtl="10.0" ytl="10.0" xbr="200.0" ybr="200.0"/>
  </image>
</annotations>"""

    @pytest.mark.parametrize("width", ["1e400", "-1e400", "nan", "inf"])
    def test_parse_cvat_xml_skips_a_non_finite_width(self, tmp_path, width):
        path = tmp_path / "hostile.xml"
        path.write_text(self._XML.format(width=width), encoding="utf-8")

        parsed = parse_cvat_xml(str(path))

        assert parsed == {}

    def test_parse_cvat_xml_skips_an_absurd_width(self, tmp_path):
        path = tmp_path / "huge.xml"
        path.write_text(self._XML.format(width="100000000000000000000"),
                        encoding="utf-8")

        assert parse_cvat_xml(str(path)) == {}

    def test_import_survives_a_non_finite_frame_size(self, tmp_path):
        """End to end: no 500, and the archive is still reported complete."""
        project_id = _fresh_project("cvat_hostile")
        zip_path = _hostile_zip(tmp_path, self._XML.format(width="1e400"))

        db = SessionLocal()
        try:
            result = zis._process_dataset_zip(str(zip_path), project_id, db,
                                              can_manage_schema=True)
        finally:
            db.close()

        assert result["status"] == "ok"
        assert result["format"] == "cvat"
        assert result["imported_images"] == 1
        assert result["added_annotations"] == 0

    def test_endpoint_answers_200_and_leaves_no_half_import(
            self, local_client, tmp_path):
        """The audit saw ``HTTP 500 images=1 anns=0``; it is now a clean 200."""
        import uuid

        created = local_client.post(
            "/api/projects",
            data={"name": "cvat_hostile_" + uuid.uuid4().hex[:8],
                  "object_class": "pig"})
        assert created.status_code == 200, created.text
        project_id = created.json()["id"]

        zip_path = _hostile_zip(tmp_path, self._XML.format(width="1e400"))
        with open(zip_path, "rb") as handle:
            response = local_client.post(
                f"/api/projects/{project_id}/import",
                files={"file": ("hostile.zip", handle, "application/zip")})

        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["format"] == "cvat"
        assert payload["imported_images"] == 1
        assert payload["added_annotations"] == 0


@pytest.fixture
def local_client():
    """The app the rest of the suite uses: conftest already sets local auth.

    No ``importlib.reload``: reloading ``config``/``app`` here would repoint
    ``DATA_ROOT``/``DB_PATH`` for every test file that runs after this one.
    """
    from fastapi.testclient import TestClient

    import app as app_mod

    return TestClient(app_mod.app)


@pytest.fixture(autouse=True)
def _reset_import_limiter():
    """Keep the one endpoint test independent of the per-minute import budget."""
    try:
        from services.rate_limiter import _limiter_import
        with _limiter_import._lock:
            _limiter_import._buckets.clear()
    except Exception:
        pass
    yield


def _fresh_project(prefix: str) -> int:
    import uuid

    db = SessionLocal()
    try:
        project = Project(name=f"{prefix}_{uuid.uuid4().hex[:8]}",
                          created_at=datetime.utcnow(), is_deleted=False,
                          object_class="pig", object_class_source="list")
        db.add(project)
        db.commit()
        db.refresh(project)
        return int(project.id)
    finally:
        db.close()


def _hostile_zip(tmp_path, xml: str):
    """A zip with one real frame and the given CVAT annotation file."""
    import io
    import zipfile

    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (64, 64), (10, 20, 30)).save(buffer, format="JPEG")
    zip_path = tmp_path / "hostile.zip"
    with zipfile.ZipFile(zip_path, "w") as archive:
        archive.writestr("frame1.jpg", buffer.getvalue())
        archive.writestr("annotations.xml", xml)
    return zip_path
