// src/systems/powerVerbs.js — the five powers (owner 2026-10-22).
//
// Eight overlapping verbs used to sit on the number row: Charge, Blast, Seed, Well, Repel, Cone,
// Skim and Bomb. The owner merged them into five, one job each
// (design/expansion/05_ASSET_ROSTER.md §7.2):
//
//   PULL   (1) drop a gravity well at the aim point. It grips the locked target 3x as hard.
//   SHOVE  (2) pulse the repulsor without spending any armed devices.
//   PIN    (3) fire the anchor Mass Seed. It locks where it lands, ready for the Line.
//   BOMB   (4) throw the selected payload. Press again to fire the armed field (R17).
//   RIG    (5) toggle the Plow (the clearing cone) — always; R17 removed the planet-band scoop flip.
//
// The old names did not go away. They are still the INTERNAL action flags every owner consumes
// (fields, massSeed, bombs, impulseCharges, planetRuntime), so those systems and their tests are
// unchanged. input.js turns each power press into those flags. The old names also stay valid as
// lookup aliases, so a surface asking "which key fires deployWell" reads the Pull key, and a saved
// custom binding stored under an old name still drives its power.
//
// Owners publish the result once, after the simulation accepts or refuses the action.

import { MASSLINE_COMBOS } from '../data/impulseCharges.js';
import { wallBoxOf, wallGap } from '../combat/coverBreak.js';
import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { pilotHas } from '../data/pilotTree.js';
import { createHitFactPipeline, defineAbilityModifier } from '../data/runModifiers.js';
// OVH-01c2: re-exported so the power owners (fields, impulseCharges) read the pilot record through this seam.
export { pilotHas };

// The binding shape (which power owns a key, legacy saved-name resolution) lives in the data
// leaf so presentation can read it without evaluating the simulation; re-exported here so every
// power owner and test keeps its import.
export {
  POWER_VERBS, POWER_VERB_ALIASES, POWER_LEGACY_ACTIONS, powerVerbFor, savedCodesForPower,
} from '../data/powerVerbBindings.js';
import { POWER_VERBS, powerVerbFor } from '../data/powerVerbBindings.js';

/**
 * Aim placement can be previewed before release. A reaction pulse must answer the press, and a
 * persistent tool must toggle without a sustained grip; neither belongs to the aiming setting.
 * Input and held-key presentation share this policy so a working tool cannot look like a preview.
 */
/**
 * The five powers in one authored table: rail order, firing interaction and preview tint.
 * Every reader (release policy, preview, input presentation, ability pipeline) asks this table
 * instead of keeping its own parallel lookup; legacy action names resolve to the same row.
 */
const POWER_ABILITY_META = Object.freeze({
  pull: Object.freeze({ interaction: 'aimed', tint: 'amber' }),
  shove: Object.freeze({ interaction: 'pulse', tint: 'red' }),
  pin: Object.freeze({ interaction: 'aimed', tint: 'blue' }),
  bomb: Object.freeze({ interaction: 'aimed', tint: 'orange' }),
  rig: Object.freeze({ interaction: 'toggle', tint: 'white' }),
});
export const POWER_ABILITIES = Object.freeze(POWER_VERBS.map((id, index) => Object.freeze({
  id,
  kind: 'power',
  order: index + 1,
  interaction: POWER_ABILITY_META[id].interaction,
  tint: POWER_ABILITY_META[id].tint,
})));
export const POWER_TINTS = Object.freeze(Object.fromEntries(
  POWER_ABILITIES.map((ability) => [ability.id, ability.tint]),
));
export function powerAbilityFor(power) {
  const id = powerVerbFor(power);
  for (const ability of POWER_ABILITIES) if (ability.id === id) return ability;
  return null;
}

// One transient pipeline per simulation state, shared by every ability/modifier owner. It owns
// no saved state: only the pending hit facts and the once-per-fact ledger.
const HIT_FACT_PIPELINES = new WeakMap();
export function hitFactPipeline(state) {
  if (!state || typeof state !== 'object') return createHitFactPipeline();
  let pipeline = HIT_FACT_PIPELINES.get(state);
  if (!pipeline) {
    pipeline = createHitFactPipeline();
    HIT_FACT_PIPELINES.set(state, pipeline);
  }
  return pipeline;
}

/**
 * Every power acts on press, at the cursor (director ruling 2026-11-20: one input rule for all
 * five). Settings → Gameplay → "Aim first" (`powerFire: 'aim'`) is the opt-in: Pull, Pin and Bomb
 * then preview while held and act on release. Profiles saved before the ruling stored the old
 * default 'hold'; it reads as press, because that was never a choice the player made.
 */
export function powersFireOnPress(state) {
  return !(state && state.settings && state.settings.gameplay && state.settings.gameplay.powerFire === 'aim');
}

/** Only aimed powers create a release-to-use grip, including their saved legacy action names. */
export function powerUsesReleasePreview(state, power) {
  return powerAbilityFor(power)?.interaction === 'aimed' && !powersFireOnPress(state);
}

// The held-key preview's read seam (row 493): which power the pilot is gripping right now, keyed
// by the simulation state it belongs to. input.js writes it; the preview reads it. Presentation
// only — never on `state`, so it cannot enter a save, a replay or a determinism hash. The Deep
// Cast depth does NOT read this grip: the sim reads the hold measured in the recorded input
// command (see pilotPowerDepthScale below), so the worker lane and replays agree with live play.
const heldPowers = new WeakMap();
export function setHeldPower(state, power) {
  if (!state || typeof state !== 'object') return;
  if (!POWER_VERBS.includes(power)) heldPowers.delete(state);
  else if (heldPowers.get(state)?.power !== power) heldPowers.set(state, { power, tick: state.tick });
}
export function powerGrip(state) {
  return heldPowers.get(state) ?? null;
}
export function heldPower(state) {
  return powerGrip(state)?.power ?? null;
}

// Only the preview reads the open grip. The actual release always takes its
// duration from the recorded command, even during catch-up or replay.
export function previewPowerDepthScale(state, power) {
  const grip = powerGrip(state) ?? state.fields?.powerGrip;
  if (grip?.power !== power || !pilotHas(state, 'conjurer_deep_cast')) return 1;
  return depthForTicks(Math.max(0, state.tick - grip.tick) || 0);
}


// Only the casting tick shares this sink with the battle step's Brood contacts.
// Lives outside the entity table must never be resolved as ship ids.
export const broodPowerPass = new WeakMap();

// Snapshot the life at contact. Never resolve an id again after damage or a worker round trip.
export function powerContact(body, dx = 0, dz = 0, effect = 'impulse') {
  const contact = { targetId: body.id, targetGeneration: body.occupantGeneration ?? null,
    x: body.pos.x, z: body.pos.z, dx, dz, effect };
  if (Number.isFinite(body.pos.y)) contact.y = body.pos.y;
  return contact;
}

// Keep the same lock and nearest neighbours visible before and after release.
export function visiblePowerTargets(rows, center, selected) {
  const id = row => row.targetId ?? row.id;
  const picked = row => selected && id(row) === selected.id
    && row.targetGeneration === (selected.occupantGeneration ?? null) ? 1 : 0;
  const distance = row => (row.x - center.x) ** 2 + (row.z - center.z) ** 2;
  rows.sort((a, b) => {
    const order = picked(b) - picked(a) || distance(a) - distance(b);
    if (order) return order;
    const x = id(a), y = id(b);
    if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
    return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
  });
  if (rows.length > 24) rows.length = 24;
  return rows;
}

const POWER_OUTCOME_DEFINITIONS = Object.freeze(POWER_ABILITIES.map((ability) => defineAbilityModifier({
  id: ability.id,
  kind: 'power',
  order: ability.order,
  stackKey: ability.id,
  maxStacks: 1,
  kinds: ['power'],
  when: (fact) => fact.power === ability.id,
  apply: (fact, ctx) => {
    ctx.publishOutcome();
    return `${fact.power}:${fact.effect}`;
  },
})));

// A press can move a crowd. One ordered receipt carries a bounded set of silhouettes,
// prioritising the chosen life. Domain events still own deploy sounds and sustained effects.
export function powerOutcome(bus, state, power, result, { contacts = [], target = null,
  pos = null, readyAt = null, selected = null } = {}) {
  const center = pos ?? state.entities?.get(state.playerId)?.pos ?? contacts[0];
  const count = contacts.length;
  const shown = visiblePowerTargets(contacts, center, selected);
  const focus = result === 'immune' && target ? powerContact(target) : shown[0] ?? (target && powerContact(target));
  const point = focus ?? center;
  const accepted = !['cooldown', 'immune', 'miss', 'empty', 'full', 'busy'].includes(result);
  const payload = {
    tick: state.tick, ownerId: state.playerId, power, result, accepted, readyAt,
    targetId: focus?.targetId ?? null, targetGeneration: focus?.targetGeneration ?? null,
    pos: point ? { x: point.x, z: point.z } : null, count, contacts: shown,
  };
  // A free Pin names its destination while the live bolt is still in flight.
  // Copy the chosen point's own elevation, including zero, before publication.
  if (point && Number.isFinite(point.y)) payload.pos.y = point.y;
  // The same outcome fact applies once through the ability/modifier pipeline: a duplicate
  // notification cannot stroke the same receipt or deny cue twice, and a new run clears it.
  const powerId = powerVerbFor(power) || power;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  const fact = {
    kind: 'power', tick, actorId: state.playerId, sourceId: powerId,
    targetId: payload.targetId, targetGeneration: payload.targetGeneration,
    x: payload.pos?.x, z: payload.pos?.z, effect: result, power: powerId,
    key: `power:${powerId}:${tick}:${result}:${payload.targetId ?? '-'}:${payload.targetGeneration ?? '-'}:${count}:${payload.pos?.x ?? '-'}:${payload.pos?.z ?? '-'}`,
  };
  hitFactPipeline(state).apply(fact, POWER_OUTCOME_DEFINITIONS, {
    publishOutcome() {
      bus.emit('presentation:powerOutcome', payload);
      if (!accepted && result !== 'miss' && result !== 'busy') bus.emit('audio:cue', { id: 'ui_deny' });
    },
  });
}

// Contact only. A wreck or crate can take a plate while on the player's line.
export function chargeHostEligible(state, host, ownerId, age) {
  if (!host?.pos || host.alive === false || host.flags?.docked || host.physicsBody === false
    || (host.id === ownerId && age < 0.35)) return false;
  const line = state.player?.tether;
  return host.type === 'ship' || host.type === 'drone' || host.type === 'asteroid'
    || ((host.type === 'wreck' || host.type === 'prop') && isDynamicPhysicsBodyEntity(host))
    || !!wallBoxOf(host)
    || !!(line?.active && line.targetId != null && host.id === line.targetId);
}

/** Clear distance from a Bomb's centre to the host's skin. A wall is measured to its face. */
export function chargeHostGap(host, x, z, y = 0) {
  const box = wallBoxOf(host);
  if (box) return wallGap(host, box, x, z);
  const dx = x - host.pos.x, dz = z - host.pos.z, dy = y - (host.pos.y || 0);
  return (dy ? Math.hypot(dx, dy, dz) : Math.hypot(dx, dz)) - (host.radius || 6);
}

export function chargeCombo(d, ownerId, state) {
  if (ownerId !== state.playerId) return null;
  const tether = state.player?.tether;
  if (tether?.active && tether.targetId != null && d.hostId === tether.targetId) {
    return { combo: 'anchorKick', anchorId: tether.targetId, def: MASSLINE_COMBOS.anchorKick };
  }
  const telemetry = state.player?.masslineTelemetry;
  if (telemetry?.active && Math.abs(telemetry.tangentialSpeed) >= MASSLINE_COMBOS.slingBomb.minTangentialSpeed) {
    return { combo: 'slingBomb', anchorId: null, def: MASSLINE_COMBOS.slingBomb };
  }
  return null;
}

// The owner's aft plate measures surface distance. All other loads use centre distance.
// Anchor Kick channels the share of the blast along the line before the physics budget.
export function chargeLoad(ent, pos, player, { radius, impulse, impulseMult, combo,
  ownerId, aftDrop, propulsionImpulseMult, spatial = true }) {
  const dx = ent.pos.x - pos.x, dz = ent.pos.z - pos.z;
  const dist = Math.hypot(dx, dz);
  // Only the plate has altitude. The shove solver and room walls are planar.
  const dy = spatial ? (ent.pos.y || 0) - (pos.y || 0) : 0;
  const reach = dy && !wallBoxOf(ent) ? Math.hypot(dist, dy) : dist;
  const propulsionOwner = !!(aftDrop && ent.id === ownerId);
  const distance = propulsionOwner ? Math.max(0, reach - (ent.radius || 0)) : reach;
  const falloff = radius > 0 ? Math.max(0, 1 - distance / radius) : 0;
  if (!(falloff > 0)) return null;
  let dirX = dist > 1e-4 ? dx / dist : 0, dirZ = dist > 1e-4 ? dz / dist : 1;
  let magnitude = impulse * falloff * impulseMult;
  if (propulsionOwner) magnitude *= Math.max(1, Number(propulsionImpulseMult) || 1);
  if (combo?.combo === 'anchorKick' && ent.id === combo.anchorId && player?.pos) {
    const lx = ent.pos.x - player.pos.x, lz = ent.pos.z - player.pos.z;
    const len = Math.hypot(lx, lz);
    if (len > 1e-4) {
      dirX = lx / len; dirZ = lz / len;
      magnitude = impulse * falloff * combo.def.impulseMult;
    }
  }
  return { dirX, dirZ, magnitude, falloff, propulsionOwner };
}

/** Impulse charges the player carries (cargo owns the count). */
export function playerImpulseCharges(state) {
  const items = state && state.player && state.player.cargo && state.player.cargo.items;
  const n = Number(items && items.cmdty_impulse_charge);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Does a Bomb press throw the sticky charge instead of dropping a drift bomb? The charge is the
 * default ordnance whenever one is aboard — the plate, the trap and every "throw a charge" lesson
 * name this key — and the ordnance cycle turns to a drift bomb explicitly (`bombChosen`, written
 * by the bombs system; this only reads it). A chosen bomb with nothing loaded falls back to the
 * charge, so the key is never dry while a charge is aboard.
 */
export function bombUsesCharge(state) {
  if (playerImpulseCharges(state) <= 0) return false;
  const bay = state && state.bombs;
  if (!bay || typeof bay !== 'object') return true;
  return !(bay.bombChosen === true && bay.selectedId != null);
}

/**
 * Which rig a press of 5 toggles: the Plow, always (R17, 2026-11-20). It used to flip silently to
 * the skim scoop inside a planet band, so the same key did two unlabelled things. The scoop keeps
 * its owner (planetRuntime) but no longer rides this key. Kept as a function so every reader
 * (rail, preview, words) asks one place.
 */
export function resolveRigTarget() {
  return 'cone';
}

// ── OVH-01c2 — the Conjurer's Pilot Tree reads (06 §2.2) ────────────────────────────────────
// One pure seam for every number the tree bends in the five power owners. Each helper reads only
// the run's pilot record through pilotHas (never state.run.pilot directly) and returns the
// identity value without it, so a run with no pilot record is byte-identical. The pilot record is
// the player's own — NPCs never carry one, so no site needs a second owner check beyond the ones
// that already separate player deploys from NPC ones.

/** conjurer_quick_cast — each power's recovery time × 0.75. conjurer_shove_wave —
 * Shove's own recharge comes back a further quarter faster (the bend's width lives in the field). */
export function pilotPowerCooldownScale(state, power) {
  let scale = pilotHas(state, 'conjurer_quick_cast') ? 0.75 : 1;
  if (power === 'shove' && pilotHas(state, 'conjurer_shove_wave')) scale *= 0.75;
  if (state.run?.ruleset === 'swarm') {
    if (power === 'pin' && pilotHas(state, 'conjurer_pin_rank')) scale *= 0.75;
    if ((power === 'bomb' || power === 'charge') && pilotHas(state, 'conjurer_bomb_rank')) scale *= 0.75;
  }
  return scale;
}

/** conjurer_wide_bore — each power's radius or range × 1.4. */
export function pilotPowerReachScale(state) {
  return pilotHas(state, 'conjurer_wide_bore') ? 1.4 : 1;
}

/** conjurer_echo — the second fire lands this much sim time later (06 §2.2 "half a second"). */
export const PILOT_ECHO_DELAY_S = 0.5;
/** conjurer_echo — the second fire's strength fraction. */
export const PILOT_ECHO_STRENGTH = 0.5;

// conjurer_deep_cast — hold a power key before release to deepen it: strength ×1 at 0.4 s of
// hold rising to ×1.5 at 1.2 s. A tap (or a press-mode fire, which never opens a grip) is ×1.
// The hold is measured by the input layer and carried IN THE RECORDED COMMAND (integer sim
// ticks beside the one-shot action it deepens), so the worker lane, replays and the live sim
// all read the same depth. The fields exist on the deploy tick only; any other tick is ×1.
export const POWER_DEPTH_HOLD_MIN_S = 0.4;
export const POWER_DEPTH_HOLD_MAX_S = 1.2;
export const POWER_DEPTH_MAX_MULT = 1.5;
const SIM_TICKS_PER_S = 60;
const POWER_DEPTH_HOLD_TICKS = Object.freeze({
  pull: Object.freeze(['deployWellHoldTicks']),
  shove: Object.freeze(['deployRepulsorHoldTicks']),
  pin: Object.freeze(['deployMassSeedHoldTicks']),
  bomb: Object.freeze(['chargeThrowHoldTicks', 'dropBombHoldTicks']),
});
export function pilotPowerDepthScale(state, power) {
  if (!power || !pilotHas(state, 'conjurer_deep_cast')) return 1;
  const fields = POWER_DEPTH_HOLD_TICKS[powerVerbFor(power)];
  if (!fields) return 1;
  const actions = state && state.input && state.input.actions;
  if (!actions) return 1;
  let holdTicks = 0;
  for (let i = 0; i < fields.length; i++) {
    const value = Number(actions[fields[i]]);
    if (Number.isFinite(value) && value > holdTicks) holdTicks = value;
  }
  return depthForTicks(holdTicks);
}

function depthForTicks(holdTicks) {
  const minTicks = POWER_DEPTH_HOLD_MIN_S * SIM_TICKS_PER_S;
  const spanTicks = (POWER_DEPTH_HOLD_MAX_S - POWER_DEPTH_HOLD_MIN_S) * SIM_TICKS_PER_S;
  if (holdTicks <= minTicks) return 1;
  const t = Math.min(1, (holdTicks - minTicks) / spanTicks);
  return 1 + (POWER_DEPTH_MAX_MULT - 1) * t;
}
