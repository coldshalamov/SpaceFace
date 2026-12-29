// missions save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { clonePlain } from '../sanitize.js';
import { normalizeChampionBountyLedger } from '../../missions/championBountyLedger.js';
import { normalizeJunoRivalCreditedIds, normalizeJunoRivalLedger } from '../../missions/junoRivalLedger.js';
import { normalizeMissionSavePayload } from '../slotCard.js';
export function serializeMissions(save) {
    return { missions: clonePlain(save.state.missions), story: clonePlain(save.state.story) };
  }

export function restoreMissions(save, d) {
    if (!d) return;
    const payload = normalizeMissionSavePayload(d);
    const sys = save.registry && save.registry.get && save.registry.get('missions');
    if (sys && typeof sys.deserialize === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      save._callDeserialize('missions', payload);
      return;
    }
    if (payload.boards || payload.active || payload.completedLog || payload.receipts) {
      save.state.missions.boards = payload.boards || {};
      save.state.missions.active = payload.active || [];
      save.state.missions.completedLog = payload.completedLog || [];
      save.state.missions.receipts = Array.isArray(payload.receipts) ? payload.receipts.slice(0, 10) : [];
      save.state.missions.nextId = payload.nextId || 1;
      save.state.missions.config = payload.config || null;
    }
    // fh2-u-juno-rival fallback (no missions system registered): Juno's
    // ledger + dedupe ride the same payload; absent on old saves.
    if (Array.isArray(payload.junoRivalLedger) && payload.junoRivalLedger.length) {
      save.state.missions.junoRivalLedger = normalizeJunoRivalLedger(payload.junoRivalLedger)
        .map((row) => ({ ...row }));
    } else {
      delete save.state.missions.junoRivalLedger;
    }
    if (Array.isArray(payload.junoRivalCreditedIds) && payload.junoRivalCreditedIds.length) {
      save.state.missions.junoRivalCreditedIds = normalizeJunoRivalCreditedIds(payload.junoRivalCreditedIds);
    } else {
      delete save.state.missions.junoRivalCreditedIds;
    }
    // fh2-u-champion-bounties (fix) fallback (no missions system registered):
    // the champion bounty ledger rides the same payload; absent on old saves.
    const championBountyLedger = normalizeChampionBountyLedger(payload.championBountyLedger);
    if (Object.keys(championBountyLedger).length) {
      save.state.missions.championBountyLedger = championBountyLedger;
    } else {
      delete save.state.missions.championBountyLedger;
    }
    if (payload.story) save.state.story = payload.story;
  }

export function* restoreMissionsChunked(save, d) {
    if (!d) return;
    const payload = normalizeMissionSavePayload(d);
    const sys = save.registry && save.registry.get && save.registry.get('missions');
    if (sys && typeof sys.deserializeChunked === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      yield* save._callDeserializeChunked('missions', payload);
      return;
    }
    save._restoreMissions(d);
  }
