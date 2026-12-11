// fh2-u-plate-orbit: kill plates orbit your ship as a shield you can throw.
//
// Every plate here comes from its real producer (hull-fracture seam pieces off destroyed
// ships, a torn boss armor plate), every gather/release is driven by the real telekinesis
// RMB edges, and the orbit impulse is applied the way the physics owner applies queued
// impulses (impulse / mass, then integrate). The bullet beat emits the same
// `projectile:hit` event the physics owner emits in game, with the target chosen by the
// projectile's actual overlap along its flight, into the real combat hit consumer.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { core } from '../src/core/coreSystem.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { combat } from '../src/systems/combat.js';
import { weapons } from '../src/systems/weapons.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { resetPendingSlams, spawnFracturePieces } from '../src/systems/hullFracture.js';
import { accumulateBossPlateTear, initBossArmorPlates } from '../src/combat/bossArmorPlates.js';
import { readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import {
  TELEKINESIS_ORBIT_RADIUS_WU,
  telekinesisOrbitAngularSpeed,
  telekinesisPlateBody,
} from '../src/data/telekinesis.js';

const DT = 1 / 60;
const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });
const L = (pressed, x, z) => ({ kind: 'left', pressed, x, z });
const DIST = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function boot(seed = 17) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.tick = 1;
  state.simTime = 1;
  state.world.currentSectorId = 'sector-test';
  state.run = { ...state.run, ruleset: SWARM_RULESET };
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: { get: () => null } };
  core.init(ctx);
  const combatHost = Object.create(combat);
  combatHost.init(ctx);
  const weaponsHost = Object.create(weapons);
  weaponsHost.init(ctx);
  const registry = { get: (id) => (id === 'combat' ? combatHost : null) };
  const tk = Object.create(telekinesis);
  tk.init({ state, bus, helpers, registry, timeEffects: createTimeEffects(state) });
  const consequences = Object.create(collisionConsequences);
  consequences.init({ state, bus, helpers, registry });
  if (!state.spatialHash) state.spatialHash = new SpatialHash(32);
  state.input = { telekinesisEdges: [], aimWorld: { x: 0, z: 0 }, selectEdges: [] };

  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 10, mass: 100, hull: 500, hullMax: 500, collides: true, team: 0, data: {},
  });
  player.isPlayer = true;
  state.playerId = player.id;

  const reseat = () => {
    state.spatialHash.rebuild(state.entityList);
    primeCoreRows(state);
  };
  reseat();

  // The physics owner's half of a tick, headless: drain each body's queued impulses onto
  // its velocity (impulse / mass), then integrate positions.
  const applyPhysics = () => {
    for (const e of state.entityList) {
      const cmd = consumePhysicsCommand(e);
      if (cmd?.impulses?.length) {
        const mass = Number(e.physicsBody?.mass) || Number(e.mass) || 1;
        for (const imp of cmd.impulses) {
          if (!e.vel) e.vel = { x: 0, z: 0 };
          e.vel.x += (Number(imp.x) || 0) / mass;
          e.vel.z += (Number(imp.z) || 0) / mass;
        }
      }
    }
    for (const e of state.entityList) {
      if (!e.pos || !e.vel || e.alive === false) continue;
      if (e.type === 'station' || e.type === 'gate' || e.type === 'planet') continue;
      e.pos.x += e.vel.x * DT;
      e.pos.z += e.vel.z * DT;
    }
  };

  const step = (...edges) => {
    state.input.telekinesisEdges = edges;
    state.tick++;
    state.simTime += DT;
    tk.update(DT, state);
    combatHost.kernel?.prePhysics?.(DT);
    applyPhysics();
  };
  const ticks = (n) => { for (let i = 0; i < n; i++) step(); };
  const tkState = () => state.player.telekinesis;
  const orbitOf = (id) => (tkState().orbit || []).find((entry) => entry.id === id);

  return {
    state, bus, helpers, player, tk, combatHost, consequences, step, ticks, reseat, orbitOf, tkState,
    cleanup() {
      try { consequences.destroy(); } catch (_) { /* already down */ }
      try { tk.destroy?.(); } catch (_) { /* already down */ }
      try { weaponsHost.destroy?.(); } catch (_) { /* already down */ }
      try { combatHost.destroy?.(); } catch (_) { /* already down */ }
      bus.clear();
      resetPendingSlams();
    },
  };
}

function destroyShipIntoSeamPiece(h, x, z, mass = 32, radius = 14) {
  const victim = h.helpers.spawnEntity({
    type: 'ship', team: 1, pos: { x, z }, vel: { x: 0, z: 0 }, angVel: 0,
    radius, mass, hull: 0, hullMax: 100, collides: true, data: {},
  });
  const made = spawnFracturePieces({ state: h.state, helpers: h.helpers, bus: h.bus }, {
    victimId: victim.id, pos: { ...victim.pos }, vel: { x: 0, z: 0 }, angVel: 0,
    mass, radius, closingSpeed: 80, originKind: 'weapon',
  });
  assert.ok(made?.pieces?.length === 2, 'a destroyed ship sheds its two seam pieces');
  return made.pieces;
}

test('plates from destroyed ships gather to six, circle the ship, and the seventh stays loose', (t) => {
  resetPendingSlams();
  const h = boot();
  t.after(() => h.cleanup());
  const seams = [];
  const remainders = [];
  for (let i = 0; i < 7; i++) {
    const pieces = destroyShipIntoSeamPiece(h, 180 + i * 55, i % 2 ? 45 : -45);
    for (const piece of pieces) {
      if (piece.data.fracturePiece === 'seam') seams.push(piece);
      else remainders.push(piece);
    }
  }
  assert.equal(seams.length, 7);
  for (const seam of seams) assert.ok(telekinesisPlateBody(seam, h.player.id), 'seam piece is a plate');
  for (const rest of remainders) assert.equal(telekinesisPlateBody(rest, h.player.id), false, 'the remainder is not a plate');
  h.reseat();

  // The real gather: one RMB box around the wreckage, then cancel out of the cast.
  h.step(R(true, 140, -110));
  h.step(R(false, 560, 110));
  h.step({ kind: 'cancel', pressed: true, x: 0, z: 0 });
  const held = () => h.tkState().orbit.map((entry) => entry.id);
  const captured = seams.filter((seam) => held().includes(seam.id));
  assert.equal(h.tkState().orbit.length, 6, 'the orbit holds the brief\'s six plates');
  assert.equal(captured.length, 6, 'exactly six of the seven seam plates are held');
  assert.ok(remainders.every((rest) => !held().includes(rest.id)), 'no remainder is orbiting');

  const anglesAtCapture = new Map(h.tkState().orbit.map((entry) => [entry.id, entry.angle]));
  h.ticks(360);
  assert.equal(h.tkState().orbit.length, 6, 'the hold persists outside a cast');
  for (const seam of captured) {
    const entry = h.orbitOf(seam.id);
    assert.ok(entry, 'held plate survives the orbit ticks');
    const radius = DIST(seam.pos, h.player.pos);
    assert.ok(Math.abs(radius - TELEKINESIS_ORBIT_RADIUS_WU) < 30,
      `plate settles near the orbit radius (got ${radius.toFixed(1)})`);
    assert.ok(entry.angle - anglesAtCapture.get(seam.id) > 4,
      'the light plate circles several radians in six seconds');
  }
});

test('a torn boss plate blocks a real enemy shot, then throws with player credit', (t) => {
  resetPendingSlams();
  const h = boot();
  t.after(() => h.cleanup());
  const killed = [];
  h.bus.on('entity:killed', (p) => killed.push(p));

  // Real plate drop: rope-tear a boss armor plate off with the production tear law.
  const boss = h.helpers.spawnEntity({
    type: 'ship', team: 1, pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 34, mass: 400, hull: 900, hullMax: 900, collides: true,
    data: { isCapitalBoss: true, capitalBossId: 'capital_boss_hulk' },
  });
  initBossArmorPlates(boss);
  h.state.combat.attachments ??= {};
  h.state.combat.attachments.byId ??= {};
  h.state.combat.attachments.byId.att1 = { ownerId: h.player.id, targetId: boss.id };
  const torn = accumulateBossPlateTear(h.state, boss, DT, { burst: 999 });
  assert.ok(torn?.detached, 'the prow plate tears free');
  const plate = h.helpers.spawnEntity(torn.spawnSpec);
  assert.ok(telekinesisPlateBody(plate, h.player.id), 'the torn boss plate is a plate');
  const plateHullAtSpawn = plate.hull;
  h.reseat();

  // Gather with the real box gesture (around wherever the tear dropped it), leave the cast
  // by cancel, and let it circle in.
  h.step(R(true, torn.spawnSpec.pos.x - 45, torn.spawnSpec.pos.z - 45));
  h.step(R(false, torn.spawnSpec.pos.x + 45, torn.spawnSpec.pos.z + 45));
  h.step({ kind: 'cancel', pressed: true, x: 0, z: 0 });
  assert.equal(h.tkState().orbit.length, 1, 'the boss plate is held');
  const entry = h.orbitOf(plate.id);
  assert.ok(entry);
  const heavyOmega = telekinesisOrbitAngularSpeed(plate);
  assert.ok(heavyOmega < telekinesisOrbitAngularSpeed({ mass: 8 }), 'the heavy plate orbits slower');
  const angle0 = entry.angle;
  h.ticks(240);
  assert.ok(Math.abs(DIST(plate.pos, h.player.pos) - TELEKINESIS_ORBIT_RADIUS_WU) < 30,
    'the heavy plate settles on the orbit ring');
  const advanced = h.orbitOf(plate.id).angle - angle0;
  assert.ok(advanced > 0.5 && advanced < 2.2, `heavy plate circles slowly (${advanced.toFixed(2)} rad in 4 s)`);

  // A real enemy bullet on the radial line into the ship meets the plate first: step the
  // projectile along its velocity and let the ordinary overlap pick the target, then emit
  // the projectile:hit event the physics owner emits, into the real combat consumer.
  const enemy = h.helpers.spawnEntity({
    type: 'ship', team: 1, pos: { x: 500, z: 320 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 12, mass: 16, hull: 60, hullMax: 60, collides: true, data: {},
  });
  const playerHullBefore = h.player.hull;
  {
    const toPlayer = { x: h.player.pos.x - plate.pos.x, z: h.player.pos.z - plate.pos.z };
    const len = Math.hypot(toPlayer.x, toPlayer.z) || 1;
    const radial = { x: toPlayer.x / len, z: toPlayer.z / len };
    const bullet = h.helpers.spawnEntity({
      type: 'projectile', team: 1, ownerId: enemy.id, collides: true,
      pos: { x: plate.pos.x - radial.x * 70, z: plate.pos.z - radial.z * 70 },
      vel: { x: radial.x * 600, z: radial.z * 600 },
      radius: 2, mass: 1, hull: 1, hullMax: 1, data: {},
    });
    h.reseat();
    let struck = null;
    for (let i = 0; i < 40 && !struck; i++) {
      h.step();
      if (DIST(bullet.pos, plate.pos) < plate.radius + bullet.radius) struck = 'plate';
      else if (DIST(bullet.pos, h.player.pos) < (h.player.radius || 10) + bullet.radius) struck = 'player';
    }
    assert.equal(struck, 'plate', 'the bullet meets the orbiting plate before the ship');
    h.bus.emit('projectile:hit', {
      projectileId: bullet.id, targetId: plate.id, ownerId: enemy.id,
      damage: 12, damageType: 'kinetic', weaponId: 'wpn_pulse_laser_s',
      pos: { ...plate.pos },
    });
    // The ordinary outcome today: the shot dies on the plate body and the player hull is
    // untouched. The damage router's allowlist holds hull damage for ship/station/drone/
    // mine/payload types, so a wreck/debris plate's own hull does not drop to gunfire —
    // plates break to contacts, mining and their lifetimes, exactly like every other
    // loose body. (Making plates shed hull to bullets would be a new damage rule in
    // damage.js, outside this job's files; flagged in the receipt.)
    assert.equal(h.player.hull, playerHullBefore, 'the player hull is untouched behind the plate');
    assert.equal(plate.hull, plateHullAtSpawn, 'gunfire does not shed plate hull under the current damage allowlist');
    assert.ok(h.orbitOf(plate.id), 'the plate stays in the hold after blocking the shot');
  }

  // Release: a right-mouse tap on the enemy throws every held plate at it, credited.
  h.step(R(true, enemy.pos.x, enemy.pos.z));
  h.step(R(false, enemy.pos.x, enemy.pos.z));
  assert.equal(h.tkState().orbit.length, 0, 'the release empties the orbit');
  const speed = Math.hypot(plate.vel.x, plate.vel.z);
  assert.ok(speed > 100, `the plate leaves at throw speed (${speed.toFixed(0)} wu/s)`);
  const provenance = readRecentImpulseProvenance(plate, h.state.tick);
  assert.ok(provenance, 'the throw stamps its impulse provenance on the plate');
  assert.equal(provenance.actorId, h.player.id, 'the throw is credited to the pilot');
  assert.equal(provenance.tag, 'telekinesis');

  // The ordinary impact path: the thrown plate meets the enemy and the contact law pays
  // out with the pilot's stamp, exactly as a boxed throw's carry does.
  const enemyHullBefore = enemy.hull;
  h.consequences._resolveContact(plate, enemy, {
    pos: { x: enemy.pos.x, z: enemy.pos.z }, normal: { x: -1, z: 0 },
    preSolveClosingSpeed: speed, tick: h.state.tick, kind: 'contact',
    aId: plate.id, bId: enemy.id,
  }, Math.round((h.state.tick + 1) * 16.666), h.state.tick, {
    actorId: provenance.actorId, weaponId: null, tag: provenance.tag, appliedTick: provenance.appliedTick,
  }, false);
  assert.ok(enemy.hull < enemyHullBefore || enemy.alive === false,
    'the thrown plate damages the enemy through the ordinary contact law');
  const enemyKill = killed.find((p) => p.id === enemy.id);
  if (enemy.alive === false) {
    assert.ok(enemyKill, 'the lethal plate impact emits the kill receipt');
    assert.equal(enemyKill.killerId, h.player.id, 'the kill is credited to the pilot');
  }
});

test('death releases the hold and a pre-orbit save shape migrates to an empty hold', (t) => {
  resetPendingSlams();
  const h = boot();
  t.after(() => h.cleanup());
  const [seam] = destroyShipIntoSeamPiece(h, 220, 0).filter((p) => p.data.fracturePiece === 'seam');
  h.reseat();
  h.step(R(true, 180, -40));
  h.step(R(false, 260, 40));
  assert.equal(h.tkState().orbit.length, 1, 'the seam plate is held');

  h.bus.emit('player:death', {});
  assert.equal(h.tkState().orbit.length, 0, 'death releases the orbit hold');
  assert.ok(h.state.entities.get(seam.id)?.alive !== false, 'the plate stays in the world as a loose body');

  // An old save's telekinesis record has no orbit list at all: it must read as empty.
  h.state.player.telekinesis = { phase: 'idle', boxes: [] };
  h.step();
  assert.deepEqual(h.tkState().orbit, [], 'the pre-orbit shape gains an empty orbit default');
  assert.equal(h.tkState().phase, 'idle');
});

test('the next cast throw gesture releases plates held from an earlier cast, not the gathering cast', (t) => {
  resetPendingSlams();
  const h = boot();
  t.after(() => h.cleanup());
  const [seam] = destroyShipIntoSeamPiece(h, 220, 0).filter((p) => p.data.fracturePiece === 'seam');
  const rock = h.helpers.spawnEntity({
    type: 'asteroid', team: 0, pos: { x: 240, z: 60 }, vel: { x: 0, z: 0 },
    radius: 12, mass: 12, hull: 100, hullMax: 100, collides: true, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 12, radius: 12, inertiaY: 864, shape: 'ball', material: 'rock' },
  });
  h.reseat();

  // Gathering cast: box seam + rock, then throw the box. The rock flies; the plate, gathered
  // by this same cast, stays in orbit (defence is the NEXT attack).
  h.step(R(true, 180, -40));
  h.step(R(false, 280, 90));
  h.step(L(true, 0, 0));
  h.step(L(false, 300, 0));
  assert.ok(Math.hypot(rock.vel.x, rock.vel.z) > 50, 'the boxed rock throws as before');
  assert.equal(h.tkState().orbit.length, 1, 'the plate gathered this cast is not thrown with it');
  assert.ok(h.orbitOf(seam.id));

  // Charge spent by the rock throw: let it refill, then a bare throw gesture (no boxes)
  // releases the held plate along the aim.
  h.state.simTime = h.tkState().readyAt + 1;
  const casts = [];
  h.bus.on('telekinesis:cast', (p) => casts.push(p));
  h.step(R(true, 10, 10));
  h.step(L(true, 0, 0));
  h.step(L(false, 400, 0));
  assert.equal(h.tkState().orbit.length, 0, 'the later throw releases the held plate');
  assert.ok(casts.some((p) => p.thrown >= 1), 'the release rides the ordinary telekinesis:cast event');
  assert.ok(Math.hypot(seam.vel.x, seam.vel.z) > 80, 'the plate leaves at throw speed');
});
