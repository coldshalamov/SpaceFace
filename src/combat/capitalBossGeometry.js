// Authoritative 2D warning/hit geometry. Presentation consumes these SAME world-space shapes.
// No Three.js objects, world clock, random state, or global scratch.
import { IRON_MAW } from '../data/encounters/capital-boss/iron-maw.js';
import { acceptsMawShell } from '../data/arenaBossIdentities.js';
import { occupantGenerationOf } from '../core/entity.js';
import { clampNumber } from '../core/math.js';

const TAU = Math.PI * 2;
const EPS = 1e-8;
export const wrapAngle = a => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
const sq = x => x*x;
export function pointSegmentDistanceSquared(p, a, b) {
  const dx=b.x-a.x, dz=b.z-a.z;
  const t=clampNumber(((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz || 1),0,1);
  return sq(p.x-a.x-t*dx)+sq(p.z-a.z-t*dz);
}
function cross(a,b,c) { return (b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x); }
function segmentsCross(a,b,c,d) {
  const x=cross(a,b,c), y=cross(a,b,d), z=cross(c,d,a), w=cross(c,d,b);
  if (((x>EPS && y < -EPS)||(x < -EPS && y>EPS)) &&
      ((z>EPS && w < -EPS)||(z < -EPS && w>EPS))) return true;
  return pointSegmentDistanceSquared(a,c,d)<EPS || pointSegmentDistanceSquared(b,c,d)<EPS ||
    pointSegmentDistanceSquared(c,a,b)<EPS || pointSegmentDistanceSquared(d,a,b)<EPS;
}
function segmentDistanceSquared(a,b,c,d) {
  return segmentsCross(a,b,c,d) ? 0 : Math.min(pointSegmentDistanceSquared(a,c,d),
    pointSegmentDistanceSquared(b,c,d),pointSegmentDistanceSquared(c,a,b),pointSegmentDistanceSquared(d,a,b));
}
export function resolveBossShapes(beat, boss, target, mirror=1) {
  const facing=Number.isFinite(boss.rot) ? boss.rot : 0;
  const sensor=boss.disabled?.includes('subsystem_sensor') !== true &&
    boss.disabled?.includes('subsystem_power') !== true;
  return beat.shapes.map(s => {
    const aim=s.aim === 'target' && sensor && target
      ? Math.atan2(target.pos.z-boss.pos.z,target.pos.x-boss.pos.x) : facing;
    const heading=wrapAngle(aim+s.heading*mirror);
    if(s.kind === 'sector') return { kind:'sector', x:boss.pos.x,z:boss.pos.z,
      heading,halfAngle:s.halfAngle,inner:s.inner,outer:s.outer };
    const dx=Math.cos(heading),dz=Math.sin(heading),lateral=s.lateral*mirror;
    return { kind:'lane', a:{x:boss.pos.x+dx*s.start-dz*lateral,z:boss.pos.z+dz*s.start+dx*lateral},
      b:{x:boss.pos.x+dx*s.end-dz*lateral,z:boss.pos.z+dz*s.end+dx*lateral}, radius:Math.max(s.width,boss.laneWidth||0)/2 };
  });
}
export function circleIntersectsBossShape(pos, radius, s) {
  radius=Math.max(0,radius);
  if(s.kind === 'lane') return pointSegmentDistanceSquared(pos,s.a,s.b)<=sq(radius+s.radius)+EPS;
  const dx=pos.x-s.x,dz=pos.z-s.z,r=Math.hypot(dx,dz);
  if(r+radius < s.inner-EPS || r-radius > s.outer+EPS) return false;
  if(s.halfAngle>=Math.PI-EPS || Math.abs(wrapAngle(Math.atan2(dz,dx)-s.heading))<=s.halfAngle+EPS)
    return true;
  for(const sign of [-1,1]) {
    const a=s.heading+sign*s.halfAngle, c=Math.cos(a),d=Math.sin(a);
    if(pointSegmentDistanceSquared(pos,{x:s.x+c*s.inner,z:s.z+d*s.inner},
      {x:s.x+c*s.outer,z:s.z+d*s.outer})<=radius*radius+EPS) return true;
  }
  return false;
}
// Swept disk vs an annular sector. Circle-crossing candidates plus the radial-edge capsules
// cover contact with every boundary, including the inner hole; no high-speed sampling cap.
export function sweptCircleIntersectsBossShape(previous, current, radius, s) {
  if(circleIntersectsBossShape(previous,radius,s)||circleIntersectsBossShape(current,radius,s)) return true;
  if(s.kind==='lane') return segmentDistanceSquared(previous,current,s.a,s.b)<=sq(radius+s.radius)+EPS;
  const dx=current.x-previous.x,dz=current.z-previous.z,A=dx*dx+dz*dz;
  if(A<EPS) return false;
  if(s.halfAngle<Math.PI-EPS) for(const sign of [-1,1]) {
    const a=s.heading+sign*s.halfAngle,c=Math.cos(a),d=Math.sin(a);
    if(segmentDistanceSquared(previous,current,{x:s.x+c*s.inner,z:s.z+d*s.inner},
      {x:s.x+c*s.outer,z:s.z+d*s.outer})<=radius*radius+EPS) return true;
  }
  const px=previous.x-s.x,pz=previous.z-s.z,B=2*(px*dx+pz*dz);
  const candidates=[clampNumber(-B/(2*A),0,1)];
  for(const r of [Math.max(0,s.inner-radius),s.inner+radius,Math.max(0,s.outer-radius),s.outer+radius]) {
    const C=px*px+pz*pz-r*r,D=B*B-4*A*C;
    if(D < -EPS) continue;
    const root=Math.sqrt(Math.max(0,D));
    for(const t of [(-B-root)/(2*A),(-B+root)/(2*A)]) if(t>=0 && t<=1) candidates.push(t);
  }
  return candidates.some(t=>circleIntersectsBossShape({x:previous.x+t*dx,z:previous.z+t*dz},radius,s));
}
export function bodyIntersectsBossShapes(body, shapes, useSweep=true) {
  const r=Number.isFinite(body.radius) ? Math.max(0,body.radius) : 0;
  return shapes.some(s=> useSweep && body.previousPos
    ? sweptCircleIntersectsBossShape(body.previousPos,body.pos,r,s)
    : circleIntersectsBossShape(body.pos,r,s));
}

// The Kraken's pressure jet is a single closed volume. Its XZ lane locks
// during the tell, but its center height follows the root, not the bobbing mantle.
export function bodyIntersectsKrakenJet(body, shapes, boss, useSweep) {
  const lane = shapes[0];
  const end = body.pos, start = (useSweep && body.previousPos) || end;
  const y = (end.y ?? 0) - (boss.pos.y ?? 0);
  const y0 = useSweep ? (start.y ?? end.y ?? 0) - (boss.previousPos?.y ?? boss.pos.y ?? 0) : y;
  if ((!y && !y0) || lane?.kind !== 'lane') return bodyIntersectsBossShapes(body, shapes, useSweep);
  const radius = lane.radius + Math.max(0, body.radius || 0);
  if (Math.min(y0, y) > radius || Math.max(y0, y) < -radius) return false;

  // Work in lane coordinates. Find the closest approach to its infinite
  // axis, then constrain to the nearest rounded end if outside the lane.
  const lx = lane.b.x - lane.a.x, lz = lane.b.z - lane.a.z;
  const length = Math.hypot(lx, lz);
  const c = length ? lx / length : 1, s = length ? lz / length : 0;
  const x = start.x - lane.a.x, z = start.z - lane.a.z;
  const dx = end.x - start.x, dz = end.z - start.z, dy = y - y0;
  const along = x*c + z*s, side = z*c - x*s;
  const da = dx*c + dz*s, ds = dz*c - dx*s;
  const radial2 = ds*ds + dy*dy, dot = side*ds + y0*dy;
  let t = clampNumber(-dot / (radial2 || 1), 0, 1);
  const u = along + da*t;
  if (u < 0 || u > length) {
    const cap = u < 0 ? 0 : length;
    t = clampNumber(-(dot + (along - cap)*da) / (radial2 + da*da || 1), 0, 1);
  }
  const axial = along + da*t;
  return sq(side + ds*t) + sq(y0 + dy*t) + sq(axial - clampNumber(axial, 0, length)) <= sq(radius) + EPS;
}

/** W-2 2026-12-06: the one Maw predicate. The Iron Maw is a Swarm fight by its record, never by its wave. */
export function isSwarmIronMawFight(record) {
  return !!record && record.encounterId === IRON_MAW.id
    && record.mode === 'swarm';
}

/**
 * SIM-MAW-THIRDS: the Swarm Maw part the hull is in, read from the hull (never the act, which
 * also opens on a stall). Ends are whole hull points: at 680 the parts end at 462, 204 and 0.
 */
export function ironMawPart(boss) {
  const parts = IRON_MAW.swarmMouth.parts || [];
  const hullMax = Number(boss?.hullMax) || 0;
  const hull = Number(boss?.hull) || 0;
  for (let i = 0; i < parts.length; i++) {
    const end = Math.floor(hullMax * parts[i].endsAt);
    if (end < hull) return { index: i, end };
  }
  const last = parts.length - 1;
  return { index: last, end: last >= 0 ? Math.floor(hullMax * parts[last].endsAt) : 0 };
}

/** The Cryo champion borrows the Maw's score but its hull has no intake. */
export function hasSwarmIronMawMouth(record, boss) {
  return isSwarmIronMawFight(record) && acceptsMawShell(boss?.data?.bossDressing);
}

export function liveSwarmIronMaw(state) {
  const run = state?.run;
  if (run?.kind !== 'survival' || run.phase !== 'active') return null;
  const fights = state.capitalBossEncounters?.fights;
  if (!fights) return null;
  for (const id in fights) {
    const record = fights[id];
    if (isSwarmIronMawFight(record) && !record.terminal && !record.bossKilled) return record;
  }
  return null;
}

function mawTargetInstruction(state, targetId, generation, instruction) {
  const spec = IRON_MAW.swarmMouth;
  const target = Number.isSafeInteger(generation) && state.entities?.get(targetId);
  if (!target?.alive || occupantGenerationOf(target) !== generation) return spec.recoveryHullInstruction;
  // The Line can grab the Maw itself, but it cannot feed the boss to itself.
  // The spent cases are loose after a broadside, even with F still occupied.
  const fight = liveSwarmIronMaw(state);
  if (!fight || fight.bossId !== targetId) return instruction;
  if (state.simTime < state.player?.telekinesis?.readyAt) return spec.recoveryHullInstruction;
  return spec.slugBeats.includes(fight.recovery?.beatId) ? spec.recoveryBoxInstruction : spec.recoveryHullInstruction;
}

export function ironMawArmorOpen(fight, clock = fight?.clock) {
  const recovery = fight?.recovery;
  return fight?.phase === 'recovery' && recovery?.mawFed === true && !recovery.cancelled
    && clock >= recovery.startedAt && clock - recovery.startedAt < recovery.durationTicks;
}

/** Shared copy for the live recovery readout and the recovery receipt. */
export function ironMawRecoveryInstruction(state) {
  if (ironMawArmorOpen(liveSwarmIronMaw(state))) return 'Armor open. Fire.';
  const { recoveryThrowInstruction, recoveryLatchInstruction, recoveryHullInstruction } = IRON_MAW.swarmMouth;
  const tether = state.player?.tether;
  if (tether?.active) {
    const line = state.combat?.attachments?.byId?.[tether.attachmentId];
    return line?.state === 'active' && line.ownerId === state.playerId && line.targetId === tether.targetId
      ? mawTargetInstruction(state, line.targetId, line.targetGeneration, recoveryThrowInstruction) : recoveryHullInstruction;
  }
  const preview = state.masslineAcquisition;
  const selected = preview?.selected;
  return selected?.status === 'ready' && Number.isFinite(preview.validUntil) && state.simTime <= preview.validUntil
    ? mawTargetInstruction(state, selected.targetId, selected.occupantGeneration, recoveryLatchInstruction) : recoveryHullInstruction;
}

/** The single bow aperture used by throw prediction, the flight picture and actual intake. */
export function readIronMawMouth(state, out = {}) {
  const fight = liveSwarmIronMaw(state);
  if (!fight || fight.suspended) return null;
  const spec = IRON_MAW.swarmMouth;
  const recovery = fight.recovery;
  const jawDuration = recovery && Number.isFinite(recovery.durationTicks)
    ? recovery.durationTicks : spec.openTicks;
  const jawOpen = fight.phase === 'recovery' && !fight.suspended && !!recovery
    && !recovery.cancelled && spec.openingBeats.includes(recovery.beatId)
    && fight.clock - recovery.startedAt < jawDuration;
  const stunnedOpen = Number.isFinite(fight.mawStunUntil) && fight.mawStunUntil > fight.clock;
  const stuckOpen = fight.clock >= spec.stuckOpenTicks;
  if (!jawOpen && !stunnedOpen && !stuckOpen) return null;
  const boss = state.entities.get(fight.bossId);
  if (!boss?.alive || !(boss.radius > 0) || !hasSwarmIronMawMouth(fight, boss)) return null;

  const { centerAhead, radius } = spec;
  out.fight = fight;
  out.boss = boss;
  out.forwardX = Math.cos(boss.rot || 0);
  out.forwardZ = Math.sin(boss.rot || 0);
  out.x = boss.pos.x + out.forwardX * centerAhead;
  out.z = boss.pos.z + out.forwardZ * centerAhead;
  out.radius = radius;
  out.jawOpen = jawOpen;
  out.stunnedOpen = stunnedOpen && !jawOpen;
  out.stuckOpen = stuckOpen;
  return out;
}
