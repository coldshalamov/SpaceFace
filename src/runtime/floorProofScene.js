// FLOOR-GRAVITY-1 continue #3 — the staged proving scene for the Foundry floor law.
//
// The ordinary autopilot capture cannot show the law: loose bodies are a few pixels at the fight's
// camera, the shot lands after the event, and the pilot's powers cover the moment. This module is
// one lane RPC (`floorProofScene`, reachable only through the debug page's window.SF.laneRpc) that
// builds one quiet Foundry corner and drives the beats a frame can judge:
//
//   build   rocks, crates and small debris on the deck, two parked hulls, two thrower hulls
//   blast   a shove drum over the pile, through the real bomb owner
//   throw   resting rocks released off real combat attachments at throw speed at the hulls
//   shove   one resting rock pushed at a measured speed, so its skid is a number and a frame
//   kill    the real combat kill of the first parked hull (the wreck then falls through the law)
//
// It never runs in ordinary play (nothing calls it), never writes a save, and only works in a live
// Foundry Swarm run with the hall fixed. All positions are fixed offsets (no rng), so a repeated
// capture is the same scene. Measurement only: it spawns bodies the run would not have.

import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { activeFoundryHall } from '../systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../systems/ships.js';
import { getCombatKernel } from '../combat/kernel.js';
import { Masks } from '../core/entity.js';
import { requestActivityPhysicsInterest } from '../world/activityRuntime.js';
import { setSimCoreFlags } from '../core/simCoreFlags.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';

const STAGE_PREFER = Object.freeze({ x: 0, z: 1450 }); // hall-local, the empty patch by the near wall
const STAGE_CLEAR_RADIUS = 260;
// Heavy weight: a boulder a shove only shifts, a crate it tips. The blast's pop belongs to the
// small wreck debris the game actually fields (mass under ~12), so the pile has both.
const ROCK_SCALE = Object.freeze([10, 12, 8, 11]);
const CRATE_SCALE = Object.freeze([6, 7]);
const SHARD_RADIUS = 2.6;
const SHARD_MASS = 3;
const THROW_SPEED = 90;          // a slow live Line release (the hook saw 49-148 WU/s)
const THROW_TARGET_DZ = 90;      // hull 90 WU from the released rock: a near throw, the phantom case
const THROWER_GAP = 100;         // thrower hull stands behind the rock
const PILE_DX = -140;            // the blast pile, clear of the throw line (a blast must not move it)
const THROW_DX = 140;            // the throw line's x offset

function sceneBodySpec(kind, radius, x, z) {
  const mass = kind === 'shard'
    ? SHARD_MASS
    : Math.max(1, Math.round(0.25 * radius * radius * radius));
  const type = kind === 'crate' ? 'payload' : kind === 'shard' ? 'debris' : 'asteroid';
  return {
    type,
    pos: { x, z },
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius, mass,
    hull: 100000, hullMax: 100000, collides: true,
    collisionMask: Masks.SHIP | Masks.STATION | Masks.ASTEROID | Masks.PROJECTILE,
    physicsBody: {
      schemaVersion: 1, radius, mass, inertiaY: 0.4 * mass * radius * radius,
      dynamic: true, ccd: true, material: 'debris', revision: 0,
    },
    data: { proofScene: true, crate: kind === 'crate', shard: kind === 'shard' },
  };
}

function parkedHull(x, z, rot, { moored = false } = {}) {
  const spec = makeShipEntitySpec('ship_mule', {
    team: 2, pos: { x, z }, rot,
    ai: { passive: true, allowPassiveManeuver: false },
  });
  spec.data = { ...(spec.data || {}), proofScene: true, moored: moored === true };
  if (moored) {
    // A parked/moored hulk: a thrown rock must thud into it, not shunt the whole hull out of the
    // shot. The keel is unchanged; only the mass a contact shares with is.
    spec.mass = 12000;
    if (spec.data.derived) spec.data.derived.mass = 12000;
  }
  return spec;
}

/** True when a disc at hall-local (x,z) touches no planned wall, machine or tunnel piece. */
function stageClear(hall, x, z, radius) {
  for (const solid of hall.solids || []) {
    if (!solid || !solid.pos) continue;
    const box = solid.foundryHallBox || {};
    const hx = Number.isFinite(box.hx) ? box.hx : (Number.isFinite(solid.radius) ? solid.radius : 0);
    const hz = Number.isFinite(box.hz) ? box.hz : (Number.isFinite(solid.radius) ? solid.radius : 0);
    if (Math.abs(x - solid.pos.x) <= hx + radius && Math.abs(z - solid.pos.z) <= hz + radius) return false;
  }
  return true;
}

function pickStage(hall) {
  const at = hall.at || { x: 0, z: 0 };
  const ring = [[0, 0], [0, 120], [0, -120], [-160, 0], [160, 0], [0, 240], [0, -240], [-260, 0], [260, 0]];
  for (const [dx, dz] of ring) {
    const localX = STAGE_PREFER.x + dx;
    const localZ = STAGE_PREFER.z + dz;
    if (stageClear(hall, localX, localZ, STAGE_CLEAR_RADIUS)) return { x: at.x + localX, z: at.z + localZ };
  }
  return { x: at.x + STAGE_PREFER.x, z: at.z + STAGE_PREFER.z };
}

function liveFoundryHall(state) {
  const run = state && state.run;
  if (!run || run.kind !== 'survival' || run.phase === 'inactive') return null;
  if (run.arenaId !== FOUNDRY_ARENA_ID || run.ruleset !== SWARM_RULESET) return null;
  return activeFoundryHall(state);
}

function removeProofEntities(state, ids) {
  if (!ids || typeof ids !== 'object') return;
  const flat = [];
  for (const value of Object.values(ids)) {
    if (Array.isArray(value)) flat.push(...value);
    else flat.push(value);
  }
  for (const id of flat) {
    if (id == null) continue;
    const entity = state.entities.get(id);
    if (entity) entity.alive = false;
  }
}

const SCENES = new WeakMap();

/** Build the scene once; returns the ids and the camera the page should frame. */
function buildScene(ctx) {
  const { state, helpers } = ctx;
  const hall = liveFoundryHall(state);
  if (!hall) return { ok: false, reason: 'not-a-live-foundry-run' };
  if (typeof helpers.spawnEntity !== 'function') return { ok: false, reason: 'no-spawn' };
  const previous = SCENES.get(state);
  if (previous) removeProofEntities(state, previous.ids);
  const stage = pickStage(hall);
  const ids = { pile: [], hulls: [], throwers: [], throwRocks: [], bombOwner: null };
  const center = { x: stage.x, z: stage.z };
  const pile = { x: center.x + PILE_DX, z: center.z };
  const lineX = center.x + THROW_DX;
  // Rocks and crates on a quiet patch: the rocks and crates lie where the law puts them (the
  // crates drop a short way so the first second of the capture also shows the fall), and a scatter
  // of the run's own small wreck debris sits by the bomb for the blast to pop.
  const offsets = [[-34, -26], [0, -34], [34, -24], [-40, 18], [6, 20], [40, 24]];
  let rockIndex = 0;
  let crateIndex = 0;
  for (const [dx, dz] of offsets) {
    const crate = rockIndex >= ROCK_SCALE.length;
    const radius = crate ? CRATE_SCALE[crateIndex++ % CRATE_SCALE.length] : ROCK_SCALE[rockIndex++ % ROCK_SCALE.length];
    const spec = sceneBodySpec(crate ? 'crate' : 'rock', radius, pile.x + dx, pile.z + dz);
    // A crate dropped from 36 WU lands in ~0.9 s; rocks are placed at the deck already.
    if (crate) spec.pos.y = (hall.floorTopY ?? -24) + 36;
    const body = helpers.spawnEntity(spec);
    if (body) ids.pile.push(body.id);
  }
  // The run's own small wreck debris sits between the pile and the shove drum, close enough to the
  // bomb to be thrown (the heavy rocks barely shift — a boulder and a crate read as weight).
  for (const [dx, dz] of [[52, -6], [60, 8], [44, 12], [64, -14]]) {
    const body = helpers.spawnEntity(sceneBodySpec('shard', SHARD_RADIUS, pile.x + dx, pile.z + dz));
    if (body) ids.pile.push(body.id);
  }
  // Two throw lanes, both toward a parked moored hull 90-100 WU away:
  //   lane 0 — the unaimed carry arc (the loft the old keel question met): the frame shows it
  //            passing over the hull's roof, where the 200-WU column used to catch it overhead.
  //   lane 1 — an aimed throw at a hull: the arc lands at the hull's own height and hits it.
  // Both use a real combat attachment and the owner's own release path.
  const lanes = [
    { x: lineX, rockZ: center.z, throwerZ: center.z - THROWER_GAP, hullZ: center.z + THROW_TARGET_DZ },
    { x: lineX - 60, rockZ: center.z + 30, throwerZ: center.z - 70, hullZ: center.z + 130 },
  ];
  for (const lane of lanes) {
    const hull = helpers.spawnEntity(parkedHull(lane.x, lane.hullZ, -Math.PI / 2, { moored: true }));
    ids.hulls.push(hull ? hull.id : null);
    const thrower = helpers.spawnEntity(parkedHull(lane.x, lane.throwerZ, Math.PI / 2));
    ids.throwers.push(thrower ? thrower.id : null);
    const rock = helpers.spawnEntity(sceneBodySpec('rock', 10, lane.x, lane.rockZ));
    ids.throwRocks.push(rock ? rock.id : null);
  }
  // A third parked hull drops the shove drum over the pile (the bomb falls just behind it). A pure
  // shove: no damage, so the staged pile is only displaced, never destroyed.
  const bombOwner = helpers.spawnEntity(parkedHull(pile.x + 95, pile.z + 10, 0));
  ids.bombOwner = bombOwner ? bombOwner.id : null;
  // The stage sits away from the fight, so the activity class would put its hulls to sleep at
  // range and never give them a physics body. The scene's own physics interest keeps every proof
  // body admitted for the capture window (the same pre-contact demand the tether uses).
  const player = state.entities.get(state.playerId);
  const sectorId = state.world && state.world.currentSectorId;
  const expiresAt = (Number(state.simTime) || 0) + 240;
  const leases = [];
  if (player && sectorId) {
    for (const id of [...ids.pile, ...ids.hulls, ...ids.throwers, ...ids.throwRocks, ids.bombOwner]) {
      const entity = id == null ? null : state.entities.get(id);
      if (!entity) continue;
      const lease = requestActivityPhysicsInterest(state, player, entity, { expiresAt, sectorId });
      if (lease) leases.push(lease);
    }
  }
  SCENES.set(state, { ids, stage: center, attachmentIds: [null, null], leases });
  return {
    ok: true,
    stage: center,
    ids,
    pile: { x: pile.x, z: pile.z },
    lines: lanes.map((lane) => ({ x: lane.x, z: lane.rockZ, hullZ: lane.hullZ })),
    // One close frame per beat: the pile, the two throw lanes, and a wide establishing frame.
    camera: { focusX: center.x, focusZ: center.z + 20, zoom: 250 },
    pileCamera: { focusX: pile.x, focusZ: pile.z, zoom: 118 },
    // The shove rock skids about 105 WU along -x, away from the pile; this frame holds its run.
    skidCamera: { focusX: pile.x - 78, focusZ: pile.z - 26, zoom: 168 },
    lineCamera: { focusX: lineX, focusZ: center.z + THROW_TARGET_DZ - 6, zoom: 124 },
    laneBCamera: { focusX: lineX - 60, focusZ: center.z + 130 - 10, zoom: 132 },
    throwSpeed: THROW_SPEED,
  };
}

/** Drop the shove drum. The caller detonates it once it has armed (0.5 s). */
function blastPre(ctx) {
  const { state, registry } = ctx;
  const scene = SCENES.get(state);
  if (!scene) return { ok: false, reason: 'no-scene' };
  const owner = state.entities.get(scene.ids.bombOwner);
  const bombs = registry.get('bombs');
  if (!owner || !bombs || typeof bombs.drop !== 'function') return { ok: false, reason: 'no-bomb-owner' };
  const bomb = bombs.drop(owner, 'bomb_concussion', state);
  return bomb ? { ok: true, bombId: bomb.id, armedAt: bomb.data && bomb.data.armedAt } : { ok: false, reason: 'drop-refused' };
}

function blastNow(ctx) {
  const { state, registry } = ctx;
  const scene = SCENES.get(state);
  if (!scene) return { ok: false, reason: 'no-scene' };
  const bombs = registry.get('bombs');
  if (!bombs || typeof bombs.commandDetonate !== 'function') return { ok: false, reason: 'no-bombs' };
  const count = bombs.commandDetonate(scene.ids.bombOwner, state);
  return { ok: count > 0, detonated: count };
}

/** Put a real combat attachment on the throw rock, owned by the thrower hull. */
function throwPrep(ctx, request) {
  const { state, registry } = ctx;
  const scene = SCENES.get(state);
  if (!scene) return { ok: false, reason: 'no-scene' };
  const which = request && request.which === 1 ? 1 : 0;
  const owner = state.entities.get(scene.ids.throwers[which]);
  const target = state.entities.get(scene.ids.throwRocks[which]);
  if (!owner || !target) return { ok: false, reason: 'no-thrower' };
  const kernel = getCombatKernel({ state, registry });
  const attachments = kernel && kernel.attachments;
  if (!attachments || typeof attachments.create !== 'function') return { ok: false, reason: 'no-attachment-service' };
  const made = attachments.create({
    defId: 'tether_standard',
    ownerId: owner.id, targetId: target.id,
    sourceWorld: { x: owner.pos.x, z: owner.pos.z },
    targetWorld: { x: target.pos.x, z: target.pos.z },
  });
  if (!made || made.ok !== true || !made.attachment) return { ok: false, reason: (made && made.reason) || 'attach-refused' };
  scene.attachmentIds[which] = made.attachment.id;
  return { ok: true, which, attachmentId: made.attachment.id };
}

/**
 * Release the rock off the line at a real throw speed, through the real attachment release path
 * (the same loftFloorBodyOnRelease a live Line release uses). The velocity is the swing's own
 * speed, supplied by the staged scene; the loft is the law's.
 *
 * `aimed` chooses the two behaviors the frame has to compare: false is the unaimed carry arc (the
 * one the keel question is about), true is what an aimed throw at the hull now does (the arc
 * lands at the hull's own height).
 */
function throwRelease(ctx, request) {
  const { state, registry } = ctx;
  const scene = SCENES.get(state);
  if (!scene) return { ok: false, reason: 'no-scene' };
  const which = request && request.which === 1 ? 1 : 0;
  const attachmentId = scene.attachmentIds[which];
  if (!attachmentId) return { ok: false, reason: 'no-attachment' };
  const kernel = getCombatKernel({ state, registry });
  const attachments = kernel && kernel.attachments;
  if (!attachments || typeof attachments.cut !== 'function') return { ok: false, reason: 'no-attachment-service' };
  const rock = state.entities.get(scene.ids.throwRocks[which]);
  const hull = state.entities.get(scene.ids.hulls[which]);
  if (!rock || !rock.pos || !hull || !hull.pos) return { ok: false, reason: 'no-ball' };
  const dx = hull.pos.x - rock.pos.x;
  const dz = hull.pos.z - rock.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const aimed = request && request.aimed === true;
  const options = {
    probeReleaseVelocity: { x: (dx / d) * THROW_SPEED, y: 0, z: (dz / d) * THROW_SPEED },
    ...(aimed ? { loftAim: { distance: d, radius: Math.max(0, Number(hull.radius) || 0) } } : {}),
  };
  const cut = attachments.cut(attachmentId, scene.ids.throwers[which], 'probe_throw', options);
  return { ok: cut === true || (cut && cut.ok === true), which, aimed, speed: THROW_SPEED, distance: Math.round(d) };
}

/**
 * Push one resting rock along -x at a measured speed, through the gameplay impulse channel a hit
 * uses. `state` then reports how far it has skidded and whether it has stopped, so the receipt's
 * "a skid reads as heavy steel" item has a number next to its frame.
 */
function shovePile(ctx, request) {
  const { state } = ctx;
  const scene = SCENES.get(state);
  if (!scene) return { ok: false, reason: 'no-scene' };
  const speed = Math.max(10, Math.min(400, Number(request && request.speed) || 100));
  const id = scene.ids.pile[0];
  const rock = id == null ? null : state.entities.get(id);
  if (!rock || !rock.pos) return { ok: false, reason: 'no-rock' };
  const mass = Number(rock.physicsBody && rock.physicsBody.mass) || Number(rock.mass) || 1;
  // Away from the pile (-x), into open deck: a clean skid, not a collision with its neighbour.
  if (!queuePhysicsImpulse(rock, { x: -speed * mass, z: 0 })) return { ok: false, reason: 'impulse-refused' };
  scene.shove = { id: rock.id, x0: rock.pos.x, z0: rock.pos.z, speed, startTick: state.tick };
  return { ok: true, id: rock.id, speed, mass: Math.round(mass) };
}

/** The real kill: the first parked hull dies, its wreck becomes a loose body and falls to the deck. */
function killHull(ctx) {
  const { state } = ctx;
  const scene = SCENES.get(state);
  if (!scene) return { ok: false, reason: 'no-scene' };
  const hull = state.entities.get(scene.ids.hulls[0]);
  if (!hull || hull.alive === false) return { ok: false, reason: 'hull-gone' };
  // The combat system's own kill transition (reward/credit settle there; the wreck is the
  // aftermath owner's successor body on the same tick). The hull's id can be recycled onto a new
  // body, so remember where it died: the wreck is found by that place, not by the id.
  const combatSystem = ctx.registry.get('combat');
  if (!combatSystem || typeof combatSystem.kill !== 'function') return { ok: false, reason: 'no-combat' };
  scene.killAt = { x: hull.pos.x, z: hull.pos.z };
  combatSystem.kill(hull, state.playerId);
  return { ok: hull.alive === false, hullId: hull.id };
}

/** Current heights/attitude of every proof body, for the capture log. */
function sceneState(ctx) {
  const { state } = ctx;
  const scene = SCENES.get(state);
  if (!scene) return { ok: false, reason: 'no-scene' };
  const rows = [];
  for (const id of [...scene.ids.pile, ...scene.ids.throwRocks, ...scene.ids.hulls, ...scene.ids.throwers]) {
    if (id == null) continue;
    const e = state.entities.get(id);
    if (!e) continue;
    rows.push({ id: e.id, type: e.type, alive: e.alive !== false,
      x: Math.round(e.pos.x), y: Math.round((e.pos.y ?? 0) * 10) / 10, z: Math.round(e.pos.z),
      vy: e.vel ? Math.round((e.vel.y ?? 0) * 10) / 10 : 0,
      quat: e.quat ? [+e.quat.x.toFixed(2), +e.quat.y.toFixed(2), +e.quat.z.toFixed(2), +e.quat.w.toFixed(2)] : null });
  }
  // The wreck the kill minted, if any: the nearest wreck to where the hull died (a killed ship's
  // id can be recycled and other fights leave wrecks about, so the place is the identity).
  let wreck = null;
  let wreckNear = Infinity;
  const deathAt = scene.killAt || null;
  if (typeof state.entities.forEach === 'function') {
    const hull = !deathAt && scene.ids.hulls[0] != null ? state.entities.get(scene.ids.hulls[0]) : null;
    const at = deathAt || (hull && hull.pos) || null;
    for (const e of state.entities.values()) {
      if (!e || e.type !== 'wreck' || e.alive === false || !e.pos || !at) continue;
      const near = Math.hypot(e.pos.x - at.x, e.pos.z - at.z);
      if (near < 160 && near < wreckNear) {
        wreckNear = near;
        wreck = { id: e.id, y: Math.round((e.pos.y ?? 0) * 10) / 10, vy: Math.round((e.vel && e.vel.y || 0) * 10) / 10, near: Math.round(near) };
      }
    }
  }
  // The wreck is minted after the kill; the stage's activity interest must cover it too or it
  // stays a sleeping far body instead of a falling one.
  if (wreck && wreck.id !== scene.wreckId) {
    const player = state.entities.get(state.playerId);
    const entity = state.entities.get(wreck.id);
    const sectorId = state.world && state.world.currentSectorId;
    if (player && entity && sectorId) {
      scene.wreckId = wreck.id;
      scene.wreckLease = requestActivityPhysicsInterest(state, player, entity,
        { expiresAt: (Number(state.simTime) || 0) + 240, sectorId }) || null;
    }
  }
  return { ok: true, rows, wreck, stage: scene.stage, shove: shoveReport(state, scene) };
}

/** How far the shoved rock has gone, how fast it still moves, and how long it has been sliding. */
function shoveReport(state, scene) {
  const s = scene.shove;
  if (!s) return null;
  const e = state.entities.get(s.id);
  if (!e || !e.pos) return { id: s.id, speed0: s.speed, gone: true };
  const travelled = Math.hypot(e.pos.x - s.x0, e.pos.z - s.z0);
  const speed = e.vel ? Math.hypot(e.vel.x || 0, e.vel.z || 0) : 0;
  return { id: s.id, speed0: s.speed, travelled: Math.round(travelled * 10) / 10,
    speed: Math.round(speed * 10) / 10, y: Math.round((e.pos.y ?? 0) * 10) / 10,
    elapsedS: Math.round(((state.tick - s.startTick) / 60) * 100) / 100, resting: speed < 0.5 };
}

/**
 * Flip the floor law inside the worker realm, for a capture that booted law-off. It merges into
 * whatever this realm already reads (the global override, else the SF_SIM_CORE env object), so a
 * capture that set other flags for a matched comparison keeps them and only the law moves.
 */
function setLaw(on) {
  let current = {};
  const globalFlags = typeof globalThis !== 'undefined' ? globalThis.__SF_SIM_CORE_FLAGS__ : null;
  if (globalFlags && typeof globalFlags === 'object') {
    current = { ...globalFlags };
  } else {
    const proc = typeof process !== 'undefined' ? process : null;
    const raw = proc && proc.env ? proc.env.SF_SIM_CORE : null;
    if (typeof raw === 'string' && raw.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') current = parsed;
      } catch (_) { /* fall back to the defaults */ }
    }
  }
  setSimCoreFlags({ ...current, floorGravity: on === true });
  return { ok: true, floorGravity: on === true };
}

export function floorProofScene(ctx, request) {
  const action = request && request.action;
  try {
    switch (action) {
      case 'build': return buildScene(ctx);
      case 'lawOn': return setLaw(true);
      case 'lawOff': return setLaw(false);
      case 'blastPre': return blastPre(ctx);
      case 'blast': return blastNow(ctx);
      case 'throwPrep': return throwPrep(ctx, request);
      case 'throw': return throwRelease(ctx, request);
      case 'shove': return shovePile(ctx, request);
      case 'kill': return killHull(ctx);
      case 'state': return sceneState(ctx);
      default: return { ok: false, reason: 'unknown-action' };
    }
  } catch (error) {
    return { ok: false, reason: String((error && error.message) || error) };
  }
}
