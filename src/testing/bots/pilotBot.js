// Utility-AI player bots. The pilot consumes a visibility snapshot built only from
// player-facing facts (positions, velocities, headings, hull bars, team and HUD/run state)
// and returns device-level input intent. It never calls gameplay systems directly.

import { resolvePersona } from './personas.js';
import { readIronMawMouth } from '../../combat/capitalBossGeometry.js';
import { IRON_MAW } from '../../data/encounters/capital-boss/iron-maw.js';
import { isHostileToPlayer } from '../../systems/scannerReadModel.js';

const TAU = Math.PI * 2;
const HOSTILE_TYPES = new Set(['ship', 'drone']);
const ROCK_TYPES = new Set(['asteroid', 'debris', 'wreck', 'rock', 'payload']);
const PROJECTILE_TYPES = new Set(['bullet', 'projectile', 'missile']);
// The Line's latch reach for a throw mass, and how far a swung throw carries to a hull.
const LATCH_REACH_WU = 380;
const HAMMER_THROW_REACH_WU = 400;
const HAMMER_AIM_TICKS = 60;
// A billet the Line would not mark is set aside this long; the fight goes on with the other ammo.
const HAMMER_REST_TICKS = 600;

function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

function speedOf(e) {
  return Math.hypot(e?.vel?.x || 0, e?.vel?.z || 0);
}

export function makeBotRng(seed = 1) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function publicBody(e) {
  if (!e || !e.pos) return null;
  return {
    id: e.id,
    type: e.type,
    pos: { x: e.pos.x, z: e.pos.z },
    vel: { x: e.vel?.x || 0, z: e.vel?.z || 0 },
    heading: Number.isFinite(e.heading) ? e.heading : (Number.isFinite(e.rot) ? e.rot : 0),
    radius: Number.isFinite(e.radius) ? e.radius : 0,
    hull: Number.isFinite(e.hull) ? e.hull : null,
    hullMax: Number.isFinite(e.hullMax) ? e.hullMax : null,
    detonator: e.data?.detonator ? true : undefined,
    // The Foundry crane's hot steel billet: drawn as a glowing ingot, read on sight.
    billet: e.data?.propRole === 'billet' ? true : undefined,
    team: e.team,
    factionId: e.factionId || null,
    ownerId: e.ownerId ?? e.data?.ownerId ?? null,
    alive: e.alive !== false,
    label: e.data?.name || e.name || e.type || `entity ${e.id}`,
  };
}

function liveDetonator(snapshot, player) {
  let best = null;
  let bestScore = Infinity;
  for (const hostile of snapshot.hostiles || []) {
    if (hostile?.detonator !== true || !hostile.pos) continue;
    const d = dist(hostile.pos, player.pos);
    const score = d + Math.min(240, speedOf(hostile)) * 2;
    if (score < bestScore) { bestScore = score; best = hostile; }
  }
  return best;
}

/**
 * The headless visible surface. In a browser run these are the facts drawn in the room,
 * target pips, hit bars and HUD; the bot receives this copy rather than any AI plan,
 * cooldown table, spawn script or other private owner state.
 */
export function createBotWorldSnapshot(state) {
  const playerEntity = state?.entities?.get?.(state.playerId);
  const player = publicBody(playerEntity);
  const bodies = [];
  const hostiles = [];
  const projectiles = [];
  const rocks = [];
  const billets = [];
  const playerTeam = playerEntity?.team ?? 0;
  const survivalRoom = state?.run?.kind === 'survival' || state?.run?.ruleset === 'swarm';
  for (const e of state?.entities?.values?.() || []) {
    const body = publicBody(e);
    if (!body || body.id === state.playerId || !body.alive) continue;
    bodies.push(body);
    if (HOSTILE_TYPES.has(body.type) && body.team !== 0
        && (survivalRoom || isHostileToPlayer(e, playerTeam, state))) hostiles.push(body);
    if (PROJECTILE_TYPES.has(body.type)) projectiles.push(body);
    if (ROCK_TYPES.has(body.type) || body.type === 'asteroid') rocks.push(body);
    if (body.billet) billets.push(body);
  }
  const mawMouth = readIronMawMouth(state, {});
  const lineMark = state?.masslineAcquisition?.selected;
  const throwRead = state?.massline2?.throw;
  const throwPoint = throwRead?.releaseTarget?.kind === 'point' ? throwRead.releaseTarget.pos : null;
  let mawMouthView = null;
  if (mawMouth) {
    const exposure = IRON_MAW.score.beats.find((beat) => beat.id === mawMouth.fight?.recovery?.beatId)?.expose;
    const elapsedTicks = Math.max(0, (mawMouth.fight?.clock ?? 0) - (mawMouth.fight?.recovery?.startedAt ?? 0));
    mawMouthView = {
      x: mawMouth.x, z: mawMouth.z, radius: mawMouth.radius, bossId: mawMouth.boss?.id ?? null,
      remainingS: exposure ? Math.max(0, (exposure.durationTicks - elapsedTicks) / 60) : null,
    };
  }
  return {
    tick: state?.tick || 0,
    simTime: state?.simTime || 0,
    player,
    bodies,
    hostiles,
    projectiles,
    rocks,
    billets,
    run: state?.run ? {
      kind: state.run.kind,
      ruleset: state.run.ruleset,
      phase: state.run.phase,
      wave: state.run.wave,
      credits: state.run.credits,
    } : null,
    nav: state?.nav?.waypoint?.pos && Number.isFinite(state.nav.waypoint.pos.x) ? {
      x: state.nav.waypoint.pos.x,
      z: state.nav.waypoint.pos.z,
      label: state.nav.waypoint.label || null,
      targetEntityId: state.nav.waypoint.targetEntityId ?? null,
    } : null,
    hud: {
      targetId: state?.player?.targetId ?? null,
      tetherActive: !!(state?.player?.tether?.active || state?.player?.remoteMassline?.active),
      tetherTargetId: (state?.player?.tether?.active ? state.player.tether : state?.player?.remoteMassline?.active ? state.player.remoteMassline : null)?.targetId ?? null,
      lineMark: lineMark ? { targetId: lineMark.targetId, status: lineMark.status } : null,
      throwWindowOpen: throwRead?.solution?.windowOpen === true,
      throwAimTargetId: throwRead?.aimTargetId ?? null,
      throwAimPoint: throwPoint ? { x: throwPoint.x, z: throwPoint.z } : null,
      throwImpactTime: throwRead?.solution?.impactTime ?? null,
      mawMouth: mawMouthView,
      docked: !!state?.ui?.docked,
      mode: state?.mode,
    },
  };
}

function nearest(list, from, filter = null) {
  let best = null;
  let bestD = Infinity;
  for (const e of list || []) {
    if (filter && !filter(e)) continue;
    const d = dist(e.pos, from);
    if (d < bestD) { bestD = d; best = e; }
  }
  return best ? { entity: best, distance: bestD } : null;
}

function incomingThreat(player, projectiles) {
  let best = null;
  let bestScore = Infinity;
  for (const shot of projectiles || []) {
    if (shot.ownerId === player.id) continue;
    const rx = player.pos.x - shot.pos.x;
    const rz = player.pos.z - shot.pos.z;
    const vx = (shot.vel.x || 0) - (player.vel.x || 0);
    const vz = (shot.vel.z || 0) - (player.vel.z || 0);
    const vv = vx * vx + vz * vz;
    if (vv <= 1) continue;
    const t = clamp(-(rx * vx + rz * vz) / vv, 0, 2.2);
    if (t <= 0 || t > 2.2) continue;
    const miss = Math.hypot(rx + vx * t, rz + vz * t);
    const dangerRadius = (player.radius || 12) + 30;
    if (miss < dangerRadius) {
      const score = t * 100 + miss;
      if (score < bestScore) {
        bestScore = score;
        best = { projectile: shot, timeToClosest: t, missDistance: miss };
      }
    }
  }
  return best;
}

function leadPoint(player, target, projectileSpeed = 560) {
  const dx = target.pos.x - player.pos.x;
  const dz = target.pos.z - player.pos.z;
  const distance = Math.hypot(dx, dz);
  const tof = distance / projectileSpeed;
  return {
    x: target.pos.x + (target.vel.x || 0) * tof,
    z: target.pos.z + (target.vel.z || 0) * tof,
    distance,
  };
}

function entityName(e) {
  if (!e) return 'nothing';
  const type = e.type || 'body';
  return `${type} ${e.id}`;
}

function looksCapitalTarget(e) {
  if (!e) return false;
  const label = String(e.label || '').toLowerCase();
  return label.includes('iron maw') || label.includes('leviathan')
    || (Number.isFinite(e.radius) && e.radius >= 28)
    || (Number.isFinite(e.hullMax) && e.hullMax >= 600);
}

function visibleBody(snapshot, id) {
  if (id == null) return null;
  return snapshot.rocks.find((e) => e.id === id)
    || snapshot.hostiles.find((e) => e.id === id)
    || snapshot.bodies.find((e) => e.id === id)
    || null;
}

function throwableRock(snapshot, player) {
  let best = null;
  let bestScore = -Infinity;
  for (const rock of snapshot.rocks || []) {
    if (!rock?.pos) continue;
    const d = dist(rock.pos, player.pos);
    if (d > LATCH_REACH_WU) continue;
    const typeBias = rock.type === 'wreck' ? 180 : rock.type === 'payload' ? 150 : rock.type === 'asteroid' ? 80 : -60;
    const sizeBias = (Number.isFinite(rock.radius) ? rock.radius : 8) * 5;
    const score = typeBias + sizeBias - d;
    if (score > bestScore) { bestScore = score; best = rock; }
  }
  return best;
}

/**
 * The crane's billet is the best thing in the hall to hit a big target with, and it is only worth
 * the Line when there is something to hit: the nearest billet within latch reach, and only while
 * `target` is inside throw reach of the pilot. Otherwise the pilot fights.
 */
function hammerBillet(snapshot, player, target) {
  if (!target?.pos || dist(target.pos, player.pos) - (target.radius || 0) > HAMMER_THROW_REACH_WU) return null;
  const near = nearest(snapshot.billets, player.pos);
  return near && near.distance <= LATCH_REACH_WU ? near.entity : null;
}

function navRock(snapshot, player) {
  if (!snapshot.nav) return null;
  let body = visibleBody(snapshot, snapshot.nav.targetEntityId);
  if (!body?.pos || !ROCK_TYPES.has(body.type)) {
    body = nearest(snapshot.rocks, { x: snapshot.nav.x, z: snapshot.nav.z })?.entity || null;
    if (!body?.pos || dist(body.pos, snapshot.nav) > 90) return null;
  }
  if (!ROCK_TYPES.has(body.type)) return null;
  return dist(body.pos, player.pos) <= 420 ? body : null;
}

export class PilotBot {
  constructor({ persona = 'gunner:ordinary', seed = 1, logEveryS = 1.2 } = {}) {
    this.spec = resolvePersona(persona);
    this.persona = this.spec.persona;
    this.skill = this.spec.skill;
    this.rng = makeBotRng((seed >>> 0) ^ 0xB07);
    this.logEveryS = logEveryS;
    this.targetId = null;
    this.targetSeenTick = -1;
    this.aimNoise = new Map();
    this.nextTargetTick = 0;
    this.nextPowerTick = 0;
    this.nextRopeTick = 0;
    this.nextReversalTick = 0;
    this.orbitSign = 1;
    this.lastLogAt = -Infinity;
    this.lastIntent = null;
    this.powerCycle = 0;
    this.fireUntilTick = -1;
    this.fireHoldoffUntilTick = -1;
    this.stuckSince = null;
    this.lastPos = null;
    this.ropePhase = 'idle';
    this.ropePayloadId = null;
    this.ropePhaseTick = -1;
    this.ropeWindUntilTick = -1;
    this.ropeManualThrowTick = -1;
    this.ropeThrowAim = null;
    this.ropeHammerTargetId = null;
    this.lineKeyPressed = false;
    this.hammerAimId = null;
    this.hammerAimSinceTick = -1;
    this.hammerRestUntilTick = -1;
    this.trainingRopePhase = 'idle';
    this.trainingRopeTick = -1;
    this.trainingRopeReadyTick = 0;
  }

  _noiseFor(id) {
    if (!this.aimNoise.has(id)) {
      this.aimNoise.set(id, (this.rng() * 2 - 1) * this.spec.aimErrorRad);
      if (this.aimNoise.size > 40) this.aimNoise.delete(this.aimNoise.keys().next().value);
    }
    return this.aimNoise.get(id) || 0;
  }

  _chooseTarget(snapshot) {
    const player = snapshot.player;
    if (!player) return null;
    if (snapshot.tick < this.nextTargetTick && this.targetId != null) {
      const existing = snapshot.hostiles.find((e) => e.id === this.targetId);
      if (existing) return existing;
    }
    const woundedBias = this.persona.fireDiscipline;
    let best = null;
    let bestScore = -Infinity;
    for (const h of snapshot.hostiles) {
      const d = dist(h.pos, player.pos);
      const hullFrac = h.hull != null && h.hullMax ? h.hull / Math.max(1, h.hullMax) : 1;
      const closeScore = 1 / Math.max(40, d);
      const finishScore = (1 - hullFrac) * woundedBias * 0.012;
      const speedPenalty = speedOf(h) * 0.0002;
      const capitalBonus = looksCapitalTarget(h) ? 0.02 : 0;
      const score = closeScore + finishScore + capitalBonus - speedPenalty + this.rng() * 0.0001;
      if (score > bestScore) { bestScore = score; best = h; }
    }
    if (best) {
      if (best.id !== this.targetId) this.targetSeenTick = snapshot.tick;
      this.targetId = best.id;
      this.nextTargetTick = snapshot.tick + this.spec.reactionTicks;
    }
    return best;
  }

  _movement(snapshot, target, threat) {
    const p = snapshot.player;
    const persona = this.persona;
    const keys = new Set();
    if (!p) return { keys, moveNote: 'holding still' };
    const now = snapshot.tick;
    if (now >= this.nextReversalTick) {
      this.orbitSign = this.rng() < 0.5 ? -1 : 1;
      this.nextReversalTick = now + 120 + Math.floor(this.rng() * 180);
    }

    let desired;
    let moveNote = 'holding position';
    if (threat && this.rng() < persona.evasion) {
      const shot = threat.projectile;
      const sx = shot.vel.x || 1;
      const sz = shot.vel.z || 0;
      const mag = Math.max(1, Math.hypot(sx, sz));
      const side = ((shot.pos.x - p.pos.x) * sz - (shot.pos.z - p.pos.z) * sx) >= 0 ? 1 : -1;
      desired = {
        x: p.pos.x + (-sz / mag) * side * 240,
        z: p.pos.z + (sx / mag) * side * 240,
      };
      moveNote = `evading incoming ${entityName(shot)}`;
      keys.add('ShiftLeft');
    } else if (target) {
      const dx = target.pos.x - p.pos.x;
      const dz = target.pos.z - p.pos.z;
      const d = Math.max(1, Math.hypot(dx, dz));
      const nx = dx / d;
      const nz = dz / d;
      const preferred = persona.preferredRange;
      const tx = -nz * this.orbitSign;
      const tz = nx * this.orbitSign;
      let radial = 0;
      if (d > preferred + 45) radial = 0.65 + persona.aggression * 0.35;
      else if (d < preferred - 40) radial = -0.72;
      const orbitWeight = persona.strafeUse + 0.35;
      desired = {
        x: p.pos.x + nx * radial * 250 + tx * orbitWeight * 180,
        z: p.pos.z + nz * radial * 250 + tz * orbitWeight * 180,
      };
      moveNote = radial > 0
        ? `closing on ${entityName(target)}`
        : radial < 0
          ? `opening range from ${entityName(target)}`
          : `orbiting ${entityName(target)}`;
      if (persona.boostUse > this.rng() && (radial > 0 || threat)) keys.add('ShiftLeft');
    } else if (snapshot.nav) {
      const d = Math.hypot(snapshot.nav.x - p.pos.x, snapshot.nav.z - p.pos.z);
      if (d > 90) {
        desired = { x: snapshot.nav.x, z: snapshot.nav.z };
        moveNote = `flying toward ${snapshot.nav.label || 'the waypoint'}`;
        if (d > 500 && persona.boostUse > this.rng() * 0.5) keys.add('ShiftLeft');
      } else {
        desired = { x: p.pos.x - (p.vel.x || 0) * 2, z: p.pos.z - (p.vel.z || 0) * 2 };
        moveNote = `arriving at ${snapshot.nav.label || 'the waypoint'}`;
        if (speedOf(p) > 18) keys.add('KeyX');
      }
    } else {
      desired = { x: p.pos.x - (p.vel.x || 0) * 2, z: p.pos.z - (p.vel.z || 0) * 2 };
      moveNote = 'scanning the room for a hostile';
    }

    const desiredAngle = Math.atan2(desired.z - p.pos.z, desired.x - p.pos.x);
    const err = wrapAngle(desiredAngle - (p.heading || 0));
    if (err > 0.16) keys.add('KeyD');
    else if (err < -0.16) keys.add('KeyA');
    if (Math.abs(err) < 1.15) keys.add('KeyW');
    else if (Math.abs(err) > 2.55) keys.add('KeyS');
    const speed = speedOf(p);
    if (!target && speed < 8) keys.add('KeyW');
    if (target && dist(target.pos, p.pos) < 85 && speed > 80 && persona.id !== 'bruiser') keys.add('KeyX');
    return { keys, moveNote, desiredAngle, angleError: err };
  }

  _powerIntent(snapshot, target) {
    const p = this.persona;
    if (!target || snapshot.tick < this.nextPowerTick) return null;
    if (this.rng() > p.powerUse) return null;
    const d = dist(target.pos, snapshot.player.pos);
    const choices = [];
    if (d < 390) choices.push(['Digit2', 'casting SHOVE at', 'shove']);
    if (d < 460) choices.push(['Digit1', 'casting PULL on', 'pull']);
    if (d < 300) choices.push(['Digit3', 'casting PIN beside', 'pin']);
    if (d < 260) choices.push(['Digit4', 'throwing BOMB toward', 'bomb']);
    if (d < 340 && p.id === 'juggernaut') choices.push(['Digit5', 'raising RIG toward', 'rig']);
    if (!choices.length) return null;
    const pick = choices[this.powerCycle++ % choices.length];
    this.nextPowerTick = snapshot.tick + 150 + Math.floor((1 - this.skill.discipline) * 150);
    return { code: pick[0], verb: pick[2], line: `${pick[1]} ${entityName(target)}` };
  }

  _trainingRopeIntent(snapshot) {
    const player = snapshot.player;
    if (!player) return null;
    const rock = navRock(snapshot, player);
    if (!rock) {
      if (!snapshot.hud.tetherActive) this.trainingRopePhase = 'idle';
      return null;
    }
    const attached = snapshot.hud.tetherActive === true && snapshot.hud.tetherTargetId === rock.id;
    const aim = { x: rock.pos.x, z: rock.pos.z };
    if (attached) {
      if (this.trainingRopePhase !== 'reeling' && this.trainingRopePhase !== 'release') {
        this.trainingRopePhase = 'reeling';
        this.trainingRopeTick = snapshot.tick;
      }
      if (this.trainingRopePhase === 'reeling' && snapshot.tick - this.trainingRopeTick < 130) {
        return {
          hold: true,
          aim,
          verb: 'training-reel',
          line: `winching ${entityName(rock)} in`,
        };
      }
      if (this.trainingRopePhase !== 'release') {
        this.trainingRopePhase = 'release';
        this.trainingRopeTick = snapshot.tick;
        return {
          code: 'KeyF',
          verb: 'training-release',
          aim,
          line: `cutting ${entityName(rock)} loose`,
        };
      }
      return {
        hold: false,
        aim,
        verb: 'training-release-wait',
        line: `letting ${entityName(rock)} go`,
      };
    }
    if (this.trainingRopePhase === 'release') {
      this.trainingRopePhase = 'idle';
      this.trainingRopeReadyTick = snapshot.tick + 45;
      return null;
    }
    if (snapshot.tick < this.trainingRopeReadyTick) return null;
    if (this.trainingRopePhase === 'latching' && snapshot.tick - this.trainingRopeTick < 55) {
      return { aim, verb: 'training-latch-wait', line: `latching ${entityName(rock)}` };
    }
    this.trainingRopePhase = 'latching';
    this.trainingRopeTick = snapshot.tick;
    return {
      code: 'KeyF',
      verb: 'training-latch',
      aim,
      line: `latching ${entityName(rock)}`,
    };
  }

  _ropeIntent(snapshot, target) {
    const p = this.persona;
    const player = snapshot.player;
    if (!target || !player) return null;
    const capitalTarget = looksCapitalTarget(target);
    const ironMaw = snapshot.run?.ruleset === 'swarm' && /iron maw/i.test(target.label || '');
    const attached = snapshot.hud.tetherActive === true && snapshot.hud.tetherTargetId != null;

    if (attached) {
      const payload = visibleBody(snapshot, snapshot.hud.tetherTargetId);
      const mouth = snapshot.hud.mawMouth;
      // A billet on the Line is a hammer for the hostile that was in reach when it was roped: swing
      // it and throw it at that hull (a boss's included), never hold it for a mouth.
      const hammer = payload?.billet === true;
      const struck = hammer ? snapshot.hostiles.find((e) => e.id === this.ropeHammerTargetId) || target : target;
      const feedingMaw = !hammer && (ironMaw || (capitalTarget && payload?.detonator === true));
      if (this.ropePhase === 'throwing') {
        if (snapshot.tick - this.ropePhaseTick < 24) {
          // A short Line throw commits on F-up. Keep the chosen aim through the
          // tap; following the payload here would replace the mouth on release.
          const aim = feedingMaw && mouth ? { x: mouth.x, z: mouth.z } : this.ropeThrowAim;
          return {
            hold: false,
            aim,
            verb: 'throw-release-wait',
            line: `letting ${payload ? entityName(payload) : 'the line payload'} fly`,
          };
        }
        this.ropePhase = 'idle';
        this.ropePayloadId = null;
        this.ropeThrowAim = null;
        this.ropeHammerTargetId = null;
        this.nextRopeTick = snapshot.tick + 45;
      }
      if (this.ropePhase !== 'winding' && this.ropePhase !== 'ready') {
        this.ropePhase = 'winding';
        this.ropePayloadId = snapshot.hud.tetherTargetId;
        this.ropePhaseTick = snapshot.tick;
        this.ropeWindUntilTick = snapshot.tick + (capitalTarget ? 150 : 80);
        this.ropeManualThrowTick = snapshot.tick + (capitalTarget ? 270 : 170);
      }
      const payloadName = payload ? entityName(payload) : 'the line payload';
      const payloadDistance = payload?.pos ? dist(payload.pos, player.pos) : Infinity;
      const holdForSwing = !feedingMaw || payloadDistance > 100;
      const aim = feedingMaw && mouth
        ? { x: mouth.x, z: mouth.z }
        : { x: struck.pos.x, z: struck.pos.z };
      // A body swinging on the Line leaves the pilot's hands free: guns and powers stay on the
      // hostiles. A Maw feed and a billet hammer keep the pointer where the load has to go.
      const freeHands = !feedingMaw && !hammer;
      if (feedingMaw && !mouth) {
        return {
          hold: holdForSwing,
          aim,
          verb: 'swing',
          line: `keeping ${payloadName} swinging for the Maw's mouth`,
        };
      }
      if (snapshot.tick < this.ropeWindUntilTick && !(feedingMaw && mouth)) {
        return {
          hold: true,
          aim,
          freeHands,
          verb: 'swing',
          line: `swinging ${payloadName} toward ${entityName(struck)}`,
        };
      }
      this.ropePhase = 'ready';
      const { throwAimPoint, throwImpactTime } = snapshot.hud;
      const mouthReady = mouth?.bossId === target.id && throwAimPoint && dist(throwAimPoint, mouth) <= mouth.radius
        && (mouth.remainingS == null || (Number.isFinite(throwImpactTime) && throwImpactTime < mouth.remainingS));
      const windowOpen = snapshot.hud.throwWindowOpen === true && (ironMaw && !hammer ? mouthReady
        : snapshot.hud.throwAimTargetId == null || snapshot.hud.throwAimTargetId === struck.id);
      // Use the visible cue and allow time for the payload to reach the mouth.
      const manualFallback = !feedingMaw && snapshot.tick >= this.ropeManualThrowTick;
      if (windowOpen || manualFallback) {
        this.ropePhase = 'throwing';
        this.ropePhaseTick = snapshot.tick;
        this.ropeThrowAim = aim;
        return {
          code: 'KeyF',
          verb: 'throw',
          aim,
          line: feedingMaw && mouth
            ? `feeding ${payloadName} to the Maw`
            : windowOpen
              ? `throwing ${payloadName} into ${entityName(struck)}`
              : `releasing ${payloadName} toward ${entityName(struck)}`,
        };
      }
      return {
        hold: feedingMaw && holdForSwing,
        aim,
        freeHands,
        verb: 'wait-throw',
        line: feedingMaw && mouth
          ? 'waiting for the mouth throw window'
          : `waiting for the throw window on ${entityName(struck)}`,
      };
    }

    if (this.ropePhase === 'throwing') {
      this.ropePhase = 'idle';
      this.ropePayloadId = null;
      this.ropeThrowAim = null;
      this.ropeHammerTargetId = null;
      this.nextRopeTick = snapshot.tick + 45;
      return null;
    }
    if (this.ropePhase === 'latching' && snapshot.tick - this.ropePhaseTick < 55) {
      const payload = visibleBody(snapshot, this.ropePayloadId);
      return {
        aim: payload ? { x: payload.pos.x, z: payload.pos.z } : { x: target.pos.x, z: target.pos.z },
        verb: 'latch-wait',
        line: `latching ${payload ? entityName(payload) : 'a throw mass'}`,
      };
    }
    if (snapshot.tick < this.nextRopeTick) return null;
    if (!capitalTarget && p.ropeUse < this.rng()) return null;

    const mark = snapshot.hud.lineMark;
    const marked = capitalTarget && mark?.status === 'ready' ? visibleBody(snapshot, mark.targetId) : null;
    const markedFood = ironMaw && marked && marked.id !== target.id
      && (ROCK_TYPES.has(marked.type) || HOSTILE_TYPES.has(marked.type));
    const capitalAmmo = capitalTarget
      ? (markedFood || marked?.detonator ? marked : liveDetonator(snapshot, player)) : null;
    let hammer = snapshot.tick >= this.hammerRestUntilTick ? hammerBillet(snapshot, player, target) : null;
    if (hammer && capitalTarget && marked?.id !== hammer.id) {
      if (this.hammerAimId !== hammer.id) { this.hammerAimId = hammer.id; this.hammerAimSinceTick = snapshot.tick; }
      if (snapshot.tick - this.hammerAimSinceTick < HAMMER_AIM_TICKS) {
        return { aim: { x: hammer.pos.x, z: hammer.pos.z }, verb: 'aim-latch', line: `aiming the Line at ${entityName(hammer)}` };
      }
      // A billet the Line will not mark in a second is not worth more of the fight: set it aside and
      // rope the boss's own ammunition instead.
      this.hammerAimId = null;
      this.hammerRestUntilTick = snapshot.tick + HAMMER_REST_TICKS;
      hammer = null;
    }
    const ammo = hammer || capitalAmmo || (!capitalTarget || ironMaw ? throwableRock(snapshot, player) : null);
    if (!ammo) return null;
    const aim = { x: ammo.pos.x, z: ammo.pos.z };
    if (capitalTarget && marked?.id !== ammo.id) {
      return { aim, verb: 'aim-latch', line: `aiming the Line at ${entityName(ammo)}` };
    }
    this.hammerAimId = null;
    this.ropePhase = 'latching';
    this.ropePayloadId = ammo.id;
    this.ropeHammerTargetId = hammer ? target.id : null;
    this.ropePhaseTick = snapshot.tick;
    this.nextRopeTick = snapshot.tick + 100;
    return {
      code: 'KeyF',
      verb: 'latch',
      aim,
      line: `latching ${entityName(ammo)} to throw at ${entityName(target)}`,
    };
  }

  decide(snapshot) {
    const player = snapshot.player;
    const emptyKeys = new Set();
    if (!player || snapshot.hud.mode !== 'flight' || snapshot.hud.docked) {
      return { keys: emptyKeys, aim: null, fire: false, log: null, targetId: null, evasive: false };
    }
    const target = this._chooseTarget(snapshot);
    const threat = incomingThreat(player, snapshot.projectiles);
    const movement = this._movement(snapshot, target, threat);
    let aim = null;
    let fire = false;
    let actionLine = movement.moveNote;
    let activeVerb = null;

    const rope = this._ropeIntent(snapshot, target) || this._trainingRopeIntent(snapshot);
    const power = this._powerIntent(snapshot, target);
    if (rope?.hold) movement.keys.add('KeyF');
    if (rope && !(rope.freeHands && power)) {
      actionLine = rope.line;
      activeVerb = rope;
      if (!rope.freeHands) aim = rope.aim;
    } else if (power) {
      actionLine = power.line;
      activeVerb = power;
    }
    // F is a toggle. The input bridge releases and re-presses a one-shot key on its second tick
    // unless the intent still holds it, and that second press would drop what the first one
    // caught (or catch again straight after a release). One decision is one press.
    if (this.lineKeyPressed) movement.keys.add('KeyF');
    this.lineKeyPressed = activeVerb?.code === 'KeyF';

    if (target) {
      if (!aim) {
        const lead = leadPoint(player, target);
        const base = Math.atan2(lead.z - player.pos.z, lead.x - player.pos.x);
        const noisy = base + this._noiseFor(target.id);
        const range = Math.max(120, lead.distance);
        aim = {
          x: player.pos.x + Math.cos(noisy) * range,
          z: player.pos.z + Math.sin(noisy) * range,
        };
      }
      const aimAngle = Math.atan2(aim.z - player.pos.z, aim.x - player.pos.x);
      const targetAngle = Math.atan2(target.pos.z - player.pos.z, target.pos.x - player.pos.x);
      const aimMiss = Math.abs(wrapAngle(aimAngle - targetAngle));
      const tolerance = 0.06 + (1 - this.persona.fireDiscipline) * 0.20 + this.spec.aimErrorRad * 0.45;
      const wantsFire = aimMiss < tolerance;
      if (wantsFire && snapshot.tick >= this.fireHoldoffUntilTick) {
        this.fireUntilTick = Math.max(this.fireUntilTick, snapshot.tick + 5 + Math.floor(this.rng() * 7));
      }
      fire = snapshot.tick <= this.fireUntilTick;
      if (!fire && this.fireUntilTick >= 0 && snapshot.tick > this.fireUntilTick) {
        this.fireHoldoffUntilTick = snapshot.tick + 2 + Math.floor(this.rng() * 4);
        this.fireUntilTick = -1;
      }
      if (!activeVerb && fire) actionLine = `firing at ${entityName(target)}`;
    }

    const evasive = !!threat && movement.moveNote.startsWith('evading');
    const shouldLog = snapshot.simTime - this.lastLogAt >= this.logEveryS
      || (activeVerb && snapshot.simTime - this.lastLogAt >= 0.15);
    let log = null;
    if (shouldLog) {
      this.lastLogAt = snapshot.simTime;
      log = `[bot ${this.spec.id}] ${actionLine}`;
    }
    const out = {
      keys: movement.keys,
      aim,
      fire,
      log,
      targetId: target ? target.id : null,
      evasive,
      verbPress: activeVerb ? activeVerb.code : null,
      verb: activeVerb ? activeVerb.verb : null,
      threat: threat ? {
        projectileId: threat.projectile.id,
        timeToClosest: threat.timeToClosest,
        missDistance: threat.missDistance,
      } : null,
    };
    this.lastIntent = out;
    return out;
  }
}

export function createPilotBot(opts) {
  return new PilotBot(opts);
}
