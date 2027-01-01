import { playerFacingObjectiveSummary } from './objectiveSummary.js';

export function saveSlotLabel(slot) {
  const id = String(slot || 'quick').split(':').at(-1);
  if (id === 'auto' || id === 'auto-2' || id === 'auto-3' || id === 'autosave') return 'Autosave';
  if (id === 'latest') return 'latest save';
  if (id === 'quick') return 'Quick';
  if (id === 'm2-seamless-world') return 'Legacy world';
  return 'Slot ' + id;
}

export function fmtPlaytime(playtimeS) {
  const s = Number(playtimeS);
  if (!Number.isFinite(s) || s < 0) return '';
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? (h + 'h ' + (m % 60) + 'm played') : (m + 'm played');
}

// The title loads this file, so it does not pull core/numberFormat.js into the title's module budget.
export function fmtCredits(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return Math.round(n).toLocaleString('en-US') + ' cr';
}

export function fmtSavedAt(meta) {
  const when = meta?.savedAt || meta?.lastSavedAt;
  if (!when) return '';
  const d = new Date(when);
  return Number.isFinite(d.getTime()) ? 'saved ' + d.toLocaleString() : '';
}

export function slotObjectiveSummary(meta) {
  if (!meta) return '';
  const raw = meta.objectiveSummary || meta.navObjectiveSummary || meta.missionSummary || meta.storySummary || '';
  return playerFacingObjectiveSummary(raw);
}

// Use the same header values on Continue, its tooltip and every Load confirmation.
// Older cards can lack the header summary or have only whole minutes.
export function slotFigures(meta) {
  const summary = meta?.summary;
  const round = Number.isInteger(summary?.round) ? summary.round : meta?.round;
  const minutes = Number.isFinite(summary?.minutes) ? summary.minutes : meta?.minutes;
  const creditsValue = Number.isFinite(summary?.credits) ? summary.credits : meta?.credits;
  return {
    round: Number.isInteger(round) ? 'Round ' + round : '',
    played: fmtPlaytime(meta?.playtimeS ?? undefined) || (Number.isFinite(minutes) ? minutes + 'm played' : ''),
    creditsValue,
    credits: creditsValue == null ? '' : fmtCredits(creditsValue),
  };
}

const SKIPPED_WHY = {
  newer_version: 'is from a newer version of SpaceFace',
  older_version: 'is from an older version of SpaceFace',
  swarm_run: 'is a Swarm run',
};

// Names the save Continue passed over. A damaged file carries no date, so it is never called newest.
export function skippedSaveText(skipped) {
  if (!skipped || !skipped.slot) return '';
  const label = saveSlotLabel(skipped.slot);
  const why = SKIPPED_WHY[skipped.reason];
  return why ? `Newest save (${label}) ${why}` : `A damaged save (${label}) could not be read`;
}

export function saveErrorText(payload = {}) {
  const skipped = skippedSaveText(payload.skippedNewer);
  return saveErrorReasonText(payload) + (skipped ? ` ${skipped} — not loaded.` : '');
}

// A failed commit outlives the short receipt feed. Only offer a retry when
// the browser can actually write.
export function saveRetryNotice(bus, root) {
  let notice = null, slot = null, readOnly = false;
  return (payload, savedSlot) => {
    if (!payload) {
      if (savedSlot != null && savedSlot !== slot) return false;
      notice?.remove();
      notice = slot = null;
      return false;
    }
    const reason = String(payload.reason || '').split(':', 1)[0];
    if (!root?.ownerDocument || payload.trigger == null || payload.localSaved === true
      || !['quota', 'backup_quota', 'write_failed', 'backup_write_failed', 'no_storage', 'save_locks_unavailable',
        'local_storage_write_failed', 'shared_store_write_failed', 'write_verify_failed',
        'write_verify_parse'].includes(reason)) return false;
    slot = payload.slot || 'quick';
    const blocked = reason === 'save_locks_unavailable';
    if (!notice || blocked !== readOnly) {
      notice?.remove();
      readOnly = blocked;
      notice = root.ownerDocument.createElement(readOnly ? 'div' : 'button');
      notice.className = 'sf-toast sf-toast--warn sf-toast--in sf-save-retry';
      notice.setAttribute('aria-live', 'assertive');
      if (!readOnly) {
        notice.type = 'button';
        notice.style.pointerEvents = 'auto';
        notice.addEventListener('click', () => bus.emit('game:save', { slot }));
      }
      // The receipt lane moves with combat messages. Keep a stable retry target.
      (root.closest?.('#ui-root') ?? root).prepend(notice);
    }
    const full = reason === 'quota' || reason === 'backup_quota';
    notice.textContent = readOnly ? saveErrorText(payload)
      : (full ? 'Unsaved · Free storage' : 'Unsaved · Check storage');
    if (!readOnly) {
      const action = root.ownerDocument.createElement('span');
      action.textContent = ' Try again · ' + saveSlotLabel(slot);
      notice.appendChild(action);
    }
    return true;
  };
}

function saveErrorReasonText(payload = {}) {
  const slot = saveSlotLabel(payload.slot);
  // Write-path receipts pack the verify sub-reason after a colon
  // ('write_verify_failed:save_size_limit(…)'); match the outer reason first, then let a
  // known inner reason carry its own actionable message.
  const rawReason = String(payload.reason || '');
  const reason = rawReason.split(':', 1)[0];
  const innerReason = rawReason.indexOf(':') >= 0
    ? rawReason.slice(rawReason.indexOf(':') + 1).split('(', 1)[0]
    : '';
  // _saveTiming receipts carry `trigger` — it separates "the write failed" from
  // "the file on disk failed to load" for the shared reason names below.
  const writeAttempt = payload.trigger != null;
  // SHIFT-53: "previous save kept" only when the save owner stamped a surviving
  // previous generation on this receipt; a first save warns without the promise.
  const kept = payload.hadPrevious === true ? ' — previous save kept' : '';
  switch (reason) {
    case 'no_player': return writeAttempt ? 'Start or load a game before saving' : slot + ' has no playable ship';
    case 'no_save': return 'No save found for ' + slot;
    case 'save_changed': return slot + ' has changed. Reopen Load to see the latest save.';
    case 'damaged': return (payload.slot === 'latest' ? 'A save' : slot) + ' is damaged. Export or delete it from Load.';
    case 'read_failed': return 'Could not read ' + slot;
    case 'parse_failed':
    case 'bad_format':
    case 'no_data':
    case 'checksum':
      return slot + ' is corrupt or not a SpaceFace save';
    case 'newer_version': return 'This save is from a newer version of SpaceFace';
    case 'swarm_run': return slot + ' is a Swarm run. It can’t be continued in Adventure.';
    case 'older_version': return slot + ' is from an older version of SpaceFace and can’t be continued.';
    case 'migration_failed': return 'Could not upgrade ' + slot;
    case 'invalid_player': return slot + ' has no playable ship';
    case 'serialize_failed':
    case 'stringify_failed':
      return 'Could not prepare ' + slot + ' for saving';
    case 'no_storage': return 'Browser storage is unavailable';
    case 'save_locks_unavailable':
      return 'Unsaved · This browser can’t save. Export existing saves from Load before switching browsers.';
    case 'local_storage_write_failed': return 'Could not confirm ' + slot + '. Check storage and try again.';
    case 'quota':
    case 'backup_quota':
      return 'Save storage is full. Export a backup.';
    case 'write_failed':
    case 'backup_write_failed':
      return 'Could not save ' + slot + kept + '. Check storage and try again.';
    case 'write_verify_parse':
    case 'write_verify_failed':
      if (innerReason === 'save_size_limit' || innerReason === 'import_too_large') {
        return slot + ' is too large to store' + kept;
      }
      if (innerReason === 'quota' || innerReason === 'backup_quota') {
        return 'Save storage is full. Export a backup.';
      }
      return 'Could not verify the ' + slot + ' write' + kept;
    // SF-281 — the write bound refuses rather than truncates, and the refused write leaves
    // the previous slot generation intact; name both facts so the receipt is actionable.
    case 'save_size_limit':
    case 'import_too_large':
      return writeAttempt
        ? slot + ' is too large to store' + kept
        : slot + ' is too large to load';
    case 'import_depth_limit':
    case 'import_node_limit':
    case 'import_collection_limit':
    case 'import_cycle':
    case 'import_persistent_entity_limit':
      return writeAttempt
        ? 'Save data exceeds storage bounds' + kept
        : slot + ' is too complex to load';
    case 'restoring': return 'Could not save ' + slot + ' — a load is in progress';
    case 'jump_in_progress': return 'Save after the jump finishes';
    case 'temporary_session':
      return 'Practice flights can\'t overwrite Adventure saves. Load or start Adventure before saving.';
    case 'restore_prepare_failed':
      return 'Could not load ' + slot + ' — your current flight is unchanged. Try again, or choose another save from the Save screen.';
    case 'schedule_failed':
    case 'save_worker_failed':
    case 'save_worker_timeout':
    case 'player_capture_churn':
    case 'save_failed':
    case 'rollback_failed':
      return 'Could not finish saving ' + slot + kept;
    case 'settings_write_failed': return 'Could not save settings';
    case 'export_failed': return 'Export failed for ' + slot;
    case 'visual_gate_failed': return 'Loaded ' + slot + ', but visuals did not finish';
    case 'deferred_transition_failed': return 'Could not finish the sector switch';
    case 'load_failed': {
      // SFQ-B228: a failed load fails closed (rollback restored / save untouched) and the
      // receipt carries the restore cause — say it, plus the way out, instead of a bare
      // "failed". `region` names the damaged save region when the restore owner annotates it.
      const detail = (payload && typeof payload.region === 'string' && payload.region)
        ? 'damaged ' + payload.region + ' data'
        : (payload && typeof payload.error === 'string' && payload.error ? payload.error : null);
      const failure = detail ? 'Load failed — ' + detail + '. ' : 'Could not load ' + slot + '. ';
      if (payload.temporarySession === true) {
        return failure + 'Your Adventure saves are untouched. Load another save from the Save screen, or return to the main menu.';
      }
      if (payload.rollback === 'failed') {
        return failure + 'The previous flight could not be restored. Your saves are untouched. Load another save from the Save screen, or return to the main menu.';
      }
      if (!detail) return 'Save/load failed for ' + slot;
      return 'Load failed — ' + detail + '. Your save is untouched; try again, or export a backup from the Save screen.';
    }
    default:
      return 'Save/load failed for ' + slot;
  }
}

const titleSaveReadFailureReasons = new Set([
  'no_save', 'save_changed', 'damaged', 'read_failed', 'parse_failed', 'bad_format', 'no_data', 'checksum',
  'newer_version', 'older_version', 'swarm_run', 'migration_failed', 'invalid_player', 'no_player',
  'invalid_orchard_history', 'invalid_orchard_custody', 'import_too_large',
  'import_depth_limit', 'import_node_limit', 'import_collection_limit', 'import_cycle',
  'import_persistent_entity_limit', 'compressed_envelope', 'restore_prepare_failed', 'load_failed',
]);

export function isTitleSaveReadFailure(payload) {
  if (!payload || typeof payload !== 'object' || payload.trigger != null
      || payload.reason === 'superseded' || payload.slot === 'import') return false;
  const reason = String(payload.reason || '').split(':', 1)[0];
  return titleSaveReadFailureReasons.has(reason);
}

export function shouldToastSaveError(payload, titleMenuActive = false) {
  if (payload && payload.reason === 'superseded') return false;
  return !(titleMenuActive === true && isTitleSaveReadFailure(payload));
}
