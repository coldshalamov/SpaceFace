import { appendCombatTrace } from './trace.js';
import { cloneData, ensureCombatant, markCombatEnvironment } from './runtime.js';
import { COMBAT_FLAMMABILITY, CRYO_LOCK_STATUS_ID } from '../data/combatDefs.js';
import { hasStepSpatialQuery, queryStepCandidates, STEP_MASK } from '../core/spatialQuery.js';
import { occupantGenerationOf } from '../core/entity.js';
import { isFixedRoomSolid } from '../core/entityQuery.js';
import { SWARM_RANK_FLAME_ID, SWARM_RANK_MAX, swarmRunRank } from '../data/swarmRanks.js';
import { INDUCTION_CRUCIBLE } from '../data/hazardTotems.js';

const BURNING_ID = 'status_burning';
const THROWN_FIRE_TICKS = 120;

// A relay spends the source's remaining burn. The status owner applies next
// tick, so never hand out the extra tick (or a new full burn) on each bounce.
export function relayBurn(state, schedule, target, runtime, burning, owner = burning) {
  const durationTicks = burning.expiresTick - state.tick - 1;
  if (!(durationTicks > 0)) return false;
  return schedule(target, runtime, { id: BURNING_ID, stacks: 1, durationTicks }, {
    attackerId: owner.attackerId, actionId: owner.actionId, sustainedBurn: true,
  }).ok;
}
export const BURNING_SPREAD = Object.freeze({
  everyTicks: 6, hullEdgeWu: 30, sourceCooldownTicks: 60, windowTicks: 60, maxPerWindow: 6,
});
// Swarm Flame ranks (card: gunner_flame). Rank 1 only lights the hit hull. Rank 2 and up: a burning
// hull lights what it touches twice as often. Rank 3: a moving burning hull also lays the hazard
// heat wake (same points, same event the render already draws for a towed crucible) and the wake
// lights whatever crosses it. The wake shape is the crucible's own, so one look serves both.
export const FLAME_RANK = Object.freeze({
  spreadRank: 2, trailRank: 3, spreadCooldownTicks: 30, trailMinSpeedWuPerS: 50, trailReachWu: 28,
  trailCooldownTicks: 30,
});

// Pure eligibility shared by the status owner and towable fire hazards. A cold asteroid
// cannot catch from proximity, even when an author has tagged the surrounding cargo.
export function isFlammableBody(state, entity) {
  if (isDestroyedBody(entity)) return false;
  const runtime = state?.combat?.entities?.[entity.id];
  const active = statusRuntimeMatchesBody(runtime, entity) && runtime?.statuses?.[BURNING_ID];
  if (entity.type === 'asteroid') return !!active && active.expiresTick > (state?.tick || 0);
  const data = entity.data || {};
  if (COMBAT_FLAMMABILITY.types[entity.type] === true) return true;
  if (entity.tags?.includes?.('flammable') || data.tags?.includes?.('flammable')
    || entity.tags?.includes?.('crate') || data.tags?.includes?.('crate') || data.flammable === true) return true;
  return (entity.type === 'pickup' || entity.type === 'payload' || entity.type === 'prop')
    && (COMBAT_FLAMMABILITY.cargoKinds[data.kind] === true
      || COMBAT_FLAMMABILITY.cargoKinds[data.payloadType] === true);
}

export function createStatusService(context) {
  const { state, catalog, bus } = context;
  let spreadTick = -1;
  let spreadTable = null;
  let spreadCooldowns = new WeakMap();
  const spreadHistory = [];
  const spreadSources = [];
  const spreadCandidates = [];
  const trails = new Map();
  const trailSeen = new Set();
  const trailPseudo = { id: null, pos: { x: 0, z: 0 } };
  // Release/contact bookkeeping belongs to the status owner, not the saved body shape.
  // Both the runtime and occupant identity must survive; recycled ids inherit nothing.
  const thrownReleases = new WeakMap();

  function noteThrownRelease(payload) {
    if (payload?.reason !== 'tether_cut') return false;
    const source = state.entities?.get(payload.targetId);
    if (isDestroyedBody(source) || generationMismatch(source, payload.targetGeneration)) return false;
    const runtime = state.combat?.entities?.[source.id];
    const burning = runtime?.statuses?.[BURNING_ID];
    if (!burning || burning.expiresTick <= state.tick) return false;
    const previous = thrownReleases.get(runtime);
    if (previous?.source === source && previous.releaseTick === state.tick
      && previous.attachmentId === payload.attachmentId) return false;
    thrownReleases.set(runtime, {
      source, generation: occupantGenerationOf(source), releaseTick: state.tick,
      attachmentId: payload.attachmentId, kind: 'tether',
      attackerId: payload.actorId ?? payload.controllerId ?? payload.ownerId ?? burning.attackerId,
      actionId: burning.actionId,
      contacts: new WeakMap(),
    });
    return true;
  }

  // CARRY-RELAY: a body ignited by a thrown burning body's hit and LAUNCHED by that impact
  // becomes a relay source itself — its next hard impact passes only its remaining burn
  // (relayBurn) to the victim, never a refreshed full burn. Registration is cheap and
  // unconditional; the launch proof is the contact-time speed gate in igniteThrownContact,
  // so a hull that merely caught fire and stayed put relays nothing at rest.
  function noteCarriedLaunch(source, releaseTick, attackerId) {
    if (!source || isDestroyedBody(source) || !Number.isInteger(releaseTick)) return false;
    const runtime = state.combat?.entities?.[source.id];
    if (!runtime || !statusRuntimeMatchesBody(runtime, source)) return false;
    const previous = thrownReleases.get(runtime);
    if (previous?.kind === 'carried' && previous.source === source && previous.releaseTick === releaseTick) return false;
    thrownReleases.set(runtime, {
      source, generation: occupantGenerationOf(source), releaseTick,
      attachmentId: null, kind: 'carried',
      attackerId, actionId: null,
      contacts: new WeakMap(),
    });
    return true;
  }

  function onThrownImpact(payload) {
    if (payload?.consequenceKernelVersion !== 1 || !(payload.preSolveClosingSpeed > 0) || !Number.isInteger(payload.tick)
      || payload.tick > state.tick) return 0;
    const a = state.entities?.get(payload.aId), b = state.entities?.get(payload.bId);
    if (a === b || isDestroyedBody(a) || isDestroyedBody(b)
      || generationMismatch(a, payload.aGeneration) || generationMismatch(b, payload.bGeneration)) return 0;
    // The contact receipt is pooled by physics. Consume its scalar fields now, without
    // retaining the receipt or issuing another spatial/physics query.
    return compareEntityIds(a, b) <= 0
      ? igniteThrownContact(a, b, payload.tick) + igniteThrownContact(b, a, payload.tick)
      : igniteThrownContact(b, a, payload.tick) + igniteThrownContact(a, b, payload.tick);
  }

  function igniteThrownContact(source, target, contactTick) {
    const runtime = state.combat?.entities?.[source.id];
    const released = runtime && thrownReleases.get(runtime);
    if (!released || released.source !== source
      || released.generation !== occupantGenerationOf(source)) return 0;
    const age = contactTick - released.releaseTick;
    if (age < 0 || age > THROWN_FIRE_TICKS) return 0;
    const burning = runtime.statuses?.[BURNING_ID];
    if (!burning || burning.expiresTick <= state.tick) return 0;
    // Carried relays only fire from a body actually launched: a hull that caught fire and
    // stayed at rest spreads by proximity (spreadBurning, cooldowns and all), never by
    // refreshing its lineage through repeated resting touches.
    if (released.kind === 'carried') {
      const speed = Math.hypot(Number(source.vel?.x) || 0, Number(source.vel?.z) || 0);
      if (!(speed >= FLAME_RANK.trailMinSpeedWuPerS)) return 0;
    }
    const targetRuntime = ensureCombatant(state, target, catalog);
    if (released.contacts.get(targetRuntime) === contactTick) return 0;
    if (!relayBurn(state, schedule, target, targetRuntime, burning, released)) return 0;
    released.contacts.set(targetRuntime, contactTick);
    // The relay victim was itself launched by this impact: it carries the lineage onward
    // with whatever burn remains when it lands.
    if (released.kind === 'carried') noteCarriedLaunch(target, contactTick, released.attackerId);
    appendCombatTrace(state.combat, state.tick, 'status.thrownFire', {
      actorId: released.attackerId ?? null, sourceId: source.id, targetId: target.id,
      statusId: BURNING_ID, stacks: 1, releaseTick: released.releaseTick, contactTick,
      applyTick: state.tick + 1,
    });
    return 1;
  }

  // One batch per beat, before any recipient advances. Both source and target order are
  // stable even if the caller's entity traversal is not. New burns wait for the next beat.
  // The rolling budget is shared by every source, so a clump cannot grow an unbounded chain.
  function spreadBurning() {
    const tick = state.tick >>> 0;
    const table = state.combat?.entities;
    if (!table || !state.entities?.get || tick % BURNING_SPREAD.everyTicks !== 0) return;
    if (spreadTable !== table || tick < spreadTick) {
      spreadTable = table;
      spreadTick = -1;
      spreadCooldowns = new WeakMap();
      spreadHistory.length = 0;
      trails.clear();
    }
    if (spreadTick === tick) return;
    spreadTick = tick;
    while (spreadHistory.length && spreadHistory[0] <= tick - BURNING_SPREAD.windowTicks) spreadHistory.shift();
    spreadSources.length = 0;
    for (const id in table) {
      const runtime = table[id];
      const burn = runtime?.statuses?.[BURNING_ID];
      if (!burn || burn.expiresTick <= tick) continue;
      const body = state.entities.get(id) || state.entities.get(Number(id));
      if (isDestroyedBody(body) || !body.pos || !statusRuntimeMatchesBody(runtime, body)) continue;
      if (burn.appliedTick !== tick && !cryoBlocksBurn(runtime, tick)) spreadSources.push(body);
    }
    spreadSources.sort(compareEntityIds);
    tendFlameTrails(tick, table);
    for (const source of spreadSources) {
      if (spreadHistory.length >= BURNING_SPREAD.maxPerWindow) break;
      const sourceRuntime = table[source.id];
      const burning = sourceRuntime.statuses[BURNING_ID];
      const flameRank = flameRankOf(burning.attackerId);
      if (flameRank === 1) continue;
      const cooldownTicks = flameRank >= FLAME_RANK.spreadRank
        ? FLAME_RANK.spreadCooldownTicks : BURNING_SPREAD.sourceCooldownTicks;
      const reach = radiusOf(source) + BURNING_SPREAD.hullEdgeWu;
      collectSpreadCandidates(source, reach);
      let cooldowns = spreadCooldowns.get(sourceRuntime);
      if (!cooldowns) { cooldowns = new WeakMap(); spreadCooldowns.set(sourceRuntime, cooldowns); }
      for (const target of spreadCandidates) {
        if (spreadHistory.length >= BURNING_SPREAD.maxPerWindow) break;
        if (target.id === burning.attackerId) continue;
        const distance = reach + radiusOf(target);
        const dx = target.pos.x - source.pos.x, dz = target.pos.z - source.pos.z;
        if (dx * dx + dz * dz > distance * distance) continue;
        const runtime = ensureCombatant(state, target, catalog);
        const previous = cooldowns.get(runtime);
        if (previous != null && tick - previous < cooldownTicks) continue;
        const result = schedule(target, runtime, { id: BURNING_ID, stacks: 1 }, {
          attackerId: burning.attackerId, actionId: burning.actionId,
        });
        if (!result.ok) continue;
        cooldowns.set(runtime, tick);
        spreadHistory.push(tick);
        appendCombatTrace(state.combat, tick, 'status.spread', {
          actorId: burning.attackerId ?? null, sourceId: source.id, targetId: target.id,
          statusId: BURNING_ID, stacks: 1, applyTick: tick + 1,
        });
      }
    }
    spreadSources.length = spreadCandidates.length = 0;
  }

  // Rank of the player's Flame card when this burn is the player's own shot (0 for every other
  // source, which keeps the old always-spreading fire of bombs, crucibles and hostile flamers).
  function flameRankOf(attackerId) {
    if (attackerId == null || attackerId !== state.playerId) return 0;
    return Math.min(SWARM_RANK_MAX, swarmRunRank(state.run, SWARM_RANK_FLAME_ID));
  }

  function emitFireWake(id, tick, trail) {
    if (!bus || typeof bus.emit !== 'function') return;
    const points = [];
    for (let i = 0; i < trail.count; i++) {
      const p = trail.points[(trail.head + i) % trail.points.length];
      points.push({ x: p.x, z: p.z, tick: p.tick });
    }
    bus.emit('hazard:fireWake', { entityId: id, kind: 'fire', tick, points });
  }

  // Rank 3 Flame: one ring of wake points per burning hull, sampled on the crucible's own cadence
  // and lifetime, drawn by the crucible's own wake mesh, igniting whatever sits on a live point.
  function tendFlameTrails(tick, table) {
    const tune = INDUCTION_CRUCIBLE.charged;
    trailSeen.clear();
    for (const source of spreadSources) {
      const burning = table[source.id].statuses[BURNING_ID];
      if (flameRankOf(burning.attackerId) < FLAME_RANK.trailRank) continue;
      trailSeen.add(source.id);
      let trail = trails.get(source.id);
      if (!trail) {
        trail = { points: new Array(tune.pointLimit), head: 0, count: 0, cooldowns: new WeakMap() };
        trails.set(source.id, trail);
      }
      trail.attackerId = burning.attackerId;
      trail.actionId = burning.actionId;
      const vel = source.vel;
      const speedSq = vel ? vel.x * vel.x + (vel.z || 0) * (vel.z || 0) : 0;
      if (speedSq >= FLAME_RANK.trailMinSpeedWuPerS * FLAME_RANK.trailMinSpeedWuPerS) {
        const index = (trail.head + trail.count) % trail.points.length;
        trail.points[index] = { x: source.pos.x, z: source.pos.z, tick };
        if (trail.count < trail.points.length) trail.count++;
        else trail.head = (trail.head + 1) % trail.points.length;
        trail.changed = true;
      }
    }
    const ids = Array.from(trails.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const id of ids) {
      const trail = trails.get(id);
      while (trail.count && tick - trail.points[trail.head].tick >= tune.pointLifetimeTicks) {
        trail.points[trail.head] = undefined;
        trail.head = (trail.head + 1) % trail.points.length;
        trail.count--;
        trail.changed = true;
      }
      if (trail.changed) { emitFireWake(id, tick, trail); trail.changed = false; }
      if (!trail.count) { if (!trailSeen.has(id)) trails.delete(id); continue; }
      if (spreadHistory.length >= BURNING_SPREAD.maxPerWindow) continue;
      igniteAlongTrail(id, trail, tick);
    }
    trailSeen.clear();
  }

  function igniteAlongTrail(id, trail, tick) {
    const owner = state.entities.get(id);
    const attackerId = trail.attackerId;
    if (attackerId == null) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < trail.count; i++) {
      const p = trail.points[(trail.head + i) % trail.points.length];
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    }
    trailPseudo.id = id;
    trailPseudo.pos.x = (minX + maxX) * 0.5;
    trailPseudo.pos.z = (minZ + maxZ) * 0.5;
    const reach = Math.hypot(maxX - minX, maxZ - minZ) * 0.5 + FLAME_RANK.trailReachWu + 40;
    collectSpreadCandidates(trailPseudo, reach);
    for (const target of spreadCandidates) {
      if (spreadHistory.length >= BURNING_SPREAD.maxPerWindow) break;
      if (target.id === attackerId || target === owner) continue;
      const runtime = ensureCombatant(state, target, catalog);
      const previous = trail.cooldowns.get(runtime);
      if (previous != null && tick - previous < FLAME_RANK.trailCooldownTicks) continue;
      const limit = FLAME_RANK.trailReachWu + radiusOf(target);
      let touched = false;
      for (let i = 0; i < trail.count && !touched; i++) {
        const p = trail.points[(trail.head + i) % trail.points.length];
        const dx = target.pos.x - p.x, dz = target.pos.z - p.z;
        touched = dx * dx + dz * dz <= limit * limit;
      }
      if (!touched) continue;
      const result = schedule(target, runtime, { id: BURNING_ID, stacks: 1 }, {
        attackerId, actionId: trail.actionId,
      });
      if (!result.ok) continue;
      trail.cooldowns.set(runtime, tick);
      spreadHistory.push(tick);
      appendCombatTrace(state.combat, tick, 'status.trail', {
        actorId: attackerId, sourceId: id, targetId: target.id,
        statusId: BURNING_ID, stacks: 1, applyTick: tick + 1,
      });
    }
    spreadCandidates.length = 0;
  }

  function collectSpreadCandidates(source, reach) {
    // The grid includes sensors and the larger collision skins of burning
    // rocks. Its id order is also the order in which we spend the spread cap.
    const spatial = hasStepSpatialQuery(state);
    spreadCandidates.length = 0;
    const nearby = spatial
      ? queryStepCandidates(state, source.pos, reach, spreadCandidates,
        STEP_MASK.ENTITIES | STEP_MASK.COLLISION_FOOTPRINT)
      : state.entities.values();
    let write = 0;
    for (const entity of nearby) {
      if (!entity?.pos || entity.id === source.id || state.entities.get(entity.id) !== entity
        || !isFlammableBody(state, entity)) continue;
      spreadCandidates[write++] = entity;
    }
    spreadCandidates.length = write;
    if (!spatial) spreadCandidates.sort(compareEntityIds);
  }

  // One comparator owns pending order for both the ordered fast path and the
  // whole-queue fallback: applyTick first, then the admission sequence.
  function comparePendingStatuses(a, b) {
    return a.applyTick - b.applyTick || a.seq - b.seq;
  }

  function orderPendingStatuses(pending) {
    if (pending.length < 2) return;
    for (let i = 1; i < pending.length; i++) {
      if (comparePendingStatuses(pending[i - 1], pending[i]) > 0) {
        pending.sort(comparePendingStatuses);
        return;
      }
    }
  }

  function schedule(targetEntity, runtime, application, source = {}) {
    const def = catalog.statuses.get(application && application.id);
    if (!def) return { ok: false, reason: 'unknown_status' };
    // A corpse or an immune hull must not queue a later cue. The damage owner still
    // decides accepted packets; this refusal publishes nothing.
    if (isDestroyedBody(targetEntity)) return { ok: false, reason: 'destroyed' };
    if (def.id === BURNING_ID && cryoBlocksBurn(runtime, state.tick)) return { ok: false, reason: 'cryo' };
    if (isStatusImmune(def, runtime)) {
      appendCombatTrace(state.combat, state.tick, 'status.immune', {
        actorId: source.attackerId == null ? null : source.attackerId,
        targetId: targetEntity.id,
        statusId: def.id,
      });
      return { ok: false, reason: 'immune' };
    }
    const stacks = Math.max(1, Math.floor(application.stacks || 1));
    const applyTick = Number.isInteger(application.applyTick) ? application.applyTick : state.tick + 1;
    // Continuous ignition is an extension of one already-burning status, NOT a new stack
    // application at 60 Hz. Keep the periodic clock, original attribution and modifiers.
    // For a newly ignited hull the usual next-tick scheduler still owns the first application.
    if (source.sustainedBurn === true && def.id === 'status_burning') {
      const duration = Number.isInteger(application.durationTicks) ? application.durationTicks : def.durationTicks;
      const active = runtime.statuses?.[def.id];
      const desiredStacks = Math.min(def.stacking?.maxStacks || 1, stacks);
      if (active && active.expiresTick > state.tick && active.stacks >= desiredStacks) {
        active.expiresTick = Math.max(active.expiresTick, applyTick + duration);
        return { ok: true, refreshed: true };
      }
      if (runtime.pendingStatuses.some(row => row.id === def.id && row.applyTick === applyTick
        && row.stacks >= desiredStacks && row.durationTicks >= duration)) return { ok: true, coalesced: true };
    }
    if (!Number.isInteger(state.combat.statusNextPendingSeq) || state.combat.statusNextPendingSeq < 1) {
      state.combat.statusNextPendingSeq = 1;
    }
    const pending = {
      seq: state.combat.statusNextPendingSeq++,
      id: def.id,
      stacks,
      durationTicks: Number.isInteger(application.durationTicks) ? application.durationTicks : def.durationTicks,
      applyTick: Math.max(state.tick, applyTick),
      attackerId: source.attackerId == null ? null : source.attackerId,
      actionId: source.actionId || null,
    };
    if (hasOwn(application, 'data') && application.data !== undefined) pending.data = cloneData(application.data);
    runtime.pendingStatuses.push(pending);
    orderPendingStatuses(runtime.pendingStatuses);
    if (isFixedRoomSolid(targetEntity)
      || (def.id === BURNING_ID && !['ship', 'station', 'drone', 'wreck'].includes(targetEntity.type))) {
      markCombatEnvironment(state, targetEntity.id);
    }
    appendCombatTrace(state.combat, state.tick, 'status.scheduled', {
      actorId: source.attackerId == null ? null : source.attackerId,
      targetId: targetEntity.id,
      statusId: def.id,
      stacks,
      applyTick: Math.max(state.tick, applyTick),
    });
    return { ok: true };
  }

  function cryoBlocksBurn(runtime, tick) {
    if (isCryoLocked(runtime, tick)) return true;
    const cryo = catalog.statuses.get(CRYO_LOCK_STATUS_ID);
    if (!cryo || isStatusImmune(cryo, runtime)) return false;
    // The global spread batch precedes per-body advancement. Respect an admitted cryo
    // application already due this tick so traversal cannot let extinguished fire escape.
    return runtime.pendingStatuses?.some(pending => pending.id === CRYO_LOCK_STATUS_ID
      && pending.applyTick <= tick) === true;
  }

  // Quiet combatants dominate prePhysics: empty statuses + empty pending still paid
  // Object.keys().sort() twice and a fresh due[] every tick. for-in emptiness is O(1) on {}.
  function hasActiveStatusKeys(statuses) {
    if (!statuses) return false;
    for (const _ in statuses) return true;
    return false;
  }

  const dueScratch = [];

  function advance(targetEntity, runtime, routeDamage) {
    const tick = state.tick >>> 0;
    spreadBurning();
    if (isDestroyedBody(targetEntity)) {
      // Drop queued applications and park periodic clocks. Time spent destroyed must not
      // catch up as a burst of hits if the body is alive again later.
      if (runtime && Array.isArray(runtime.pendingStatuses) && runtime.pendingStatuses.length) {
        runtime.pendingStatuses.length = 0;
      }
      parkPeriodicClocks(runtime, tick);
      return false;
    }
    const statuses = runtime.statuses || (runtime.statuses = {});
    const pending = Array.isArray(runtime.pendingStatuses)
      ? runtime.pendingStatuses
      : (runtime.pendingStatuses = []);
    let changed = runtime.statusModifiersDirty === true;
    // Presence is decided once at entry: the quiet empty path returns before any
    // key array is allocated, and the same verdict gates the one snapshot below.
    const hadActiveKeys = hasActiveStatusKeys(statuses);
    if (!changed && pending.length === 0 && !hadActiveKeys) {
      return false;
    }
    if (changed) delete runtime.statusModifiersDirty;

    // One lexical own-key snapshot serves expiration. It is retained for the
    // periodic phase only when this call neither expired nor attempted a due
    // application (see below); either event forces a fresh periodic view.
    const orderedStatusIds = hadActiveKeys ? Object.keys(statuses).sort() : null;
    let expiryOccurred = false;
    let dueAttempted = false;

    if (orderedStatusIds) {
      for (const statusId of orderedStatusIds) {
        const active = statuses[statusId];
        if (active.expiresTick > tick) continue;
        delete statuses[statusId];
        changed = true;
        expiryOccurred = true;
        appendCombatTrace(state.combat, tick, 'status.expired', { targetId: targetEntity.id, statusId });
        // `data` rides the receipt: owners that keep their own end-of-life clock on status
        // metadata (tumbleStates' stabilization transition) lose the record the moment the
        // kernel deletes it, and this event is where their transition must run.
        if (bus) bus.emit('combat:statusExpired', { targetId: targetEntity.id, statusId, data: active.data || null });
      }
    }

    const due = dueScratch;
    due.length = 0;
    if (pending.length && pending[0].applyTick <= tick) {
      let dueCount = 0;
      while (dueCount < pending.length && pending[dueCount].applyTick <= tick) dueCount++;
      for (let i = 0; i < dueCount; i++) due.push(pending[i]);
      pending.copyWithin(0, dueCount, pending.length);
      pending.length -= dueCount;
    }
    // Cold wins simultaneous applications independently of their queue order. The normal
    // apply gate then refuses due burns before they can emit a cue or a periodic packet.
    for (let i = 0; i < due.length; i++) {
      if (due[i].id === CRYO_LOCK_STATUS_ID) {
        dueAttempted = true;
        if (applyActive(targetEntity, runtime, due[i])) changed = true;
      }
    }
    for (let i = 0; i < due.length; i++) {
      if (due[i].id !== CRYO_LOCK_STATUS_ID) {
        dueAttempted = true;
        if (applyActive(targetEntity, runtime, due[i])) changed = true;
      }
    }
    due.length = 0;

    // Retain the entry snapshot only for a quiet tick: no expiry and no due
    // attempt (even a refused one) means membership cannot have moved since
    // it was taken. Anything else rebuilds from the current statuses object,
    // exactly as the old second sort did, so listener mutations are seen.
    const periodicStatusIds = orderedStatusIds !== null && !expiryOccurred && !dueAttempted
      ? orderedStatusIds
      : (hasActiveStatusKeys(statuses) ? Object.keys(statuses).sort() : null);
    if (periodicStatusIds) {
      for (const statusId of periodicStatusIds) {
        if (isDestroyedBody(targetEntity)) break;
        const active = statuses[statusId];
        const def = catalog.statuses.get(statusId);
        if (!active || !def || !def.periodic || !(def.periodic.everyTicks > 0)) continue;
        while (active.nextPeriodicTick != null && active.nextPeriodicTick <= tick && active.expiresTick > active.nextPeriodicTick) {
          if (isDestroyedBody(targetEntity)) break;
          const dueTick = active.nextPeriodicTick;
          let accepted = typeof routeDamage !== 'function';
          if (typeof routeDamage === 'function') {
            const packet = scalePacket(def.periodic.packet, Math.max(1, active.stacks || 1));
            packet.flags = { ...(packet.flags || {}), ignoreFriendlyFire: true, statusPeriodic: true };
            packet.source = { statusId, attackerId: active.attackerId };
            const routed = routeDamage({
              attackerId: active.attackerId,
              targetId: targetEntity.id,
              packet,
              origin: { kind: 'status', id: statusId },
            });
            accepted = !routed || routed.ok !== false;
          }
          // A rejected packet is not a hit. The clock still moves so this tick cannot spin.
          if (accepted) {
            appendCombatTrace(state.combat, dueTick, 'status.periodic', {
              actorId: active.attackerId,
              targetId: targetEntity.id,
              statusId,
              stacks: active.stacks,
            });
          }
          active.nextPeriodicTick += def.periodic.everyTicks;
          if (isDestroyedBody(targetEntity)) break;
        }
      }
    }
    return changed;
  }

  function clear(targetEntity, runtime, statusId, reason = 'cleared') {
    const active = !!(runtime.statuses && runtime.statuses[statusId]);
    const pending = Array.isArray(runtime.pendingStatuses) ? runtime.pendingStatuses : [];
    const remaining = pending.filter((status) => !status || status.id !== statusId);
    const pendingCleared = remaining.length !== pending.length;
    if (!active && !pendingCleared) return false;
    if (active) {
      delete runtime.statuses[statusId];
      runtime.statusModifiersDirty = true;
    }
    if (pendingCleared) runtime.pendingStatuses = remaining;
    appendCombatTrace(state.combat, state.tick, 'status.cleared', { targetId: targetEntity.id, statusId, reason });
    return true;
  }

  function applyActive(targetEntity, runtime, pending) {
    const def = catalog.statuses.get(pending.id);
    if (!def) return false;
    // Immunity can arrive between schedule and apply. Interactions call applyActive
    // directly, so the cue gate has to live here — not only on schedule.
    if (isDestroyedBody(targetEntity)) return false;
    if (def.id === BURNING_ID && cryoBlocksBurn(runtime, state.tick)) return false;
    if (isStatusImmune(def, runtime)) {
      appendCombatTrace(state.combat, state.tick, 'status.immune', {
        actorId: pending.attackerId == null ? null : pending.attackerId,
        targetId: targetEntity.id,
        statusId: def.id,
      });
      return false;
    }
    const existing = runtime.statuses[def.id];
    const maxStacks = Math.max(1, Math.floor(def.stacking && def.stacking.maxStacks || 1));
    const duration = Math.max(1, Math.floor(pending.durationTicks || def.durationTicks || 1));
    const mode = def.stacking && def.stacking.mode || 'refresh';
    let active = existing;
    if (!active) {
      active = runtime.statuses[def.id] = {
        id: def.id,
        stacks: Math.min(maxStacks, pending.stacks),
        appliedTick: state.tick,
        expiresTick: state.tick + duration,
        nextPeriodicTick: def.periodic ? state.tick + def.periodic.everyTicks : null,
        attackerId: pending.attackerId,
        actionId: pending.actionId,
      };
    } else if (mode === 'ignore') {
      return false;
    } else if (mode === 'replace') {
      active.stacks = Math.min(maxStacks, pending.stacks);
      active.appliedTick = state.tick;
      active.expiresTick = state.tick + duration;
      active.nextPeriodicTick = def.periodic ? state.tick + def.periodic.everyTicks : null;
      active.attackerId = pending.attackerId;
      active.actionId = pending.actionId;
    } else if (mode === 'stack') {
      active.stacks = Math.min(maxStacks, active.stacks + pending.stacks);
      active.expiresTick = Math.max(active.expiresTick, state.tick + duration);
      if (active.attackerId == null) active.attackerId = pending.attackerId;
    } else {
      active.stacks = Math.min(maxStacks, Math.max(active.stacks, pending.stacks));
      active.expiresTick = state.tick + duration;
      if (active.attackerId == null) active.attackerId = pending.attackerId;
    }
    replaceStatusData(active, pending);
    if (def.id === CRYO_LOCK_STATUS_ID) clear(targetEntity, runtime, BURNING_ID, 'cryo');

    appendCombatTrace(state.combat, state.tick, 'status.applied', {
      actorId: pending.attackerId,
      targetId: targetEntity.id,
      statusId: def.id,
      stacks: active.stacks,
      expiresTick: active.expiresTick,
      cueId: def.cueId || null,
    });
    if (bus) bus.emit('combat:statusApplied', {
      attackerId: pending.attackerId,
      targetId: targetEntity.id,
      statusId: def.id,
      stacks: active.stacks,
      expiresTick: active.expiresTick,
      cueId: def.cueId || null,
    });

    for (const interaction of def.interactions || []) {
      if (!runtime.statuses[interaction.with]) continue;
      if (interaction.consumeWith) delete runtime.statuses[interaction.with];
      if (interaction.apply && interaction.apply !== def.id) {
        const interactionDef = catalog.statuses.get(interaction.apply);
        if (interactionDef) {
          applyActive(targetEntity, runtime, {
            id: interaction.apply,
            stacks: 1,
            durationTicks: interactionDef.durationTicks,
            attackerId: pending.attackerId,
            actionId: pending.actionId,
          });
        }
      }
    }
    return true;
  }

  return Object.freeze({ schedule, advance, clear, noteThrownRelease, noteCarriedLaunch, onThrownImpact });
}

function generationMismatch(entity, generation) {
  return generation != null && generation !== occupantGenerationOf(entity);
}

function statusRuntimeMatchesBody(runtime, entity) {
  const generation = occupantGenerationOf(entity);
  return runtime?.occupantGeneration == null || generation == null
    || runtime.occupantGeneration === generation;
}

function isCryoLocked(runtime, tick) {
  const cryo = runtime?.statuses?.[CRYO_LOCK_STATUS_ID];
  return !!cryo && cryo.expiresTick > tick;
}

function radiusOf(entity) {
  const authored = Number(entity?.physicsBody?.radius);
  if (Number.isFinite(authored) && authored > 0) return authored;
  return Math.max(0, Number(entity?.radius) || 0);
}

function compareEntityIds(a, b) {
  if (Number.isFinite(a.id) && Number.isFinite(b.id)) return a.id - b.id;
  const left = String(a.id), right = String(b.id);
  return left < right ? -1 : left > right ? 1 : 0;
}

function isDestroyedBody(targetEntity) {
  return !targetEntity || targetEntity.alive === false || targetEntity.destroyed === true;
}

function parkPeriodicClocks(runtime, tick) {
  const statuses = runtime && runtime.statuses;
  if (!statuses) return;
  for (const statusId in statuses) {
    const active = statuses[statusId];
    if (!active || active.nextPeriodicTick == null) continue;
    if (active.nextPeriodicTick < tick) active.nextPeriodicTick = tick;
  }
}

function isStatusImmune(def, runtime) {
  const tags = def && def.immunityTags;
  const have = runtime && runtime.immunityTags;
  if (!tags || tags.length === 0 || !have || have.length === 0) return false;
  for (let i = 0; i < tags.length; i++) {
    if (have.indexOf(tags[i]) !== -1) return true;
  }
  return false;
}

function replaceStatusData(active, pending) {
  if (hasOwn(pending, 'data') && pending.data !== undefined) active.data = cloneData(pending.data);
  else delete active.data;
}

function hasOwn(value, key) {
  return !!value && Object.prototype.hasOwnProperty.call(value, key);
}

function scalePacket(packet, scale) {
  const out = {
    channels: {},
    penetration: Number(packet && packet.penetration) || 0,
    impulse: packet && packet.impulse ? { ...packet.impulse } : null,
    heat: (Number(packet && packet.heat) || 0) * scale,
    statuses: (packet && packet.statuses || []).map((status) => ({ ...status })),
  };
  const channels = packet && packet.channels || {};
  for (const channel in channels) {
    if (!Object.prototype.hasOwnProperty.call(channels, channel)) continue;
    out.channels[channel] = (Number(channels[channel]) || 0) * scale;
  }
  return out;
}
