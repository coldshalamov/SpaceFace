// Row 493 (CRAFT-POWERS): holding a power's key outlines every body letting go will move, with its
// predicted path, in that power's colour. These tests hold the preview to the owners' truth — the
// prediction against the real release — and to being read-only.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { fields, radialFieldDeployCenter } from '../src/systems/fields.js';
import { physics } from '../src/core/physics.js';
import { bombs } from '../src/systems/bombs.js';
import { FIELD_DEFS } from '../src/data/fields.js';
import { IMPULSE_CHARGES } from '../src/data/impulseCharges.js';
import { BOMB_DEFS } from '../src/data/bombs.js';
import { massSeedLaunchPlan } from '../src/systems/massSeed.js';
import {
  BOMB_PROPULSION_DIALS as systemChargeDials,
  chargeThrowPlan as systemChargeThrowPlan,
} from '../src/systems/impulseCharges.js';
import {
  BOMB_PROPULSION_DIALS as previewChargeDials,
  chargeThrowPlan as previewChargeThrowPlan,
} from '../src/data/impulseChargeReadModel.js';
import { getAsteroidFieldRock, insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import * as THREE from '../vendor/three.module.js';
import { createPowerPreview } from '../src/render/powerPreview.js';
import { captureEntitySelection } from '../src/ui/sim/stableSelection.js';
import { POWER_VERBS, setHeldPower } from '../src/systems/powerVerbs.js';
import {
  POWER_PREVIEW_RANGE, POWER_PREVIEW_TINT, powerHeld, powerPreviewPlan,
} from '../src/data/powerPreview.js';

function boot({ withPhysics = false } = {}) {
  const sim = createSimulation({ seed: 4930, bus: createBus(), systems: withPhysics ? [fields, physics] : [fields] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 200, hullMax: 200,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  return { sim, state, player };
}

function body(sim, x, z, { mass = 2, type = 'wreck', radius = 4, team = 9 } = {}) {
  return sim.spawn({
    type, team, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius, collides: true,
    hull: 40, hullMax: 40,
    physicsBody: { schemaVersion: 1, radius, mass, inertiaY: 4, dynamic: true, ccd: false, material: 'debris', revision: 0 },
    data: { majorDebris: true },
  });
}

test('charge deployment and preview keep one canonical read-only plan binding', () => {
  assert.strictEqual(previewChargeThrowPlan, systemChargeThrowPlan);
  assert.strictEqual(previewChargeDials, systemChargeDials);

  const state = {
    input: { actions: {}, aimAngle: Math.PI / 3 },
    player: { activeShipIndex: 0, ownedShips: [{ fittings: [] }], researchedNodes: [] },
    entities: new Map(),
  };
  const player = { pos: { x: 4, z: -3 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  assert.deepEqual(previewChargeThrowPlan(state, player), systemChargeThrowPlan(state, player));
});

const ids = (plan) => plan.moves.map((m) => m.id);

test('every power has its own tint and a reach; powerHeld reads the input grip, then a held flag', () => {
  for (const p of POWER_VERBS) {
    assert.ok(POWER_PREVIEW_TINT[p], `tint for ${p}`);
    assert.ok(POWER_PREVIEW_RANGE[p] > 0, `reach for ${p}`);
  }
  assert.equal(new Set(Object.values(POWER_PREVIEW_TINT)).size, 5, 'one colour each');
  const state = { input: { actions: {} }, settings: { gameplay: { powerFire: 'aim' } } };
  assert.equal(powerHeld(state), null);
  setHeldPower(state, 'pin');
  assert.equal(powerHeld(state), 'pin', 'input.js publishes the newest grip');
  setHeldPower(state, null);
  state.input.actions.pull = { held: true };
  assert.equal(powerHeld(state), 'pull', 'a merged held flag still reads');
  assert.equal(powerPreviewPlan(state, 'pull'), null, 'no ship, no plan');
});

test('a Pull predicts where each body its well moves will be, and the release puts them there', async () => {
  await (async () => {
    const t = boot({ withPhysics: true });
    t.state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    const physicsSys = t.sim.registry.get('physics');
    assert.equal(await physicsSys.prepareBackend(t.state), true, 'rapier-dynamic headless');
    try {
      // Two loose bodies far apart in the ring (no collision inside the window), one outside it.
      const a = body(t.sim, 230, -60, { mass: 2 });
      const b = body(t.sim, 150, 90, { mass: 6 });
      const outside = body(t.sim, 460, 0, { mass: 2 });
      for (let i = 0; i < 3; i++) t.sim.step();
      t.state.input.aimWorld = { x: 210, z: 0 };
      const plan = powerPreviewPlan(t.state, 'pull', { registry: t.sim.registry });
      assert.equal(plan.power, 'pull');
      assert.equal(plan.tint, 'amber');
      assert.equal(plan.blocked, null);
      const centre = radialFieldDeployCenter('well', t.player, t.state);
      assert.deepEqual(plan.center, centre, 'the preview places the well where the press will');
      assert.deepEqual(plan.areas[0], { kind: 'ring', role: 'field', x: centre.x, z: centre.z, r: FIELD_DEFS.well.radius });
      assert.ok(ids(plan).includes(a.id) && ids(plan).includes(b.id));
      assert.ok(!ids(plan).includes(outside.id), 'a body outside the ring is not outlined');
      assert.ok(!ids(plan).includes(t.player.id), 'the pilot flies their own ship');

      t.state.input.actions.deployWell = true;
      const steps = 24; // 0.4 s: path point 4 (one per 0.1 s); V2's yank stacks the pack by ~0.8 s, so they would collide after
      for (let i = 0; i < steps; i++) { t.sim.step(); t.state.input.actions.deployWell = false; }
      const deployed = (t.state.fields.snapshot || []).find((f) => f.kind === 'well');
      assert.ok(deployed, 'the release deployed the well');
      assert.ok(Math.hypot(deployed.center.x - centre.x, deployed.center.z - centre.z) < 1e-9);
      for (const e of [a, b]) {
        const m = plan.moves.find((row) => row.id === e.id);
        const px = m.path[8], pz = m.path[9];
        const moved = Math.hypot(e.pos.x - m.x, e.pos.z - m.z);
        const err = Math.hypot(e.pos.x - px, e.pos.z - pz);
        assert.ok(moved > 10, `body ${e.id} really moved (${moved.toFixed(1)} WU)`);
        assert.ok(err < 1.5, `body ${e.id}: predicted within 1.5 WU of the real release (off by ${err.toFixed(2)})`);
      }
    } finally {
      if (typeof physicsSys._disableSg02DynamicAuthority === 'function') physicsSys._disableSg02DynamicAuthority();
    }
  })();
});

test('a dropped drift bomb previews the craft that sets it off, where it goes off, and every shove', () => {
  const state = createGameState(47);
  state.mode = 'flight';
  state.simTime = 0;
  state.playerId = 1;
  const player = { id: 1, type: 'ship', alive: true, team: 0, mass: 32, radius: 6, rot: 0, pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 } };
  state.entities.set(1, player);
  state.entityList = [player];
  const bus = createBus();
  const impulses = [];
  const detonated = [];
  bus.on('bombs:detonated', (p) => detonated.push({ ...p, t: state.simTime }));
  let nextId = 50;
  const system = Object.create(bombs);
  system.init({
    state, bus,
    helpers: {
      spawnEntity(spec) {
        const e = { id: nextId++, alive: true, hull: 1, hullMax: 1, ...spec };
        state.entities.set(e.id, e); state.entityList.push(e); return e;
      },
      routeCombatDamage() { return { ok: true }; },
      combatPhysics: { applyImpulse(req) { impulses.push(req); return true; } },
    },
  });
  const rack = state.bombs.rack.cells;
  const free = rack.findIndex((c) => !c || !c.count);
  rack[free >= 0 ? free : 0] = { id: 'bomb_frag', count: BOMB_DEFS.bomb_frag.magazine };
  state.bombs.selectedId = 'bomb_frag';
  const add = (e) => { state.entities.set(e.id, e); state.entityList.push(e); return e; };
  const hostile = add({ id: 2, type: 'ship', alive: true, team: 1, mass: 32, radius: 8, rot: 0, pos: { x: 120, z: 10 }, vel: { x: 0, z: 0 } });
  const wreck = add({ id: 3, type: 'wreck', alive: true, team: 9, mass: 4, radius: 4, rot: 0, pos: { x: 95, z: -35 }, vel: { x: 0, z: 0 } });

  const plan = powerPreviewPlan(state, 'bomb');
  assert.equal(plan.tint, 'orange');
  assert.equal(plan.blocked, null);
  assert.ok(plan.moves.some((m) => m.id === hostile.id && m.trigger === true), 'the hostile sets it off');
  state.input.actions = { dropBomb: true };
  for (let i = 0; i < 600 && !detonated.length; i++) { state.simTime += 1 / 60; state.tick += 1; system.update(1 / 60, state); }
  const det = detonated[0];
  assert.equal(det.trigger, 'proximity');
  assert.ok(Math.hypot(det.pos.x - plan.center.x, det.pos.z - plan.center.z) < 1e-6, 'it goes off where the preview said');
  assert.ok(Math.abs(det.t - plan.etaS) < 1 / 30, 'and when');
  for (const e of [hostile, wreck]) {
    const m = plan.moves.find((row) => row.id === e.id);
    const req = impulses.find((r) => r.entityId === e.id);
    assert.ok(m && req, `body ${e.id} is outlined and shoved`);
    const n = m.path.length;
    const dvx = (m.path[n - 2] - m.path[n - 4]) / 0.6, dvz = (m.path[n - 1] - m.path[n - 3]) / 0.6;
    const mass = (e.physicsBody && e.physicsBody.mass) || e.mass;
    assert.ok(Math.abs(dvx - req.impulse.x / mass) < 1e-6 && Math.abs(dvz - req.impulse.z / mass) < 1e-6,
      `body ${e.id}: the arrow is the shove the blast delivers`);
  }
  assert.ok(plan.moves.some((m) => m.id === player.id), 'your own blast shoves you too, and the preview says so');
});

test('the preview is read-only: holding a key changes nothing the simulation reads', () => {
  const t = boot();
  const near = body(t.sim, 200, 30, { mass: 2 });
  body(t.sim, 60, 0, { type: 'ship', team: 1, radius: 8, mass: 30 });
  t.sim.step();
  // A dormant field rock inside the well: a resolved body spec would give it a `physicsBody`,
  // and the massline obstruction test reads that radius over the collider rule.
  const rec = insertAsteroidFieldRock(t.state, { pos: { x: 210, z: -20 }, radius: 9, data: { typeId: 'rock_common' } });
  assert.equal('physicsBody' in rec, false);
  t.state.input.aimWorld = { x: 210, z: 0 };
  t.state.player.cargo = { items: { cmdty_impulse_charge: 2 } };
  const fingerprint = () => JSON.stringify({
    tick: t.state.tick,
    next: t.state.nextEntityId,
    count: t.state.entities.size,
    bodies: [...t.state.entities.values()].map((e) => [e.id, e.pos, e.vel, e.physicsBody, e.alive]),
    rock: Object.keys(getAsteroidFieldRock(t.state, rec.id)).sort(),
    fields: (t.state.fields.snapshot || []).length,
    actions: t.state.input.actions,
  });
  const before = fingerprint();
  for (const p of POWER_VERBS) powerPreviewPlan(t.state, p);
  assert.equal(fingerprint(), before);
  assert.equal('physicsBody' in getAsteroidFieldRock(t.state, rec.id), false, 'the dormant rock is untouched');
  assert.ok(near.alive);
});

function previewQuads(view, hex) {
  const { attributes: { color, position }, drawRange } = view.group.children[0].geometry;
  const rgb = new THREE.Color();
  const rows = [];
  for (let q = 0; q < drawRange.count / 6; q++) {
    const i = q * 4;
    if (rgb.fromBufferAttribute(color, i).getHex() === hex) rows.push({
      alpha: color.getW(i), x: position.getX(i), z: position.getZ(i),
      width: Math.hypot(position.getX(i) - position.getX(i + 3), position.getZ(i) - position.getZ(i + 3)),
    });
  }
  return rows;
}

test('a crowded Pull submits paths, arrowheads and ticks in a single bounded draw', () => {
  const { sim, state } = boot();
  const scene = new THREE.Scene();
  const view = createPowerPreview({ THREE, scene });
  try {
    for (let i = 0; i < 24; i++) body(sim, 145 + i * 5, 45);
    sim.step();
    state.input.aimWorld = { x: 210, z: 0 };
    const plan = powerPreviewPlan(state, 'pull', { registry: sim.registry });
    assert.equal(plan.moves.length, 24);
    view.update(plan, null, state);
    assert.equal(view.group.children.length, 1);
    const [{ geometry, material }] = view.group.children;
    assert.ok(material.forceSinglePass && material.depthTest && !material.depthWrite);
    const { position, color } = geometry.attributes;
    const vertexCount = geometry.drawRange.count / 6 * 4;
    assert.ok(vertexCount > plan.moves.length * 16 * 4, 'more than the four corner ticks on each body');
    assert.equal(position.updateRanges[0].count, vertexCount * 3);
    assert.equal(color.updateRanges[0].count, vertexCount * 4);
    assert.ok(vertexCount <= position.count);
    const firstX = position.getX(0);
    state.entities.get(plan.moves[0].id).pos.x += 13;
    view.update(plan, (x, z, out) => { out.x = x - 100; out.z = z; }, state);
    assert.ok(Math.abs(position.getX(0) - firstX + 87) < 1e-4, 'ticks follow the live body under an origin shift');
    assert.strictEqual(position, geometry.attributes.position);
    assert.strictEqual(color, geometry.attributes.color);
    view.update(null);
    assert.equal(geometry.drawRange.count, 0);
    assert.equal(view.group.visible, false);
  } finally {
    view.dispose();
    sim.dispose();
  }
  assert.equal(scene.children.length, 0);
});

test('Furnace Frag previews mark a kinematic Casket in the blast and clear the mark at a safe edge', () => {
  const { sim, state } = boot();
  const view = createPowerPreview({ THREE, scene: new THREE.Scene() });
  try {
    state.world.currentSectorId = 'sector_ceres_belt';
    state.ui.trackedMissionId = 'furnace';
    const job = { id: 'furnace', status: 'active', storyTag: 'campaign47a:b1:infested',
      destSectorId: 'sector_ceres_belt', objectiveProgress: 1, objectiveTarget: 4,
      params: { furnaceWorksiteVersion: 1, furnaceFeedsNeeded: 3 } };
    state.missions.active = [job];
    state.bombs = { selectedId: 'bomb_frag', rack: { cells: [{ id: 'bomb_frag', count: 3 }] } };
    const base = powerPreviewPlan(state, 'bomb');
    const worm = sim.spawn({ type: 'fauna', alive: true, physicsBody: false, collides: false,
      radius: 12, hull: 60, pos: { x: base.center.x + base.radius + 11, z: base.center.z },
      data: { ecology: { speciesId: 'casket_worm', siteId: 'closed_refinery' } } });
    const hazards = plan => plan.areas.filter(area => area.role === 'casket-risk');
    const threatened = powerPreviewPlan(state, 'bomb');
    assert.equal(hazards(threatened).length, 1);
    assert.ok(!threatened.moves.some(row => row.id === worm.id), 'damage is separate from motion');
    view.update(threatened);
    const red = () => previewQuads(view, 0xe04836);
    const [{ x, z, r }] = hazards(threatened);
    const tips = red().filter(q => q.width === 0);
    assert.equal(tips.length, 8, 'the warning draws four ticks for each of the two outlines');
    for (const tip of tips) {
      const radius = tip.alpha === Math.fround(0.92) ? r : r + 3;
      assert.ok(Math.abs(Math.hypot(tip.x - x, tip.z - z) - radius) < 0.001);
    }
    assert.equal(worm.hull, 60);

    worm.pos.x = base.center.x + base.radius + worm.radius;
    const clear = powerPreviewPlan(state, 'bomb');
    assert.deepEqual(hazards(clear), []);
    view.update(clear);
    assert.equal(red().length, 0);
    assert.ok(clear.areas.some(area => area.role === 'blast'));

    worm.pos.x -= 1;
    state.ui.trackedMissionId = 'different-job';
    assert.deepEqual(hazards(powerPreviewPlan(state, 'bomb')), []);
    state.ui.trackedMissionId = job.id;
    state.bombs = { selectedId: 'bomb_goo', rack: { cells: [{ id: 'bomb_goo', count: 3 }] } };
    assert.deepEqual(hazards(powerPreviewPlan(state, 'bomb')), []);
  } finally {
    view.dispose();
    sim.dispose();
  }
});

test('Furnace Frag warns when the marked mite can move out before the fuze', () => {
  const { sim, state, player } = boot();
  const view = createPowerPreview({ THREE, scene: new THREE.Scene() });
  try {
    state.world.currentSectorId = 'sector_ceres_belt';
    state.ui.trackedMissionId = 'furnace';
    state.missions.active = [{ id: 'furnace', status: 'active', storyTag: 'campaign47a:b1:infested',
      destSectorId: 'sector_ceres_belt', objectiveProgress: 1, objectiveTarget: 4,
      params: { furnaceWorksiteVersion: 1, furnaceFeedsNeeded: 3 } }];
    state.bombs = { selectedId: 'bomb_frag', rack: { cells: [{ id: 'bomb_frag', count: 3 }] } };
    const mite = sim.spawn({ type: 'fauna', physicsBody: false, collides: false,
      radius: 4, hull: 60, pos: { x: 1, z: 0 }, data: { ecology: {
        speciesId: 'suture_mite', siteId: 'closed_refinery', faunaKey: 'closed_refinery:suture_mite:1',
      } } });
    state.nav.waypoint = { kind: 'mission', missionId: 'furnace', targetEntityId: mite.id,
      stable: captureEntitySelection(mite) };
    player.radius = 14;
    const releases = [
      // Current pose looked close in the headed release. The final marker before the blast
      // was outside its footprint. Coordinates and velocity are from that release receipt.
      { pilot: [-10697.61, 9994.01], velocity: [-5.70, -25.39], mite: [-10729.53, 9969.47],
        nearFuze: [-10730.43, 10013.43], inBlast: false },
      // The same live goal on the worker release moved farther and crossed the footprint.
      { pilot: [-10669.02, 10048.38], velocity: [20.33, -8.35], mite: [-10680.12, 10009.95],
        nearFuze: [-10561.68, 9999.76], inBlast: true },
    ];
    for (const { pilot, velocity, mite: pose, nearFuze, inBlast } of releases) {
      [player.pos.x, player.pos.z] = pilot;
      [player.vel.x, player.vel.z] = velocity;
      [mite.pos.x, mite.pos.z] = pose;
      const plan = powerPreviewPlan(state, 'bomb');
      const blast = plan.areas.find(area => area.role === 'blast');
      assert.ok(Math.hypot(blast.x - pose[0], blast.z - pose[1]) < blast.r + mite.radius);
      assert.equal(Math.hypot(blast.x - nearFuze[0], blast.z - nearFuze[1]) < blast.r + mite.radius, inBlast);
      const advisory = plan.areas.find(area => area.role === 'mite-motion');
      assert.ok(advisory, 'current pose overlap alone cannot confirm either six-second release');
      assert.equal(advisory.reach, 180);
      assert.ok(Math.hypot(pose[0] - nearFuze[0], pose[1] - nearFuze[1]) < advisory.reach);
      assert.ok(advisory.r < 20, 'the warning stays close to the marked body');
      assert.equal(plan.blocked, null, 'an uncertain launch still fires normally');
      view.update(plan);
      const white = previewQuads(view, 0xf4f1e8);
      assert.equal(white.filter(q => q.width === 0).length, 4, 'the dashed outline leaves four gaps');
      assert.ok(white.some(q => q.width > 0.9), 'the dashed outline also draws a visible stroke');
    }
    state.nav.waypoint.stable = { ...state.nav.waypoint.stable,
      stamp: { ...state.nav.waypoint.stable.stamp, occupantGeneration: mite.occupantGeneration + 1 } };
    assert.ok(!powerPreviewPlan(state, 'bomb').areas.some(area => area.role === 'mite-motion'), 'a stale life cannot borrow the marker');
  } finally {
    view.dispose();
    sim.dispose();
  }
});

test('R17: Shove previews the repulsor only; Bomb previews armed charge detonation', () => {
  const t = boot();
  const rock = body(t.sim, 300, 10, { mass: 3 });
  const charge = t.sim.spawn({
    type: 'charge', team: 0, pos: { x: 280, z: 0 }, vel: { x: 0, z: 0 }, radius: 1.2, mass: 0.5,
    data: { armed: true, chargeId: 'charge_standard', ownerId: t.player.id, hostId: null },
  });
  const inRepulsor = body(t.sim, 60, 0, { mass: 2 });
  t.sim.step();
  const shovePlan = powerPreviewPlan(t.state, 'shove');
  assert.equal(shovePlan.tint, 'red');
  const field = shovePlan.areas.find((a) => a.role === 'field');
  assert.deepEqual([field.x, field.z, field.r], [t.player.pos.x, t.player.pos.z, FIELD_DEFS.repulsor.radius]);
  assert.equal(shovePlan.areas.some((a) => a.role === 'blast'), false, 'R17: Shove never previews ordnance blasts');
  const shoved = shovePlan.moves.find((m) => m.id === inRepulsor.id);
  assert.ok(shoved && shoved.toX > shoved.x, 'the repulsor pushes outward from the ship');
  assert.equal(ids(shovePlan).includes(rock.id), false);

  // R17: Bomb previews the armed blast and kicks while ordnance is armed out there.
  const detonatePlan = powerPreviewPlan(t.state, 'bomb');
  const blast = detonatePlan.areas.find((a) => a.role === 'blast');
  assert.deepEqual([blast.x, blast.z, blast.r], [280, 0, IMPULSE_CHARGES.charge_standard.radius]);
  const pushed = detonatePlan.moves.find((m) => m.id === rock.id);
  assert.ok(pushed && pushed.toX > pushed.x, 'the armed charge throws the rock away from itself');

  // Recharging Shove is blocked even when a charge is armed (Shove no longer detonates).
  t.state.fields.cooldowns.repulsor = t.state.simTime + 4;
  const cooling = powerPreviewPlan(t.state, 'shove');
  assert.ok(cooling.blocked, 'recharging repulsor is blocked');
  assert.equal(cooling.moves.length, 0);
  assert.deepEqual(cooling.areas.map((a) => a.role), ['field'], 'the ring still shows, drawn dim');
  // Bomb still previews detonation while Shove recharges.
  assert.equal(powerPreviewPlan(t.state, 'bomb').blocked, null);
  charge.alive = false;
  t.sim.step();
});

test('Pin draws its flight and lock ring and outlines nothing; a recharging seed is blocked', () => {
  const t = boot();
  body(t.sim, 200, 0, { mass: 2 });
  t.sim.step();
  t.state.input.aimWorld = { x: 400, z: 0 };
  const plan = powerPreviewPlan(t.state, 'pin');
  const launch = massSeedLaunchPlan(t.player, t.state);
  assert.equal(plan.tint, 'blue');
  assert.deepEqual(plan.areas[0].points, [launch.spawnPos.x, launch.spawnPos.z, launch.lockPos.x, launch.lockPos.z]);
  assert.deepEqual(plan.areas[1], { kind: 'ring', role: 'lock', x: launch.lockPos.x, z: launch.lockPos.z, r: FIELD_DEFS.seed.radius });
  assert.equal(plan.moves.length, 0, 'the anchor moves nothing; the Line latches to it');
  t.state.player.massSeed = { cooldownUntil: t.state.simTime + 5 };
  assert.match(powerPreviewPlan(t.state, 'pin').blocked, /Recharging/);
});

test('Bomb preview puts two arrows along the taut Rope and clears them on slack', () => {
  const { state, player, sim } = boot();
  const view = createPowerPreview({ THREE, scene: new THREE.Scene() });
  try {
    const load = body(sim, 90, 0, { type: 'asteroid', radius: 8 });
    sim.step();
    state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
    state.player.cargo = { items: { cmdty_impulse_charge: 1 } };
    state.player.tether = { active: true, phase: 'loaded', targetId: load.id, attachmentId: 'rope' };
    state.combat ??= {};
    state.combat.attachments = { byId: { rope: { state: 'active', ownerId: player.id, targetId: load.id,
      ownerGeneration: player.occupantGeneration, targetGeneration: load.occupantGeneration } } };
    state.input.aimIntentActive = true;
    state.input.aimWorld = { ...load.pos };
    const draw = () => {
      const plan = powerPreviewPlan(state, 'bomb');
      assert.equal(plan.host?.id, load.id);
      view.update(plan, null, state);
      assert.equal(view.group.children.length, 1);
      return view.group.children[0].geometry.drawRange.count;
    };
    const riding = draw();
    state.player.tether.phase = 'slack';
    assert.equal(riding, draw() + 12);
  } finally { view.dispose(); sim.dispose(); }
});

test('Bomb with a charge aboard draws the throw to the hull it will stick to; pressing Bomb again detonates it', () => {
  const t = boot();
  const target = body(t.sim, 90, 0, { type: 'ship', team: 1, radius: 8, mass: 30 });
  t.sim.step();
  t.state.player.cargo = { items: { cmdty_impulse_charge: 2 } };
  t.state.input.aimWorld = { x: 300, z: 0 };
  const plan = powerPreviewPlan(t.state, 'bomb');
  assert.equal(plan.blocked, null);
  assert.equal(plan.host && plan.host.id, target.id, 'the plate sticks to the hull on its line');
  assert.equal(plan.moves.length, 0, 'a throw moves nothing until detonated');
  assert.match(plan.note, /press Bomb again to detonate/i);
  const armed = plan.areas.find((a) => a.role === 'armed');
  assert.equal(armed.r, IMPULSE_CHARGES.charge_standard.radius);
  assert.ok(Math.hypot(armed.x - target.pos.x, armed.z - target.pos.z) <= 8 + 1.2 + 6 + 2.1, 'the blast ring sits at the stick point');
  t.state.player.cargo.items.cmdty_impulse_charge = 0;
  t.state.bombs = { selectedId: null, rack: { cells: [] } };
  assert.ok(powerPreviewPlan(t.state, 'bomb').blocked, 'an empty bay and no charge: nothing to release');
});

test('Rig outlines what the Plow will take into its pocket; an open Plow shows its load leaving along the nose', () => {
  const t = boot();
  const ahead = body(t.sim, 120, 0, { mass: 2 });
  const behind = body(t.sim, -120, 0, { mass: 2 });
  t.sim.step();
  const plan = powerPreviewPlan(t.state, 'rig');
  assert.equal(plan.tint, 'white');
  assert.equal(plan.areas[0].kind, 'wedge');
  assert.ok(ids(plan).includes(ahead.id) && !ids(plan).includes(behind.id));
  // The Plow takes a light loose body into its pocket (plow.plowPlan); it is not pushed along the
  // nose until the second press launches the load. The preview reads the same plan as the live scan.
  const m = plan.moves.find((row) => row.id === ahead.id);
  assert.equal(m.effect, 'capture', 'a light body ahead is taken into the pocket, not pushed along the nose');
  const px = t.player.pos.x, pz = t.player.pos.z;
  t.state.input.actions.toggleClearingCone = true;
  t.sim.step();
  const slot = t.state.fields.plow.held.find((r) => r.id === ahead.id);
  assert.ok(slot, 'opening the Plow takes the body the preview said it would take');
  assert.ok(Math.abs(m.toX - (px + slot.f)) < 1e-6 && Math.abs(m.toZ - (pz + slot.l)) < 1e-6,
    'the previewed pocket slot is the slot the live Plow holds it in');
  const fold = powerPreviewPlan(t.state, 'rig');
  assert.equal(fold.areas[0].role, 'fold');
  assert.match(fold.note, /Holding 1.*press again to launch/i);
  assert.deepEqual(fold.moves.map((row) => row.id), [ahead.id], 'only the held load moves on the folding press');
  assert.equal(fold.moves[0].effect, 'launch');
  assert.ok(fold.moves[0].toX > fold.moves[0].x, 'the held load leaves along the nose');
});

test('a Pull grips the locked target three times as hard, and a heavy hull reads as shrugging', () => {
  const t = boot();
  const marked = body(t.sim, 210, 120, { mass: 6 });
  const twin = body(t.sim, 210, -120, { mass: 6 });
  // Heavy HULLS shrug by mass; loose rocks and wrecks couple by size (couplingScale).
  const heavy = body(t.sim, 300, 0, { type: 'ship', mass: 4000, radius: 14 });
  t.sim.step();
  t.state.player.targetId = marked.id;
  t.state.input.aimWorld = { x: 210, z: 0 };
  const plan = powerPreviewPlan(t.state, 'pull');
  const rowOf = (e) => plan.moves.find((m) => m.id === e.id);
  const travel = (m) => Math.hypot(m.toX - m.x, m.toZ - m.z);
  assert.equal(rowOf(marked).marked, true);
  assert.equal(rowOf(twin).marked, false);
  // EC-G18 one feel: the yank pulls both bodies all the way in, so compare the grip early —
  // where each is 0.2 s into the press (path point 2, one per 0.1 s) — not where both end up.
  // (V2 is the only powers physics, W-1 2026-12-06: the flat-falloff yank saturates by 0.3 s.)
  const early = (m) => Math.hypot(m.path[4] - m.x, m.path[5] - m.z);
  assert.ok(early(rowOf(marked)) > early(rowOf(twin)) * 1.2, 'the gravity mark grips harder (the V2 yank is already near the acceleration cap, so the mark reads as ~1.3x early)');
  assert.equal(rowOf(heavy).shrug, true);
  assert.equal(rowOf(twin).shrug, false);
});

test('a recharging Pull is drawn dim and outlines nothing; the plan is deterministic and capped', () => {
  const t = boot();
  for (let i = 0; i < 40; i++) body(t.sim, 120 + (i % 8) * 18, -70 + Math.floor(i / 8) * 35, { mass: 2 });
  t.sim.step();
  t.state.input.aimWorld = { x: 190, z: 0 };
  const a = powerPreviewPlan(t.state, 'pull');
  const b = powerPreviewPlan(t.state, 'pull');
  assert.equal(a.moves.length, 24, 'the 24 bodies nearest the well');
  assert.deepEqual(ids(a), ids(b));
  const d = (m) => Math.hypot(m.x - a.center.x, m.z - a.center.z);
  for (let i = 1; i < a.moves.length; i++) assert.ok(d(a.moves[i]) >= d(a.moves[i - 1]) - 1e-9, 'nearest first');
  t.state.fields.cooldowns.well = t.state.simTime + 2.5;
  const cooling = powerPreviewPlan(t.state, 'pull');
  assert.equal(cooling.blocked, 'Recharging — 3s');
  assert.equal(cooling.moves.length, 0);
  assert.equal(cooling.areas.length, 1, 'the ring still shows where it would land');
  assert.ok(SIM_DT > 0);
});
