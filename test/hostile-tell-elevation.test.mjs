import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { createDoctrineTellMethods } from '../src/render/vfx/doctrineTellVfx.js';
import { snapshotDoctrineTell, resolveDoctrineDangerTellSource } from '../src/runtime/requiredCombatOutcomes.js';
import { swarmSpecialistPresentationFrame, foldSwarmSpecialistPresentation } from '../src/data/swarmSpecialistPresentation.js';
import { attachSwarmSpecialistVisual } from '../src/render/swarmSpecialistVisuals.js';

function fixture() {
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 2000);
  camera.position.y = 130;
  camera.updateMatrixWorld();
  const pose = { x: 4, y: 130, z: -100, rot: 0 };
  const enemy = { id: 2, occupantGeneration: 3, pos: { x: 1, y: 50, z: -100 }, radius: 10 };
  const player = { id: 1, occupantGeneration: 1, pos: { x: 4, y: 130, z: -100 } };
  const state = { playerId: 1, entities: new Map([[1, player], [2, enemy]]),
    render: { camera, frameRecord: { frame: 1, presented: id => id === 2 ? pose : player.pos } } };
  const sprites = [], particles = [], sparks = [];
  const host = Object.assign(createDoctrineTellMethods({ DOCTRINE_TELL_KIND: { GENERIC: 0 } }), {
    _scene: {}, state, _ent: id => state.entities.get(id), _c0: new THREE.Color(), _c1: new THREE.Color(),
    _doctrineTellScreenScratch: new THREE.Vector3(), _toLocalXZ: (x, z) => ({ x, z }),
    _spawnSprite: (...args) => sprites.push(args), _spawnParticle: (...args) => particles.push(args),
    _eventLight() {},
  });
  const slot = { kind: 0, entityId: 2, sourceGeneration: 3, targetId: 1, targetGeneration: 1,
    tick: 0, startTick: 0, deadlineTick: 60, still: true, steady: true };
  const fx = { time: 0, _spark: (...args) => sparks.push(args), _toLocal: host._toLocalXZ,
    tells: new Map([[2, { id: 2, generation: 3, signal: { pattern: 'barrel' }, born: 0, until: 1, dur: 1 }]]) };
  return { state, pose, host, slot, fx, sprites, particles, sparks };
}

test('the warning and its hull lights follow the same displayed ship through a climb', () => {
  const { host, slot, state, fx, pose, sprites, particles, sparks } = fixture();
  host._spawnDoctrineTellPulse(slot, true);
  assert.equal(slot.offscreen, false);
  assert.equal(sprites[0][2], 130.2);
  assert.deepEqual(particles.map(p => p[10]), [130, 130]);
  PowerFx.prototype._sustainTells.call(fx, state);
  assert.deepEqual(sparks[0].slice(0, 3), [pose.x + .92 * 10, 137.4, -100]);
  pose.y = 0;
  PowerFx.prototype._sustainTells.call(fx, state);
  assert.equal(sparks[1][1], 7.4);
  slot.still = false;
  host._spawnDoctrineTellPulse(slot, false);
  assert.equal(slot.offscreen, true);
  assert.ok(sprites.at(-1)[2] < 130 && sprites.at(-1)[2] > 80, 'vertical bearing stays in view');
  assert.ok(particles.at(-1)[11] < 0);
});

test('tracking hooks and charges point at the displayed target until the lane commits or the life changes', () => {
  for (const [enemyTypeId, kind, phase] of [
    ['tether_control_raider', 'attach_spool', 'spool_cue'], ['lancer_sniper', 'weapon_charge', null],
  ]) {
    const { state, pose, fx } = fixture();
    const target = state.entities.get(1);
    target.pos = { x: 288, y: 62, z: -40 };
    const drawn = { x: 280, y: 60, z: -50 };
    state.render.frameRecord.presented = id => id === 2 ? pose : drawn;
    state.entities.get(2).data = { enemyTypeId };
    const lanes = [];
    fx.tells.clear();
    fx._toLocal = (x, z) => ({ x: x - 600, z: z + 80 });
    fx._lane = (...args) => lanes.push(args.slice(0, 4));
    PowerFx.prototype.telegraph.call(fx, { entityId: 2, targetId: 1, kind, phase, durationTicks: 60 }, state);
    fx.time = .9;
    PowerFx.prototype._sustainTells.call(fx, state);
    assert.deepEqual(lanes, [[-596, -20, -320, 30]]);
    target.occupantGeneration++;
    PowerFx.prototype._sustainTells.call(fx, state);
    assert.equal(lanes.length, 1, 'a new pilot does not inherit the warning');
    fx.tells.get(2).line = { to: { x: 88, z: 94 } };
    PowerFx.prototype._sustainTells.call(fx, state);
    assert.deepEqual(lanes[1], [-596, -20, -512, 174], 'a committed strike stays in space');
  }
});

test('a delayed fuse keeps the captured height after the enemy slot is reused', () => {
  const { state } = fixture();
  const start = snapshotDoctrineTell(state, { entityId: 2, targetId: 1, kind: 'detonator_fuse', targetY: 0 });
  state.entities.get(2).occupantGeneration++;
  assert.equal(resolveDoctrineDangerTellSource(state, start).pos.y, 50);
  assert.equal(start.targetY, 0);
});

test('the Warden link reaches its displayed ward across a shifted world origin and stops on reuse', () => {
  const { state, pose } = fixture();
  const guard = state.entities.get(1);
  const view = { kind: 'warden', phase: 'active', targetId: 2, targetGeneration: 3, targetX: 1, targetZ: -100 };
  foldSwarmSpecialistPresentation(guard, { swarmSpecialistFrame: swarmSpecialistPresentationFrame(view) });
  const root = new THREE.Group();
  root.position.set(-40, 130, 20);
  root.rotation.z = .3;
  attachSwarmSpecialistVisual(root, guard);
  const update = root.userData.swarmSpecialistVisual.update;
  pose.x = 14;
  pose.y = 0;
  update(guard, 1, state);
  const link = root.getObjectByName('SF_SWARM_WARDEN_LINK');
  assert.equal(link.visible, true);
  const end = new THREE.Vector3();
  for (let i = 48; i < 54; i++) end.add(new THREE.Vector3().fromBufferAttribute(link.geometry.attributes.position, i));
  root.localToWorld(end.divideScalar(6));
  assert.ok(end.distanceTo(new THREE.Vector3(-30, .7, 20)) < .0001);
  state.entities.get(2).occupantGeneration++;
  update(guard, 2, state);
  assert.equal(link.visible, false);
});
