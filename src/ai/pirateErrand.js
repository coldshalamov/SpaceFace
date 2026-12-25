// A raider heading for a survivor or loose cargo borrows the same flight posture.
// Each job owns eligibility, custody, its timer and its saved marker.
import { hash32 } from '../core/rng.js';
import { podHuntBarkFor } from '../data/barks.js';
import { finite } from './contracts.js';
import { ActivityKind, RulesOfEngagement, setEntityDoctrine } from './doctrine.js';

export function entityById(state, id) {
  if (id == null || typeof state?.entities?.get !== 'function') return null;
  return state.entities.get(id) || null;
}

export function distanceSquared(a, b) {
  const dx = finite(a?.x) - finite(b?.x), dz = finite(a?.z) - finite(b?.z);
  return dx * dx + dz * dz;
}

export function say(ctx, { id, key, kind, factionId, hunterId }) {
  const text = podHuntBarkFor(key, factionId, hash32(ctx.state.meta?.seed ?? 0, hunterId, key));
  if (!text) return;
  const voice = ctx.helpers?.voice;
  if (typeof voice?.say === 'function') {
    voice.say({ channel: 'bark', text, kind, ttl: 4, id, key, factionId: factionId || 'faction_reach' });
  } else if (typeof ctx.bus?.emit === 'function') {
    ctx.bus.emit('toast', { text, kind, ttl: 4 });
  }
}

export function snapshotPosture(ai) {
  return {
    activity: ai.activity || null, roe: ai.roe ?? null,
    forcePlayerTarget: ai.forcePlayerTarget === true, huntPlayer: ai.huntPlayer === true,
  };
}

export function dropPlayerTarget(ai, combat, playerId) {
  ai.forcePlayerTarget = false;
  ai.huntPlayer = false;
  if (combat.targetId === playerId) combat.targetId = null;
  if (combat.lockTarget === playerId) combat.lockTarget = null;
}

export function restorePosture(ai, snapshot) {
  if (snapshot?.activity) ai.activity = snapshot.activity; else delete ai.activity;
  if (snapshot?.roe != null) ai.roe = snapshot.roe; else delete ai.roe;
  if (snapshot?.forcePlayerTarget) ai.forcePlayerTarget = true;
  if (snapshot?.huntPlayer) ai.huntPlayer = true;
}

export function contactRange(hunter, pod, rules) {
  return Math.max(1, finite(hunter.radius) + finite(pod.radius) - 4) + rules.contactPadWu;
}

export function seekPod(state, hunter, pod, rules, reason, deadlineTick) {
  const activity = {
    kind: ActivityKind.TRANSIT, reason,
    anchor: { x: pod.pos.x, z: pod.pos.z },
    leashRadius: rules.seekRadiusWu * 2,
    preferredRange: contactRange(hunter, pod, rules),
    startedTick: state.tick | 0, targetId: pod.id,
  };
  if (deadlineTick != null) activity.deadlineTick = deadlineTick;
  setEntityDoctrine(hunter, { activity, roe: RulesOfEngagement.HOLD_FIRE });
  hunter.data.ai.forcePlayerTarget = false;
  hunter.data.ai.huntPlayer = false;
}

export function fleeFrom(state, hunter, rules, reason, fromX, fromZ) {
  const tick = state.tick | 0;
  let dx = hunter.pos.x - fromX, dz = hunter.pos.z - fromZ;
  let length = Math.hypot(dx, dz);
  if (!(length > 0.001)) {
    dx = Math.cos(finite(hunter.rot));
    dz = Math.sin(finite(hunter.rot));
    length = 1;
  }
  setEntityDoctrine(hunter, {
    activity: {
      kind: ActivityKind.FLEE, reason,
      anchor: {
        x: hunter.pos.x + (dx / length) * rules.leaveRadiusWu,
        z: hunter.pos.z + (dz / length) * rules.leaveRadiusWu,
      },
      leashRadius: rules.leaveRadiusWu * 1.5,
      startedTick: tick, deadlineTick: tick + Math.ceil(rules.leaveS * 60), targetId: null,
    },
    roe: RulesOfEngagement.HOLD_FIRE,
  });
}
