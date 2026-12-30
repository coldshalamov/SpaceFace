// Taking ore out of a rock. The beam and the drones both cut through here, so a rock wears, is
// remembered and leaves its spent core the same way whoever worked it. How much a cut pays, and
// where on the rock it lands, stays with whoever makes it.
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { ROCK_REGROWTH } from '../data/rockRegrowth.js';
import { captureResourceBodyRecord, ensureResourceBodies, upsertResourceBody } from './resourceBodyRecords.js';

const playTime = (state) => (Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0));

/** Settle a rock's ore HP out of whatever its spawner gave it. Returns the full amount. */
export function rockOreMax(ast) {
  const d = ast.data || (ast.data = {});
  const max = d.oreHPMax || d.oreHP || ast.hullMax || 1;
  if (d.oreHPMax == null) d.oreHPMax = max;
  if (d.oreHP == null) d.oreHP = (ast.hull != null && ast.hull > 0) ? ast.hull : max;
  return max;
}

/** Cut ore HP off a rock and show the wear. Returns what came off. */
export function shaveRock(ast, hp) {
  const max = rockOreMax(ast), d = ast.data, before = d.oreHP;
  d.oreHP = Math.max(0, before - hp);
  ast.hull = d.oreHP; // keep the hull alias in sync
  // Render hint and telemetry: 0 = pristine, 1 = spent (progressive shrink/darken).
  d.pctEjected = d.miningWear = d.oreHP > 0 ? 1 - d.oreHP / max : 1;
  return before - d.oreHP;
}

/** Close a cut: break the rock if its ore is gone, and write the ledger. Returns whether it broke. */
export function settleRockCut(state, bus, ast, typeId = null) {
  const d = ast.data, now = playTime(state);
  const spent = !(d.oreHP > 0);
  if (spent) {
    bus.emit('asteroid:destroyed', { id: ast.id, typeId: d.typeId || typeId, pos: combatEventPosition(ast.pos) });
    d.respawnAt = now + ROCK_REGROWTH.restockS;
    ast.alive = false;
    d.depletedAtT = now;
  }
  // Rock regrowth's quiet clock starts at the last cut (src/data/rockRegrowth.js).
  d.lastMinedT = now;
  persistTouchedResourceBody(state, ast);
  // The ledger row now says "spent"; the world leaves a worked-out core at the slot.
  if (spent && !d.isChunk) bus.emit('mining:rockSpent', { id: ast.id, fieldId: d.fieldId || null });
  return spent;
}

/** Runs every tick of every cut, so it writes the one row and never renormalises the whole ledger. */
export function persistTouchedResourceBody(state, ast) {
  if (!state || !ast || ast.type !== 'asteroid') return null;
  const d = ast.data || {};
  const captured = captureResourceBodyRecord(ast, {
    sectorId: ast.homeSectorId || d.homeSectorId || d.sectorId
      || (state.world && state.world.currentSectorId),
    fieldId: d.fieldId,
    slotId: d.activityObjectSlotId || d.asteroidSlotId || d.slotId,
    simTime: playTime(state),
  });
  if (!captured) return null;
  const opts = { npcJobs: state.npcJobs };
  const bag = state.world?.resourceBodies?.byId ? state.world.resourceBodies : ensureResourceBodies(state.world, opts);
  const stored = upsertResourceBody(bag, captured, opts);
  if (stored && ast.data) ast.data.resourceBodyId = stored.recordId;
  return stored;
}
