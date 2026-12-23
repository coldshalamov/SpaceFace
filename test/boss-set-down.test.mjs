import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import {
  BOSS_SET_DOWN,
  bossSetDownSample,
  createShipMicroMotionTracker,
} from '../src/render/shipMicroMotion.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

function mockMesh() {
  return {
    visible: true,
    userData: {
      hull: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: {
          x: 1,
          y: 1,
          z: 1,
          set(x, y, z) { this.x = x; this.y = y; this.z = z; },
        },
      },
    },
  };
}

function makeBoss(id = 50, overrides = {}) {
  return {
    id,
    mass: 900,
    radius: 40,
    rot: 0,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    flags: {},
    type: 'ship',
    ...overrides,
  };
}

test('bossSetDownSample shapes drop, contact, catches, family timing, and reduced motion', () => {
  const out = { scale: 0, pitch: 0, roll: 0, lift: 0, done: false };
  const crane = BOSS_SET_DOWN.capital_boss_crane;

  bossSetDownSample(0, crane, false, out);
  near(out.scale, 1.10);
  near(out.pitch, 0);
  near(out.roll, 0);
  near(out.lift, crane.liftWu);
  assert.equal(out.done, false);

  bossSetDownSample(0.26, crane, false, out);
  near(out.scale, 1.10 - 0.13 * 0.25);
  near(out.pitch, -(3 * Math.PI / 180) * 0.25);
  near(out.lift, crane.liftWu * 0.75);
  assert.equal(out.done, false);

  bossSetDownSample(0.52, crane, false, out);
  near(out.scale, 0.97);
  near(out.pitch, -(3 * Math.PI / 180));
  near(out.lift, 0);
  assert.equal(out.done, false);

  bossSetDownSample(0.52 + 0.045, crane, false, out);
  near(out.scale, 1.015);
  near(out.lift, 0);
  assert.equal(out.done, false);

  bossSetDownSample(0.52 + 0.135, crane, false, out);
  near(out.scale, 1.012);
  near(out.lift, 0);
  assert.equal(out.done, false);

  bossSetDownSample(0.52 + 0.18 + 0.001, crane, false, out);
  assert.equal(out.scale, 1);
  assert.equal(out.pitch, 0);
  assert.equal(out.roll, 0);
  assert.equal(out.lift, 0);
  assert.equal(out.done, true);

  bossSetDownSample(0.26, crane, true, out);
  assert.equal(out.scale, 1);
  assert.equal(out.pitch, 0);
  assert.equal(out.roll, 0);
  assert.equal(out.lift, 0);
  assert.equal(out.done, false);

  bossSetDownSample(-0.1, crane, false, out);
  assert.equal(out.done, true);
  bossSetDownSample(Number.NaN, crane, false, out);
  assert.equal(out.done, true);

  // Family timing and mass hierarchy.
  assert.ok(BOSS_SET_DOWN.capital_boss_foreman.dropS < BOSS_SET_DOWN.capital_boss_regent.dropS);
  assert.ok(BOSS_SET_DOWN.capital_boss_regent.dropS < BOSS_SET_DOWN.capital_boss_crane.dropS);
  assert.ok(BOSS_SET_DOWN.capital_boss_crane.dropS < BOSS_SET_DOWN.capital_boss_anvil.dropS);
  assert.equal(BOSS_SET_DOWN.capital_boss_foreman.catches, 1);
  assert.equal(BOSS_SET_DOWN.capital_boss_anvil.catches, 3);
  assert.equal(BOSS_SET_DOWN.capital_boss_hive_hulk.catches, 3);

  bossSetDownSample(BOSS_SET_DOWN.capital_boss_anvil.dropS + 2 * 0.09 + 0.045, BOSS_SET_DOWN.capital_boss_anvil, false, out);
  near(out.scale, 1.005);

  const foremanPos = { scale: 0, pitch: 0, roll: 0, lift: 0, done: false };
  const foremanNeg = { scale: 0, pitch: 0, roll: 0, lift: 0, done: false };
  bossSetDownSample(0.18, BOSS_SET_DOWN.capital_boss_foreman, false, foremanPos, 1);
  bossSetDownSample(0.18, BOSS_SET_DOWN.capital_boss_foreman, false, foremanNeg, -1);
  assert.ok(foremanPos.roll > 0);
  near(foremanNeg.roll, -foremanPos.roll);
  bossSetDownSample(BOSS_SET_DOWN.capital_boss_foreman.dropS + 0.09 + 0.001, BOSS_SET_DOWN.capital_boss_foreman, false, foremanPos, 1);
  assert.equal(foremanPos.done, true);
  assert.equal(foremanPos.roll, 0);
});

test('live capitalBoss:start drops the hull, thuds once on contact, settles, and ignores re-emits', () => {
  const tracker = createShipMicroMotionTracker();
  const bus = createBus();
  const cues = [];
  bus.on('audio:cue', (p) => cues.push(p));
  tracker.bindEvents(bus);

  const mesh = mockMesh();
  const boss = makeBoss(50);
  const present = (t, options = {}) => {
    mesh.userData.hull.rotation.x = 0;
    mesh.userData.hull.rotation.z = 0;
    tracker.updateCraftMicroMotion(boss, mesh, t, 1 / 60, { playerId: 1, ...options });
    return tracker.peekRecord(boss.id);
  };

  tracker.onSpawned({ id: 50, type: 'ship' });
  bus.emit('capitalBoss:start', { encounterId: 'capital_boss_crane', bossId: 50, mode: 'swarm' });

  const mid = present(0.2);
  assert.equal(mid.setDownT0, 0);
  assert.equal(mid.materializeT0, -1);
  assert.ok(mesh.userData.hull.scale.x > 1.07);
  assert.ok(mesh.userData.hull.position.y > 0);
  assert.ok(mesh.userData.hull.rotation.z < 0);
  assert.equal(cues.length, 0);

  present(0.53);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].id, 'combat.impact.slam');
  assert.equal(cues[0].gain, 0.9);
  near(mesh.userData.hull.position.y, 0);

  const settled = present(0.9);
  assert.equal(settled.setDownT0, -1);
  assert.equal(cues.length, 1);
  near(mesh.userData.hull.scale.x, 1);
  near(mesh.userData.hull.position.y, 0);
  near(mesh.userData.hull.rotation.z, 0);

  // Save-resume / duplicate emit never pops a presented boss back into the air.
  bus.emit('capitalBoss:start', { encounterId: 'capital_boss_crane', bossId: 50, mode: 'swarm' });
  const afterRepeat = present(1.1);
  assert.equal(afterRepeat.setDownT0, -1);
  assert.equal(cues.length, 1);
});

test('Iron Maw skips set-down; reduced motion keeps contact thud; hidden hulls wait for visibility', () => {
  // Iron Maw enters through the Foundry furnace door.
  {
    const tracker = createShipMicroMotionTracker();
    const bus = createBus();
    tracker.bindEvents(bus);
    tracker.onSpawned({ id: 60, type: 'ship' });
    bus.emit('capitalBoss:start', { encounterId: 'capital_boss_hulk', bossId: 60, mode: 'swarm' });
    assert.equal(tracker.peekRecord(60).setDownT0, -1);
    assert.equal(tracker.peekRecord(60).materializeT0, 0);
  }

  // Reduced motion holds rest geometry while preserving the contact thud.
  {
    const tracker = createShipMicroMotionTracker();
    const bus = createBus();
    const cues = [];
    bus.on('audio:cue', (p) => cues.push(p));
    tracker.bindEvents(bus);
    const mesh = mockMesh();
    const anvil = makeBoss(61, { mass: 2400 });
    const present = (t) => {
      mesh.userData.hull.rotation.x = 0;
      mesh.userData.hull.rotation.z = 0;
      tracker.updateCraftMicroMotion(anvil, mesh, t, 1 / 60, { playerId: 1, motionReduce: true });
    };
    tracker.onSpawned({ id: 61, type: 'ship' });
    bus.emit('capitalBoss:start', { encounterId: 'capital_boss_anvil', bossId: 61, mode: 'swarm' });
    present(0.3);
    assert.equal(mesh.userData.hull.scale.x, 1);
    assert.equal(mesh.userData.hull.position.y, 0);
    assert.equal(mesh.userData.hull.rotation.x, 0);
    assert.equal(mesh.userData.hull.rotation.z, 0);
    assert.equal(cues.length, 0);
    present(0.62);
    assert.equal(cues.length, 1);
    assert.equal(cues[0].id, 'combat.impact.slam');
    assert.equal(cues[0].gain, 1.0);
  }

  // A hull waiting for visibility holds its set-down until its first visible frame.
  {
    const tracker = createShipMicroMotionTracker();
    const bus = createBus();
    const cues = [];
    bus.on('audio:cue', (p) => cues.push(p));
    tracker.bindEvents(bus);
    const mesh = mockMesh();
    mesh.visible = false;
    const boss = makeBoss(70);
    const present = (t) => {
      mesh.userData.hull.rotation.x = 0;
      mesh.userData.hull.rotation.z = 0;
      tracker.updateCraftMicroMotion(boss, mesh, t, 1 / 60, { playerId: 1 });
      return tracker.peekRecord(boss.id);
    };
    tracker.onSpawned({ id: 70, type: 'ship' });
    bus.emit('capitalBoss:start', { encounterId: 'capital_boss_crane', bossId: 70, mode: 'swarm' });
    const hidden = present(0.4);
    assert.equal(hidden.setDownSeen, false);
    assert.equal(cues.length, 0);
    assert.equal(mesh.userData.hull.scale.x, 1);

    mesh.visible = true;
    const revealed = present(0.8);
    assert.equal(revealed.setDownSeen, true);
    assert.equal(revealed.setDownT0, 0.8);
    near(mesh.userData.hull.scale.x, 1.10);
    near(mesh.userData.hull.position.y, BOSS_SET_DOWN.capital_boss_crane.liftWu);
    assert.equal(cues.length, 0);

    present(1.05);
    assert.ok(mesh.userData.hull.scale.x < 1.10);
    assert.ok(mesh.userData.hull.position.y > 0);
    assert.equal(cues.length, 0);

    present(1.33);
    assert.equal(cues.length, 1);
    assert.equal(cues[0].id, 'combat.impact.slam');
    near(mesh.userData.hull.position.y, 0);
  }
});
