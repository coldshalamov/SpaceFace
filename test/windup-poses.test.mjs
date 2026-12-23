import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { WINDUP_POSES, windupCharge, windupEnvelope } from '../src/render/windupPose.js';
import { snapshotDoctrineTell } from '../src/runtime/requiredCombatOutcomes.js';

const near = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const mockMesh = () => ({ userData: { hull: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } } });
const wasp = (id = 7) => ({ id, mass: 16, radius: 6, rot: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {},
  data: { enemyTypeId: 'wasp_swarmer' } });

function stage(entity) {
  const tracker = createShipMicroMotionTracker(), bus = createBus(), mesh = mockMesh();
  tracker.bindEvents(bus);
  const at = (t, options = {}) => {
    mesh.userData.hull.rotation.x = mesh.userData.hull.rotation.z = 0;
    tracker.updateCraftMicroMotion(entity, mesh, t, 1 / 60, { playerId: 1, ...options });
    return { x: mesh.userData.hull.position.x, dip: mesh.userData.hull.rotation.z, rec: tracker.peekRecord(entity.id) };
  };
  at(0.9);
  return { bus, at, before: at(1) };
}
// What the page really receives: the lane's own snapshot of the tell, not a hand-made one.
const tell = (entity, ticks) => snapshotDoctrineTell({ playerId: 1, entities: new Map([[entity.id, entity]]) },
  { entityId: entity.id, targetId: 1, durationTicks: ticks, kind: 'engine_flare', phase: 'engine_flare' });

test('the envelope cocks, catches, snaps past rest and settles on the wind-up clock', () => {
  for (const [age, value] of [[0, 0], [0.1, 0.9213], [0.2, 1], [0.28, 0.7125], [0.40, -0.01875], [0.6, 0], [-1, 0], [NaN, 0]]) {
    near(windupEnvelope(age, 0.25, false), value);
  }
  for (const [age, value] of [[0.2, 0.3], [0.28, 0.225], [0.40, 0]]) near(windupEnvelope(age, 0.25, true), value);
  assert.equal(WINDUP_POSES.wasp_swarmer.back, 0.12);
  assert.equal(WINDUP_POSES.wasp_swarmer.pitch, 8);
  assert.equal(WINDUP_POSES.default.pitch, 5);
  near(windupCharge(0.0875, 0.25), 0.5);
  assert.equal(windupCharge(0.2, 0.25), 1);
  assert.equal(windupCharge(0.25, 0.25), 0, 'dark as it lets fly');
});

test('a Wasp pulls back, dips and lights its seams for its own wind-up, then is back at rest', () => {
  const e = wasp(), { bus, at, before } = stage(e);
  bus.emit('ai:telegraph', tell(e, 15));
  const cocked = at(1.2);
  assert.ok(cocked.dip < before.dip - 0.1);
  assert.ok(cocked.x < before.x - 1);
  assert.equal(cocked.rec.windupCharge, 1);
  const after = at(1.5);
  assert.equal(after.rec.windupT0, -1);
  assert.equal(after.rec.windupCharge, 0);
  near(after.dip, before.dip, 1e-6);
  near(after.x, before.x, 1e-6);
});

test('a cocked hull lets go when the attack does, or when it is knocked off its feet', () => {
  const dart = { ...wasp(), data: { enemyTypeId: 'detonator_dart' } };
  const lit = stage(dart);
  lit.bus.emit('ai:telegraph', { ...tell(dart, 130), windupTicks: 40, phase: 'fuse_cue' });
  lit.at(1.3);
  assert.equal(lit.at(1.6).rec.windupCharge, 1, 'cocked before it runs in, however long the fuse');
  assert.equal(lit.at(1.7).rec.windupCharge, 0);
  for (const [event, payload] of [['ai:doctrinePhase', { entityId: 7, phase: 'recover' }],
    ['combat:tumbled', { victimId: 7, startedAt: 1.4, until: 2.4 }]]) {
    const e = wasp(), it = stage(e);
    it.bus.emit('ai:telegraph', tell(e, 60));
    it.bus.emit('ai:doctrinePhase', { entityId: 7, phase: 'engine_flare' });
    assert.ok(it.at(1.4).rec.windupCharge > 0.5);
    it.bus.emit(event, payload);
    assert.equal(it.at(1.42).rec.windupCharge, 0, event);
  }
  const caught = { ...wasp(), type: 'ship' }, rope = stage(caught);
  rope.bus.emit('ai:telegraph', { ...tell(caught, 48), kind: 'pack_call', phase: undefined });
  assert.equal(rope.at(1.05).rec.windupCharge, 0, 'calling for help is not an attack');
  rope.bus.emit('ai:telegraph', tell(caught, 60));
  assert.ok(rope.at(1.5).rec.windupCharge > 0.5);
  assert.equal(rope.at(1.52, { tetherActive: true, tetherTargetId: 7 }).rec.windupCharge, 0, 'the Rope takes its attack from it');
});

test('your own ship never poses, and a tell sent again does not restart the pose', () => {
  const you = wasp(1), mine = stage(you);
  mine.bus.emit('ai:telegraph', tell(you, 15));
  near(mine.at(1.2).dip, mine.before.dip, 1e-6);
  const e = wasp(), it = stage(e);
  it.bus.emit('ai:telegraph', tell(e, 15));
  it.at(1.1);
  it.bus.emit('ai:telegraph', tell(e, 9));
  assert.equal(it.at(1.12).rec.windupT0, 1);
  assert.equal(it.at(1.13).rec.windupS, 0.25);
});
