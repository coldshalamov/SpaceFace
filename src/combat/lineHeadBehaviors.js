// OVH-07 (03_COMBAT §2.4, build_map §40) — real physics and gameplay consumers for the Line-head
// catalog. Pure sim: no Three.js, no DOM, deterministic state.rng/state.simTime. Physics writes go
// through queuePhysicsImpulse; everything player-visible is emitted on the bus. Ownership: the
// player's held/tethered-body line-head stamps live on target.data.* (the existing status seam);
// world-to-world ties live on state.combat.lineHeadTies, written here only.

import { queuePhysicsImpulse } from '../core/physicsAuthority.js';

const TIE_TTL_S = 20;
const WELD_TTL_S = 12;
const MAX_LIVE_TIES = 3;
const SLAM_SPEED_WU = 18;
const BARB_HOOK_S = 3.5;
const SPORE_ROT_S = 5;
const LAWFUL_MARK_S = 30;
const BELL_RADIUS_WU = 160;
const MAGNET_MIN_RADIUS = 160;
const MAGNET_MAX_RADIUS = 220;
const MAGNET_MAX_PULLS = 6;
const SYMPATHY_SHARE = 0.35;

/** The line head the player currently carries, if any. */
export function playerLineHeadId(state) {
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  return (player && player.data && player.data.lineHeadId)
    || (state && state.player && state.player.lineHeadId)
    || null;
}

function massOf(entity) {
  if (!entity) return 0;
  if (Number.isFinite(entity.mass)) return entity.mass;
  if (entity.physicsBody && Number.isFinite(entity.physicsBody.mass)) return entity.physicsBody.mass;
  return 0;
}

function liveTies(state) {
  const combat = state.combat || (state.combat = {});
  if (!Array.isArray(combat.lineHeadTies)) combat.lineHeadTies = [];
  return combat.lineHeadTies;
}

function pruneTies(state, bus) {
  const ties = liveTies(state);
  for (let i = ties.length - 1; i >= 0; i--) {
    const tie = ties[i];
    const a = state.entities.get(tie.aId);
    const b = state.entities.get(tie.bId);
    if (tie.expiresAt <= state.simTime || !a || !b || a.alive === false || b.alive === false || tie.cut) {
      ties.splice(i, 1);
      if (bus) bus.emit('lineHead:tieExpired', { aId: tie.aId, bId: tie.bId, kind: tie.kind });
    }
  }
  return ties;
}

function addTie(state, bus, aId, bId, kind, ttlS, extra = {}) {
  const ties = pruneTies(state, bus);
  if (ties.some(t => (t.aId === aId && t.bId === bId) || (t.aId === bId && t.bId === aId))) return null;
  if (ties.filter(t => t.ownerId === state.playerId).length >= MAX_LIVE_TIES) return null;
  const a = state.entities.get(aId);
  const b = state.entities.get(bId);
  // The rope's natural length: a weld seats the bodies almost touching; a coupler/staple rope
  // holds whatever separation the latch found, never shorter than a working line.
  const restLength = kind === 'weld'
    ? Math.max(8, ((a && a.radius) || 0) + ((b && b.radius) || 0) + 4)
    : Math.max(24, a && b ? Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) : 24);
  const tie = {
    id: 'line_tie_' + aId + '_' + bId + '_' + Math.floor(state.simTime * 1000),
    aId, bId, kind, ownerId: state.playerId, restLength,
    createdAt: state.simTime, expiresAt: state.simTime + ttlS,
    ...extra,
  };
  ties.push(tie);
  return tie;
}

function heldTargetId(state) {
  const tether = state.player && state.player.tether;
  return tether && tether.active === true && tether.targetId != null ? tether.targetId : null;
}

/**
 * Coupler / Evidence Clamp: the player already holds body A; latching body B releases the player's
 * own latch and ties A to B world-to-world (20 s TTL, cap 3 live ties). Evidence Clamp is the same
 * physical tie carrying stapled metadata and its own event.
 */
export function tryCouplerTie(state, attachments, player, secondTarget, bus) {
  const headId = playerLineHeadId(state);
  if (headId !== 'head_coupler' && headId !== 'head_evidence_clamp') return null;
  const aId = heldTargetId(state);
  if (aId == null || !secondTarget || secondTarget.id === aId || secondTarget.id === state.playerId) return null;
  const a = state.entities.get(aId);
  if (!a || a.alive === false || secondTarget.alive === false) return null;
  const stapled = headId === 'head_evidence_clamp';
  const tie = addTie(state, bus, aId, secondTarget.id, stapled ? 'staple' : 'couple', TIE_TTL_S, stapled ? { stapled: true } : {});
  if (!tie) return null;
  // The player's own latch releases: the rope now belongs to the two bodies. Release it through
  // the attachment service as well so the physics solver drops the joint cleanly, not just the flag.
  if (attachments) {
    try {
      const live = typeof attachments.listForEntity === 'function'
        ? (attachments.listForEntity(player.id, true) || []) : [];
      for (const att of live) {
        const targetId = att && (att.targetId != null ? att.targetId : att.target);
        if (targetId !== aId) continue;
        if (typeof attachments.cutAttachment === 'function') {
          attachments.cutAttachment({ attachmentId: att.id, reason: 'line_head_coupler', actorId: player.id });
        } else if (typeof attachments.releaseAttachment === 'function') {
          attachments.releaseAttachment(att.id, 'line_head_coupler');
        }
      }
    } catch (_) { /* a missing service seam never blocks the tie */ }
  }
  if (state.player && state.player.tether) {
    state.player.tether.active = false;
    state.player.tether.targetId = null;
  }
  if (bus) bus.emit(stapled ? 'lineHead:stapled' : 'lineHead:coupled', {
    aId, bId: secondTarget.id, tieId: tie.id, expiresAt: tie.expiresAt,
  });
  return tie;
}

/** Barb: latching a light ship stamps the hook and drags it toward the player. */
export function tryBarbHook(state, player, target, bus, tierIndex = 0) {
  if (playerLineHeadId(state) !== 'head_barb' || !target) return false;
  const pm = massOf(player);
  const tm = massOf(target);
  if (!(pm > 0) || !(tm > 0) || tm > pm * 1.5) return false;
  target.data = target.data || {};
  target.data.barbHookedUntil = state.simTime + BARB_HOOK_S;
  const dx = player.pos.x - target.pos.x;
  const dz = player.pos.z - target.pos.z;
  const len = Math.hypot(dx, dz) || 1;
  const strength = tm * 30;
  queuePhysicsImpulse(target, { x: (dx / len) * strength, y: 0, z: (dz / len) * strength }, { source: 'lineHead:barb' });
  if (bus) bus.emit('lineHead:barbHooked', {
    playerId: player.id, targetId: target.id, until: target.data.barbHookedUntil,
    panicWingmen: tierIndex >= 3, // storied+ tier scatters the wing
  });
  return true;
}

/** Seal: latching an enemy ship sticks a lawful mark on it for thirty seconds. */
export function trySealMark(state, player, target, bus) {
  if (playerLineHeadId(state) !== 'head_seal' || !target) return false;
  if (target.team === player.team || target.alive === false) return false;
  target.data = target.data || {};
  target.data.lawfulMarkUntil = state.simTime + LAWFUL_MARK_S;
  target.data.lawfulMarked = true;
  if (bus) bus.emit('lineHead:lawfulMarked', { targetId: target.id, until: target.data.lawfulMarkUntil });
  return true;
}

/** Hush: the held mass (or the player's own tow scale) reads as nothing to customs scales. */
export function isMassHiddenByHushHead(state, entity) {
  if (!state || !entity || playerLineHeadId(state) !== 'head_hush') return false;
  if (entity.id === state.playerId) return true;
  return heldTargetId(state) === entity.id;
}

/** Weld: a head_weld-held body touching another body welds them for twelve seconds. */
export function tryWeldTie(state, player, heldBody, contactBody, bus) {
  if (playerLineHeadId(state) !== 'head_weld' || !heldBody || !contactBody) return null;
  if (contactBody.id === heldBody.id || contactBody.id === state.playerId) return null;
  const tie = addTie(state, bus, heldBody.id, contactBody.id, 'weld', WELD_TTL_S);
  if (!tie) return null;
  if (bus) bus.emit('lineHead:welded', { aId: heldBody.id, bId: contactBody.id, tieId: tie.id, expiresAt: tie.expiresAt });
  return tie;
}

function isRockish(entity) {
  const type = String((entity && entity.type) || '');
  return /asteroid|rock|debris|chunk/.test(type);
}

/**
 * Slam consequences for breaker and bell throws. closingSpeed in WU/s, thrown the impacting body.
 * spawnFragments is the host-provided asteroid-fragment seam: (parent, count) -> fragments.
 * damageInRadius is the host combat-damage seam: (center, radius, effect) -> hits.
 */
export function onSlamImpact(state, thrown, closingSpeed, bus, { spawnFragments = null, damageInRadius = null } = {}) {
  if (!(closingSpeed >= SLAM_SPEED_WU) || !thrown) return null;
  const headId = thrown.data && thrown.data.thrownByLineHead;
  const out = { split: null, ring: null };
  if (headId === 'head_breaker' && isRockish(thrown) && !thrown.data.breakerSplitDone) {
    thrown.data.breakerSplitDone = true;
    const count = 3 + Math.floor((state.rng ? state.rng() : 0.5) * 2); // deterministic 3..4
    const fragments = typeof spawnFragments === 'function' ? spawnFragments(thrown, count) : null;
    out.split = { parentId: thrown.id, count, fragments };
    if (bus) bus.emit('lineHead:breakerSplit', {
      parentId: thrown.id, count,
      fragments: fragments ? fragments.map(f => f && f.id) : undefined,
    });
  }
  if (headId === 'head_bell') {
    const center = { x: thrown.pos.x, z: thrown.pos.z };
    const hits = typeof damageInRadius === 'function'
      ? damageInRadius(center, BELL_RADIUS_WU, { shields: true, crystal: true, source: 'lineHead:bell' }) : null;
    out.ring = { center, radius: BELL_RADIUS_WU, hits };
    if (bus) bus.emit('lineHead:bellRing', {
      x: center.x, z: center.z, radius: BELL_RADIUS_WU,
      hits: hits == null ? undefined : hits,
    });
  }
  return out.split || out.ring ? out : null;
}

/** Sympathy: a share of every impulse delta crosses between the player and the held body. */
export function applySympathyTransfer(state, player, heldBody, impulseDelta, bus) {
  if (playerLineHeadId(state) !== 'head_sympathy' || !heldBody || !impulseDelta) return false;
  const share = SYMPATHY_SHARE;
  queuePhysicsImpulse(heldBody, { x: impulseDelta.x * share, y: 0, z: impulseDelta.z * share }, { source: 'lineHead:sympathy' });
  queuePhysicsImpulse(player, { x: -impulseDelta.x * share, y: 0, z: -impulseDelta.z * share }, { source: 'lineHead:sympathy' });
  if (bus) bus.emit('lineHead:sympathyTransfer', { playerId: player.id, targetId: heldBody.id, share });
  return true;
}

/**
 * Pure rope-tension math for one stretched tie, exported for tests: equal-and-opposite radial
 * impulses along the A-B line, bounded per tick. Stiffer for weld (a seat, not a rope). Returns
 * null when the tie is slack.
 */
export function tieTensionImpulses(tie, a, b, dt) {
  const dx = b.pos.x - a.pos.x;
  const dz = b.pos.z - a.pos.z;
  const dist = Math.hypot(dx, dz);
  const rest = Number.isFinite(tie.restLength) ? tie.restLength : 24;
  if (!(dist > rest) || dist < 1e-6) return null;
  const stretch = dist - rest;
  const massA = massOf(a) || 1;
  const massB = massOf(b) || 1;
  const stiffness = tie.kind === 'weld' ? 14 : 7;
  const impulse = Math.min(stretch * stiffness * dt, Math.min(massA, massB) * 30 * dt);
  const ux = dx / dist;
  const uz = dz / dist;
  return {
    impulseA: { x: ux * impulse, y: 0, z: uz * impulse },
    impulseB: { x: -ux * impulse, y: 0, z: -uz * impulse },
  };
}

/**
 * Per-tick owner. Expires coupler/weld/staple ties at TTL, accretes junk onto a magnet-held body,
 * and keeps the spore rot damped while it is fresh. Deterministic: spatial scans are sorted by id.
 */
export function tickLineHeadBehaviors(state, attachments, dt, bus) {
  if (!state || !(dt > 0)) return;
  pruneTies(state, bus);
  // Physical rope tension: a tie stretched past its rest length pulls both bodies back together,
  // equal and opposite, bounded so a fighting pair yanks rather than teleports. This is what makes
  // two coupled enemies genuinely fight each other's thrust.
  for (const tie of liveTies(state)) {
    const a = state.entities.get(tie.aId);
    const b = state.entities.get(tie.bId);
    if (!a || !b || a.alive === false || b.alive === false) continue;
    const dx = b.pos.x - a.pos.x;
    const dz = b.pos.z - a.pos.z;
    const dist = Math.hypot(dx, dz);
    const rest = Number.isFinite(tie.restLength) ? tie.restLength : 24;
    if (!(dist > rest) || dist < 1e-6) continue;
    const pair = tieTensionImpulses(tie, a, b, dt);
    if (!pair) continue;
    queuePhysicsImpulse(a, pair.impulseA, { source: 'lineHead:tie' });
    queuePhysicsImpulse(b, pair.impulseB, { source: 'lineHead:tie' });
  }
  const headId = playerLineHeadId(state);
  if (!headId) return;
  const player = state.entities && typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
  if (!player) return;
  const targetId = heldTargetId(state);
  const held = targetId != null ? state.entities.get(targetId) : null;

  // Weld-on-touch: contact is center distance inside summed radii with a small skin.
  if (headId === 'head_weld' && held) {
    for (const other of state.entityList || []) {
      if (!other || other.id === held.id || other.id === state.playerId || other.alive === false) continue;
      const reach = (held.radius || 0) + (other.radius || 0) + 2;
      const d = Math.hypot(other.pos.x - held.pos.x, other.pos.z - held.pos.z);
      if (d <= reach) { tryWeldTie(state, player, held, other, bus); break; }
    }
  }

  // Magnet: pull up to MAGNET_MAX_PULLS loose junk gently toward the held body, throttled to 4 Hz.
  if (headId === 'head_magnet' && held) {
    const lh = state.combat.lineHeadMagnet || (state.combat.lineHeadMagnet = { lastAccreteAt: -1, emittedAt: -1 });
    if (state.simTime - lh.lastAccreteAt >= 0.25) {
      lh.lastAccreteAt = state.simTime;
      const radius = MAGNET_MIN_RADIUS + (MAGNET_MAX_RADIUS - MAGNET_MIN_RADIUS) * 0.5;
      const nearby = (state.entityList || [])
        .filter(e => e && e.alive !== false && e.id !== held.id && e.id !== state.playerId
          && isRockish(e)
          && Math.hypot(e.pos.x - held.pos.x, e.pos.z - held.pos.z) <= radius)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(0, MAGNET_MAX_PULLS);
      for (const junk of nearby) {
        const dx = held.pos.x - junk.pos.x;
        const dz = held.pos.z - junk.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        const pull = massOf(junk) * 6 * dt * 4 || 6;
        queuePhysicsImpulse(junk, { x: (dx / len) * pull, y: 0, z: (dz / len) * pull }, { source: 'lineHead:magnet' });
      }
      if (nearby.length && bus && state.simTime - lh.emittedAt >= 1) {
        lh.emittedAt = state.simTime;
        bus.emit('lineHead:magnetAccrete', { heldId: held.id, count: nearby.length, junkIds: nearby.map(j => j.id) });
      }
    }
  }

  // Spore: while the rot is fresh the held body is re-stamped; movement damping reads the stamp.
  if (headId === 'head_spore' && held) {
    held.data = held.data || {};
    const until = state.simTime + SPORE_ROT_S;
    if (!(held.data.sporeRotUntil >= until)) {
      const fresh = !(held.data.sporeRotUntil > state.simTime);
      held.data.sporeRotUntil = until;
      if (fresh && bus) bus.emit('lineHead:sporeTagged', { targetId: held.id, until });
    }
    // Gentle deterministic damping while the rot holds: thrust and drift bleed off.
    if (held.vel) {
      const damp = Math.min(1, 0.35 * dt);
      queuePhysicsImpulse(held, {
        x: -held.vel.x * massOf(held) * damp, y: 0, z: -held.vel.z * massOf(held) * damp,
      }, { source: 'lineHead:spore' });
    }
  }
}
