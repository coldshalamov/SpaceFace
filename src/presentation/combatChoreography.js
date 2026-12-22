// Pure data + helpers for doctrine-specific combat presentation choreography.
// Headless / deterministic: no DOM, Three, wall clock, or random sampling.

export const COMBAT_CHOREOGRAPHY_VERSION = 1;

export const COMBAT_CHOREOGRAPHY_PHASES = Object.freeze([
  'setup',
  'telegraph',
  'action',
  'aftermath',
]);

export const DOCTRINE_IDS = Object.freeze([
  'interceptor_flyby',
  'brawler_commit',
  'tether_control_raider',
  'ranged_disengager',
  'escort_screen',
  'detonator_run',
]);

export const DAMAGE_LAYERS = Object.freeze(['shield', 'armor', 'hull']);

// CW-TELLS: every attack telegraph lasts at least 0.6 s (design/overhaul/03_COMBAT.md §9, doc
// 19). The doctrine clock keeps the same floor (DOCTRINE_TELEGRAPH_TICKS = 36 in
// src/ai/combatDoctrine.js); this module stays import-free by design, so the floor is declared
// here once and both owners are pinned to it by their own tests.
export const COMBAT_TELEGRAPH_FLOOR_TICKS = 36;

const DOCTRINE_GRAMMARS = Object.freeze({
  interceptor_flyby: grammar('interceptor_flyby', 'wedge', '#ffb35c', 'engine_flare', 'strike', 'extend'),
  // Heavy commit: distinct ring silhouette + orange pressure color (not flyby wedge).
  brawler_commit: grammar('brawler_commit', 'ring', '#ff6a2a', 'engine_flare', 'commit', 'breakaway'),
  tether_control_raider: grammar('tether_control_raider', 'arc', '#8d66ff', 'attach_spool', 'action_attach', 'control'),
  ranged_disengager: grammar('ranged_disengager', 'bracket', '#ff5c5c', 'weapon_charge', 'fire_window', 'reset'),
  // Warden screen: a line held between ward and threat; cold blue (guarding, not hunting).
  escort_screen: grammar('escort_screen', 'line', '#5cc8ff', 'engine_flare', 'screen_hold', 'regroup'),
  // Kamikaze run: a closing V wedge in fuse red — the "action" is the detonation itself, which
  // impulseCharges commits through combat:fire { doctrineId: 'detonator_run', actionId: 'commit' }
  // (detonator:detonated remains the blast receipt); commit is the terminal approach beat.
  detonator_run: grammar('detonator_run', 'wedge', '#ff5030', 'detonator_fuse', 'commit', 'breakaway'),
});

const BREAK_PHASES = Object.freeze({
  interceptor_flyby: new Set(['extend', 'breakaway']),
  brawler_commit: new Set(['breakaway']),
  tether_control_raider: new Set(['escape']),
  ranged_disengager: new Set(['reset', 'retreat']),
  escort_screen: new Set(['regroup']),
  detonator_run: new Set(['breakaway']),
});

const WITHDRAW_PHASES = Object.freeze({
  interceptor_flyby: new Set(['reform']),
  brawler_commit: new Set(['reform']),
  tether_control_raider: new Set(['reform']),
  ranged_disengager: new Set(['outer_standoff']),
  escort_screen: new Set(['screen_approach']),
  detonator_run: new Set(['reform']),
});

export function isLiveDoctrineId(id) {
  return typeof id === 'string' && Object.hasOwn(DOCTRINE_GRAMMARS, id);
}

export function grammarForDoctrine(id) {
  return DOCTRINE_GRAMMARS[id] || null;
}

export function doctrinePhaseStage(doctrineId, phase) {
  if (!isLiveDoctrineId(doctrineId) || typeof phase !== 'string') return null;
  if (BREAK_PHASES[doctrineId].has(phase)) return 'break';
  if (WITHDRAW_PHASES[doctrineId].has(phase)) return 'withdraw';
  return null;
}

// The doctrine phases that load an attack, and the ones that carry it out. src/ai/combatDoctrine.js
// owns the machine (WINDUP_PHASES / ATTACK_PHASES) and the pack rows in src/data/aiBehaviours.js
// add their own wind-up names; this module stays import-free, so a test pins the lists together.
export const TELL_WINDUP_PHASES = Object.freeze([
  'engine_flare', 'charge_cue', 'lance_cue', 'fuse_cue', 'wake_cue', 'spool_cue',
  'field_spool', 'screen_deploy', 'broadside_charge', 'prow_lamps', 'dish_glow',
]);
export const TELL_ATTACK_PHASES = Object.freeze([
  'strike', 'commit', 'fire_window', 'press', 'anchor_hold', 'broadside_fire',
  'screen_hold', 'shield_dart', 'lance', 'mine_drop', 'attach_window', 'control',
]);
const WINDUP_SET = new Set(TELL_WINDUP_PHASES);
const ATTACK_SET = new Set(TELL_ATTACK_PHASES);

/**
 * What a doctrine phase receipt means for a wind-up already on screen:
 *   'release' the weapon is live: the shot itself takes over from the warning
 *   'commit'  the attack is under way with the hull or tool as the weapon: lock the warning
 *   'cancel'  the pilot left the wind-up without attacking
 *   'hold'    nothing to do with this wind-up (another machine's cue, or the same beat again)
 */
export function attackTellTransition(tellPhase, receipt) {
  const phase = receipt?.phase;
  if (!WINDUP_SET.has(tellPhase) || typeof phase !== 'string' || phase === tellPhase) return 'hold';
  if (receipt.fireWindow === true) return 'release';
  if (ATTACK_SET.has(phase)) return 'commit';
  return 'cancel';
}

export function damageLayerHierarchy(payload = {}) {
  const layers = [];
  if (positive(payload.shieldDamage) || payload.shieldHit || payload.shieldAbsorbed || payload.brokeShield) layers.push('shield');
  if (positive(payload.armorDamage) || payload.armorHit) layers.push('armor');
  if (positive(payload.hullDamage) || payload.hullHit) layers.push('hull');
  return layers;
}

export function deepestDamageLayer(payload = {}) {
  const layers = damageLayerHierarchy(payload);
  return layers.length ? layers[layers.length - 1] : null;
}

export function validateCombatChoreography() {
  const issues = [];
  for (const doctrineId of DOCTRINE_IDS) {
    const item = grammarForDoctrine(doctrineId);
    if (!item || item.doctrineId !== doctrineId) issues.push(`${doctrineId}: missing grammar`);
    if (!item || item.phases.join('|') !== COMBAT_CHOREOGRAPHY_PHASES.join('|')) issues.push(`${doctrineId}: invalid phase order`);
    // CW-TELLS: the telegraph stage holds the design's 0.6 s floor (03_COMBAT §9), the same
    // beat the doctrine clock now keeps (DOCTRINE_TELEGRAPH_TICKS).
    if (!item || item.telegraphTicks < COMBAT_TELEGRAPH_FLOOR_TICKS) issues.push(`${doctrineId}: telegraph must last at least 36 ticks (0.6 s)`);
  }
  return { ok: issues.length === 0, issues };
}

function grammar(doctrineId, shape, color, telegraphKind, actionKind, aftermathKind) {
  return Object.freeze({
    doctrineId,
    phases: COMBAT_CHOREOGRAPHY_PHASES,
    shape,
    color,
    telegraphTicks: COMBAT_TELEGRAPH_FLOOR_TICKS,
    telegraphKind,
    actionKind,
    aftermathKind,
  });
}

function positive(value) {
  return Number.isFinite(value) && value > 0;
}
