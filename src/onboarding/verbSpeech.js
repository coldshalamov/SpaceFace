// Verb shelf (FB-002 / FB-116 / FB-118). Each verb here is spoken exactly once, in the
// player's actual device vocabulary, at the moment it would help — never after the press that
// already found it. The scoop, jettison and beacon are taught elsewhere: the planet's working
// band names the scoop key, a full hold names jettison, and the wheel and Help list the beacon.
//
// The five-verb spine (boost/stroke/well/repulsor/cone) is the staged MISSING_THREE rail —
// this table is its sibling for the verbs that have no authored beat: they are taught by a
// contextual moment instead of a sequence slot. Triggers, order-independence, and the
// once-per-profile stamp mirror the firstUse-line contract: systems/onboarding.js owns the
// moments, src/ui/hudAttention.js owns the copy, and state.player.hints owns "once".
//
// Pure data + resolvers. No DOM, no Three.js, no wall clock — device and bindings are read
// from the live state/binding maps so a rebind re-speaks nothing yet is never stale.

import { linePlayerMassT, lineRelationWord } from '../core/flight/lineRelation.js';
import { binding, formatBindingCode, resolveActionLabel } from '../data/inputBindingLabels.js';
import { CONTEXT_WHEEL_VERBS } from '../data/inputContexts.js';
import {
  GAMEPAD_VERB_ALIASES,
  gamepadButtonLabels,
  resolveGamepadBindings,
} from '../systems/gamepad.js';
import { getPromptDevice } from '../ui/bindings.js';

/**
 * The remaining untaught bound verbs and the moment that speaks each.
 *
 *   key        — the player.hints stamp + FIRST_USE-style id ('shelf:<key>').
 *   action     — the input action whose live binding the line names.
 *   trigger    — the contextual moment (systems/onboarding.js maps each to a check):
 *                  longStraight  speed above the governed combat cap for ~3 s, no hostile near
 *                  hostileCharge a hostile inside 300 WU while an impulse charge is racked
 *                  moduleFit     first module:equipped on the player ship
 *                  cloakFit      first module:equipped that grants a cloak (cloakBaseRadius)
 */
export const SHELF_VERBS = Object.freeze([
  Object.freeze({ key: 'travelBurn', action: 'travelBurn', trigger: 'longStraight' }),
  Object.freeze({ key: 'chargeThrow', action: 'chargeThrow', trigger: 'hostileCharge' }),
  Object.freeze({ key: 'cloak', action: 'cloak', trigger: 'cloakFit' }),
]);

export const SHELF_VERB_KEYS = Object.freeze(SHELF_VERBS.map((v) => v.key));

/** The once-per-profile stamp: state.player.hints['shelf:<key>']. */
export function shelfHintKey(key) {
  return `shelf:${key}`;
}

// ── Trigger tuning ────────────────────────────────────────────────────────────
// "First long straight": the hull is genuinely faster than its drive's governed combat cap —
// sling, shove or burn speed the flight model refuses to eat — sustained ~3 s with nobody
// hunting the player. The no-hostile radius is generous so a whisper of a contact does not
// spend the lesson mid-fight.
export const SHELF_LONG_STRAIGHT_S = 3;
export const SHELF_LONG_STRAIGHT_MARGIN = 1.02; // > 2% over the governed cap — noise-proof
export const SHELF_NO_HOSTILE_WU = 1200;
// "First hostile inside 300 WU with a charge racked" — verbatim from FB-116.
export const SHELF_CHARGE_HOSTILE_WU = 300;

function speedOf(entity) {
  const vel = entity && entity.vel;
  return vel ? Math.hypot(Number(vel.x) || 0, Number(vel.z) || 0) : 0;
}

/** The drive's governed combat speed — the cap the flight model spends. */
export function governedCombatSpeed(state) {
  const player = state && state.entities && state.entities.get && state.entities.get(state.playerId);
  const derived = player && player.data && player.data.derived;
  if (derived && derived.pilotSpeed > 0) return derived.pilotSpeed;
  const propulsion = derived && derived.propulsion;
  const speed = propulsion && Number.isFinite(propulsion.combatSpeed) && propulsion.combatSpeed > 0
    ? propulsion.combatSpeed
    : (propulsion && Number.isFinite(propulsion.maxSpeed) ? propulsion.maxSpeed
      : (derived && Number.isFinite(derived.maxSpeed) ? derived.maxSpeed : 0));
  return speed > 0 ? speed : 0;
}

/**
 * True while the hull holds above-cap speed for the long-straight lesson. The caller accumulates
 * ~3 s of consecutive true readings. `isHostile` is the shared hostility read (systems/scanner.js)
 * injected so this module stays a pure check.
 */
export function shelfLongStraightActive(state, isHostile) {
  if (!state || state.mode !== 'flight') return false;
  const player = state.entities && state.entities.get && state.entities.get(state.playerId);
  if (!player || player.alive === false || !player.pos) return false;
  // An already-engaged drive has nothing to teach.
  const drive = state.input && state.input.travelDrive;
  if (drive && drive.state === 'engaged') return false;
  const cap = governedCombatSpeed(state);
  if (!(cap > 0) || speedOf(player) <= cap * SHELF_LONG_STRAIGHT_MARGIN) return false;
  const reach = SHELF_NO_HOSTILE_WU;
  for (const e of state.entityList || []) {
    if (!e || e.alive === false || !e.pos || e.id === player.id) continue;
    if (!isHostile(e)) continue;
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    if (dx * dx + dz * dz <= reach * reach) return false;
  }
  return true;
}

/** True when a hostile sits inside the charge-lesson radius while a charge is actually racked. */
export function shelfHostileChargeReady(state, isHostile) {
  if (!state || state.mode !== 'flight') return false;
  const player = state.entities && state.entities.get && state.entities.get(state.playerId);
  if (!player || player.alive === false || !player.pos) return false;
  const charges = state.player && state.player.cargo && state.player.cargo.items
    ? Number(state.player.cargo.items.cmdty_impulse_charge) || 0 : 0;
  if (charges <= 0) return false;
  const runtime = player.data && player.data.impulseCharges;
  if (runtime && Number(runtime.throwCdT) > 0) return false; // arming, not racked
  const reach = SHELF_CHARGE_HOSTILE_WU;
  for (const e of state.entityList || []) {
    if (!e || e.alive === false || !e.pos || e.id === player.id) continue;
    if (!isHostile(e)) continue;
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    if (dx * dx + dz * dz <= reach * reach) return true;
  }
  return false;
}

/**
 * The verb's live binding in the player's own device vocabulary.
 *   kbm     → resolveActionLabel (the one live-bound label; a rebind re-labels it). A verb that
 *             lives only on the held context wheel names the wheel key and its slice —
 *             "Q (Counter)" — and a contextWheel rebind moves it. A direct key always wins.
 *   gamepad → gamepadButtonLabels over the resolved (possibly remapped) pad map, with
 *             GAMEPAD_VERB_ALIASES so keyboard-verb names reach their pad route
 *             (tether→massline, reel→lineControl). A wheel-only verb names the held wheel button
 *             and its slice ("D-Pad Down (Jettison)"); a direct pad seat still wins. A verb with
 *             no pad route falls back to the keyboard label unless the caller supplies a
 *             device-specific gesture.
 *   touch   → '' — the overlay only ships fire/mine/boost buttons; naming a key a
 *             touch player cannot press is the same lie as naming a dead binding.
 * `wheelRoute: false` asks for a direct seat only, for a caller that phrases the wheel itself.
 */
export function verbBindingLabel(state, action, device, { keyboardFallback = true, wheelRoute = true } = {}) {
  const dev = device || state?.input?.promptDevice || getPromptDevice();
  if (dev === 'touch') return '';
  const slice = wheelRoute ? CONTEXT_WHEEL_VERBS[action] : undefined;
  if (dev === 'gamepad') {
    const padAction = GAMEPAD_VERB_ALIASES[action] || action;
    const map = resolveGamepadBindings(state && state.settings);
    const glyphSet = gamepadGlyphSetFor(state);
    const labels = gamepadButtonLabels(padAction, map, { glyphSet });
    if (labels.length && labels[0]) return labels[0];
    if (slice) {
      const wheel = gamepadButtonLabels('contextWheel', map, { glyphSet });
      if (wheel.length && wheel[0]) return `${wheel[0]} (${slice})`;
    }
    if (!keyboardFallback) return '';
  }
  const key = resolveActionLabel(state, action);
  if (key) return key;
  if (!slice) return '';
  const wheel = resolveActionLabel(state, 'contextWheel');
  return wheel ? `${wheel} (${slice})` : '';
}

/**
 * The Line's taught key is the live keyboard key or the active pad glyph. Touch callers
 * supply the name of the relevant gesture or button.
 */
export function taughtLatchKey(state, device) {
  return verbBindingLabel(state, 'tether', device, { keyboardFallback: false });
}

// The aim tag and the first lesson describe the same weight relationship.
// A second tap always works, including before the pilot has started moving.
export function firstSwingLine(state, chase) {
  const tether = state?.player?.tether;
  const body = tether?.active && state.entities?.get(tether.targetId);
  const device = state?.input?.promptDevice || getPromptDevice();
  const key = taughtLatchKey(state, device);
  const release = key ? `[${key}] again — let go.` : 'Rope again — let go.';
  if (!body || body.alive === false) return release;
  const relation = lineRelationWord(body, linePlayerMassT(state));
  if (!relation) return release;
  const action = chase ? 'boost' : 'forward';
  const control = device === 'gamepad' || device === 'touch'
    ? verbBindingLabel(state, action, device, { keyboardFallback: false })
    : formatBindingCode(binding(state, action)[0] || '');
  const drive = control ? `[${control}]` : chase ? 'boost' : 'thrust';
  const move = relation === 'ANCHOR' ? 'swing around it' : relation === 'TOW' ? 'swing it' : 'swing together';
  return `Hold ${drive} and turn to ${move}. ${key ? `[${key}]` : 'Rope'} lets go.`;
}

/** settings.controls.gamepad.glyphSet — 'xb' | 'ds' | 'fh'; 'xb' when unset. */
export function gamepadGlyphSetFor(state) {
  const set = state && state.settings && state.settings.controls
    && state.settings.controls.gamepad && state.settings.controls.gamepad.glyphSet;
  return (set === 'ds' || set === 'fh') ? set : 'xb';
}
