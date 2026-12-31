// src/data/swarmControls.js — the Swarm arcade set (design/program/finish/swarm/PLANS.md S5).
// Pure. Outside a live Swarm run every rule admits, so Adventure is untouched.
import { SWARM_RULESET } from './swarmRuleset.js';

/** A live Swarm run — same condition the UI glass uses, in the data layer so systems can read it. */
export function isSwarmControls(state) {
  const run = state && state.run;
  return !!(run && run.kind === 'survival' && run.phase !== 'inactive' && run.ruleset === SWARM_RULESET);
}

// Flight verbs a live Swarm run admits. Anything else resolves to no binding — inert, not
// unbound — so no travel drive, autofire, countermeasure, scanner, site beam, beacon, pylon,
// ordnance cycle, cloak, gyre, or mine tool reaches the ship.
export const SWARM_FLIGHT_ACTIONS = Object.freeze([
  'forward', 'reverse', 'yawLeft', 'yawRight', 'strafeLeft', 'strafeRight', 'brake',
  // One press rolls (Space, RB). breakLeft/breakRight are the pad's optional one-sided buttons.
  'breakRoll', 'breakLeft', 'breakRight',
  'boost', 'fire', 'steeringView',
  'pull', 'shove', 'pin', 'bomb', 'rig',
  'tether', 'reelIn', 'reelOut',
  'telekinesis', // right mouse: slow time, boxes, a throw (owned from round 1)
  'massline', // the pad's Line hold
  'callIn',
  // G18-02b: the wheel is in BOTH doors — hold Q opens it here too (brake, winch and strafe
  // latch slices, and the stocked Call-in). Without this admission the run's own overflow
  // verbs were the ones with no seat: Q resolved to nothing and the wheel never opened.
  'contextWheel',
  // CONTROLLER-1: LB+R3 / LB+L3 are the pad's Tab / Shift-Tab, and a run needs both the next
  // hostile and the next rock as much as Adventure does.
  'cycleTarget', 'cycleObject',
]);
const SWARM_FLIGHT_SET = new Set(SWARM_FLIGHT_ACTIONS);
export function swarmFlightActionAllowed(state, action) {
  return !isSwarmControls(state) || SWARM_FLIGHT_SET.has(action);
}

// Shared flight keys used by Adventure and the Swarm stock binding overlay.
export const FLIGHT_CORE_KEYS = Object.freeze({
  tether: Object.freeze(['KeyF']),
  boost: Object.freeze(['ShiftLeft', 'ShiftRight']),
});
export const SWARM_DEFAULT_BINDINGS = FLIGHT_CORE_KEYS;

// The six-icon power bar: the five powers on 1–5 plus the Line on F — rail slot indexes.
export const SWARM_RAIL_SLOTS = Object.freeze([1, 2, 3, 4, 5, 6]);
export function swarmRailSlotAllowed(state, slotIndex) {
  return !isSwarmControls(state) || SWARM_RAIL_SLOTS.includes(slotIndex);
}
export const FLIGHT_ZOOM_HELP = Object.freeze(['Wheel / pinch', 'Zoom · roped, the wheel reels and Ctrl+wheel zooms']);

// The whole Swarm Help card. A row's flight action, or pair of them, supplies the live key label;
// a fourth entry names the interface key instead (src/ui/bindings.js).
export const SWARM_HELP_ROWS = Object.freeze([
  ['W S', 'Thrust', ['forward', 'reverse']],
  ['A D', 'Turn', ['yawLeft', 'yawRight']],
  ['X', 'Brake / full stop', 'brake'],
  ['Space', 'Evasive roll · dodge a shot. Hold it to slide: your turn keys push sideways, nose steady', 'breakRoll'],
  ['Mouse · LMB', 'Aim · hold to fire'],
  ['RMB', 'Telekinesis: RIGHT-drag a box, LEFT-drag to aim, let go to throw', 'telekinesis'],
  ['F', 'Rope: tap to latch, tap again to let go', 'tether'],
  ['[ ]', 'Reel the Rope in · out', ['reelIn', 'reelOut']],
  ['1–5', 'Pull · Shove · Pin · Bomb · Plow'],
  ['Shift', 'Boost: tap to kick the way your keys point · hold to run', 'boost'],
  ['Q', 'Wheel — hold · aim · release'],  // Call-in lives on the wheel (G18-02b)
  ['E', 'Interact', null, 'dock'],
  ['Tab', 'Pick an enemy · Shift-Tab a rock or wreck'],
  FLIGHT_ZOOM_HELP,
  ['Wheel click / \\ / R3', 'Chase / overhead camera', 'steeringView'],
  ['C', 'Scoreboard', null, 'scoreboard'],
  ['Esc', 'Pause'],
]);
