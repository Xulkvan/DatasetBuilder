"""[STAGE4:E4-REDUCED-MOTION] prefersReducedMotion honored."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAIN = ROOT / "js" / "main.js"
MOTION = ROOT / "js" / "motion.js"
DRAG = ROOT / "js" / "features" / "drag-trash.js"
VIEW = ROOT / "js" / "features" / "view-transition.js"


def test_render_live_charts_respects_reduced_motion():
    src = MAIN.read_text(encoding="utf-8")
    idx = src.find("function _renderLiveTrainCharts")
    assert idx >= 0
    end = src.find("\nfunction ", idx + 1)
    if end < 0:
        end = len(src)
    body = src[idx:end]
    assert "prefersReducedMotion" in body
    assert "noAnim" in body


def test_drag_trash_routes_motion_through_the_shared_module():
    """W6 must not hand-roll keyframes that ignore the reduced-motion mode."""
    src = DRAG.read_text(encoding="utf-8")
    assert "from '../../motion.js'" in src or "from '../motion.js'" in src
    assert "animate(" in src
    assert "prefersReducedMotion" in src, (
        "drag-trash.js needs the flag for the lid, the ghost and the row removal"
    )


def test_view_transition_falls_back_under_reduced_motion():
    """A view crossfade is travel: reduced motion swaps instantly."""
    src = VIEW.read_text(encoding="utf-8")
    assert "prefersReducedMotion" in src
    assert "startViewTransition" in src
    assert "crossfade" in src.lower() or "is-view-switching" in src

