// src/ai/podHunt.js — THE WORLD ANSWERS, C7: a wounded pirate breaks off to take a survivor pod.
//
// A crewed hull dies and ejects a survivor pod. A hostile pirate-class hull that is already hurt
// (hull <= POD_HUNT.hullFractionMax) would rather take the easy ransom than keep trading fire with
// the player. For the length of the errand it is NOT pressing the player: the player-facing aggro
// fields are parked, the doctrine becomes a hold-fire TRANSIT onto the pod (the same shape
// ambientPredation uses for pod recovery), and the hull's prior posture is snapshotted so the
// errand can hand it back. The pod is the lever: release the tow, or just leave the pod adrift,
// and the pursuer goes for it — the player sheds a pursuer by sacrificing a pod.
//
// This is a listener and a rule, not a system. survivorPod.js (the pod owner) calls in from its
// `survivorPod:ejected` listener and its update tick, and keeps every write the pod owns: the pod's
// removal, the `survivorPod:captured` receipt and the moral-memory note all go through its
// _resolveCausal path via ctx.capture. This file only steers the hunter and keeps the errand book.
//
// Determinism: simTime / tick / stable entity ids only. No RNG draw (bark pick is a hash of seed+id).
// Save safety: the errand book (`survivorPod.hunt`) is NOT serialized. The hunter's `ai.podHunt`
// stamp can ride an ai-bag across a save, so sweepStalePodHunts() releases every orphaned stamp on
// save:loaded (fail closed, same shape as ambientPredation's rematerialization sweep).
//
// Not covered on purpose: hulls already under a flee/surrender order (pirateDisengage / parley /
// wingMorale own them), pods of the hunter's own faction (no ransom on your own crew), the player's
// own wreck pod, and pods the player is towing (the pirate hovers, hold-fire, until the tow ends or
// the errand lapses — it cannot cut a tether it does not own).

import { hash32 } from '../core/rng.js';
import { podHuntBarkFor } from '../data/barks.js';
import { indexedShipLikeScan } from '../world/livingWorldViews.js';
import { isActiveCombatant } from '../systems/pirateDisengage.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from './doctrine.js';

import { POD_HUNT } from '../data/aiBehaviours.js';
export { POD_HUNT };

// The two errand barks live in the bark catalogue (src/data/barks.js POD_HUNT_BARKS), faction-voiced.
const BARK_BREAK = 'pirate_pod_hunt_break';
const BARK_CAPTURE = 'pirate_pod_hunt_capture';

function entityById(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

function finite(n, fallback = 0) {
  return Number.isFinite(n) ? n : fallback;
}

function hullFraction(entity) {
  const max = Math.max(1, Number(entity && entity.hullMax) || 1);
  return Math.max(0, Math.min(1, (Number(entity && entity.hull) || 0) / max));
}

function d2(a, b) {
  const dx = finite(a && a.x) - finite(b && b.x);
  const dz = finite(a && a.z) - finite(b && b.z);
  return dx * dx + dz * dz;
}

/** The errand book, READ without creating (keeps the quiet default route allocation-free). */
function peekHunt(own) {
  return own && own.hunt && typeof own.hunt === 'object' ? own.hunt : null;
}

function ensureHunt(own) {
  if (!own.hunt || typeof own.hunt !== 'object') own.hunt = {};
  const h = own.hunt;
  if (!h.byPod || typeof h.byPod !== 'object') h.byPod = {};
  if (!h.errands || typeof h.errands !== 'object') h.errands = {};
  if (!h.cooldown || typeof h.cooldown !== 'object') h.cooldown = {};
  if (!h.seen || typeof h.seen !== 'object') h.seen = {};
  return h;
}

/** Speak one catalogued bark key in the hunter's own faction voice. Silent on an unknown key. */
function say(ctx, { id, key, kind, factionId, hunterId }) {
  const seed = ctx.state.meta && ctx.state.meta.seed;
  const text = podHuntBarkFor(key, factionId, hash32(seed == null ? 0 : seed, hunterId, key));
  if (!text) return;
  const voice = ctx.helpers && ctx.helpers.voice;
  if (voice && typeof voice.say === 'function') {
    voice.say({ channel: 'bark', text, kind, ttl: 4, id, key, factionId: factionId || 'faction_reach' });
  } else if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('toast', { text, kind, ttl: 4 });
  }
}

function liveCausalRec(ctx, podId) {
  const rec = ctx.own && ctx.own.causal && ctx.own.causal.byEntityId
    ? ctx.own.causal.byEntityId[podId] : null;
  return rec && !rec.resolved ? rec : null;
}

/** A pod a pirate may go after: an unresolved causal pod that is not the player's wreck pod. */
function huntablePod(ctx, pod) {
  return !!(pod && pod.alive !== false && ctx.isHuntablePod(pod) && liveCausalRec(ctx, pod.id));
}

function onCooldown(h, hunterId, now) {
  const until = h.cooldown[hunterId];
  return Number.isFinite(until) && now < until;
}

/** True once the errand book holds POD_HUNT.maxErrands records. Enumeration stops at the cap
 *  and materialises no key array; the own-key count capped at the limit is the same boolean
 *  as the old length check for every key shape (sparse, non-canonical, inherited). */
function atErrandCap(h) {
  let n = 0;
  for (const k in h.errands) {
    if (!Object.hasOwn(h.errands, k)) continue;
    n += 1;
    if (n >= POD_HUNT.maxErrands) return true;
  }
  return n >= POD_HUNT.maxErrands;
}

/** Wounded pirate-class hull that can take an errand right now (pod-independent checks). */
function woundedHunter(state, h, e, now) {
  if (!e || e.alive === false || e.type !== 'ship' || !e.pos) return false;
  if (e.id === state.playerId) return false;
  const ai = e.data && e.data.ai;
  if (!ai || ai.podHunt || ai.lootSweep || ai.pirateDisengaged === true) return false;
  if (ai.fsm === 'flee' || ai.fsm === 'surrender' || ai.forceFlee === true) return false;
  if (h.errands[e.id] || onCooldown(h, e.id, now)) return false;
  const frac = hullFraction(e);
  if (!(frac > 0 && frac <= POD_HUNT.hullFractionMax)) return false;
  return isActiveCombatant(e, state);
}

function collectWounded(state, h, now) {
  const out = [];
  const list = indexedShipLikeScan(state);
  for (let i = 0; i < list.length; i++) {
    if (woundedHunter(state, h, list[i], now)) out.push(list[i]);
  }
  return out;
}

function nearestHunterFor(pod, hunters, podFactionId) {
  const reach2 = POD_HUNT.seekRadiusWu * POD_HUNT.seekRadiusWu;
  let best = null;
  let bestD2 = Infinity;
  for (let i = 0; i < hunters.length; i++) {
    const e = hunters[i];
    if (podFactionId && e.factionId === podFactionId) continue; // no ransom on your own crew
    const dist = d2(e.pos, pod.pos);
    if (dist > reach2) continue;
    if (dist < bestD2 || (dist === bestD2 && best && e.id < best.id)) {
      best = e;
      bestD2 = dist;
    }
  }
  return best;
}

function claim(ctx, hunter, pod, now) {
  const { state } = ctx;
  const h = ensureHunt(ctx.own);
  const data = hunter.data || (hunter.data = {});
  const ai = data.ai || (data.ai = {});
  const combat = data.combat || (data.combat = {});
  const tick = state.tick | 0;
  const rec = {
    hunterId: hunter.id,
    podId: pod.id,
    phase: 'seek',
    startedAt: now,
    deadlineAt: now + POD_HUNT.errandDeadlineS,
    lastHull: finite(hunter.hull),
    lastRefreshTick: tick,
    snapshot: {
      activity: ai.activity || null,
      roe: ai.roe == null ? null : ai.roe,
      forcePlayerTarget: ai.forcePlayerTarget === true,
      huntPlayer: ai.huntPlayer === true,
    },
  };
  h.errands[hunter.id] = rec;
  h.byPod[pod.id] = hunter.id;
  ai.podHunt = { podId: pod.id, phase: 'seek', since: now };
  // Aggro drops: the player is no longer this hull's business until the errand ends.
  ai.forcePlayerTarget = false;
  ai.huntPlayer = false;
  if (combat.targetId === state.playerId) combat.targetId = null;
  if (combat.lockTarget === state.playerId) combat.lockTarget = null;
  assertSeekDoctrine(state, hunter, pod, rec);
  // The fire bit belongs to the SG-03 pipeline, not src/ai: with hold_fire now stamped the
  // host clears this tick's already-written intent through the sanctioned disarm sweep.
  ctx.disarm(hunter);
  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('survivorPod:huntDispatched', {
      entityId: pod.id,
      hunterId: hunter.id,
      factionId: hunter.factionId || null,
      hullFraction: hullFraction(hunter),
      t: now,
    });
  }
  say(ctx, {
    id: `podHunt:go:${pod.id}`,
    kind: 'podHunt',
    key: BARK_BREAK,
    hunterId: hunter.id,
    factionId: hunter.factionId,
  });
  return rec;
}

function contactRange(hunter, pod) {
  return Math.max(1, finite(hunter.radius) + finite(pod.radius) - 4) + POD_HUNT.contactPadWu;
}

function assertSeekDoctrine(state, hunter, pod, rec) {
  const ai = hunter.data.ai;
  setEntityDoctrine(hunter, {
    activity: {
      kind: ActivityKind.TRANSIT,
      reason: 'pod_hunt:capture',
      anchor: { x: pod.pos.x, z: pod.pos.z },
      leashRadius: POD_HUNT.seekRadiusWu * 2,
      preferredRange: contactRange(hunter, pod),
      startedTick: state.tick | 0,
      targetId: pod.id,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
  ai.forcePlayerTarget = false;
  ai.huntPlayer = false;
  rec.lastRefreshTick = state.tick | 0;
}

/** Give the hull back its pre-errand posture. `restore:false` leaves a foreign owner's order alone. */
function endErrand(ctx, rec, { restore = true, cooldownS = POD_HUNT.cooldownS, reason = 'released' } = {}) {
  const { state } = ctx;
  const h = ensureHunt(ctx.own);
  const hunter = entityById(state, rec.hunterId);
  const now = finite(state.simTime);
  delete h.errands[rec.hunterId];
  if (h.byPod[rec.podId] === rec.hunterId) delete h.byPod[rec.podId];
  if (cooldownS > 0) h.cooldown[rec.hunterId] = now + cooldownS;
  const ai = hunter && hunter.data && hunter.data.ai;
  if (ai && ai.podHunt) {
    delete ai.podHunt;
    if (restore) restorePosture(ai, rec.snapshot);
  }
  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    ctx.bus.emit('survivorPod:huntEnded', {
      entityId: rec.podId, hunterId: rec.hunterId, reason, t: now,
    });
  }
}

function restorePosture(ai, snap) {
  const s = snap || {};
  if (s.activity) ai.activity = s.activity; else delete ai.activity;
  if (s.roe != null) ai.roe = s.roe; else delete ai.roe;
  if (s.forcePlayerTarget) ai.forcePlayerTarget = true;
  if (s.huntPlayer) ai.huntPlayer = true;
}

/** Pick the nearest eligible hunter for one pod (the shared dispatch path for event + scan). */
function dispatchForPod(ctx, pod, hunters) {
  const h = ensureHunt(ctx.own);
  if (h.byPod[pod.id] != null) return null;
  if (atErrandCap(h)) return null;
  const rec = liveCausalRec(ctx, pod.id);
  if (!rec) return null;
  const now = finite(ctx.state.simTime);
  const pool = hunters || collectWounded(ctx.state, h, now);
  const hunter = nearestHunterFor(pod, pool, rec.factionId || pod.factionId || null);
  if (!hunter) return null;
  const idx = pool.indexOf(hunter);
  if (idx >= 0) pool.splice(idx, 1); // one errand per hunter within a shared pass
  return claim(ctx, hunter, pod, now);
}

/**
 * survivorPod:ejected listener. Dispatches AT MOST ONCE per pod id (duplicate events are inert);
 * pods that find no wounded pirate on eject are picked up later by the cadence scan in tickPodHunts.
 */
export function onPodEjected(ctx, payload) {
  if (!ctx || !ctx.state || !payload) return null;
  if (payload.playerWreck === true || payload.source === 'player_wreck') return null;
  const pod = entityById(ctx.state, payload.entityId);
  if (!huntablePod(ctx, pod)) return null;
  const h = ensureHunt(ctx.own);
  // Key the once-per-pod dedupe on the causal record, not the raw id: pod ids recycle, and a
  // stale entry must not silence the new pod that inherits the id.
  const rec = liveCausalRec(ctx, pod.id);
  if (h.seen[pod.id] === rec) return null;
  h.seen[pod.id] = rec;
  return dispatchForPod(ctx, pod, null);
}

function startLeaving(ctx, rec, hunter, pod) {
  const { state } = ctx;
  const ai = hunter.data.ai;
  const now = finite(state.simTime);
  const player = entityById(state, state.playerId);
  let dx = hunter.pos.x - finite(player && player.pos && player.pos.x, pod.pos.x);
  let dz = hunter.pos.z - finite(player && player.pos && player.pos.z, pod.pos.z);
  let len = Math.hypot(dx, dz);
  if (!(len > 0.001)) {
    dx = Math.cos(finite(hunter.rot));
    dz = Math.sin(finite(hunter.rot));
    len = 1;
  }
  const tick = state.tick | 0;
  rec.phase = 'leave';
  rec.leaveUntil = now + POD_HUNT.leaveS;
  ai.podHunt = { podId: rec.podId, phase: 'leave', since: now };
  setEntityDoctrine(hunter, {
    activity: {
      kind: ActivityKind.FLEE,
      reason: 'pod_hunt:leave',
      anchor: {
        x: hunter.pos.x + (dx / len) * POD_HUNT.leaveRadiusWu,
        z: hunter.pos.z + (dz / len) * POD_HUNT.leaveRadiusWu,
      },
      leashRadius: POD_HUNT.leaveRadiusWu * 1.5,
      startedTick: tick,
      deadlineTick: tick + Math.ceil(POD_HUNT.leaveS * 60),
      targetId: null,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
}

function tickErrand(ctx, rec, tick, now) {
  const { state } = ctx;
  const h = ensureHunt(ctx.own);
  const hunter = entityById(state, rec.hunterId);
  if (!hunter || hunter.alive === false || !hunter.data || !hunter.data.ai) {
    // The hunter died (or vanished): nothing to restore, the pod is simply unclaimed again.
    delete h.errands[rec.hunterId];
    if (h.byPod[rec.podId] === rec.hunterId) delete h.byPod[rec.podId];
    return;
  }
  const ai = hunter.data.ai;
  if (!ai.podHunt) {
    // The stamp went away without the book: entity ids recycle through freeIds, so a live
    // hull at this id that never carried the stamp is a different ship on a recycled id —
    // the errand is over, not adopted.
    delete h.errands[rec.hunterId];
    if (h.byPod[rec.podId] === rec.hunterId) delete h.byPod[rec.podId];
    return;
  }

  if (rec.phase === 'leave') {
    if (now >= rec.leaveUntil) endErrand(ctx, rec, { cooldownS: 0, reason: 'resumed' });
    else if (ai.fsm === 'flee' || ai.fsm === 'surrender' || ai.pirateDisengaged === true) {
      endErrand(ctx, rec, { restore: false, cooldownS: 0, reason: 'foreign_order' });
    }
    return;
  }

  // Another owner (pirateDisengage / parley / wing morale) took the hull's orders: stand down
  // without restoring a weapons-free posture onto a hull that has been told to run.
  if (ai.fsm === 'flee' || ai.fsm === 'surrender' || ai.forceFlee === true || ai.pirateDisengaged === true) {
    endErrand(ctx, rec, { restore: false, reason: 'foreign_order' });
    return;
  }
  const pod = entityById(state, rec.podId);
  if (!pod || pod.alive === false || !liveCausalRec(ctx, rec.podId)) {
    // Rescued, expired, or taken by someone else first: resume the fight, no refractory.
    endErrand(ctx, rec, { cooldownS: 0, reason: 'pod_gone' });
    return;
  }
  if (now >= rec.deadlineAt) {
    endErrand(ctx, rec, { reason: 'deadline' });
    return;
  }
  const hull = finite(hunter.hull);
  if (hull < rec.lastHull - POD_HUNT.hitEpsilon) {
    // Shot while on the errand: the pirate fights back. (Sacrifice the pod; do not shoot the pirate.)
    endErrand(ctx, rec, { reason: 'hunter_hit' });
    return;
  }
  rec.lastHull = hull;

  const reach = contactRange(hunter, pod);
  if (d2(hunter.pos, pod.pos) <= reach * reach && !ctx.playerLatchedTo(pod.id)) {
    const podRec = liveCausalRec(ctx, pod.id);
    const captured = ctx.capture(podRec, pod, {
      reason: 'pirate_capture',
      captorId: hunter.id,
      captorFactionId: hunter.factionId || null,
    });
    if (captured) {
      delete h.byPod[rec.podId];
      h.cooldown[rec.hunterId] = now + POD_HUNT.leaveS + POD_HUNT.cooldownS;
      say(ctx, {
        id: `podHunt:took:${rec.podId}`,
        kind: 'podHunt',
        key: BARK_CAPTURE,
        hunterId: hunter.id,
        factionId: hunter.factionId,
      });
      startLeaving(ctx, rec, hunter, pod);
    }
    return;
  }
  if (tick - rec.lastRefreshTick >= POD_HUNT.refreshEveryTicks) assertSeekDoctrine(state, hunter, pod, rec);
}

/**
 * Per-tick pass. Zero work on a quiet sector: no live pod and no errand returns before any scan.
 * Order: steer/capture the active errands, then (on cadence) dispatch wounded pirates onto pods
 * that nobody has claimed — the catch-up for a pirate that was healthy when the pod ejected.
 */
export function tickPodHunts(ctx) {
  if (!ctx || !ctx.state || !ctx.own) return;
  const { state, own } = ctx;
  const h = peekHunt(own);
  const tick = state.tick | 0;
  const now = finite(state.simTime);
  // Survivor pods already have a calendar turn in production. A second
  // modulo here never aligned, so a later injury could not start a hunt.
  const scanDue = state.runtime?.profileId === 'production' || tick % POD_HUNT.scanEveryTicks === 0;
  if (h) {
    // Snapshot kept deliberately: tickErrand emits huntEnded / captures through the host, and a
    // listener chain may claim a new errand mid-pass. The pass set is fixed here; ids are
    // re-read per item so a mid-pass removal is skipped, never ticked twice.
    const ids = Object.keys(h.errands);
    for (let i = 0; i < ids.length; i++) {
      const rec = h.errands[ids[i]];
      if (rec) tickErrand(ctx, rec, tick, now);
    }
    // Prune bookkeeping for pods that are gone so the book stays bounded.
    if (scanDue) {
      // for-in with delete of the just-visited key: same own-key set and order as the old
      // Object.keys passes, and both bodies are callback-free (liveCausalRec is a plain
      // read), so no nested dispatch can observe the difference.
      for (const key in h.seen) {
        // Entries are causal-record identities: prune when the pod resolved OR the id was
        // recycled onto a different record.
        if (h.seen[key] !== liveCausalRec(ctx, key)) delete h.seen[key];
      }
      for (const key in h.cooldown) {
        if (!(h.cooldown[key] > now)) delete h.cooldown[key];
      }
    }
  }
  if (!scanDue || !own.causal?.byEntityId) return;
  // Quiet-sector peek: learn the table is empty without materialising a key array. When pods
  // exist the snapshot + sort below run exactly as before (the loop body dispatches and
  // emits, so a live for-in would admit pods added mid-pass).
  let anyPod = false;
  for (const _k in own.causal.byEntityId) { anyPod = true; break; }
  if (!anyPod) return;
  const podIds = Object.keys(own.causal.byEntityId);
  if (!podIds.length) return;
  const book = ensureHunt(own);
  if (atErrandCap(book)) return;
  let hunters;
  // Load-bearing sort: canonical integer keys already enumerate ascending, but non-index keys
  // (negative, >= 2^32-1, non-canonical spellings) enumerate in insertion order. Pod order is
  // observable — it decides which pod claims a scarce hunter — so numeric order is enforced.
  podIds.sort((a, b) => Number(a) - Number(b));
  for (let i = 0; i < podIds.length; i++) {
    const pod = entityById(state, Number(podIds[i])) || entityById(state, podIds[i]);
    if (!huntablePod(ctx, pod) || book.byPod[pod.id] != null) continue;
    hunters ??= collectWounded(state, book, now);
    if (!hunters.length) break;
    dispatchForPod(ctx, pod, hunters);
  }
}

/**
 * save:loaded sweep: the errand book is not serialized, but a hunter's ai-bag may be. Every
 * `ai.podHunt` stamp with no matching live errand is an orphan — park it back to a plain posture.
 */
export function sweepStalePodHunts(state, own) {
  if (!state) return 0;
  const h = peekHunt(own);
  let swept = 0;
  const list = indexedShipLikeScan(state);
  for (let i = 0; i < list.length; i++) {
    const ai = list[i] && list[i].data && list[i].data.ai;
    if (!ai || !ai.podHunt) continue;
    const live = h && h.errands && h.errands[list[i].id];
    if (live) continue;
    delete ai.podHunt;
    // The stamp's own doctrine reasons are the only thing to undo; a plain attack posture resumes.
    const reason = ai.activity && ai.activity.reason;
    if (typeof reason === 'string' && reason.startsWith('pod_hunt:')) {
      delete ai.activity;
      ai.roe = RulesOfEngagement.WEAPONS_FREE;
    }
    swept += 1;
  }
  if (own && own.hunt) {
    own.hunt.errands = {};
    own.hunt.byPod = {};
    own.hunt.cooldown = {};
    own.hunt.seen = {};
  }
  return swept;
}
