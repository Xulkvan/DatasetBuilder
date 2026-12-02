// @ts-check
// V11.10.4: Total Rewrite (Fixed SyntaxError & Modal Traps)
import { keepListScope } from './features/list-undo-focus.js';

export function installKeyboardListeners() {
  document.addEventListener('keydown', e => {
    // Перехват зума браузера
    if ((e.ctrlKey || e.metaKey) && (e.code === 'Digit0' || e.code === 'Numpad0')) {
      e.preventDefault();
      if (typeof window.zoomReset === 'function') window.zoomReset();
      return;
    }
    const isMod = e.ctrlKey || e.metaKey;

    // 1. ТУР (блокирует всё остальное)
    if (window._isTourActive) {
      // Защита: если оверлей уже удален, но флаг остался - сбрасываем
      const tourOv = document.querySelector('.tour-overlay.active');
      if (!tourOv) {
        window._isTourActive = false;
      } else {
        if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); window._tourEnd(); return; }
        if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); e.stopPropagation(); window._tourNext(); return; }
        e.preventDefault(); e.stopPropagation(); return;
      }
    }

    // 2. ПОДТВЕРЖДЕНИЯ (Dialog Modal) - перехватываем ДО проверки на input
    if (window.isModalOpen('dialogModal')) {
      if (e.code === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        window._closeDialog(null);
        return;
      }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        const _act = document.activeElement;
        const _tag = (_act && _act.tagName || '').toLowerCase();
        // Если фокус НЕ в текстовом поле — жмём OK-кнопку.
        // Это гарантирует, что сработает custom onclick (backup, confirm, etc).
        if (_tag !== 'input' && _tag !== 'textarea' && _tag !== 'select') {
          e.preventDefault(); e.stopPropagation();
          const _ok = document.getElementById('dialogOk');
          if (_ok && typeof _ok.click === 'function') { _ok.click(); }
          else { window._closeDialog(true); }
          return;
        }
      }
      return;  // Блокируем остальные клавиши, пока висит диалог //
    }

    // 3. ОБУЧЕНИЕ (Train Modal) - перехватываем Esc
    if (window.isModalOpen('trainModal')) {
      if (e.code === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        window.closeTrainModal();
        if (window.MODAL_STACK) window.MODAL_STACK.length = 0; // Жесткая очистка
        document.querySelectorAll('.modal-backdrop.open').forEach(m => {
          m.classList.remove('open');
          m.classList.add('closing');
        });
        return;
      }
    }

    // The SAM preview is module state in main.js, but the rendered box is the
    // truth the key handler can see: `_renderSamPreview` creates exactly one
    // `#samPreview`, `_clearSamPreview` removes it and `renderBoxes` puts it
    // back (W7). A text field owns its own keys (the bail-out below), and an
    // open dialog keeps both keys for itself.
    const _samPreviewEl = document.getElementById('samPreview');
    const _samTyping = ['input', 'textarea', 'select'].includes(String((e.target && e.target.tagName) || '').toLowerCase());
    const _samOwns = _samPreviewEl && !_samTyping && !(window.MODAL_STACK && window.MODAL_STACK.length);
    if (_samOwns && (e.code === 'Enter' || e.code === 'NumpadEnter')) {
      e.preventDefault(); e.stopPropagation(); window._confirmSamPreview(); return;
    }
    if (_samOwns && e.code === 'Escape') {
      e.preventDefault(); e.stopPropagation(); window._clearSamPreview(); return;
    }

    if (isMod && e.code === 'KeyK') {
      e.preventDefault();
      if (window.isModalOpen('commandPaletteModal')) window.closeCommandPalette();
      else window.openCommandPalette();
      return;
    }
    if (window.isModalOpen('commandPaletteModal')) return;

    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      if (e.code === 'ArrowRight') { e.preventDefault(); window._navigateWithAid('next'); return; }
      if (e.code === 'ArrowLeft')  { e.preventDefault(); window._navigateWithAid('prev'); return; }
    }
    if (isMod && e.code === 'Backslash') {
      e.preventDefault(); window.toggleFocusMode(); return;
    }

    {
      const _t = (e.target && e.target.tagName || '').toLowerCase();
      const _inInput = (_t === 'input' || _t === 'textarea' || _t === 'select');
      // V16 W2.2: undo/redo are scoped by where the focus is — the image and
      // project lists own their delete stacks, the canvas owns annotation
      // history. No shared redo branch may shadow the general one.
      const _inList = !!(e.target && typeof e.target.closest === 'function'
        && e.target.closest('#imageListInner, #projects'));
      if (isMod && !_inInput) {
        if (e.code === 'KeyZ' && !e.shiftKey) {
          e.preventDefault();
          if (_inList && window._listUndoStack.length) {
            const top = window._listUndoStack[window._listUndoStack.length - 1];
            keepListScope(window.undoListAction(), top && top.ids);
          } else window.undo();
          return;
        }
        if (e.code === 'KeyY' || (e.shiftKey && e.code === 'KeyZ')) {
          e.preventDefault();
          if (_inList && window._listRedoStack.length) {
            const top = window._listRedoStack[window._listRedoStack.length - 1];
            keepListScope(window.redoListAction(), top && top.ids);
          } else window.redo();
          return;
        }
      }
    }

    if (isMod && e.code === 'KeyS' && window.isModalOpen('settingsModal')) {
      e.preventDefault(); window.saveSettings(); return;
    }

    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      if (e.key === 'Escape') {
        const popover = document.querySelector('.sort-menu.open, .custom-select.open, .color-picker-menu.open, .class-search.open');
        if (popover) { e.preventDefault(); window.closeAllPopovers(null); return; }
        // A field inside a dialog must still close that dialog (defect #6).
        // Let the modal branch below own the event; block every other key.
        if (!(window.MODAL_STACK && window.MODAL_STACK.length)) return;
      } else {
        return;
      }
    }

    const isHKey = e.code === 'KeyH';
    const isQuestionByCode = e.code === 'Slash' && e.shiftKey;
    const isQuestionByKey = e.key === '?';
    if ((isHKey || isQuestionByCode || isQuestionByKey) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (window.isModalOpen('shortcutsModal')) { e.preventDefault(); window.closeShortcuts(); return; }
      if (window.MODAL_STACK.length === 0) { e.preventDefault(); window.openShortcuts(); return; }
      return;
    }

    if (window.MODAL_STACK.length) {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        const _topId = window.MODAL_STACK[window.MODAL_STACK.length - 1];
        const _noEnter = { importModal: 1, importSourceModal: 1 };
        if (!_noEnter[_topId]) {
          const _topEl = document.getElementById(_topId);
          const _act = document.activeElement;
          const _tag = (_act && _act.tagName || '').toLowerCase();
          const _inField = _tag === 'input' || _tag === 'textarea' || _tag === 'select';
          const _onBtn = _topEl && _act && _topEl.contains(_act) && _tag === 'button';
          if (_topEl && !_inField && !_onBtn) {
            const _btn =
              _topEl.querySelector('.modal-actions .btn-primary:not([disabled])')
              || _topEl.querySelector('.modal-actions .btn-danger:not([disabled])')
              || _topEl.querySelector('.modal-actions .btn:not(.btn-ghost):not([disabled])')
              || _topEl.querySelector('[data-autofocus]:not([disabled])');
            if (_btn && typeof _btn.click === 'function') { e.preventDefault(); _btn.click(); return; }
          }
        }
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        const top = window.MODAL_STACK[window.MODAL_STACK.length - 1];
        if (top === 'previewModal') window.closePreview();
        else if (top === 'statsModal') window.closeStats();
        else if (top === 'settingsModal') window.closeSettings();
        else if (top === 'exportModal') window.closeExportModal();
        else if (top === 'validateModal') window.closeValidateModal();
        else if (top === 'tagsManagerModal') window.closeTagsManager();
        else if (top === 'importModal') window.closeImportModal();
        else if (top === 'importSourceModal') window.closeImportSourceModal();
        else if (top === 'tracksModal') window.closeTracksModal();
        else if (top === 'trackPlayerModal') window.closeTrackPlayer();
        else if (top === 'similarModal') window.closeSimilarModal();
        else if (top === 'shortcutsModal') window.closeShortcuts();
        else if (top === 'tagCreateModal') window.closeTagCreate();
        else if (top === 'versionsModal') window.closeVersions();
        else if (top === 'logsModal') window.closeLogs();
        else if (top === 'metricsModal') window.closeMetricsModal();
        else if (top === 'duplicatesModal') window.closeDuplicatesModal();
        else if (top === 'projectModal') window.closeProjectModal();
        else if (top === 'ffmpegHelpModal') window.closeFfmpegHelp();
        else if (top === 'guideModal') window.closeGuide();
        else if (top === 'videoPlayerModal') window.closeVideoPlayer();
        else window.closeModal(top);
      }
      return;
    }

    if (e.key === 'Escape') {
      const openPopovers = document.querySelectorAll('.sort-menu.open, .custom-select.open, .color-picker-menu.open, .class-search.open');
      if (openPopovers.length) { e.preventDefault(); window.closeAllPopovers(null); return; }
    }
    const code = e.code || '';
    if (code === 'Space' && !window.spacePressed) {
      e.preventDefault(); window.spacePressed = true;
      document.getElementById('canvasViewport').classList.add('space-held');
      return;
    }
    if ((e.ctrlKey || e.metaKey) && code === 'KeyS') { e.preventDefault(); window.saveAnnotations(); return; }
    if ((e.ctrlKey || e.metaKey) && code === 'KeyZ' && !e.shiftKey) { e.preventDefault(); window.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && (code === 'KeyY' || (e.shiftKey && code === 'KeyZ'))) { e.preventDefault(); window.redo(); return; }
    if ((e.ctrlKey || e.metaKey) && code === 'KeyA') {
      e.preventDefault();
      if (window.AppState.boxes.length) {
        const _ms = new Set(window.AppState.boxes.map((_, i) => i));
        window.AppState.multiSelected = _ms;
        // selectedIndex не должен быть -1, иначе CSS не подсветит
        if (window.State) window.State.selectedIndex = 0;
        window.updateSelectionClasses();
        window.setStatus(t('msg.selectedBoxes', { n: window.AppState.boxes.length }));
      }
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const BEH_KEYS = { Digit1: 'eat', Digit2: 'walk', Digit3: 'lie', Digit4: 'drink', Digit5: 'stand', Digit6: 'active' };
      if (BEH_KEYS[code] && !e.shiftKey) { e.preventDefault(); window._applyBehaviorToTargets(BEH_KEYS[code]); return; }
      if (code === 'Digit0' && e.shiftKey) { e.preventDefault(); window._applyAnimalIdToTargets(null); return; }
      if (code === 'Digit0' && !e.shiftKey) { e.preventDefault(); window._assignNextAnimalId(); return; }
      if (code === 'KeyA') { e.preventDefault(); window.autolabel(); return; }
      if (code === 'KeyS') { e.preventDefault(); window.saveAnnotations(); return; }
      if (code === 'KeyD') { e.preventDefault(); window.deleteSelectedBox(); return; }
      if (code === 'KeyC') { e.preventDefault(); window.clearBoxes(); return; }
      if (code === 'KeyF') { e.preventDefault(); window.toggleHardCurrent(); return; }
      if (code === 'KeyL') { e.preventDefault(); window.toggleFreezeSelected(); return; }
      if (code === 'KeyM') { e.preventDefault(); window.toggleSamMode(); return; }
      if (code === 'KeyZ') { e.preventDefault(); window.zoomToSelection(); return; }
      if (code === 'KeyG' && e.shiftKey) { e.preventDefault(); window.setDebugMode(!window.getDebugMode()); return; }
      if (code === 'KeyK' && e.shiftKey) { e.preventDefault(); window.toggleSkeletonMode(); return; }
      if (code === 'KeyN' && e.shiftKey) { e.preventDefault(); window.createBoxInCenter(); return; }
      if (code === 'KeyR') { e.preventDefault(); window.runAutolabel(); return; }
      if (code === 'KeyN') { e.preventDefault(); window.navigateToNextUnlabeled(); return; }
      if (code === 'KeyP') { e.preventDefault(); window.navigateToPrevUnlabeled(); return; }
      if (code === 'Enter' || code === 'NumpadEnter') { e.preventDefault(); window.acceptAndNext(); return; }
      if (code === 'Equal' || code === 'NumpadAdd') { e.preventDefault(); window.zoomToCenter(1.25); return; }
      if (code === 'Minus' || code === 'NumpadSubtract') { e.preventDefault(); window.zoomToCenter(0.8); return; }
      if (code === 'Escape') {
        if (_samPreviewEl) { e.preventDefault(); e.stopPropagation(); window._clearSamPreview(); return; }
        if (window.samMode) { e.preventDefault(); window.setSamMode(false); return; }
        if (window.State) window.State.selectedIndex = -1;
        if (window.AppState) window.AppState.multiSelected.clear();
        window.updateSelectionClasses();
        document.querySelectorAll('.sort-menu').forEach(m => m.classList.remove('open'));
        return;
      }
    }
    if (code.startsWith('Arrow')) {
      const indices = window.getSelectedIndices().filter(i => !window.AppState.boxes[i].frozen);
      if (indices.length) {
        e.preventDefault();
        const step = e.shiftKey ? 0.02 : 0.005;
        let dx = 0, dy = 0;
        if (code === 'ArrowRight') dx = step;
        if (code === 'ArrowLeft') dx = -step;
        if (code === 'ArrowDown') dy = step;
        if (code === 'ArrowUp') dy = -step;
        const _keepAttrs = (b) => ({
            id: b.id,
            behavior: b.behavior || null,
            animal_id: (b.animal_id != null) ? b.animal_id : null,
            keypoints: Array.isArray(b.keypoints) ? b.keypoints : []
        });
        if (indices.length > 1) {
          indices.forEach(i => {
            const b = window.AppState.boxes[i];
            window.AppState.boxes[i] = window.clampBox({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h, label: b.label, confidence: null, frozen: false, ..._keepAttrs(b) });
          });
        } else if (e.shiftKey) {
          const i = indices[0]; const b = window.AppState.boxes[i];
          window.AppState.boxes[i] = window.clampBox({ x: b.x, y: b.y, w: b.w + dx, h: b.h + dy, label: b.label, confidence: null, frozen: false, ..._keepAttrs(b) });
        } else {
          const i = indices[0]; const b = window.AppState.boxes[i];
          window.AppState.boxes[i] = window.clampBox({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h, label: b.label, confidence: null, frozen: false, ..._keepAttrs(b) });
        }
        window.renderBoxes(); window.pushHistory(); window.markDirty();
        return;
      }
      if (code === 'ArrowRight' || code === 'ArrowDown') { e.preventDefault(); window.navigateImage(1); return; }
      if (code === 'ArrowLeft' || code === 'ArrowUp') { e.preventDefault(); window.navigateImage(-1); return; }
    }
    if (code === 'Delete' || code === 'Backspace') {
      const freezable = window.getSelectedIndices().filter(i => !window.AppState.boxes[i].frozen);
      if (freezable.length) { e.preventDefault(); window.deleteSelectedBox(); }
    }
  });

  document.addEventListener('keyup', e => {
    if (e.code === 'Space') { window.spacePressed = false; document.getElementById('canvasViewport').classList.remove('space-held'); }
  });
}
