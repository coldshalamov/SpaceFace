import { announceWreckSettled } from '../combat/haulState.js';
import { spawnFracturePieces } from './hullFracture.js';
import { SURVIVAL_COHORT_TAG } from './waveMaterialization.js';

// Enqueue and restore use exactly the same lane. The death listener can upgrade
// the queued job to an atomic pair while the dead life is still available.
export function queueKillWreck(owner, marker, facts) {
  const mint = () => {
    owner._pendingKillWrecks?.delete(marker.markerId);
    owner._pendingKillWreckFacts?.delete(marker.markerId);
    owner._materializeArenaKillWreck(marker, facts?.run, facts?.runWave, facts?.settled, facts?.fracture);
  };
  // Both halves must fit in this sweep. Admission charges the actual pair.
  const ledger = owner.helpers.spawnLedger;
  if (ledger) mint.ready = () => !facts?.fracture || ledger.unitsLeft() >= 2 * ledger.chipUnits;
  owner.helpers.deferEntitySpawnJob(mint);
}

export function spawnQueuedPair(owner, marker, fracture, run, runWave, settled, salvagePool) {
  const split = spawnFracturePieces(owner, fracture.note, {
    deferred: fracture, markerId: marker.markerId, victimRadius: fracture.note.radius,
    runCohort: run ? SURVIVAL_COHORT_TAG : null, runWave, salvagePool,
    retainedFreight: marker.manifestResidue || null,
    bindAftermath: entity => owner.bindImmediateWreck(marker.markerId, entity),
  });
  if (!split) return null;
  announceWreckSettled(owner.bus, settled, split.pieces);
  return split.pieces[1];
}
