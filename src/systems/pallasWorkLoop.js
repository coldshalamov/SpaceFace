// Pallas's original hauler and patrol fly one paired passage through their authored Sker marks
// to the actual Hollow Hub. NPC jobs own all movement. No clock fabricates freight or arrivals.
import { PALLAS_SHIFT as C, freshPallasShift, normalizePallasShift, pallasShiftActors as actors, pallasShiftRecordId, pallasShiftMarks, pallasShiftSlot } from '../data/pallasWorkShift.js';
import { nativeJobPose } from './jobBodyPose.js';
import { proxyScaleFor, resolveDockAnchor, resolveCollisionProxyManifest } from '../data/collisionProxyManifests.js';
import { distXZOrInfinity } from '../core/math.js';
import { systemCadenceTicks } from '../sim/schedule.js';
// Retained export for callers; these are measured passage stages, not the obsolete cargo claims.
export const PALLAS_HANDOFF_ORDER = Object.freeze(['escort_join', 'sker_marks', 'hollow_hub']);
const terminal = new Set(['arrived', 'lost']);
const copy = p => ({
  x: p.x,
  z: p.z
});
const stopped = p => p && Math.hypot(p.vel.x, p.vel.z) <= 8;
// Traffic runs this step on its own beat, not every tick. A wait only restarts after a missed beat.
const BEAT_TICKS = systemCadenceTicks('traffic');
const roles = [['hauler', C.hauler], ['escort', C.escort]];
function bodyPose(owner, entity) {
  if (!Number.isFinite(entity?.pos?.x) || !Number.isFinite(entity.pos.z)
    || !Number.isFinite(entity.vel?.x) || !Number.isFinite(entity.vel.z)) return null;
  if (owner.state.settings?.gameplay?.physicsBackend !== 'rapier-dynamic') return { pos: entity.pos, vel: entity.vel };
  const pose = nativeJobPose(owner.state, owner._registry, entity);
  if (!pose || distXZOrInfinity(pose.pos, entity.pos) > .1 || distXZOrInfinity(pose.vel, entity.vel) > .1) return null;
  return pose;
}
function rowOf(state) {
  let r = state.traffic?.pallasWorkLoop;
  if (r?.schema !== 2 || r.id !== C.id || r.seed !== state.meta.seed) r = (state.traffic ||= {}).pallasWorkLoop = freshPallasShift(state.meta.seed);
  return r;
}
function station(state) {
  let found = null;
  for (const e of state.entityList || []) {
    if (e.alive === false || e.type !== 'station' || e.data?.stationId !== C.stationId) continue;
    if (found) return null;
    found = e;
  }
  return found;
}
function destination(state, row, hauler) {
  if (row.leg < 2) return pallasShiftMarks()[row.leg];
  const hub = station(state);
  if (!hub) return null;
  return resolveDockAnchor(hub, resolveCollisionProxyManifest(hub), hauler) || {
    x: hub.pos.x + (hub.radius || 100) + (hauler.radius || 12) + 50,
    z: hub.pos.z
  };
}
// The berth sits in the corridor gap inside the station rings. From outside the corridor
// mouth the rings themselves block a straight drive at the berth, so the pair first aims
// at the mouth on the corridor axis and only then at the berth inside it.
function berthMouth(state, dest, pos) {
  if (dest?.kind !== 'berth') return dest;
  const hub = station(state);
  if (!hub) return dest;
  const manifest = resolveCollisionProxyManifest(hub);
  const mouthRadius = manifest?.docking?.corridor?.mouthRadius;
  if (!Number.isFinite(mouthRadius)) return dest;
  const dx = dest.x - hub.pos.x,
    dz = dest.z - hub.pos.z,
    d = Math.hypot(dx, dz);
  if (!(d > 0)) return dest;
  const along = mouthRadius * proxyScaleFor(hub, manifest);
  if (distXZOrInfinity(pos, hub.pos) <= along) return dest;
  return {
    x: hub.pos.x + dx / d * along,
    z: hub.pos.z + dz / d * along,
    kind: 'berth',
    dockRadius: dest.dockRadius
  };
}
function job(owner, e) {
  const entry = e && owner.helpers.npcJobs?.byEntity(e.id);
  return entry?.entityId === e.id && entry.worldRecordId === e.data.worldRecordId && owner.helpers.npcJobs.get(entry.job.id) === entry ? entry : null;
}
function assign(owner, e, role, row) {
  const jobs = owner.helpers.npcJobs,
    old = job(owner, e);
  if (old?.control || old?.towAssist || old?.job.phase === 'flee') return false;
  if (old?.job.payload?.pallasWorkShift === C.id) return true;
  if (old) jobs.release(old.job.id);
  const target = destination(owner.state, row, e) || row.origin;
  const id = jobs.assign(e, {
    kind: role === 'hauler' ? 'hauler' : 'patrol',
    sectorId: C.sectorId,
    speed: 26,
    route: [{
      id: `${C.id}:origin`,
      pos: copy(e.pos)
    }, {
      id: `${C.id}:route`,
      pos: copy(target)
    }],
    payload: {
      pallasWorkShift: C.id,
      role
    },
    commissionS: 1,
    loadS: 1,
    unloadS: 1,
    dwellS: 10
  });
  return !!id;
}
function restore(owner, e) {
  const entry = job(owner, e);
  if (!entry?.job.payload?.pallasWorkShift || entry.control || entry.towAssist) return;
  owner.helpers.npcJobs.release(entry.job.id);
  owner._assignActivityJob(e, pallasShiftSlot(e.data.activityActorSlotId));
}
function notify(owner, row) {
  if (row.notices.includes(row.phase) || row.phase === 'waiting') return;
  const cast = actors(owner.state),
    p = owner.state.entities.get(owner.state.playerId);
  if (!p || Math.min(distXZOrInfinity(p.pos, cast.hauler?.pos), distXZOrInfinity(p.pos, cast.escort?.pos)) > 1800) return;
  row.notices.push(row.phase);
  const text = {
    joining: 'SKER RUN — Hauler holding. Patrol, come alongside before we pass the wreck. You can fly with us if you like.',
    running: 'SKER RUN — Patrol alongside. Taking the two run marks, then Smuggler Den at Hollow Hub. We hold if the escort falls behind.',
    arrived: 'SKER RUN — Made it into Smuggler Den at Hollow Hub. Back on the regular route.',
    lost: `SKER RUN — Our ${row.lostRole} is gone. Calling the run off.`
  }[row.phase];
  owner.bus.emit('toast', {
    text,
    kind: row.phase === 'lost' ? 'warn' : 'info',
    ttl: 7
  });
  owner.bus.emit('pallas:shift', {
    phase: row.phase,
    leg: row.leg,
    at: owner.state.simTime,
    haulerId: cast.hauler?.id,
    escortId: cast.escort?.id
  });
}
function lost(state, id) {
  const record = state.world?.records?.byId?.[pallasShiftRecordId(state, id)];
  if (record && (record.alive === false || ['destroyed', 'defeated'].includes(record.outcome) || ['destroyed', 'dead', 'lost', 'consumed'].includes(record.status))) return true;
  return (state.entityList || []).some(e => e.data?.worldRecordId === pallasShiftRecordId(state, id) && e.data?.activityActorSlotId === id && (e.alive === false || e.hull <= 0));
}
export function pallasWorkTarget(owner, entry, entity) {
  if (entry?.job?.payload?.pallasWorkShift !== C.id) return null;
  const state = owner.state,
    row = rowOf(state),
    role = entry.job.payload.role,
    cast = actors(state);
  if (state.mode !== 'flight' || state.world?.currentSectorId !== C.sectorId || owner._restoreEpochPending || terminal.has(row.phase) || cast[role] !== entity || job(owner, entity) !== entry || entry.control || entry.towAssist) return {
    blocked: true
  };
  const h = bodyPose(owner, cast.hauler),
    e = bodyPose(owner, cast.escort),
    work = entity === cast.hauler ? h : e;
  if (!h || !e || !work || !row.origin) {
    if (row.phase === 'running') row.holding = true;
    return {
      blocked: true
    };
  }
  let pos,
    vel = {
      x: 0,
      z: 0
    },
    reach = C.reach;
  if (row.phase === 'joining') {
    pos = role === 'hauler' ? row.origin : {
      x: h.pos.x - 60,
      z: h.pos.z + 42
    };
    if (role === 'escort') vel = h.vel;
  } else if (row.phase === 'running') {
    const dest = berthMouth(state, destination(state, row, cast.hauler), h.pos);
    if (!dest) return {
      blocked: true
    };
    const companion = job(owner, cast.escort),
      guard = distXZOrInfinity(h.pos, e.pos) <= C.guardRange && companion && !companion.control && !companion.towAssist && companion.job.phase !== 'flee';
    row.holding = !guard;
    if (role === 'hauler') {
      pos = guard ? dest : h.pos;
    } else {
      const d = distXZOrInfinity(h.pos, dest),
        dx = (dest.x - h.pos.x) / Math.max(d, 1),
        dz = (dest.z - h.pos.z) / Math.max(d, 1);
      pos = {
        x: h.pos.x - dx * 65 - dz * 35,
        z: h.pos.z - dz * 65 + dx * 35
      };
      vel = h.vel;
      reach = 30;
    }
  } else return {
    blocked: true
  };
  return {
    pos,
    vel,
    reach,
    workPose: work,
    settled: distXZOrInfinity(pos, work.pos) <= reach && distXZOrInfinity(vel, work.vel) <= 8
  };
}
export function stepPallasWorkLoop(state, dt, owner = null) {
  if (state.world?.currentSectorId !== C.sectorId) return null;
  const row = rowOf(state);
  if (!owner || owner._restoreEpochPending || state.mode !== 'flight') return row;
  if (owner._pallasLastRow === row && owner._pallasLastStepTick === state.tick) return row;
  const since = state.tick - owner._pallasLastStepTick;
  if (owner._pallasLastRow !== row || !(since > 0 && since <= BEAT_TICKS)) row.dwell = 0;
  owner._pallasLastRow = row;
  owner._pallasLastStepTick = state.tick;
  if (row.phase === 'running') row.holding = true;
  const cast = actors(state);
  if (terminal.has(row.phase)) {
    for (const e of Object.values(cast)) if (e) restore(owner, e);
    notify(owner, row);
    return row;
  }
  for (const [role, id] of roles) if (lost(state, id)) {
    row.phase = 'lost';
    row.lostRole = role;
    row.dwell = 0;
    notify(owner, row);
    return row;
  }
  const h = bodyPose(owner, cast.hauler),
    e = bodyPose(owner, cast.escort);
  if (!h || !e) {
    row.dwell = 0;
    return row;
  }
  if (row.phase === 'waiting') {
    row.origin = copy(h.pos);
    row.phase = 'joining';
  }
  if (!assign(owner, cast.hauler, 'hauler', row) || !assign(owner, cast.escort, 'escort', row)) {
    row.dwell = 0;
    return row;
  }
  notify(owner, row);
  const hj = job(owner, cast.hauler),
    ej = job(owner, cast.escort);
  if ([hj, ej].some(j => !j || j.control || j.towAssist || j.job.phase === 'flee')) {
    row.dwell = 0;
    return row;
  }
  row.holding = row.phase === 'running' && distXZOrInfinity(h.pos, e.pos) > C.guardRange;
  const close = distXZOrInfinity(h.pos, e.pos) <= C.joinRange && stopped(h) && stopped(e);
  const target = row.phase === 'joining' ? row.origin : destination(state, row, cast.hauler);
  const arrived = close && distXZOrInfinity(h.pos, target) <= C.reach + 1;
  row.dwell = arrived ? row.dwell + Math.max(0, Math.min(.1, Number(dt) || 0)) : 0;
  if (row.dwell < 1.5) return row;
  row.dwell = 0;
  if (row.phase === 'joining') {
    row.joined = true;
    row.phase = 'running';
  } else if (row.leg < 2) row.leg++;else {
    row.phase = 'arrived';
    row.arrived = true;
    row.holding = false;
  }
  notify(owner, row);
  return row;
}
export { normalizePallasShift };
