"""[BEHAVIOR-V2] motion_service: seconds between frames, and a headless centre.

Two defects from docs/behavior-v2-plan.md §3.3 are pinned here:

* motion was measured in frames, so a 1 s and a 0.04 s gap gave the same speed;
  ``dt_sec`` now carries the seconds and keeps the old keys untouched;
* the centre averaged the nose in, so a standing pig wagging its head looked
  like walking; ``torso_center`` ignores the head.
"""
from __future__ import annotations

from datetime import datetime

from app import (
    SessionLocal, Project, ImageModel, Annotation, Keypoint, Video,
)
from services.behavior_geometry import measure
from services.behavior_service import _get_stable_center
from services.motion_service import _check_motion, torso_center


def _mk_project(db, name):
    project = Project(
        name=name, created_at=datetime.utcnow(), is_deleted=False,
        object_class="pig", object_class_source="list",
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


def _mk_video(db, project, fps):
    video = Video(
        project_id=project.id, filename="v.mp4", path="/tmp/_nonexist_v.mp4",
        fps=fps, extract_fps=1.0, is_deleted=False,
    )
    db.add(video)
    db.commit()
    db.refresh(video)
    return video


def _mk_frame(db, project, video, frame_index, timestamp_sec, box):
    image = ImageModel(
        project_id=project.id, filename=f"f{frame_index}.jpg",
        path=f"/tmp/_nonexist_f{frame_index}.jpg",
        width=640, height=640, is_deleted=False,
        video_id=video.id, frame_index=frame_index,
        timestamp_sec=timestamp_sec,
    )
    db.add(image)
    db.commit()
    db.refresh(image)
    annotation = Annotation(
        image_id=image.id, x=box[0], y=box[1], w=box[2], h=box[3],
        label="pig", animal_id=1,
    )
    db.add(annotation)
    db.commit()
    db.refresh(annotation)
    return image, annotation


def _add_points(db, annotation, points):
    for name, x, y in points:
        db.add(Keypoint(annotation_id=annotation.id, name=name, x=x, y=y,
                        visibility=1.0))
    db.commit()


def _cleanup(db, project_id):
    image_ids = [row.id for row in db.query(ImageModel.id)
                 .filter(ImageModel.project_id == project_id).all()]
    if image_ids:
        ann_ids = [row.id for row in db.query(Annotation.id)
                   .filter(Annotation.image_id.in_(image_ids)).all()]
        if ann_ids:
            db.query(Keypoint).filter(
                Keypoint.annotation_id.in_(ann_ids)
            ).delete(synchronize_session=False)
        db.query(Annotation).filter(
            Annotation.image_id.in_(image_ids)
        ).delete(synchronize_session=False)
        db.query(ImageModel).filter(ImageModel.id.in_(image_ids)).delete(
            synchronize_session=False)
    db.query(Video).filter(Video.project_id == project_id).delete(
        synchronize_session=False)
    db.query(Project).filter(Project.id == project_id).delete(
        synchronize_session=False)
    db.commit()


class TestSecondsBetweenFrames:
    def test_dt_sec_from_timestamps(self):
        """Frame 0 at 0.0 s and frame 2 at 3.0 s are three seconds apart."""
        db = SessionLocal()
        project = _mk_project(db, "t_motion_ts")
        try:
            video = _mk_video(db, project, fps=25.0)
            _mk_frame(db, project, video, 0, 0.0, (0.1, 0.1, 0.2, 0.2))
            image, _ = _mk_frame(db, project, video, 2, 3.0,
                                 (0.4, 0.4, 0.2, 0.2))

            motion = _check_motion(db, image.id, 1)

            assert motion is not None
            assert motion["dt_sec"] == 3.0
            assert motion["frame_gap"] == 2
            assert "bbox_moved_ratio" in motion
        finally:
            _cleanup(db, project.id)
            db.close()

    def test_dt_sec_falls_back_to_video_fps(self):
        """No timestamps: 2 frames at 2 fps are one second apart."""
        db = SessionLocal()
        project = _mk_project(db, "t_motion_fps")
        try:
            video = _mk_video(db, project, fps=2.0)
            _mk_frame(db, project, video, 0, None, (0.1, 0.1, 0.2, 0.2))
            image, _ = _mk_frame(db, project, video, 2, None,
                                 (0.4, 0.4, 0.2, 0.2))

            motion = _check_motion(db, image.id, 1)

            assert motion is not None
            assert motion["dt_sec"] == 1.0
            assert "bbox_moved_ratio" in motion
        finally:
            _cleanup(db, project.id)
            db.close()

    def test_dt_sec_falls_back_to_frame_count(self):
        """No timestamps and no fps: one second per frame is the last resort."""
        db = SessionLocal()
        project = _mk_project(db, "t_motion_gap")
        try:
            video = _mk_video(db, project, fps=None)
            _mk_frame(db, project, video, 0, None, (0.1, 0.1, 0.2, 0.2))
            image, _ = _mk_frame(db, project, video, 2, None,
                                 (0.4, 0.4, 0.2, 0.2))

            motion = _check_motion(db, image.id, 1)

            assert motion is not None
            assert motion["dt_sec"] == 2.0
        finally:
            _cleanup(db, project.id)
            db.close()


class TestHeadlessCentre:
    def test_head_movement_is_not_displacement(self):
        """The nose travels, the hip does not: the pig has not moved."""
        db = SessionLocal()
        project = _mk_project(db, "t_motion_head")
        try:
            video = _mk_video(db, project, fps=1.0)
            _, prev_ann = _mk_frame(db, project, video, 0, 0.0,
                                    (0.1, 0.1, 0.3, 0.3))
            _add_points(db, prev_ann, [("nose", 0.20, 0.30), ("hip", 0.55, 0.35)])
            image, cur_ann = _mk_frame(db, project, video, 1, 1.0,
                                       (0.1, 0.1, 0.3, 0.3))
            _add_points(db, cur_ann, [("nose", 0.50, 0.30), ("hip", 0.55, 0.35)])

            motion = _check_motion(db, image.id, 1)

            assert motion is not None
            assert motion["center_source"] == "keypoints"
            assert motion["delta"] == 0.0

            points = [{"name": "nose", "x": 0.50, "y": 0.30, "visibility": 1.0},
                      {"name": "hip", "x": 0.55, "y": 0.35, "visibility": 1.0}]
            measured = measure(points, bbox={"x": 0.1, "y": 0.1, "w": 0.3, "h": 0.3},
                               motion=motion)
            assert measured.speed == 0.0

            # The old centre did include the head, which is exactly the defect:
            # the same two frames moved 0.3 of the frame under _get_stable_center.
            old_cur, _ = _get_stable_center(
                cur_ann, db.query(Keypoint)
                .filter(Keypoint.annotation_id == cur_ann.id).all())
            old_prev, _ = _get_stable_center(
                prev_ann, db.query(Keypoint)
                .filter(Keypoint.annotation_id == prev_ann.id).all())
            assert abs(old_cur[0] - old_prev[0]) > 0.1
        finally:
            _cleanup(db, project.id)
            db.close()

    def test_torso_center_falls_back_to_the_bbox(self):
        """No keypoints: the bbox centre, exactly as before this stage."""
        db = SessionLocal()
        project = _mk_project(db, "t_motion_bbox")
        try:
            video = _mk_video(db, project, fps=1.0)
            _, annotation = _mk_frame(db, project, video, 0, 0.0,
                                      (0.2, 0.2, 0.4, 0.4))

            center, source = torso_center(annotation, [])

            assert source == "bbox"
            assert center == [0.4, 0.4]
        finally:
            _cleanup(db, project.id)
            db.close()
