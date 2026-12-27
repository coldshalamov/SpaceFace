// The launch totem (data/launchTotems.js): rope the lit post, wind up on it, let go, and bowl through the pack.
//
// Three states, all the pilot's: he is on it (`spin`), he is flying (`shot`), or neither. The rope is the only
// control. Nothing about the spin is saved: a pilot who is on the rope is spinning. Which posts are dark, and
// until when, lives on the run (runLaunchDark in core/runState.js, written by runSession). What the picture
// and the sound need is on state.player.launchTotem while either is going on, and in the launchTotem:* events.

import { runLaunchDark } from '../core/runState.js';
import { Masks } from '../core/entity.js';
import {
  isDynamicPhysicsBodyEntity, queuePhysicsImpulse, queuePhysicsTorqueImpulse, resolvePhysicsBodySpec,
} from '../core/physicsAuthority.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { noteHaulScrap } from '../combat/haulState.js';
import { publishHitstunImpulse, recordImpulseProvenance } from '../combat/impulseKernel.js';
import { getCombatKernel } from '../combat/kernel.js';
import { LAUNCH_TOTEM as TUNE, LAUNCH_TOTEM_ROOMS } from '../data/launchTotems.js';
import { stampPlayerThrow } from './collisionConsequences.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { clamp01Number } from '../core/math.js';

const TURN = Math.PI * 2;
const FLIES = new Set(['ship', 'drone', 'asteroid', 'wreck', 'payload']);
/** A run in one of these has nobody flying it. Between rounds he is, and the posts work. */
const GROUNDED = new Set(['inactive', 'loadout', 'refit', 'victory', 'ended']);
const SKIN = 2;
/** The shot is walked in steps this long, so that it can bend. */
const STRIDE = 12;
/** Radians it may turn in one unit of flight, going round Lagrange's core. */
const BEND = 0.014;
const GUARD_S = 0.2;
const AFTER_SHOT_S = 0.35;
const MITE_EVERY = 3;
/** The sweep hits one ship again only after this long. */
const AGAIN_S = 0.5;
/** Everything goes quiet between his finger and the crack. */
const HUSH_TICKS = 4;
/** Radians a second the turn keys swing the arrow, for a pilot with nothing to point with. */
const SWING = 2.8;
/** A light coming back is heard from this far. */
const EARSHOT = 1400;

const lerp = ([a, b], k) => a + (b - a) * k;
const placeOf = state => activeFoundryHall(state) || activeSwarmSpaceLevel(state);

/** How wound up a pilot is `t` seconds after the catch: up to 1, held, then run down to 0. Pure. */
export function launchCharge(t) {
  return clamp01Number(t / TUNE.chargeS) * clamp01Number(1 - (t - TUNE.holdS) / TUNE.fadeS);
}

/** Everything a shot cannot go through: the room's walls and machines, and the other posts. */
export function launchWalls(state, place, exceptId = null) {
  const walls = [];
  for (const body of state.entityList) {
    if (body.alive === false || body.collides === false || !body.pos || body.id === exceptId
      || body.physicsBody?.dynamic !== false) continue;
    const box = body.data?.foundryHallBox || body.data?.levelSolidBox;
    walls.push(box ? { x: body.pos.x, z: body.pos.z, hx: box.hx, hz: box.hz } : { x: body.pos.x, z: body.pos.z, r: body.radius });
  }
  return { walls, at: place.at, halfX: place.halfX, halfZ: place.halfZ };
}

/** The first wall a disc of radius `r` meets going from (x, z) along (dx, dz), or null. Pure. */
export function castLaunch(room, x, z, dx, dz, reach, r) {
  let best = reach, nx = 0, nz = 0;
  for (const w of room.walls) {
    const ox = x - w.x, oz = z - w.z;
    if (w.r != null) {
      const R = w.r + r, b = ox * dx + oz * dz;
      if (b >= 0) continue;
      const h = b * b - ox * ox - oz * oz + R * R;
      if (h < 0) continue;
      const t = Math.max(0, -b - Math.sqrt(h));
      if (t >= best) continue;
      const hx = ox + dx * t, hz = oz + dz * t, d = Math.hypot(hx, hz) || 1;
      best = t; nx = hx / d; nz = hz / d;
      continue;
    }
    const ex = w.hx + r, ez = w.hz + r;
    const tx = dx ? (-Math.sign(dx) * ex - ox) / dx : Math.abs(ox) < ex ? -Infinity : Infinity;
    const tz = dz ? (-Math.sign(dz) * ez - oz) / dz : Math.abs(oz) < ez ? -Infinity : Infinity;
    const enter = Math.max(tx, tz);
    const leave = Math.min(dx ? (Math.sign(dx) * ex - ox) / dx : Infinity, dz ? (Math.sign(dz) * ez - oz) / dz : Infinity);
    if (enter > leave || leave <= 0 || enter >= best) continue;
    // Already touching it: only its near face stops him, so that he can always leave.
    if (enter < 0 && enter < -r) continue;
    best = Math.max(0, enter);
    nx = tx > tz ? -Math.sign(dx) : 0; nz = tx > tz ? 0 : -Math.sign(dz);
  }
  const edge = (p, d, half) => (d ? (Math.sign(d) * (half - r) - p) / d : Infinity);
  const ex = edge(x - room.at.x, dx, room.halfX), ez = edge(z - room.at.z, dz, room.halfZ);
  if (ex < best) { best = Math.max(0, ex); nx = -Math.sign(dx); nz = 0; }
  if (ez < best) { best = Math.max(0, ez); nx = 0; nz = -Math.sign(dz); }
  return best < reach ? { t: best, nx, nz } : null;
}

/**
 * Take a flight `len` further. `fly` is {x, z, dx, dz, left, bounces, r}. The arrow and the shot are both this
 * walk, so the ship goes where the arrow said. Returns 'bounced' or 'wall' at a wall, whose face is then
 * fly.nx, fly.nz; else null.
 */
export function walkLaunch(room, fly, len, core = null) {
  let go = Math.min(len, fly.left);
  let met = null;
  while (go > 1e-6) {
    const step = Math.min(go, STRIDE);
    if (core) bend(fly, core, step);
    const hit = castLaunch(room, fly.x, fly.z, fly.dx, fly.dz, step + SKIN, fly.r);
    const went = hit ? Math.max(0, hit.t - SKIN) : step;
    fly.x += fly.dx * went; fly.z += fly.dz * went;
    fly.left -= went; go -= went;
    if (!hit) continue;
    fly.nx = hit.nx; fly.nz = hit.nz;
    if (fly.bounces <= 0) { fly.left = 0; return 'wall'; }
    fly.bounces -= 1;
    const into = fly.dx * hit.nx + fly.dz * hit.nz;
    if (into >= 0) { fly.left = 0; return 'wall'; }
    fly.dx -= 2 * into * hit.nx; fly.dz -= 2 * into * hit.nz;
    met = 'bounced';
  }
  return met;
}

/** Turn away from the core by as much as it takes to go past it. */
function bend(fly, core, step) {
  const cx = core.x - fly.x, cz = core.z - fly.z, d = Math.hypot(cx, cz);
  const along = cx * fly.dx + cz * fly.dz;
  if (along <= 0 || d > 460) return;
  const side = fly.dx * cz - fly.dz * cx;
  const need = Math.asin(Math.min(1, core.clear / d)) - Math.abs(Math.atan2(side, along));
  if (need <= 0) return;
  const turn = Math.min(need, step * BEND) * (side >= 0 ? -1 : 1);
  const c = Math.cos(turn), s = Math.sin(turn), { dx, dz } = fly;
  fly.dx = dx * c - dz * s; fly.dz = dx * s + dz * c;
}

/** Where a launch would go from here, as [x, z, x, z, ...] with a point at every bounce and along every bend. */
export function launchPath(room, fly, core = null) {
  const path = [fly.x, fly.z];
  while (fly.left > 1e-6) {
    const { dx, dz } = fly;
    const met = walkLaunch(room, fly, STRIDE * 2, core);
    if (met || fly.dx !== dx || fly.dz !== dz) path.push(fly.x, fly.z);
    if (met === 'wall') return path;
  }
  path.push(fly.x, fly.z);
  return path;
}

/** One post, lit or plain: rooted, ropeable, never a berth. */
export function launchPostSpec(kind, id, pos) {
  const r = TUNE.radius, totem = kind === 'totem';
  return {
    type: 'prop', pos: { x: pos.x, z: pos.z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: r, mass: 4000, hull: 1e6, hullMax: 1e6, collides: true,
    collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID | Masks.PROJECTILE | Masks.DRONE | Masks.PAYLOAD | Masks.WRECK,
    physicsBody: { schemaVersion: 1, radius: r, mass: 4000, inertiaY: 4000 * r * r * 0.5, dynamic: false, ccd: false,
      material: 'station', anchorRecoil: false, revision: 0 },
    data: { launchPost: kind, launchSpot: id, combatProfileId: 'combat_profile_tether_anchor', masslineTetherable: true,
      nonHostile: true, dockable: false, staticObstacle: true, surfaceMaterial: 'station',
      displayName: totem ? 'Launch Totem' : 'Old Post', scanLabel: totem ? 'LAUNCH TOTEM' : 'OLD POST' },
  };
}

export function createLaunchTotemDirector(ctx) {
  const { state, bus } = ctx;
  let posts = [];       // { id, kind, body }
  let place = null, rules = null, unsubs = [];
  let spin = null, shot = null;
  let breaks = [];      // ships hit and on their way, about to come apart
  let guardUntil = 0;
  const emit = (event, payload) => bus?.emit?.(event, payload);
  const live = body => !!body && body.alive !== false && state.entities.get(body.id) === body;
  const pilotOf = () => { const p = state.entities.get(state.playerId); return p && p.alive !== false && p.pos ? p : null; };

  function release() {
    stopAll();
    for (const post of posts) if (live(post.body)) ctx.helpers?.removeEntity?.(post.body.id, { reason: 'launch_totem_release' });
    posts = []; place = rules = null;
  }

  function stopAll() {
    spin = shot = null; breaks = []; guardUntil = 0;
    if (state.player?.launchTotem) state.player.launchTotem = null;
  }

  function onInstalled() {
    const next = placeOf(state), run = state.run;
    if (!next) return;
    if (place && place !== next) release();
    const room = LAUNCH_TOTEM_ROOMS[run.arenaId];
    if (!room || !(run.practice === true || run.wave >= TUNE.fromRound)) return;
    place = next; rules = room;
    state.player.launchTotem ??= null; // the page learns a new field late, so it has this one before it is wanted
    posts = posts.filter(post => live(post.body));
    for (const [kind, spots] of [['totem', room.totems], ['post', room.posts]]) {
      for (const { id, x, z } of spots) {
        if (posts.some(post => post.id === id)) continue;
        const body = ctx.helpers?.spawnEntity?.(launchPostSpec(kind, id, { x: place.at.x + x, z: place.at.z + z }));
        if (body && typeof body === 'object') posts.push({ id, kind, body });
      }
    }
  }

  // ---- what both the spin and the shot do ----

  const coreOf = () => (rules.clearOfCore && place.vortex
    ? { x: place.vortex.x, z: place.vortex.z, clear: rules.clearOfCore } : null);

  function steer(body, vx, vz) {
    const { mass } = resolvePhysicsBodySpec(body);
    queuePhysicsImpulse(body, { x: (vx - (body.vel?.x || 0)) * mass, z: (vz - (body.vel?.z || 0)) * mass }, { tick: state.tick });
  }

  function turn(body, rate) {
    const { inertiaY } = resolvePhysicsBodySpec(body);
    queuePhysicsTorqueImpulse(body, { y: (rate - (body.angVel || 0)) * inertiaY }, { tick: state.tick });
  }

  /** Nothing hurts him while he is on it or in flight. combat.js owns the flag. */
  function guard(forS = GUARD_S) {
    const until = state.simTime + forS;
    if (until - guardUntil < 0.08) return;
    guardUntil = until;
    emit('ship:untouchable', { shipId: state.playerId, until });
  }

  /** Throw one body, as his. */
  function hurl(body, nx, nz, speed) {
    const mass = resolvePhysicsBodySpec(body).mass;
    recordImpulseProvenance(body, { actorId: state.playerId, weaponId: 'massline', tag: 'massline_throw',
      appliedTick: state.tick, magnitude: speed * mass, by: state.playerId, at: state.simTime });
    stampPlayerThrow(state, body);
    steer(body, nx * speed, nz * speed);
    if (body.type !== 'ship' && body.type !== 'drone') return;
    // It takes the helm too, or the hull's own engine would have stopped it inside its own length.
    publishHitstunImpulse(bus, { source: 'bomb', victimId: body.id, attackerId: state.playerId, worldBody: true,
      victimMass: mass, deltaV: speed, dirX: nx, dirZ: nz, hitSide: body.id % 2 ? 1 : -1, tick: state.tick });
  }

  function hurt(body, damage, nx, nz) {
    getCombatKernel(ctx)?.routeDamage?.({
      attackerId: state.playerId, targetId: body.id,
      packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { x: body.pos.x, z: body.pos.z },
        approach: { x: nx, z: nz }, source: { kind: 'launch_totem' } }),
      origin: { kind: 'launch_totem', id: 'launch-totem' },
    });
  }

  /** Hurt on the spot a small ship would die where it stood. It is thrown first, and its wreck flies on. */
  const breakLater = (body, damage, nx, nz) => breaks.push({ body, tick: state.tick + TUNE.breakTicks, nx, nz, damage });

  function* inTheWay(pilot) {
    for (const body of state.entityList) {
      if (!FLIES.has(body.type) || body.id === pilot.id || body.alive === false || !body.pos
        || !isDynamicPhysicsBodyEntity(body)) continue;
      if ((body.type === 'ship' || body.type === 'drone') && !isHostileForAI(state, body, pilot)) continue;
      yield body;
    }
  }

  /** One hull met. They come faster than anyone can count, so the note climbs instead. */
  function thud(body, count) {
    emit('audio:cue', { id: resolvePhysicsBodySpec(body).mass > TUNE.heavy ? 'sfx_throw_impact_heavy' : 'sfx_throw_impact_medium',
      position: { x: body.pos.x, z: body.pos.z }, rate: 0.9 + 0.06 * Math.min(12, count), gain: 0.7, captionOwned: true });
  }

  const mites = (pos, radius, dv, damage) => (state.tick % MITE_EVERY === 0
    && (ctx.helpers?.pack || ctx.helpers?.brood)?.strike?.({ pos, radius, damage, dv, edge: 0.6, cause: 'collision', ownerId: state.playerId })?.hits) || 0;

  // ---- on it ----

  function lit(post) { return runLaunchDark(state.run, post.id, state.simTime, TUNE.darkS) <= 0; }

  function darken(post, forS) {
    emit('run:launchDarkRequested', { id: post.id, until: state.simTime + forS });
    emit('launchTotem:dark', { entityId: post.body.id, until: state.simTime + forS });
    post.out = true;
    if (!shot) emit('audio:cue', { id: 'sfx_launch_totem_out', gain: 0.6 });
  }

  function catchHold(post, pilot) {
    const { x, z } = post.body.pos;
    const rx = pilot.pos.x - x, rz = pilot.pos.z - z, r = Math.hypot(rx, rz) || 1;
    // He goes round the way he was already going.
    const way = rx * (pilot.vel?.z || 0) - rz * (pilot.vel?.x || 0) >= 0 ? 1 : -1;
    shot = null;
    spin = { post, at: state.simTime, r0: r, angle: Math.atan2(rz, rx), way, tooth: 1, sweep: new Map(),
      reel: Math.max(0.1, Math.min(0.4, (r - TUNE.sweep) / 900)), room: null, path: null, aim: null };
    emit('launchTotem:caught', { entityId: post.body.id, x, z });
  }

  /** Where he points, by mouse, stick or thumb. With none of them the arrow stays put and the turn keys swing it. */
  function aimOf(pilot, dt = 0) {
    const input = state.input, aim = input?.aimWorld;
    const dx = (aim?.x ?? NaN) - pilot.pos.x, dz = (aim?.z ?? NaN) - pilot.pos.z, d = Math.hypot(dx, dz);
    if (input?.aimIntentActive !== false) {
      if (d > 6) spin.aim = { x: dx / d, z: dz / d };
    } else if (spin.aim && input.turnIntent && !input.turnIntentFromAim) {
      const a = Math.atan2(spin.aim.z, spin.aim.x) + input.turnIntent * SWING * dt;
      spin.aim = { x: Math.cos(a), z: Math.sin(a) };
    }
    return spin.aim || (spin.aim = atThePack(pilot));
  }

  /** Before anyone has pointed: back at whoever is near, else the way he faces. */
  function atThePack(pilot) {
    let x = 0, z = 0;
    for (const body of inTheWay(pilot)) {
      if (body.type !== 'ship' && body.type !== 'drone') continue;
      const dx = body.pos.x - pilot.pos.x, dz = body.pos.z - pilot.pos.z, d = Math.hypot(dx, dz) || 1;
      if (d < TUNE.distance[1]) { x += dx / d; z += dz / d; }
    }
    const d = Math.hypot(x, z);
    return d > 0.01 ? { x: x / d, z: z / d } : { x: Math.cos(pilot.rot || 0), z: Math.sin(pilot.rot || 0) };
  }

  const flight = (pilot, charge, { x: dx, z: dz }) => ({ x: pilot.pos.x, z: pilot.pos.z, dx, dz,
    left: lerp(TUNE.distance, charge), bounces: rules.bounces, r: pilot.radius || 10 });

  function tickSpin(pilot, dt) {
    const { post } = spin, { x, z } = post.body.pos;
    const t = state.simTime - spin.at, charge = launchCharge(t);
    if (t >= TUNE.holdS + TUNE.fadeS) {
      // Held to the end. It never fires by itself: the light goes, and he is on a rope to a post.
      spin = null; state.player.launchTotem = null;
      darken(post, TUNE.darkS);
      emit('launchTotem:spent', { entityId: post.body.id, x, z });
      return;
    }
    if (t < TUNE.holdS) guard();
    noteHaulScrap(state, post.body, pilot); // the axle is down in the floor
    const turns = lerp(TUNE.turns, charge * charge);
    spin.angle += spin.way * turns * TURN * dt;
    spin.tooth += turns * dt * 3;
    if (spin.tooth >= 1) {
      spin.tooth %= 1;
      emit('audio:cue', { id: 'sfx_launch_totem_tooth', captionOwned: true, rate: 0.6 + 1.5 * charge, gain: 0.24 + 0.3 * charge });
    }
    const near = Math.min(spin.r0, TUNE.sweep);
    const k = clamp01Number((t - spin.reel) / (TUNE.chargeS - spin.reel));
    const r = t < spin.reel ? spin.r0 + (near - spin.r0) * (t / spin.reel) : near * (1 - k * k);
    const wx = x + Math.cos(spin.angle) * r - pilot.pos.x, wz = z + Math.sin(spin.angle) * r - pilot.pos.z;
    const want = Math.min(1, 1400 * dt / (Math.hypot(wx, wz) || 1)) / dt;
    steer(pilot, wx * want, wz * want);
    turn(pilot, spin.way * turns * TURN);
    if (t >= spin.reel && t < TUNE.holdS) sweep(pilot, x, z, charge);
    const aim = aimOf(pilot, dt);
    if (!spin.path || state.tick % 3 === 0) {
      if (!spin.room || state.tick % 30 === 0) spin.room = launchWalls(state, place, post.body.id);
      spin.path = launchPath(spin.room, flight(pilot, charge, aim), coreOf());
    }
    state.player.launchTotem = { phase: 'spin', id: post.body.id, x, z, charge, angle: spin.angle, way: spin.way,
      turns, dx: aim.x, dz: aim.z, path: spin.path };
  }

  function sweep(pilot, x, z, charge) {
    const speed = lerp(TUNE.fling, charge);
    for (const body of inTheWay(pilot)) {
      const dx = body.pos.x - x, dz = body.pos.z - z, d = Math.hypot(dx, dz) || 1;
      if (d > TUNE.sweep + body.radius || state.simTime < (spin.sweep.get(body.id) ?? -1)) continue;
      spin.sweep.set(body.id, state.simTime + AGAIN_S);
      const mass = resolvePhysicsBodySpec(body).mass, heavy = Math.min(1, (TUNE.heavy / mass) ** 0.5);
      // Out, and round with the spin.
      const nx = dx / d * 0.85 - dz / d * spin.way * 0.53, nz = dz / d * 0.85 + dx / d * spin.way * 0.53;
      hurl(body, nx, nz, speed * heavy);
      breakLater(body, TUNE.flingDamage, nx, nz);
      thud(body, 0);
      emit('launchTotem:swept', { id: body.id, x: body.pos.x, z: body.pos.z });
    }
    mites({ x, z }, TUNE.sweep + 8, speed * 0.7, 12);
  }

  // ---- let go ----

  function fire(pilot) {
    const { post } = spin, t = state.simTime - spin.at, charge = launchCharge(t);
    const dir = aimOf(pilot);
    shot = { post, charge, speed: lerp(TUNE.speed, charge), fly: flight(pilot, charge, dir), room: launchWalls(state, place, post.body.id),
      from: { ...pilot.pos }, done: new Set(), hulls: 0, mites: 0, hush: HUSH_TICKS };
    spin = null;
    darken(post, t < TUNE.tapS ? TUNE.tapDarkS : TUNE.darkS);
    emit('launchTotem:fired', { entityId: post.body.id, x: pilot.pos.x, z: pilot.pos.z, dx: dir.x, dz: dir.z, charge,
      tap: t < TUNE.tapS });
  }

  function tickShot(pilot, dt) {
    const { fly } = shot;
    if (shot.hush > 0 && --shot.hush === 0) {
      emit('audio:cue', { id: 'sfx_launch_totem_crack', gain: 0.55 + 0.45 * shot.charge, duck: true });
    }
    guard();
    noteHaulScrap(state, shot.post.body, pilot);
    // Where he is is what counts. A nudge moves the line, and never through a wall.
    fly.x = pilot.pos.x; fly.z = pilot.pos.z;
    const easing = clamp01Number(fly.left / TUNE.easeOver);
    const speed = TUNE.exitSpeed + (shot.speed - TUNE.exitSpeed) * easing;
    const off = Math.atan2(fly.dz, fly.dx) - (pilot.rot || 0);
    turn(pilot, Math.atan2(Math.sin(off), Math.cos(off)) / 0.08); // nose first
    bowl(pilot, speed, dt);
    if (!shot) return;
    if (state.tick % 15 === 0) shot.room = launchWalls(state, place, shot.post.body.id);
    const met = walkLaunch(shot.room, fly, speed * dt, coreOf());
    if (met) { // he never touches the wall himself, so the ring, the sparks and the scrape are asked for
      emit('combat:wallBank', { entityId: pilot.id, surfaceId: null, pos: { x: fly.x - fly.nx * fly.r, z: fly.z - fly.nz * fly.r },
        normal: { x: fly.nx, z: fly.nz }, speed, bounceSpeed: met === 'wall' ? 0 : speed,
        mass: resolvePhysicsBodySpec(pilot).mass, tick: state.tick });
    }
    if (met === 'wall' || fly.left <= 0) { land(pilot, met === 'wall' ? 'wall' : 'spent'); return; }
    steer(pilot, (fly.x - pilot.pos.x) / dt, (fly.z - pilot.pos.z) / dt);
    if (met === 'bounced') shot.speed *= 0.9;
    state.player.launchTotem = { phase: 'shot', id: shot.post.body.id, x: shot.from.x, z: shot.from.z, charge: shot.charge,
      dx: fly.dx, dz: fly.dz, speed, path: null };
  }

  function land(pilot, how) {
    const { fly } = shot;
    const on = how === 'spent' ? TUNE.exitSpeed : 0;
    steer(pilot, fly.dx * on, fly.dz * on);
    guard(AFTER_SHOT_S);
    emit('launchTotem:landed', { how, x: fly.x, z: fly.z, hulls: shot.hulls, mites: shot.mites, charge: shot.charge });
    shot = null; state.player.launchTotem = null;
  }

  /** Everything in the lane ahead goes on with him, off to the side it was on. */
  function bowl(pilot, speed, dt) {
    const { fly } = shot, half = TUNE.lane;
    for (const body of inTheWay(pilot)) {
      if (shot.done.has(body.id)) continue;
      const rx = body.pos.x - pilot.pos.x, rz = body.pos.z - pilot.pos.z;
      const along = rx * fly.dx + rz * fly.dz, side = fly.dx * rz - fly.dz * rx;
      if (Math.abs(side) > half + body.radius || along < -body.radius - half || along > speed * dt * 1.5 + half + body.radius) continue;
      shot.done.add(body.id);
      const mass = resolvePhysicsBodySpec(body).mass, out = side / (half + body.radius);
      const turn = Math.sign(out || (body.id % 2 ? 1 : -1)) * (0.16 + 0.7 * Math.abs(out));
      const nx = fly.dx * Math.cos(turn) - fly.dz * Math.sin(turn), nz = fly.dz * Math.cos(turn) + fly.dx * Math.sin(turn);
      const boss = body.data?.boss != null;
      noteHaulScrap(state, pilot, body);
      hurl(body, nx, nz, speed * (boss ? 0.15 : Math.min(0.95, 0.95 * (TUNE.heavy / mass) ** 0.6)));
      breakLater(body, TUNE.shotDamage * (0.5 + 0.5 * shot.charge), nx, nz);
      if (body.type === 'ship' || body.type === 'drone') { shot.hulls += 1; thud(body, shot.hulls); }
      emit('launchTotem:struck', { id: body.id, x: body.pos.x, z: body.pos.z, nx, nz, heavy: mass > TUNE.heavy, count: shot.hulls });
      if (boss) { land(pilot, 'boss'); return; }
      if (mass > TUNE.heavy) shot.speed = Math.max(TUNE.exitSpeed, shot.speed * 2 / 3);
    }
    shot.mites += mites({ x: pilot.pos.x + fly.dx * 14, z: pilot.pos.z + fly.dz * 14 }, half + 14, speed * 0.8, 40);
  }

  return {
    init() {
      unsubs = [bus.on('survivalArena:installed', onInstalled), bus.on('save:loaded', stopAll), bus.on('player:death', stopAll)];
    },

    update(dt) {
      if (!posts.length) return;
      if (placeOf(state) !== place) { release(); return; }
      for (let i = breaks.length - 1; i >= 0; i--) {
        const { body, tick, nx, nz, damage } = breaks[i];
        if (state.tick < tick) continue;
        breaks.splice(i, 1);
        if (live(body)) hurt(body, damage, nx, nz);
      }
      const pilot = pilotOf();
      for (const post of posts) {
        if (!post.out || !lit(post)) continue;
        post.out = false;
        const d = pilot ? Math.hypot(pilot.pos.x - post.body.pos.x, pilot.pos.z - post.body.pos.z) : EARSHOT;
        if (d < EARSHOT) emit('audio:cue', { id: 'sfx_launch_totem_lit', gain: 0.5 * (1 - d / EARSHOT) });
      }
      if (!pilot || state.mode !== 'flight' || GROUNDED.has(state.run?.phase)) { if (spin || shot) stopAll(); return; }
      const rope = state.player.tether;
      const held = rope?.active === true ? posts.find(post => post.kind === 'totem' && post.body.id === rope.targetId) : null;
      if (spin && spin.post !== held) fire(pilot);
      else if (held && !spin && lit(held) && live(held.body)) catchHold(held, pilot);
      if (spin) tickSpin(pilot, dt);
      else if (shot) tickShot(pilot, dt);
    },

    destroy() {
      for (const off of unsubs) if (typeof off === 'function') off();
      unsubs = [];
      release();
    },
  };
}
