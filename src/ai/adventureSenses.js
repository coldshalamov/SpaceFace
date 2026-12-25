// Adventure enemy senses — the first-hour readability of being seen.
//
// In the persistent world an ordinary ship is not born knowing where you are. It sits unaware
// on its post, grows suspicious when you cross its outer ring, engages when you close inside
// its perception (or when a wingman's call or your own gunfire gives you away), and — leashed
// too far from its post, wounded, or having lost you — turns for home and settles back down.
//
// Law: pure and deterministic on state.simTime only. No DOM, no Three.js, no rng, no writes
// into any serialized shape — per-state records live in a module-scoped WeakMap keyed by the
// state object, so saves never see them. Swarm and 47-A/scripted enemies are exempt: the
// arena owns its own aggression and scripted actors keep their authored behavior.

import { entityIndexFresh, entityListPosition, queryLane, queryVersion } from '../core/entityQuery.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { recentlyDamagedBy } from '../combat/trace.js';

export const SENSE_STATE = Object.freeze({
  UNAWARE: 'unaware',
  SUSPICIOUS: 'suspicious',
  ENGAGED: 'engaged',
  RETURNING: 'returning',
});

export const DEFAULT_ADVENTURE_PERCEPTION_WU = 900;
export const SUSPICIOUS_RING_MULT = 1.35;
export const SUSPICIOUS_ALERT_S = 2.5;
export const EARSHOT_CALL_WU = 450;
export const ADVENTURE_LEASH_WU = 1800;
export const RETURN_WOUNDED_FRAC = 0.50;
export const LOST_PLAYER_RETURN_S = 8.0;

const recordsByState = new WeakMap();

// Worker transitions feed a read-only presentation mirror. Steering and radio decisions
// continue to consult the simulation's records alone.
const presentationByState = new WeakMap();

function bagFor(state, store = recordsByState) {
  // SpaceFace reuses the SAME state object across sector jumps: the records bag is keyed by
  // sector, so a jump clears every stale sense record automatically.
  const sectorId = state?.world?.currentSectorId ?? null;
  let bag = store.get(state);
  if (!bag || bag.sectorId !== sectorId) {
    bag = { sectorId, recs: new WeakMap(), engagedCache: null };
    store.set(state, bag);
  }
  return bag;
}

function recordsFor(state, store = recordsByState) {
  return bagFor(state, store).recs;
}

function currentRecord(recs, entity) {
  const rec = recs.get(entity);
  return rec && rec.id === entity.id && rec.generation === entity.occupantGeneration ? rec : null;
}

/** Drop every sense record for a state — sector transitions and tests. */
export function resetAdventureSenses(state) {
  recordsByState.delete(state);
  presentationByState.delete(state);
}

/**
 * True only for an ordinary Adventure ship/drone: never the arena, never a scripted,
 * mission, boss, bounty or champion actor — those keep their authored behavior.
 */
export function isAdventureSensesActive(state, entity) {
  return !!state && !arenaActive(state.run) && ordinaryObserver(state, entity);
}

function arenaActive(run) {
  return run?.kind === 'survival' && run.phase && run.phase !== 'inactive';
}

function ordinaryObserver(state, entity) {
  if (entity?.id == null || entity.id === state.playerId || (entity.type !== 'ship' && entity.type !== 'drone')) return false;
  const d = entity.data;
  return !d || !(d.missionTag || d.storyTag || d.scenarioRole || d.encounterId || d.boss || d.bountyTarget || d.ambientRaidId);
}

function cloakFactor(state, target) {
  try {
    if (target?.data?.cloakActive === true || state?.massline2?.cloak?.active === true) return 0.5;
  } catch (_) { /* presentation probe only */ }
  return 1;
}

// Tick and fire decisions share only membership. The ship lane survives projectile
// churn. Hearing still checks team, life, current occupant and position on each call.
// A cold tick needs its own initial snapshot for ordered alert propagation.
function engagedWingmen(state, bag, batch = false) {
  const list = state.entityList;
  const index = state.entityIndex;
  const indexed = entityIndexMarked(index) && index.ready === true && Array.isArray(index.shipLike)
    && (index._sourceList == null || (index._sourceList === list && index._sourceLength === list?.length));
  const candidates = indexed ? index.shipLike : list;
  const lane = indexed && index.laneVersions ? queryVersion(state, 'shipLike') : -1;
  const version = lane >= 0 ? lane : indexed ? index.version : null;
  const cacheable = Number.isFinite(version);
  if (!cacheable && !batch) return candidates;
  const cache = bag.engagedCache;
  if (cacheable && cache && cache.index === index && cache.candidates === candidates
    && cache.list === list && cache.version === version && cache.lane === lane
    && (lane >= 0 || cache.length === list?.length)) return cache.subset;
  const subset = [];
  for (const other of candidates || []) {
    if (other && currentRecord(bag.recs, other)?.sense === SENSE_STATE.ENGAGED) subset.push(other);
  }
  bag.engagedCache = cacheable ? { index, candidates, list, version, lane, length: list?.length, subset } : null;
  return subset;
}

function heardEngagedWingman(entity, recs, x, z, candidates) {
  if (!candidates?.length) return false;

  const team = entity.team;
  for (const other of candidates) {
    if (!other || other === entity || other.id == null) continue;
    if (team != null && other.team !== team) continue;
    if (other.type !== 'ship' && other.type !== 'drone') continue;
    const pos = other.pos;
    if (!pos || other.alive === false) continue;
    const dx = pos.x - x, dz = pos.z - z;
    if (Math.abs(dx) > EARSHOT_CALL_WU || Math.abs(dz) > EARSHOT_CALL_WU) continue;
    if (currentRecord(recs, other)?.sense !== SENSE_STATE.ENGAGED || Math.hypot(dx, dz) > EARSHOT_CALL_WU) continue;
    return true;
  }
  return false;
}

/**
 * Evaluate and advance one entity's sense state against a target. Returns a frozen readout;
 * the mutable record lives in the module WeakMap, never on the state.
 */
export function evaluateAdventureSense(state, entity, target, opts = {}) {
  const nowS = Number.isFinite(opts.nowS) ? opts.nowS
    : (Number.isFinite(state && state.simTime) ? state.simTime : 0);
  const stealth = Number.isFinite(opts.stealthFactor) ? opts.stealthFactor : cloakFactor(state, target);
  return advanceSense(state, entity, bagFor(state), nowS, target?.pos, stealth, opts);
}

function advanceSense(state, entity, bag, nowS, targetPos, stealth, opts, callers, rec = currentRecord(bag.recs, entity)) {
  const recs = bag.recs;
  const pos = entity.pos;
  const ai = entity.data?.ai;
  if (!rec) {
    const home = ai?.homePos;
    rec = {
      id: entity.id, generation: entity.occupantGeneration,
      sense: SENSE_STATE.UNAWARE,
      postX: home && Number.isFinite(home.x) ? home.x : (pos ? pos.x : 0),
      postZ: home && Number.isFinite(home.z) ? home.z : (pos ? pos.z : 0),
      suspiciousSinceS: null,
      lastSeenS: -Infinity,
      suspiciousProgress: 0,
      lastTransitionS: -Infinity,
      lastTransitionFrom: null,
    };
    recs.set(entity, rec);
  }

  const prevSense = rec.sense;

  const ex = pos ? pos.x : 0, ez = pos ? pos.z : 0;
  const dist = Math.hypot((targetPos ? targetPos.x : 0) - ex, (targetPos ? targetPos.z : 0) - ez);
  let perception = Math.max(150, Number(ai?.perceptionRange || entity.sensorRange) || DEFAULT_ADVENTURE_PERCEPTION_WU);
  if (stealth < 1) perception *= Math.max(0.5, stealth);

  const contact = dist <= perception || opts?.recentlyDamaged || opts?.allyAlerted === true
    || (callers && recentlyDamagedBy(state, entity.id, state.playerId))
    || heardEngagedWingman(entity, recs, ex, ez, callers ?? engagedWingmen(state, bag));
  // Only a lost contact needs the leash test. Public readouts still include the full distance.
  const distFromPost = opts || (!contact && (prevSense === SENSE_STATE.ENGAGED || prevSense === SENSE_STATE.RETURNING))
    ? Math.hypot(ex - rec.postX, ez - rec.postZ) : 0;
  if (contact) {
    rec.sense = SENSE_STATE.ENGAGED;
    rec.lastSeenS = nowS;
    rec.suspiciousSinceS = null;
  } else if (rec.sense === SENSE_STATE.ENGAGED) {
    if (distFromPost > ADVENTURE_LEASH_WU
      && ((entity.hullMax > 0 && entity.hull / entity.hullMax < RETURN_WOUNDED_FRAC)
        || (nowS - rec.lastSeenS) > LOST_PLAYER_RETURN_S)) {
      rec.sense = SENSE_STATE.RETURNING;
    }
  } else if (rec.sense === SENSE_STATE.RETURNING) {
    if (distFromPost <= 220) {
      rec.sense = SENSE_STATE.UNAWARE;
      rec.suspiciousSinceS = null;
    }
  } else if (rec.sense === SENSE_STATE.UNAWARE) {
    if (dist <= perception * SUSPICIOUS_RING_MULT) {
      rec.sense = SENSE_STATE.SUSPICIOUS;
      rec.suspiciousSinceS = nowS;
    }
  } else if (rec.sense === SENSE_STATE.SUSPICIOUS) {
    if (dist > perception * SUSPICIOUS_RING_MULT * 1.1) {
      rec.sense = SENSE_STATE.UNAWARE;
      rec.suspiciousSinceS = null;
    } else if ((nowS - rec.suspiciousSinceS) >= SUSPICIOUS_ALERT_S) {
      rec.sense = SENSE_STATE.ENGAGED;
      rec.lastSeenS = nowS;
    }
  }

  // Progress of the suspicion fuse: 0 unaware/engaged/returning, climbing 0..1 while suspicious.
  if (rec.sense === SENSE_STATE.SUSPICIOUS && rec.suspiciousSinceS != null) {
    rec.suspiciousProgress = Math.max(0, Math.min(1, (nowS - rec.suspiciousSinceS) / SUSPICIOUS_ALERT_S));
  } else {
    rec.suspiciousProgress = 0;
  }
  if (rec.sense !== prevSense) {
    rec.lastTransitionS = nowS;
    rec.lastTransitionFrom = prevSense;
    if (prevSense === SENSE_STATE.ENGAGED || rec.sense === SENSE_STATE.ENGAGED) bag.engagedCache = null;
  }

  if (!opts) return rec;
  return Object.freeze({
    state: rec.sense,
    dist,
    perception,
    distFromPost,
    suspiciousProgress: rec.suspiciousProgress,
    lastTransitionS: rec.lastTransitionS,
    lastTransitionFrom: rec.lastTransitionFrom,
    postX: rec.postX,
    postZ: rec.postZ,
  });
}

/**
 * Pure read of one entity's live sense record — null when the entity has no record or senses
 * do not apply. Never advances the machine; use evaluateAdventureSense / updateAdventureSenses.
 */
function activeSense(state, entity) {
  const bag = recordsByState.get(state);
  if (!bag || bag.sectorId !== (state.world?.currentSectorId ?? null) || !isAdventureSensesActive(state, entity)) return null;
  return currentRecord(bag.recs, entity);
}

export function adventurePilotEngaged(state, entity) {
  return activeSense(state, entity)?.sense === SENSE_STATE.ENGAGED;
}

export function mirrorAdventureSense(state, edge) {
  const e = state?.entities?.get(edge?.entityId);
  if (!e || e.alive === false || !isAdventureSensesActive(state, e)
    || (edge.occupantGeneration ?? null) !== (e.occupantGeneration ?? null)
    || edge.sectorId !== (state.world?.currentSectorId ?? null) || !Number.isFinite(edge.simTime)) return;
  // Same-thread HUDs already see the authoritative record.
  if (activeSense(state, e)) return;
  const rows = recordsFor(state, presentationByState);
  if (currentRecord(rows, e)?.lastTransitionS > edge.simTime) return;
  rows.set(e, {
    id: e.id, generation: e.occupantGeneration, sense: edge.to,
    lastTransitionFrom: edge.from, lastTransitionS: edge.simTime,
    postX: edge.postX, postZ: edge.postZ,
  });
}

export function adventureSenseFor(state, entity) {
  let rec = activeSense(state, entity);
  let progress = rec?.suspiciousProgress || 0;
  if (!rec) {
    const bag = presentationByState.get(state);
    if (!bag || bag.sectorId !== (state.world?.currentSectorId ?? null)
      || !isAdventureSensesActive(state, entity)) return null;
    rec = currentRecord(bag.recs, entity);
    if (!rec || entity.alive === false) return null;
    if (rec.sense === SENSE_STATE.SUSPICIOUS) {
      progress = Math.min(1, Math.max(0, (state.simTime - rec.lastTransitionS) / SUSPICIOUS_ALERT_S));
    }
  }
  return Object.freeze({
    state: rec.sense,
    postX: rec.postX,
    postZ: rec.postZ,
    suspiciousProgress: progress,
    lastTransitionS: rec.lastTransitionS,
    lastTransitionFrom: rec.lastTransitionFrom,
  });
}

/**
 * W2: the per-tick Adventure sense driver. Advances every hostile ordinary ship/drone against
 * the living player so the machine moves even before a fire window opens, stamps transition
 * times, and announces every state change on the bus. Swarm/scripted/peaceful actors exempt.
 */
export function updateAdventureSenses(state, bus = null, hostileForAI = standaloneHostility) {
  if (!state || arenaActive(state.run)) return 0;
  // state.player is metadata (credits/tether/targetId) with no pos — the live ship entity
  // is state.entities.get(state.playerId).
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || player.alive === false || !player.pos) return 0;
  const nowS = Number.isFinite(state.simTime) ? state.simTime : 0;
  let advanced = 0;
  const all = state.entityList || [];
  const bag = bagFor(state);
  // Core retires ships and debris by swapping rows independently. Preserve
  // entityList order: a wingman's alert reaches later pilots on this tick.
  let list = entityIndexFresh(state) && state.entityIndex.shipLike?.length * 2 < all.length
    ? queryLane(state, 'shipLike', bag.pilots ??= [], 'list') : all;
  const recs = bag.recs;
  let callers;
  let playerPos = player.pos, stealth = cloakFactor(state, player);
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false || !entity.pos) continue;
    if (!ordinaryObserver(state, entity)) continue;
    // Only threats to the player ever grow suspicious — peaceful civilians/friendlies never do.
    if (hostileForAI) {
      if (!hostileForAI(state, entity, player)) continue;
    } else if (entity.team != null && player.team != null && entity.team === player.team) continue;
    callers ??= engagedWingmen(state, bag, true);
    const rec = currentRecord(recs, entity);
    const prev = rec ? rec.sense : SENSE_STATE.UNAWARE;
    const after = advanceSense(state, entity, bag, nowS, playerPos, stealth, null, callers, rec);
    if (after && after.sense !== prev) {
      if (after.sense === SENSE_STATE.ENGAGED) callers.push(entity);
      advanced += 1;
      if (bus && typeof bus.emit === 'function') {
        // A synchronous listener can spawn or retire a later hull. Resume
        // on the live array at exactly the position its iterator would use.
        if (list !== all) {
          i = entityListPosition(all, entity);
          list = all;
        }
        bus.emit('ai:senseTransition', {
          entityId: entity.id, from: prev, to: after.sense,
          occupantGeneration: entity.occupantGeneration, sectorId: state.world?.currentSectorId ?? null,
          postX: after.postX, postZ: after.postZ,
          x: entity.pos.x, z: entity.pos.z, simTime: nowS,
        });
        if (arenaActive(state.run)) break;
        playerPos = player.pos;
        stealth = cloakFactor(state, player);
      }
    }
  }
  if (bag.pilots) bag.pilots.length = 0;
  return advanced;
}

// Standalone drivers can supply an override. Importing tactical AI must not
// silently change the hostility policy of another simulation.
let standaloneHostility = null;
export function bindAdventureSensesHostility(isHostileForAI) {
  standaloneHostility = typeof isHostileForAI === 'function' ? isHostileForAI : null;
}

/** fh2-u-ghost-eavesdrop: a pack is the existing flight grouping — ships sharing
 *  data.ai.wingId (or squadId). Null for solo hulls, which own no pack order to spoof. */
export function packIdForEntity(entity) {
  const ai = entity && entity.data && entity.data.ai;
  const id = ai && (ai.wingId != null && ai.wingId !== '' ? ai.wingId : ai.squadId);
  return id == null || id === '' ? null : String(id);
}

/**
 * fh2-u-ghost-eavesdrop: the spoofed destination order band radio filed for this hull's pack, if
 * any. Band radio owns the saved rows (state.bandRadio.ghost.spoofed); senses only read them —
 * one writer, and the row survives save/load because band radio state does. A row filed in
 * another sector is stale and reads as no order. Pure read, never advances the machine.
 */
export function spoofedOrderFor(state, entity) {
  // CX-fh2-u-ghost-eavesdrop-F (defect 6): a friendly/lawful/protected hull never takes a
  // spoofed order, even if a stale row names its pack.
  const orders = state?.bandRadio?.ghost?.spoofed;
  if (!orders || !isAdventureSensesActive(state, entity) || entity.data?.ai?.lawful) return null;
  const packId = packIdForEntity(entity);
  const row = packId && orders[packId];
  if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.z)) return null;
  const playerEnt = typeof state.entities?.get === 'function' ? state.entities.get(state.playerId) : null;
  if (entity.team != null && entity.team === playerEnt?.team) return null;
  const here = state.world && state.world.currentSectorId;
  if (row.sectorId && here && row.sectorId !== here) return null;
  return Object.freeze({
    packId,
    x: row.x,
    z: row.z,
    label: typeof row.label === 'string' && row.label ? row.label : null,
    hazardId: typeof row.hazardId === 'string' && row.hazardId ? row.hazardId : null,
  });
}

/**
 * W2: pure steering law for a sensed-but-not-engaged Adventure ship. Suspicious ships turn
 * toward the disturbance and close cautiously with weapons cold; returning ships break off
 * and fly home. Anything engaged or unaware keeps its ordinary doctrine behavior (null).
 */
export function adventureSenseSteeringOverride(state, entity, target) {
  // fh2-u-ghost-eavesdrop: a spoofed pack order outranks investigate/return-to-post and steers
  // even a never-sensed hull — the pack believes the order is its own. Engaged ships keep their
  // combat steering: the spoof re-points a travelling pack, it does not talk a fighting one down.
  const sense = activeSense(state, entity);
  if (sense?.sense === SENSE_STATE.ENGAGED) return null;
  const spoof = spoofedOrderFor(state, entity);
  if (spoof) {
    return Object.freeze({
      mode: 'spoofed_order',
      goalX: spoof.x,
      goalZ: spoof.z,
      speedScale: 0.85,
      holdFire: true,
      packId: spoof.packId,
      hazardId: spoof.hazardId,
    });
  }
  if (!sense) return null;
  if (sense.sense === SENSE_STATE.SUSPICIOUS && target && target.pos) {
    return Object.freeze({
      mode: 'investigate',
      goalX: target.pos.x,
      goalZ: target.pos.z,
      speedScale: 0.45,
      holdFire: true,
    });
  }
  if (sense.sense === SENSE_STATE.RETURNING) {
    return Object.freeze({
      mode: 'return_to_post',
      goalX: sense.postX,
      goalZ: sense.postZ,
      speedScale: 0.75,
      holdFire: true,
    });
  }
  return null;
}

// The firing gate already knows this is the player and there was no damage.
// Advance the same machine without building a frozen diagnostic readout.
export function adventureFireSense(state, entity, player, tick) {
  if (!isAdventureSensesActive(state, entity)) return SENSE_STATE.ENGAGED;
  const nowS = Number.isFinite(state.simTime) ? state.simTime : tick / 60;
  return advanceSense(state, entity, bagFor(state), Number.isFinite(nowS) ? nowS : 0,
    player.pos, cloakFactor(state, player), null).sense;
}

/**
 * The engagement-authority adapter: is this actor blocked from offending against the player
 * because its senses have not found them? Anything that is not an ordinary Adventure ship
 * eyeing the player is never blocked here.
 */
export function shouldBlockForAdventureSense(state, entity, target, opts = {}) {
  if (!isAdventureSensesActive(state, entity) || !target || target.id !== (state && state.playerId)) {
    return { blocked: false, sense: SENSE_STATE.ENGAGED };
  }
  const res = evaluateAdventureSense(state, entity, target, opts);
  return { blocked: res.state !== SENSE_STATE.ENGAGED, sense: res.state, detail: res };
}
