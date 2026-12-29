import { environmentMaterialOf, stampEnvironmentMaterial, environmentSurfaceData, CRYO_QUENCH } from '../data/environmentMaterials.js';
import { applyRockSubstance, rockSubstanceForSlot, rockTierForRadius, authoredRockPlaceId } from '../data/rockSubstances.js';
import { resolveSectorVisualProfile } from '../data/sectorVisualProfiles.js';
import { ceresWorkfleetRoleForEntity } from '../data/ceresWorkfleetIdentity.js';
import { queryPhysicalBodies, deliverPhysicalImpulse } from '../combat/physicalEffects.js';
import { queryAsteroidField } from '../world/asteroidField.js';
import { findClearSpawnPoint, markFieldRockAtRest } from './spawnClearance.js';
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { inheritChunkSeams } from '../data/mining.js';
import { isAnchoredPhysicalBody } from '../core/physicalResponse.js';
import { resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { resolveCollisionProxyManifest, proxyOuterRadiusWu, proxyScaleFor } from '../data/collisionProxyManifests.js';
import { articulatedColliderRadius, colliderOuterReach } from '../core/articulatedColliderBounds.js';
import { queryLane } from '../core/entityQuery.js';
import { restoreLifetime } from '../matter/aggregateLifetime.js';
import { trainingWheelsOn } from '../onboarding/trainingWheels.js';
import { simGlassHalfExtentsFromState } from '../world/activityRuntime.js';
import { isFoundryHallRun } from './foundryHallRuntime.js';
import { rockBurst } from '../combat/coverBreak.js';

// Broken rock is debris with a budget, the way current destruction games treat it (FREEZE lane,
// 2026-11-23). Every fracture made four pieces that lived 90 s and could break again, down to
// pebbles of radius 1 splitting into four more pebbles of radius 1: a live Swarm run went from
// 22 to 83 rocks by round 5, and every one of them is a full rigid body the simulation pays for
// every step. Now:
//   - a rock whose pieces would fall under ROCK_FRAGMENT_MIN_RADIUS crumbles to grit (the break
//     still reads: same shatter cue, no pieces);
//   - past ROCK_FRAGMENT_BUDGET live fragments, the oldest pieces the player cannot see (outside
//     the glass, not on a rope, not flying) crumble away a few at a time. What the player is
//     looking at, holding or throwing is never touched.
export const ROCK_FRAGMENT_MIN_RADIUS = 3;
export const ROCK_FRAGMENT_BUDGET = 24;
const FRAGMENT_BUDGET_PERIOD_TICKS = 30;
const FRAGMENT_RETIRE_PER_PASS = 4;
const FRAGMENT_RETIRE_MAX_SPEED = 40;
const FRAGMENT_SIGHT_MARGIN_WU = 120;
const FRACTURE_SEARCHES_PER_TICK = 2;
const FRACTURE_RETRY_BASE_S = 0.5;
const FRACTURE_RETRY_MAX_S = 4;

// A child may acquire a measured convex skin instead of its fallback ball. Bound both;
// clearance against existing bodies below uses their actual native compound shapes.
function fragmentReach(entity) {
  const spec = resolvePhysicsBodySpec(entity);
  if (!spec) return 0;
  let reach = spec.radius;
  const proxy = resolveCollisionProxyManifest(entity);
  if (proxy) {
    reach = Math.max(reach, proxyOuterRadiusWu(proxy, entity));
    const scale = proxyScaleFor(entity, proxy);
    for (const p of proxy.compactHull || []) reach = Math.max(reach, Math.hypot(p.x, p.z) * scale);
    for (const p of proxy.planarPolygon || []) reach = Math.max(reach, Math.hypot(p.x, p.z) * scale);
    // Indexed walk, not .map: a sparse parts array skips its holes exactly as map did,
    // and a null part still throws reading .points, in the same ascending order.
    const parts = proxy.convexParts || [];
    const partCount = parts.length;
    for (let pi = 0; pi < partCount; pi++) {
      if (!(pi in parts)) continue;
      for (const p of parts[pi].points || []) reach = Math.max(reach, Math.hypot(p.x, p.z) * scale);
    }
  } else if (spec.shape === 'capsule') reach *= 2;
  return reach;
}

function fracturePositions(state, registry, parent, pose, child, parentInertia) {
  const native = registry?.get('physics')?._sg02;
  const reach = fragmentReach(child), gap = 0.25;
  const radius = Math.max(num(parent.radius) + num(child.radius), Math.SQRT2 * reach + gap);
  if (!Number.isFinite(reach) || !(reach > 0) || !Number.isFinite(radius)) return null;
  const origin = native?._frameOrigin || { x: 0, z: 0 };
  const childBody = resolvePhysicsBodySpec(child);
  const peers = [], shapes = [];
  const searchReach = radius + reach * 2 + gap;
  const scratch = {};
  function admit(entity, record) {
    if (entity === parent || entity.alive === false || entity.physicsBody === false || entity.collides === false) return true;
    if (record?.body.isEnabled()) {
      const at = native._batchIO?.translationInto
        ? native._batchIO.translationInto(native.world, record.body.handle, scratch)
        : record.body.translation();
      if (Math.hypot(at.x + origin.x - pose.pos.x, at.z + origin.z - pose.pos.z) > searchReach + articulatedColliderRadius(record)) return true;
      const first = shapes.length;
      let bound = 0, skin = 0;
      for (const collider of record.colliders) {
        if (!collider.isEnabled() || collider.isSensor()) continue;
        shapes.push(collider);
        // Dimension setters can leave Collider.shape stale. Keep the native
        // geometry read, without proxy wrappers or one closure per collider.
        const fresh = native.RAPIER.Shape.fromRaw(native.world.colliders.raw, collider.handle);
        bound = Math.max(bound, colliderOuterReach(collider, fresh));
        const value = collider.contactSkin?.();
        skin = Number.isFinite(value) && value >= 0 ? Math.max(skin, value) : Infinity;
      }
      peers.push({ first, end: shapes.length, x: at.x, z: at.z, extent: bound + 1e-4 + skin + Math.fround(reach + gap) });
    } else {
      const spec = resolvePhysicsBodySpec(entity);
      if (spec && spec.material !== 'projectile' && spec.shape !== 'sensor') {
        const outer = fragmentReach(entity);
        if (Math.hypot(entity.pos.x - pose.pos.x, entity.pos.z - pose.pos.z) <= searchReach + outer) peers.push({ entity, reach: outer });
      }
    }
    return peers.length <= 64 && shapes.length <= 256;
  }
  // The native map includes solid cover absent from entityList. Its identity
  // lookup also distinguishes a new occupant waiting on its first body mint.
  if (native) for (const record of native.records.values()) {
    if (!admit(record.entity, record)) return null;
  }
  for (const entity of state.entityList || []) {
    if (native?.records.get(entity.id)?.entity !== entity && !admit(entity, null)) return null;
  }

  const probe = native?._batchIO?.ballProbe?.(native.world, reach + gap);
  const shape = native && !probe ? new native.RAPIER.Ball(reach + gap) : null;
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  const at = { x: 0, y: 0, z: 0 };
  // Reuse one quartet for rejected placements. The winning positions belong
  // to the children and never become shared scratch across fracture events.
  const positions = [{}, {}, {}, {}];
  try {
    for (let ring = 0; ring < 3; ring++) {
      const distance = radius + ring * reach * 0.5;
      // A smaller represented inertia would gain energy at conserved momentum.
      if (pose.angVel && 4 * (childBody.inertiaY + childBody.mass * distance * distance) < parentInertia) continue;
      turn: for (let turn = 0; turn < 16; turn++) {
        for (let i = 0; i < 4; i++) {
          const angle = pose.rot + (i + 0.5) * Math.PI / 2 + turn * Math.PI / 32;
          const pos = positions[i];
          pos.x = pose.pos.x + Math.cos(angle) * distance;
          pos.z = pose.pos.z + Math.sin(angle) * distance;
          at.x = pos.x - origin.x;
          at.z = pos.z - origin.z;
          const x = Math.fround(at.x), z = Math.fround(at.z);
          for (const peer of peers) {
            if (peer.entity) {
              if (Math.hypot(pos.x - peer.entity.pos.x, pos.z - peer.entity.pos.z) <= reach + gap + peer.reach) continue turn;
              continue;
            }
            // Keep the f32 envelope in native-local coordinates, even in large frames.
            const margin = 1e-4 + Math.max(Math.abs(x), Math.abs(z), Math.abs(peer.x), Math.abs(peer.z), peer.extent) * 8 * 2 ** -23;
            if (Number.isFinite(peer.extent) && Number.isFinite(margin)
              && Math.hypot(x - peer.x, z - peer.z) > peer.extent + margin) continue;
            for (let j = peer.first; j < peer.end; j++) {
              const c = shapes[j];
              if (probe ? probe.touches(c, at) : c.contactShape(shape, at, rotation, 0)?.distance <= 0) continue turn;
            }
          }
          for (let j = 0; j < i; j++) {
            if (Math.hypot(positions[j].x - pos.x, positions[j].z - pos.z) <= 2 * reach + gap) continue turn;
          }
        }
        return positions;
      }
    }
    return null;
  } finally { probe?.free(); }
}

const copy = value => value == null ? value : JSON.parse(JSON.stringify(value));
const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
/** Seconds a blast keeps trying to reach a rock the physics has not taken up yet. */
const BLAST_REACH_S = 0.5;
const REACTABLE_ENTITY_TYPES = new Set(['asteroid', 'wreck', 'prop', 'payload', 'cargo_pod', 'pickup']);
const IMPACT_MATERIALS = new Set(['rock', 'crystal', 'volatile', 'calcite']);
export function environmentBodyRef(entity) {
  const d = entity.data || {};
  return { id: entity.id, sector: entity.homeSectorId || d.homeSectorId || d.sectorId || null,
    field: d.fieldId || d.opticStructureId || null, slot: d.asteroidSlotId ?? d.opticCell ?? null,
    record: d.worldRecordId || null };
}
/** `environmentBodyRef(entity)` compared field by field: this runs over every body, so it builds nothing. */
function sameRef(entity, ref) {
  const d = entity.data || {};
  if (ref.field != null && ref.slot != null) {
    return (d.fieldId || d.opticStructureId || null) === ref.field
      && String(d.asteroidSlotId ?? d.opticCell ?? null) === String(ref.slot)
      && (entity.homeSectorId || d.homeSectorId || d.sectorId || null) === ref.sector;
  }
  if (ref.record) return (d.worldRecordId || null) === ref.record;
  return entity.id === ref.id;
}
function threshold(entity, material) {
  if (material === 'calcite') return 42;
  if (material === 'crystal') return 48;
  if (material === 'volatile') return 36;
  // RW-04: a cryo rock drained as a heat sink has no cold left to hold together — it cracks
  // through the same fracture owner as crystal, only when the quench spent it.
  if (material === 'cryo') return CRYO_QUENCH.fractureHeat;
  if (material === 'debris' && num(entity.data?.fuelVolatile ?? entity.fuelVolatile ?? 0.55) >= 0.12) return 36;
  return Infinity;
}
function queueReaction(state, entity, material, origin) {
  const condition = entity.data.materialCondition;
  if (condition.reacted || condition.pending) return;
  condition.pending = true;
  entity.data.playerModified = true;
  (state.materialReactions ||= []).push({ ...environmentBodyRef(entity), material, origin: copy(origin || {}) });
}

// Heat and impact queue durable material work; the environment owner drains it.
export function addEnvironmentHeat(state, entity, amount, origin = {}) {
  if (!entity || !REACTABLE_ENTITY_TYPES.has(entity.type)) return false;
  if (isAnchoredPhysicalBody(entity)) return false;
  // Site structural anatomy and Ceres workfleet machinery answer to their site owner;
  // they are never cook-off/fracture bodies (mirrors farActorTable's residency exemption).
  if (entity?.data?.worldSiteStructural === true || ceresWorkfleetRoleForEntity(entity)) return false;
  const material = environmentMaterialOf(entity);
  if (!material || !entity || entity.alive === false) return false;
  stampEnvironmentMaterial(entity, material);
  const condition = entity.data.materialCondition;
  condition.heat = Math.max(0, (Number(condition.heat) || 0) + (Number(amount) || 0));
  entity.data.heat = condition.heat;
  entity.heat = condition.heat;
  entity.data.playerModified = true;
  if (condition.heat >= threshold(entity, material)) queueReaction(state, entity, material, origin);
  return true;
}

export function queueEnvironmentImpact(state, entity, closingSpeed, origin = {}) {
  // Gate order (crowd-cost F1): every check below the type test is a pure read, so the cheap
  // discriminators run first and the expensive material classify (tag join + regex scans for
  // unstamped bodies) runs only for pairs that can still react. The admit set is identical —
  // same predicates, same truth table — only evaluation order moved.
  if (!entity || !REACTABLE_ENTITY_TYPES.has(entity.type)) return false;
  if (entity.alive === false) return false;
  // A stamped substance's breakSpeed IS the impact threshold; absent it, the lowest family
  // default is 60 (volatile) so closingSpeed below this floor can never qualify.
  const breakSpeed = entity.data && entity.data.breakSpeed;
  const impactFloor = Number.isFinite(breakSpeed) ? breakSpeed : 60;
  if (!(closingSpeed >= impactFloor)) return false;
  // The Gyre field binds its aggregate through physical strikes: otherwise the first
  // bowled hull bursts the rock and ends the weapon before it can reach the next one.
  // This is impact cohesion, not material immunity; heat still cooks/fractures it.
  const gyre = state.gyreSnare;
  const held = entity?.data?.gyreCore && gyre?.coreId === entity.id
    && (gyre.phase === 'holding' || gyre.phase === 'launching');
  const flight = entity?.data?.gyreLaunched && entity.physicsBody?.impactDamageScale > 1
    && Number(entity.data.despawnAt) > Number(state.simTime)
    && Number(entity.data.gyreLaunchMeta?.holdUntilSim) > Number(state.simTime);
  // A collector's knot is bound the same way while its emitter holds it (impact cohesion, not immunity).
  const knotHeld = !!entity?.data?.collectorCore;
  if (held || flight || knotHeld) return false;
  // The learner still feels the contact. Keep that rock intact until the first taught throw.
  if (trainingWheelsOn(state, entity)) return false;
  if (isAnchoredPhysicalBody(entity)) return false;
  if (entity?.data?.worldSiteStructural === true || ceresWorkfleetRoleForEntity(entity)) return false;
  const material = environmentMaterialOf(entity);
  // Row 509/510: a stamped substance names its own break speed; the family default stands.
  const impactThreshold = Number.isFinite(breakSpeed)
    ? breakSpeed
    : (material === 'rock' ? 110 : 60);
  // Debris (wrecks) detonates through heat cook-off only, never from a kinetic impact. A fresh
  // kill's companion shard shares the victim's momentum and grazes the new wreck above the
  // impact bar, which erased the wreck — and its salvage — within a tenth of a second of the
  // kill (PQ-138.03: the wreck keeps the victim's momentum; wrecks are terrain and ammunition
  // to ricochet off, not ordnance that pops on the first bump). Heat weapons and blasts still
  // cook residual fuel off.
  if (!(closingSpeed >= impactThreshold) || !IMPACT_MATERIALS.has(material)) return false;
  stampEnvironmentMaterial(entity, material);
  if (material !== 'rock' && threshold(entity, material) === Infinity) return false;
  queueReaction(state, entity, material, origin);
  return true;
}

function provMatchesSwarmCause(prov, playerId) {
  if (!prov) return false;
  if (prov.actorId === playerId) return true;
  const tag = prov.tag;
  return !!(tag && tag !== 'direct_contact' && tag !== 'environment' && tag !== 'starter_pulse_plink');
}

function swarmImpactHasCause(state, a, b, p, provA, provB) {
  const run = state && state.run;
  if (!run || run.kind !== 'survival' || run.ruleset !== 'swarm') return true;
  const playerId = state.playerId;
  if ((a && a.id === playerId) || (b && b.id === playerId)) return true;
  if (p && p.actorId != null && p.actorId === playerId) return true;
  const now = Number(state.simTime) || 0;
  if ((a && a.data && Number(a.data.energisedUntil) > now)
    || (b && b.data && Number(b.data.energisedUntil) > now)) return true;
  const line = state.player && state.player.tether;
  const impacts = state.player && state.player.masslineImpacts;
  const lineId = line && line.active ? line.targetId : null;
  const impactId = impacts && impacts.tracking ? impacts.massId : null;
  if ((lineId != null && ((a && a.id === lineId) || (b && b.id === lineId)))
    || (impactId != null && ((a && a.id === impactId) || (b && b.id === impactId)))) return true;
  return provMatchesSwarmCause(provA, playerId) || provMatchesSwarmCause(provB, playerId);
}

export const environmentMaterials = {
  name: 'environmentMaterials',
  init(ctx) {
    this.destroy();
    Object.assign(this, { state: ctx.state, helpers: ctx.helpers || {}, registry: ctx.registry, bus: ctx.bus });
    this._off = this.bus?.on('physics:impact', p => {
      // Each body's latest provenance is read once for the pair: direction a→b preferred the
      // counterpart's record and direction b→a preferred the other way around — the identical
      // two reads the old [a,b]/[b,a] loop made unconditionally, minus its duplicate fallback
      // reads (same-tick repeat reads return the same record) and its per-emit pair arrays.
      const entities = this.state.entities;
      const a = entities.get(p.aId);
      const b = entities.get(p.bId);
      const tick = this.state.tick;
      const provA = readRecentImpulseProvenance(a, tick);
      const provB = readRecentImpulseProvenance(b, tick);
      if (!swarmImpactHasCause(this.state, a, b, p, provA, provB)) return;
      const closingSpeed = num(p.preSolveClosingSpeed);
      const causeForA = provB || provA;
      queueEnvironmentImpact(this.state, a, closingSpeed, {
        actorId: p.actorId ?? causeForA?.actorId, weaponId: causeForA?.weaponId, tag: 'material_impact',
      });
      const causeForB = provA || provB;
      queueEnvironmentImpact(this.state, b, closingSpeed, {
        actorId: p.actorId ?? causeForB?.actorId, weaponId: causeForB?.weaponId, tag: 'material_impact',
      });
    });
  },
  destroy() { if (typeof this._off === 'function') this._off(); this._off = null; },
  newGame() { this.state.materialReactions = []; this.state.materialBlasts = []; },
  _resolve(ref, promote = false) {
    const state = this.state;
    let body = state.entities.get(ref.id);
    if (body && sameRef(body, ref)) return body;
    body = state.entityList.find(e => e.alive !== false && sameRef(e, ref));
    if (body) return body;
    const rec = state.world?.asteroidField?.rocks?.find(e => e.alive !== false && sameRef(e, ref));
    if (!rec || !promote) return rec || null;
    return queryPhysicalBodies(state, rec.pos, 0.01, this.helpers, [], { contains: e => sameRef(e, ref) })[0] || null;
  },
  _persist(body) { this.registry?.get('world')?.persistResourceBody?.(body); },
  _cue(body, kind, count = 0) {
    // Publish the terminal owner before core can recycle this slot; both sim lanes hear this cue.
    const p = { id: body.id, type: body.type, occupantGeneration: body.occupantGeneration,
      simTime: this.state.simTime, pos: { ...body.pos }, x: body.pos.x, z: body.pos.z, radius: body.radius, material: body.data.material,
      substance: body.data.substance, vfxFamily: body.data.impactVfx, count };
    if (kind === 'detonated') {
      // The slot may be gone by the time the fuel film opens on the display.
      p.rot = num(body.rot);
      p.angVel = num(body.angVel);
      p.targetVelocity = { x: num(body.vel?.x), z: num(body.vel?.z) };
    }
    this.bus?.emit(`environment:${kind}`, p);
    this.bus?.emit(kind === 'fractured' ? 'asteroid:destroyed' : 'bomb:exploded', p);
    this.bus?.emit('emergent:audio', { id: kind === 'fractured' ? 'sfx_emergent_crumple' : 'sfx_emergent_cook', x: p.x, z: p.z, gain: 0.8, impulse: 900 });
  },
  _fracture(body) {
    if (typeof this.helpers.spawnEntity !== 'function') return false;
    const d = body.data;
    const radius = Math.max(1, num(body.radius));
    const remaining = Math.max(0, num(d.yieldRemainingU ?? d.yieldU) * (1 - Math.min(1, num(d.pctEjected))));
    const count = 4;
    if (radius / Math.cbrt(count) < ROCK_FRAGMENT_MIN_RADIUS) {
      // Too small to split into throwable pieces: the rock crumbles to grit.
      d.materialCondition.pending = false; d.materialCondition.reacted = true;
      d.fractured = true; d.destroyed = true; d.oreHP = 0; d.yieldRemainingU = 0;
      body.hull = 0; body.alive = false;
      this._persist(body);
      this._cue(body, 'fractured', 0);
      return true;
    }
    const childRadius = Math.max(1, radius / Math.cbrt(count));
    const material = environmentMaterialOf(body);
    const parentBody = resolvePhysicsBodySpec(body);
    // All physical mass is represented by these four children; ore yield is a
    // separate extraction ledger, not unrepresented dust to absorb momentum.
    const childMass = parentBody.mass / count;
    const native = this.registry?.get('physics')?._sg02;
    const record = native?.records.get(body.id);
    let pose = body, parentInertia = parentBody.inertiaY;
    if (record?.entity === body && record.body.isEnabled()) {
      // A temporary mass response must end before material can be repartitioned;
      // it is not additional physical material that a fracture may mint.
      if (Math.abs(record.body.mass() - parentBody.mass) > Math.max(1e-4, parentBody.mass * 1e-5)) return false;
      const pos = record.body.worldCom(), origin = native._frameOrigin;
      const rotation = record.body.rotation();
      pose = { pos: { x: pos.x + origin.x, z: pos.z + origin.z },
        vel: record.body.linvel(), rot: -2 * Math.atan2(rotation.y, rotation.w), angVel: -record.body.angvel().y };
      parentInertia = record.body.principalInertia().y;
    } else {
      const com = parentBody.centerOfMass, c = Math.cos(num(body.rot)), s = Math.sin(num(body.rot));
      pose = { ...body, pos: { x: body.pos.x + c * com.x - s * com.z, z: body.pos.z + s * com.x + c * com.z } };
    }
    const childData = environmentSurfaceData(material, { ...d, size: childRadius });
    const childSpec = { type: 'asteroid', radius: childRadius, mass: childMass, collides: true,
      physicsBody: { radius: asteroidColliderRadius(d.typeId || 'ast_crystalline', childRadius), mass: childMass }, data: childData };
    // A piece is the size class it actually is, not the parent's: admission keys
    // placeTargetRadius to the body's own radius, so the stamp is re-minted at childRadius.
    const childPlaceId = authoredRockPlaceId(d.substance, childRadius);
    const positions = fracturePositions(this.state, this.registry, body, pose, childSpec, parentInertia);
    if (!positions) return false;
    // FLOOR-GRAVITY-1: under a floor law the pieces break off at the parent's own height (a rock
    // lying on the floor breaks into pieces on the floor). Open space keeps every body in the plane.
    const parentY = body.pos && body.pos.y;
    if (Number.isFinite(parentY) && parentY !== 0) for (const p of positions) p.y = parentY;
    const childInertia = resolvePhysicsBodySpec(childSpec).inertiaY;
    const totalInertia = positions.reduce((sum, pos) => sum + childInertia
      + childMass * ((pos.x - pose.pos.x) ** 2 + (pos.z - pose.pos.z) ** 2), 0);
    const angular = num(pose.angVel) * parentInertia / totalInertia;
    const ids = [], burst = rockBurst(positions, pose.pos);
    // A tool's temporary hold/throw deadline is not an authored material lifetime.
    // Read the existing hand-back contract on a recipe copy, leaving the parent alone.
    const lifetime = { ttl: body.ttl, data: { ...d } };
    if (d.gyreLaunched && d.despawnAt === d.gyreLaunchMeta?.holdUntilSim) delete lifetime.data.despawnAt;
    restoreLifetime(lifetime, true, num(this.state.simTime));
    const despawnAt = Math.min(num(this.state.simTime) + 90,
      Number.isFinite(lifetime.data.despawnAt) ? lifetime.data.despawnAt : Infinity,
      Number.isFinite(lifetime.ttl) ? num(this.state.simTime) + lifetime.ttl : Infinity);
    for (let i = 0; i < count; i++) {
      const pos = positions[i], dx = pos.x - pose.pos.x, dz = pos.z - pose.pos.z;
      const child = this.helpers.spawnEntity?.({ type: 'asteroid',
        pos,
        vel: { x: num(pose.vel?.x) - angular * dz + burst[i].x, z: num(pose.vel?.z) + angular * dx + burst[i].z },
        rot: num(pose.rot), angVel: angular,
        radius: childRadius, mass: childMass,
        physicsBody: { radius: asteroidColliderRadius(d.typeId || 'ast_crystalline', childRadius), mass: childMass, inertiaY: childInertia },
        hull: Math.max(30, num(body.hullMax) / count), hullMax: Math.max(30, num(body.hullMax) / count),
        collides: true, flags: { persistent: true }, homeSectorId: body.homeSectorId || d.homeSectorId,
        data: environmentSurfaceData(material, { ...d, opticMaterial: undefined, opticStructureId: undefined, opticCell: undefined,
          // Rupture ends the bound aggregate. Fragments are ordinary material, never
          // new armed balls inheriting a stale core/member ledger or hold lifetime.
          gyreCore: undefined, gyreLaunched: undefined, gyreLaunchMeta: undefined, collectorCore: undefined,
          gyrePrevImpactScale: undefined, gyrePrevDespawnAt: undefined, gyrePrevTtl: undefined,
          ...(d.seams?.length ? { seams: inheritChunkSeams(d.seams, d.seams.length, childRadius, i) } : {}),
          size: childRadius, isChunk: true, materialFragment: true, fractured: true, tetherPayload: true,
          // Row 510: a break steps the ladder down one tier — the piece stays a live throwable.
          tier: Math.max(0, num(d.tier) - 1),
          substance: d.substance, impactVfx: d.impactVfx, breakSpeed: d.breakSpeed,
          yieldU: remaining / count, yieldRemainingU: remaining / count, yieldMaxU: remaining / count, pctEjected: 0,
          oreHP: Math.max(30, num(body.hullMax) / count), oreHPMax: Math.max(30, num(body.hullMax) / count),
          materialCondition: { heat: 0, reacted: true }, asteroidSlotId: `${d.asteroidSlotId ?? body.id}:shard:${i}`,
          materialFragmentOf: { ...environmentBodyRef(body), occupantGeneration: body.occupantGeneration },
          authoredGeologySkin: childPlaceId ? true : undefined,
          placeId: childPlaceId || undefined,
          placeTargetRadius: childPlaceId ? childRadius : undefined,
          worldRecordId: undefined, resourceBodyId: undefined, despawnAt }) });
      if (child) { ids.push(child.id); this.bus?.emit('asteroid:chunked', { parentId: body.id, chunkId: child.id, massU: 0, count, pos: { x: num(body.pos?.x), z: num(body.pos?.z) } }); }
    }
    d.materialCondition.pending = false; d.materialCondition.reacted = true;
    d.fractured = true; d.destroyed = true; d.oreHP = 0; d.yieldRemainingU = 0;
    body.hull = 0; body.alive = false;
    this._persist(body);
    this._cue(body, 'fractured', ids.length);
    return true;
  },
  // Debris budget: retire the oldest fragments the player cannot see. A fragment's despawnAt is
  // its birth + 90 s (or earlier), so the lowest despawnAt is the oldest piece; ties break on id.
  // Retiring is the ordinary despawn path (core's lifetime sweep), so nothing new owns removal.
  _enforceFragmentBudget(state) {
    // The asteroids lane (or its exact walk fallback) already applied alive!==false and
    // type==='asteroid' in entityList order into the existing scratch; compact it to
    // fragments in place, preserving that order for the despawnAt/id retirement below.
    const fragments = queryLane(state, 'asteroids', this._fragmentScratch || (this._fragmentScratch = []));
    let kept = 0;
    for (let i = 0; i < fragments.length; i++) {
      const e = fragments[i];
      if (e.data && e.data.materialFragment === true) fragments[kept++] = e;
    }
    fragments.length = kept;
    if (fragments.length <= ROCK_FRAGMENT_BUDGET) return 0;
    const player = state.playerId != null && state.entities ? state.entities.get(state.playerId) : null;
    if (!player || !player.pos) return 0;
    const glass = simGlassHalfExtentsFromState(state);
    const roped = this._ropedScratch || (this._ropedScratch = new Set());
    roped.clear();
    const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
    if (byId) for (const key in byId) {
      const a = byId[key];
      if (!a) continue;
      if (a.ownerId != null) roped.add(a.ownerId);
      if (a.targetId != null) roped.add(a.targetId);
    }
    const now = num(state.simTime);
    const candidates = this._retireScratch || (this._retireScratch = []);
    candidates.length = 0;
    for (let i = 0; i < fragments.length; i++) {
      const e = fragments[i];
      const d = e.data;
      if (roped.has(e.id) || d.gyreCore || d.gyreLaunched || d.collectorCore) continue;
      if (Number.isFinite(d.despawnAt) && d.despawnAt <= now) continue;
      const vx = num(e.vel && e.vel.x), vz = num(e.vel && e.vel.z);
      if (vx * vx + vz * vz > FRAGMENT_RETIRE_MAX_SPEED * FRAGMENT_RETIRE_MAX_SPEED) continue;
      const r = num(e.radius) + FRAGMENT_SIGHT_MARGIN_WU;
      if (Math.abs(num(e.pos.x) - num(player.pos.x)) <= glass.halfX + r
        && Math.abs(num(e.pos.z) - num(player.pos.z)) <= glass.halfZ + r) continue;
      candidates.push(e);
    }
    if (!candidates.length) return 0;
    candidates.sort((x, y) => (num(x.data.despawnAt) - num(y.data.despawnAt)) || (num(x.id) - num(y.id)));
    const retire = Math.min(candidates.length, fragments.length - ROCK_FRAGMENT_BUDGET, FRAGMENT_RETIRE_PER_PASS);
    for (let i = 0; i < retire; i++) candidates[i].data.despawnAt = now;
    return retire;
  },
  _detonate(body, origin) {
    const state = this.state;
    const radius = Math.max(90, num(body.radius) * 3 + 60);
    const recipients = [...state.entityList, ...queryAsteroidField(state, body.pos, radius, [])]
      .filter(e => e.alive !== false && e.pos && e.id !== body.id && Math.hypot(e.pos.x - body.pos.x, e.pos.z - body.pos.z) <= radius + num(e.radius));
    const seen = new Set();
    const pending = [];
    for (const e of recipients) {
      if (seen.has(e.id)) continue; seen.add(e.id);
      const dx = e.pos.x - body.pos.x, dz = e.pos.z - body.pos.z;
      const distance = Math.hypot(dx, dz);
      pending.push({ ref: environmentBodyRef(e), direction: distance > 0 ? { x: dx / distance, z: dz / distance } : { x: 1, z: 0 },
        fall: Math.max(0.15, 1 - distance / radius) });
    }
    (state.materialBlasts ||= []).push({ pending, origin: copy(origin), sourceId: body.id, until: num(state.simTime) + BLAST_REACH_S });
    // The same numbers _drainBlasts gives a hull: 40 damage, 1280 impulse, never under 0.15 of them.
    this.helpers?.pack?.blast({ pos: body.pos, radius, edge: 0.15, damage: 40, dv: 90,
      ownerId: origin?.actorId ?? body.id });
    body.data.cooked = true; body.data.destroyed = true;
    body.data.fuelVolatile = 0; body.fuelVolatile = 0; body.hull = 0; body.alive = false;
    this._persist(body);
    this._cue(body, 'detonated');
  },
  _drainBlasts() {
    const blasts = this.state.materialBlasts;
    if (!blasts || blasts.length === 0) return;
    for (let bi = 0; bi < blasts.length; bi++) {
      const blast = blasts[bi];
      const waiting = [];
      for (const p of blast.pending) {
        const body = this._resolve(p.ref, true);
        // A compact record waiting on the per-tick promotion budget is real work.
        // A retired recipient is terminal, so an old blast cannot accumulate dead
        // ids forever or strike a replacement body that later reuses the id. Nor can a rock
        // still out of reach half a second on: a blast that old must not shove it when you fly up.
        if (!body) { if (this.state.simTime <= blast.until && this._resolve(p.ref)) waiting.push(p); continue; }
        if (body.alive === false) continue;
        const evidence = { ...blast.origin, actorId: blast.origin?.actorId ?? blast.sourceId, tag: 'material_blast' };
        deliverPhysicalImpulse(this.state, body, { x: p.direction.x * 1280 * p.fall, z: p.direction.z * 1280 * p.fall }, evidence);
        addEnvironmentHeat(this.state, body, 64 * p.fall, evidence);
        const damage = 40 * p.fall;
        this.helpers.routeCombatDamage?.({ attackerId: evidence.actorId, targetId: body.id,
          packet: { amount: damage, channels: { explosive: damage }, flags: {} }, origin: { kind: 'material_blast' } });
      }
      blast.pending = waiting;
    }
    this.state.materialBlasts = blasts.filter(b => b.pending.length);
  },
  update(dt, state = this.state) {
    this.state = state;
    if (state.mode !== 'flight') return;
    // Rows 509/510: substance behaviours tick on a slow cadence — sunlight melts ice mass and a
    // survival arena restocks ammunition instead of running dry. 90 ticks ≈ 1.5 s at 60 Hz.
    if (((this._substanceTick = (this._substanceTick || 0) + 1) % 90) === 0) this._tickRockSubstance(state);
    if ((num(state.tick) % FRAGMENT_BUDGET_PERIOD_TICKS) === 0) this._enforceFragmentBudget(state);
    this._drainBlasts();
    const queue = state.materialReactions;
    if (!queue || queue.length === 0) return;
    // Scratch `waiting` + in-place drain: the old shape allocated a fresh live queue and a
    // spill array every flight tick. Reactions queued mid-drain (queueMaterialReaction inside
    // _fracture/_detonate) appended to the replacement array before — now they append past
    // `drained`, so the copyWithin shift leaves them ahead of the leftovers either way.
    const waiting = this._reactionWaiting || (this._reactionWaiting = []);
    waiting.length = 0;
    let jobs = 0;
    let fractureSearches = 0;
    const drained = queue.length;
    for (let i = 0; i < drained; i++) {
      const job = queue[i];
      if (Number.isFinite(job.retryAt) && state.simTime < job.retryAt) { waiting.push(job); continue; }
      if (jobs >= 8) { waiting.push(job); continue; }
      const body = this._resolve(job, true);
      if (!body) { if (this._resolve(job)) waiting.push(job); continue; }
      if (body.alive === false) continue;
      if (isAnchoredPhysicalBody(body) || body.data?.worldSiteStructural === true || ceresWorkfleetRoleForEntity(body)) {
        // Retirement must release the admission latch without restamping protected
        // scenery from an old queued recipe. A later unanchored body can react again.
        if (body.data?.materialCondition) body.data.materialCondition.pending = false;
        continue;
      }
      stampEnvironmentMaterial(body, job.material);
      const condition = body.data.materialCondition;
      if (condition.reacted) continue;
      const splits = job.material === 'crystal' || job.material === 'rock' || job.material === 'calcite';
      // A split searches the native world for clear room, which is the expensive part of a
      // reaction. A fixed number of searches per tick keeps a chain of cracking rocks from
      // landing on one step; the rest wait their turn in queue order.
      if (splits && fractureSearches >= FRACTURE_SEARCHES_PER_TICK) { waiting.push(job); continue; }
      jobs++;
      if (splits) {
        fractureSearches++;
        if (!this._fracture(body)) {
          // A rock wedged in a pile has no room to split. Retry on a doubling simulation-time
          // backoff instead of re-running the full search every half second for as long as
          // the pile stands (one stuck rock used to search ~100 times in a round).
          job.retries = (job.retries | 0) + 1;
          job.retryAt = num(state.simTime) + Math.min(FRACTURE_RETRY_MAX_S, FRACTURE_RETRY_BASE_S * 2 ** (job.retries - 1));
          waiting.push(job);
          continue;
        }
      } else {
        condition.pending = false; condition.reacted = true;
        this._detonate(body, job.origin);
      }
      condition.pending = false; condition.reacted = true;
    }
    queue.copyWithin(0, drained);
    queue.length -= drained;
    for (let i = 0; i < waiting.length; i++) queue.push(waiting[i]);
    this._drainBlasts();
  },

  /**
   * Row 509 — ice sublimates in sunlight: a `sublimatesPerS` asteroid sheds a live fraction of
   * its mass while the sector reads sunlit, and evaporates outright under 15% of its spawn mass.
   * Row 510 — a survival arena never runs dry: fewer than THROWABLE_FLOOR tetherable bodies in
   * the play radius restocks the ring with substance-stamped ammunition.
   */
  _tickRockSubstance(state) {
    // The sector record lives at world.sectors[world.currentSectorId]; state.sector / state.sectorId are not set in production.
    const world = state.world;
    const sector = (world && world.sectors && world.sectors[world.currentSectorId]) || state.sector || null;
    const profile = sector ? resolveSectorVisualProfile(sector) : null;
    const sunlit = !!(profile && profile.lighting && Number(profile.lighting.key) >= 3.0);
    const now = num(state.simTime);
    // One shared reduced roster per call for both branches below: the asteroids lane in
    // entityList order (queryLane answers with the exact filtered walk while the index is
    // unpublished/stale, so the eligible set and order never depend on freshness). The
    // sunlit branch mutates mass/radius/despawnAt only, and restock spawns happen after
    // its counting loop, so no gather can miss a row the old live walks would have seen.
    let asteroids = null;
    if (sunlit) {
      asteroids = queryLane(state, 'asteroids', this._asteroidScratch || (this._asteroidScratch = []));
      for (const body of asteroids) {
        const d = body.data || {};
        const rate = num(d.sublimatesPerS);
        if (!(rate > 0)) continue;
        const spawnMass = Number.isFinite(d.spawnMass) ? d.spawnMass : (d.spawnMass = num(body.mass, 1));
        body.mass = Math.max(1, num(body.mass, 1) * (1 - rate * 1.5));
        if (Number.isFinite(body.radius) && body.radius > 1) body.radius = Math.max(1, body.radius * Math.sqrt(body.mass / spawnMass) ** 0.5);
        if (body.physicsBody && Number.isFinite(body.physicsBody.mass)) body.physicsBody.mass = body.mass;
        if (body.mass <= spawnMass * 0.15) d.despawnAt = now;
      }
    }
    // Restock: only a live survival run owes the floor; open flight keeps ambient fields.
    if (!(state.run && state.run.kind === 'survival' && state.run.phase !== 'inactive')) return;
    // FOUNDRY-HALL-1: the Foundry's closed hall keeps its own mass inside its walls (swarmArena's
    // top-up); a ring 600 WU around the pilot would land behind the walls.
    if (isFoundryHallRun(state)) return;
    // state.player is the metadata record (no position); the flying ship is the entity it points at.
    const player = state.entities && state.playerId != null ? state.entities.get(state.playerId) : null;
    if (!player || !player.pos || typeof this.helpers?.spawnEntity !== 'function') return;
    const PLAY_RADIUS = 800, FLOOR = 6;
    if (!asteroids) asteroids = queryLane(state, 'asteroids', this._asteroidScratch || (this._asteroidScratch = []));
    let live = 0;
    for (const body of asteroids) {
      if (!(body.data && (body.data.tetherPayload || body.data.terrainAnchor || body.data.isChunk))) continue;
      if (Math.hypot(body.pos.x - player.pos.x, body.pos.z - player.pos.z) <= PLAY_RADIUS) live++;
    }
    if (live >= FLOOR) return;
    const want = FLOOR - live;
    const seed = (state.meta && state.meta.seed) || 1;
    for (let i = 0; i < want; i++) {
      const bearing = (i * 2.4 + live) + (num(state.tick) % 60) * 0.017;
      const dist = PLAY_RADIUS * 0.75;
      const radius = 14 + ((i + live) % 3) * 6;
      const subId = rockSubstanceForSlot(seed, 'restock', i + num(state.tick));
      const data = {
        typeId: 'ast_common_rock', size: radius, tier: rockTierForRadius(radius),
        terrainAnchor: true, tetherPayload: true, restock: true,
        oreHP: 360, oreHPMax: 360, yieldU: 6, despawnAt: now + 120,
      };
      const density = applyRockSubstance(data, subId);
      // Restocked ammunition asks for its authored body like every other arena rock.
      const restockPlaceId = authoredRockPlaceId(subId, radius);
      if (restockPlaceId) {
        data.authoredGeologySkin = true;
        data.placeId = restockPlaceId;
        data.placeTargetRadius = radius;
      }
      // R11: restock ammunition rests — born at zero linear velocity, asleep, and never
      // seated under a live body. A null seat skips this unit; the floor re-offers next tick.
      const seat = findClearSpawnPoint(state, {
        x: player.pos.x + Math.cos(bearing) * dist,
        z: player.pos.z + Math.sin(bearing) * dist,
        radius,
      });
      if (!seat) continue;
      markFieldRockAtRest(this.helpers.spawnEntity({
        type: 'asteroid',
        homeSectorId: player.homeSectorId || (player.data && player.data.homeSectorId) || null,
        pos: { x: seat.x, z: seat.z },
        vel: { x: 0, z: 0 },
        radius,
        mass: Math.round(radius * radius * 40 * density),
        angVel: 0.04,
        hull: 360, hullMax: 360,
        collides: true,
        physicsBody: { radius: asteroidColliderRadius('ast_common_rock', radius) },
        data,
      }), { simTime: now });
    }
  },
  serialize() {
    // The world snapshots partial heat into its own detached resource ledger.
    return { reactions: copy(this.state.materialReactions || []), blasts: copy(this.state.materialBlasts || []) };
  },
  deserialize(data, entityIdRemap = null) {
    this.state.materialReactions = copy(Array.isArray(data?.reactions) ? data.reactions : []);
    this.state.materialBlasts = copy(Array.isArray(data?.blasts) ? data.blasts : []);
    const remap = id => id == null ? id : (entityIdRemap?.get?.(String(id)) ?? entityIdRemap?.get?.(id) ?? id);
    for (const reaction of this.state.materialReactions) {
      reaction.id = remap(reaction.id);
      if (reaction.origin) {
        reaction.origin.actorId = remap(reaction.origin.actorId);
        reaction.origin.sourceId = remap(reaction.origin.sourceId);
      }
    }
    for (const blast of this.state.materialBlasts) {
      blast.sourceId = remap(blast.sourceId);
      if (blast.origin) {
        blast.origin.actorId = remap(blast.origin.actorId);
        blast.origin.sourceId = remap(blast.origin.sourceId);
      }
      for (const pending of blast.pending || []) if (pending.ref) pending.ref.id = remap(pending.ref.id);
    }
  },
};
