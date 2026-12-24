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

import { entityIndexFresh, entityListPosition, queryLane } from '../core/entityQuery.js';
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
    // senseEpoch advances on every sense transition (the only writer of sim records):
    // a shared engaged-wingman subset keyed on it can never serve a stale member.
    // engagedCache is that subset, valid only while its snapshot key (index identity,
    // membership version, candidate list, epoch) is unchanged — see engagedWingmanSubset.
    bag = { sectorId, recs: new WeakMap(), senseEpoch: 0, engagedCache: null };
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
  if (!state || !entity || entity.id == null) return false;
  if (state.run && state.run.kind === 'survival' && state.run.phase && state.run.phase !== 'inactive') return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  if (entity.id === state.playerId) return false;
  const d = entity.data || {};
  if (d.missionTag || d.storyTag || d.scenarioRole || d.encounterId || d.boss || d.bountyTarget || d.ambientRaidId) return false;
  return true;
}

function cloakFactor(state, entity, target) {
  try {
    if (target && target.data && target.data.cloakActive === true) return 0.5;
    if (state && state.massline2 && state.massline2.cloak && state.massline2.cloak.active === true) return 0.5;
  } catch (_) { /* presentation probe only */ }
  return 1;
}

function wingmanCandidates(state) {
  const list = state.entityList;
  const index = state.entityIndex;
  // Core stamps the source when it reconciles; older ready indexes can lack the stamp.
  const indexed = entityIndexMarked(index) && index.ready === true && Array.isArray(index.shipLike)
    && (index._sourceList == null || (index._sourceList === list && index._sourceLength === list?.length));
  return indexed ? index.shipLike : list;
}

/**
 * The already-engaged wingman subset for this state, shared across repeated single-observer
 * checks (engagement authority calls evaluateAdventureSense per fire decision) while the
 * input snapshot is unchanged. heardEngagedWingman re-runs its full per-observer predicates
 * (self, team, type, pos, alive, record, earshot distance) on every member of the subset, so
 * observer moves, deaths and record changes between calls are still seen exactly; the subset
 * only saves re-scanning the whole candidate list to rediscover who is engaged.
 *
 * Sharing is gated on the indexed world, where the entity index is an identity-stable
 * membership snapshot: same index object, same finite membership version, same shipLike
 * array and same source list/length (the latch wingmanCandidates already trusts). The sim
 * sense epoch additionally invalidates on any transition, so a wingman engaging between two
 * checks at the same simTime still alerts the next observer. The cold entityList has no
 * membership version — a same-length swap would be invisible — so cold worlds keep the
 * per-call full scan, byte-for-byte the old behavior. Returns null when not indexed.
 */
function engagedWingmanSubset(state, bag) {
  const list = state.entityList;
  const index = state.entityIndex;
  const indexed = entityIndexMarked(index) && index.ready === true && Array.isArray(index.shipLike)
    && Number.isFinite(index.version)
    && (index._sourceList == null || (index._sourceList === list && index._sourceLength === list?.length));
  if (!indexed) return null;
  const cache = bag.engagedCache;
  if (cache && cache.index === index && cache.candidates === index.shipLike
    && cache.list === list && cache.listLength === list?.length
    && cache.version === index.version && cache.epoch === bag.senseEpoch) {
    return cache.subset;
  }
  const subset = [];
  for (const other of index.shipLike) {
    if (!other || other.id == null || !other.pos || other.alive === false) continue;
    if (other.type !== 'ship' && other.type !== 'drone') continue;
    if (currentRecord(bag.recs, other)?.sense !== SENSE_STATE.ENGAGED) continue;
    subset.push(other);
  }
  bag.engagedCache = {
    index, candidates: index.shipLike, list, listLength: list?.length,
    version: index.version, epoch: bag.senseEpoch, subset,
  };
  return subset;
}

function heardEngagedWingman(entity, recs, x, z, candidates) {
  if (!candidates?.length) return false;

  const team = entity.team;
  for (const other of candidates) {
    if (!other || other === entity || other.id == null) continue;
    if (team != null && other.team !== team) continue;
    if (other.type !== 'ship' && other.type !== 'drone') continue;
    if (!other.pos || other.alive === false || currentRecord(recs, other)?.sense !== SENSE_STATE.ENGAGED) continue;
    if (Math.hypot(other.pos.x - x, other.pos.z - z) > EARSHOT_CALL_WU) continue;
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
  return advanceSense(state, entity, target, bagFor(state), nowS, opts.recentlyDamaged, opts);
}

function advanceSense(state, entity, target, bag, nowS, damaged, opts, callers) {
  const recs = bag.recs;
  let rec = currentRecord(recs, entity);
  if (!rec) {
    const home = entity.data && entity.data.ai && entity.data.ai.homePos;
    rec = {
      id: entity.id, generation: entity.occupantGeneration,
      sense: SENSE_STATE.UNAWARE,
      postX: home && Number.isFinite(home.x) ? home.x : (entity.pos ? entity.pos.x : 0),
      postZ: home && Number.isFinite(home.z) ? home.z : (entity.pos ? entity.pos.z : 0),
      suspiciousSinceS: null,
      lastSeenS: -Infinity,
      suspiciousProgress: 0,
      lastTransitionS: -Infinity,
      lastTransitionFrom: null,
    };
    recs.set(entity, rec);
  }

  const prevSense = rec.sense;

  const tx = target && target.pos ? target.pos.x : 0;
  const tz = target && target.pos ? target.pos.z : 0;
  const ex = entity.pos ? entity.pos.x : 0;
  const ez = entity.pos ? entity.pos.z : 0;
  const dist = Math.hypot(tx - ex, tz - ez);
  const distFromPost = opts || prevSense === SENSE_STATE.ENGAGED || prevSense === SENSE_STATE.RETURNING
    ? Math.hypot(ex - rec.postX, ez - rec.postZ) : 0;

  let perception = Math.max(150, Number(entity.data && entity.data.ai && entity.data.ai.perceptionRange || entity.sensorRange) || DEFAULT_ADVENTURE_PERCEPTION_WU);
  const stealth = Number.isFinite(opts?.stealthFactor) ? opts.stealthFactor : cloakFactor(state, entity, target);
  if (stealth < 1) perception *= Math.max(0.5, stealth);

  // A wingman's call matters only when sight, damage, or an existing alert has not made contact.
  if (dist <= perception || damaged || opts?.allyAlerted === true
    || (!opts && recentlyDamagedBy(state, entity.id, state.playerId))
    || heardEngagedWingman(entity, recs, ex, ez,
      callers ?? engagedWingmanSubset(state, bag) ?? wingmanCandidates(state))) {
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
    // Sole writer of sim sense records: any transition invalidates the shared
    // engaged-wingman subset so the next observer's check sees the new member.
    bag.senseEpoch = (bag.senseEpoch || 0) + 1;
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
  if (!isAdventureSensesActive(state, entity)) return null;
  const bag = recordsByState.get(state);
  if (!bag || bag.sectorId !== (state.world?.currentSectorId ?? null)) return null;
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
export function updateAdventureSenses(state, bus = null) {
  if (!state) return 0;
  if (state.run && state.run.kind === 'survival' && state.run.phase && state.run.phase !== 'inactive') return 0;
  // state.player is metadata (credits/tether/targetId) with no pos — the live ship entity
  // is state.entities.get(state.playerId).
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || player.alive === false || !player.pos) return 0;
  const hostileForAI = updateAdventureSenses._hostileForAI || null;
  const nowS = Number.isFinite(state.simTime) ? state.simTime : 0;
  let advanced = 0;
  const all = state.entityList || [];
  const bag = bagFor(state);
  // Core retires ships and debris by swapping rows independently. Preserve
  // entityList order: a wingman's alert reaches later pilots on this tick.
  let list = entityIndexFresh(state) && state.entityIndex.shipLike?.length * 2 < all.length
    ? queryLane(state, 'shipLike', bag.pilots ??= [], 'list') : all;
  const recs = bag.recs;
  // Seed once from live members. A call spreads immediately to later listeners,
  // and the record check in heardEngagedWingman silences ships that break off.
  const callers = [];
  for (const member of wingmanCandidates(state) || []) {
    if (member && currentRecord(recs, member)?.sense === SENSE_STATE.ENGAGED) callers.push(member);
  }
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false || !entity.pos) continue;
    if (!isAdventureSensesActive(state, entity)) continue;
    // Only threats to the player ever grow suspicious — peaceful civilians/friendlies never do.
    if (hostileForAI) {
      if (!hostileForAI(state, entity, player)) continue;
    } else if (entity.team != null && player.team != null && entity.team === player.team) continue;
    const rec = currentRecord(recs, entity);
    const prev = rec ? rec.sense : SENSE_STATE.UNAWARE;
    const after = advanceSense(state, entity, player, bag, nowS, false, undefined, callers);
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
      }
    }
  }
  if (bag.pilots) bag.pilots.length = 0;
  return advanced;
}

/** Bind the canonical hostility predicate once (avoids a static import cycle). */
export function bindAdventureSensesHostility(isHostileForAI) {
  updateAdventureSenses._hostileForAI = typeof isHostileForAI === 'function' ? isHostileForAI : null;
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
  if (!isAdventureSensesActive(state, entity)) return null;
  if (entity.data && entity.data.ai && entity.data.ai.lawful) return null;
  const playerEnt = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (playerEnt && entity.team != null && playerEnt.team != null && entity.team === playerEnt.team) return null;
  const packId = packIdForEntity(entity);
  if (!packId) return null;
  const ghost = state && state.bandRadio && state.bandRadio.ghost;
  const row = ghost && ghost.spoofed && ghost.spoofed[packId];
  if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.z)) return null;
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
  const spoof = spoofedOrderFor(state, entity);
  const sense = activeSense(state, entity);
  if (spoof && (!sense || sense.sense !== SENSE_STATE.ENGAGED)) {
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
