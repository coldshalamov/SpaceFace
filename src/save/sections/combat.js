// combat save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { hasPendingCeresWorkfleetAttachments, resolveWorldJobCombatRef, restoreCombatStateSteps, resumeCeresWorkfleetAttachments } from '../../combat/persistence.js';
import { resolveCapitalBossRoleBinding } from '../../missions/capitalBossSpawn.js';
export function restoreCombat(save, d, entityIdRemap) {
    const it = save._restoreCombatSteps(d, entityIdRemap);
    let r;
    while (!(r = it.next()).done) { /* synchronous lane runs the whole chain */ }
    return r.value;
  }

export function* restoreCombatSteps(save, d, entityIdRemap, incomingJobs = null) {
    const state = save.state;
    const resolveEntityRef = (ref) => {
      if (!ref || typeof ref !== 'object') return null;
      if (ref.kind === 'player') return state.playerId || null;
      if (ref.kind === 'worldJob') return resolveWorldJobCombatRef(state, ref, incomingJobs);
      if (ref.kind === 'persistent') {
        const mapped = entityIdRemap && entityIdRemap.get(String(ref.saveId));
        const entity = mapped != null && state.entities?.get(mapped);
        if (!entity) return null;
        // The saved id can be remapped. A reused slot cannot inherit a timed wreck's pin.
        const stamp = state.restoreRuntimeStamps?.get(Number(ref.saveId));
        if (stamp?._transientWreck && (!entity.alive || entity.type !== 'wreck' || entity.data?.lightRow
            || entity.occupantGeneration !== stamp._occupantGeneration)) return null;
        return mapped;
      }
      return null;
    };
    save._cancelCeresAttachmentRestore();
    yield* restoreCombatStateSteps(state, d, resolveEntityRef, { deferCeresAttachments: true });
    if (!hasPendingCeresWorkfleetAttachments(state)) return;
    const token = { state, combat: state.combat, sequence: save._restoreSequence,
      runEpoch: save._runEpoch, ready: false, off: [] };
    save._ceresAttachmentRestore = token;
    const resume = () => {
      if (save._ceresAttachmentRestore !== token || save.state !== token.state
          || state.combat !== token.combat || save._restoreSequence !== token.sequence
          || save._runEpoch !== token.runEpoch || !token.ready) return;
      resumeCeresWorkfleetAttachments(state);
      if (!hasPendingCeresWorkfleetAttachments(state)) save._cancelCeresAttachmentRestore();
    };
    token.resume = resume;
    for (const event of ['entity:spawned', 'entity:destroyed', 'entity:killed',
      'tether:attached', 'ceresWorkfleet:interrupted', 'save:loaded']) {
      const off = save.bus?.on?.(event, resume);
      if (typeof off === 'function') token.off.push(off);
    }
  }

export function restoreCapitalBossFights(save, snapshot) {
    for (const _ of save._restoreCapitalBossFightsChunked(snapshot)) { /* sync lane: inline */ }
  }

export function* restoreCapitalBossFightsChunked(save, snapshot) {
    if (snapshot == null) return;
    const sys = save.registry && save.registry.get && save.registry.get('capitalBossEncounters');
    if (!sys || typeof sys.restore !== 'function') {
      throw new Error('Capital boss save present but the capitalBossEncounters owner is missing');
    }
    sys.restore(snapshot);
    const state = save.state;
    const fights = (state.capitalBossEncounters && state.capitalBossEncounters.fights) || {};
    const missionsSys = save.registry && save.registry.get && save.registry.get('missions');
    for (const record of Object.values(fights)) {
      // Mission owner reconciles its numeric target ids and the two issuance ledgers against the
      // durable actor/wing keys at the same point the score rebinds.
      if (missionsSys && typeof missionsSys.reconcileCapitalBossOwner === 'function') {
        try {
          missionsSys.reconcileCapitalBossOwner(record);
        } catch (error) {
          console.error('[save] capital boss mission reconcile', record && record.fightId, error);
        }
      }
      if (!record.terminal) {
        const binding = resolveCapitalBossRoleBinding({
          record,
          targetId: state.playerId,
          entities: state.entityList || [],
        });
        if (binding && typeof sys.rebind === 'function') sys.rebind(record.fightId, binding);
      }
      yield 'capital-boss-fight';
    }
  }
