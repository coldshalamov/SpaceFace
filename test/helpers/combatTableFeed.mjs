// A test world published through the render table the way the sim worker publishes it (the real
// writer, seqlock slot and reader), and a committed combat view fed the way the worker lane feeds it.
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../../src/core/renderTable.js';
import { fillCombatBeamRows } from '../../src/runtime/combatBeamFrames.js';
import { fillCommittedLine } from '../../src/runtime/combatLineFrames.js';
import { createProjectileDrawWriter } from '../../src/runtime/projectileDrawFrames.js';
import { createRepresentativeCombatActorWriter } from '../../src/runtime/representativeCombatActors.js';

export function createCombatTable({
  capacity = 64, actors = createRepresentativeCombatActorWriter(), acquisition,
  groups = { beams: fillCombatBeamRows, tether: fillCommittedLine, projectiles: createProjectileDrawWriter() },
} = {}) {
  const table = createRenderTable({ capacity, shared: false });
  const writer = createRenderTableWriter(table, { actors, acquisition, groups });
  const reader = createRenderTableReader(table);
  const out = {};
  let sequence = 0;

  /**
   * Publish `state` as one committed tick. Returns the reader's slot (its `combat` is the frame the
   * view accepts), or null when the writer held the tick because it did not fit.
   */
  function publish(state, commit = {}) {
    const tick = state.tick;
    const combat = {
      epoch: 1, sequence: ++sequence, admissionGeneration: 1, gameplayCommit: tick, physicsCommit: tick,
      resolvedInputSequence: tick, outcomeSequence: 0, timeOrigin: 10000, monotonicMs: tick * 1000 / 60,
      stepCount: tick, ...commit,
    };
    writer.writeTick(state, tick, commit.simTime ?? tick / 60, 0, null,
      { lifecycleGeneration: commit.lifecycleGeneration ?? 0 }, null, combat);
    return combat.published ? reader.latest(out).slot : null;
  }

  return { table, writer, reader, actors, publish };
}

/** Feed a view's bolts, beams and tether line from a table slot, as the worker lane does. */
export function feedCombatTable(view, slot, worldEpoch = slot.combat.epoch) {
  view.projectiles.applyTable(slot, worldEpoch);
  view.beams.applyTable(slot);
  view.line.applyTable(slot, worldEpoch);
}

/** Accept a published slot's committed frame and feed its groups: one commit as the lane takes it. */
export function acceptCombatSlot(view, slot, admissionGeneration = slot.combat.admissionGeneration) {
  if (!view.applyAccepted(slot.combat, admissionGeneration)) return false;
  feedCombatTable(view, slot);
  return true;
}
