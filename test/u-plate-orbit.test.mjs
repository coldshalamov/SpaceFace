// fh2-u-plate-orbit: kill plates orbit your ship as a shield you can throw.
//
// Every plate here comes from its real producer (hull-fracture seam pieces off destroyed
// ships, a torn boss armor plate, ordinary gun-kill drops), every gather/release is driven
// by the real telekinesis RMB edges, and the orbit impulse is applied the way the physics
// owner applies queued impulses (impulse / mass, then integrate). The bullet beat emits the
// same `projectile:hit` event the physics owner emits in game, with the target chosen by
// the projectile's actual overlap along its flight, into the real combat hit consumer; the
// D1 sweep test below runs the REAL physics projectile sweep end to end.
import { createImpactHit } from '../src/combat/damage.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { buildStepSpatialQuery, syncStepSpatialQuery } from '../src/core/spatialQuery.js';
import { core } from '../src/core/coreSystem.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { combat } from '../src/systems/combat.js';
import { mining } from '../src/systems/mining.js';
import { physics } from '../src/core/physics.js';
import { weapons } from '../src/systems/weapons.js';
import { haulKeepIds } from '../src/combat/haulState.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { spawnFracturePieces } from '../src/systems/hullFracture.js';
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
  const systems = new Map();
  const ctx = { state, bus, helpers, registry: systems };
  core.init(ctx);
  const combatHost = Object.create(combat);
  combatHost.init(ctx);
  const weaponsHost = Object.create(weapons);
  weaponsHost.init(ctx);
  const registry = systems;
  registry.set('combat', combatHost);
  const tk = Object.create(telekinesis);
  registry.set('telekinesis', tk);
  tk.init({ state, bus, helpers, registry, timeEffects: createTimeEffects(state) });
  const consequences = Object.create(collisionConsequences);
  consequences.init({ state, bus, helpers, registry });
  const miningHost = Object.create(mining);
  miningHost.init({ state, bus, helpers, registry });
  state.input = { telekinesisEdges: [], aimWorld: { x: 0, z: 0 }, selectEdges: [] };

  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 10, mass: 100, hull: 500, hullMax: 500, collides: true, team: 0, data: {},
  });
  player.isPlayer = true;
  state.playerId = player.id;

  const reseat = () => {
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
    primeCoreRows(state); // new tick: publish the step grid before the telekinesis consumer runs
    tk.update(DT, state);
    combatHost.kernel?.prePhysics?.(DT);
    applyPhysics();
    syncStepSpatialQuery(state, DT); // same published step: refit the moved rows before any same-step reader
  };
  const ticks = (n) => { for (let i = 0; i < n; i++) step(); };
  const tkState = () => state.player.telekinesis;
  const orbitOf = (id) => (tkState().orbit || []).find((entry) => entry.id === id);

  return {
    state, bus, helpers, player, tk, combatHost, consequences, miningHost, step, ticks, reseat, orbitOf, tkState,
    cleanup() {
      try { miningHost.destroy?.(); } catch (_) { /* already down */ }
      try { consequences.destroy(); } catch (_) { /* already down */ }
      try { tk.destroy?.(); } catch (_) { /* already down */ }
      try { weaponsHost.destroy?.(); } catch (_) { /* already down */ }
      try { combatHost.destroy?.(); } catch (_) { /* already down */ }
      bus.clear();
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
  const h = boot();
  t.after(() => h.cleanup());
  const seams = [];
  const remainders = [];
  for (let i = 0; i < 7; i++) {
    // Seven splits produce fourteen bodies, more than one native mint window.
    h.state.tick++;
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
  assert.ok(torn?.spawnSpec, 'the prow plate is ready to tear');
  const plate = h.helpers.spawnEntity(torn.spawnSpec);
  torn.commit(plate);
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
    h.bus.emit('projectile:hit', createImpactHit({
      projectileId: bullet.id, targetId: plate.id, ownerId: enemy.id,
      damage: 12, damageType: 'kinetic', weaponId: 'wpn_pulse_laser_s',
      pos: { ...plate.pos },
    }));
    // D1/D2 fix: the orbiting plate is a damageable blocking body — it sheds hull to the
    // hit (boss plates keep their 240), the player behind it is untouched, and the plate
    // stays in the hold while it has hull left.
    assert.equal(h.player.hull, playerHullBefore, 'the player hull is untouched behind the plate');
    assert.ok(plate.hull < plateHullAtSpawn && plate.hull > 0,
      `the plate sheds hull for the hit it took (got ${plate.hull} of ${plateHullAtSpawn})`);
    assert.equal(plate.data.orbitHeld, true, 'the plate carries its orbit stamp while held');
    assert.ok(h.orbitOf(plate.id), 'the plate stays in the hold after blocking the shot');
  }

  // Release (D4): a right-mouse TAP only peeks — the orbit stays and no charge is spent.
  // The deliberate release is holding right mouse past the tap hold with nothing boxed.
  const readyBeforeTap = h.tkState().readyAt;
  h.step(R(true, enemy.pos.x, enemy.pos.z));
  h.step(R(false, enemy.pos.x, enemy.pos.z));
  assert.equal(h.tkState().orbit.length, 1, 'a peek tap does not throw the orbit');
  assert.equal(h.tkState().readyAt, readyBeforeTap, 'a peek tap spends no cast charge');
  h.step(R(true, enemy.pos.x, enemy.pos.z));
  h.ticks(6);
  h.step(R(false, enemy.pos.x, enemy.pos.z));
  assert.equal(h.tkState().orbit.length, 0, 'the deliberate hold release empties the orbit');
  assert.equal(plate.data.orbitHeld, undefined, 'the throw clears the orbit stamp');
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

// --- Fix round (CX-fh2-u-plate-orbit-F): D1-D8/D10 -----------------------------

function captureOneSeam(h, x = 220, z = 0, mass = 32, radius = 14) {
  const [seam] = destroyShipIntoSeamPiece(h, x, z, mass, radius)
    .filter((p) => p.data.fracturePiece === 'seam');
  h.reseat();
  h.step(R(true, x - 40, z - 40));
  h.step(R(false, x + 40, z + 40));
  assert.equal(h.tkState().orbit.length, 1, 'the seam plate is held');
  return seam;
}

test('D2: repeated hits shatter an orbiting seam plate, burst chips, then the next shot reaches the hull', (t) => {
  const h = boot();
  t.after(() => h.cleanup());
  const seam = captureOneSeam(h);
  assert.equal(seam.hullMax, 40, 'a held seam plate carries the authored 40 plate hull');
  h.ticks(120);
  const enemy = h.helpers.spawnEntity({
    type: 'ship', team: 1, pos: { x: 500, z: 320 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 12, mass: 16, hull: 60, hullMax: 60, collides: true, data: {},
  });
  const enemyId = enemy.id;
  const chipsBefore = h.state.entityList.filter((e) => e.data?.label === 'Plate Shards').length;
  let guard = 0;
  while (seam.alive !== false && guard++ < 40) {
    h.bus.emit('projectile:hit', createImpactHit({
      projectileId: 990000 + guard, targetId: seam.id, ownerId: enemyId,
      damage: 9, damageType: 'kinetic', weaponId: 'wpn_pulse_laser_s',
      pos: { ...seam.pos },
    }));
    h.step();
  }
  assert.equal(seam.alive, false, 'the plate shatters when its hull runs out');
  assert.equal(h.tkState().orbit.length, 0, 'the shattered plate leaves the hold');
  assert.ok(h.state.entityList.some((e) => e.data?.label === 'Plate Shards'),
    'the shatter bursts small loose chips through the shared debris population');
  const shards = h.state.entityList.filter(e => e.data?.plateShard);
  assert.equal(shards.length, chipsBefore + 3);
  assert.ok(Math.abs(shards.reduce((sum, p) => sum + p.mass, 0) - seam.mass) < 1e-6);

  const hullBefore = h.player.hull;
  h.bus.emit('projectile:hit', createImpactHit({
    projectileId: 990099, targetId: h.player.id, ownerId: enemyId,
    damage: 9, damageType: 'kinetic', weaponId: 'wpn_pulse_laser_s',
    pos: { ...h.player.pos },
  }));
  assert.ok(h.player.hull < hullBefore, 'with the plate gone, the next shot reaches the pilot hull');
});

for (const release of [false, true]) test('a beam hits a caught plate until ' + (release ? 'cast clear' : 'burned through'), t => {
  const h = boot();
  t.after(() => h.cleanup());
  const seam = captureOneSeam(h);
  h.ticks(120);
  const emitter = h.helpers.spawnEntity({
    type: 'ship', team: 1, radius: 6, mass: 12, hull: 300, hullMax: 300, collides: true,
    pos: { x: seam.pos.x * 2, z: seam.pos.z * 2 }, data: {},
  });
  function beam(damage) {
    const ray = { ownerId: emitter.id, weaponId: 'wpn_beam_s', dmgType: 'energy',
      from: { ...emitter.pos }, to: { ...h.player.pos }, dpsThisTick: damage };
    h.state.combat.beams = [ray];
    h.reseat();
    h.combatHost._applyBeamDamage(h.state);
    return ray;
  }
  const hull = seam.hull;
  const blocked = beam(10);
  assert.ok(DIST(blocked.to, h.player.pos) > DIST(seam.pos, h.player.pos));
  assert.ok(seam.hull < hull && seam.alive, 'the beam spends its damage on the shielding plate');
  if (release) {
    h.step(R(true, 400, 0));
    h.ticks(6);
    h.step(R(false, 420, 0));
    h.ticks(40);
    assert.equal(seam.data.orbitHeld, undefined);
  } else {
    beam(500);
    assert.equal(seam.alive, false);
    h.step();
  }
  assert.equal(h.player.hull, 500);
  beam(10);
  assert.ok(h.player.hull < 500, 'the newly open line reaches the pilot');
});

test('D4: a peek tap keeps the orbit and its charge; a held release throws it', (t) => {
  const h = boot();
  t.after(() => h.cleanup());
  const seam = captureOneSeam(h);
  h.ticks(60);
  const readyAt = h.tkState().readyAt;
  h.step(R(true, 10, 10));
  h.step(R(false, 10, 10));
  assert.equal(h.tkState().orbit.length, 1, 'the tap leaves the plate orbiting');
  assert.equal(h.tkState().readyAt, readyAt, 'the tap spends no charge');
  assert.equal(seam.data.orbitHeld, true, 'the tap keeps the orbit stamp');

  h.step(R(true, 400, 0));
  h.ticks(6);
  h.step(R(false, 420, 0));
  assert.equal(h.tkState().orbit.length, 0, 'the deliberate hold throws the orbit');
  assert.ok(seam.vel.x > 50, 'the plate leaves along the release aim');
});

test('D5: the held-mass cap refuses a plate past the budget, in words', (t) => {
  const h = boot();
  t.after(() => h.cleanup());
  const seams = [];
  for (let i = 0; i < 4; i++) {
    const [seam] = destroyShipIntoSeamPiece(h, 200 + i * 30, (i % 2 ? 18 : -18), 400, 30)
      .filter((p) => p.data.fracturePiece === 'seam');
    seams.push(seam);
  }
  h.reseat();
  const refusals = [];
  h.bus.on('telekinesis:refused', (p) => refusals.push(p));
  h.step(R(true, 140, -60));
  h.step(R(false, 340, 60));
  assert.ok(h.tkState().orbit.length >= 2 && h.tkState().orbit.length < 4,
    `mass cap holds fewer than all four heavy seams (held ${h.tkState().orbit.length})`);
  assert.ok(refusals.some((p) => p.reason === 'orbit_mass_cap' && /too heavy/i.test(p.message || '')),
    'the refusal carries a readable line');
  const heldMass = h.tkState().orbit.reduce((sum, e) => sum + (h.state.entities.get(e.id)?.mass || 0), 0);
  assert.ok(heldMass <= 330, `held mass ${heldMass} stays inside the 330 cap`);
  assert.ok(seams.some((s) => s.data.orbitHeld !== true), 'the refused plate stays loose and unstamped');
});

test('D6: a plate thrown from behind the ship never hits its own pilot', (t) => {
  const h = boot();
  t.after(() => h.cleanup());
  const seam = captureOneSeam(h);
  h.ticks(30);
  // Park the plate directly behind the pilot relative to a +x throw.
  seam.pos.x = h.player.pos.x - 64;
  seam.pos.z = h.player.pos.z;
  const entry = h.orbitOf(seam.id);
  entry.angle = Math.PI;
  h.step(R(true, 400, 0));
  h.ticks(6);
  h.step(R(false, 420, 0));
  assert.equal(h.tkState().orbit.length, 0, 'the orbit threw');
  assert.ok(seam.pos.x > h.player.pos.x + (h.player.radius || 10),
    `the throw origin clears the hull disc (plate x ${seam.pos.x.toFixed(1)})`);
  assert.ok(Number(seam.data.orbitThrownUntil) > h.state.simTime, 'the owner-pass window is stamped');
  const hullBefore = h.player.hull;
  h.consequences._resolveContact(seam, h.player, {
    pos: { x: h.player.pos.x, z: h.player.pos.z }, normal: { x: 1, z: 0 },
    preSolveClosingSpeed: 300, tick: h.state.tick, kind: 'contact',
    aId: seam.id, bId: h.player.id,
  }, Math.round((h.state.tick + 1) * 16.666), h.state.tick, {
    actorId: h.player.id, weaponId: null, tag: 'telekinesis', appliedTick: h.state.tick,
  }, false);
  assert.equal(h.player.hull, hullBefore, 'the fresh throw deals no damage to its own pilot');
});

test('a new round keeps the orbiting plates; the end of the run lets them go', (t) => {
  const h = boot();
  t.after(() => h.cleanup());
  const piece = captureOneSeam(h);
  for (const phase of ['cleanup', 'draft', 'wave_intro', 'active']) {
    h.bus.emit('run:transitioned', { phase });
    assert.ok(h.orbitOf(piece.id), `the plate still orbits into ${phase}`);
  }
  assert.ok(haulKeepIds(h.state).has(piece.id), 'the room tidying up leaves it alone');
  h.bus.emit('run:transitioned', { phase: 'ended' });
  assert.equal(h.tkState().orbit.length, 0);
  assert.equal(haulKeepIds(h.state).has(piece.id), false);
});

test('D8: sector exit and save load mid-orbit release the hold and clear the stamps', (t) => {
  const h = boot();
  t.after(() => h.cleanup());
  const seam = captureOneSeam(h);
  assert.equal(seam.data.orbitHeld, true);
  h.bus.emit('sector:exit', {});
  assert.equal(h.tkState().orbit.length, 0, 'sector exit releases the orbit');
  assert.equal(seam.data.orbitHeld, undefined, 'sector exit clears the plate stamp');
  assert.notEqual(seam.alive, false, 'the plate stays in the world as a loose body');

  // Re-gather, then a save load mid-orbit.
  h.step(R(true, seam.pos.x - 40, seam.pos.z - 40));
  h.step(R(false, seam.pos.x + 40, seam.pos.z + 40));
  if (h.tkState().orbit.length === 1) {
    assert.equal(seam.data.orbitHeld, true, 're-gathered plate is stamped');
    h.bus.emit('save:loaded', {});
    assert.equal(h.tkState().orbit.length, 0, 'save load releases the orbit');
    assert.equal(seam.data.orbitHeld, undefined, 'save load clears the plate stamp');
  }
});

test('D10: the ring shares one speed from the mean mass and never clusters', (t) => {
  const h = boot();
  t.after(() => h.cleanup());
  const [light] = destroyShipIntoSeamPiece(h, 200, -30, 32, 14).filter((p) => p.data.fracturePiece === 'seam');
  const [heavy] = destroyShipIntoSeamPiece(h, 200, 30, 400, 30).filter((p) => p.data.fracturePiece === 'seam');
  h.reseat();
  h.step(R(true, 140, -70));
  h.step(R(false, 260, 70));
  assert.equal(h.tkState().orbit.length, 2, 'both plates held');
  h.ticks(600);
  const el = h.orbitOf(light.id); const eh = h.orbitOf(heavy.id);
  assert.ok(el && eh, 'both plates survive ten seconds of orbit');
  let sep = Math.abs(eh.angle - el.angle) % (Math.PI * 2);
  if (sep > Math.PI) sep = Math.PI * 2 - sep;
  assert.ok(Math.abs(sep - Math.PI) < 0.75, `plates settle opposite, not clustered (sep ${sep.toFixed(2)})`);
  const rLight = DIST(light.pos, h.player.pos);
  const rHeavy = DIST(heavy.pos, h.player.pos);
  assert.ok(rHeavy > rLight, `the heavier plate rides the larger radius (${rHeavy.toFixed(0)} > ${rLight.toFixed(0)})`);
});

function gunKill(h, victimPos, mass, hull) {
  const victim = h.helpers.spawnEntity({
    type: 'ship', team: 1, pos: { ...victimPos }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 12, mass, hull, hullMax: hull, collides: true, data: {},
  });
  h.reseat();
  let shotNo = 0;
  const shoot = (damage) => {
    h.bus.emit('projectile:hit', createImpactHit({
      projectileId: 880000 + (shotNo++) * 131 + victim.id, targetId: victim.id,
      ownerId: h.player.id, damage, damageType: 'kinetic', weaponId: 'wpn_pulse_laser_s',
      pos: { ...victim.pos },
    }));
    h.step();
  };
  // Ordinary finishing blows (each under half the hull, cumulative depth never overkill):
  // the kill must land on mining's anonymous-wreck path, not the fracture split.
  for (let i = 0; i < 8 && victim.alive !== false; i++) shoot(hull * 0.4);
  return victim;
}

test('D3: an ordinary gun kill drops a grabbable plate beside the wreck (two for a heavy)', (t) => {
  const h = boot();
  t.after(() => h.cleanup());
  const small = gunKill(h, { x: 300, z: 0 }, 20, 30);
  assert.equal(small.alive, false, 'the small victim died to the gun');
  const smallPlates = h.state.entityList.filter((e) => e.alive !== false
    && e.data?.fracturePiece === 'seam' && Math.hypot(e.pos.x - 300, e.pos.z) < 120);
  assert.equal(smallPlates.length, 1, 'a small kill drops one plate');
  assert.ok(telekinesisPlateBody(smallPlates[0], h.player.id), 'the dropped plate is grabbable');
  assert.ok(h.state.entityList.some((e) => e.type === 'wreck' && e.data?.label === 'Salvage Wreck'
    && Math.hypot(e.pos.x - 300, e.pos.z) < 60), 'the ordinary salvage wreck still drops');

  const big = gunKill(h, { x: 600, z: 120 }, 140, 60);
  assert.equal(big.alive, false, 'the heavy victim died to the gun');
  const bigPlates = h.state.entityList.filter((e) => e.alive !== false
    && e.data?.fracturePiece === 'seam' && Math.hypot(e.pos.x - 600, e.pos.z - 120) < 160);
  assert.equal(bigPlates.length, 2, 'a heavy kill drops two plates');
  for (const plate of bigPlates) assert.ok(telekinesisPlateBody(plate, h.player.id), 'heavy plates are grabbable');
});

// D1: the REAL physics projectile sweep. A hostile round on the line player<-plate stops
// on the stamped orbiting plate (sheds its hull through the real combat consumer); with
// the plate off the line the same round hits the pilot; the pilot's own round passes the
// plate by team and hits the hostile behind.
function sweepCase({ platePos, ownerId, team }) {
  const state = createGameState(4242);
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.mode = 'flight';
  state.world.currentSectorId = 'sector-test';
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers });
  const combatHost = Object.create(combat);
  combatHost.init({ state, bus, helpers, registry: { get: () => null } });
  physics.init({ state, bus, helpers });
  const plain = (spec) => ({
    alive: true, collides: true, pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, ttl: Infinity, ownerId: null, team: 0,
    hull: 1, hullMax: 1, data: {}, ...spec,
  });
  const player = plain({ id: 7001, type: 'ship', radius: 10, mass: 100, hull: 500, hullMax: 500, team: 0 });
  player.isPlayer = true;
  state.playerId = 7001;
  const enemy = plain({ id: 7002, type: 'ship', pos: { x: -300, z: 0 }, prevPos: { x: -300, z: 0 }, radius: 12, mass: 16, hull: 60, hullMax: 60, team: 1 });
  const plate = plain({
    id: 7003, type: 'wreck', pos: { ...platePos }, prevPos: { ...platePos }, radius: 11, mass: 11,
    hull: 40, hullMax: 40, team: 0,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 11, radius: 11, shape: 'ball', material: 'debris' },
    data: { fracturePiece: 'seam', physicalBreakup: true, orbitHeld: true, orbitHeldBy: 7001 },
  });
  const proj = plain({
    id: 7004, type: 'projectile', pos: { x: 300, z: 0 }, prevPos: { x: 300, z: 0 },
    vel: { x: -600, z: 0 }, radius: 2, mass: 0.1, hull: 1, hullMax: 1,
    ownerId, team, collisionMask: 1 | 2 | 4,
    data: { damage: 12, weaponId: 'wpn_pulse_laser_s', damageType: 'kinetic' },
  });
  if (state.entities && typeof state.entities.set === 'function') {
    state.entities.set(player.id, player);
    state.entities.set(enemy.id, enemy);
    state.entities.set(plate.id, plate);
  }
  state.entityList.push(player, enemy, plate, proj);
  state.entityIndex = {
    __spacefaceEntityIndexV1: true, ready: true,
    spatialStatics: [player, enemy, plate], spatialDynamics: [proj],
    spatialStaticVersion: 91000 + Math.round(Math.abs(platePos.x + platePos.z)) + ownerId,
    spatialDynamicsVersion: 3,
    projectiles: [proj], collidables: [player, enemy, plate, proj],
  };
  buildStepSpatialQuery(state);
  const hits = [];
  bus.on('projectile:hit', (p) => hits.push(p));
  for (let i = 0; i < 120 && proj.alive; i++) {
    proj.prevPos.x = proj.pos.x; proj.prevPos.z = proj.pos.z;
    proj.pos.x += proj.vel.x * DT; proj.pos.z += proj.vel.z * DT;
    physics.sweepProjectiles(DT, state);
  }
  const out = { hits: hits.map((hit) => hit.targetId), playerHull: player.hull, plateHull: plate.hull, projAlive: proj.alive, plate, player, enemy };
  try { physics.destroy?.(); } catch (_) { /* already down */ }
  try { core.destroy(); } catch (_) { /* already down */ }
  bus.clear();
  return out;
}

test('D1: the real projectile sweep stops a hostile round on the orbiting plate, and on the pilot without one', () => {
  const blocked = sweepCase({ platePos: { x: 64, z: 0 }, ownerId: 7002, team: 1 });
  assert.equal(blocked.hits[0], 7003, 'the hostile round meets the orbiting plate first');
  assert.ok(blocked.plateHull < 40, `the plate sheds hull to the sweep hit (got ${blocked.plateHull})`);
  assert.equal(blocked.playerHull, 500, 'the pilot hull is untouched behind the plate');
  assert.equal(blocked.projAlive, false, 'the round dies on the plate');

  const exposed = sweepCase({ platePos: { x: 64, z: 90 }, ownerId: 7002, team: 1 });
  assert.equal(exposed.hits[0], 7001, 'with no plate on the line the same round hits the pilot');
  assert.ok(exposed.playerHull < 500, 'the pilot hull takes the hit');

  const own = sweepCase({ platePos: { x: 64, z: 0 }, ownerId: 7001, team: 0 });
  assert.ok(!own.hits.includes(7003), "the pilot's own round passes through the plate by team");
  assert.equal(own.hits[0], 7002, "the pilot's own round goes on to hit the hostile behind");
});
