import { SWARM_RULESET } from './swarmRuleset.js';

/**
 * THE one resolver every effect site reads through: the pilot record that is in force right now.
 * A live Swarm (or lab) run carries its own run.pilot, which dies with the run; an Adventure game
 * reads the saved state.player.pilot. A non-Adventure run never falls back to the Adventure record,
 * so a Swarm run started from an Adventure save cannot inherit its skills.
 */
export function activePilotRecord(state) {
  if (!state) return null;
  const run = state.run;
  if (run && run.pilot && typeof run.pilot === 'object' && !Array.isArray(run.pilot)) return run.pilot;
  if (run && run.kind && run.kind !== 'adventure' && run.phase && run.phase !== 'inactive') return null;
  const pilot = state.player && state.player.pilot;
  return pilot && typeof pilot === 'object' && !Array.isArray(pilot) ? pilot : null;
}

/** Points the active pilot holds in one branch. The query API for effect sites. */
export function pilotPoints(state, branchId) {
  const pilot = activePilotRecord(state);
  const value = pilot && pilot.points ? pilot.points[branchId] : undefined;
  return Number.isInteger(value) && value > 0 ? value : 0;
}

/** Whether the active pilot holds a node (branch node or evolution). The query API for effect sites. */
export function pilotHas(state, nodeId) {
  const pilot = activePilotRecord(state);
  const nodes = pilot ? pilot.nodes : null;
  return Array.isArray(nodes) && nodes.includes(nodeId);
}

/** The Powers-branch pilot node that grants telekinesis in Adventure (Swarm owns it from round 1). */
export const TELEKINESIS_NODE_ID = 'conjurer_telekinesis';

/** Does this pilot have telekinesis? Swarm: always. Adventure: once the Powers node is taken. */
export function telekinesisOwned(state) {
  if (!state) return false;
  if (state.run && state.run.ruleset === SWARM_RULESET) return true;
  return pilotHas(state, TELEKINESIS_NODE_ID);
}
