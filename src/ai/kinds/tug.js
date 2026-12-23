// FND-PLAY-TUG-BARGE — the Tug fetches the nearest loose wreck and pushes it ahead as cover
// between itself and the player, then draws it in and shoves it at him. The moment the pilot ropes
// or lifts that barge, the Tug lets go and stalls into recovery, handing him a throw back at it.
// Runs through the one specialist dispatcher (applySpecialistCounterplay) on think ticks only,
// so every rate scales by the ticks elapsed since the last call — the Warden's route.
// Sim folder: no three.js, no DOM, no Math.random. State is run-only on entity.data.swarmSpecialist.
import { isHeldBody } from '../../combat/heldBodyGrip.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { queryLane } from '../../core/entityQuery.js';

export const TUG = Object.freeze({ enemyId: 'load_tug', acquireWU: 400, minMass: 14, maxMass: 400, maxBargeSpeed: 60, coverWU: 80, gain: 2, maxSpeed: 90, pushShare: 0.08, windupTicks: 48, activeTicks: 210, drawTicks: 42, drawWU: 44, shoveWU: 240, shoveSpeed: 190, recoveryTicks: 90, cooldownTicks: 60, retryTicks: 60 });

const scratchA = [];
const scratchB = [];

/** A barge the pilot already owns: on the Rope (isHeldBody) or boxed in telekinesis orbit. */
export function held(state, body) {
  if (!body) return false;
  return isHeldBody(state, body)
    || !!(state?.player?.telekinesis?.orbit?.some((e) => e && e.id === body.id));
}

export function bargeMass(b) {
  return Number(b?.physicsBody?.mass ?? b?.mass) || 0;
}

function isCandidate(state, specialist, b) {
  if (!b || b.alive === false || !b.pos || !b.vel) return false;
  const m = bargeMass(b);
  if (!(m >= TUG.minMass && m <= TUG.maxMass)) return false;
  if (!(Math.hypot(b.vel.x || 0, b.vel.z || 0) < TUG.maxBargeSpeed)) return false;
  if (!(Math.hypot(b.pos.x - specialist.pos.x, b.pos.z - specialist.pos.z) <= TUG.acquireWU)) return false;
  return !held(state, b);
}

function toIdle(view, tick, nextTick) {
  view.phase = 'idle';
  view.phaseStartedAt = tick;
  view.phaseEndsAt = null;
  view.nextTick = nextTick;
}

function toRecovery(view, tick) {
  view.phase = 'recovery';
  view.phaseStartedAt = tick;
  view.phaseEndsAt = tick + TUG.recoveryTicks;
  view.nextTick = tick + TUG.recoveryTicks + TUG.cooldownTicks;
}

export function updateTug({ state, specialist, tick, bus, disabled }) {
  const data = specialist.data || (specialist.data = {});
  if (data.swarmSpecialist?.kind !== 'tug') {
    data.swarmSpecialist = { kind: 'tug', phase: 'idle', phaseStartedAt: tick, phaseEndsAt: null, nextTick: tick, targetId: null };
  }
  const view = data.swarmSpecialist;
  const result = () => ({ verb: 'tow', ok: true, phase: view.phase, targetId: view.targetId });

  // (a) Recovery: hold until the recovery clock expires, then fall back to idle in the same call.
  if (view.phase === 'recovery') {
    if (tick < view.phaseEndsAt) return result();
    toIdle(view, tick, view.nextTick ?? tick);
  }

  // (b) Idle: fetch the nearest loose wreck within acquire range; retry on a slow cadence.
  if (view.phase === 'idle') {
    if (disabled || tick < view.nextTick || !specialist.pos) return null;
    queryLane(state, 'wrecks', scratchA);
    queryLane(state, 'asteroids', scratchB);
    let best = null;
    let bestDist = Infinity;
    for (const pool of [scratchA, scratchB]) {
      for (const b of pool) {
        if (!isCandidate(state, specialist, b)) continue;
        const d = Math.hypot(b.pos.x - specialist.pos.x, b.pos.z - specialist.pos.z);
        if (d < bestDist || (d === bestDist && best && String(b.id) < String(best.id))) {
          best = b;
          bestDist = d;
        }
      }
    }
    if (!best) {
      view.nextTick = tick + TUG.retryTicks;
      return null;
    }
    view.phase = 'windup';
    view.phaseStartedAt = tick;
    view.phaseEndsAt = tick + TUG.windupTicks;
    view.targetId = best.id;
    view.targetX = best.pos.x;
    view.targetZ = best.pos.z;
    return result();
  }

  // (c) Windup: at phaseEndsAt the fetched barge becomes the pushed cover.
  if (view.phase === 'windup') {
    const barge = state.entities?.get(view.targetId);
    if (!barge || barge.alive === false || disabled) {
      toIdle(view, tick, tick + TUG.retryTicks);
      view.targetId = null;
      return null;
    }
    if (tick < view.phaseEndsAt) return result();
    view.phase = 'active';
    view.phaseStartedAt = tick;
    view.phaseEndsAt = tick + TUG.activeTicks;
    view.lastPushTick = tick;
    return result();
  }

  // (d) Active: keep the barge on the cover point between the Tug and the player. Draw: the warning,
  // the barge pulled in close, then the shove.
  // If the pilot takes the barge (Rope or lift), let go at once and stall into recovery.
  if (view.phase === 'active' || view.phase === 'draw') {
    const player = state.entities?.get(state.playerId);
    const barge = state.entities?.get(view.targetId);
    if (!barge?.pos || barge.alive === false || disabled) {
      toRecovery(view, tick);
      return result();
    }
    if (held(state, barge)) {
      toRecovery(view, tick);
      if (!view.toldLost) bus?.emit('swarm:announce', { kind: 'firstbeat', text: 'It let go. Throw it back.', count: 1 });
      view.toldLost = true;
      return result();
    }
    if (tick >= view.phaseEndsAt) {
      const dx = (player?.pos?.x ?? Infinity) - barge.pos.x;
      const dz = (player?.pos?.z ?? Infinity) - barge.pos.z;
      const range = Math.hypot(dx, dz);
      const near = range <= TUG.shoveWU
        && Math.hypot(barge.pos.x - specialist.pos.x, barge.pos.z - specialist.pos.z) <= TUG.coverWU * 1.5;
      if (near && view.phase === 'active') {
        view.phase = 'draw';
        view.phaseStartedAt = tick;
        view.phaseEndsAt = tick + TUG.drawTicks;
        bus?.emit('ai:telegraph', { entityId: specialist.id, targetId: player.id, doctrineId: 'escort_screen',
          phase: 'load_draw', kind: 'weapon_charge', durationTicks: TUG.drawTicks, attackLine: null, bossStage: 0, turretEdge: 0, tick });
        return result();
      }
      if (near) {
        const m = bargeMass(barge);
        queuePhysicsImpulse(barge, {
          x: m * (dx / (range || 1) * TUG.shoveSpeed - (barge.vel?.x || 0)),
          z: m * (dz / (range || 1) * TUG.shoveSpeed - (barge.vel?.z || 0)),
        });
      }
      toRecovery(view, tick);
      return result();
    }
    if (player?.pos && specialist.pos) {
      const dx = player.pos.x - specialist.pos.x;
      const dz = player.pos.z - specialist.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const reach = view.phase === 'draw' ? TUG.drawWU : TUG.coverWU;
      const coverX = specialist.pos.x + (dx / len) * reach;
      const coverZ = specialist.pos.z + (dz / len) * reach;
      let dvx = (coverX - barge.pos.x) * TUG.gain - (barge.vel?.x || 0);
      let dvz = (coverZ - barge.pos.z) * TUG.gain - (barge.vel?.z || 0);
      const dvLen = Math.hypot(dvx, dvz);
      if (dvLen > TUG.maxSpeed) {
        const s = TUG.maxSpeed / dvLen;
        dvx *= s;
        dvz *= s;
      }
      const k = TUG.pushShare * Math.min(4, tick - (view.lastPushTick ?? tick));
      const m = bargeMass(barge);
      queuePhysicsImpulse(barge, { x: m * dvx * k, z: m * dvz * k });
      view.lastPushTick = tick;
      view.targetX = barge.pos.x;
      view.targetZ = barge.pos.z;
    }
    return result();
  }

  return null;
}
