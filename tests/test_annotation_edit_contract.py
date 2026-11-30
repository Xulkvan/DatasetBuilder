"""W3.1/W3.2/W3.3 contract: an edited box keeps its id and stays in the photo.

`js/canvas.js` and `js/keyboard.js` own pointer and key state, so they cannot be
loaded in `node --test`; these are source-level guards for the four edit paths
that used to build a fresh box object without `id`:

    clampBox()      the shared normaliser (move, move-all, nudge)
    move / moveAll  js/canvas.js pointermove
    resize          js/canvas.js pointermove (handle drag)
    nudge           js/keyboard.js arrow keys

Losing the id made the save a delete+create, and two overlapping saves then left
two identical annotations on the image.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CANVAS = (ROOT / "js" / "canvas.js").read_text(encoding="utf-8")
KEYBOARD = (ROOT / "js" / "keyboard.js").read_text(encoding="utf-8")
MAIN = (ROOT / "js" / "main.js").read_text(encoding="utf-8")
COORDINATOR = (ROOT / "js" / "features" / "save-coordinator.js").read_text(encoding="utf-8")
TYPES = (ROOT / "js" / "types.js").read_text(encoding="utf-8")


def test_clamp_box_carries_the_server_id():
    assert "if (b.id != null) out.id = b.id;" in CANVAS, (
        "js/canvas.js clampBox() no longer copies the server id — moving or "
        "resizing a box would drop Annotation.id"
    )


def test_move_paths_pass_the_id_to_clamp_box():
    # move and move-all both build their argument inline; each must carry an id.
    assert CANVAS.count("id: so.id,") == 1, "move-all lost the id"
    assert CANVAS.count("id: b.id,") == 1, "the single-box move lost the id"


def test_resize_keeps_the_id_and_stops_at_the_photo_edge():
    assert "resized.id = b.id;" in CANVAS, "resize builds a box without its id"
    # W3.2: the resize path clamps the whole rect to the visible crop through
    # the shared helper, not to the 0..1 letterbox.
    assert re.search(r"mode === 'resize'[\s\S]{0,900}clampRectToCrop", CANVAS), (
        "the resize path does not clamp to the display crop"
    )
    assert "x1 = Math.max(0, x1)" not in CANVAS, (
        "the resize path still clamps to the full letterbox"
    )


def test_clamp_box_stays_inside_the_display_crop():
    assert "clampRectToCrop" in CANVAS, (
        "clampBox() must keep a box inside AppState.crop (W3.2)"
    )
    assert re.search(r"function clampBox\(b\)[\s\S]{0,400}clampRectToCrop",
                     CANVAS), "clampBox() does not use the crop clamp"


def test_keyboard_nudge_keeps_the_id():
    assert "id: b.id," in KEYBOARD, (
        "js/keyboard.js _keepAttrs() drops the id — an arrow-key nudge would "
        "delete and re-create the annotation"
    )


def test_box_data_declares_the_id():
    assert re.search(r"@property \{number\} \[id\]", TYPES), (
        "js/types.js BoxData must declare the optional server id"
    )


def test_main_js_saves_through_the_queue_and_the_payload_module():
    assert "createSaveCoordinator" in MAIN, "saveAnnotations() is not serialised"
    assert "buildAnnotationPayload(boxes)" not in MAIN, (
        "the payload is still built in js/main.js when the run starts; it must be "
        "snapshotted when the save is scheduled (js/features/save-coordinator.js)"
    )
    assert "adoptSavedIds(boxes," in MAIN, (
        "a created annotation id is not adopted after the save"
    )
    assert "selectForSave(boxes)" not in MAIN, (
        "the reordering selectForSave() call is back in js/main.js; the payload "
        "must follow the box order so created ids can be matched"
    )


def _function_source(name: str) -> str:
    """The source of one top-level `function name(...) { ... }` (ends at col 0)."""
    start = MAIN.index(f"function {name}(")
    end = MAIN.index("\n}\n", start)
    return MAIN[start:end]


def test_perform_save_posts_the_schedule_time_snapshot():
    body = _function_source("_performSave")
    assert "buildAnnotationPayload" not in body, (
        "_performSave builds the payload at run time from the live `boxes`; a "
        "queued save for image A would then POST image B's boxes"
    )
    assert "input.built" in body, (
        "_performSave must take the payload/refs/dropped from the queued input"
    )
    assert "_built.payload" in body and "_built.refs" in body and "_built.dropped" in body, (
        "the save must POST the snapshotted payload, adopt its refs and report "
        "the boxes it dropped"
    )


def test_perform_save_guards_current_image_ui():
    body = _function_source("_performSave")
    assert "isCurrentSave(savedId, currentImageId)" in body, (
        "a save that finishes after an image switch must not mark the new image "
        "clean, pulse the save indicator or rewrite the status line"
    )


def test_background_save_failures_never_steal_the_screen():
    body = _function_source("_performSave")
    assert "isCurrentSave(savedId, currentImageId)" in body, (
        "the save must classify itself against the image on screen"
    )
    conflict = body[body.index("e.status === 409"):]
    assert conflict.index("_isCurrent") < conflict.index("showConfirm"), (
        "a 409 for an image the user left must not open the conflict modal"
    )
    assert conflict.index("_isCurrent") < conflict.index("selectImage("), (
        "a background 409 must not reload another image over the current one"
    )
    before_error = body[:body.index("setError(")]
    assert "if (!_isCurrent)" in before_error, (
        "a background save failure must settle instead of toasting about "
        "another image"
    )
    assert "console.warn" in body and "{ saved: false, error: true }" in body, (
        "a background failure must be logged and settled, never rejected "
        "unhandled by a fire-and-forget save"
    )


def test_the_coordinator_snapshots_the_payload_when_scheduling():
    assert "buildAnnotationPayload(boxes)" in COORDINATOR, (
        "the payload must be built from the caller's boxes at schedule time"
    )
    assert "syncPayloadIds(input.built)" in COORDINATOR, (
        "a coalesced follow-up must take the ids an earlier run created"
    )


def test_accept_and_next_saves_through_the_queue():
    body = _function_source("acceptAndNext")
    assert "saveAnnotations(" in body, (
        "Enter still POSTs the annotations directly instead of using the queue"
    )
    assert "JSON.stringify(boxes)" not in body, (
        "acceptAndNext posts the raw live boxes; it must go through saveAnnotations"
    )
    assert "method: 'POST'" not in body, "acceptAndNext still makes its own POST"
