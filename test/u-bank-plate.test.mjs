// fh2-u-bank-plate — a player-built reflective Bank Plate on their own site.
//
// Placement goes through the real palette path: the palette item (the entry a palette
// click arms — createBuildPalette needs a DOM, so the headless test takes the same
// PALETTE_ITEMS row the palette's `selected` getter returns) supplies the defId, and
// the request is built exactly as asteroidScreen.commitPlacement builds it
// ({ asteroidId, defId: item.id, col, row, source: 'player' }) before it calls
// asteroidSites.installMachine. The shot is fired through the real weapons path
// (weapons._spawnProjectile with a compiled Bank Shot lineage) and resolved by the
// real physics sweep, so the outgoing angle is measured from the live body — never
// from a hand-set flag. Enemy fire takes the same plate the same way.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { weapons } from '../src/systems/weapons.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { generateDrillField, tileIndex, DRILL_CONST } from '../src/systems/drill.js';
import { hash32 } from '../src/core/rng.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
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

// The exterior bearing a works cell earns: its centre's polar angle about the grid
// centre (COLS 28 × ROWS 45, centre (13.5, 22)) — the rule installMachine persists.
const { COLS, ROWS } = DRILL_CONST;
const cellBearingRad = (col, row) =>
  Math.atan2(row - (ROWS - 1) / 2, col - (COLS - 1) / 2);
const wrapRad = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// The palette row a click on the Bank Plate key arms. Its label, verb and price must
// ride the catalog def exactly like every sibling machine's, and it must carry a glyph.
function bankPlatePaletteItem() {
  const def = SITE_MACHINE_BY_ID.get('sm_bank_plate');
  assert.ok(def, 'catalog row exists');
  const item = PALETTE_ITEMS.find((row) => row.id === 'sm_bank_plate');
  assert.ok(item, 'palette lists the Bank Plate');
  assert.equal(item.kind, 'machine');
  assert.equal(item.name, def.name, 'palette label is the catalog name');
  assert.equal(item.verb, def.verb, 'palette verb is the catalog verb');
  assert.deepEqual(item.cost, def.cost, 'palette price is the catalog bill');
  const glyph = PALETTE_GLYPHS.sm_bank_plate;
  assert.ok(typeof glyph === 'string' && glyph.startsWith('<svg') && glyph.includes('</svg>'),
    'palette glyph is a real svg like its siblings');
  return item;
}

function compileBankShot() {
  const result = compileAttackSpec({ weaponId: 'wpn_pulse_laser_s', modifiers: [['mod_bank_shot', 1]] });
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  return result.spec;
}

// A live flight fixture: a real claimed rock (drill pocket open), a Bank Plate installed
// through the owner API, and the weapons/physics/combat systems that fire and bank shots.
function makeFixture(t) {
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
  // A row-2 tunnel east so a second plate can stand in a cell with a very different
  // polar angle (construction access runs from the avatar cell along dug empties).
  for (let c = 16; c <= 26; c++) cells.push([c, 2]);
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

  function installPlate(col = 15, row = 1) {
    // The palette path: the armed palette item supplies the defId, and the request is
    // the one asteroidScreen.commitPlacement builds from `palette.selected` (the
    // screen reads item.id live; source 'player' is its Building-skill marker).
    const item = bankPlatePaletteItem();
    const request = { asteroidId: rock.id, defId: item.id, col, row, source: 'player' };
    const res = siteSys.installMachine(request);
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
    const runtime = createLineage({ state, spec, createdTick: state.tick, sourceEntityId: owner.id });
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
  assert.ok(def.cost && def.cost.cmdty_regocrete > 0, 'it has a material bill like its siblings');
  assert.ok(Array.isArray(def.modes) && def.modes.includes(def.defaultMode), 'facings are its modes');
  // Label, verb, price and glyph all ride the palette entry like its siblings' do.
  const item = bankPlatePaletteItem();
  assert.equal(item.unique, !!def.unique);
  // Every sibling machine row carries the same four fields — no special-cased plate.
  for (const row of PALETTE_ITEMS.filter((r) => r.kind === 'machine')) {
    const sibling = SITE_MACHINE_BY_ID.get(row.id);
    assert.ok(sibling && row.name === sibling.name && row.verb === sibling.verb
      && JSON.stringify(row.cost) === JSON.stringify(sibling.cost),
    `${row.id}: palette row mirrors its catalog def`);
  }
  // The yard ladder (dir.yard-ladder §1): rungs in build order carrying their ladder number,
  // then the unnumbered tail — Claim Spike, Cargo Port, Bank Plate. The ten rate-only
  // machines are gone from the palette (still in the catalog until the retire migration).
  const machineRows = PALETTE_ITEMS.filter((r) => r.kind === 'machine');
  const ladderRows = machineRows.filter((r) => r.ladder != null);
  assert.deepEqual(ladderRows.map((r) => r.ladder),
    [...ladderRows.map((r) => r.ladder)].sort((a, b) => a - b),
    'ladder rows are in ascending build order');
  for (const row of ladderRows) {
    assert.equal(row.ladder, SITE_MACHINE_BY_ID.get(row.id).ladder, `${row.id}: row carries its rung`);
  }
  assert.deepEqual(machineRows.slice(ladderRows.length).map((r) => r.id),
    ['sm_massline_core', 'sm_cargo_port', 'sm_bank_plate'],
    'the unnumbered tail follows the rungs in Spike, Cargo Port, Bank Plate order');
  for (const retired of ['sm_charge_press', 'sm_auto_drill', 'sm_relay', 'sm_cryo_condenser',
    'sm_radiator_mast', 'sm_coolant_loop', 'sm_seismic_brace', 'sm_capacitor_bank',
    'sm_battery_bank', 'sm_harmonic_resonator']) {
    assert.equal(PALETTE_ITEMS.find((r) => r.id === retired), undefined,
      `${retired}: retired from the palette`);
  }
  // Every ladder machine the catalog already carries has its key.
  for (const def of [...SITE_MACHINE_BY_ID.values()].filter((d) => d.ladder != null)) {
    assert.ok(machineRows.some((r) => r.id === def.id), `${def.id} (rung ${def.ladder}) has a key`);
  }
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

test('rotating the plate through its facings reflects at the new angle (clockwise, counterclockwise, away)', (t) => {
  const h = makeFixture(t);
  const { site, machine, plate } = h.installPlate();
  const square = h.faceGeometry(plate).n;

  const player = h.sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, collides: true,
  });
  h.state.playerId = player.id;

  for (const mode of ['cant_clockwise', 'cant_counterclockwise', 'away']) {
    const res = h.siteSys.setMachineMode(site.id, machine.id, mode);
    assert.equal(res.ok, true, `${mode}: ${res.reason}`);
    near(machine.orientation, bankPlateFacingOffset(mode), 1e-9);
    near(plate.data.siteBankPlate.orientation, machine.orientation, 1e-9);
    const { n, t: tangent, halfDepth, halfWidth } = h.faceGeometry(plate);
    assert.ok(Math.abs(n.x - square.x) > 0.3 || Math.abs(n.z - square.z) > 0.3,
      `${mode}: the live face turned with the facing`);
    assert.ok(halfWidth > 18, 'hit point stays on the slab');

    const incidence = 25 * Math.PI / 180;
    const vdir = h.incomingDir(n, tangent, incidence);
    const hitPoint = {
      x: plate.pos.x + tangent.x * 10 + n.x * halfDepth,
      z: plate.pos.z + tangent.z * 10 + n.z * halfDepth,
    };
    const { proj, speed } = h.fireBankShot(player, vdir, hitPoint);
    h.assertMirroredAtFace({ proj, speed }, vdir, n, `${mode} bank`);
    if (mode === 'away') {
      // The flipped face has the square face's plane: reflecting about -n traces the
      // same line as about n, so 'away' is pinned by its normal (opposite the square
      // face) and the mirror law above — not by a different outgoing line.
      near(n.x, -square.x, 1e-9);
      near(n.z, -square.z, 1e-9);
    } else {
      // And measurably not the square-face answer for the same incoming line.
      const oldAnswer = reflectVelocity({ x: vdir.x * speed, z: vdir.z * speed }, square);
      assert.ok(Math.hypot(proj.vel.x - oldAnswer.x, proj.vel.z - oldAnswer.z) > speed * 0.2,
        `${mode}: rotation changed the outgoing line`);
    }
  }
});

// The authored gate (src/core/physics.js, the sweep receipt normal): a foundry bank
// plate's face normal is swapped for the radial contact normal while the target is
// shielded — the shot banks off the shield bubble, not off the face. Material 'plate'
// still reflects and the ricochet budget still fires, so the round stays alive and
// finite; it just leaves along the radial mirror line. That is the existing Foundry
// behaviour the site plate inherits — pinned here as the real rule.
test('a shielded plate deflects radially off its shield bubble, alive and finite', (t) => {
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
  assert.ok(h.bounced.some((b) => b.projectileId === proj.id && b.targetId != null),
    'the shielded plate still banks the round (off the bubble)');

  // The receipt normal is the radial one: plate centre -> contact point.
  const radial = { x: hit.pos.x - plate.pos.x, z: hit.pos.z - plate.pos.z };
  const radialLen = Math.hypot(radial.x, radial.z);
  near(hit.normal.x, radial.x / radialLen, 1e-3);
  near(hit.normal.z, radial.z / radialLen, 1e-3);
  assert.ok(Math.abs(hit.normal.x - n.x) > 0.15 || Math.abs(hit.normal.z - n.z) > 0.15,
    'shielded receipt normal is not the plate face');

  // Alive, finite, speed preserved — and mirrored about the RADIAL normal, not the face.
  assert.equal(proj.alive, true, 'the bounced round survives');
  assert.ok(Number.isFinite(proj.vel.x) && Number.isFinite(proj.vel.z), 'velocity stays finite');
  const expected = reflectVelocity({ x: vdir.x * speed, z: vdir.z * speed }, hit.normal);
  near(proj.vel.x, expected.x, 0.5);
  near(proj.vel.z, expected.z, 0.5);
  near(Math.hypot(proj.vel.x, proj.vel.z), speed, 0.5);
  const faceMirror = reflectVelocity({ x: vdir.x * speed, z: vdir.z * speed }, n);
  assert.ok(Math.hypot(proj.vel.x - faceMirror.x, proj.vel.z - faceMirror.z) > speed * 0.1,
    'shielded plate does not send the round along the face mirror line');
});

test('the plate stands where its cell was picked: bearing follows the works cell, deterministically', (t) => {
  const bearingOf = (h, plate) =>
    Math.atan2(plate.pos.z - h.rock.pos.z, plate.pos.x - h.rock.pos.x);

  const h = makeFixture(t);
  const a = h.installPlate(15, 1);
  const b = h.installPlate(26, 2);

  for (const [placed, col, row] of [[a, 15, 1], [b, 26, 2]]) {
    near(placed.machine.exteriorBearingRad, cellBearingRad(col, row), 1e-9);
    near(placed.plate.data.siteBankPlate.bearingRad, cellBearingRad(col, row), 1e-9);
    near(bearingOf(h, placed.plate), cellBearingRad(col, row), 1e-9);
    near(Math.hypot(placed.plate.pos.x - h.rock.pos.x, placed.plate.pos.z - h.rock.pos.z),
      (h.rock.radius || 8) + 30, 1e-6);
  }
  // The two flight bearings differ by exactly their cells' polar angles.
  near(wrapRad(bearingOf(h, b.plate) - bearingOf(h, a.plate)),
    wrapRad(cellBearingRad(26, 2) - cellBearingRad(15, 1)), 1e-9);

  // Deterministic: the same cell in a fresh fixture lands on the same bearing.
  const h2 = makeFixture(t);
  const again = h2.installPlate(15, 1);
  near(bearingOf(h2, again.plate), bearingOf(h, a.plate), 1e-9);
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
  const installed = h.sys.installMachine({ asteroidId: 42, defId: bankPlatePaletteItem().id, col: 15, row: 1 });
  assert.ok(installed.ok, installed.reason);
  assert.equal(
    h.sys.setMachineMode(installed.siteId, installed.machineId, 'cant_counterclockwise').ok, true);

  const saved = JSON.parse(JSON.stringify(h.sys.serialize()));
  const savedMachine = saved.byId[installed.siteId].machines.find((m) => m.id === installed.machineId);
  near(savedMachine.orientation, bankPlateFacingOffset('cant_counterclockwise'), 1e-9);
  // The cell bearing written at install (15,1) is part of the durable record.
  near(savedMachine.exteriorBearingRad, cellBearingRad(15, 1), 1e-9);

  // Round trip: the restored record keeps mode and orientation.
  const restored = makeSitesHarness();
  restored.sys.deserialize(saved);
  const restoredMachine = restored.sys.getSite(installed.siteId)
    .machines.find((m) => m.id === installed.machineId);
  assert.equal(restoredMachine.mode, 'cant_counterclockwise');
  near(restoredMachine.orientation, bankPlateFacingOffset('cant_counterclockwise'), 1e-9);
  near(restoredMachine.exteriorBearingRad, cellBearingRad(15, 1), 1e-9);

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

  // A pre-bearing record keeps its position: normalize must NOT synthesize the field
  // from the cell, and the exterior body falls back to the old hash bearing exactly.
  const legacyBearing = JSON.parse(JSON.stringify(saved));
  delete legacyBearing.byId[installed.siteId].machines
    .find((m) => m.id === installed.machineId).exteriorBearingRad;
  const legacyBearingRestored = makeSitesHarness();
  legacyBearingRestored.entities.set(42, {
    id: 42, type: 'asteroid', alive: true, pos: { x: 120, z: -40 }, radius: 9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_1' },
  });
  legacyBearingRestored.sys.deserialize(legacyBearing);
  const legacySite = legacyBearingRestored.sys.getSite(installed.siteId);
  const legacyMachine = legacySite.machines.find((m) => m.id === installed.machineId);
  assert.ok(!('exteriorBearingRad' in legacyMachine), 'legacy record gains no bearing on load');
  const legacyPlate = legacyBearingRestored.sys._ensureBankPlate(legacySite, legacyMachine);
  assert.ok(legacyPlate, 'legacy plate still materializes');
  const hashBearing = (hash32(installed.siteId, installed.machineId) % 628) / 100;
  near(Math.atan2(legacyPlate.pos.z - (-40), legacyPlate.pos.x - 120), hashBearing, 1e-9);
  near(Math.hypot(legacyPlate.pos.x - 120, legacyPlate.pos.z - (-40)), 9 + 30, 1e-6);

  // A corrupt bearing is dropped on load (hash fallback), never trusted or repaired
  // into the cell bearing.
  const corrupt = JSON.parse(JSON.stringify(saved));
  corrupt.byId[installed.siteId].machines
    .find((m) => m.id === installed.machineId).exteriorBearingRad = 'north';
  const corruptRestored = makeSitesHarness();
  corruptRestored.sys.deserialize(corrupt);
  assert.ok(!('exteriorBearingRad' in corruptRestored.sys.getSite(installed.siteId)
    .machines.find((m) => m.id === installed.machineId)), 'corrupt bearing dropped on load');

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
