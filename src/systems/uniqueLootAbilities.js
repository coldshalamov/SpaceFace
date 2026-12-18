// Depth Program R2 — fitted-only runtime verbs for named salvage variants.
//
// The item catalogs remain data authority. This system supplies only the behavior that cannot be
// expressed as an ordinary derived stat: encounter-limited reactions, real split projectiles,
// whole-wreck tractor commands, out-of-combat repair, and each unique variant's positive power
// premium over its base family. Ownership in inventory is intentionally irrelevant; every gate
// reads the current live player entity: unique verbs use core/fittedModules.js, while ordinary
// capability stats are resolved by ships into data.derived.

import { scalarHitToDamagePacket } from '../combat/damage.js';
import { reserveProjectileCapacity } from '../combat/projectileFlight.js';
import { fittedModuleDefs } from '../core/fittedModules.js';
import { finiteWholePickupAmount } from '../core/pickupAcceptance.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { isUnstableReactorWreck } from '../data/entityInteractionProfiles.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { MODULES } from '../data/modules.js';
import { WEAPONS } from '../data/weapons.js';
import { defineAbilityModifier } from '../data/runModifiers.js';
import { isMasslineLatchedPickup } from './mining.js';
import { hitFactPipeline } from './powerVerbs.js';

export const UNIQUE_LOOT_ABILITY_STATE_VERSION = 1;
export const PALE_COIL_BLINK_DISTANCE = 240;
export const CHOIR_BELL_KNOCKBACK_SPEED = 420;
export const NESTBREAKER_SUBMUNITION_DAMAGE = 49;
export const NESTBREAKER_DIVERGENCE_RAD = 3 * Math.PI / 180;
export const TIDELINE_MAGNET_RANGE = 1600;
export const TIDELINE_MAGNET_ACCEL = 520;
export const TIDELINE_SMALL_WRECK_MAX_RADIUS = 9;
export const KNITBOTS_REPAIR_RATE = 4.4;
export const KNITBOTS_OOC_DELAY_S = 5;

const PALE_COIL_ID = 'unique_pale_coil_warp_drive';
const CHOIR_BELL_ID = 'unique_choir_bell_aegis';
const NESTBREAKER_ID = 'unique_nestbreaker_rack';
const BASE_PICKUP_MAGNET_RANGE = 800;
const NESTBREAKER_SEPARATION = 1.4;
const MAX_ENCOUNTER_RECORDS = 64;
const EQUIPMENT_BY_ID = new Map(
  [...MODULES, ...WEAPONS].map((definition) => [definition.id, definition]),
);

export function createUniqueLootAbilityState() {
  return {
    schemaVersion: UNIQUE_LOOT_ABILITY_STATE_VERSION,
    sequence: 0,
    encounters: {},
  };
}

export function normalizeUniqueLootAbilityState(value) {
  const normalized = createUniqueLootAbilityState();
  normalized.sequence = nonNegativeInt(value?.sequence);
  const source = value?.encounters;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return normalized;

  const rows = [];
  for (const [rawId, rawRecord] of Object.entries(source)) {
    const encounterId = safeEncounterId(rawId);
    if (!encounterId || !rawRecord || typeof rawRecord !== 'object') continue;
    rows.push({
      encounterId,
      record: {
        active: !!rawRecord.active,
        paleCoilUsed: !!rawRecord.paleCoilUsed,
        paleCoilUses: nonNegativeInt(rawRecord.paleCoilUses),
        choirBellUsed: !!rawRecord.choirBellUsed,
        choirBellUses: nonNegativeInt(rawRecord.choirBellUses),
        order: nonNegativeInt(rawRecord.order),
        openedAt: finite(rawRecord.openedAt),
        resolvedAt: finite(rawRecord.resolvedAt, null),
      },
    });
  }
  rows.sort((a, b) => a.record.order - b.record.order
    || a.encounterId.localeCompare(b.encounterId));
  for (const row of rows.slice(-MAX_ENCOUNTER_RECORDS)) {
    normalized.encounters[row.encounterId] = row.record;
    normalized.sequence = Math.max(normalized.sequence, row.record.order);
  }
  return normalized;
}

const ABILITY_VERB_KEYS = Object.freeze(['microJumpBlink', 'reactiveMissileKnockback']);
const FITTED_SNAPSHOT_CACHE = new WeakMap();
const EMPTY_FITTED_SNAPSHOT = Object.freeze({
  definitions: Object.freeze([]),
  pipelineDefinitions: Object.freeze([]),
  verbs: new Map(),
  flags: new Map(),
  hasNestbreaker: false,
});

function matchesFittings(previous, current) {
  if (!previous || previous.length !== current.length) return false;
  for (let i = 0; i < current.length; i++) if (previous[i] !== current[i]) return false;
  return true;
}

/**
 * One ordered pass over the live fitted definitions. Every unique-ability reader asks this
 * snapshot instead of re-walking `fittedModuleDefs` on each tick, projectile or missile; an
 * in-place refit also invalidates the saved slot ids on the next read.
 */
function fittedAbilitySnapshot(state) {
  if (!state || typeof state !== 'object') return EMPTY_FITTED_SNAPSHOT;
  const fittings = livePlayer(state)?.data?.fittings;
  if (!Array.isArray(fittings) || !fittings.length) return EMPTY_FITTED_SNAPSHOT;
  const cached = FITTED_SNAPSHOT_CACHE.get(state);
  if (cached && matchesFittings(cached.slots, fittings)) return cached.snapshot;
  const definitions = fittedModuleDefs(state);
  const verbs = new Map();
  const flags = new Map();
  let hasNestbreaker = false;
  for (const definition of definitions) {
    if (!definition || typeof definition !== 'object') continue;
    if (definition.id === NESTBREAKER_ID) hasNestbreaker = true;
    const mods = definition.mods;
    if (!mods || typeof mods !== 'object') continue;
    for (const key of ABILITY_VERB_KEYS) {
      if (verbs.has(key)) continue;
      const spec = mods[key];
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) continue;
      verbs.set(key, Object.freeze({
        id: definition.id,
        key,
        usesPerEncounter: Math.max(1, Math.floor(Number(spec.usesPerEncounter) || 1)),
      }));
    }
    if (!flags.has('tractorWholeWrecks') && mods.tractorWholeWrecks === true) {
      flags.set('tractorWholeWrecks', definition);
    }
    if (!flags.has('hullRepairOOC') && Number.isFinite(mods.hullRepairOOC) && mods.hullRepairOOC > 0) {
      flags.set('hullRepairOOC', definition);
    }
  }
  const pipelineDefinitions = [];
  const blink = verbs.get('microJumpBlink');
  if (blink) {
    pipelineDefinitions.push(defineAbilityModifier({
      id: blink.id, kind: 'unique_ability', sourceId: blink.id,
      order: 10, stackKey: 'microJumpBlink', maxStacks: 1, kinds: ['ability'],
      when: (fact) => fact.effect === 'dash',
      apply: (_fact, ctx) => ctx.blink(),
    }));
  }
  const knockback = verbs.get('reactiveMissileKnockback');
  if (knockback) {
    pipelineDefinitions.push(defineAbilityModifier({
      id: knockback.id, kind: 'unique_ability', sourceId: knockback.id,
      order: 20, stackKey: 'reactiveMissileKnockback', maxStacks: 1, kinds: ['shot'],
      when: (fact) => fact.effect === 'missile-arrival',
      apply: (_fact, ctx) => ctx.deflect(),
    }));
  }
  if (hasNestbreaker) {
    pipelineDefinitions.push(defineAbilityModifier({
      id: NESTBREAKER_ID, kind: 'unique_ability', sourceId: NESTBREAKER_ID,
      order: 30, stackKey: 'nestbreakerSplit', maxStacks: 1, kinds: ['shot'],
      when: (fact) => fact.effect === 'nestbreaker-spawn',
      apply: (_fact, ctx) => ctx.split(),
    }));
  }
  const tractor = flags.get('tractorWholeWrecks');
  if (tractor) {
    pipelineDefinitions.push(defineAbilityModifier({
      id: tractor.id, kind: 'unique_ability', sourceId: tractor.id,
      order: 40, stackKey: 'tractorWholeWrecks', maxStacks: 1, kinds: ['tow'],
      when: (fact) => fact.effect === 'tideline-pull',
      apply: (_fact, ctx) => ctx.pull(),
    }));
  }
  const repair = flags.get('hullRepairOOC');
  if (repair) {
    pipelineDefinitions.push(defineAbilityModifier({
      id: repair.id, kind: 'unique_ability', sourceId: repair.id,
      order: 50, stackKey: 'hullRepairOOC', maxStacks: 1, kinds: ['ability'],
      when: (fact) => fact.effect === 'knitbots-patch',
      apply: (_fact, ctx) => ctx.repair(),
    }));
  }
  const snapshot = Object.freeze({
    definitions: Object.freeze(definitions),
    pipelineDefinitions: Object.freeze(pipelineDefinitions),
    verbs,
    flags,
    hasNestbreaker,
  });
  FITTED_SNAPSHOT_CACHE.set(state, { slots: fittings.slice(), snapshot });
  return snapshot;
}

export function fittedVerbSpec(state, key) {
  if (typeof key !== 'string' || !key) return null;
  const found = fittedAbilitySnapshot(state).verbs.get(key);
  if (!found) return null;
  return { id: found.id, key, usesPerEncounter: found.usesPerEncounter };
}

/**
 * Sum only the positive continuous-power surcharge of fitted unique variants over their bases.
 * Informational: a unique's LISTED energyDraw already includes this premium, and getDerivedStats
 * sums the listed draw into derived.continuousDrain — which the combat capacitor service pass
 * nets once per tick. No system may subtract the premium again; that was a pre-tax workaround
 * and would double-charge the delta.
 */
export function fittedUniqueEnergyPremium(state) {
  let total = 0;
  for (const definition of fittedAbilitySnapshot(state).definitions) {
    if (!definition?.unique || typeof definition.baseId !== 'string') continue;
    const base = EQUIPMENT_BY_ID.get(definition.baseId);
    if (!base) continue;
    const premium = finite(definition.energyDraw) - finite(base.energyDraw);
    if (premium > 0) total += premium;
  }
  return total;
}

/**
 * FB-054 — the whole-wreck tractor verb belongs to the fitted `tractorWholeWrecks` flag, not to
 * the Tideline's item id: any module declaring the flag in its mods lifts whole wrecks. The
 * Tideline unique still carries the flag, so its own behaviour is unchanged.
 * (PQ-208.00: scripts/check-progression-verb-audit.mjs pins this flag name as consumer evidence.)
 */
export function fittedWholeWreckTractor(state) {
  return fittedAbilitySnapshot(state).flags.get('tractorWholeWrecks') || null;
}

export function isTidelineWholeWreckEligible(entity) {
  if (!entity || entity.alive === false || entity.type !== 'wreck') return false;
  if (!(finite(entity.radius) > 0 && entity.radius <= TIDELINE_SMALL_WRECK_MAX_RADIUS)) return false;
  if (isUnstableReactorWreck(entity)) return false;
  const data = entity.data;
  if (!data || typeof data !== 'object') return false;
  if (!data.salvagePool || typeof data.salvagePool !== 'object') return false;
  if (!Object.values(data.salvagePool).some((qty) => finiteWholePickupAmount(qty) > 0)) return false;
  if (data.uniqueWreckId || data.authoredWreckId || data.wreckMissionId || data.recoveryEncounterId) return false;
  if (data.berthConsign || data.berthId) return false;
  if (data.unique || data.onboarding || data.isCommunicator || data.kind === 'derelict') return false;
  return true;
}

export const uniqueLootAbilities = {
  name: 'uniqueLootAbilities',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this._nearbyScratch = [];
    ensureAbilityState(this.state);

    this._unsubscribers = [
      this.bus.on('encounter:spawned', (payload) => this._onEncounterSpawned(payload)),
      this.bus.on('encounter:resolved', (payload) => this._onEncounterResolved(payload)),
      this.bus.on('ship:dash', (payload) => this._onShipDash(payload)),
      this.bus.on('entity:spawned', (payload) => this._onEntitySpawned(payload)),
      this.bus.on('save:loaded', () => {
        this.state.player.uniqueLootAbilities = normalizeUniqueLootAbilityState(
          this.state.player.uniqueLootAbilities,
        );
        hitFactPipeline(this.state).reset();
      }),
    ];
  },

  newGame() {
    if (this.state?.player) this.state.player.uniqueLootAbilities = createUniqueLootAbilityState();
    if (this.state) hitFactPipeline(this.state).reset();
  },

  update(dt, state) {
    const player = livePlayer(state);
    if (!player || player.alive === false) return;
    const snapshot = fittedAbilitySnapshot(state);

    // Restored missiles or a future target-acquisition path may not pass through entity:spawned
    // while their encounter is active. The marker makes this deterministic fallback idempotent.
    const knockback = state.mode === 'flight' ? snapshot.verbs.get('reactiveMissileKnockback') : null;
    if (knockback
      && newestEncounterWithUses(ensureAbilityState(state), 'choirBellUsed', knockback.usesPerEncounter)) {
      const projectiles = indexedTypeScan(state, 'projectiles');
      if (projectiles.length) {
        const pipeline = hitFactPipeline(state);
        for (const projectile of projectiles) {
          if (!isChoirBellCandidate(projectile, player)) continue;
          pipeline.apply(missileArrivalFact(projectile, player, state), snapshot.pipelineDefinitions, {
            deflect: () => this._tryChoirBellDeflection(projectile, player, knockback),
          });
        }
      }
    }

    if (state.mode === 'flight') {
      this._updateTideline(dt, state, player, snapshot);
    }
    this._updateKnitbots(dt, state, player, snapshot);
  },

  _onEncounterSpawned(payload) {
    const encounterId = safeEncounterId(payload?.encounterId);
    if (!encounterId) return;
    const abilityState = ensureAbilityState(this.state);
    let record = abilityState.encounters[encounterId];
    if (!record?.active) {
      // An id may be reused after resolution. Only an active fight keeps its spent uses.
      record = {
        active: false,
        paleCoilUsed: false,
        paleCoilUses: 0,
        choirBellUsed: false,
        choirBellUses: 0,
        order: 0,
        openedAt: 0,
        resolvedAt: null,
      };
      abilityState.encounters[encounterId] = record;
    }
    record.active = true;
    record.order = ++abilityState.sequence;
    record.openedAt = finite(this.state.simTime);
    record.resolvedAt = null;
    trimEncounterRecords(abilityState);
  },

  _onEncounterResolved(payload) {
    const encounterId = safeEncounterId(payload?.encounterId);
    const record = encounterId && ensureAbilityState(this.state).encounters[encounterId];
    if (!record) return;
    record.active = false;
    record.resolvedAt = finite(this.state.simTime);
  },

  _onShipDash(payload) {
    const player = livePlayer(this.state);
    if (!player || payload?.shipId !== player.id) return;
    const snapshot = fittedAbilitySnapshot(this.state);
    const blink = snapshot.verbs.get('microJumpBlink');
    if (!blink) return;
    const tick = Number.isInteger(this.state.tick) ? this.state.tick : 0;
    const serial = (this._dashSerial = (this._dashSerial || 0) + 1);
    hitFactPipeline(this.state).apply({
      kind: 'ability', tick, actorId: player.id, sourceId: 'ship:dash',
      targetId: player.id, targetGeneration: player.occupantGeneration ?? null,
      effect: 'dash', x: finite(player.pos?.x), z: finite(player.pos?.z),
      key: `ability:dash:${player.id}:${tick}:${finite(this.state.simTime)}:${serial}`,
    }, snapshot.pipelineDefinitions, {
      blink: () => this._applyPaleCoilBlink(player, blink),
    });
  },

  _applyPaleCoilBlink(player, blink) {
    const selected = newestEncounterWithUses(
      ensureAbilityState(this.state),
      'paleCoilUsed',
      blink.usesPerEncounter,
    );
    if (!selected) {
      this._notePaleCoilSpent(blink);
      return null;
    }

    noteEncounterUse(selected.record, 'paleCoilUsed');
    const from = { x: finite(player.pos?.x), z: finite(player.pos?.z) };
    const heading = finite(player.rot);
    player.pos.x = from.x + Math.cos(heading) * PALE_COIL_BLINK_DISTANCE;
    player.pos.z = from.z + Math.sin(heading) * PALE_COIL_BLINK_DISTANCE;
    player.flags = player.flags || {};
    player.flags.noInterp = true;
    this.bus.emit('uniqueLoot:paleCoilBlink', {
      shipId: player.id,
      encounterId: selected.encounterId,
      coordSpace: 'global_v1',
      from,
      to: { x: player.pos.x, z: player.pos.z },
      distance: PALE_COIL_BLINK_DISTANCE,
    });
    return selected.encounterId;
  },

  _notePaleCoilSpent(blink) {
    const abilityState = ensureAbilityState(this.state);
    const limit = Math.max(1, Math.floor(Number(blink.usesPerEncounter) || 1));
    for (const record of Object.values(abilityState.encounters)) {
      if (!record || !record.active || encounterUses(record, 'paleCoilUsed') < limit) continue;
      if (record.paleCoilSpentTold) return;
      record.paleCoilSpentTold = true;
      if (this.bus) {
        this.bus.emit('toast', { text: 'Pale Coil spent this fight', kind: 'info', ttl: 1.6 });
      }
      return;
    }
  },

  _onEntitySpawned(payload) {
    const entity = payload?.entity;
    if (!entity || entity.alive === false || entity.type !== 'projectile' || entity.data?.kind !== 'missile') return;
    const snapshot = fittedAbilitySnapshot(this.state);
    const player = livePlayer(this.state);
    const data = entity.data;
    if (snapshot.hasNestbreaker && data?.kind === 'missile' && data.weaponId === NESTBREAKER_ID
      && data.nestbreakerSubmunition == null
      && (data.ownerId ?? entity.ownerId) === this.state.playerId) {
      const tick = Number.isInteger(this.state.tick) ? this.state.tick : 0;
      hitFactPipeline(this.state).apply({
        kind: 'shot', tick, actorId: data.ownerId ?? entity.ownerId,
        sourceId: entity.id, effect: 'nestbreaker-spawn',
        x: finite(entity.pos?.x), z: finite(entity.pos?.z),
        key: `unique:nestbreaker:${entity.id}:${entity.occupantGeneration ?? '-'}:${tick}:${finite(this.state.simTime)}`,
      }, snapshot.pipelineDefinitions, {
        split: () => this._splitNestbreaker(entity, snapshot),
      });
    }
    const knockback = player ? snapshot.verbs.get('reactiveMissileKnockback') : null;
    if (knockback && isChoirBellCandidate(entity, player)) {
      hitFactPipeline(this.state).apply(missileArrivalFact(entity, player, this.state),
        snapshot.pipelineDefinitions, {
          deflect: () => this._tryChoirBellDeflection(entity, player, knockback),
        });
    }
  },

  _splitNestbreaker(projectile, snapshot = null) {
    const data = projectile.data;
    if (!data || data.kind !== 'missile' || data.weaponId !== NESTBREAKER_ID) return;
    if (data.nestbreakerSubmunition != null) return;
    const ownerId = data.ownerId ?? projectile.ownerId;
    const fitted = snapshot || fittedAbilitySnapshot(this.state);
    if (ownerId !== this.state.playerId || !fitted.hasNestbreaker) return;
    if (typeof this.helpers?.spawnEntity !== 'function') return;

    const speed = Math.hypot(finite(projectile.vel?.x), finite(projectile.vel?.z));
    const baseAngle = speed > 1e-6
      ? Math.atan2(projectile.vel.z, projectile.vel.x)
      : finite(projectile.rot);
    const perpendicularX = -Math.sin(baseAngle);
    const perpendicularZ = Math.cos(baseAngle);
    const center = { x: finite(projectile.pos?.x), z: finite(projectile.pos?.z) };
    const firstAngle = baseAngle - NESTBREAKER_DIVERGENCE_RAD;
    const secondAngle = baseAngle + NESTBREAKER_DIVERGENCE_RAD;
    const launchSpeed = speed > 1e-6 ? speed : Math.max(1, finite(data.projSpeed, 320));

    projectile.pos.x = center.x - perpendicularX * NESTBREAKER_SEPARATION * 0.5;
    projectile.pos.z = center.z - perpendicularZ * NESTBREAKER_SEPARATION * 0.5;
    projectile.vel.x = Math.cos(firstAngle) * launchSpeed;
    projectile.vel.z = Math.sin(firstAngle) * launchSpeed;
    projectile.rot = firstAngle;
    projectile.data = nestbreakerData(data, 1, projectile.pos);

    const childPos = {
      x: center.x + perpendicularX * NESTBREAKER_SEPARATION * 0.5,
      z: center.z + perpendicularZ * NESTBREAKER_SEPARATION * 0.5,
    };
    // The weapon has reserved the original round. The spawn listener owns
    // only the extra body and must reserve its slot before publishing it.
    reserveProjectileCapacity(this.state, 1, projectile);
    this.helpers.spawnEntity({
      type: 'projectile',
      pos: childPos,
      vel: { x: Math.cos(secondAngle) * launchSpeed, z: Math.sin(secondAngle) * launchSpeed },
      rot: secondAngle,
      radius: projectile.radius,
      mass: projectile.mass,
      team: projectile.team,
      ownerId: projectile.ownerId,
      factionId: projectile.factionId,
      ttl: projectile.ttl,
      collides: projectile.collides,
      collisionMask: projectile.collisionMask,
      data: nestbreakerData(data, 2, childPos),
    });
    this.bus.emit('uniqueLoot:nestbreakerSplit', {
      ownerId,
      sourceProjectileId: projectile.id,
      count: 2,
      damageEach: NESTBREAKER_SUBMUNITION_DAMAGE,
    });
  },

  _tryChoirBellDeflection(projectile, player, spec = null) {
    const data = projectile?.data;
    if (!projectile || projectile.alive === false || projectile.type !== 'projectile') return false;
    if (!data || data.kind !== 'missile' || data.targetId !== player.id || data.choirBellDeflected) return false;
    const encounterId = missileEncounterId(projectile, this.state);
    const knockback = spec || fittedVerbSpec(this.state, 'reactiveMissileKnockback');
    if (!knockback) return false;
    const record = encounterId && ensureAbilityState(this.state).encounters[encounterId];
    if (!record?.active) return false;
    if (encounterUses(record, 'choirBellUsed') >= knockback.usesPerEncounter) {
      const toPlayerX = finite(player.pos?.x) - finite(projectile.pos?.x);
      const toPlayerZ = finite(player.pos?.z) - finite(projectile.pos?.z);
      const closing = finite(projectile.vel?.x) * toPlayerX + finite(projectile.vel?.z) * toPlayerZ;
      if (closing > 0 && !record.choirBellSpentTold) {
        record.choirBellSpentTold = true;
        if (this.bus) {
          this.bus.emit('toast', { text: 'Choir Bell spent this fight', kind: 'info', ttl: 1.6 });
        }
      }
      return false;
    }

    const toPlayerX = finite(player.pos?.x) - finite(projectile.pos?.x);
    const toPlayerZ = finite(player.pos?.z) - finite(projectile.pos?.z);
    const velocityX = finite(projectile.vel?.x);
    const velocityZ = finite(projectile.vel?.z);
    if (velocityX * toPlayerX + velocityZ * toPlayerZ <= 0) return false;

    let awayX = -toPlayerX;
    let awayZ = -toPlayerZ;
    let distance = Math.hypot(awayX, awayZ);
    if (distance <= 1e-6) {
      awayX = -velocityX;
      awayZ = -velocityZ;
      distance = Math.hypot(awayX, awayZ) || 1;
    }
    awayX /= distance;
    awayZ /= distance;
    const speed = Math.hypot(velocityX, velocityZ);
    const outwardSpeed = Math.max(speed, CHOIR_BELL_KNOCKBACK_SPEED);
    const desiredX = awayX * outwardSpeed;
    const desiredZ = awayZ * outwardSpeed;
    const mass = positive(projectile.physicsBody?.mass, positive(projectile.mass, 1));

    noteEncounterUse(record, 'choirBellUsed');
    data.targetId = null;
    data.turnRate = 0;
    data.choirBellDeflected = true;
    data.choirBellEncounterId = encounterId;
    queuePhysicsImpulse(projectile, {
      x: (desiredX - velocityX) * mass,
      y: 0,
      z: (desiredZ - velocityZ) * mass,
    });
    this.bus.emit('uniqueLoot:choirBellPulse', {
      shipId: player.id,
      projectileId: projectile.id,
      encounterId,
      impulseVelocity: { x: desiredX - velocityX, z: desiredZ - velocityZ },
    });
    return true;
  },

  _updateTideline(dt, state, player, snapshot = null) {
    // Capability gate, not item id (FB-054): anything declaring tractorWholeWrecks runs this.
    const fitted = snapshot || fittedAbilitySnapshot(state);
    const tractor = fitted.flags.get('tractorWholeWrecks');
    if (!tractor) return;
    // Wreck-only unique: ordinary ore pickups are owned by mining.playerPickupMagnetRange once
    // the fitted tractor scoop outranges this unique's old pickup annulus.
    const nearby = queryNearbyEntities(
      state,
      player.pos,
      TIDELINE_MAGNET_RANGE,
      this._nearbyScratch,
      indexedTypeScan(state, 'wrecks'),
    );
    const pipeline = hitFactPipeline(state);
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    const now = finite(state.simTime);
    for (const entity of nearby) {
      if (!entity || entity.alive === false || entity.id === player.id) continue;
      if (entity.type === 'pickup') continue;
      if (!isTidelineWholeWreckEligible(entity)) continue;
      if (isMasslineLatchedPickup(state, player, entity)) continue;
      const dx = finite(player.pos?.x) - finite(entity.pos?.x);
      const dz = finite(player.pos?.z) - finite(entity.pos?.z);
      const distance = Math.hypot(dx, dz);
      if (!(distance > 1e-6 && distance <= TIDELINE_MAGNET_RANGE)) continue;
      const dirX = dx / distance;
      const dirZ = dz / distance;
      pipeline.apply({
        kind: 'tow', tick, actorId: player.id, sourceId: tractor.id,
        targetId: entity.id, targetGeneration: entity.occupantGeneration ?? null,
        x: finite(entity.pos?.x), z: finite(entity.pos?.z), dx: dirX, dz: dirZ,
        effect: 'tideline-pull',
        key: `ability:tideline:${entity.id}:${entity.occupantGeneration ?? '-'}:${tick}:${now}:${tractor.id}`,
      }, fitted.pipelineDefinitions, {
        pull: () => {
          queueTractorImpulse(entity, dirX, dirZ, dt);
          return entity.id;
        },
      });
    }
  },

  _updateKnitbots(dt, state, player, snapshot = null) {
    const repairRate = player.data?.derived?.hullRepairOOC;
    if (typeof repairRate !== 'number' || !Number.isFinite(repairRate) || repairRate <= 0) return;
    if (!(Number.isFinite(player.hull) && Number.isFinite(player.hullMax) && player.hull < player.hullMax)) return;
    const fitted = snapshot || fittedAbilitySnapshot(state);
    // Real fitted entities always carry their fittings view: once the repair module is gone,
    // a stale derived number cannot keep patching the hull. Isolated component fixtures that
    // supply only the derived rate keep their authored repair check.
    const hasFittingsView = Array.isArray(player.data?.fittings);
    const repairModule = fitted.flags.get('hullRepairOOC') || null;
    if (hasFittingsView && !repairModule) {
      ensureAbilityState(state).knitbotsTold = false;
      return;
    }
    const sinceDamage = finite(state.simTime) - finite(player.lastDamageT, -1e9);
    const ability = ensureAbilityState(state);
    if (sinceDamage < KNITBOTS_OOC_DELAY_S) {
      ability.knitbotsTold = false;
      return;
    }
    const definitions = repairModule ? fitted.pipelineDefinitions : [defineAbilityModifier({
      id: 'hullRepairOOC', kind: 'unique_ability', order: 50,
      stackKey: 'hullRepairOOC', maxStacks: 1, kinds: ['ability'],
      when: (fact) => fact.effect === 'knitbots-patch',
      apply: (_fact, ctx) => ctx.repair(),
    })];
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    hitFactPipeline(state).apply({
      kind: 'ability', tick, actorId: player.id,
      sourceId: repairModule?.id || 'hullRepairOOC', targetId: player.id,
      targetGeneration: player.occupantGeneration ?? null, effect: 'knitbots-patch',
      key: `ability:knitbots:${player.id}:${tick}:${finite(state.simTime)}`,
    }, definitions, {
      repair: () => {
        if (!ability.knitbotsTold && this.bus) {
          ability.knitbotsTold = true;
          this.bus.emit('toast', { text: 'Knitbots patching the hull', kind: 'info', ttl: 1.6 });
        }
        player.hull = Math.min(player.hullMax, player.hull + repairRate * dt);
        if (player.hull >= player.hullMax) ability.knitbotsTold = false;
        return player.hull;
      },
    });
    // Docked-drone repair (FB-054) lives in automation._parkDroneEntities — the group's
    // durability record is the repairable thing, owned by that system, not by this hull path.
  },

  serialize() {
    return normalizeUniqueLootAbilityState(ensureAbilityState(this.state));
  },

  deserialize(data) {
    if (this.state?.player) {
      this.state.player.uniqueLootAbilities = normalizeUniqueLootAbilityState(data);
    }
    if (this.state) hitFactPipeline(this.state).reset();
  },

  dispose() {
    for (const unsubscribe of this._unsubscribers || []) unsubscribe();
    this._unsubscribers = [];
    this._nearbyScratch = [];
  },
};

function ensureAbilityState(state) {
  if (!state.player) state.player = {};
  const current = state.player.uniqueLootAbilities;
  if (!current || typeof current !== 'object'
    || current.schemaVersion !== UNIQUE_LOOT_ABILITY_STATE_VERSION
    || !current.encounters || typeof current.encounters !== 'object') {
    state.player.uniqueLootAbilities = normalizeUniqueLootAbilityState(current);
  }
  return state.player.uniqueLootAbilities;
}

function livePlayer(state) {
  return state?.entities?.get?.(state.playerId) || null;
}

function isChoirBellCandidate(projectile, player) {
  if (!projectile || projectile.alive === false || projectile.type !== 'projectile') return false;
  const data = projectile.data;
  return !!(player && data && data.kind === 'missile' && data.targetId === player.id
    && !data.choirBellDeflected);
}

function missileArrivalFact(projectile, player, state) {
  const tick = Number.isInteger(state?.tick) ? state.tick : 0;
  const data = projectile.data || {};
  return {
    kind: 'shot', tick, actorId: data.ownerId ?? projectile.ownerId,
    sourceId: projectile.id, targetId: player.id,
    targetGeneration: player.occupantGeneration ?? null,
    effect: 'missile-arrival',
    x: finite(projectile.pos?.x), z: finite(projectile.pos?.z),
    dx: finite(projectile.vel?.x), dz: finite(projectile.vel?.z),
    key: `unique:choir:${projectile.id}:${projectile.occupantGeneration ?? '-'}:${tick}:${finite(state?.simTime)}`,
  };
}

function usesKey(flag) {
  return flag === 'choirBellUsed' ? 'choirBellUses' : 'paleCoilUses';
}

/** A saved boolean with no counter is one spent use. A counter, once written, is the authority. */
function encounterUses(record, flag) {
  if (!record) return 0;
  const counted = record[usesKey(flag)];
  if (Number.isInteger(counted) && counted > 0) return counted;
  return record[flag] ? 1 : 0;
}

function noteEncounterUse(record, flag) {
  const next = encounterUses(record, flag) + 1;
  record[usesKey(flag)] = next;
  record[flag] = true;
  return next;
}

function newestEncounterWithUses(abilityState, flag, cap) {
  const limit = Math.max(1, Math.floor(Number(cap) || 1));
  let selected = null;
  for (const [encounterId, record] of Object.entries(abilityState.encounters)) {
    if (!record.active || encounterUses(record, flag) >= limit) continue;
    if (!selected || record.order > selected.record.order
      || (record.order === selected.record.order && encounterId < selected.encounterId)) {
      selected = { encounterId, record };
    }
  }
  return selected;
}

function newestUnusedEncounter(abilityState, key) {
  let selected = null;
  for (const [encounterId, record] of Object.entries(abilityState.encounters)) {
    if (!record.active || record[key]) continue;
    if (!selected || record.order > selected.record.order
      || (record.order === selected.record.order && encounterId < selected.encounterId)) {
      selected = { encounterId, record };
    }
  }
  return selected;
}

function missileEncounterId(projectile, state) {
  const direct = safeEncounterId(projectile?.data?.encounterId);
  if (direct) return direct;
  const ownerId = projectile?.data?.ownerId ?? projectile?.ownerId;
  const owner = state?.entities?.get?.(ownerId);
  return safeEncounterId(owner?.data?.ai?.encounterId || owner?.data?.encounterId);
}

function nestbreakerData(source, index, pos) {
  const data = clonePlain(source);
  data.nestbreakerSubmunition = index;
  data.damage = NESTBREAKER_SUBMUNITION_DAMAGE;
  data.damagePacket = scalarHitToDamagePacket({
    damage: NESTBREAKER_SUBMUNITION_DAMAGE,
    damageType: data.damageType || 'explosive',
    source: { kind: 'weapon', weaponId: NESTBREAKER_ID },
  });
  data.spawnPos = { x: finite(pos?.x), z: finite(pos?.z) };
  return data;
}

function queueTractorImpulse(entity, directionX, directionZ, dt) {
  const mass = positive(entity.physicsBody?.mass, positive(entity.mass, 1));
  return queuePhysicsImpulse(entity, {
    x: directionX * TIDELINE_MAGNET_ACCEL * mass * dt,
    y: 0,
    z: directionZ * TIDELINE_MAGNET_ACCEL * mass * dt,
  });
}

function trimEncounterRecords(abilityState) {
  const rows = Object.entries(abilityState.encounters);
  if (rows.length <= MAX_ENCOUNTER_RECORDS) return;
  rows.sort((a, b) => Number(a[1].active) - Number(b[1].active)
    || a[1].order - b[1].order || a[0].localeCompare(b[0]));
  for (const [encounterId] of rows.slice(0, rows.length - MAX_ENCOUNTER_RECORDS)) {
    delete abilityState.encounters[encounterId];
  }
}

function safeEncounterId(value) {
  if (typeof value !== 'string') return null;
  const encounterId = value.trim();
  if (!encounterId || encounterId.length > 160) return null;
  if (encounterId === '__proto__' || encounterId === 'constructor' || encounterId === 'prototype') return null;
  return encounterId;
}

function clonePlain(value) {
  if (Array.isArray(value)) return value.map(clonePlain);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) out[key] = clonePlain(entry);
  return out;
}

function nonNegativeInt(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : 0;
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function positive(value, fallback = 1) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
