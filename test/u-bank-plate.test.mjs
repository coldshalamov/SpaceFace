// fh2-u-bank-plate — a player-built reflective Bank Plate on their own site.
//
// Placement goes through the real owner API the build palette's screen calls
// (asteroidSites.installMachine) on a real drilled site; the shot is fired through the
// real weapons path (weapons._spawnProjectile with a compiled Bank Shot lineage) and
// resolved by the real physics sweep, so the outgoing angle is measured from the live
// body — never from a hand-set flag. Enemy fire takes the same plate the same way.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { weapons } from '../src/systems/weapons.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { generateDrillField, tileIndex } from '../src/systems/drill.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage, resetLineageIds } from '../src/combat/attackLineage.js';
import { reflectVelocity } from '../src/core/surfaceContact.js';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { SITE_MACHINE_BY_ID, bankPlateFacingOffset } from '../src/data/sites.js';
import { PALETTE_ITEMS, PALETTE_GLYPHS } from '../src/ui/asteroid/buildPalette.js';
import { WEAPONS } from '../src/data/weapons.js';

const EMPTY = () => ({ type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 });
const near = (actual, expected, eps = 1e-3) => assert.ok(
  Math.abs(actual - expected) <= eps, `${actual} != ${expected}`);
const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1,
  (a.x * b.x + a.z * b.z) / (Math.hypot(a.x, a.z) * Math.hypot(b.x, b.z)))));

function compileBankShot() {
  const result = compileAttackSpec({ weaponId: 'wpn_pulse_laser_s', modifiers: [['mod_bank_shot', 1]] });
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  return result.spec;
}

// A live flight fixture: a real claimed rock (drill pocket open), a Bank Plate installed
// through the owner API, and the weapons/physics/combat systems that fire and bank shots.
function makeFixture(t) {
  resetLineageIds(1);
  const sim = createSimulation({
    seed: 4242,
    systems: [asteroidSites, weapons, physics, combat],
    updateOrder: [],
  });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  const siteSys = registry.get('asteroidSites');
  const weaponsSys = registry.get('weapons');
  const physicsSys = registry.get('physics');

  const rock = sim.spawn({
    type: 'asteroid', pos: { x: 120, z: -40 }, vel: { x: 0, z: 0 }, radius: 9,
    hull: 1e9, hullMax: 1e9, collides: true, team: 2,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  });

  const cells = [[14, 1], [15, 1], [14, 0], [15, 0], [14, 2], [15, 2]];
  const field = generateDrillField(rock.id);
  for (const [c, r] of cells) field[c][r] = EMPTY();
  rock.data.drillCleared = cells.map(([c, r]) => tileIndex(c, r));
  state.drill = { active: true, asteroidId: rock.id, field, avatar: { col: 14, row: 1 } };
  state.player = {
    ...(state.player || {}),
    cargo: {
      items: { cmdty_regocrete: 40, cmdty_refined_metals: 12, cmdty_control_unit: 8, cmdty_electronics: 8 },
      usedVolume: 0, usedMass: 0, capVolume: 900, capMass: 1400,
    },
  };

  const hits = [];
  const bounced = [];
  bus.on('projectile:hit', (p) => hits.push(p));
  bus.on('projectile:bounced', (p) => bounced.push(p));

  function installPlate() {
    const res = siteSys.installMachine({ asteroidId: rock.id, defId: 'sm_bank_plate', col: 15, row: 1 });
    assert.ok(res.ok, res.reason);
    const site = siteSys.getSite(res.siteId);
    const machine = site.machines.find((m) => m.id === res.machineId);
    const plate = state.entityList.find(
      (e) => e.data && e.data.siteBankPlate && e.data.siteBankPlate.machineId === machine.id);
    assert.ok(plate, 'install materialized the exterior plate body');
    return { site, machine, plate };
  }

  // Fire one Bank Shot from `owner` along unit vdir at the plate face point hitPoint,
  // then run the real physics sweep (the weapons system banks it during the emit).
  function fireBankShot(owner, vdir, hitPoint) {
    const def = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
    const spec = compileBankShot();
    const runtime = createLineage({ spec, createdTick: state.tick, sourceEntityId: owner.id });
    const dirRad = Math.atan2(vdir.z, vdir.x);
    if (owner.pos && typeof owner.pos.set === 'function') {
      owner.pos.set(hitPoint.x - vdir.x * 90, 0, hitPoint.z - vdir.z * 90);
    } else {
      owner.pos = { x: hitPoint.x - vdir.x * 90, z: hitPoint.z - vdir.z * 90 };
    }
    owner.rot = dirRad;
    owner.vel = { x: 0, z: 0 };
    weaponsSys._spawnProjectile(
      owner, { ...def, defId: def.id }, def, dirRad, null, false, state,
      { spec, liveRuntime: runtime });
    const proj = state.entityIndex.projectiles.at(-1);
    assert.ok(proj, 'weapons path spawned the round');
    const speed = Math.hypot(proj.vel.x, proj.vel.z);
    // One long segment through the face plane proves no tunneling (the reflector test's law).
    proj.pos.set(hitPoint.x + vdir.x * 2, 0, hitPoint.z + vdir.z * 2);
    if (proj.prevPos && typeof proj.prevPos.set === 'function') {
      proj.prevPos.set(hitPoint.x - vdir.x * 120, 0, hitPoint.z - vdir.z * 120);
    } else {
      proj.prevPos = { x: hitPoint.x - vdir.x * 120, z: hitPoint.z - vdir.z * 120 };
    }
    physicsSys.sweepProjectiles(1 / 60, state);
    return { proj, speed };
  }

  function faceGeometry(plate) {
    const n = plate.data.siteBankPlate.faceNormal;
    return {
      n,
      t: { x: n.z, z: -n.x },
      halfDepth: plate.data.foundryPlate.halfDepth,
      halfWidth: plate.data.foundryPlate.halfWidth,
    };
  }

  // Incoming unit velocity at `incidenceRad` from the face normal, aimed at hitPoint.
  function incomingDir(n, t, incidenceRad) {
    return {
      x: -n.x * Math.cos(incidenceRad) + t.x * Math.sin(incidenceRad),
      z: -n.z * Math.cos(incidenceRad) + t.z * Math.sin(incidenceRad),
    };
  }

  function assertMirroredAtFace({ proj, speed }, vdir, n, label) {
    const incoming = { x: vdir.x * speed, z: vdir.z * speed };
    const outgoing = { x: proj.vel.x, z: proj.vel.z };
    // Angle of incidence equals angle of reflection about the plate's working face.
    near(angleBetween({ x: -incoming.x, z: -incoming.z }, n), angleBetween(outgoing, n), 1e-3);
    const expected = reflectVelocity(incoming, n);
    near(outgoing.x, expected.x, 0.5);
    near(outgoing.z, expected.z, 0.5);
    near(Math.hypot(outgoing.x, outgoing.z), speed, 0.5);
    assert.ok(bounced.some((b) => b.projectileId === proj.id && b.targetId != null), `${label}: bounce announced`);
    assert.ok(label);
  }

  return { sim, state, bus, registry, siteSys, rock, hits, bounced, installPlate, fireBankShot, faceGeometry, incomingDir, assertMirroredAtFace };
}

test('the palette offers the Bank Plate as a priced machine with its own glyph', () => {
  const def = SITE_MACHINE_BY_ID.get('sm_bank_plate');
  assert.ok(def, 'catalog row exists');
  assert.ok(def.cost && def.cost.cmdty_regocrete > 0, 'it has a material bill like its siblings');
  assert.ok(Array.isArray(def.modes) && def.modes.includes(def.defaultMode), 'facings are its modes');
  const item = PALETTE_ITEMS.find((row) => row.id === 'sm_bank_plate');
  assert.ok(item && item.kind === 'machine' && item.name === def.name, 'palette lists it');
  assert.ok(PALETTE_GLYPHS.sm_bank_plate, 'palette glyph exists');
});

test('a placed Bank Plate banks a player shot at the face angle (incidence equals reflection)', (t) => {
  const h = makeFixture(t);
  const { machine, plate } = h.installPlate();

  assert.equal(machine.orientation, 0, 'square facing is the zero orientation');
  assert.equal(plate.data.surfaceMaterial, 'plate');
  assert.equal(resolveCollisionProxyManifest(plate).id, 'foundry:bank-plate');
  const { n, t: tangent, halfDepth } = h.faceGeometry(plate);
  // Square: the face points back at the rock the shot side stands on.
  const toRock = { x: h.rock.pos.x - plate.pos.x, z: h.rock.pos.z - plate.pos.z };
  const toRockLen = Math.hypot(toRock.x, toRock.z);
  near(n.x, toRock.x / toRockLen, 1e-6);
  near(n.z, toRock.z / toRockLen, 1e-6);

  const player = h.sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, collides: true,
  });
  h.state.playerId = player.id;

  const incidence = 35 * Math.PI / 180;
  const vdir = h.incomingDir(n, tangent, incidence);
  // Offset to the far side of the face so the incoming line clears the rock behind the plate.
  const hitPoint = {
    x: plate.pos.x - tangent.x * 20 + n.x * halfDepth,
    z: plate.pos.z - tangent.z * 20 + n.z * halfDepth,
  };
  const { proj, speed } = h.fireBankShot(player, vdir, hitPoint);

  const hit = h.hits.find((p) => p.projectileId === proj.id);
  assert.ok(hit, 'physics sweep issued the hit');
  assert.equal(hit.targetId, plate.id);
  near(hit.normal.x, n.x, 1e-3);
  near(hit.normal.z, n.z, 1e-3);
  assert.deepEqual(hit.normal, hit.receipt.normal);
  h.assertMirroredAtFace({ proj, speed }, vdir, n, 'player bank');
});

test('an enemy Bank Shot bounces off the same plate', (t) => {
  const h = makeFixture(t);
  const { plate } = h.installPlate();
  const { n, t: tangent, halfDepth } = h.faceGeometry(plate);

  const enemy = h.sim.spawn({
    type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, collides: true,
  });
  const incidence = 30 * Math.PI / 180;
  const vdir = h.incomingDir(n, tangent, incidence);
  const hitPoint = {
    x: plate.pos.x - tangent.x * 14 + n.x * halfDepth,
    z: plate.pos.z - tangent.z * 14 + n.z * halfDepth,
  };
  const { proj, speed } = h.fireBankShot(enemy, vdir, hitPoint);
  const hit = h.hits.find((p) => p.projectileId === proj.id);
  assert.ok(hit && hit.targetId === plate.id, 'enemy round met the plate');
  h.assertMirroredAtFace({ proj, speed }, vdir, n, 'enemy bank');
});

test('rotating the plate through its facing reflects at the new angle', (t) => {
  const h = makeFixture(t);
  const { site, machine, plate } = h.installPlate();
  const before = h.faceGeometry(plate).n;

  const res = h.siteSys.setMachineMode(site.id, machine.id, 'cant_clockwise');
  assert.equal(res.ok, true, res.reason);
  near(machine.orientation, bankPlateFacingOffset('cant_clockwise'), 1e-9);
  near(plate.data.siteBankPlate.orientation, machine.orientation, 1e-9);
  const { n, t: tangent, halfDepth, halfWidth } = h.faceGeometry(plate);
  assert.ok(Math.abs(n.x - before.x) > 0.3 || Math.abs(n.z - before.z) > 0.3,
    'the live face turned with the facing');
  assert.ok(halfWidth > 18, 'hit point stays on the slab');

  const player = h.sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, collides: true,
  });
  h.state.playerId = player.id;
  const incidence = 25 * Math.PI / 180;
  const vdir = h.incomingDir(n, tangent, incidence);
  const hitPoint = {
    x: plate.pos.x + tangent.x * 10 + n.x * halfDepth,
    z: plate.pos.z + tangent.z * 10 + n.z * halfDepth,
  };
  const { proj, speed } = h.fireBankShot(player, vdir, hitPoint);
  h.assertMirroredAtFace({ proj, speed }, vdir, n, 'rotated bank');
  // And it is measurably not the old square-face answer.
  const oldAnswer = reflectVelocity({ x: vdir.x * speed, z: vdir.z * speed }, before);
  assert.ok(Math.hypot(proj.vel.x - oldAnswer.x, proj.vel.z - oldAnswer.z) > speed * 0.2,
    'rotation changed the outgoing line');
});

test('a shielded plate does not bank at its face angle', (t) => {
  const h = makeFixture(t);
  const { plate } = h.installPlate();
  const { n, t: tangent, halfDepth } = h.faceGeometry(plate);
  plate.shield = 5;

  const player = h.sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, collides: true,
  });
  h.state.playerId = player.id;
  const incidence = 20 * Math.PI / 180;
  const vdir = h.incomingDir(n, tangent, incidence);
  // Offset well along the face so a radial contact normal visibly parts from the face normal.
  const hitPoint = {
    x: plate.pos.x + tangent.x * 34 + n.x * halfDepth,
    z: plate.pos.z + tangent.z * 34 + n.z * halfDepth,
  };
  const { proj, speed } = h.fireBankShot(player, vdir, hitPoint);
  const hit = h.hits.find((p) => p.projectileId === proj.id);
  assert.ok(hit, 'the shielded plate still met the round');
  assert.ok(Math.abs(hit.normal.x - n.x) > 0.15 || Math.abs(hit.normal.z - n.z) > 0.15,
    'shielded receipt normal is not the plate face');
  const faceMirror = reflectVelocity({ x: vdir.x * speed, z: vdir.z * speed }, n);
  const outgoing = { x: proj.vel.x, z: proj.vel.z };
  const partsFromFace = Math.hypot(outgoing.x - faceMirror.x, outgoing.z - faceMirror.z);
  assert.ok(partsFromFace > speed * 0.1 || !proj.alive,
    'shielded plate does not send the round along the face mirror line');
});

// ------------------------------------------------------------------ save shape

function makeSitesHarness() {
  const handlers = new Map();
  const bus = {
    events: [],
    on(name, fn) {
      const rows = handlers.get(name) || [];
      rows.push(fn);
      handlers.set(name, rows);
      return () => {};
    },
    emit(name, payload) { this.events.push({ name, payload }); },
  };
  const entities = new Map();
  const state = {
    simTime: 0, tick: 0, meta: { seed: 47 },
    entities, playerId: 1,
    player: {
      cargo: {
        items: { cmdty_regocrete: 40, cmdty_refined_metals: 12, cmdty_control_unit: 8, cmdty_electronics: 8 },
        usedVolume: 0, usedMass: 0, capVolume: 900, capMass: 1400,
      },
    },
    world: { currentSectorId: 'sec_core_alpha' },
    sites: undefined,
  };
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const ent = { id: nextId++, alive: true, ...spec };
      ent.data = spec.data || {};
      entities.set(ent.id, ent);
      return ent;
    },
  };
  const sys = Object.create(asteroidSites);
  sys.init({ state, bus, helpers, registry: { get: () => null } });
  return { sys, state, entities };
}

function openPocket(h, asteroidId, cells) {
  const field = generateDrillField(asteroidId);
  for (const [c, r] of cells) field[c][r] = EMPTY();
  const ent = h.entities.get(asteroidId);
  ent.data.drillCleared = cells.map(([c, r]) => tileIndex(c, r));
  h.state.drill = { active: true, asteroidId, field, avatar: { col: cells[0][0], row: cells[0][1] } };
}

test('a saved plate keeps its orientation; old records re-derive it; plateless saves load unchanged', () => {
  const cells = [[14, 1], [15, 1], [14, 0], [15, 0], [14, 2], [15, 2]];
  const h = makeSitesHarness();
  h.entities.set(42, {
    id: 42, type: 'asteroid', alive: true, pos: { x: 120, z: -40 }, radius: 9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  });
  openPocket(h, 42, cells);
  const installed = h.sys.installMachine({ asteroidId: 42, defId: 'sm_bank_plate', col: 15, row: 1 });
  assert.ok(installed.ok, installed.reason);
  assert.equal(
    h.sys.setMachineMode(installed.siteId, installed.machineId, 'cant_counterclockwise').ok, true);

  const saved = JSON.parse(JSON.stringify(h.sys.serialize()));
  const savedMachine = saved.byId[installed.siteId].machines.find((m) => m.id === installed.machineId);
  near(savedMachine.orientation, bankPlateFacingOffset('cant_counterclockwise'), 1e-9);

  // Round trip: the restored record keeps mode and orientation.
  const restored = makeSitesHarness();
  restored.sys.deserialize(saved);
  const restoredMachine = restored.sys.getSite(installed.siteId)
    .machines.find((m) => m.id === installed.machineId);
  assert.equal(restoredMachine.mode, 'cant_counterclockwise');
  near(restoredMachine.orientation, bankPlateFacingOffset('cant_counterclockwise'), 1e-9);

  // An old record with no orientation field re-derives it from the facing mode.
  const legacy = JSON.parse(JSON.stringify(saved));
  delete legacy.byId[installed.siteId].machines
    .find((m) => m.id === installed.machineId).orientation;
  const legacyRestored = makeSitesHarness();
  legacyRestored.sys.deserialize(legacy);
  near(
    legacyRestored.sys.getSite(installed.siteId).machines
      .find((m) => m.id === installed.machineId).orientation,
    bankPlateFacingOffset('cant_counterclockwise'), 1e-9);

  // A save with no plate at all loads unchanged (no plate invented, nothing dropped).
  const h2 = makeSitesHarness();
  h2.entities.set(43, {
    id: 43, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, radius: 9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  });
  openPocket(h2, 43, cells);
  const core = h2.sys.installMachine({ asteroidId: 43, defId: 'sm_massline_core', col: 15, row: 1 });
  assert.ok(core.ok, core.reason);
  const saved2 = JSON.parse(JSON.stringify(h2.sys.serialize()));
  const restored2 = makeSitesHarness();
  restored2.sys.deserialize(saved2);
  const machines2 = restored2.sys.getSite(core.siteId).machines;
  assert.equal(machines2.length, 1);
  assert.equal(machines2[0].defId, 'sm_massline_core');
});
