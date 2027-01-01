import { NPC_JOB_PHASE } from './npcJobs.js';
import { bodyReadCurrent } from './jobBodyPose.js';
import { avoidObstacle } from '../characters/ruckusRules.js';
import { RUCKUS } from '../data/ruckus.js';
import { hullEnvelopeWu } from '../data/collisionProxyManifests.js';
import { markAuxRowDirty } from '../world/auxRowJournal.js';
import { physicsBodyNativeReady } from '../core/physicsAuthority.js';
import { physicalObstacleBody, queryNearbyPhysicalObstacles } from '../core/physicalObstacleQuery.js';
import { entityNeedsPhysics } from '../world/activityAdmission.js';
import { isScrapSweeperJob } from './scrapSweeperOps.js';
// Row 413 extraction — methods moved verbatim out of traffic.js;
// spread back onto the traffic object, so `this` still binds to the system at call time.
import { forEachFieldRock, forEachJobInteractable, forEachLivingWorldActor, indexedShipLikeScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { spawnJettisonedCargoPod } from './lootShards.js';
import { hash32 } from '../core/rng.js';
import { getAsteroidFieldRock, promoteAsteroidFieldRock } from '../world/asteroidField.js';
import { SECTOR_ANCHORS } from '../data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { DRIVE_FAMILIES, resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { pilotPersonalityDef, pilotPersonalityDrive } from '../data/pilotPersonalities.js';
import { TRAFFIC_COURSE } from '../data/aiBehaviours.js';
import { isWorkingHull } from '../data/trafficPresentationReads.js';
import { queryStepColliders } from '../core/spatialQuery.js';
import { isMasslineLatchedPickup } from './mining.js';
import { RECORD_KIND } from '../world/worldRecords.js';
import { shouldRunOnTick } from '../core/activityScheduler.js';
import { FREIGHT_MARKET_KEYS_FALLBACK, buildCargoManifest } from '../economy/freightCausality.js';
import { makeShipEntitySpec } from './ships.js';
import { AMBUSH_LOADED_HAULER_COMMODITY_ID, AMBUSH_LOADED_HAULER_QTY, CERES_AMBUSH_HAULER_SLOT_ID, CIVILIAN_ALARM_FLEE_ROLES, CIVILIAN_ALARM_HOLD_ROLES, CIVILIAN_ALARM_TTL_S, CIVILIAN_DISTRESS_COOLDOWN_S, CIVILIAN_DISTRESS_RADIUS_WU, CIVILIAN_HAULER_DUMP_ROLES, CIVILIAN_MANIFEST_PAYLOAD_TYPE, CIVILIAN_VIOLENCE_RADIUS_SQ, CIVILIAN_VIOLENCE_RING_CAP, DOCK_RANGE, HAULER_SPILL_POD_RADIUS, HAULER_SPILL_VEL_FRACTION, HELIOS_BERTH_MAX_DRIFT, HELIOS_TALLY_COUNT_S, HELIOS_TALLY_LEDGER_CAP, HELIOS_TALLY_REACH, HELIOS_TALLY_STILL, MINER_FIELD_SPREAD_CAP, RESCUE_CALLER_STANDDOWN_S, SALVOR_NOTICE_DELAY_MIN_S, SALVOR_NOTICE_DELAY_SPAN_S, SALVOR_WORK_LEDGER_CAP, SPILL_ANNOUNCE_NOTICE_S, SPILL_POD_CARRIER_RADIUS, STATION_TO_SECTOR, TRAFFIC_ROLES, WELL_DRAG_DANGER, WELL_DRAG_ESCORT_CAP, WELL_DRAG_FULL_HOLD_QTY, WELL_DRAG_PRESSURE_MAX, WELL_DRAG_PRESSURE_MIN, WELL_DRAG_RECOVER_S, WELL_DRAG_REGROUP_S, WELL_DRAG_SEEN_CAP, entityPos, factionHullFor, heliosFreightDisposition, isShipDisabled, isSurvivalCohort, normalizeHeliosFreightTally, pointInHeliosMemorial, stationIdentity, validCausalManifest } from './traffic.js';
import { numberOr } from '../core/math.js';

const SALVOR_INTAKE_QUOTE_INTERVAL_S = 1;

// A source row is authoritative for authored supply. A loose workpiece
// must be unique in its live type lane, even when an allocator ID recycles.
function salvageSource(api, sourceKey, pointId) {
  if (typeof sourceKey !== 'string' || !sourceKey) return null;
  const source = typeof api?.source === 'function' ? api.source(sourceKey) : null;
  const salvagePointId = typeof pointId === 'string' ? pointId : source?.salvagePointId || null;
  return { sourceKey, salvagePointId, source };
}

function salvageIdentity(owner, target) {
  const data = target.data || {};
  if (data.markerId) return { kind: 'marker', markerId: data.markerId };
  const source = owner._salvageSourceBinding(target);
  if (source?.sourceKey && source.salvagePointId) {
    return { kind: 'salvagePoint', sourceKey: source.sourceKey, salvagePointId: source.salvagePointId };
  }
  if (data.worldRecordId) return { kind: 'worldRecord', worldRecordId: data.worldRecordId };
  if (typeof data.salvorTargetKey === 'string') return { kind: 'salvorTarget', key: data.salvorTargetKey };
  return null;
}

function matchesSalvageIdentity(target, identity) {
  const data = target.data || {};
  switch (identity.kind) {
    case 'marker': return data.markerId === identity.markerId;
    case 'worldRecord': return data.worldRecordId === identity.worldRecordId;
    case 'salvorTarget': return data.salvorTargetKey === identity.key;
    case 'salvagePoint': return data.salvagePointId === identity.salvagePointId
      && data.salvageSourceKey === identity.sourceKey;
    default: return false;
  }
}

function uniqueSalvageBody(state, type, identity) {
  const lane = type === 'wreck' ? 'wrecks' : type === 'payload' ? 'payloads'
    : type === 'pickup' ? 'pickups' : type === 'station' ? 'stations'
      : type === 'ship' || type === 'drone' ? 'shipLike' : null;
  if (!lane) return null;
  let found = null;
  for (const body of indexedTypeScan(state, lane)) {
    if (body?.type !== type || body.alive === false || !matchesSalvageIdentity(body, identity)) continue;
    if (found) return null;
    found = body;
  }
  return found;
}

function salvorSettled(w, t, reach) {
  return !!w && !!t && Math.hypot(w.pos.x - t.pos.x, (w.pos.y || 0) - (t.pos.y || 0), w.pos.z - t.pos.z) <= reach
    && Math.hypot(w.vel.x - t.vel.x, (w.vel.y || 0) - (t.vel.y || 0), w.vel.z - t.vel.z) <= 8;
}

function isTrafficRescuePod(entity) {
  const data = entity && entity.data;
  return !!(entity && entity.alive !== false && entity.type === 'payload' && entity.pos && data
    && !data.playerWreck && data.payloadType === 'survivor_pod'
    && data.survivorPodCausal && !data.survivorPodCausal.resolved);
}

function isPlayerTowingRescuePod(state, pod) {
  const tether = state.player?.tether;
  // Treat even a stale active player line conservatively: the survivor owner decides custody.
  return tether?.active === true && tether.targetId === pod.id;
}

// Ordinary traffic owns the first chance to leave a lane. The physics owner may answer a real
// contact, but it cannot both cap the player's response and manufacture a separating impulse after
// the solver has already settled two hulls onto one another. Keep this small, deterministic helper
// in the traffic owner so the live route and the B13 lane witness use the same intent correction.
const REAR_APPROACH_YIELD_LOOKAHEAD_WU = 300;
const REAR_APPROACH_YIELD_MIN_CLOSING_WU_S = 6;
const REAR_APPROACH_YIELD_LATERAL_MARGIN_WU = 28;
const REAR_APPROACH_YIELD_MIN_STRAFE = 0.65;
const REAR_APPROACH_YIELD_MAX_STRAFE = 1;

function trafficRadius(entity) {
  return Math.max(0, numberOr(entity && (entity.radius || entity.physicsBody?.radius), 0));
}

// A laden hull has to clear solid yard structures as well as parked ships.
// Keep the same nearest-obstacle steering and query only its local approach.
const haulContacts = [], haulBounds = [];
function loadedHaulGoal(state, entity, target) {
  const radius = trafficRadius(entity);
  const horizon = 6 * TRAFFIC_ROLES.ore_carrier.speed + radius;
  const nearby = queryNearbyPhysicalObstacles(state, entity.pos, horizon, haulContacts);
  let count = 0;
  for (const e of nearby) {
    if (e === entity || e === target || !e?.collides
        || (e.type !== 'ship' && e.type !== 'drone' && e.type !== 'fx')) continue;
    // A ship put to sleep out there neither moves nor has a body to hit. Two of them asleep on the refinery
    // run held a full barge between them for as long as the pilot stayed away.
    if (e.type !== 'fx' && !entityNeedsPhysics(e)) continue;
    const body = physicalObstacleBody(e, haulBounds, count, entity);
    if (!body) continue;
    if (body !== e) body.collides = true; // Only a detached dressing bound needs this flag.
    nearby[count++] = body;
  }
  nearby.length = count;
  const goal = avoidObstacle(entity, target.pos, nearby, radius - RUCKUS.radius);
  nearby.length = 0;
  return goal;
}

function ordinaryTrafficYieldCandidate(entity, allowUnstamped) {
  if (!entity || entity.alive === false || (entity.type !== 'ship' && entity.type !== 'drone')) return false;
  if (entity.isPlayer === true) return false;
  const data = entity.data || {};
  if (!allowUnstamped && typeof data.trafficRole !== 'string') return false;
  // Jobs, authored pocket actors and durable service routes already have a controller. Their
  // intent is not an ambient lane decision and must never be borrowed here.
  if (data.jobId || data.itinerary || data.claimDepotId || data.activityActorSlotId) return false;
  if (data.ai?.combatant === true || data.ai?.spawnContext === 'hostile') return false;
  return true;
}

/**
 * Give ordinary traffic an early, bounded shoulder when a faster player/ally closes from behind.
 * This writes only the existing flight intent; it never teleports a hull or edits velocity. The
 * side is geometry-first and hash-tied only for a perfectly centred approach, so replay order does
 * not choose a different lane. Returns true when the intent was changed.
 */
export function applyRearApproachYield(entity, approacher, intent, options = {}) {
  if (!intent || typeof intent !== 'object' || !entity?.pos || !approacher?.pos
    || entity === approacher || approacher.alive === false
    || (approacher.type !== 'ship' && approacher.type !== 'drone')) return false;
  if (!ordinaryTrafficYieldCandidate(entity, options.allowUnstamped === true)) return false;
  if (approacher.isPlayer !== true && approacher.team !== entity.team) return false;

  const dx = numberOr(approacher.pos.x) - numberOr(entity.pos.x);
  const dz = numberOr(approacher.pos.z) - numberOr(entity.pos.z);
  if (Math.abs(dx) > REAR_APPROACH_YIELD_LOOKAHEAD_WU || Math.abs(dz) > REAR_APPROACH_YIELD_LOOKAHEAD_WU) return false;
  const rot = numberOr(entity.rot, 0);
  const fx = Math.cos(rot), fz = Math.sin(rot);
  const rx = -fz, rz = fx;
  const ahead = dx * fx + dz * fz;
  const lateral = dx * rx + dz * rz;
  const distance = Math.hypot(dx, dz);
  const combinedRadius = trafficRadius(entity) + trafficRadius(approacher);
  const rearDistance = -ahead;
  if (!(rearDistance > Math.max(4, combinedRadius * 0.15))
    || !(distance <= REAR_APPROACH_YIELD_LOOKAHEAD_WU)
    || Math.abs(lateral) > combinedRadius + REAR_APPROACH_YIELD_LATERAL_MARGIN_WU) return false;

  const entityVelocity = entity.vel || {};
  const approacherVelocity = approacher.vel || {};
  const entityForwardSpeed = numberOr(entityVelocity.x) * fx + numberOr(entityVelocity.z) * fz;
  const approacherForwardSpeed = numberOr(approacherVelocity.x) * fx
    + numberOr(approacherVelocity.z) * fz;
  const closing = approacherForwardSpeed - entityForwardSpeed;
  if (!(closing > REAR_APPROACH_YIELD_MIN_CLOSING_WU_S)) return false;

  let side;
  if (Math.abs(lateral) > 1e-3) {
    // The approacher's current shoulder is positive/negative in the traffic hull's right basis;
    // take the opposite shoulder rather than crossing through the faster hull.
    side = lateral > 0 ? -1 : 1;
  } else {
    const seed = Number.isSafeInteger(options.seed) ? options.seed : 1;
    const low = Math.min(Number(entity.id) || 0, Number(approacher.id) || 0);
    const high = Math.max(Number(entity.id) || 0, Number(approacher.id) || 0);
    side = (hash32(seed, 'traffic-rear-yield', low, high) >>> 0) % 2 === 0 ? -1 : 1;
  }
  const strength = Math.max(REAR_APPROACH_YIELD_MIN_STRAFE,
    Math.min(REAR_APPROACH_YIELD_MAX_STRAFE,
      REAR_APPROACH_YIELD_MIN_STRAFE + (closing - REAR_APPROACH_YIELD_MIN_CLOSING_WU_S) / 80));
  const currentMoveX = numberOr(intent.moveX);
  // An existing evasive controller owns a deliberate opposite shoulder; do not fight it. A
  // neutral or same-side ambient route can borrow only the greater of its current and yield axes.
  if (Math.abs(currentMoveX) > 0.05 && Math.sign(currentMoveX) !== side) return false;
  if (options.traffic) {
    intent = options.traffic._currentRouteIntent(entity);
    if (!intent) return false;
  }
  intent.moveX = side * Math.max(Math.abs(currentMoveX), strength);
  return true;
}

export const trafficRoleOps = {
  // ── Role behaviors (spec §12.1) ────────────────────────────────────────────────────────────
  _ensureCivilianViolenceRing() {
    if (!this._violenceRing || this._violenceRing.length !== CIVILIAN_VIOLENCE_RING_CAP) {
      this._violenceRing = new Array(CIVILIAN_VIOLENCE_RING_CAP);
      for (let i = 0; i < CIVILIAN_VIOLENCE_RING_CAP; i++) {
        this._violenceRing[i] = { x: 0, z: 0, t: -Infinity, attackerId: null, victimId: null };
      }
    }
    if (this._violenceWrite == null) this._violenceWrite = 0;
    if (!this._violenceThreatScratch) {
      this._violenceThreatScratch = {
        entityId: null, x: 0, z: 0, untilSimT: 0, hold: false, slow: false,
      };
    }
  },

  _clearCivilianViolenceMemory() {
    this._ensureCivilianViolenceRing();
    this._lastCivilianAlarmAt = -Infinity;
    for (let i = 0; i < this._violenceRing.length; i++) {
      const slot = this._violenceRing[i];
      slot.x = 0;
      slot.z = 0;
      slot.t = -Infinity;
      slot.attackerId = null;
      slot.victimId = null;
      slot.wardId = null;
    }
    this._violenceWrite = 0;
    const list = this.state && this.state.traffic && this.state.traffic.freighters;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const rec = list[i];
        if (!rec) continue;
        rec.violenceAlarmed = false;
        rec.violenceResumeTargetId = null;
      }
    }
  },

  _recordViolence(x, z, attackerId, victimId, t, attacker, ward) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this._ensureCivilianViolenceRing();
    const slot = this._violenceRing[this._violenceWrite];
    slot.x = x;
    slot.z = z;
    slot.t = Number.isFinite(t) ? t : 0;
    this._lastCivilianAlarmAt = Math.max(this._lastCivilianAlarmAt ?? -Infinity, slot.t);
    slot.attackerId = attackerId == null ? null : attackerId;
    slot.victimId = victimId == null ? null : victimId;
    slot.wardId = null;
    if (ward?.pos && attacker?.type === 'ship' && attacker.pos && attacker !== ward) {
      slot.wardId = ward.id;
      slot.wardGeneration = ward.occupantGeneration;
      slot.bearingX = attacker.pos.x - ward.pos.x;
      slot.bearingZ = attacker.pos.z - ward.pos.z;
    }
    this._violenceWrite = (this._violenceWrite + 1) % CIVILIAN_VIOLENCE_RING_CAP;
  },

  _onCombatDamage(payload) {
    const p = payload || {};
    if (!(Number(p.applied) > 0)) return;
    // Scripted traffic-incident packets (drive impairment, scuttle) are internal mechanics, not
    // witnessed violence: recording them would panic nearby civilians and spill the victim's
    // causal manifest, which breaks the incident's own handoff binding.
    if (p.origin && typeof p.origin.kind === 'string' && p.origin.kind.startsWith('traffic_')) return;
    // The relief berth seeds pre-existing subsystem injuries through combat's damage owner.
    // That patient has not just been attacked: scattering the neighbouring shift from this
    // receipt makes its workers flee a friendly casualty as soon as the sector materializes.
    if (p.origin?.kind === 'choir_relief' && p.attackerId == null && p.sourceId == null) return;
    const attackerId = p.attackerId != null ? p.attackerId
      : p.sourceId != null ? p.sourceId
        : null;
    const victimId = p.targetId != null ? p.targetId : p.id;
    const state = this.state;
    const victim = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(victimId)
      : null;
    if (victim && victim.type && victim.type !== 'ship') return;
    const attacker = attackerId != null && state && state.entities
      ? state.entities.get(attackerId)
      : null;
    if (isSurvivalCohort(attacker) || isSurvivalCohort(victim)) return;
    let x = Number(p.pos && p.pos.x);
    let z = Number(p.pos && p.pos.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      const from = entityPos(attacker) || entityPos(victim);
      if (!from) return;
      x = from.x;
      z = from.z;
    }
    // A working hull that scrapes a rock, a crate or its neighbour has had an accident, not an attack. Read
    // as violence, one scrape at Helios made the whole harbour bolt at full burn into the next hull.
    // Nobody runs from a hull that hurt itself: a ship with no traffic job that clipped a rock was
    // recorded as its own attacker, and the workers round it bolted from a friend.
    const accident = (attacker != null && attacker === victim) || (p.origin?.kind === 'collision'
      && (!attacker || attacker.type !== 'ship' || isWorkingHull(attacker)));
    if (!accident) this._recordViolence(x, z, attackerId, victimId, Number.isFinite(state && state.simTime) ? state.simTime : 0, attacker, victim);
    // The spill names what landed: a whip-flung mass reads as the mass, not as gunfire.
    const cause = p.origin && typeof p.origin.kind === 'string' ? p.origin.kind : 'combat_damage';
    this._spillHaulerCargoFromViolence(victim, attacker, cause);
    if (victim && !accident) {
      this._broadcastCivilianDistress(victim, attacker, 'combat_damage');
    }
  },

  _combatAimedShipVictim(shooter, payload) {
    const p = payload || {};
    const data = shooter && shooter.data || {};
    const combatId = data.combat && data.combat.targetId;
    const activityId = data.ai && data.ai.activity && data.ai.activity.targetId;
    const raw = combatId != null ? combatId
      : activityId != null ? activityId
        : (p.targetId != null ? p.targetId : null);
    if (raw == null) return null;
    const state = this.state;
    const victim = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(raw)
      : null;
    if (!victim || victim.alive === false || victim.type !== 'ship') return null;
    return victim;
  },

  _onCombatFire(payload) {
    const p = payload || {};
    // Real weapons fire carries ownerId + muzzle origin. Synthetic empty-space fire does not.
    const ownerId = p.ownerId != null ? p.ownerId : null;
    const origin = p.origin || p.from;
    if (ownerId == null || !origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z)) return;
    const state = this.state;
    const shooter = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(ownerId)
      : null;
    if (!shooter || shooter.type !== 'ship') return;
    if (isSurvivalCohort(shooter)) return;
    const victim = this._combatAimedShipVictim(shooter, p);
    const sectorId = state && state.world && state.world.currentSectorId;
    const originInMemorial = pointInHeliosMemorial(sectorId, origin.x, origin.z);
    // Bare fire is ignored on the lanes. Shots whose muzzle is on the memorial disc
    // are the firefight reaching the array, even with no ship under the sights.
    if (!victim && !originInMemorial) return;
    if (victim && isSurvivalCohort(victim)) return;
    const t = Number.isFinite(state && state.simTime) ? state.simTime : 0;
    if (originInMemorial) this._recordViolence(origin.x, origin.z, ownerId, null, t);
    if (!victim) return;
    // Stamp the threatened hull, not the muzzle: witnesses (including the hull) sit in the 300 WU
    // bubble. Leave victimId empty so the existing combatant-skip still applies only to confirmed hits.
    const at = entityPos(victim) || origin;
    this._recordViolence(at.x, at.z, ownerId, null, t, shooter, victim);
    this._spillHaulerCargoFromViolence(victim, shooter, 'combat_fire');
    this._broadcastCivilianDistress(victim, shooter, 'combat_fire');
  },

  _findNearbyDisabledShip(state, tug, maxRadius = 1500) {
    if (!state || !tug || !tug.pos) return null;
    // Keep the live ship lane's first-wins order on ties. The search covers most
    // of a local traffic group and never needs stations, wrecks or a spatial sort.
    const ships = state.entityIndex || state.entityList?.length
      ? indexedShipLikeScan(state) : state.entities?.values() ?? [];
    let best = null;
    let bestDist2 = maxRadius * maxRadius;
    for (const ship of ships) {
      if (ship?.type !== 'ship' || ship.id === tug.id || ship.alive === false || !ship.pos) continue;
      const dx = ship.pos.x - tug.pos.x;
      const dz = ship.pos.z - tug.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDist2 && isShipDisabled(ship, state)) {
        bestDist2 = d2;
        best = ship;
      }
    }
    return best;
  },

  _broadcastCivilianDistress(caller, threatEnt, cause = 'threat') {
    if (!caller || !caller.pos) return null;
    const now = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
    const data = caller.data || (caller.data = {});
    if (data.lastDistressSimT && (now - data.lastDistressSimT < CIVILIAN_DISTRESS_COOLDOWN_S)) {
      return null;
    }
    data.lastDistressSimT = now;

    const callerPos = entityPos(caller);
    if (!callerPos) return null;
    const threatPos = entityPos(threatEnt);
    const radius = CIVILIAN_DISTRESS_RADIUS_WU;
    const radiusSq = radius * radius;

    const recipients = [];
    let routedToPlayer = false;

    const player = this.state && this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(this.state.playerId)
      : null;
    if (player && player.alive !== false && player.pos) {
      const pdx = player.pos.x - callerPos.x;
      const pdz = player.pos.z - callerPos.z;
      if (pdx * pdx + pdz * pdz <= radiusSq) {
        routedToPlayer = true;
        recipients.push(player.id);
      }
    }

    if (this.state && this.state.entities && typeof this.state.entities.forEach === 'function') {
      forEachLivingWorldActor(this.state, (ent) => {
        if (!ent || ent.id === caller.id || ent.alive === false || ent.type !== 'ship') return;
        if (ent.id === (this.state && this.state.playerId)) return;
        if (!ent.pos) return;
        const dx = ent.pos.x - callerPos.x;
        const dz = ent.pos.z - callerPos.z;
        if (dx * dx + dz * dz <= radiusSq) {
          recipients.push(ent.id);
        }
      });
    }

    const payload = {
      callerId: caller.id,
      callerRole: data.trafficRole || data.role || 'civilian',
      callerName: data.trafficLabel || caller.name || 'Civilian Craft',
      pos: { x: callerPos.x, z: callerPos.z },
      threatId: threatEnt ? threatEnt.id : null,
      cause,
      radius,
      routedToPlayer,
      recipients,
      simTime: now,
    };

    if (this.state && this.state.traffic) {
      this.state.traffic.lastDistressCall = payload;
    }

    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('distress:call', payload);
      if (routedToPlayer) {
        this.bus.emit('comms:message', {
          sender: payload.callerName,
          channel: 'distress',
          text: `MAYDAY: Under attack near (${Math.round(callerPos.x)}, ${Math.round(callerPos.z)})! Requesting immediate assistance!`,
          callerId: caller.id,
          pos: payload.pos,
        });
      }
    }

    return payload;
  },

  /**
   * Route-hold mayday (npcJobsRuntime._holdForRouteThreat): a worker parked in a hot lane cries
   * for help on a bounded cadence. No combat fire may ever land, so traffic's violence
   * broadcasts never fire for it. Reshape that cry into the exact lastDistressCall shape
   * _broadcastCivilianDistress produces (cause 'route_hold') so the nearest rescue craft
   * dispatches through the ordinary _findNearbyRescueTarget path and _stepRescue can track the
   * caller live. Stamps the caller's lastDistressSimT like a real broadcast, which is the
   * freshness signal the rescue stand-down bound reads.
   */
  _onNpcJobDistress(p) {
    const state = this.state;
    if (!state || !state.traffic) return null;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const caller = p.hullId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(p.hullId)
      : null;
    const data = caller ? (caller.data || (caller.data = {})) : null;
    const pos = caller && caller.pos
      ? { x: caller.pos.x, z: caller.pos.z }
      : (p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z)
        ? { x: p.pos.x, z: p.pos.z }
        : null);
    if (!pos) return null;
    if (data) data.lastDistressSimT = now;
    const payload = {
      callerId: caller ? caller.id : (p.hullId != null ? p.hullId : null),
      callerRole: (data && (data.trafficRole || data.role)) || p.kind || 'civilian',
      callerName: (data && data.trafficLabel) || (caller && caller.name) || 'Civilian Craft',
      pos,
      threatId: p.threatId != null ? p.threatId : null,
      cause: 'route_hold',
      radius: CIVILIAN_DISTRESS_RADIUS_WU,
      routedToPlayer: false,
      recipients: [],
      simTime: now,
    };
    state.traffic.lastDistressCall = payload;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('distress:call', payload);
    }
    return payload;
  },

  _civilianHaulerRole(entity, rec) {
    const role = (rec && rec.role)
      || (entity && entity.data && (entity.data.trafficRole || entity.data.jobKind || entity.data.role))
      || '';
    if (CIVILIAN_HAULER_DUMP_ROLES.has(role)) return role;
    // The Stormshift receiving tender is a finite-work hauler: damage must dislodge a real
    // recoverable unit through the Anvil spill receipt, not silently preserve the lot.
    // Scoped to the authored work itinerary so a lookalike role cannot opt itself in.
    if (role === 'stormshift_receiver'
      && (entity.data?.itinerary || rec?.itinerary)?.kind === 'anvil_work') return role;
    if (entity && entity.data && entity.data.activityActorSlotId === CERES_AMBUSH_HAULER_SLOT_ID) {
      return 'hauler';
    }
    return '';
  },

  _trafficRecordFor(entity) {
    if (!entity) return null;
    const list = this.state && this.state.traffic && this.state.traffic.freighters;
    if (!Array.isArray(list)) return null;
    for (let i = 0; i < list.length; i++) {
      const rec = list[i];
      if (rec && rec.id === entity.id) return rec;
    }
    return null;
  },

  _spillHaulerCargoFromViolence(hauler, attacker, cause = 'combat_damage') {
    if (!hauler || hauler.alive === false || hauler.type !== 'ship') return null;
    if (attacker && attacker.id === hauler.id) return null;
    if (isSurvivalCohort(hauler) || isSurvivalCohort(attacker)) return null;
    const data = hauler.data || (hauler.data = {});
    if (data.violenceCargoSpilled === true) return null;
    const rec = this._trafficRecordFor(hauler);
    if (!this._civilianHaulerRole(hauler, rec)) return null;
    let current = data.cargoManifest || (rec && rec.manifest) || null;
    if (!validCausalManifest(current)) {
      // A known empty finite hold is not legacy unknown cargo; never synthesize a replacement lot.
      const finiteItinerary = data.itinerary || rec?.itinerary;
      if (current != null || finiteItinerary?.kind === 'anvil_work' || finiteItinerary?.kind === 'vesta_winnow_recovery') return null;
      if (data.cargo && typeof data.cargo === 'object') {
        const lines = Object.entries(data.cargo)
          .filter(([id, q]) => typeof id === 'string' && Number.isSafeInteger(q) && q > 0)
          .map(([commodityId, qty]) => ({ commodityId, qty }));
        if (lines.length > 0) {
          const totalQty = lines.reduce((sum, l) => sum + l.qty, 0);
          current = { manifestId: `manifest_${hauler.id}`, lines, totalQty };
        }
      }
      if (!validCausalManifest(current) && (rec?.carrying || data.carrying)) {
        current = {
          manifestId: `manifest_${hauler.id}`,
          lines: [{ commodityId: AMBUSH_LOADED_HAULER_COMMODITY_ID, qty: AMBUSH_LOADED_HAULER_QTY }],
          totalQty: AMBUSH_LOADED_HAULER_QTY,
        };
      }
    }
    if (!validCausalManifest(current)) return null;
    const line = current.lines.find((row) => row && row.qty > 0);
    if (!line) return null;
    const dump = Math.min(line.qty, Math.max(1, Math.floor(line.qty * 0.25) || 1));
    const pos = entityPos(hauler);
    if (!pos) return null;
    const rot = Number.isFinite(hauler.rot) ? hauler.rot : 0;
    const clear = Math.max(0, Number(hauler.radius) || 0) + HAULER_SPILL_POD_RADIUS;
    const vx = Number.isFinite(hauler.vel && hauler.vel.x) ? hauler.vel.x : 0;
    const vz = Number.isFinite(hauler.vel && hauler.vel.z) ? hauler.vel.z : 0;
    // Ownership truth: the pod names who lost it — owner hull identity, operating faction, and
    // the route the hauler was flying — so scooping the pod and hailing the carrier tell the
    // same story. Manifests carry no route fields; the itinerary/target id stand in.
    const itinerary = data.itinerary || (rec && rec.itinerary) || {};
    const originStationId = itinerary.originStationId || null;
    const destinationStationId = itinerary.destinationStationId
      || stationIdentity(rec && rec.targetId ? this.state.entities.get(rec.targetId) : null)
      || null;
    const pod = spawnJettisonedCargoPod(this.state, {
      pos: { x: pos.x - Math.cos(rot) * clear, z: pos.z - Math.sin(rot) * clear },
      vel: { x: vx * HAULER_SPILL_VEL_FRACTION, z: vz * HAULER_SPILL_VEL_FRACTION },
      radius: HAULER_SPILL_POD_RADIUS,
      commodityId: line.commodityId,
      amount: dump,
      unitMass: 0.8,
      factionId: hauler.factionId || data.factionId || 'faction_free',
      ownerId: hauler.id,
      ownerName: data.name || hauler.name || hauler.id,
      originId: originStationId,
      destinationId: destinationStationId,
    }, this.helpers);
    if (!pod) return null;
    if (pod.data) {
      pod.data.manifestId = current.manifestId || null;
      pod.data.ownerRecordId = (rec && rec.worldRecordId) || null;
      pod.data.carrierRole = (rec && rec.role) || hauler.role || 'hauler';
      // The pod remembers what actually dislodged it — gunfire, a flung mass, or raw panic —
      // so a scoop-and-hail read matches the event that made it.
      pod.data.spillCause = cause;
      pod.data.attackerId = (attacker && attacker.id) || null;
    }
    data.violenceCargoSpilled = true;
    data.cargoDumped = true;
    data.carrying = false;
    if (rec) {
      rec.cargoDumped = true;
      rec.carrying = false;
    }
    if (data.cargo && data.cargo[line.commodityId] != null) {
      data.cargo[line.commodityId] = Math.max(0, data.cargo[line.commodityId] - dump);
    }
    const nextLines = current.lines
      .map((row) => {
        if (row !== line) return { ...row };
        return { ...row, qty: row.qty - dump };
      })
      .filter((row) => row.qty > 0);
    let totalQty = 0;
    for (let i = 0; i < nextLines.length; i++) totalQty += nextLines[i].qty;
    this._setTrafficManifest(hauler, rec, { ...current, lines: nextLines, totalQty });
    this._recordAnvilSpill(hauler, pod, current, dump);
    const t = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('freight:cargoSpilled', {
        carrierId: hauler.id,
        ownerId: hauler.id,
        ownerName: data.name || hauler.name || hauler.id,
        factionId: hauler.factionId || data.factionId || 'faction_free',
        attackerId: (attacker && attacker.id) || null,
        entityId: hauler.id,
        manifestId: current.manifestId || null,
        cause,
        commodityId: line.commodityId,
        qty: dump,
        podCount: 1,
        podIds: [pod.id],
        t,
      });
    }
    return pod;
  },

  _stampMemorialTouristFlee(e, rec) {
    if (rec) rec.civilianReaction = 'flee';
    if (!e || !e.data) return;
    e.data.civilianReaction = 'flee';
    e.data.memorialScatter = true;
    if (!e.data.ai || typeof e.data.ai !== 'object') e.data.ai = {};
    e.data.ai.fsm = 'flee';
    e.data.ai.state = 'flee';
  },

  // The array is wider than the 300-unit lane bubble. A sightseer on the memorial
  // still hears a shot at the far edge of the disc.
  _memorialZoneViolence(entity, now) {
    const ring = this._violenceRing;
    if (!ring) return null;
    const sectorId = this.state && this.state.world && this.state.world.currentSectorId;
    const selfId = entity && entity.id;
    let best = null;
    let bestT = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const row = ring[i];
      if (!row || now - row.t > CIVILIAN_ALARM_TTL_S) continue;
      if (selfId != null && selfId === row.attackerId) continue;
      if (!pointInHeliosMemorial(sectorId, row.x, row.z)) continue;
      if (row.t >= bestT) {
        bestT = row.t;
        best = row;
      }
    }
    return best;
  },

  _emitCivilianViolenceFlee(entity) {
    if (!entity || !entity.data) return false;
    if (entity.data.violenceFleeEmitted === true) return false;
    entity.data.violenceFleeEmitted = true;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('ai:flee', {
        entityId: entity.id,
        reason: 'civilian-violence',
      });
    }
    return true;
  },

  _onLawIncidentOpened(payload) {
    const p = payload || {};
    const attackerId = p.attackerId != null ? p.attackerId : null;
    const victimId = p.victimId != null ? p.victimId : p.targetId;
    const state = this.state;
    const attacker = attackerId != null && state && state.entities
      ? state.entities.get(attackerId)
      : null;
    const victim = victimId != null && state && state.entities
      ? state.entities.get(victimId)
      : null;
    if (isSurvivalCohort(attacker) || isSurvivalCohort(victim)) return;
    const from = entityPos(attacker) || entityPos(victim);
    if (!from) return;
    this._recordViolence(
      from.x,
      from.z,
      attackerId,
      victimId,
      Number.isFinite(state && state.simTime) ? state.simTime : 0, attacker, victim,
    );
  },

  _nearbyViolence(entity, now) {
    const pos = entity && entity.pos;
    const ring = this._violenceRing;
    if (!pos || !ring) return null;
    const id = entity.id;
    let best = null;
    let bestD2 = CIVILIAN_VIOLENCE_RADIUS_SQ;
    for (let i = 0; i < ring.length; i++) {
      const row = ring[i];
      if (!row || now - row.t > CIVILIAN_ALARM_TTL_S) continue;
      if (id === row.attackerId) continue;
      const dx = pos.x - row.x;
      const dz = pos.z - row.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = row;
      }
    }
    return best;
  },

  _pickFleeStation(entity, stations, fleeAim, currentTargetId) {
    if (!entity || !entity.pos || !stations || stations.length === 0) return null;
    const fx = Math.cos(fleeAim);
    const fz = Math.sin(fleeAim);
    let best = null;
    let bestScore = -Infinity;
    let bestOther = null;
    let bestOtherScore = -Infinity;
    for (let i = 0; i < stations.length; i++) {
      const station = stations[i];
      if (!station || !station.pos || station.alive === false) continue;
      const dx = station.pos.x - entity.pos.x;
      const dz = station.pos.z - entity.pos.z;
      const dist = Math.hypot(dx, dz);
      if (!(dist > 1)) continue;
      const score = (dx * fx + dz * fz) / dist;
      if (score > bestScore) {
        bestScore = score;
        best = station;
      }
      if (station.id !== currentTargetId && score > bestOtherScore) {
        bestOtherScore = score;
        bestOther = station;
      }
    }
    return bestOther || best;
  },

  /**
   * Civilians inside 300 WU of a recorded hit/incident. Haulers run; workers hold; a towing hull
   * keeps the load and leaves slowly. Live jobs go through npcJobs interrupt/resume — never direct steering.
   * Returns true only when this owner wrote ambient intent for the tick.
   */
  _reactCivilianViolence(e, rec, stations, state) {
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    // An empty or expired ring cannot change a quiet pilot's route. A
    // previous alarm still gets one last turn to release its job or brake.
    if (now - (this._lastCivilianAlarmAt ?? -Infinity) > CIVILIAN_ALARM_TTL_S
        && !rec?.violenceAlarmed && !e.data?.violenceAlarmed) return false;
    const roleName = (rec && rec.role) || (e.data && (e.data.trafficRole || e.data.jobKind || e.data.role)) || '';
    const doesFlee = CIVILIAN_ALARM_FLEE_ROLES.has(roleName);
    const doesHold = CIVILIAN_ALARM_HOLD_ROLES.has(roleName);
    if (!doesFlee && !doesHold) return false;
    if (isSurvivalCohort(e)) return false;

    const sectorId = state.world && state.world.currentSectorId;
    let hit = this._nearbyViolence(e, now);
    if (roleName === 'tourist' && e.pos && pointInHeliosMemorial(sectorId, e.pos.x, e.pos.z)) {
      const memorialHit = this._memorialZoneViolence(e, now);
      if (memorialHit) hit = memorialHit;
    }
    // A barge with its hold full cannot bolt from the raid that came for it. Firing its pulse plate
    // put it 3 km off within 15 s, before the pilot could do anything about the raiders.
    if (e.data?.openingRaidAdoption) hit = null;
    const jobId = e.data && e.data.jobId;
    const jobs = this.helpers && this.helpers.npcJobs;
    const carrying = !!((rec && rec.carrying)
      || (e.data?.cargoManifest?.totalQty > 0)
      || (rec && rec.manifest && rec.manifest.totalQty > 0));

    if (!hit) {
      const alarmed = (rec && rec.violenceAlarmed) || (e.data && e.data.violenceAlarmed);
      if (alarmed) {
        if (rec) rec.violenceAlarmed = false;
        if (e.data) {
          e.data.violenceAlarmed = false;
          e.data.violenceFleeEmitted = false;
          if (e.data.memorialScatter) {
            e.data.memorialScatter = false;
            if (e.data.ai) {
              if (e.data.ai.fsm === 'flee') delete e.data.ai.fsm;
              if (e.data.ai.state === 'flee') delete e.data.ai.state;
            }
          }
        }
        if (jobId && jobs && typeof jobs.resume === 'function') jobs.resume(jobId);
        const resumeId = rec ? rec.violenceResumeTargetId : null;
        if (rec) rec.violenceResumeTargetId = null;
        if (!jobId && resumeId != null) {
          const prev = state.entities && typeof state.entities.get === 'function'
            ? state.entities.get(resumeId)
            : null;
          if (prev && prev.alive !== false && rec) rec.targetId = resumeId;
        }
        const intent = !jobId && this._currentRouteIntent(e);
        if (intent) intent.brake = false;
      }
      return false;
    }

    const hold = doesHold && !carrying;
    const alreadyAlarmed = (rec && rec.violenceAlarmed) || (e.data && e.data.violenceAlarmed);
    const memorialScatter = roleName === 'tourist'
      && !!(e.pos && pointInHeliosMemorial(sectorId, e.pos.x, e.pos.z))
      && pointInHeliosMemorial(sectorId, hit.x, hit.z);
    if (memorialScatter) this._stampMemorialTouristFlee(e, rec);
    if (doesFlee && !hold && !alreadyAlarmed) this._emitCivilianViolenceFlee(e);
    const threatEnt = hit.attackerId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(hit.attackerId)
      : null;
    this._broadcastCivilianDistress(e, threatEnt, 'threat_alarm');
    const threatPos = entityPos(threatEnt);
    const hx = threatPos ? threatPos.x : hit.x;
    const hz = threatPos ? threatPos.z : hit.z;
    const untilSimT = now + CIVILIAN_ALARM_TTL_S;
    if (jobId) {
      if (jobs && typeof jobs.interrupt === 'function') {
        const threat = this._violenceThreatScratch;
        // Only an attacker is something to run from. With none, the hurt hull stood in as the threat:
        // workers bolted from a friend flung past them, and a struck worker fled from itself.
        threat.entityId = hit.attackerId;
        threat.x = hx;
        threat.z = hz;
        threat.untilSimT = untilSimT;
        threat.hold = hold;
        threat.slow = carrying;
        jobs.interrupt(jobId, threat);
      }
      if (rec) rec.violenceAlarmed = true;
      if (e.data) e.data.violenceAlarmed = true;
      return false;
    }

    if (rec) rec.violenceAlarmed = true;
    if (e.data) e.data.violenceAlarmed = true;
    if (hold) {
      const aim = (e.data && e.data.intent && Number.isFinite(e.data.intent.aimAngle))
        ? e.data.intent.aimAngle
        : (e.rot || 0);
      this._routeIntent(e, 0, 0, false, aim, true);
      return true;
    }

    const dx = (e.pos && e.pos.x || 0) - hx;
    const dz = (e.pos && e.pos.z || 0) - hz;
    let aim = Math.atan2(dz, dx);
    if (!Number.isFinite(aim) || (dx === 0 && dz === 0)) {
      aim = ((hash32(e.id, 'civilian-alarm') >>> 0) / 4294967296) * Math.PI * 2;
    }

    // Role & Class Behavioral Variety
    if (roleName === 'miner' || roleName === 'ore_carrier' || roleName === 'prospector') {
      const reaction = carrying ? 'flee_with_load' : 'flee_alarmed';
      if (rec) {
        rec.civilianReaction = reaction;
        if (carrying) rec.fleeingWithLoad = true;
      }
      if (e.data) {
        e.data.civilianReaction = reaction;
        if (carrying) e.data.fleeingWithLoad = true;
      }
      if (stations && stations.length > 1 && rec && !rec.worldSiteRoute && !rec.claimTravelRoute) {
        if (rec.violenceResumeTargetId == null) rec.violenceResumeTargetId = rec.targetId;
        const dest = this._pickFleeStation(e, stations, aim, rec.targetId);
        if (dest && dest.id !== rec.targetId) rec.targetId = dest.id;
      }
      this._routeIntent(e, 0, 1, true, aim, false);
      return true;
    }

    if (roleName === 'courier') {
      const reaction = 'dodge_aggressive';
      if (rec) rec.civilianReaction = reaction;
      if (e.data) e.data.civilianReaction = reaction;
      const jinkPhase = (now * 6) + (((e.id * 17) ^ 0x5a) % 31);
      const lateralStrafe = Math.sin(jinkPhase) > 0 ? 1 : -1;
      const jinkAim = aim + Math.sin(jinkPhase * 0.7) * 0.65;
      this._routeIntent(e, lateralStrafe, 1, true, jinkAim, false);
      return true;
    }

    if (CIVILIAN_HAULER_DUMP_ROLES.has(roleName)) {
      // CH-61: the same stimulus does not always land the same way. A cocky pilot
      // keeps the load and just runs; everyone else (and any untemperamented hull)
      // dumps as before.
      const pilotDef = pilotPersonalityDef(state, e);
      if (pilotDef && pilotDef.dumpOnViolence === false) {
        const reaction = 'hold_cargo_flee';
        if (rec) rec.civilianReaction = reaction;
        if (e.data) e.data.civilianReaction = reaction;
        this._routeIntent(e, 0, 1, !carrying, aim, false);
        return true;
      }
      const reaction = 'dump_cargo';
      if (rec) rec.civilianReaction = reaction;
      if (e.data) e.data.civilianReaction = reaction;
      // A panic dump before any hit lands is the hauler's own jettison, not battle damage.
      this._spillHaulerCargoFromViolence(e, threatEnt, 'panic_jettison');
      if (stations && stations.length > 1 && rec && !rec.worldSiteRoute && !rec.claimTravelRoute) {
        if (rec.violenceResumeTargetId == null) rec.violenceResumeTargetId = rec.targetId;
        const dest = this._pickFleeStation(e, stations, aim, rec.targetId);
        if (dest && dest.id !== rec.targetId) rec.targetId = dest.id;
      }
      this._routeIntent(e, 0, 1, true, aim, false);
      return true;
    }

    if (roleName === 'tug') {
      const reaction = 'assist_disabled';
      if (rec) rec.civilianReaction = reaction;
      if (e.data) e.data.civilianReaction = reaction;
      const disabled = this._findNearbyDisabledShip(state, e, 1500);
      if (disabled && disabled.pos) {
        if (rec) rec.assistingShipId = disabled.id;
        if (e.data) e.data.assistingShipId = disabled.id;
        const tdx = disabled.pos.x - (e.pos && e.pos.x || 0);
        const tdz = disabled.pos.z - (e.pos && e.pos.z || 0);
        const dist = Math.hypot(tdx, tdz);
        if (dist < 60) {
          this._routeIntent(e, 0, 0, false, Math.atan2(tdz, tdx), true);
        } else {
          this._routeIntent(e, 0, 1, false, Math.atan2(tdz, tdx), false);
        }
      } else {
        this._routeIntent(e, 0, 0, false, e.rot || 0, true);
      }
      return true;
    }

    if (roleName === 'tourist') {
      if (memorialScatter) {
        this._stampMemorialTouristFlee(e, rec);
        this._routeIntent(e, 0, 1, true, aim, false);
        return true;
      }
      const reaction = 'scenic_loiter';
      if (rec) rec.civilianReaction = reaction;
      if (e.data) e.data.civilianReaction = reaction;
      this._routeIntent(e, 0, 0, false, aim, true);
      return true;
    }

    if (doesFlee && stations && stations.length > 1 && !rec.worldSiteRoute && !rec.claimTravelRoute) {
      if (rec.violenceResumeTargetId == null) rec.violenceResumeTargetId = rec.targetId;
      const dest = this._pickFleeStation(e, stations, aim, rec.targetId);
      if (dest && dest.id !== rec.targetId) rec.targetId = dest.id;
    }
    this._routeIntent(e, 0, 1, !carrying, aim, false);
    return true;
  },

  // Patrols orbit a station on a slow circular track — a readable "on duty" presence.
  _stepOrbit(e, rec, stations, dt) {
    const station = stations[0];
    if (!station) { this._routeIntent(e, 0, 0, false, e.rot); return; }
    const R = Math.max(TRAFFIC_COURSE.orbitWu,
      trafficRadius(station) + trafficRadius(e) + TRAFFIC_COURSE.orbitClearanceWu);
    const rate = Math.min(TRAFFIC_COURSE.orbitRate, TRAFFIC_ROLES.patrol.speed / R);
    rec.orbitPhase = (rec.orbitPhase || 0) + dt * rate;
    const tx = station.pos.x + Math.cos(rec.orbitPhase) * R;
    const tz = station.pos.z + Math.sin(rec.orbitPhase) * R;
    const dx = tx - e.pos.x, dz = tz - e.pos.z;
    this._driveTrafficLeg(e, station, Math.hypot(dx, dz), Math.atan2(dz, dx), false, false, true);
  },

  // Pirates/raiders flee from the nearest hostile (the player) — they raid weak targets but bolt
  // when outmatched. Distinct from combat AI: they never engage, they disengage.
  _stepFlee(e, rec, stations, state) {
    const player = state.entities.get(state.playerId);
    if (player && player.alive) {
      const dx = e.pos.x - player.pos.x, dz = e.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 500) { // flee directly away from the player
        const aim = Math.atan2(dz, dx);
        this._routeIntent(e, 0, 1, true, aim); // boost away
        return;
      }
    }
    // no threat: loiter toward a station
    const station = stations[Math.floor((rec._fleeIdx == null ? (rec._fleeIdx = 0) : rec._fleeIdx))];
    const tgt = station || stations[0];
    if (!tgt) { this._routeIntent(e, 0, 0, false, e.rot); return; }
    const aim = Math.atan2(tgt.pos.z - e.pos.z, tgt.pos.x - e.pos.x);
    this._routeIntent(e, 0, 1, false, aim);
  },

  // Miners seek asteroids, "mine" (orbit the rock), then haul the ore to a station. Distinct from
  // haulers: their target is an asteroid, not a station, until they return to dock.
  _stepMiner(e, rec, stations, state) {
    if (rec.carrying) {
      // return to a station to offload, then seek a new rock
      const tgt = state.entities.get(rec.targetId);
      if (tgt && tgt.type === 'station' && tgt.alive) {
        const dist = Math.hypot(tgt.pos.x - e.pos.x, tgt.pos.z - e.pos.z);
        if (dist < DOCK_RANGE) { rec.carrying = false; rec.targetId = this._pickAsteroid(state) || this._pickStation(stations).id; rec.waitT = 2; this._routeIntent(e, 0, 0, false, e.rot); return; }
        this._routeIntent(e, 0, 1, false, Math.atan2(tgt.pos.z - e.pos.z, tgt.pos.x - e.pos.x)); return;
      }
      rec.targetId = this._pickStation(stations).id; return;
    }
    let rock = this._resolveAsteroid(state, rec.targetId);
    if (!rock || rock.type !== 'asteroid' || !rock.alive) {
      rec.targetId = this._pickAsteroid(state) || this._pickStation(stations).id;
      rock = this._resolveAsteroid(state, rec.targetId);
    }
    if (!rock) { this._routeIntent(e, 0, 0, false, e.rot); return; }
    const dist = Math.hypot(rock.pos.x - e.pos.x, rock.pos.z - e.pos.z);
    if (dist < 40) {
      if (rock.fieldResident) {
        promoteAsteroidFieldRock(state, rock.id, this.helpers, 'npc-mine');
      }
      rec.carrying = true; rec.targetId = this._pickStation(stations).id; rec.waitT = 1.5; this._routeIntent(e, 0, 0, false, e.rot); return;
    }
    this._routeIntent(e, 0, 1, false, Math.atan2(rock.pos.z - e.pos.z, rock.pos.x - e.pos.x));
  },

  // The count outlives the bark. One row per manifest, capped, on the traffic save.
  _rememberHeliosFreightTally(entity, manifest, commodityId) {
    const row = normalizeHeliosFreightTally({
      manifestId: manifest && manifest.manifestId,
      carrierWorldRecordId: entity && entity.data && entity.data.worldRecordId,
      commodityId,
      totalQty: manifest && manifest.totalQty,
      destinationId: 'station_helios',
      simTime: this.state && this.state.simTime,
    });
    if (!row || !this.state || !this.state.traffic) return;
    const bag = this.state.traffic;
    const prior = Array.isArray(bag.heliosFreightTallies) ? bag.heliosFreightTallies : [];
    if (prior.some((item) => item && item.manifestId === row.manifestId)) return;
    const next = prior.concat(row);
    bag.heliosFreightTallies = next.length > HELIOS_TALLY_LEDGER_CAP
      ? next.slice(next.length - HELIOS_TALLY_LEDGER_CAP) : next;
  },

  // The count is the start of the fact. Delivery and loss close it once, and neither
  // overwrites the other: a docked hold that is later destroyed was already off the barge,
  // and a lost hold does not become a delivery because a later hull reuses the id.
  _noteHeliosFreightDisposition(manifestId, disposition) {
    if (disposition !== 'delivered' && disposition !== 'lost') return false;
    if (!this.state || !this.state.traffic || typeof manifestId !== 'string' || !manifestId) return false;
    const rows = this.state.traffic.heliosFreightTallies;
    if (!Array.isArray(rows)) return false;
    const row = rows.find((item) => item && item.manifestId === manifestId);
    if (!row || heliosFreightDisposition(row.disposition) !== 'counted') return false;
    row.disposition = disposition;
    row.dispositionSimTime = Number(this.state.simTime) || 0;
    return true;
  },

  // Robbed and destroyed are the two opening-raid outcomes that take the counted hold.
  // Defended and flying on leave the ore on the barge, so the row stays counted until a
  // real dock or a later loss. Another shape cannot close a Helios tally.
  _onOpeningRaidFreightResolved(payload) {
    if (!payload || payload.shape !== 'opening_hauler_raid') return false;
    if (payload.outcome !== 'robbed' && payload.outcome !== 'hauler_destroyed') return false;
    const causality = payload.causality;
    const manifestId = causality && typeof causality.manifestId === 'string'
      ? causality.manifestId : '';
    return this._noteHeliosFreightDisposition(manifestId, 'lost');
  },

  // The Helios freight spine counts every laden hull at its tally post before the berth: the seam's
  // ore crosses the opening neighbourhood as real freight instead of slipping off behind the rock.
  _heliosTallyPoint() {
    if (this._heliosTallyPos !== undefined) return this._heliosTallyPos;
    const poi = (SECTOR_ANCHORS.sector_helios_prime?.pois || []).find((row) => row.id === 'poi_helios_tally');
    this._heliosTallyPos = poi ? sectorLocalToGlobalForSector(poi.pos, 'sector_helios_prime') : null;
    return this._heliosTallyPos;
  },

  // One existing hull runs seam -> loose ore -> refinery. Collection consumes the actual pickup;
  // a player taking/towing it first leaves the barge empty, and a killed barge spills its real hold.
  _stepHeliosOreCarrier(entity, rec, stations, state) {
    const refinery = stations.find((station) => stationIdentity(station) === 'station_helios');
    if (!refinery) return;
    const current = entity.data.cargoManifest || rec.manifest;
    const loaded = current?.totalQty > 0;
    rec.carrying = loaded;
    const steer = (target, reach, around = false) => {
      const distance = Math.hypot(target.pos.x - entity.pos.x, target.pos.z - entity.pos.z);
      const goal = around ? loadedHaulGoal(state, entity, target) : target.pos;
      const dx = goal.x - entity.pos.x, dz = goal.z - entity.pos.z;
      const span = Math.max(1, Math.hypot(dx, dz));
      const close = distance <= reach;
      const aim = Math.atan2(dz, dx);
      const propulsion = resolvePropulsionProfile(entity, state);
      // A settled chip keeps its spawn-kick `vel` field after the body stops; leading on that stale
      // number had the barge crawl at ~5 WU/s toward a chip 150 WU off. Lead on observed motion.
      const leadCap = TRAFFIC_ROLES.ore_carrier.speed / Math.max(TRAFFIC_ROLES.ore_carrier.speed, Math.hypot(target.vel?.x || 0, target.vel?.z || 0));
      let leadX = (target.vel?.x || 0) * leadCap, leadZ = (target.vel?.z || 0) * leadCap;
      if (target.type === 'pickup') {
        const seen = rec.chipTrack;
        const dtSeen = seen && seen.id === target.id ? state.simTime - seen.t : 0;
        leadX = dtSeen > 0 ? (target.pos.x - seen.x) / dtSeen : 0;
        leadZ = dtSeen > 0 ? (target.pos.z - seen.z) / dtSeen : 0;
        rec.chipTrack = { id: target.id, x: target.pos.x, z: target.pos.z, t: state.simTime };
      }
      if (propulsion.family === DRIVE_FAMILIES.PULSE_PLATE) {
        // The Ironback's brake fires its pulse plate. A cargo approach uses its ordinary
        // precision thrusters instead: ask for a local velocity correction, never a pose snap.
        const decel = Math.max(1, propulsion.rcsReverseAccel);
        const speed = close ? 0 : Math.min(TRAFFIC_ROLES.ore_carrier.speed,
          Math.sqrt(2 * decel * Math.max(0, distance - reach * 0.6)));
        const vx = leadX + dx / span * speed - (entity.vel?.x || 0);
        const vz = leadZ + dz / span * speed - (entity.vel?.z || 0);
        const c = Math.cos(entity.rot || 0), s = Math.sin(entity.rot || 0);
        const forward = vx * c + vz * s;
        const side = -vx * s + vz * c;
        // Forward throttle also asks the drive's governor for that fraction of combat speed, so a
        // bare correction settles short of the asked speed (19 of 22). Ask for the speed too.
        const wanted = (leadX + dx / span * speed) * c + (leadZ + dz / span * speed) * s;
        const correction = forward / Math.max(1, forward < 0 ? propulsion.rcsReverseAccel : propulsion.rcsForwardAccel);
        const throttle = Math.max(-1, Math.min(1, forward > 0
          ? Math.max(correction, wanted / Math.max(1, propulsion.combatSpeed || entity.maxSpeed || 100))
          : correction));
        const strafe = Math.max(-1, Math.min(1, side / Math.max(1, propulsion.rcsStrafeAccel)));
        this._routeIntent(entity, strafe, throttle, false, aim, false);
        return close;
      }
      const brakeAccel = Math.max(1, propulsion.reverseAccel || 0, (propulsion.mainAccel || 0) * 0.72);
      const closing = Math.max(0, ((entity.vel?.x || 0) * dx + (entity.vel?.z || 0) * dz) / span);
      const brake = close || Math.cos(aim - (entity.rot || 0)) < 0.85
        || closing * closing / (2 * brakeAccel) >= distance - reach;
      const speed = Math.min(TRAFFIC_ROLES.ore_carrier.speed,
        Math.sqrt(2 * brakeAccel * Math.max(0, distance - reach)));
      const throttle = Math.max((propulsion.assist?.deadInput || 0.025) + 0.001,
        speed / Math.max(1, propulsion.combatSpeed || entity.maxSpeed || 100));
      this._routeIntent(entity, 0, brake ? 0 : Math.min(1, throttle), false, aim, brake);
      return close;
    };
    if (loaded) {
      const tally = this._heliosTallyPoint();
      if (tally && rec.tallyManifestId !== current.manifestId) {
        rec.targetId = refinery.id;
        const at = steer({ pos: tally }, HELIOS_TALLY_REACH, true);
        const drift = Math.hypot(entity.vel?.x || 0, entity.vel?.z || 0);
        if (!at || drift > HELIOS_TALLY_STILL) {
          rec.tallyHoldSince = null;
          return;
        }
        if (rec.tallyHoldSince == null) rec.tallyHoldSince = state.simTime;
        if (state.simTime - rec.tallyHoldSince < HELIOS_TALLY_COUNT_S) return;
        rec.tallyManifestId = current.manifestId;
        rec.tallyHoldSince = null;
        const line = current.lines.find((row) => row && row.qty > 0);
        this._rememberHeliosFreightTally(entity, current, line && line.commodityId);
        this.bus.emit('traffic:freightTallied', {
          carrierId: entity.id, worldRecordId: entity.data.worldRecordId || null,
          manifestId: current.manifestId, totalQty: current.totalQty,
          commodityId: line && line.commodityId || null,
          destinationId: 'station_helios',
        });
        return;
      }
      rec.targetId = refinery.id;
      if (steer(refinery, (refinery.radius || 0) + DOCK_RANGE, true)
        && this._emitArrival(entity, rec, refinery, { manifest: current })) {
        this._setTrafficManifest(entity, rec,
          this._buildMinerManifest(entity, rec.dockSeq, null, 0, 'ore_carrier'));
        rec.carrying = false;
      }
      return;
    }
    const player = state.entities.get(state.playerId);
    let pickup = null, nearest = Infinity;
    forEachJobInteractable(state, (candidate) => {
      if (candidate?.type !== 'pickup' || candidate.alive === false || !candidate.pos
        || candidate.data?.npcMiningSource?.fieldId !== 'f_helios_starter'
        || !(candidate.data.amount > 0) || !candidate.data.commodityId
        || isMasslineLatchedPickup(state, player, candidate)) return;
      // A cut chip is the claim's lot, not free scrap: title to the cutter's stable record keeps a
      // passing lawful hull (or this barge's own hull) from contact-vacuuming it outside custody;
      // the player and outlaws can still take it, which is theft the law owner can see.
      const source = candidate.data.npcMiningSource;
      if (source.minerWorldRecordId && candidate.data.ownerId == null && !candidate.data.cargoIdentity) {
        candidate.data.ownerId = source.minerWorldRecordId;
        // X-05: title carries the owner's name too, so the target panel's `Owner:` fact can
        // print it. The freighters list holds {id} records — resolve through state.entities.
        const freighters = state.traffic && Array.isArray(state.traffic.freighters)
          ? state.traffic.freighters : [];
        const cutter = freighters
          .map((row) => row && state.entities && state.entities.get(row.id))
          .find((e) => e && e.data && e.data.worldRecordId === source.minerWorldRecordId);
        candidate.data.ownerName = (cutter && (cutter.name || (cutter.data && cutter.data.name))) || 'Claim crew';
      }
      const d2 = (candidate.pos.x - entity.pos.x) ** 2 + (candidate.pos.z - entity.pos.z) ** 2;
      if (d2 < nearest) { pickup = candidate; nearest = d2; }
    });
    if (!pickup) {
      // Wait beside the active face, not on top of it. There is no invented load on a timer.
      // The cutter may be a traffic hull or the claim's authored seam miner (npcJobs-commissioned);
      // either way the barge's berth is the face that hull is cutting, never the refinery apron.
      const cutting = (worker) => worker && worker.alive !== false && worker.type === 'ship'
        && worker.data?.minerShiftRockId != null;
      const miner = state.traffic.freighters.map((row) => state.entities.get(row.id)).find(cutting)
        || (state.entityList || []).find(cutting);
      const cutRock = miner && this._resolveAsteroid(state, miner.data.minerShiftRockId);
      // A rock knocked loose is no berth: chasing its momentum flung the barge 2 km off the claim
      // at 250 WU/s. Hold on the miner itself until it settles on a seated face again.
      const rock = cutRock && Math.hypot(cutRock.vel?.x || 0, cutRock.vel?.z || 0) <= HELIOS_BERTH_MAX_DRIFT
        ? cutRock : null;
      const berth = rock || miner || refinery;
      steer(berth, (berth.radius || 0) + 100);
      rec.targetId = berth.id;
      return;
    }
    rec.targetId = pickup.id;
    // Take custody at scoop range, short of hull contact: a refused contact shoves the 0.1-mass
    // chip away and the velocity-matched approach then chases it across the sector.
    if (!steer(pickup, (entity.radius || 6) * 1.25 + (pickup.radius || 1) + 18)) return;
    const qty = Math.floor(pickup.data.amount);
    if (!(qty > 0)) return;
    const manifest = this._buildMinerManifest(entity, rec.dockSeq || 0,
      pickup.data.commodityId, qty, 'ore_carrier', { ...pickup.data.npcMiningSource });
    // Commit custody before the event: a synchronous listener cannot collect this body twice.
    pickup.data.amount = 0;
    pickup.alive = false;
    this._setTrafficManifest(entity, rec, manifest);
    rec.carrying = true;
    rec.cargoDumped = false;
    entity.data.cargoDumped = false;
    this.bus.emit('traffic:oreCollected', {
      carrierId: entity.id, pickupId: pickup.id, manifestId: manifest.manifestId,
      commodityId: manifest.lines[0].commodityId, qty, ...pickup.data.npcMiningSource,
    });
  },

  _pickScenicBody(state, stations) {
    const world = state && state.world;
    if (world) {
      if (Array.isArray(world.planets) && world.planets.length > 0) {
        const p = world.planets[Math.floor(this._rng() * world.planets.length)];
        if (p && p.pos) return { id: p.id || 'planet_0', pos: p.pos, radius: p.radius || 400, name: p.name || 'Planet' };
      }
      if (Array.isArray(world.bodies) && world.bodies.length > 0) {
        const b = world.bodies[Math.floor(this._rng() * world.bodies.length)];
        if (b && b.pos) return { id: b.id || 'body_0', pos: b.pos, radius: b.radius || 300, name: b.name || 'Celestial Body' };
      }
      if (Array.isArray(world.pois) && world.pois.length > 0) {
        const scenicPois = world.pois.filter((p) => p && p.type && (p.type === 'anomaly' || p.type === 'beacon' || p.type === 'colony'));
        if (scenicPois.length > 0) {
          const poi = scenicPois[Math.floor(this._rng() * scenicPois.length)];
          if (poi && poi.pos) return { id: poi.id, pos: poi.pos, radius: 150, name: poi.name || 'Scenic POI' };
        }
      }
    }
    if (Array.isArray(stations) && stations.length > 0) {
      const scenicStation = stations.find((s) => s && (s.scenic || s.tourism || s.type === 'research' || s.size === 'L')) || stations[0];
      if (scenicStation && scenicStation.pos) {
        return { id: scenicStation.id, pos: scenicStation.pos, radius: 200, name: scenicStation.name || 'Scenic Station' };
      }
    }
    return null;
  },

  _stepTourist(e, rec, stations, state, dt) {
    if (!e || !e.pos) return;
    let target = null;
    if (rec.scenicBodyId && state.entities && typeof state.entities.get === 'function') {
      target = state.entities.get(rec.scenicBodyId);
    }
    if ((!target || target.alive === false) && !rec.scenicPos) {
      const body = this._pickScenicBody(state, stations);
      if (body) {
        rec.scenicBodyId = body.id;
        rec.scenicPos = body.pos;
        rec.scenicRadius = body.radius || 250;
        if (e.data) {
          e.data.scenicBodyId = body.id;
          e.data.scenicPos = body.pos;
        }
      }
    }
    const tPos = (target && target.pos) || rec.scenicPos || (stations && stations[0] && stations[0].pos);
    if (!tPos) {
      this._routeIntent(e, 0, 0, false, e.rot || 0);
      return;
    }
    const dx = tPos.x - e.pos.x;
    const dz = tPos.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    const loiterR = rec.scenicRadius || 250;
    if (dist > loiterR + 100) {
      const aim = Math.atan2(dz, dx);
      this._routeIntent(e, 0, 0.8, false, aim);
    } else {
      rec.orbitPhase = (rec.orbitPhase || 0) + dt * 0.15;
      const tx = tPos.x + Math.cos(rec.orbitPhase) * loiterR;
      const tz = tPos.z + Math.sin(rec.orbitPhase) * loiterR;
      const aim = Math.atan2(tz - e.pos.z, tx - e.pos.x);
      this._routeIntent(e, 0, 0.4, false, aim);
    }
  },

  _stepTug(e, rec, stations, state, dt) {
    if (!e || !e.pos) return false;
    let disabled = null;
    if (rec.assistingShipId && state.entities && typeof state.entities.get === 'function') {
      const candidate = state.entities.get(rec.assistingShipId);
      if (candidate && candidate.alive !== false && isShipDisabled(candidate, state)) {
        disabled = candidate;
      }
    }
    if (!disabled) {
      disabled = this._findNearbyDisabledShip(state, e, 1500);
    }
    if (!disabled || !disabled.pos) {
      rec.assistingShipId = null;
      if (e.data) e.data.assistingShipId = null;
      return false;
    }
    rec.assistingShipId = disabled.id;
    if (e.data) e.data.assistingShipId = disabled.id;
    const dx = disabled.pos.x - e.pos.x;
    const dz = disabled.pos.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 60) {
      rec.civilianReaction = 'assist_disabled';
      if (e.data) e.data.civilianReaction = 'assist_disabled';
      this._routeIntent(e, 0, 0, false, Math.atan2(dz, dx), true);
    } else {
      rec.civilianReaction = 'assist_disabled';
      if (e.data) e.data.civilianReaction = 'assist_disabled';
      this._routeIntent(e, 0, 0.8, false, Math.atan2(dz, dx), false);
    }
    return true;
  },

  _onSurvivorPodRescued(payload) {
    const p = payload || {};
    const rescuerId = p.rescueHullId;
    if (rescuerId == null) return;
    const rec = this._trafficRecordById(rescuerId);
    const rescuer = this.state.entities && this.state.entities.get(rescuerId);
    if (!rec || rec.role !== 'rescue' || rec.carryingSurvivor || !rescuer
      || rescuer.alive === false || rescuer.type !== 'ship'
      || (rescuer.data?.trafficRole || rescuer.data?.role) !== 'rescue'
      || (p.rescueHullGeneration != null && p.rescueHullGeneration !== rescuer.occupantGeneration)
      || p.entityId == null || typeof p.custodyId !== 'string' || !p.custodyId) return;
    // H1: the survivor owner is custody truth. When its receipts bag is
    // present, adopt only a boarding whose custody row is still in_transit
    // for THIS carrier record/body/generation — replays after arrival and
    // forged boardings naming another hull must not strand a carrier.
    const receipts = this.state?.survivorPod?.causal?.receipts;
    if (Array.isArray(receipts)) {
      const row = receipts.find((r) => r && r.id === p.custodyId && r.outcome === 'in_transit');
      if (!row || rescuer.data?.worldRecordId !== row.carrierWorldRecordId
        || rescuer.id !== row.carrierEntityId
        || (row.carrierGeneration != null && rescuer.occupantGeneration !== row.carrierGeneration)) return;
    }
    rec.carryingSurvivor = true;
    rec.rescueCustodyId = p.custodyId;
    rec.rescueTargetId = p.entityId;
    rec.rescueTargetType = null;
    rec.civilianReaction = 'transporting_survivor';
    rescuer.data.carryingSurvivor = true;
    rescuer.data.rescueCustodyId = p.custodyId;
    const stations = this._sectorStations();
    const nearest = this._pickStation(stations);
    if (nearest) rec.targetId = nearest.id;
  },

  _findNearbyRescuePod(state, rescuer, maxRadius = 2500) {
    if (!state || !rescuer || !rescuer.pos) return null;
    const maxR2 = maxRadius * maxRadius;

    // Survivor pods are payloads; never sweep unrelated living-world buckets on standby.
    let bestPod = null;
    let bestPodD2 = maxR2;
    const checkPod = (candidate) => {
      if (!isTrafficRescuePod(candidate) || candidate.id === rescuer.id
        || isPlayerTowingRescuePod(state, candidate)) return;
      // Let another working lifter finish the approach it already chose. This is a steering
      // preference, not a custody claim; the survivor owner still controls actual boarding.
      const assigned = state.traffic?.freighters?.some((other) => {
        if (!other || other.id === rescuer.id || other.role !== 'rescue'
          || other.carryingSurvivor || other.violenceAlarmed || other.rescueTargetType !== 'pod'
          || other.rescueTargetId !== candidate.id) return false;
        const hull = state.entities?.get(other.id);
        return !!(hull && hull.alive !== false && !hull.data?.jobId
          && !hull.data?.violenceAlarmed && !isShipDisabled(hull, state));
      });
      if (assigned) return;
      const dx = candidate.pos.x - rescuer.pos.x;
      const dz = candidate.pos.z - rescuer.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= maxR2 && (!bestPod || d2 < bestPodD2
        || (d2 === bestPodD2 && String(candidate.id) < String(bestPod.id)))) {
        bestPodD2 = d2;
        bestPod = candidate;
      }
    };
    const payloads = Array.isArray(state.entityIndex?.payloads)
      ? state.entityIndex.payloads : (state.entityList || []);
    for (let i = 0; i < payloads.length; i++) checkPod(payloads[i]);
    return bestPod
      ? { kind: 'pod', entity: bestPod, pos: { x: bestPod.pos.x, z: bestPod.pos.z } }
      : null;
  },

  _findNearbyRescueTarget(state, rescuer, maxRadius = 2500) {
    if (!state || !rescuer || !rescuer.pos) return null;
    const maxR2 = maxRadius * maxRadius;
    const pod = this._findNearbyRescuePod(state, rescuer, maxRadius);
    if (pod) return pod;

    // 2. Scan for recent distress call
    const call = state.traffic && state.traffic.lastDistressCall;
    if (call && call.pos && Number.isFinite(call.simTime)) {
      const age = (state.simTime || 0) - call.simTime;
      if (age >= 0 && age < 45) {
        const dx = call.pos.x - rescuer.pos.x;
        const dz = call.pos.z - rescuer.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 <= maxR2) {
          return { kind: 'distress', pos: { x: call.pos.x, z: call.pos.z }, callerId: call.callerId };
        }
      }
    }

    // 3. Scan for nearby disabled ship needing assistance
    const disabled = this._findNearbyDisabledShip(state, rescuer, 1800);
    if (disabled && disabled.pos) {
      return { kind: 'disabled', entity: disabled, pos: { x: disabled.pos.x, z: disabled.pos.z } };
    }

    return null;
  },

  _stepRescue(e, rec, stations, state, dt) {
    if (!e || !e.pos || !rec) return false;

    // Phase 1: Carrying survivor to station
    if (rec.carryingSurvivor) {
      let target = state.entities && state.entities.get ? state.entities.get(rec.targetId) : null;
      if (!target || !target.alive || !target.pos) {
        target = this._pickStation(stations);
        rec.targetId = target ? target.id : null;
      }
      if (!target || !target.pos) return false;

      const dx = target.pos.x - e.pos.x;
      const dz = target.pos.z - e.pos.z;
      const dist = Math.hypot(dx, dz);
      const aimAngle = Math.atan2(dz, dx);

      if (dist < DOCK_RANGE) {
        // The survivor owner must recognize this exact passenger and the physical berth.
        if (!rec.rescueCustodyId || !this.helpers?.survivorPod?.canDeliver?.(e, rec.rescueCustodyId, target)) {
          this._routeIntent(e, 0, 0, false, aimAngle);
          return true;
        }
        const podEntityId = rec.rescueTargetId;
        const receipt = { rescueHullId: e.id, rescueHullGeneration: e.occupantGeneration,
          custodyId: rec.rescueCustodyId, podEntityId, stationId: target.id, simTime: state.simTime || 0 };
        this.bus?.emit('survivorPod:delivered', receipt);
        if (!receipt.custodyAccepted) return true;
        // The synchronous receipt may retire or recycle this hull. Never write its former
        // steering or passenger flags onto a new occupant of the same numeric slot.
        if (state.entities?.get(e.id) !== e || e.occupantGeneration !== receipt.rescueHullGeneration) return true;
        rec.carryingSurvivor = false;
        rec.rescueCustodyId = null;
        rec.rescueTargetId = null;
        rec.rescueTargetType = null;
        rec.civilianReaction = null;
        rec.waitT = 3.0;
        this._routeIntent(e, 0, 0, false, aimAngle, true);
        if (e.data) { e.data.carryingSurvivor = false; delete e.data.rescueCustodyId; }
        if (this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit('comms:message', {
            sender: (e.data && e.data.trafficLabel) || 'Rescue Craft',
            channel: 'emergency',
            text: `Survivor delivered safely to ${target.name || 'station'} medical facility. Resuming patrol.`,
            callerId: e.id,
            pos: { x: e.pos.x, z: e.pos.z },
          });
        }
        return true;
      }

      rec.civilianReaction = 'transporting_survivor';
      this._routeIntent(e, 0, 1, false, aimAngle);
      return true;
    }

    // Phase 2: Active target tracking
    let targetObj = null;
    let podSearchDone = false;
    if (rec.rescueTargetType === 'pod' && rec.rescueTargetId != null) {
      const candidate = state.entities && state.entities.get ? state.entities.get(rec.rescueTargetId) : null;
      if (isTrafficRescuePod(candidate) && !isPlayerTowingRescuePod(state, candidate)) {
        targetObj = { kind: 'pod', entity: candidate, pos: candidate.pos };
      } else {
        rec.rescueTargetId = null;
        rec.rescueTargetType = null;
      }
    } else if (rec.rescueTargetType === 'distress' && rec.rescueTargetPos) {
      const call = state.traffic && state.traffic.lastDistressCall;
      const age = (state.simTime || 0) - (call ? call.simTime : 0);
      // Live-caller mayday: the snapshot goes stale the moment the caller moves. While the
      // caller hull still lives and its mayday is recent, chase the hull. Its death hands the
      // scene to the pod scan (Phase 3 priority 1) and the existing aftermath; a mayday that
      // has gone quiet past the stand-down bound ends the escort instead of holding it forever.
      const caller = rec.rescueCallerId != null && state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(rec.rescueCallerId)
        : null;
      const lastMaydayT = caller && caller.data && Number.isFinite(caller.data.lastDistressSimT)
        ? caller.data.lastDistressSimT
        : (call ? call.simTime : -Infinity);
      if (caller && caller.alive !== false && caller.pos) {
        if ((state.simTime || 0) - lastMaydayT > RESCUE_CALLER_STANDDOWN_S) {
          rec.rescueTargetPos = null;
          rec.rescueCallerId = null;
          rec.rescueOnSceneSimT = null;
          rec.rescueTargetType = null;
        } else {
          targetObj = { kind: 'distress', pos: caller.pos, callerEnt: caller };
        }
      } else if (!caller && call && age < 45) {
        targetObj = { kind: 'distress', pos: rec.rescueTargetPos };
      } else {
        rec.rescueTargetPos = null;
        rec.rescueCallerId = null;
        rec.rescueOnSceneSimT = null;
        rec.rescueTargetType = null;
      }
    } else if (rec.rescueTargetType === 'disabled' && rec.rescueTargetId != null) {
      const candidate = state.entities && state.entities.get ? state.entities.get(rec.rescueTargetId) : null;
      if (candidate && candidate.alive !== false && isShipDisabled(candidate, state)) {
        targetObj = { kind: 'disabled', entity: candidate, pos: candidate.pos };
      } else {
        rec.rescueTargetId = null;
        rec.rescueTargetType = null;
      }
    }

    // A live caller or disabled hull can hold a lifter indefinitely. A newly ejected survivor
    // takes priority over that standby, but never interrupts an existing pod approach or custody.
    if (targetObj && (targetObj.kind === 'disabled' || targetObj.kind === 'distress')
      && !e.data?.carryingSurvivor) {
      const found = this._findNearbyRescuePod(state, e, 2500);
      podSearchDone = true;
      if (found) {
        targetObj = found;
        rec.rescueTargetType = 'pod';
        rec.rescueTargetId = found.entity.id;
        rec.rescueTargetPos = null;
        rec.rescueCallerId = null;
        rec.rescueOnSceneSimT = null;
      }
    }

    // Phase 3: Find target if none active
    if (!targetObj) {
      const found = this._findNearbyRescueTarget(state, e, 2500);
      podSearchDone = true;
      if (found) {
        targetObj = found;
        rec.rescueTargetType = found.kind;
        if (found.kind === 'pod') {
          rec.rescueTargetId = found.entity.id;
        } else if (found.kind === 'distress') {
          rec.rescueTargetPos = found.pos;
          rec.rescueCallerId = found.callerId != null ? found.callerId : null;
          rec.rescueOnSceneSimT = null; // fresh link-up episode: one on-scene call is owed
        } else if (found.kind === 'disabled') {
          rec.rescueTargetId = found.entity.id;
        }
      }
    }

    // Phase 4: Execute target approach
    if (targetObj && targetObj.pos) {
      const dx = targetObj.pos.x - e.pos.x;
      const dz = targetObj.pos.z - e.pos.z;
      const dist = Math.hypot(dx, dz);
      const aimAngle = Math.atan2(dz, dx);

      if (targetObj.kind === 'pod') {
        rec.civilianReaction = 'responding_survivor';
        if (dist <= 25) {
          // Within rescue claim radius
          this._routeIntent(e, 0, 0, false, aimAngle, true);
        } else {
          this._routeIntent(e, 0, 1, false, aimAngle);
        }
        return true;
      }

      if (targetObj.kind === 'distress') {
        // Live caller: link up and hold station with the hull instead of circling the snapshot
        // point it called from. One throttled on-scene call per link-up; the latch holds until
        // the caller dies (pod scan takes over), nearby violence (the flee path wins), or the
        // stand-down bound in Phase 2.
        let callerEnt = targetObj.callerEnt || null;
        if (!callerEnt && rec.rescueCallerId != null && state.entities && typeof state.entities.get === 'function') {
          const live = state.entities.get(rec.rescueCallerId);
          if (live && live.alive !== false && live.pos) callerEnt = live;
        }
        if (callerEnt) {
          const cdx = callerEnt.pos.x - e.pos.x;
          const cdz = callerEnt.pos.z - e.pos.z;
          const cdist = Math.hypot(cdx, cdz);
          const caim = Math.atan2(cdz, cdx);
          if (cdist < 80) {
            rec.civilianReaction = 'standing_by_caller';
            this._routeIntent(e, 0, 0, false, caim, true);
            if (rec.rescueOnSceneSimT == null) {
              rec.rescueOnSceneSimT = state.simTime || 0;
              if (this.bus && typeof this.bus.emit === 'function') {
                this.bus.emit('comms:message', {
                  sender: (e.data && e.data.trafficLabel) || 'Rescue Craft',
                  channel: 'distress',
                  text: `On scene, ${(callerEnt.data && callerEnt.data.trafficLabel) || callerEnt.name || 'Civilian Craft'} — hang together.`,
                  callerId: callerEnt.id,
                  pos: { x: callerEnt.pos.x, z: callerEnt.pos.z },
                });
              }
            }
          } else {
            rec.civilianReaction = 'responding_distress';
            this._routeIntent(e, 0, 1, false, caim);
          }
          return true;
        }
        rec.civilianReaction = 'responding_distress';
        if (dist < 80) {
          // Reached distress scene — check if any pods appeared
          const nearbyPod = podSearchDone ? null : this._findNearbyRescuePod(state, e, 400);
          if (nearbyPod) {
            rec.rescueTargetType = 'pod';
            rec.rescueTargetId = nearbyPod.entity.id;
            rec.rescueTargetPos = null;
            rec.rescueCallerId = null;
            rec.rescueOnSceneSimT = null;
          } else {
            // Scene cleared
            rec.rescueTargetType = null;
            rec.rescueTargetPos = null;
            rec.rescueCallerId = null;
            rec.rescueOnSceneSimT = null;
            rec.civilianReaction = null;
            return false;
          }
        } else {
          this._routeIntent(e, 0, 1, false, aimAngle);
        }
        return true;
      }

      if (targetObj.kind === 'disabled') {
        rec.civilianReaction = 'responding_disabled';
        if (dist < 60) {
          rec.civilianReaction = 'standby_disabled';
          this._routeIntent(e, 0, 0, false, aimAngle, true);
        } else {
          this._routeIntent(e, 0, 0.9, false, aimAngle);
        }
        return true;
      }
    }

    // No rescue task active — fall back to standard route
    rec.civilianReaction = null;
    return false;
  },

  _syncTrafficRecordToData(e, rec) {
    if (!e || !e.data || !rec) return;
    const d = e.data;
    const player = this.state?.entities?.get?.(this.state.playerId);
    applyRearApproachYield(e, player, d.intent, { seed: this.state?.meta?.seed, traffic: this });
    d.carrying = !!rec.carrying;
    d.fleeingWithLoad = !!rec.fleeingWithLoad;
    d.scenicBodyId = rec.scenicBodyId || null;
    d.assistingShipId = rec.assistingShipId || null;
    d.cargoDumped = !!rec.cargoDumped;
    d.civilianReaction = rec.civilianReaction || null;
    d.carryingSurvivor = !!rec.carryingSurvivor;
    d.rescueTargetId = rec.rescueTargetId || null;
    d.rescueTargetType = rec.rescueTargetType || null;
  },

  _resolveAsteroid(state, id) {
    if (id == null) return null;
    const live = state.entities && state.entities.get && state.entities.get(id);
    if (live && live.type === 'asteroid' && live.alive !== false) return live;
    return getAsteroidFieldRock(state, id);
  },

  _pickAsteroid(state) {
    let picked = null;
    let seen = 0;
    forEachFieldRock(state, (e) => {
      seen += 1;
      if (this._rng() < 1 / seen) picked = e;
    });
    return picked ? picked.id : null;
  },

  /**
   * The rock a barge working out of `home` would actually cut: the nearest workable one, with a
   * deterministic spread so a shift's barges do not all stack on the same face.
   *
   * WHY THIS EXISTS. `_pickAsteroid` samples the sector's asteroid index UNIFORMLY, which is right
   * for its original callers (the ambient stepper wandering to some rock) and wrong for commissioning
   * a durable job. A sector is 4200 units in radius, so a uniformly-drawn field waypoint routinely
   * sends a barge past several hundred identical rocks to cut one across the map. Measured in
   * `sector_helios_prime`: live job hulls sitting 1083, 1694, 1841, 3815 and **13491** units from the
   * player, with the working ones effectively never in the same place as anything else.
   *
   * That is a fiction problem before it is a density problem — no crew burns a shift's fuel to reach
   * an identical rock — and it is a density problem because extraction ends up nowhere near the
   * refinery that eats the ore, so neither the player nor any other NPC ever shares a frame with it.
   *
   * `spread` picks the Nth-nearest rather than always the 1st, so several barges out of one refinery
   * work neighbouring faces instead of stacking on one. It is an index, not a random draw: the caller
   * derives it from the hull's own spawn ordinal so the result stays deterministic.
   */
  _pickWorkableAsteroidNear(state, home, spread = 0) {
    if (!home || !home.pos) return this._pickAsteroid(state);
    const wanted = Math.max(1, Math.min(MINER_FIELD_SPREAD_CAP, (spread | 0) + 1));
    const bestId = new Array(wanted).fill(null);
    const bestD2 = new Array(wanted).fill(Infinity);
    forEachFieldRock(state, (rock) => {
      if (!rock.pos) return;
      const dx = rock.pos.x - home.pos.x;
      const dz = rock.pos.z - home.pos.z;
      const d2 = dx * dx + dz * dz;
      for (let i = 0; i < wanted; i++) {
        if (d2 >= bestD2[i]) continue;
        for (let j = wanted - 1; j > i; j--) { bestD2[j] = bestD2[j - 1]; bestId[j] = bestId[j - 1]; }
        bestD2[i] = d2;
        bestId[i] = rock.id;
        break;
      }
    });
    // Fewer rocks than the requested rank: fall back down the list rather than returning null, so a
    // thin field still yields a job instead of silently dropping the barge to its ambient stepper.
    for (let i = wanted - 1; i >= 0; i--) if (bestId[i] != null) return bestId[i];
    return null;
  },

  /**
   * The nearest OTHER station to `home`, or null when `home` is the only berth in reach.
   *
   * Distinct from `_pickExpressDestination`, which deliberately reaches for a far, interesting
   * endpoint because an express liner's whole point is crossing the map. Local trades need the
   * opposite: the berth you can actually be at before the seal fails.
   */
  _nearestStationTo(stations, home, accept = null) {
    if (!Array.isArray(stations) || !home || !home.pos) return null;
    let best = null;
    let bestD2 = Infinity;
    for (const st of stations) {
      if (!st || st === home || !st.pos || (accept && !accept(st))) continue;
      const dx = st.pos.x - home.pos.x;
      const dz = st.pos.z - home.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = st; }
    }
    return best;
  },

  /**
   * Nearest live entity of `type` to `anchor`, or null. Used to bind a working job to a real body
   * (a salvor's hulk) rather than a coordinate, so the site can be resolved again at render time
   * and the job dies honestly when the body does.
   *
   * Linear over the entity list, but this runs once per hull at commission — never per frame.
   */
  _nearestOfTypeTo(state, anchor, type) {
    if (!anchor || !anchor.pos || !state) return null;
    let best = null;
    let bestD2 = Infinity;
    const visit = type === 'asteroid'
      ? forEachFieldRock
      : (type === 'pickup' || type === 'payload')
        ? forEachJobInteractable
        : forEachLivingWorldActor;
    visit(state, (e) => {
      if (e.type !== type || !e.pos) return;
      const dx = e.pos.x - anchor.pos.x;
      const dz = e.pos.z - anchor.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = e; }
    });
    return best;
  },

  // ── WF-01 / U03 general salvor occupation ─────────────────────────────────────────────────────
  // Independent cleanup profession on the ordinary route. Takes EXISTING wreck salvagePool /
  // civilian-manifest payloads through cargoManifest custody; never mints value. Movement is
  // exclusively npcJobsRuntime via jobId. Ceres authored cast is gated out below.

  _isGeneralSalvorEntity(entity) {
    if (!entity || !entity.data || entity.alive === false) return false;
    if (entity.data.ceresActivityCast === true) return false;
    if (entity.data.activityActorSlotId) return false;
    return entity.data.trafficRole === 'salvor' || (entity.data.jobId && entity.data.jobKind === 'salvor');
  },

  _salvagePoolTotal(pool) {
    if (!pool || typeof pool !== 'object' || Array.isArray(pool)) return 0;
    let total = 0;
    for (const key of Object.keys(pool)) {
      const qty = Math.floor(Number(pool[key]) || 0);
      if (qty > 0) total += qty;
    }
    return total;
  },

  _salvageSourceBinding(entity) {
    const data = entity?.data;
    return salvageSource(this.helpers?.salvage, data?.salvageSourceKey, data?.salvagePointId);
  },

  _salvageSourceBindingFromPayload(payload) {
    return salvageSource(this.helpers?.salvage, payload?.salvageSource, payload?.salvagePointId);
  },

  _releaseSalvageSourceClaim(binding, worldRecordId) {
    const salvageApi = this.helpers && this.helpers.salvage;
    if (!binding || !binding.sourceKey || !worldRecordId
      || !salvageApi || typeof salvageApi.releaseSourceClaim !== 'function') return false;
    return !!salvageApi.releaseSourceClaim({ sourceKey: binding.sourceKey, claimantId: worldRecordId }).ok;
  },

  _salvorHomeForTarget(stations, sectorId, target) {
    const binding = this._salvageSourceBinding(target);
    if (binding && binding.source && binding.source.homeStationId) {
      return (stations || []).find((station) => stationIdentity(station) === binding.source.homeStationId) || null;
    }
    return this._pocketStation(stations, sectorId) || (stations && stations[0]) || null;
  },

  _onFreightCargoSpilled(payload) {
    const state = this.state;
    if (!state) return;
    if (state.mode !== 'flight') return;
    const sectorId = state.world && state.world.currentSectorId;
    if (!sectorId) return;

    const encounterId = payload && payload.encounterId;
    const matchByEncounter = encounterId != null && encounterId !== '';
    const carrierId = payload && payload.carrierId;
    const carrier = (carrierId != null && state.entities && typeof state.entities.get === 'function')
      ? state.entities.get(carrierId)
      : null;
    const carrierLive = !!(carrier && carrier.alive !== false && carrier.pos);
    const r2 = SPILL_POD_CARRIER_RADIUS * SPILL_POD_CARRIER_RADIUS;

    const encounterPods = [];
    const nearbyPods = [];
    forEachJobInteractable(state, (entity) => {
      if (entity.type !== 'pickup' || !entity.pos) return;
      const data = entity.data || {};
      if (!data.freightCustodyPod || typeof data.freightCustodyPod !== 'object') return;
      if (matchByEncounter && data.encounterId === encounterId) {
        encounterPods.push(entity);
        return;
      }
      if (!carrierLive) return;
      const dx = entity.pos.x - carrier.pos.x;
      const dz = entity.pos.z - carrier.pos.z;
      if (dx * dx + dz * dz <= r2) nearbyPods.push(entity);
    });
    // A violence spill names its pods on the event; they are jettison payloads, not custody pickups.
    if (!encounterPods.length && Array.isArray(payload && payload.podIds)) {
      for (const podId of payload.podIds) {
        const pod = state.entities && typeof state.entities.get === 'function' ? state.entities.get(podId) : null;
        if (pod && pod.alive !== false && pod.pos && !nearbyPods.includes(pod)) nearbyPods.push(pod);
      }
    }
    const pods = encounterPods.length ? encounterPods : nearbyPods;
    if (!pods.length) return;

    const isSurvival = (entity) => !!(entity && entity.data && entity.data.runCohort === 'survival');
    if (isSurvival(carrier) || pods.some(isSurvival)) return;

    const t = Number.isFinite(state.simTime) ? state.simTime : 0;
    const podIds = [];
    for (const pod of pods) {
      const data = pod.data || (pod.data = {});
      data.spillNoticed = true;
      // Announced on the distress channel, so yards do not wait the 18-45 s stumble used for hulks.
      data.salvorNoticeAt = t + SPILL_ANNOUNCE_NOTICE_S;
      podIds.push(pod.id);
    }

    this._salvageTargetCache = null;
    this._salvageTargetCacheTick = null;
    this._dispatchGeneralSalvors(sectorId);
    this._dispatchYardTugs(sectorId);
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('traffic:spillNoticed', {
        encounterId,
        custodyId: payload && payload.custodyId,
        podIds,
        sectorId,
        t,
      });
    }
  },

  /**
   * THE WORLD ANSWERS C5 — `well:haulerDragged` (fields.js receipt). Three consequences, all
   * through owners that already exist: the hull's shadowing escorts converge and hold (read in
   * _stepEscort), the hauler heaves to and re-plans, and the destination's lane takes a bounded
   * `sectorsim:impulse` (price pressure → demand prose + board offers). Once per (well, hauler).
   */
  _onWellHaulerDragged(payload) {
    const state = this.state;
    if (!state || state.mode !== 'flight' || !payload || payload.haulerId == null) return;
    const hauler = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(payload.haulerId)
      : null;
    if (!hauler || hauler.alive === false || !hauler.pos) return;
    const seen = this._wellDragSeen || (this._wellDragSeen = new Set());
    const key = `${payload.wellId}|${payload.haulerId}`;
    if (seen.has(key)) return;
    if (seen.size >= WELL_DRAG_SEEN_CAP) seen.clear();
    seen.add(key);

    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const freighters = (state.traffic && Array.isArray(state.traffic.freighters)) ? state.traffic.freighters : [];
    let haulerRec = null;
    for (let i = 0; i < freighters.length; i++) {
      if (freighters[i] && freighters[i].id === hauler.id) { haulerRec = freighters[i]; break; }
    }

    // Escorts that were shadowing THIS hull (same nearest-ward rule as _stepEscort) re-form on it.
    const regroup = this._wellDragRegroup || (this._wellDragRegroup = new Map());
    const escortIds = [];
    for (let i = 0; i < freighters.length && escortIds.length < WELL_DRAG_ESCORT_CAP; i++) {
      const row = freighters[i];
      if (!row || row.role !== 'escort') continue;
      const escort = state.entities.get(row.id);
      if (!escort || escort.alive === false || !escort.pos) continue;
      if (this._escortWardOf(escort, freighters, state) !== hauler) continue;
      regroup.set(escort.id, { haulerId: hauler.id, untilSimT: now + WELL_DRAG_REGROUP_S });
      escortIds.push(escort.id);
    }

    // The hauler stops to recover and re-plans its leg — only an ambient, unrouted hull; job /
    // claim / world-site hulls keep the owner that steers them (their escorts and lane still react).
    const manifest = (hauler.data && hauler.data.cargoManifest) || (haulerRec && haulerRec.manifest) || null;
    const routed = !!(hauler.data && (hauler.data.jobId || hauler.data.claimConvoy || hauler.data.claimDepotId))
      || !!(haulerRec && (haulerRec.worldSiteRoute || haulerRec.claimTravelRoute));
    let replanned = false;
    if (haulerRec && !routed) {
      haulerRec.targetId = null;
      haulerRec.waitT = Math.max(Number(haulerRec.waitT) || 0, WELL_DRAG_RECOVER_S);
      replanned = true;
    }

    // Economy half: intent only. The impulse lands on the DESTINATION's sector.
    const destSectorId = STATION_TO_SECTOR.get(payload.destStationId)
      || payload.sectorId || (state.world && state.world.currentSectorId) || null;
    const qty = Math.max(0, Number(manifest && manifest.totalQty) || 0);
    const pricePressure = WELL_DRAG_PRESSURE_MIN
      + (WELL_DRAG_PRESSURE_MAX - WELL_DRAG_PRESSURE_MIN) * Math.min(1, qty / WELL_DRAG_FULL_HOLD_QTY);
    if (destSectorId && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('sectorsim:impulse', {
        kind: 'lane_disruption',
        sectorId: destSectorId,
        pricePressure: Math.round(pricePressure * 10000) / 10000,
        danger: WELL_DRAG_DANGER,
      });
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('traffic:haulerRegroup', {
        schemaVersion: 1,
        wellId: payload.wellId,
        haulerId: hauler.id,
        escortIds,
        replanned,
        destStationId: payload.destStationId || null,
        sectorId: payload.sectorId || (state.world && state.world.currentSectorId) || null,
        t: now,
      });
    }
  },

  /** The nearest live non-escort/patrol/pirate freighter — the hull an escort shadows. */
  _escortWardOf(escort, list, state) {
    let ward = null, wd = Infinity;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r || r.role === 'escort' || r.role === 'patrol' || r.role === 'pirate') continue;
      const w = state.entities.get(r.id);
      if (!w || !w.alive) continue;
      const d = Math.hypot(w.pos.x - escort.pos.x, w.pos.z - escort.pos.z);
      if (d < wd) { wd = d; ward = w; }
    }
    return ward;
  },

  _isSalvageableBody(entity) {
    if (!entity || entity.alive === false || !entity.pos) return false;
    const data = entity.data || {};
    const source = data.salvageSourceKey && this._salvageSourceBinding(entity);
    if (source) return !!(source.source && !source.source.extracted && source.source.remainingQty > 0);
    if (entity.type === 'wreck') {
      return this._salvagePoolTotal(data.salvagePool) > 0;
    }
    if (entity.type === 'payload') {
      if (data.payloadType !== CIVILIAN_MANIFEST_PAYLOAD_TYPE && data.spillNoticed !== true) return false;
      return this._salvagePoolTotal(data.salvagePool) > 0;
    }
    if (entity.type === 'pickup'
        && data.spillNoticed === true
        && data.freightCustodyPod
        && typeof data.freightCustodyPod === 'object'
        && Number.isFinite(data.amount)
        && data.amount > 0) {
      return true;
    }
    return false;
  },

  _salvorClaimantOf(entity) {
    const source = this._salvageSourceBinding(entity);
    if (source) return source.source && source.source.claimId || null;
    const claim = entity && entity.data && entity.data.salvorClaimedBy;
    return typeof claim === 'string' && claim ? claim : null;
  },

  _clearSalvorClaim(entity, worldRecordId) {
    if (!entity || !entity.data) return;
    const source = this._salvageSourceBinding(entity);
    if (source) {
      this._releaseSalvageSourceClaim(source, worldRecordId);
      return;
    }
    if (worldRecordId && entity.data.salvorClaimedBy !== worldRecordId) return;
    delete entity.data.salvorClaimedBy;
  },

  _deferOrdinaryCleanupClaim(target) {
    if (this._salvageSourceBinding(target)) return false; // authored source owner keeps its existing claim contract
    const state = this.state, player = state.entities?.get(state.playerId);
    if (!target || target.alive !== true) return false;
    // A bound aftermath hull a live contract still retains is the contract's to lose:
    // aftermathWrecks.gardenFeedMass refuses it to the Understory for the same reason —
    // a cutter's claim here would fence the only deliverable and strand the pad sale.
    const aftermath = this._registry?.get?.('aftermathWrecks');
    if (aftermath && typeof aftermath.contractRetainedWreck === 'function'
      && aftermath.contractRetainedWreck(target)) return true;
    if (!player || player.alive !== true || !(player.hull > 0)
      || state.entities.get(target.id) !== target) return false;
    const physics = this._registry?.get?.('physics'), native = physics?._sg02;
    for (const a of Object.values(state.combat?.attachments?.byId || {})) {
      if (a?.state !== 'active' || a.defId !== 'tether_standard' || a.ownerId !== player.id || a.targetId !== target.id
        || a.ownerGeneration !== player.occupantGeneration || a.targetGeneration !== target.occupantGeneration
        || (a.controlMode != null && a.controlMode !== 'player')
        || (a.controllerId != null && (a.controllerId !== player.id || a.controllerGeneration !== player.occupantGeneration))) continue;
      if (state.settings?.gameplay?.physicsBackend === 'rapier-dynamic') {
        const line = native?.attachments?.get(a.id), owner = native?.records?.get(player.id), body = native?.records?.get(target.id);
        if (physics?.state !== state || physics._diag?.sg02Ready !== true || physics._nativeRestorePending || physics._nativeRestoreDeferred
          || !native?.world || !line || a.physicsHandle?.id !== a.id
          || line.owner !== owner || line.target !== body || owner?.entity !== player || body?.entity !== target
          || line.ownerEntity !== player || line.targetEntity !== target
          || line.ownerLife !== player.occupantGeneration || line.targetLife !== target.occupantGeneration) continue;
        try { if (!owner.body?.isValid() || !body.body?.isValid() || !owner.body.isEnabled() || !body.body.isEnabled()) continue; }
        catch { continue; }
      }
      return true;
    }
    return false;
  },

  _stampSalvorClaim(entity, worldRecordId) {
    if (!entity || !entity.data || !worldRecordId) return false;
    if (!this._salvorClaimantOf(entity) && this._deferOrdinaryCleanupClaim(entity)) return false;
    const source = this._salvageSourceBinding(entity);
    if (source) {
      const salvageApi = this.helpers && this.helpers.salvage;
      return !!(salvageApi && typeof salvageApi.claimSource === 'function'
        && salvageApi.claimSource({ sourceKey: source.sourceKey, claimantId: worldRecordId }).ok);
    }
    const existing = this._salvorClaimantOf(entity);
    if (existing && existing !== worldRecordId) return false;
    entity.data.salvorClaimedBy = worldRecordId;
    return true;
  },

  _salvorNoticeReady(entity, simTime) {
    if (!entity || !entity.data) return false;
    const t = Number.isFinite(simTime) ? simTime : 0;
    if (!Number.isFinite(entity.data.salvorNoticeAt)) {
      const seed = (this.state.meta && this.state.meta.seed) || 1;
      const sectorId = (this.state.world && this.state.world.currentSectorId) || '';
      const span = Math.max(1, SALVOR_NOTICE_DELAY_SPAN_S | 0);
      const roll = (hash32(seed, 'salvor_notice', entity.id, sectorId, entity.type) >>> 0) % span;
      entity.data.salvorNoticeAt = t + SALVOR_NOTICE_DELAY_MIN_S + roll;
    }
    return t >= entity.data.salvorNoticeAt;
  },

  _listSalvageTargets() {
    const tick = Number.isInteger(this.state?.tick) ? this.state?.tick : 0;
    if (this._salvageTargetCache
        && this._salvageTargetCacheTick != null
        && tick - this._salvageTargetCacheTick < 4
        && (tick === this._salvageTargetCacheTick || !shouldRunOnTick(tick, 'traffic:salvageList', 4))) {
      return this._salvageTargetCache;
    }
    const out = [];
    forEachJobInteractable(this.state, (e) => {
      // The tutorial's own lesson bodies are the pilot's to use, not the yard's to clear: a
      // salvor sent for them flew straight into the calm opening beside the player (R16).
      if (e && e.data && (e.data.onboarding === true || e.data.rescueRole)) return;
      if (this._isSalvageableBody(e)) out.push(e);
    });
    // Stable order for deterministic assignment under the concurrent cap.
    out.sort((a, b) => {
      const ta = a.type === 'payload' ? 0 : 1;
      const tb = b.type === 'payload' ? 0 : 1;
      if (ta !== tb) return ta - tb;
      return String(a.id).localeCompare(String(b.id), 'en');
    });
    this._salvageTargetCache = out;
    this._salvageTargetCacheTick = tick;
    return out;
  },

  _cleanupCandidateReady(target, now, tow = false) {
    // Once a delay is running, the answer is always no until it expires.
    // Before starting it or dispatching, re-read live player and crew claims.
    const notice = target.data?.salvorNoticeAt;
    if (Number.isFinite(notice) && now < notice) return false;
    if (tow ? !this._isTowableBody(target) : this._salvorClaimantOf(target)) return false;
    return !this._deferOrdinaryCleanupClaim(target) && this._salvorNoticeReady(target, now);
  },

  _pickUnclaimedSalvageTarget(anchor, tow = false) {
    const x = Number.isFinite(anchor?.pos?.x) ? anchor.pos.x : 0;
    const z = Number.isFinite(anchor?.pos?.z) ? anchor.pos.z : 0;
    const now = this.state?.simTime || 0;
    let best = null, bestD2 = Infinity;
    for (const target of this._listSalvageTargets()) {
      if (!this._cleanupCandidateReady(target, now, tow)) continue;
      const dx = target.pos.x - x, dz = target.pos.z - z;
      const d2 = dx * dx + dz * dz;
      // Cutters keep census order. Tugs resolve ties by string ID alone.
      if (d2 < bestD2 || (tow && best && d2 === bestD2 && String(target.id) < String(best.id))) {
        best = target;
        bestD2 = d2;
      }
    }
    return best;
  },

  _salvorBooking(target, source, deferTargetKey = false) {
    const kind = target.type === 'payload' ? 'payload' : 'hulk';
    const payload = { targetId: target.id, targetType: target.type };
    if (source) {
      payload.salvageSource = source.sourceKey;
      payload.salvagePointId = source.salvagePointId;
    } else if (!deferTargetKey) payload.targetKey = this._salvorTargetKey(target);
    payload.extracted = false;
    return {
      site: { id: `${kind}:${target.id}`, pos: { x: target.pos.x, z: target.pos.z },
        label: kind === 'payload' ? 'Loose Cargo' : 'Hulk' },
      payload,
    };
  },

  _buildSalvorJobSpec(home, target, sectorId, { deferTargetKey = false } = {}) {
    if (!home?.pos || !target?.pos) return null;
    const { site, payload } = this._salvorBooking(target, this._salvageSourceBinding(target), deferTargetKey);
    return {
      kind: 'salvor',
      sectorId,
      route: [
        { id: 'yard:' + stationIdentity(home), pos: { x: home.pos.x, z: home.pos.z }, label: 'Scrap Yard' },
        site,
      ],
      payload,
    };
  },

  _isAdoptedScavengerJob(entry, entity = null) {
    const job = entry?.job;
    const payload = job?.payload;
    const targetId = payload?.targetId;
    return job?.kind === 'salvor'
      && payload?.role === 'scavenger'
      && targetId != null
      && (job.route?.[0]?.id === 'cut:hold' || job.route?.[0]?.id?.startsWith('yard:'))
      && job.route?.[1]?.id === `hulk:${targetId}`
      && (!entity || entry.entityId === entity.id);
  },

  _retainedAdoptedSalvageTarget(entry) {
    if (!this._isAdoptedScavengerJob(entry)) return undefined;
    const { payload, route } = entry.job;
    const { targetId, targetType } = payload;
    const entities = this.state.entities;
    const booked = entry._salvorBookedTarget;
    let identity = payload.targetIdentity;
    // FLEE can shelve a body before the first cut. Recover its stable key
    // only from the original booking, even if the slot has already changed.
    if (!identity && booked?.id === targetId && booked.entity?.id === targetId
      && booked.entity.type === targetType) {
      identity = salvageIdentity(this, booked.entity);
      if (identity) payload.targetIdentity = identity;
    }

    // Most work stays on the same exact live body. A fresh map read is
    // enough to check its retained reference, without allocating candidates.
    const live = entities?.get(targetId);
    if (live?.id === targetId && live.alive !== false && live.type === targetType
      && (live === booked?.entity || live === entry.towTargetRef)) {
      if (identity && matchesSalvageIdentity(live, identity)) return live;
      if (!identity) {
        const key = salvageIdentity(this, live) || this._adoptSalvageRecord(entry, live);
        if (!key) return null;
        payload.targetIdentity = key;
        entry._salvorBookedTarget = { id: targetId, entity: live };
        return live;
      }
    }
    if (!identity) return null;
    let found;
    if (identity.kind === 'salvagePoint') {
      const source = salvageSource(this.helpers?.salvage, identity.sourceKey, identity.salvagePointId);
      found = source && this.helpers?.salvage?.entityForPoint?.(source.salvagePointId, source.sourceKey);
    } else found = uniqueSalvageBody(this.state, targetType, identity);
    if (!found || entities?.get(found.id) !== found) return null;
    // Only a rebind repairs the volatile waypoint. Ordinary physics drift
    // must leave the authored work pose alone.
    if (found !== (booked?.entity || entry.towTargetRef) || targetId !== found.id) {
      payload.targetId = found.id;
      route[1].id = `hulk:${found.id}`;
      route[1].pos = { x: found.pos.x, z: found.pos.z };
      entry._salvorBookedTarget = { id: found.id, entity: found };
      entry.towTargetRef = found;
    }
    return found.type === targetType ? found : null;
  },

  _adoptSalvageRecord(entry, target) {
    const data = target.data || {};
    const site = data.worldSiteStructural || data.worldSiteId || data.worldSitePayloadId
      || data.worldObjectId || data.siteId || data.poiId || data.authored === true
      || data.authoredWreckId || data.uniqueWreckId;
    if (site || (data.persistenceOwner != null && data.persistenceOwner !== 'worldRecords')) return null;
    const sectorId = target.homeSectorId || data.homeSectorId || data.sectorId
      || entry.sectorId || this.state.world?.currentSectorId;
    const world = this._registry?.get?.('world');
    const active = this.state.world?.sectorContents?.[sectorId]
      || (this.state.world?.currentSectorId === sectorId ? this.state.world?.activeSector : null);
    const worldRecordId = sectorId && active && typeof world?._assignDurableRecordId === 'function'
      ? world._assignDurableRecordId(target, sectorId, RECORD_KIND.WRECK, `npc-salvor-target:${entry.job.id}`, active)
      : null;
    return worldRecordId ? { kind: 'worldRecord', worldRecordId } : null;
  },

  _salvorRoleContext(entry, entity, job, adopted = this._isAdoptedScavengerJob(entry, entity)) {
    if (adopted) {
      const worldRecordId = entry.worldRecordId;
      return worldRecordId != null && entity.data?.worldRecordId === worldRecordId
        && entity.data?.jobId === job.id && this.state.entities?.get(entity.id) === entity
        ? { jobId: job.id, worldRecordId, entity, rec: null } : null;
    }
    return this._jobTrafficContext({ jobId: job.id, kind: 'salvor' }, 'salvor',
      isScrapSweeperJob(entry, entity) ? ['sweeper'] : ['salvor']);
  },

  _salvorOwnsExtractedManifest(job, manifest) {
    const total = job?.payload?.totalQty;
    return job?.payload?.extracted === true && Number.isSafeInteger(total) && total > 0
      && manifest?.role === 'salvor' && validCausalManifest(manifest)
      && manifest.totalQty > 0 && manifest.totalQty <= total
      && (!job.payload.salvageManifestId || job.payload.salvageManifestId === manifest.manifestId)
      && (!job.payload.salvageLotId || job.payload.salvageLotId === manifest.lotId)
      && (manifest.totalQty === total || (manifest.salvageIntakeHeld === true
        && Number.isSafeInteger(manifest.salvageIntakeGeneration) && manifest.salvageIntakeGeneration > 0));
  },

  _holdSalvorIntake(context, manifest, stationId, reason) {
    if (!context?.entry?.job || !manifest?.totalQty) return;
    manifest.salvageIntakeHeld = true;
    context.entry.job.payload.salvageIntakeWait = {
      status: 'awaiting-intake', reason, stationId,
      manifestId: manifest.manifestId, lotId: manifest.lotId,
      generation: manifest.salvageIntakeGeneration || 0,
    };
    delete context.entry._salvorIntakeProbe;
  },

  _salvorIntakeWaitTarget(entry, entity, manifest) {
    const job = entry.job;
    let wait = job.payload.salvageIntakeWait;
    if (!wait) {
      this._holdSalvorIntake({ entry }, manifest, job.route?.[0]?.id?.slice(5), 'restored-intake-hold');
      wait = job.payload.salvageIntakeWait;
    }
    if (wait.manifestId !== manifest.manifestId || wait.lotId !== manifest.lotId
        || wait.generation !== (manifest.salvageIntakeGeneration || 0)) return { blocked: true, awaitingIntake: true };
    if (wait.status === 'returning-to-intake') return null;
    const now = this.state.simTime || 0;
    let probe = entry._salvorIntakeProbe;
    if (!probe || probe.entity !== entity || probe.job !== job || probe.manifest !== manifest
        || now < probe.checkedAt || now >= probe.nextAt) {
      // Poll eligibility at a bounded sim cadence. Only an actual accepted quote can restart
      // a physical intake leg; this never resubmits a refused lot on the native tick cadence.
      probe = { entity, job, manifest, checkedAt: now, nextAt: now + SALVOR_INTAKE_QUOTE_INTERVAL_S, destination: null };
      const economy = this._registry?.get?.('economy');
      let bestQty = 0, bestDistance = Infinity;
      if (typeof economy?.quoteNpcSalvageIntake === 'function') for (const station of this._sectorStations()) {
        if (station.alive === false || !station.pos || this.state.entities?.get(station.id) !== station) continue;
        const id = stationIdentity(station);
        const quote = economy.quoteNpcSalvageIntake(id, manifest.lines);
        const qty = quote.ok ? quote.acceptedLines.reduce((sum, line) => sum + line.qty, 0) : 0;
        const distance = Math.hypot(station.pos.x - entity.pos.x, station.pos.z - entity.pos.z);
        if (qty > bestQty || (qty > 0 && qty === bestQty && distance < bestDistance)) {
          bestQty = qty; bestDistance = distance;
          probe.destination = station;
        }
      }
      entry._salvorIntakeProbe = probe;
    }
    const station = probe.destination;
    if (!station || station.alive === false || this.state.entities?.get(station.id) !== station) return { blocked: true, awaitingIntake: true };
    return { ...this._salvorTargetDescriptor(entity, station,
      Math.max(this._salvorReach(entity, station), station.data?.dockRadius || 0)),
      intakeRetry: { stationId: stationIdentity(station), manifestId: manifest.manifestId,
        generation: manifest.salvageIntakeGeneration || 0 } };
  },

  _salvorJobContext(intent) {
    const jobId = typeof intent?.jobId === 'string' ? intent.jobId : '';
    const entry = jobId && this.helpers?.npcJobs?.get(jobId);
    const entity = entry?.entityId != null ? this.state.entities?.get(entry.entityId) : null;
    if (!entry?.job || !entity || entity.alive === false) return null;
    const context = this._salvorRoleContext(entry, entity, entry.job);
    return context ? { ...context, entry } : null;
  },

  _resolveSalvorTargetFromWaypoint(waypointId, payload = null, entry = null) {
    // An adopted scavenger's target is a transient exact-object booking, not an ordinary
    // re-resolvable numeric-id commission. Its sidecar is established by the first real tractor
    // probe and remains the identity guard across an attachment clear or FLEE excursion.
    if (payload?.role === 'scavenger') {
      const target = this._retainedAdoptedSalvageTarget(entry);
      return target && waypointId === `hulk:${target.id}` ? target : null;
    }
    // An unavailable authored source is authoritative absence. It must not fall through
    // to the numeric id formerly occupied by that wreck, even in a legacy save.
    if (payload?.salvageSource) {
      const source = this._salvageSourceBindingFromPayload(payload);
      const salvageApi = this.helpers?.salvage;
      return source && typeof salvageApi?.entityForPoint === 'function'
        ? salvageApi.entityForPoint(source.salvagePointId, source.sourceKey) : null;
    }
    if (typeof payload?.targetKey === 'string') {
      return uniqueSalvageBody(this.state, payload.targetType, { kind: 'salvorTarget', key: payload.targetKey });
    }
    // Old ordinary jobs cannot prove which occupant they commissioned. Maintenance may
    // commission a newly observed takeable body, but old WORK/LOAD cannot consume one.
    return null;
  },

  _buildSalvorManifest(entity, seq, pool, source = null, workId = null) {
    const lines = [];
    let totalQty = 0;
    for (const commodityId of Object.keys(pool || {}).sort((a, b) => a.localeCompare(b))) {
      const qty = Math.max(0, Math.floor(Number(pool[commodityId]) || 0));
      if (qty <= 0) continue;
      lines.push({ commodityId, qty });
      totalQty += qty;
    }
    const seed = (this.state.meta && this.state.meta.seed) || 1;
    const freighterKey = entity && entity.data && entity.data.worldRecordId
      || entity && entity.id
      || 'npc-salvor';
    const marketKeys = lines.length
      ? lines.map((line) => line.commodityId)
      : FREIGHT_MARKET_KEYS_FALLBACK.slice();
    // Structural freight envelope only. Lines are overwritten from the real pool so we never mint
    // a random market draw in place of taken salvage.
    const manifest = buildCargoManifest({
      seed,
      freighterKey: workId || `${freighterKey}:salvage:${Math.max(0, seq | 0)}`,
      role: 'hauler',
      marketKeys,
      capacity: Math.max(0, totalQty),
    });
    manifest.lines = lines;
    manifest.totalQty = totalQty;
    manifest.role = 'salvor';
    // The cutter's extracted lot keeps one durable identity from wreck to yard. The source sequence
    // is the WORK intent that created the manifest, not a later unload attempt, so a rejected hold
    // can circle and retry without becoming a second market receipt.
    manifest.lotId = manifest.manifestId;
    manifest.salvageSeq = Math.max(0, seq | 0);
    if (source && source.sourceKey) {
      manifest.salvageSource = source.sourceKey;
      manifest.salvagePointId = source.salvagePointId || null;
    }
    return manifest;
  },

  _emptySalvorManifest(entity, seq) {
    return this._buildSalvorManifest(entity, seq, {});
  },

  _despawnSalvagePayload(entity, reason) {
    if (!entity || entity.type !== 'payload') return false;
    const removeEntity = this.helpers && this.helpers.removeEntity;
    if (typeof removeEntity === 'function') {
      removeEntity(entity.id, { immediate: true, reason: reason || 'salvor_absorbed' });
    } else entity.alive = false;
    return true;
  },

  _takeSalvageValueOntoSalvor(context, intent, target) {
    if (!context || !context.entity || !target) return false;
    const entry = this.helpers?.npcJobs?.get(context.jobId);
    const job = entry?.job;
    if (!job || entry.control || entry.entityId !== context.entity.id
      || this._resolveSalvorTargetFromWaypoint(job.route?.[1]?.id, job.payload, entry) !== target
      || !this._isSalvageableBody(target) || !this._salvorAtTarget(context.entity, target)) return false;
    const claimant = this._salvorClaimantOf(target);
    if (claimant && claimant !== context.worldRecordId) return false;
    const seq = Number.isSafeInteger(intent && intent.seq) && intent.seq >= 0 ? intent.seq : 0;
    const source = this._salvageSourceBinding(target);
    // A released worker's next commission may restart the same job sequence. Bind new cut/lot
    // identity to the existing durable source, not a reused entity id or the clock alone.
    const sourceIdentity = source?.sourceKey || this._salvorTargetKey(target);
    if (!sourceIdentity) return false;
    const workId = `npc-salvor-work:${context.worldRecordId}:${seq}:${sourceIdentity}`;
    this._ensureState();
    if (!Array.isArray(this.state.traffic.appliedSalvorWorkIds)) {
      this.state.traffic.appliedSalvorWorkIds = [];
    }
    if (this.state.traffic.appliedSalvorWorkIds.includes(workId)) return false;

    let pool = target.data && target.data.salvagePool
      ? { ...target.data.salvagePool }
      : {};
    if (source) {
      const salvageApi = this.helpers && this.helpers.salvage;
      if (!this._stampSalvorClaim(target, context.worldRecordId)
        || !salvageApi || typeof salvageApi.takeSource !== 'function') return false;
      const taken = salvageApi.takeSource({
        sourceKey: source.sourceKey,
        claimantId: context.worldRecordId,
        workId,
      });
      pool = taken && taken.ok ? taken.pool : {};
    }
    const total = this._salvagePoolTotal(pool);

    if (total > 0) {
      if (!source && !this._stampSalvorClaim(target, context.worldRecordId)) return false;
      const manifest = this._buildSalvorManifest(context.entity, seq, pool, source, workId);
      this._setTrafficManifest(context.entity, context.rec, manifest);
      // Drain the body so the player cannot double-take what the cutter already loaded.
      if (!source && target.data) {
        target.data.salvagePool = {};
        if (target.type === 'wreck') {
          target.data.salvageTimeLeft = 0;
          target.data._salvaged = true;
        }
        // FND-LIFE-65 repair: NPC extraction is a real collection of campaign stock.
        // An authored wreck's emptying must reach the durable ledger (same guard as
        // mining's drain write-through) or field re-entry resurrects the taken goods.
        if (target.data.persistenceOwner === 'salvage'
          && typeof target.data.salvagePointId === 'string' && target.data.salvagePointId) {
          const salvageApi = this.helpers && this.helpers.salvage;
          if (salvageApi && typeof salvageApi.noteAuthoredRemaining === 'function') {
            salvageApi.noteAuthoredRemaining({
              sectorId: target.data.homeSectorId || target.data.sectorId,
              salvagePointId: target.data.salvagePointId,
              remainingPool: {},
            });
          }
        }
      }
      if (target.type === 'payload') this._despawnSalvagePayload(target, 'salvor_absorbed');
    } else {
      this._setTrafficManifest(context.entity, context.rec, this._emptySalvorManifest(context.entity, seq));
      this._clearSalvorClaim(target, context.worldRecordId);
    }

    // Keep job planning payload honest for save/Continue observers.
    if (entry && entry.job) {
      entry.job.payload = {
        ...entry.job.payload,
        targetId: target.id,
        targetType: target.type,
        ...(source ? {
          salvageSource: source.sourceKey,
          salvagePointId: source.salvagePointId,
        } : {}),
        extracted: total > 0,
        totalQty: total,
        ...(total > 0 ? { salvageManifestId: context.entity.data.cargoManifest.manifestId,
          salvageLotId: context.entity.data.cargoManifest.lotId } : {}),
      };
    }

    this.state.traffic.appliedSalvorWorkIds.push(workId);
    if (this.state.traffic.appliedSalvorWorkIds.length > SALVOR_WORK_LEDGER_CAP) {
      this.state.traffic.appliedSalvorWorkIds.splice(
        0,
        this.state.traffic.appliedSalvorWorkIds.length - SALVOR_WORK_LEDGER_CAP,
      );
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('salvage:npcExtraction', {
        jobId: context.jobId,
        workId,
        salvorId: context.entity.id,
        targetId: target.id,
        targetType: target.type,
        salvageSource: source && source.sourceKey || null,
        sectorId: (this.state.world && this.state.world.currentSectorId) || null,
        totalQty: total,
        seq,
      });
    }
    return true;
  },

  _spawnGeneralSalvorNear(home, sectorId, seq) {
    if (!this.helpers || typeof this.helpers.spawnEntity !== 'function') return null;
    if (!home || !home.pos) return null;
    const def = TRAFFIC_ROLES.salvor;
    const sector = (this.state.world && this.state.world.sectors)
      ? this.state.world.sectors[sectorId]
      : null;
    const controllingFaction = (sector && sector.factionId)
      || (this.state.world && this.state.world.currentSector && this.state.world.currentSector.factionId)
      || 'faction_free';
    // Deterministic offset from the yard so two concurrent cutters do not stack on one point.
    const ang = ((hash32((this.state.meta && this.state.meta.seed) || 1, 'salvor_spawn', sectorId, seq) >>> 0)
      / 0xffffffff) * Math.PI * 2;
    const r = 100 + (seq % 3) * 28;
    // R16: a yard hull launches from the station apron the pilot is not sitting on.
    const pos = this._apronSeatAwayFromPlayer(home.pos, ang, r);
    const spec = makeShipEntitySpec(factionHullFor(def.ship, controllingFaction, () => 0.5), {
      team: def.team,
      factionId: controllingFaction,
      pos,
      ai: {
        archetype: def.archetype,
        passive: true,
        spawnContext: 'convoy_civilian',
      },
    });
    this._resolveSpawnClearance(spec);
    const ent = this.helpers.spawnEntity(spec);
    if (!ent) return null;
    this._stampTrafficDurableIdentity(ent, sectorId, 'salvor', def, 800 + (seq | 0));
    ent.data.trafficRole = 'salvor';
    ent.data.role = 'salvor';
    ent.data.homeStationId = stationIdentity(home);
    ent.data.trafficLabel = def.label;
    ent.data.generalSalvor = true;
    // Empty hold on commission — value is claimed from the wreck/payload, never pre-rolled.
    const empty = this._emptySalvorManifest(ent, 0);
    this._setTrafficManifest(ent, null, empty);
    this._active.push(ent.id);
    const rec = {
      id: ent.id,
      role: 'salvor',
      targetId: home.id,
      waitT: 0,
      nextTradeT: 0,
      orbitPhase: ang,
      dockSeq: 0,
      manifest: empty,
      generalSalvor: true,
    };
    this.state.traffic.freighters.push(rec);
    return { entity: ent, rec };
  },
  _salvorTargetDescriptor(worker, target, reach) {
    const workPose = this._salvorBodyState(worker);
    const pose = target === worker ? workPose : this._salvorBodyState(target);
    if (!workPose || !pose) return { blocked: true };
    return { pos: pose.pos, vel: pose.vel, workPose, reach, salvorPhysical: true,
      settled: salvorSettled(workPose, pose, reach) };
  },

  // Undefined delegates to another occupation, null is a failed binding.
  // A valid adopted worker has no traffic roster record.
  _activeSalvorContext(entry, entity) {
    const job = entry?.job;
    if (job?.kind !== 'salvor' || entity?.data?.ceresActivityCast || entity?.data?.activityActorSlotId) return undefined;
    const adopted = this._isAdoptedScavengerJob(entry, entity);
    if (!adopted && !job.route?.[0]?.id?.startsWith('yard:')) return undefined;
    const context = this._salvorRoleContext(entry, entity, job, adopted);
    return context && context.entity === entity && entry.entityId === entity.id
      && this.helpers.npcJobs?.get(job.id) === entry ? context : null;
  },

  _salvorWorkTarget(entry, entity) {
    const context = this._activeSalvorContext(entry, entity);
    if (!context) return context === undefined ? null : { blocked: true };
    const job = entry.job;
    const adoptedScavenger = context.rec === null;
    // Commission is the yard's dispatch paperwork, not a delivery manoeuvre. The cutter
    // already spawned near the yard; forcing it back to the berth delays urgent spill work.
    // Source work and the loaded return still require the native arrival gates below.
    if (job.phase === NPC_JOB_PHASE.COMMISSION) return null;
    if (job.phase === NPC_JOB_PHASE.FLEE || job.phase === NPC_JOB_PHASE.COMPLETE) return null;
    const ownedManifest = entity.data?.cargoManifest || context.rec?.manifest;
    if (ownedManifest?.salvageIntakeHeld && this._salvorOwnsExtractedManifest(job, ownedManifest)) {
      const waiting = this._salvorIntakeWaitTarget(entry, entity, ownedManifest);
      if (waiting) return waiting;
    }
    if (adoptedScavenger) {
      // WORK still requires the exact live, eligible wreck below. After a successful cut,
      // however, that same body is deliberately drained and marked salvaged. Let only the
      // extraction recorded on this exact job and its matching finite salvor hold finish LOAD;
      // otherwise the consumed wreck would block the cutter forever before the RETURN leg.
      const heldManifest = entity.data?.cargoManifest;
      const extractedQty = job.payload?.totalQty;
      const hasExtractedSalvorHold = job.phase === NPC_JOB_PHASE.LOAD
        && job.payload?.extracted === true
        && Number.isSafeInteger(extractedQty) && extractedQty > 0
        && heldManifest?.role === 'salvor'
        && validCausalManifest(heldManifest)
        && heldManifest.totalQty === extractedQty;
      const hasOwnedSalvorHold = this._salvorOwnsExtractedManifest(job, heldManifest);

      // Existing saved jobs still have a cut:hold origin. Once their own finite extraction is
      // aboard, migrate that destination once to the same salvor home used by new commissions.
      // The booked wreck must still resolve by its retained identity before it can supply a home.
      if (hasOwnedSalvorHold && job.route[0]?.id === 'cut:hold') {
        const retained = this._retainedAdoptedSalvageTarget(entry);
        if (!retained) return { blocked: true };
        const home = this._salvorHomeForTarget(this._sectorStations(), entry.sectorId, retained);
        if (!home) return { blocked: true };
        job.route[0] = { id: `yard:${stationIdentity(home)}`,
          pos: { x: home.pos.x, z: home.pos.z }, label: 'Scrap Yard' };
      }
      if (hasExtractedSalvorHold) return this._salvorTargetDescriptor(entity, entity, 1);
      const adoptedReturningHome = hasOwnedSalvorHold
        && job.route[0]?.id?.startsWith('yard:')
        && [NPC_JOB_PHASE.RETURN, NPC_JOB_PHASE.APPROACH, NPC_JOB_PHASE.UNLOAD].includes(job.phase);

      // The first native attachment probe establishes the retained object sidecar. Until then,
      // let the existing explicit booking resolver perform its one normal initial bind. A
      // persisted identity also authorizes rebinding after Continue; never fall back to the old
      // numeric slot once that identity exists.
      if (!adoptedReturningHome) {
        if (!entry._salvorBookedTarget && !entry.towTargetRef && !job.payload?.targetIdentity) return null;
        const target = this._retainedAdoptedSalvageTarget(entry);
        const claimant = target && this._salvorClaimantOf(target);
        if (target && this._isSalvageableBody(target)
          && (!claimant || claimant === context.worldRecordId)) {
          return this._salvorTargetDescriptor(entity, target, this._salvorReach(entity, target));
        }
        if (target) return { blocked: true };

        // A shelved booked hulk still supplies a route pose, never a work body. The world owner
        // advances that exact far record and requests promotion only when this live worker reaches
        // the physical-work band. ready:false keeps the job clock stopped until a real native body
        // is restored; the extraction path continues resolving only active salvageable entities.
        const world = this._registry?.get?.('world');
        const workPose = this._salvorBodyState(entity);
        const targetPose = world?.requestAdoptedSalvorTargetMaterialization?.({
          jobId: job.id,
          workerWorldRecordId: context.worldRecordId,
          targetIdentity: job.payload?.targetIdentity,
          targetType: job.payload?.targetType,
          sectorId: entry.sectorId || entity.homeSectorId || entity.data?.homeSectorId
            || entity.data?.sectorId || this.state.world?.currentSectorId,
          approachBandWU: this._salvorReach(entity, entry._salvorBookedTarget?.entity
            || { radius: 0, type: job.payload?.targetType }),
        });
        if (!targetPose || !workPose) return { blocked: true };
        if (targetPose.claimant && targetPose.claimant !== context.worldRecordId) return { blocked: true };
        const poseTarget = { type: targetPose.type, radius: targetPose.radius, mass: targetPose.mass };
        return {
          pos: targetPose.pos,
          vel: targetPose.vel,
          workPose,
          reach: this._salvorReach(entity, poseTarget),
          salvorPhysical: true,
          settled: false,
          ready: false,
        };
      }
    }
    const carried = ownedManifest?.totalQty > 0;
    const homeLeg = job.payload?.sourceUnavailable === true || (carried && job.phase !== NPC_JOB_PHASE.LOAD) || job.phase === NPC_JOB_PHASE.RETURN
      || (job.routeIndex === 0 && job.phase !== NPC_JOB_PHASE.TRANSIT);
    if (homeLeg) {
      const stationId = job.route[0].id.slice(5);
      const home = this._sectorStations().find(station => stationIdentity(station) === stationId);
      if (!home) return { blocked: true };
      return this._salvorTargetDescriptor(entity, home, Math.max(this._salvorReach(entity, home), home.data?.dockRadius || 0));
    }
    // Once the finite load is aboard, the short wrangle act finishes where it was cut.
    // A consumed payload need not remain alive to authorize the already-conserved hold.
    if (carried && job.phase === NPC_JOB_PHASE.LOAD) {
      return this._salvorTargetDescriptor(entity, entity, 1);
    }
    const target = this._resolveSalvorTargetFromWaypoint(job.route[1]?.id, job.payload);
    const claimant = target && this._salvorClaimantOf(target);
    if (!target || !this._isSalvageableBody(target) || (claimant && claimant !== context.worldRecordId)) {
      return { blocked: true };
    }
    return this._salvorTargetDescriptor(entity, target, this._salvorReach(entity, target));
  },

  _salvorSourceTarget(entry, entity) {
    const context = this._activeSalvorContext(entry, entity);
    if (!context) return context;
    const job = entry.job;
    if (context.rec === null) {
      // Undefined is the existing opt-in sentinel for the first exact booking lookup. Once the
      // tractor probe retains the object, null means that exact object is unavailable. A saved
      // stable identity may rebind after Continue; otherwise do not search for a replacement.
      if (!entry._salvorBookedTarget && !entry.towTargetRef && !job.payload?.targetIdentity) return undefined;
      const target = this._retainedAdoptedSalvageTarget(entry);
      const claimant = target && this._salvorClaimantOf(target);
      return target && this._isSalvageableBody(target)
        && (!claimant || claimant === context.worldRecordId) ? target : null;
    }
    const target = this._resolveSalvorTargetFromWaypoint(job.route[1]?.id, job.payload);
    const claimant = target && this._salvorClaimantOf(target);
    return target && (!claimant || claimant === context.worldRecordId) ? target : null;
  },

  _salvorAtTarget(worker, target, reach = this._salvorReach(worker, target)) {
    return salvorSettled(this._salvorBodyState(worker), this._salvorBodyState(target), reach);
  },

  _salvorReach(worker, target) {
    return hullEnvelopeWu(worker) + hullEnvelopeWu(target) + 22;
  },

  _salvorBodyState(entity) {
    if (!entity || entity.alive === false || this.state.entities?.get(entity.id) !== entity) return null;
    if (this.state.settings?.gameplay?.physicsBackend !== 'rapier-dynamic') {
      return { pos: entity.pos, vel: entity.vel || { x: 0, z: 0 } };
    }
    const physics = this._registry?.get('physics'), owner = physics?._sg02;
    const record = owner?.records.get(entity.id);
    if (physics?._nativeRestorePending || physics?._nativeRestoreDeferred
      || !physicsBodyNativeReady(entity) || record?.entity !== entity || !record.body
      || !Number.isInteger(owner?._simTick) || this.state.tick - owner._simTick < 0
      || this.state.tick - owner._simTick > 2) return null;
    try {
      if (record.body.isEnabled() === false) return null;
      // A wreck at rest sleeps; it must still be cuttable.
      if (record.spec.dynamic !== false && !bodyReadCurrent(record, owner.tick)) return null;
      const pos = record.body.translation(), vel = record.body.linvel();
      const rotation = record.body.rotation(), angular = record.body.angvel();
      const origin = owner._frameOrigin || { x: 0, z: 0 };
      if (![pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, rotation.x, rotation.y, rotation.z,
        rotation.w, angular.x, angular.y, angular.z].every(Number.isFinite)) return null;
      return { pos: { x: pos.x + origin.x, y: pos.y, z: pos.z + origin.z },
        vel: { x: vel.x, y: vel.y, z: vel.z } };
    } catch { return null; }
  },

  _salvorSourceShelved(payload) {
    const source = this._salvageSourceBindingFromPayload(payload);
    const matches = (this.state.world?.farActors?.rows || []).filter(row => row.alive !== false
      && (source ? row.data?.salvagePointId === source.salvagePointId && row.data?.salvageSourceKey === source.sourceKey
        : typeof payload?.targetKey === 'string' && row.type === payload.targetType
          && row.data?.salvorTargetKey === payload.targetKey));
    return matches.length === 1;
  },

  _salvorTargetKey(entity) {
    if (!entity?.data || this.state.entities?.get(entity.id) !== entity) return null;
    if (typeof entity.data.salvorTargetKey !== 'string') {
      entity.data.salvorTargetKey = `salvor:${this.state.meta?.seed || 1}:${entity.id}:${entity.occupantGeneration}`;
    }
    return entity.data.salvorTargetKey;
  },

  // Read the step grid once for spacing off the nose and solid cover on the
  // intended leg. A distant hull's spawn order cannot hide a nearby obstacle.
  _driveTrafficLeg(e, target, dist, aim, expressBoost, stationTraffic, patrol = false) {
    const personality = !patrol && !e.data?.scenarioActorId && pilotPersonalityDef(this.state, e);
    const band = personality ? Math.max(personality.spacingLookaheadWu || 0,
      personality.boostWhenClearWu || 0, personality.boostWhenNearWu || 0) : 0;
    const course = TRAFFIC_COURSE;
    const avoid = !e.data?.scenarioActorId && !e.data?.jobId && !e.data?.activityActorSlotId;
    const fx = Math.cos(aim), fz = Math.sin(aim);
    const speed = (e.vel?.x || 0) * fx + (e.vel?.z || 0) * fz;
    const sight = avoid ? Math.min(dist, Math.max(course.sightWu, speed * course.sightSeconds)) : 0;
    const margin = trafficRadius(e) + course.clearanceWu;
    let hullD2 = Infinity, first = sight, side = 0, offset = 0;
    if (this.state && (band || sight)) {
      const nearby = queryStepColliders(this.state, e.pos, Math.max(band, sight + margin),
        this._trafficSightScratch || (this._trafficSightScratch = []));
      const nx = Math.cos(e.rot || 0), nz = Math.sin(e.rot || 0);
      for (let i = 0; i < nearby.length; i++) {
        const other = nearby[i];
        if (other === e || other === target) continue;
        const dx = other.pos.x - e.pos.x, dz = other.pos.z - e.pos.z;
        if (band && (other.type === 'ship' || other.type === 'drone')) {
          const d2 = dx * dx + dz * dz;
          if (d2 <= band * band && d2 < hullD2 && dx * nx + dz * nz > 0) hullD2 = d2;
          continue;
        }
        if (!sight || (other.type !== 'asteroid' && other.type !== 'wreck')) continue;
        const along = dx * fx + dz * fz;
        const width = margin + trafficRadius(other);
        const lateral = dz * fx - dx * fz;
        if (along <= 0 || along - width >= first || Math.abs(lateral) >= width) continue;
        const entry = along - Math.sqrt(width * width - lateral * lateral);
        if (entry >= first) continue;
        first = entry;
        side = lateral > 0 ? -1 : 1;
        offset = side * Math.atan2(width - Math.abs(lateral), along);
      }
      nearby.length = 0;
    }
    const drive = personality && pilotPersonalityDrive(personality, {
      distToTarget: dist, distToHullAhead: hullD2 < Infinity ? Math.sqrt(hullD2) : -1,
      simTime: this.state.simTime, hullId: e.id,
    });
    const throttle = patrol ? Math.min(1, dist / TRAFFIC_ROLES.patrol.speed) : drive?.moveZ ?? 1;
    this._routeIntent(e, side * course.bypassStrafe, side ? Math.min(throttle, course.bypassThrottle) : throttle,
      !side && (expressBoost || !!drive?.boost), aim + (offset || drive?.aimAngleOffset || 0), stationTraffic ? false : undefined);
  },

  _releaseShelvedSalvorClaims(worldRecordId) {
    // Traffic still owns this reservation while the world owns its lean projection.
    // A lost worker must not leave the preserved ordinary source permanently reserved.
    const table = this.state.world?.farActors;
    for (const row of table?.rows || []) {
      if (typeof row.data?.salvorTargetKey !== 'string' || row.data.salvorClaimedBy !== worldRecordId) continue;
      this._clearSalvorClaim(row, worldRecordId);
      markAuxRowDirty(table, row.id);
    }
  },

};
