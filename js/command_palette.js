// @ts-check

/**
 * @typedef {import('./types.js').BoxData} BoxData
 * @typedef {import('./types.js').ImageData} ImageData
 * @typedef {import('./features/command-search.js').PaletteKind} PaletteKind
 * @typedef {import('./features/command-providers.js').PaletteEntry} PaletteEntry
 */

// V11.7.0: Extracted Command Palette
//
// W9 (owner item 28) turned the command list into an app-wide palette:
// `js/features/command-search.js` ranks, `js/features/command-providers.js`
// collects commands plus images, projects, tags, settings sections, guide steps
// and shortcuts, and this module renders them. `_getCommands()` stays the
// compatibility export and owns the `window.*` action table.
import { haptic } from './utils.js';
import { getFocusMode, toggleFocusMode, setThemeMode, getHideHints, setHideHints } from './theme.js';
import { collectEntries, primeImageIndex } from './features/command-providers.js';
import { highlightParts, rankEntries } from './features/command-search.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Sprite symbol per provider group (docs/design/icons.md). */
const GROUP_ICONS = {
  command: '#i-command',
  image: '#i-image',
  project: '#i-folder',
  tag: '#i-tag',
  settings: '#i-settings',
  guide: '#i-book',
  shortcut: '#i-keyboard',
};

/** Kind label shown next to an entity row in the flat (typed) list. */
const KIND_LABEL_KEYS = {
  command: 'palette.kind.command',
  image: 'palette.kind.image',
  project: 'palette.kind.project',
  tag: 'palette.kind.tag',
  settings: 'palette.kind.settings',
  guide: 'palette.kind.guide',
  shortcut: 'palette.kind.shortcut',
};

let _paletteActiveIdx = 0;
/** @type {PaletteEntry[]} */
let _paletteItems = [];

export const PALETTE_HISTORY_LIMIT = 5;
/** @type {string[]} */
export let _paletteHistory = [];
try {
  const saved = JSON.parse(localStorage.getItem('pdb_palette_history') || '[]');
  if (Array.isArray(saved)) _paletteHistory = saved.slice(0, PALETTE_HISTORY_LIMIT);
} catch (e) {}
export function _pushPaletteHistory(id) {
  _paletteHistory = [id, ..._paletteHistory.filter(x => x !== id)].slice(0, PALETTE_HISTORY_LIMIT);
  try { localStorage.setItem('pdb_palette_history', JSON.stringify(_paletteHistory)); } catch (e) {}
}

/**
 * Team-only palette actions: in local mode the account controls do not exist,
 * and in team mode a permission decides whether the dialog is reachable.
 * @param {string} permission
 * @returns {boolean}
 */
function _allowed(permission) {
  const can = /** @type {{ can?: (p: string) => boolean }} */ (window).can;
  if (typeof can !== 'function') return false;
  try { return !!can(permission); } catch (e) { return false; }
}

/** @returns {boolean} */
function _isTeamMode() {
  const auth = window.AUTH_STATE;
  return !!auth && auth.mode === 'team';
}

export function _getCommands() {
  const cmds = [];
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
  const CMD = isMac ? '⌘' : 'Ctrl+';
  const modBackslash = isMac ? '⌘\\' : 'Ctrl+\\';

  cmds.push({ id: 'focus-mode', category: window.t('cmd.cat.view'),
    title: getFocusMode() ? window.t('cmd.focus.exit') : window.t('cmd.focus.enter'),
    keywords: 'focus fullscreen sidebar hide ui', shortcut: modBackslash, action: toggleFocusMode });
  cmds.push({ id: 'theme-auto', category: window.t('cmd.cat.view'), title: window.t('cmd.theme.auto'),
    keywords: 'theme auto system', action: () => setThemeMode('auto') });
  cmds.push({ id: 'theme-light', category: window.t('cmd.cat.view'), title: window.t('cmd.theme.light'),
    keywords: 'theme light', action: () => setThemeMode('light') });
  cmds.push({ id: 'theme-dark', category: window.t('cmd.cat.view'), title: window.t('cmd.theme.dark'),
    keywords: 'theme dark night', action: () => setThemeMode('dark') });
  cmds.push({ id: 'hints', category: window.t('cmd.cat.view'),
    title: getHideHints() ? window.t('cmd.hints.show') : window.t('cmd.hints.hide'),
    keywords: 'hints tips toggle', action: () => setHideHints(!getHideHints()) });

  // Projects are entity entries in `command-providers.js` (`proj-<id>`); the
  // palette owns only the project *actions* below.
  cmds.push({ id: 'proj-new', category: window.t('cmd.cat.projects'), title: window.t('cmd.proj.new'),
    keywords: 'new project create add', action: () => window.openProjectCreate() });
  if (window.currentProjectId) {
    cmds.push({ id: 'proj-settings', category: window.t('cmd.cat.projects'), title: window.t('cmd.proj.settings'),
      keywords: 'project settings class object', action: () => {
      const el = document.querySelector(`#projects > div[data-project-id="${window.currentProjectId}"]`);
      if (el) { const b = el.querySelector('.proj-settings'); if (b) b.click(); }
    }});
    cmds.push({ id: 'proj-backup', category: window.t('cmd.cat.projects'), title: window.t('cmd.proj.backup'),
      keywords: 'backup zip export save', action: () => window.doBackup() });
    cmds.push({ id: 'proj-delete', category: window.t('cmd.cat.projects'), title: window.t('cmd.proj.delete'),
      keywords: 'delete project remove trash', action: () => {
      if (!window.currentProjectMeta) return;
      window.confirmDeleteProject(window.currentProjectMeta.id, window.currentProjectMeta.name, window.currentProjectMeta.images_count || 0);
    }});
    cmds.push({ id: 'proj-keypoint-schema', category: window.t('cmd.cat.projects'),
      title: window.t('cmd.act.keypointSchema'), keywords: 'keypoint schema skeleton editor pose',
      action: () => {
        window.openProjectEdit(window.currentProjectId);
        setTimeout(() => {
          const el = document.getElementById('projectKeypointSchemaGroup');
          if (el) el.scrollIntoView({ block: 'center' });
        }, 220);
      }});
    cmds.push({ id: 'proj-confidence', category: window.t('cmd.cat.projects'),
      title: window.t('cmd.act.confidence'),
      keywords: 'threshold confidence min_conf percent autolabel',
      action: () => {
        window.openProjectEdit(window.currentProjectId);
        setTimeout(() => {
          const el = document.getElementById('projectMinConfInput');
          if (el) el.scrollIntoView({ block: 'center' });
        }, 220);
      }});
  }

  cmds.push({ id: 'filter-none', category: window.t('cmd.cat.filters'), title: window.t('cmd.filter.reset'),
    keywords: 'filter reset clear', action: () => {
    window.activeFilter = 'none'; window.activeTagIds.clear();
    try { localStorage.setItem('pdb_filter', 'none'); } catch (e) {}
    document.getElementById('filterUnannotated').checked = false;
    document.getElementById('filterLowConf').checked = false;
    document.getElementById('filterHard').checked = false;
    window.updateFilterBadge(); window.loadImages();
  }});
  cmds.push({ id: 'filter-un', category: window.t('cmd.cat.filters'), title: window.t('cmd.filter.un'),
    keywords: 'filter unannotated empty', action: () => {
    window.activeFilter = 'unannotated';
    document.getElementById('filterUnannotated').checked = true;
    document.getElementById('filterLowConf').checked = false;
    document.getElementById('filterHard').checked = false;
    try { localStorage.setItem('pdb_filter', 'unannotated'); } catch (e) {}
    window.updateFilterBadge(); window.loadImages();
  }});
  cmds.push({ id: 'filter-hard', category: window.t('cmd.cat.filters'), title: window.t('cmd.filter.hard'),
    keywords: 'filter hard flag', action: () => {
    window.activeFilter = 'hard';
    document.getElementById('filterUnannotated').checked = false;
    document.getElementById('filterLowConf').checked = false;
    document.getElementById('filterHard').checked = true;
    try { localStorage.setItem('pdb_filter', 'hard'); } catch (e) {}
    window.updateFilterBadge(); window.loadImages();
  }});
  cmds.push({ id: 'filter-low', category: window.t('cmd.cat.filters'), title: window.t('cmd.filter.low'),
    keywords: 'filter low conf', action: () => {
    window.activeFilter = 'lowconf';
    document.getElementById('filterUnannotated').checked = false;
    document.getElementById('filterLowConf').checked = true;
    document.getElementById('filterHard').checked = false;
    try { localStorage.setItem('pdb_filter', 'lowconf'); } catch (e) {}
    window.updateFilterBadge(); window.loadImages();
  }});

  const sortLabels = {
    name_asc: window.t('cmd.sort.nameAsc'), name_desc: window.t('cmd.sort.nameDesc'),
    type_asc: window.t('cmd.sort.typeAsc'), type_desc: window.t('cmd.sort.typeDesc'),
    conf_asc: window.t('cmd.sort.confAsc'), conf_desc: window.t('cmd.sort.confDesc'),
    date_desc: window.t('cmd.sort.dateDesc'), date_asc: window.t('cmd.sort.dateAsc'),
    size_desc: window.t('cmd.sort.sizeDesc'), size_asc: window.t('cmd.sort.sizeAsc'),
  };
  Object.entries(sortLabels).forEach(([k, l]) => {
    cmds.push({ id: 'sort-' + k, category: window.t('cmd.cat.sort'), title: l, keywords: 'sort order ' + k, action: () => window.setSortMode(k) });
  });

  if (window.currentImageId) {
    cmds.push({ id: 'act-autolabel', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.autolabel'), keywords: 'autolabel detect auto', shortcut: 'A', action: () => window.autolabel() });
    cmds.push({ id: 'act-save', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.save'), keywords: 'save store', shortcut: CMD + 'S', action: () => window.saveAnnotations() });
    cmds.push({ id: 'act-clear', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.clear'), keywords: 'clear reset boxes', shortcut: 'C', action: () => window.clearBoxes() });
    cmds.push({ id: 'act-hard', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.hard'), keywords: 'hard flag difficult', shortcut: 'F', action: () => window.toggleHardCurrent() });
    cmds.push({ id: 'act-zoomsel', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.zoomsel'), keywords: 'zoom selection fit', shortcut: 'Z', action: () => window.zoomToSelection() });
    cmds.push({ id: 'act-sam', category: window.t('cmd.cat.actions'), title: window.samMode ? window.t('cmd.act.samOff') : window.t('cmd.act.samOn'), keywords: 'sam segment mask click', shortcut: 'M', action: () => window.toggleSamMode() });
    cmds.push({ id: 'act-metrics', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.metrics'), keywords: 'metrics map chart confusion', action: () => window.openMetricsModal() });
    cmds.push({ id: 'act-compare', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.compare'), keywords: 'compare models runs mAP diff', action: () => window.openModelCompare() });
  }

  // W9: the user-facing actions the palette was missing (owner item 28).
  cmds.push({ id: 'act-skeleton', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.skeleton'),
    keywords: 'skeleton pose keypoints', shortcut: 'Shift+K',
    action: () => window.toggleSkeletonMode && window.toggleSkeletonMode() });
  cmds.push({ id: 'act-freeze', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.freeze'),
    keywords: 'freeze lock boxes', shortcut: 'L',
    action: () => window.toggleFreezeSelected && window.toggleFreezeSelected() });
  cmds.push({ id: 'act-accept-next', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.acceptNext'),
    keywords: 'accept next review approve', shortcut: 'Enter',
    action: () => window.acceptAndNext && window.acceptAndNext() });
  cmds.push({ id: 'act-box-center', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.boxCenter'),
    keywords: 'create new box centre center', shortcut: 'Shift+N',
    action: () => window.createBoxInCenter && window.createBoxInCenter() });
  cmds.push({ id: 'act-box-delete', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.boxDelete'),
    keywords: 'delete remove box', shortcut: 'Del',
    action: () => window.deleteSelectedBox && window.deleteSelectedBox() });
  cmds.push({ id: 'act-zoom-fit', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.zoomFit'),
    keywords: 'zoom fit window canvas', action: () => window.zoomFit && window.zoomFit() });
  cmds.push({ id: 'act-next-image', category: window.t('cmd.cat.nav'), title: window.t('cmd.act.nextImage'),
    keywords: 'next image frame', action: () => window.navigateImage && window.navigateImage(1) });
  cmds.push({ id: 'act-prev-image', category: window.t('cmd.cat.nav'), title: window.t('cmd.act.prevImage'),
    keywords: 'previous image frame back', action: () => window.navigateImage && window.navigateImage(-1) });
  cmds.push({ id: 'act-next-unlabeled', category: window.t('cmd.cat.nav'), title: window.t('cmd.act.nextUnlabeled'),
    keywords: 'next unannotated unlabeled', shortcut: 'N',
    action: () => window.navigateToNextUnlabeled && window.navigateToNextUnlabeled() });
  cmds.push({ id: 'act-prev-unlabeled', category: window.t('cmd.cat.nav'), title: window.t('cmd.act.prevUnlabeled'),
    keywords: 'previous unannotated unlabeled', shortcut: 'P',
    action: () => window.navigateToPrevUnlabeled && window.navigateToPrevUnlabeled() });
  cmds.push({ id: 'act-async-autolabel', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.asyncAutolabel'),
    keywords: 'async background autolabel task', action: () => window.runAsyncAutolabel && window.runAsyncAutolabel() });
  cmds.push({ id: 'act-calibration', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.calibration'),
    keywords: 'calibration behavior accuracy', action: () => window.runCalibration && window.runCalibration() });
  cmds.push({ id: 'import-source', category: window.t('cmd.cat.import'), title: window.t('cmd.imp.source'),
    keywords: 'import source provider connector', action: () => window.openImportSourceModal && window.openImportSourceModal() });
  cmds.push({ id: 'nav-tags-manager', category: window.t('cmd.cat.tags'), title: window.t('cmd.act.tags'),
    keywords: 'tags manager edit create', action: () => window.openTagsManager && window.openTagsManager() });
  cmds.push({ id: 'sys-full-backup', category: window.t('cmd.cat.system'), title: window.t('cmd.act.fullBackup'),
    keywords: 'full backup database files archive', action: () => window.openFullBackupModal && window.openFullBackupModal() });
  cmds.push({ id: 'sys-full-import', category: window.t('cmd.cat.system'), title: window.t('cmd.act.fullImport'),
    keywords: 'full import restore backup archive', action: () => window.openFullImportModal && window.openFullImportModal() });
  if (_isTeamMode()) {
    cmds.push({ id: 'act-assign', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.assign'),
      keywords: 'assign user executor reviewer', action: () => window.openAssignModal && window.openAssignModal() });
    if (_allowed('user.manage')) {
      cmds.push({ id: 'act-users', category: window.t('cmd.cat.settings'), title: window.t('cmd.act.users'),
        keywords: 'users accounts admin team', action: () => window.openUsersModal && window.openUsersModal() });
    }
    const auth = window.AUTH_STATE || {};
    if (auth.is_authenticated) {
      cmds.push({ id: 'act-profile', category: window.t('cmd.cat.settings'), title: window.t('cmd.act.profile'),
        keywords: 'profile account password', action: () => window.openProfile && window.openProfile() });
    } else {
      cmds.push({ id: 'act-login', category: window.t('cmd.cat.settings'), title: window.t('cmd.act.login'),
        keywords: 'login sign in account', action: () => window.openLogin && window.openLogin() });
    }
  }

  cmds.push({ id: 'sys-settings', category: window.t('cmd.cat.system'), title: window.t('cmd.act.settings'), keywords: 'settings preferences options', action: () => window.openSettings() });
  cmds.push({ id: 'sys-models', category: window.t('cmd.cat.system'), title: window.t('cmd.act.models'), keywords: 'download models yolo', action: () => { window.openSettings(); setTimeout(() => { const el = document.getElementById('modelsList'); if(el) el.scrollIntoView({behavior:'smooth'}); }, 200); } });
  cmds.push({ id: 'sys-video', category: window.t('cmd.cat.system'), title: window.t('cmd.act.video'), keywords: 'video player', action: () => window.openVideoPlayerFromCurrent() });
  cmds.push({ id: 'sys-trash', category: window.t('cmd.cat.system'), title: window.t('cmd.act.trash'), keywords: 'trash bin deleted', action: () => window.toggleTrash() });
  cmds.push({ id: 'act-data-quality', category: window.t('cmd.cat.data_quality'),
    title: window.t('cmd.act.data_quality'), keywords: 'quality data blur occluded валидатор',
    action: () => window.openDataQualityModal() });
  cmds.push({ id: 'act-pipeline', category: window.t('cmd.cat.actions'),
    title: window.t('cmd.act.pipeline'), keywords: 'pipeline full autolabel',
    action: () => window.runFullPipeline() });
  cmds.push({ id: 'act-streams', category: window.t('cmd.cat.streams'),
    title: window.t('cmd.act.streams'), keywords: 'rtsp stream camera',
    action: () => window.openStreamMgmtModal && window.openStreamMgmtModal() });
  cmds.push({ id: 'act-tracks', category: window.t('cmd.cat.tracks'),
    title: window.t('cmd.act.tracks_list'), keywords: 'tracks list',
    action: () => window.openTracksModal && window.openTracksModal() });
  cmds.push({ id: 'act-track-mgmt', category: window.t('cmd.cat.tracks'),
    title: window.t('cmd.act.tracks_mgmt'), keywords: 'tracks merge reassign delete',
    action: () => window.openTrackMgmtModal && window.openTrackMgmtModal() });
  cmds.push({ id: 'act-webhooks', category: window.t('cmd.cat.settings'),
    title: 'Webhooks', keywords: 'webhook notification',
    action: () => window.openWebhooksModal && window.openWebhooksModal() });
  cmds.push({ id: 'act-versions-ds', category: window.t('cmd.cat.versions'),
    title: window.t('cmd.act.versions'), keywords: 'versions dataset snapshot',
    action: () => window.openDatasetVersionsModal && window.openDatasetVersionsModal() });
  cmds.push({ id: 'act-snapshot', category: window.t('cmd.cat.versions'),
    title: window.t('cmd.act.snapshot'), keywords: 'snapshot version save',
    action: () => window.createVersionSnapshot && window.createVersionSnapshot() });
  cmds.push({ id: 'act-blur-mode', category: window.t('cmd.cat.security'),
    title: window.t('cmd.act.blur_mode'), keywords: 'blur privacy anonymize',
    action: () => window.toggleBlurMode && window.toggleBlurMode() });
  cmds.push({ id: 'act-blur-clear', category: window.t('cmd.cat.security'),
    title: window.t('cmd.act.blur_clear'), keywords: 'blur clear',
    action: () => window.clearBlurRegions && window.clearBlurRegions() });
  cmds.push({ id: 'act-interpolate', category: window.t('cmd.cat.actions'),
    title: window.t('cmd.act.interpolate'), keywords: 'interpolate frames',
    action: () => window.openInterpolateDialog && window.openInterpolateDialog() });
  cmds.push({ id: 'act-export-cvat', category: window.t('cmd.cat.export'),
    title: window.t('cmd.act.export_cvat'), keywords: 'cvat xml export',
    action: () => window.exportCvatXml && window.exportCvatXml() });
  cmds.push({ id: 'act-export-parquet', category: window.t('cmd.cat.export'),
    title: window.t('cmd.act.export_parquet'), keywords: 'parquet csv export',
    action: () => window.exportParquet && window.exportParquet() });
  cmds.push({ id: 'act-export-sql', category: window.t('cmd.cat.export'),
    title: window.t('cmd.act.export_sql'), keywords: 'sql export dump',
    action: () => window.exportSql && window.exportSql() });
  cmds.push({ id: 'act-dataset-card', category: window.t('cmd.cat.export'),
    title: 'Dataset Card (README.md)', keywords: 'dataset card readme',
    action: () => window.downloadDatasetCard && window.downloadDatasetCard() });

  cmds.push({ id: 'tag-create', category: window.t('cmd.cat.tags'), title: window.t('cmd.tag.create'), keywords: 'tag create new', action: () => window.openTagCreate() });
  if (window.currentProjectId) {
    cmds.push({ id: 'proj-clear-ann', category: window.t('cmd.cat.projects'), title: window.t('cmd.proj.clear_ann'), keywords: 'clear annotations reset', action: async () => {
       const ok = await window.showConfirm(t('confirm.clearAnnotationsQuick.title'), t('confirm.clearAnnotationsQuick.text'), { okText: t('confirm.clearAnnotationsQuick.ok'), danger: true });
       if (ok) {
           try {
               await window.api(`/api/projects/${window.currentProjectId}/clear_annotations`, {method:'POST'});
               window.setStatus(t('msg_clear_annotations_done'));
               window.loadImages();
           } catch(e) { window.setError(e.message); }
       }
    }});
    cmds.push({ id: 'proj-rename', category: window.t('cmd.cat.projects'), title: window.t('cmd.proj.rename'), keywords: 'rename project', action: () => {
        const el = document.querySelector(`#projects > div[data-project-id="${window.currentProjectId}"]`);
        if (el) { const b = el.querySelector('.proj-settings'); if (b) b.click(); }
    }});
  }
  cmds.push({ id: 'act-batch', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.batch'), keywords: 'batch all autolabel', action: () => window.autolabelAllUnlabeled() });
  cmds.push({ id: 'act-stats', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.stats'), keywords: 'stats statistics charts', action: () => window.openStats() });
  cmds.push({ id: 'act-validate', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.validate'), keywords: 'validate check issues', action: () => window.openValidateModal() });
  cmds.push({ id: 'act-train', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.train'), keywords: 'train model yolo', action: () => { window.closeSettings(); setTimeout(() => window.openTrainModal(), 100); }});
  cmds.push({ id: 'extract-frames', category: window.t('cmd.cat.actions'), title: window.t('cmd.act.extract'), keywords: 'video extract frames mp4', action: () => window.triggerVideoExtract() });
  cmds.push({
    id: 'toggle-debug',
    category: window.t('cmd.cat.actions'),
    title: window.getDebugMode() ? window.t('cmd.act.debugOff') : window.t('cmd.act.debugOn'),
    keywords: 'debug yolo show all classes',
    action: () => window.setDebugMode(!window.getDebugMode()),
  });

  cmds.push({ id: 'file-rename', category: window.t('cmd.cat.files'), title: window.t('cmd.file.rename'), keywords: 'rename bulk mask pattern', action: () => window.openBulkRename() });
  cmds.push({ id: 'file-move', category: window.t('cmd.cat.files'), title: window.t('cmd.file.move'), keywords: 'move transfer project', action: () => window.openMoveCopyDialog('move') });
  cmds.push({ id: 'file-copy', category: window.t('cmd.cat.files'), title: window.t('cmd.file.copy'), keywords: 'copy duplicate project', action: () => window.openMoveCopyDialog('copy') });
  cmds.push({ id: 'file-dups', category: window.t('cmd.cat.files'), title: window.t('cmd.file.dups'), keywords: 'duplicates phash similar find', action: () => window.openDuplicatesModal() });
  cmds.push({ id: 'file-csv', category: window.t('cmd.cat.files'), title: window.t('cmd.file.csv'), keywords: 'csv export files list', action: () => window.downloadFilesCsv() });

  cmds.push({ id: 'import-url', category: window.t('cmd.cat.import'), title: window.t('cmd.imp.url'), keywords: 'import url link zip http s3 gcs', action: () => window.importFromUrl() });
  cmds.push({ id: 'import-roboflow', category: window.t('cmd.cat.import'), title: window.t('cmd.imp.roboflow'), keywords: 'import roboflow api', action: () => window.importFromRoboflow() });
  cmds.push({ id: 'import-supervisely', category: window.t('cmd.cat.import'), title: window.t('cmd.imp.supervisely'), keywords: 'import supervisely api', action: () => window.importFromSupervisely() });
  cmds.push({ id: 'import-folder', category: window.t('cmd.cat.import'), title: window.t('cmd.imp.folder'), keywords: 'import folder local path', action: () => window.importFromLocalFolder() });
  cmds.push({ id: 'import-labelbox', category: window.t('cmd.cat.import'), title: window.t('cmd.imp.labelbox'), keywords: 'import labelbox api', action: () => window.importFromLabelbox() });
  cmds.push({ id: 'import-scale', category: window.t('cmd.cat.import'), title: window.t('cmd.imp.scale'), keywords: 'import scale ai nucleus', action: () => window.importFromScale() });
  cmds.push({ id: 'import-darwin', category: window.t('cmd.cat.import'), title: window.t('cmd.imp.darwin'), keywords: 'import darwin v7', action: () => window.importFromDarwin() });

  cmds.push({ id: 'exp-yolo', category: window.t('cmd.cat.export'), title: window.t('cmd.exp.yolo'), keywords: 'export yolo download zip', action: () => { window.exportFormat = 'yolo'; window.openExportModal(); }});
  cmds.push({ id: 'exp-coco', category: window.t('cmd.cat.export'), title: window.t('cmd.exp.coco'), keywords: 'export coco download zip', action: () => { window.exportFormat = 'coco'; window.openExportModal(); }});
  cmds.push({ id: 'exp-csv', category: window.t('cmd.cat.export'), title: window.t('cmd.exp.csv'), keywords: 'csv stats export', action: () => window.downloadStatsCsv() });

  cmds.push({ id: 'nav-trash', category: window.t('cmd.cat.nav'),
    title: window.viewMode === 'trash' ? window.t('cmd.nav.trashExit') : window.t('cmd.nav.trashEnter'),
    keywords: 'trash bin deleted', action: () => window.toggleTrash() });
  cmds.push({ id: 'nav-settings', category: window.t('cmd.cat.nav'), title: window.t('cmd.nav.settings'), keywords: 'settings preferences options', action: () => window.openSettings() });
  cmds.push({ id: 'storage-backup', category: window.t('cmd.cat.nav'), title: window.t('cmd.nav.backup'), keywords: 'backup database storage db download', action: () => { window.openSettings(); setTimeout(() => window._refreshStorageInfo(), 200); }});
  cmds.push({ id: 'storage-migrate', category: window.t('cmd.cat.nav'), title: window.t('cmd.nav.migrate'), keywords: 'migrate sqlite mysql move switch local-first', action: () => {
    window.openSettings();
    setTimeout(async () => {
      window._refreshStorageInfo();
      setTimeout(() => {
        const btns = document.querySelectorAll('#storageMigrateBlock .btn-primary');
        if (btns.length) btns[0].click();
      }, 400);
    }, 200);
  }});
  cmds.push({ id: 'nav-shortcuts', category: window.t('cmd.cat.nav'), title: window.t('cmd.nav.shortcuts'), keywords: 'shortcuts keys hotkeys', shortcut: '?', action: () => window.openShortcuts() });
  cmds.push({ id: 'nav-logs', category: window.t('cmd.cat.nav'), title: window.t('cmd.nav.logs'), keywords: 'logs history events', action: () => window.openLogs() });
  cmds.push({ id: 'nav-versions', category: window.t('cmd.cat.nav'), title: window.t('cmd.nav.versions'), keywords: 'versions changelog release', action: () => window.openVersions() });

  if (window.currentProjectId) {
    // Tags are entity entries in `command-providers.js` (`tag-<id>`); classes
    // stay here because they are a command on the project row.
    const cls = (window.currentProjectMeta && window.currentProjectMeta.object_class) || 'pig';
    cmds.push({
      id: 'class-show',
      category: window.t('cmd.cat.classes'),
      title: window.t('palette.class.current', { cls }),
      keywords: window.t('palette.class.keywords') + ' ' + cls,
      action: () => { window.openProjectEdit(window.currentProjectId); },
    });
    (window.objectClassesCache.classes || []).slice(0, 30).forEach((name) => {
      if (name === cls) return;
      cmds.push({
        id: 'class-set-' + name,
        category: window.t('cmd.cat.classes'),
        title: window.t('palette.class.project', { name }),
        keywords: window.t('palette.class.projectKeywords') + ' ' + name,
        action: async () => {
          if (!window.currentProjectId) return;
          try {
            await window.api(`/api/projects/${window.currentProjectId}/settings`, {
              method: 'PATCH', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ object_class: name, object_class_source: 'list' }),
            });
            await window.loadProjects();
            window.setStatus(t('msg.projectClass', { name }));
          } catch (e) { window.setError(String(e.message).slice(0, 160)); }
        },
      });
    });
  }
  return cmds;
}

/**
 * Put the recent ids first and report which ids they are, so the grouped
 * render can label them without repeating them in their category. Recent
 * entries are deduped against the full list: the palette used to unshift a copy
 * into `_getCommands()` and show "Theme: dark" twice.
 * @param {PaletteEntry[]} entries
 * @returns {{ ordered: PaletteEntry[], ids: Set<string> }}
 */
function _applyRecents(entries) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  /** @type {Set<string>} */
  const ids = new Set();
  /** @type {PaletteEntry[]} */
  const recent = [];
  for (const id of _paletteHistory) {
    if (ids.has(id)) continue;
    const entry = byId.get(id);
    if (!entry) continue;
    ids.add(id);
    recent.push(entry);
  }
  return { ordered: [...recent, ...entries.filter((entry) => !ids.has(entry.id))], ids };
}

export function openCommandPalette() {
  if (window.isModalOpen('commandPaletteModal')) return;
  const input = document.getElementById('commandInput');
  if (input) input.value = '';
  _paletteActiveIdx = 0;
  renderCommandPalette('');
  window.openModal('commandPaletteModal');
  setTimeout(() => { try { input.focus(); } catch (e) {} }, 60);
  _refreshEntityIndex();
}

export function closeCommandPalette() { window.closeModal('commandPaletteModal'); }

/**
 * Fetch the current project's image list in the background and repaint if the
 * palette is still open. The fetch is per project (cached in the provider), so
 * typing never triggers a request.
 */
function _refreshEntityIndex() {
  const projectId = window.currentProjectId;
  if (typeof projectId !== 'number') return;
  primeImageIndex(projectId)
    .then((items) => {
      if (!items.length) return;
      if (!window.isModalOpen('commandPaletteModal')) return;
      const input = document.getElementById('commandInput');
      if (!input) return;
      renderCommandPalette(input.value || '');
    })
    .catch(() => {});
}

export function _filterCommands(cmds, query) {
  return rankEntries(cmds, query);
}

/**
 * @param {PaletteEntry} entry
 * @returns {SVGElement}
 */
function _makeIcon(entry) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'command-item__icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', GROUP_ICONS[entry.group] || GROUP_ICONS.command);
  svg.appendChild(use);
  return svg;
}

/**
 * 24px thumbnail of an image row. Built as a node; a failed load hides itself
 * so the row keeps its text and stays readable.
 * @param {string} src
 * @returns {HTMLImageElement}
 */
function _makeThumb(src) {
  const img = document.createElement('img');
  img.className = 'command-item__thumb';
  img.alt = '';
  img.decoding = 'async';
  img.loading = 'lazy';
  img.width = 24;
  img.height = 24;
  img.src = src;
  img.addEventListener('error', () => { img.hidden = true; }, { once: true });
  return img;
}

/**
 * Title with `<mark>` around the matched characters. `highlightParts` keeps the
 * original text; nothing here ever becomes `innerHTML`.
 * @param {string} title
 * @param {string} query
 * @returns {HTMLElement}
 */
function _makeTitle(title, query) {
  const el = document.createElement('span');
  el.className = 'command-item__title';
  for (const part of highlightParts(title, query)) {
    if (!part.text) continue;
    if (part.match) {
      const mark = document.createElement('mark');
      mark.textContent = part.text;
      el.appendChild(mark);
    } else {
      el.appendChild(document.createTextNode(part.text));
    }
  }
  return el;
}

/**
 * @param {PaletteEntry} entry
 * @param {number} idx
 * @param {{ query: string, subtitle: boolean, kind: boolean }} options
 * @returns {HTMLElement}
 */
function _makeRow(entry, idx, options) {
  const row = document.createElement('div');
  row.className = 'command-item' + (idx === _paletteActiveIdx ? ' active' : '');
  row.dataset.idx = String(idx);
  row.dataset.id = entry.id;
  row.setAttribute('role', 'option');
  row.appendChild(_makeIcon(entry));
  if (entry.thumb) row.appendChild(_makeThumb(entry.thumb));
  const body = document.createElement('div');
  body.className = 'command-item__body';
  body.appendChild(_makeTitle(entry.title, options.query));
  if (options.subtitle && entry.subtitle) {
    const sub = document.createElement('span');
    sub.className = 'command-item__sub';
    sub.textContent = entry.subtitle;
    body.appendChild(sub);
  }
  row.appendChild(body);
  if (options.kind && entry.group !== 'command') {
    const kind = document.createElement('span');
    kind.className = 'command-item__kind';
    kind.textContent = window.t(KIND_LABEL_KEYS[entry.group] || KIND_LABEL_KEYS.command);
    row.appendChild(kind);
  }
  if (entry.shortcut) {
    const kbd = document.createElement('kbd');
    kbd.className = 'command-item-shortcut';
    kbd.textContent = entry.shortcut;
    row.appendChild(kbd);
  }
  return row;
}

/** @param {HTMLElement} list */
function _renderEmpty(list) {
  const wrap = document.createElement('div');
  wrap.className = 'command-empty';
  const title = document.createElement('div');
  title.className = 'command-empty__title';
  title.textContent = window.t('palette.empty');
  const hint = document.createElement('div');
  hint.className = 'command-empty__hint';
  hint.textContent = window.t('palette.empty.hint');
  wrap.appendChild(title);
  wrap.appendChild(hint);
  list.appendChild(wrap);
}

/**
 * Empty query: recent ids first, then one group per category.
 * @param {HTMLElement} list
 * @param {PaletteEntry[]} ordered
 * @param {Set<string>} recentIds
 */
function _renderGrouped(list, ordered, recentIds) {
  /** @type {Map<string, PaletteEntry[]>} */
  const groups = new Map();
  for (const entry of ordered) {
    const key = recentIds.has(entry.id)
      ? window.t('palette.recent')
      : (entry.category || window.t('palette.category.other'));
    const bucket = groups.get(key);
    if (bucket) bucket.push(entry);
    else groups.set(key, [entry]);
  }
  let idx = 0;
  groups.forEach((entries, key) => {
    const groupEl = document.createElement('div');
    groupEl.className = 'command-group';
    const title = document.createElement('div');
    title.className = 'command-group-title';
    title.textContent = key;
    groupEl.appendChild(title);
    for (const entry of entries) {
      groupEl.appendChild(_makeRow(entry, idx, { query: '', subtitle: false, kind: false }));
      idx += 1;
    }
    list.appendChild(groupEl);
  });
}

/**
 * Typed query: one flat ranked list with the kind label on entity and doc rows.
 * @param {HTMLElement} list
 * @param {PaletteEntry[]} ranked
 * @param {string} query
 */
function _renderFlat(list, ranked, query) {
  ranked.forEach((entry, idx) => {
    list.appendChild(_makeRow(entry, idx, { query, subtitle: true, kind: true }));
  });
}

export function renderCommandPalette(query) {
  const list = document.getElementById('commandList');
  if (!list) return;
  const rawQuery = typeof query === 'string' ? query : '';
  const trimmed = rawQuery.trim();
  const entries = collectEntries({
    query: trimmed,
    commands: _getCommands(),
    pinnedImageIds: _paletteHistory,
  });
  const ranked = rankEntries(entries, trimmed);
  const withRecent = trimmed ? { ordered: ranked, ids: new Set() } : _applyRecents(ranked);
  const ordered = withRecent.ordered;
  _paletteItems = ordered;
  if (_paletteActiveIdx >= ordered.length) _paletteActiveIdx = Math.max(0, ordered.length - 1);
  list.textContent = '';
  if (!ordered.length) {
    _renderEmpty(list);
    return;
  }
  if (trimmed) _renderFlat(list, ordered, trimmed);
  else _renderGrouped(list, ordered, withRecent.ids);
  // Rows carry `.active` from `_paletteActiveIdx` at build time, so only the
  // restored (non-zero) highlight needs a sync + scroll. Skipping the pass on
  // the common first-row case keeps the keystroke free of a forced layout.
  if (_paletteActiveIdx > 0) _highlightPaletteItem();
}

export function _highlightPaletteItem() {
  const list = document.getElementById('commandList');
  if (!list) return;
  list.querySelectorAll('.command-item').forEach(el => {
    const idx = parseInt(/** @type {HTMLElement} */ (el).dataset.idx || '', 10);
    el.classList.toggle('active', idx === _paletteActiveIdx);
  });
  const active = list.querySelector('.command-item.active');
  if (active) active.scrollIntoView({ block: 'nearest' });
}

export function _runCommand(idx) {
  const cmd = _paletteItems[idx];
  if (!cmd) return;
  _pushPaletteHistory(cmd.id);
  closeCommandPalette();
  setTimeout(() => {
    try { cmd.action(); } catch (e) { console.error(e); window.setError(window.t('error.prefix') + String(e.message || e)); }
  }, 60);
}

export function _installCommandPaletteListeners() {
  const input = document.getElementById('commandInput');
  const list = document.getElementById('commandList');
  // The shared roving tab stop (W2b) moves DOM focus with the arrow keys while
  // the palette owns `_paletteActiveIdx`. Without this sync the highlight stays
  // on the old row and Enter runs a command the user is not looking at.
  if (list && !list.__paletteFocusBound) {
    list.__paletteFocusBound = true;
    list.addEventListener('focusin', (e) => {
      const item = e.target instanceof Element ? e.target.closest('.command-item') : null;
      if (!item) return;
      const idx = parseInt(/** @type {HTMLElement} */ (item).dataset.idx || '', 10);
      if (!Number.isNaN(idx) && idx !== _paletteActiveIdx) {
        _paletteActiveIdx = idx;
        _highlightPaletteItem();
      }
    });
  }
  // One delegated handler instead of two listeners per row: a full palette is
  // 100+ rows and the list is rebuilt on every keystroke.
  if (list && !list.__paletteClickBound) {
    list.__paletteClickBound = true;
    list.addEventListener('click', (e) => {
      const item = e.target instanceof Element ? e.target.closest('.command-item') : null;
      if (!item) return;
      e.stopPropagation();
      const idx = parseInt(/** @type {HTMLElement} */ (item).dataset.idx || '', 10);
      if (!Number.isNaN(idx)) _runCommand(idx);
    });
    list.addEventListener('mousemove', (e) => {
      const item = e.target instanceof Element ? e.target.closest('.command-item') : null;
      if (!item) return;
      const idx = parseInt(/** @type {HTMLElement} */ (item).dataset.idx || '', 10);
      if (!Number.isNaN(idx) && idx !== _paletteActiveIdx) {
        _paletteActiveIdx = idx;
        _highlightPaletteItem();
      }
    });
  }
  if (!input || input.__paletteBound) return;
  input.__paletteBound = true;
  input.addEventListener('input', () => {
    _paletteActiveIdx = 0;
    renderCommandPalette(input.value);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      _paletteActiveIdx = Math.min(_paletteActiveIdx + 1, Math.max(0, _paletteItems.length - 1));
      _highlightPaletteItem();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      _paletteActiveIdx = Math.max(_paletteActiveIdx - 1, 0);
      _highlightPaletteItem();
    } else if (e.key === 'Enter') {
      e.preventDefault(); e.stopPropagation();
      _runCommand(_paletteActiveIdx);
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      closeCommandPalette();
    } else if (e.key === 'Home') {
      e.preventDefault(); _paletteActiveIdx = 0; _highlightPaletteItem();
    } else if (e.key === 'End') {
      e.preventDefault(); _paletteActiveIdx = Math.max(0, _paletteItems.length - 1); _highlightPaletteItem();
    }
  });
  const backdrop = document.getElementById('commandPaletteModal');
  if (backdrop) {
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target.id === 'commandPaletteModal') closeCommandPalette();
    });
  }
}
