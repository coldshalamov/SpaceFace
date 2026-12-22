import { SWARM_RULESET } from './swarmRuleset.js';

// The glass introduces tools; ownership, input and the card pool never consult this schedule.
export const SWARM_TOOL_ROUNDS = Object.freeze({ tk: 2, shove: 3, pull: 4, bomb: 6, pin: 7, plow: 8 });

export function swarmToolShown(record, tool) {
  return !Object.hasOwn(SWARM_TOOL_ROUNDS, tool) || record?.seen?.[tool] > 0
    || record?.wave >= SWARM_TOOL_ROUNDS[tool];
}

export const SWARM_TOOL_CARDS = Object.freeze({
  conjurer_strong_mind: 'tk', conjurer_wide_mind_rank: 'tk', conjurer_cold_grip: 'tk',
  conjurer_implode: 'pull', conjurer_vortex: 'pull',
  conjurer_heavy_shove: 'shove', conjurer_shove_wave: 'shove',
  conjurer_plow_scoop: 'plow', conjurer_plow_sluice: 'plow', conjurer_avalanche: 'plow',
});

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
