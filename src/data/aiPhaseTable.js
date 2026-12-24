// One authored order per beat. A row describes what to fly once the pilot
// has chosen the phase. Nothing here advances a clock or chooses a target.
import { ManeuverKind } from '../ai/contracts.js';

export const CombatDoctrineId = Object.freeze({
  INTERCEPTOR_FLYBY: 'interceptor_flyby',
  BRAWLER_COMMIT: 'brawler_commit',
  TETHER_CONTROL_RAIDER: 'tether_control_raider',
  SCISSORWAKE: 'scissorwake',
  FIELD_ANCHOR_CONTROLLER: 'field_anchor_controller',
  RANGED_DISENGAGER: 'ranged_disengager',
  RANGED_STALKER: 'ranged_stalker',
  CAPITAL_BROADSIDE: 'capital_broadside',
  CAPITAL_BROADSIDE_TOLLMAN: 'capital_broadside_tollman',
  CAPITAL_BROADSIDE_ALA: 'capital_broadside_ala',
  ESCORT_SCREEN: 'escort_screen',
  SWARM_PACK: 'swarm_pack',
  PACK_PURSUIT: 'pack_pursuit',
  MINE_LAYER_WAKE: 'mine_layer_wake',
  SHIELD_BREAKER: 'shield_breaker',
  DETONATOR_RUN: 'detonator_run',
});

// Both modes promise at least 0.6 seconds of warning at 60 fixed ticks per second.
export const DOCTRINE_TELEGRAPH_TICKS = 36;
export const SWARM_TELL_FLOOR_TICKS = DOCTRINE_TELEGRAPH_TICKS;
export const MIN_AI_RESPONSE_WINDOW_S = 1;
export function doctrineTellTicks() {
  return DOCTRINE_TELEGRAPH_TICKS;
}

const IDS = new Set(Object.values(CombatDoctrineId));
export function normalizeCombatDoctrineId(value, fallback = null) {
  const id = String(value || '');
  if (IDS.has(id)) return id;
  return fallback && IDS.has(String(fallback)) ? String(fallback) : null;
}

export const STALKER_REJOIN_RANGE_WU = 580;
const { INTERCEPT, ORBIT, FORMATION, RETREAT, HOLD, APPROACH_SOCKET } = ManeuverKind;
const BURST = 'action_burst';

// Every default is intentional, including the quiet between named beats.
// free flies the authored waypoint instead of pursuing the current target.
function move(kind, range, { action = null, lock = false, straight = false, free = false, face = false } = {}) {
  return Object.freeze({ kind, range, action, lock, straight, free, face });
}
function phases(fallback, rows) {
  return Object.freeze({ __proto__: null, fallback, ...rows });
}
function flyby(range, commitRange) {
  return phases(move(INTERCEPT, range), {
    ingress: move(INTERCEPT, range, { lock: true, straight: true }),
    strike: move(INTERCEPT, range, { action: BURST }),
    commit: move(INTERCEPT, commitRange, { action: BURST }),
    extend: move(INTERCEPT, 240, { free: true }),
    breakaway: move(INTERCEPT, 240, { free: true }),
    reform: move(FORMATION, range, { lock: true, straight: true, free: true }),
    assignedReform: move(INTERCEPT, range, { straight: true }),
  });
}
const ranged = phases(move(HOLD, 240, { face: true }), {
  retreat: move(RETREAT, 240),
  outer_standoff: move(ORBIT, 240, { face: true }),
  reset: move(ORBIT, 240, { face: true }),
  relocate: move(ORBIT, STALKER_REJOIN_RANGE_WU),
  fire_window: move(HOLD, 240, { face: true, action: BURST }),
});
// Range for capital ships and orbiting packs belongs to the stage and
// formation slot respectively. They are the only dynamic range bands.
const capital = phases(move(ORBIT, null, { face: true, lock: true }), {
  broadside_fire: move(ORBIT, null, { face: true, lock: true, action: BURST }),
});
const D = CombatDoctrineId;
export const AI_PHASE_TABLE = Object.freeze({
  __proto__: null,
  [D.INTERCEPTOR_FLYBY]: flyby(150, 150),
  [D.BRAWLER_COMMIT]: flyby(190, 140),
  [D.RANGED_DISENGAGER]: ranged,
  [D.RANGED_STALKER]: ranged,
  [D.CAPITAL_BROADSIDE]: capital,
  [D.CAPITAL_BROADSIDE_ALA]: capital,
  [D.CAPITAL_BROADSIDE_TOLLMAN]: capital,
  [D.SCISSORWAKE]: phases(move(INTERCEPT, 160, { straight: true }), {
    flank: move(INTERCEPT, 60, { straight: true }),
    spool_cue: move(HOLD, 160, { straight: true, free: true }),
    attach_window: move(INTERCEPT, 0, { straight: true, free: true }),
    escape: move(RETREAT, 160, { straight: true, free: true }),
    reform: move(FORMATION, 160, { straight: true, free: true }),
  }),
  [D.TETHER_CONTROL_RAIDER]: phases(move(APPROACH_SOCKET, 90), {
    flank: move(INTERCEPT, 190),
    escape: move(RETREAT, 90, { free: true }),
    reform: move(FORMATION, 90, { lock: true, free: true }),
    attach_window: move(APPROACH_SOCKET, 90, { action: 'action_attach' }),
    control: move(APPROACH_SOCKET, 90, { action: 'action_reel' }),
  }),
  [D.FIELD_ANCHOR_CONTROLLER]: phases(move(INTERCEPT, 340, { straight: true, face: true }), {
    approach: move(INTERCEPT, 340, { straight: true, face: true, lock: true }),
    recover: move(RETREAT, 320, { straight: true, free: true, face: true }),
    retreat: move(RETREAT, 320, { straight: true, free: true, face: true }),
    reform: move(FORMATION, 320, { straight: true, free: true, face: true, lock: true }),
    field_spool: move(HOLD, 220, { straight: true, face: true, lock: true }),
    anchor_hold: move(HOLD, 220, { straight: true, face: true, lock: true, action: BURST }),
  }),
  [D.PACK_PURSUIT]: phases(move(INTERCEPT, null, { face: true }), {
    retreat: move(RETREAT, null, { free: true }),
    press: move(ORBIT, null, { face: true, action: BURST }),
  }),
  [D.SWARM_PACK]: phases(move(INTERCEPT, 120), {
    ingress: move(INTERCEPT, 120, { lock: true, straight: true }),
    engine_flare: move(INTERCEPT, 120, { face: true }),
    strike: move(ORBIT, 120, { face: true, action: BURST }),
    extend: move(INTERCEPT, 240, { free: true }),
    reform: move(FORMATION, 120, { lock: true, straight: true, free: true }),
  }),
  [D.MINE_LAYER_WAKE]: phases(move(INTERCEPT, 300), {
    disengage: move(RETREAT, 320, { free: true }),
    reform: move(FORMATION, 320, { free: true, lock: true }),
    wake_cue: move(HOLD, 300, { face: true }),
    mine_drop: move(INTERCEPT, 340, { action: 'action_drop_bomb' }),
  }),
  [D.SHIELD_BREAKER]: phases(move(FORMATION, 300, { free: true }), {
    close: move(INTERCEPT, 220),
    lance_cue: move(INTERCEPT, 200, { face: true }),
    lance: move(ORBIT, 180, { face: true, action: BURST }),
    peel: move(INTERCEPT, 300, { free: true }),
    reform: move(FORMATION, 300, { free: true, lock: true }),
  }),
  [D.ESCORT_SCREEN]: phases(move(HOLD, 120, { lock: true, face: true }), {
    shield_dart: move(ORBIT, 150, { face: true, action: BURST }),
    regroup: move(FORMATION, 320, { free: true, lock: true, face: true }),
    screen_approach: move(INTERCEPT, 120, { lock: true, face: true }),
    screen_hold: move(HOLD, 120, { lock: true, face: true, action: BURST }),
  }),
  [D.DETONATOR_RUN]: phases(move(INTERCEPT, 170, { straight: true }), {
    ingress: move(INTERCEPT, 170, { straight: true, lock: true }),
    fuse_cue: move(INTERCEPT, 80, { straight: true, face: true }),
    commit: move(INTERCEPT, 24, { straight: true, face: true }),
    breakaway: move(INTERCEPT, 240, { straight: true, free: true }),
    reform: move(FORMATION, 300, { straight: true, free: true, lock: true }),
    assignedReform: move(INTERCEPT, 300, { straight: true }),
  }),
});
