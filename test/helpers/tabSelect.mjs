// Test seam for the one selection (combat/targetSelect.js): press Tab / Shift-Tab / clear the way the
// input system does, by publishing a select edge and running the sim's selection step once.
import { tickSelection } from '../../src/combat/targetSelect.js';

function press(state, kind) {
  if (!state.input) state.input = {};
  const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  const aim = state.input.aimWorld;
  const x = aim && Number.isFinite(aim.x) ? aim.x : (player && player.pos ? player.pos.x : 0);
  const z = aim && Number.isFinite(aim.z) ? aim.z : (player && player.pos ? player.pos.z : 0);
  state.input.selectEdges = [{ kind, x, z }];
  state.simTime = (Number(state.simTime) || 0) + 1 / 60;
  tickSelection(state);
  state.input.selectEdges = [];
}
export const tab = (state) => press(state, 'tab');
export const shiftTab = (state) => press(state, 'shiftTab');
export const clearSelection = (state) => press(state, 'clear');
