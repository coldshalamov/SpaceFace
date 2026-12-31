// Shared capture and launch math for the pilot preview and the simulation.
import { fieldTouchesHeight } from '../core/fields/fieldKernel.js';
import { pilotFieldPlane } from '../core/fields/fieldReadModel.js';
import { finite } from '../core/math.js';
export { finite };
import { FIELD_DEFS } from '../data/fields.js';
import { isDynamicPhysicsBodyEntity, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { queryPhysicalBodies } from '../combat/physicalEffects.js';
import { pilotHas } from '../data/pilotTree.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { haulHolds } from '../combat/haulState.js';

const SHIP_TYPES = new Set(['ship', 'station', 'turret']);
const NEVER_TYPES = new Set(['projectile', 'pickup', 'massSeed', 'charge', 'bomb', 'mine', 'beacon', 'fx', 'planet', 'field_emitter']);

/** The mass the solver uses (the authored body spec), so an impulse buys the velocity we asked for. */
export function bodyMass(e) {
  const spec = resolvePhysicsBodySpec(e);
  return Math.max(0.1, finite(spec && spec.mass, finite(e.mass, 1)));
}

// Pilot Tree capstone conjurer_avalanche ("Landslide", progression lead 2026-11-20): the Plow
// holds twice as many bodies, takes bodies three times as heavy, scoops up enemy ships no heavier
// than the player, and fires the lot twice as fast. Every other read keeps the authored numbers.
export const LANDSLIDE_CAPACITY_MULT = 2;
export const LANDSLIDE_MASS_MULT = 3;
export const LANDSLIDE_LAUNCH_MULT = 2;
// juggernaut_dozer_blade — the wedge rides the bow on its own while the boost burn is on.
export function shouldAutoDozerPlow(state, player) {
  const boost = (state && state.player && state.player.boostActive) || (player && player.boost && player.boost.active);
  return !!(boost && pilotHas(state, 'juggernaut_dozer_blade'));
}

export function plowTuning(state, player = null) {
  const k = FIELD_DEFS.cone.plow;
  const out = { ...k };
  // The Plow bend pair (W4-4): Deep Scoop holds half again as much and tighter; High Sluice
  // fires half again as fast and heavier. Mutually exclusive through the bend group.
  if (pilotHas(state, 'conjurer_plow_scoop')) {
    out.capacity = out.capacity * 1.5;
    if (Number.isFinite(out.dropDistance)) out.dropDistance = out.dropDistance * 1.35;
  }
  if (pilotHas(state, 'conjurer_plow_sluice')) {
    out.launchSpeed = out.launchSpeed * 1.5;
    out.maxMass = out.maxMass * 1.5;
  }
  if (shouldAutoDozerPlow(state, player)) {
    out.launchSpeed = out.launchSpeed * 1.25;
  }
  if (!pilotHas(state, 'conjurer_avalanche')) return out;
  out.capacity = out.capacity * LANDSLIDE_CAPACITY_MULT;
  out.maxMass = out.maxMass * LANDSLIDE_MASS_MULT;
  out.launchSpeed = out.launchSpeed * LANDSLIDE_LAUNCH_MULT;
  out.takesEnemies = true;
  return out;
}

/** Landslide's extra catch: a hostile ship no heavier than the player. */
function landslideTakes(state, entity, player, k) {
  if (!k.takesEnemies || !entity || !player || entity.alive === false || !entity.pos) return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  if (entity.id === state.playerId) return false;
  if (entity.physicsBody === false || entity.flags?.docked || !isDynamicPhysicsBodyEntity(entity)) return false;
  if (!isHostileForAI(state, entity, player)) return false;
  return bodyMass(entity) <= bodyMass(player);
}

/** A body the Plow may take: loose physical mass, never a ship or a device. */
export function plowCapturable(entity, playerId) {
  if (!entity || entity.alive === false || !entity.pos || entity.id === playerId) return false;
  if (entity.physicsBody === false || entity.flags?.docked || SHIP_TYPES.has(entity.type) || NEVER_TYPES.has(entity.type)) return false;
  return isDynamicPhysicsBodyEntity(entity);
}

// A bare tow has no haul record. F may also have taken a stone after
// capture, so check custody again when the pocket holds or launches it.
export function plowBodyFree(state, body, player = null) {
  if (!fieldTouchesHeight(pilotFieldPlane(state, player), body.pos?.y, body.radius)) return false;
  const rope = state.player?.tether;
  return !(rope?.active && rope.targetId === body.id) && !haulHolds(state, body.id)
    && !body.data?.orbitHeld && !body.data?.craneHeld;
}

function toLocal(player, x, z) {
  const c = Math.cos(finite(player.rot));
  const s = Math.sin(finite(player.rot));
  const dx = x - player.pos.x;
  const dz = z - player.pos.z;
  return { f: dx * c + dz * s, l: -dx * s + dz * c };
}

// The inspection plan and the live scan use the same wedge, remaining slots and mass budget.
// Read-only queries never promote rocks or normalize a body on the live object.
export function plowPlan(state, player, radius, held = [], helpers = null, readOnly = true) {
  const def = FIELD_DEFS.cone, k = plowTuning(state);
  const rot = finite(player.rot), fx = Math.cos(rot), fz = Math.sin(rot);
  const pr = finite(player.radius, 12);
  const midpoint = def.originGap + radius * 0.5;
  const center = { x: player.pos.x + fx * midpoint, z: player.pos.z + fz * midpoint };
  const searchRadius = (def.radius * 0.5 + 40) * (radius / def.radius);
  const found = queryPhysicalBodies(state, center, searchRadius, helpers, [], { includeAnchored: false, readOnly });
  const heldIds = new Set(held.map(r => r.id));
  const tanHalf = Math.tan(def.halfAngleRad);
  const plan = [];
  for (const source of found) {
    const body = readOnly ? { ...source, occupantGeneration: source.occupantGeneration } : source;
    if (!plowBodyFree(state, body, player)) continue;
    if (heldIds.has(body.id) || (!plowCapturable(body, state.playerId)
      && !landslideTakes(state, body, readOnly ? { ...player } : player, k))) continue;
    const loc = toLocal(player, body.pos.x, body.pos.z);
    const br = finite(body.radius, 8);
    if (loc.f < pr || loc.f > def.originGap + radius) continue;
    if (Math.abs(loc.l) > (loc.f + def.originGap) * tanHalf + br) continue;
    const mass = bodyMass(body);
    if (mass > k.maxMass || heldIds.size >= k.capacity) {
      const side = loc.l >= 0 ? 1 : -1;
      plan.push({ body, mass, push: true, dx: -fz * side * 0.8 + fx * 0.6, dz: fx * side * 0.8 + fz * 0.6 });
      continue;
    }
    const f = Math.max(pr + k.pocketGap + br, Math.min(def.originGap + radius * k.pocketDepth, loc.f));
    const lMax = Math.max(0, (f + def.originGap) * tanHalf * 0.9 - br * 0.5);
    const l = Math.max(-lMax, Math.min(lMax, loc.l));
    plan.push({ body, mass, f, l });
    heldIds.add(body.id);
  }
  return plan;
}

export function plowLaunchVelocity(state, player) {
  const speed = plowTuning(state, player).launchSpeed;
  const rot = finite(player.rot);
  return { x: finite(player.vel?.x) + Math.cos(rot) * speed, z: finite(player.vel?.z) + Math.sin(rot) * speed };
}
