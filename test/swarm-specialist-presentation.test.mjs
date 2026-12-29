import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { applySpawnInfos, applyEntityVitals, createReadModel } from '../src/sim/runtime/simReadModel.js';
import { attachSwarmSpecialistVisual } from '../src/render/swarmSpecialistVisuals.js';
import { wrapShipWithAuthoredParts, disposeDetachedObject } from '../src/render/partsLibrary.js';
import { swarmSpecialistPresentationFrame, foldSwarmSpecialistPresentation } from '../src/data/swarmSpecialistPresentation.js';

test('specialist tells stay off the fallback boundary while authored admission is pending', () => {
  const actor = { id: 91, type: 'ship', alive: true, radius: 8, pos: { x: 0, z: 0 },
    data: { lootTableId: 'warden_escort', swarmSpecialist: { kind: 'warden', phase: 'active',
      targetX: 50, targetZ: 0, linkHp: 10, linkMaxHp: 10 } } };
  const fallback = new THREE.Group();
  fallback.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  const boundary = wrapShipWithAuthoredParts(actor, fallback, { releaseMode: true });
  boundary.userData.updateAuthoredMotion(actor, 1, {}, {});
  assert.equal(boundary.userData.authoredAssetState, 'awaiting-authored-admission');
  assert.equal(boundary.getObjectByName('SF_SWARM_WARDEN_LINK'), undefined);
});

test('specialist tell resources follow the authored boundary teardown', () => {
  const actor = { data: { lootTableId: 'warden_escort', swarmSpecialist: {
    kind: 'warden', phase: 'active', targetX: 50, targetZ: 0, linkHp: 10, linkMaxHp: 10,
  } }, pos: { x: 0, z: 0 } };
  const root = new THREE.Group();
  assert.equal(attachSwarmSpecialistVisual(root, actor), true);
  root.userData.swarmSpecialistVisual.update(actor, 1);
  const link = root.getObjectByName('SF_SWARM_WARDEN_LINK');
  assert.equal(link.visible, true);
  let geometryDisposed = 0, materialDisposed = 0;
  link.geometry.addEventListener('dispose', () => geometryDisposed++);
  link.material.addEventListener('dispose', () => materialDisposed++);
  disposeDetachedObject(root);
  assert.equal(geometryDisposed, 1);
  assert.equal(materialDisposed, 1);
});

test('Warden link reads the ship transform once for both ends, including detached or missing sockets', () => {
  const parent = new THREE.Group(), root = new THREE.Group(), mount = new THREE.Group();
  parent.add(root); root.add(mount);
  parent.scale.set(1.4, .8, 2);
  root.position.set(7, 3, -8); root.rotation.y = .4;
  const emitter = new THREE.Object3D();
  emitter.name = 'SOCKET_LINK_EMITTER'; emitter.position.set(2, 3, 4); mount.add(emitter);
  root.userData.swarmVisualContentRoot = mount;
  const view = { kind: 'warden', phase: 'active', targetX: 66, targetZ: -25 };
  const actor = { pos: { x: 55, z: -31 }, data: { swarmSpecialist: view } };
  attachSwarmSpecialistVisual(root, actor);
  const update = root.updateWorldMatrix;
  let reads = 0;
  root.updateWorldMatrix = function (...args) { reads++; return update.apply(this, args); };
  for (const mode of ['mounted', 'moving', 'detached', 'missing']) {
    parent.position.x += 13; parent.rotation.z += .2; mount.rotation.y -= .3;
    if (mode === 'detached') root.remove(mount);
    if (mode === 'missing') root.userData.swarmVisualContentRoot = null;
    reads = 0;
    root.userData.swarmSpecialistVisual.update(actor, 1);
    assert.equal(reads, 1, mode);
    const link = root.getObjectByName('SF_SWARM_WARDEN_LINK');
    assert.ok(link.visible, mode);
    const end = (start) => {
      const sum = new THREE.Vector3(), vertex = new THREE.Vector3();
      for (let i = start; i < start + 6; i++) sum.add(vertex.fromBufferAttribute(link.geometry.attributes.position, i));
      return sum.divideScalar(6);
    };
    const source = mode === 'missing' ? new THREE.Vector3(0, .7, 0)
      : root.worldToLocal(emitter.getWorldPosition(new THREE.Vector3()));
    const target = root.getWorldPosition(new THREE.Vector3());
    target.x += view.targetX - actor.pos.x; target.y += .7; target.z += view.targetZ - actor.pos.z;
    assert.ok(end(0).distanceTo(source) < 1e-5, mode);
    assert.ok(end(48).distanceTo(root.worldToLocal(target)) < 1e-5, mode);
  }
  disposeDetachedObject(root);
});

test('Anchor field keeps four corner guides readable through floor cover', () => {
  const actor = { pos: { x: 0, z: 0 }, data: { lootTableId: 'field_anchor_controller',
    swarmSpecialist: { kind: 'anchor', phase: 'active', anchorActive: true, anchorRadius: 220 } } };
  const root = new THREE.Group();
  assert.equal(attachSwarmSpecialistVisual(root, actor), true);
  root.userData.swarmSpecialistVisual.update(actor, 1);
  const cue = root.getObjectByName('SF_SWARM_ANCHOR_FIELD_EDGE');
  assert.equal(cue.visible, true);
  assert.equal(cue.geometry.attributes.position.count, 16, 'one two-triangle tick per field corner');
  assert.equal(cue.geometry.index.count, 24);
  assert.equal(cue.material.side, THREE.DoubleSide, 'the field edge remains visible from below');
  assert.equal(cue.material.forceSinglePass, true, 'four disjoint flat guides need one submission');
  assert.equal(cue.material.depthTest, false, 'the boundary guide reads through Foundry bay cover');
  assert.ok(cue.renderOrder > 0, 'the guide draws in the overlay pass');
  const position = cue.geometry.attributes.position;
  let outer = 0;
  for (let i = 0; i < position.count; i++) {
    const radius = Math.hypot(position.getX(i), position.getZ(i));
    assert.ok(radius >= .839 && radius <= 1.001, `tick stays on the authored field edge (${radius})`);
    if (radius > .999) outer++;
  }
  assert.equal(outer, 8, 'every corner reaches the real field radius');
  disposeDetachedObject(root);
});

const LANE_TICKS = [8, 3, 3];
/** The middle of the four corner ticks at the mine's place `i` before any mine is laid. */
function laneCorners(positions, i) {
  const from = LANE_TICKS.slice(0, i).reduce((sum, n) => sum + n + 4, 0) * 4;
  const sum = new THREE.Vector3(), one = new THREE.Vector3();
  for (let v = 0; v < 16; v++) sum.add(one.fromBufferAttribute(positions, from + v));
  return sum.divideScalar(16);
}

test('the mine ticks count down to each drop and a laid mine takes its lane with it', () => {
  const view = { kind: 'jackal', phase: 'windup', phaseStartedAt: 60, phaseEndsAt: 96,
    salvoStartedAt: 60, salvoNextReleaseTick: 96, salvoCursor: 0,
    salvoPoints: [{ x: 60, z: 0 }, { x: 60, z: 40 }, { x: 60, z: 80 }] };
  const actor = { pos: { x: 0, z: 0 }, data: { swarmSpecialist: view } }, root = new THREE.Group();
  attachSwarmSpecialistVisual(root, actor);
  const ticksAt = tick => {
    root.userData.swarmSpecialistVisual.update(actor, tick / 60);
    return root.getObjectByName('SF_SWARM_JACKAL_MINE_WAKE').geometry.drawRange.count / 6;
  };
  const early = ticksAt(66), late = ticksAt(90);
  assert.ok(late < early && early <= 26, `${early} then ${late}`);
  Object.assign(view, { phase: 'active', phaseStartedAt: 96, phaseEndsAt: 166, salvoCursor: 1, salvoNextReleaseTick: 114 });
  const one = ticksAt(97);
  assert.ok(one < late, 'the first lane is gone once its mine is down');
  assert.ok(ticksAt(113) < one);
  Object.assign(view, { salvoCursor: 2, salvoNextReleaseTick: 132 });
  assert.equal(ticksAt(131.9), 5, 'four corners and the one tick at the last mine');
  disposeDetachedObject(root);
});

test('a pause does not burn the mine warning away', () => {
  const view = { kind: 'jackal', phase: 'windup', phaseStartedAt: 6000, phaseEndsAt: 6036,
    salvoStartedAt: 6000, salvoNextReleaseTick: 6036, salvoCursor: 0, salvoPoints: [{ x: 60, z: 0 }] };
  const actor = { pos: { x: 0, z: 0 }, data: { swarmSpecialist: view } }, root = new THREE.Group();
  // The world clock starts at zero in a run already a hundred seconds old, as it does after the title screen.
  const state = { tick: 6018, simTime: 100.3 };
  attachSwarmSpecialistVisual(root, actor);
  resetWorldFrame();
  try {
    const ticks = () => {
      const frame = beginWorldFrame({ presentedS: state.simTime, wallDt: 1 / 60 });
      root.userData.swarmSpecialistVisual.update(actor, frame.phase, state);
      return root.getObjectByName('SF_SWARM_JACKAL_MINE_WAKE').geometry.drawRange.count / 6;
    };
    assert.equal(ticks(), 4 + 4, 'half the fuse is left halfway to the drop');
    for (let i = 0; i < 20; i++) beginWorldFrame({ free: true, wallDt: 0.1 });
    assert.equal(ticks(), 4 + 4);
  } finally { resetWorldFrame(); disposeDetachedObject(root); }
});

test('jackal wake reaches salvo points through transformed parents', () => {
  const parent = new THREE.Group(), root = new THREE.Group(), emitter = new THREE.Object3D();
  parent.position.set(13, 7, -4); parent.rotation.set(.2, .6, -.1); parent.scale.set(1.4, .8, 2);
  root.position.set(7, 3, -8); root.rotation.y = .4; root.scale.set(.8, 1.1, 1.3); parent.add(root);
  emitter.name = 'SOCKET_MINE_EJECTOR'; emitter.position.set(2, 3, 4); root.add(emitter);
  const points = [{ x: 66, z: -25 }, { x: 81, z: -45 }, { x: 45, z: -51 }];
  const actor = { pos: { x: 55, z: -31 }, data: { swarmSpecialist: {
    kind: 'jackal', phase: 'active', salvoPoints: points,
  } } };
  attachSwarmSpecialistVisual(root, actor);
  root.userData.swarmSpecialistVisual.update(actor, 1);
  const wake = root.getObjectByName('SF_SWARM_JACKAL_MINE_WAKE');
  const positions = wake.geometry.attributes.position;
  const origin = root.getWorldPosition(new THREE.Vector3());
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const expected = root.worldToLocal(new THREE.Vector3(origin.x + p.x - actor.pos.x,
      origin.y + .3, origin.z + p.z - actor.pos.z));
    const actual = laneCorners(positions, i);
    assert.ok(actual.distanceTo(expected) < 1e-5);
  }
  disposeDetachedObject(root);
});

test('Jackal mounted on the compact pose reads its same-life structural phase', () => {
  const pose = { id: 17, type: 'ship', alive: true, occupantGeneration: 7,
    pos: { x: 10, z: 0 }, data: { lootTableId: 'mine_layer_jackal' } };
  const active = { kind: 'jackal', phase: 'active',
    salvoPoints: [{ x: 25, z: -5 }, { x: 35, z: 0 }, { x: 25, z: 5 }] };
  const structural = { ...pose, pos: { x: 30, z: 0 }, data: { swarmSpecialist: active } };
  const state = { entities: new Map([[pose.id, structural]]) };
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.name = 'MOTION_JACKAL_GATE_PORT';
  root.add(pivot);
  assert.equal(attachSwarmSpecialistVisual(root, pose), true);

  const { update } = root.userData.swarmSpecialistVisual;
  update(pose, 1, state);
  const wake = root.getObjectByName('SF_SWARM_JACKAL_MINE_WAKE');
  assert.equal(wake?.visible, true);
  assert.equal(wake.material.side, THREE.DoubleSide);
  assert.equal(wake.material.forceSinglePass, true, 'all mine wake bars share one world plane');
  assert.ok(Math.abs(pivot.quaternion.w) < .999);
  const points = wake.geometry.attributes.position;
  assert.ok(Math.abs(laneCorners(points, 0).x - 15) < 1e-5);

  state.entities.set(pose.id, { ...structural, occupantGeneration: 8 });
  update(pose, 1, state);
  assert.equal(wake.visible, false);
  assert.equal(pivot.quaternion.w, 1);
  disposeDetachedObject(root);
});

test('production worker transports changing tells into existing rendered specialist ships', async (t) => {
  const lane = createSimHost();
  t.after(() => lane.shutdown());
  const init = await lane.init({ profile: 'production', seed: 4242,
    scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
  const mirror = createReadModel();
  let tick = 0;
  const drain = async () => {
    const reply = structuredClone(await lane.tick({ tick: ++tick, steps: 0,
      ackEnd: init.initRebuild?.end ?? 0 }));
    applySpawnInfos(mirror, reply.spawnInfos);
    applyEntityVitals(mirror, reply.entityVitals);
    return reply;
  };
  const cases = [
    ['warden', 'warden_escort', 'SF_SWARM_WARDEN_LINK', {
      targetId: 999, targetX: 180, targetZ: 15, linkEnergy: 92, linkMaxEnergy: 92, linkHp: 92, linkMaxHp: 92,
    }],
    ['jackal', 'mine_layer_jackal', 'SF_SWARM_JACKAL_MINE_WAKE', {
      salvoCursor: 0, salvoStartedAt: 84, salvoNextReleaseTick: 138,
      salvoPoints: [{ x: -120, z: 50 }, { x: -190, z: 85 }, { x: -260, z: 120 }],
    }],
    ['anchor', 'field_anchor_controller', 'SF_SWARM_ANCHOR_FIELD_EDGE', {
      anchorActive: true, anchorRadius: 220, anchorStrength: 88,
    }],
  ];
  const pivotNames = {
    warden: ['MOTION_WARDEN_SHIELD_PORT', 'MOTION_WARDEN_SHIELD_STARBOARD'],
    jackal: ['MOTION_JACKAL_GATE_PORT', 'MOTION_JACKAL_GATE_STARBOARD'],
    anchor: ['MOTION_ANCHOR_VANE_FORE', 'MOTION_ANCHOR_VANE_PORT', 'MOTION_ANCHOR_VANE_STARBOARD'],
  };
  const actors = cases.map(([kind, enemyId, overlay, facts], i) => ({
    kind, overlay, facts,
    native: lane.host.runtime.spawn({ type: 'ship', physicsBody: false, radius: 8,
      pos: { x: i * 20, y: 0, z: 0 }, vel: { x: 0, z: 0 },
      data: { lootTableId: enemyId, swarmSpecialist: { kind, phase: 'idle', phaseStartedAt: 0 } },
    }),
  }));
  await drain();
  for (const actor of actors) {
    const { native, kind } = actor;
    actor.row = mirror.entities.get(native.id);
    assert.ok(actor.row, `${kind} reaches the production presentation mirror`);
    assert.notEqual(actor.row.data.swarmSpecialist, native.data.swarmSpecialist);
    actor.mesh = new THREE.Group();
    actor.mesh.position.set(100, 0, 50);
    actor.fallback = new THREE.Group(); actor.mesh.add(actor.fallback);
    actor.mesh.userData.swarmVisualContentRoot = actor.fallback;
    assert.equal(attachSwarmSpecialistVisual(actor.mesh, actor.row), true);
    // Authored admission swaps exactly one child, so child-count-only caches are invalid.
    actor.authored = new THREE.Group();
    for (const name of pivotNames[kind]) {
      const pivot = new THREE.Group(); pivot.name = name; actor.authored.add(pivot);
    }
    actor.mesh.remove(actor.fallback); actor.mesh.add(actor.authored);
    actor.mesh.userData.swarmVisualContentRoot = actor.authored;
    Object.assign(native.data.swarmSpecialist, actor.facts, {
      phase: 'windup', phaseStartedAt: 90, phaseEndsAt: 120, anchorActive: false,
    });
  }
  const windup = await drain();
  for (const actor of actors) {
    assert.ok(windup.entityVitals.some(([id, fields]) => id === actor.native.id && fields.swarmSpecialistFrame));
    assert.equal(actor.row.data.swarmSpecialist.phase, 'windup');
    Object.assign(actor.native.data.swarmSpecialist, actor.facts, {
      phase: 'active', phaseStartedAt: 120, phaseEndsAt: 300,
    });
  }
  await drain();
  for (const actor of actors) {
    assert.equal(mirror.entities.get(actor.native.id), actor.row, 'phase updates preserve entity identity');
    actor.mesh.userData.swarmSpecialistVisual.update(actor.row, 2.25);
    assert.equal(actor.mesh.getObjectByName(actor.overlay)?.visible, true, `${actor.kind} effect follows active state`);
    assert.ok(actor.authored.children.some((pivot) => Math.abs(pivot.quaternion.w) < .999),
      `${actor.kind} animates the replacement root despite unchanged child count`);
  }
  const link = actors[0].mesh.getObjectByName('SF_SWARM_WARDEN_LINK');
  const positions = link.geometry.attributes.position.array;
  const endpoint = new THREE.Vector3();
  // Last six vertices form the end cap of the six-sided link.
  const endBase = positions.length - 18;
  for (let i = 0; i < 6; i++) {
    endpoint.x += positions[endBase + i * 3] / 6;
    endpoint.y += positions[endBase + i * 3 + 1] / 6;
    endpoint.z += positions[endBase + i * 3 + 2] / 6;
  }
  actors[0].mesh.localToWorld(endpoint);
  assert.ok(Math.abs(endpoint.x - 280) < .01 && Math.abs(endpoint.z - 65) < .01,
    'world-frame offset maps the ward endpoint relative to the visible source');
  const steady = await drain();
  for (const actor of actors) assert.ok(!steady.entityVitals.some(([id]) => id === actor.native.id),
    'steady tells emit no repeated vitals');

  actors[0].native.data.swarmSpecialist.linkHp = 31;
  actors[0].native.data.swarmSpecialist.targetX = 212;
  actors[1].native.data.swarmSpecialist.salvoPoints[1].z = 97;
  await drain();
  assert.equal(actors[0].row.data.swarmSpecialist.linkHp, 31);
  assert.equal(actors[0].row.data.swarmSpecialist.targetX, 212);
  assert.equal(actors[1].row.data.swarmSpecialist.salvoPoints[1].z, 97);
  assert.equal(actors[1].row.data.swarmSpecialist.salvoStartedAt, 84);
  assert.equal(actors[1].row.data.swarmSpecialist.salvoNextReleaseTick, 138);

  for (const actor of actors) Object.assign(actor.native.data.swarmSpecialist, {
    phase: 'recovery', phaseStartedAt: 300, phaseEndsAt: 390, anchorActive: false,
  });
  await drain();
  for (const actor of actors) {
    actor.mesh.userData.swarmSpecialistVisual.update(actor.row, 5.2);
    assert.equal(actor.mesh.getObjectByName(actor.overlay).visible, false, `${actor.kind} danger clears in recovery`);
    Object.assign(actor.native.data.swarmSpecialist, { phase: 'active', anchorActive: actor.kind === 'anchor' });
  }
  await drain();
  for (const actor of actors) {
    actor.mesh.userData.swarmSpecialistVisual.update(actor.row, 5.3);
    assert.equal(actor.mesh.getObjectByName(actor.overlay).visible, true);
    delete actor.native.data.swarmSpecialist;
    if (actor.kind === 'warden') delete actor.native.data.lootTableId;
  }
  await drain();
  for (const actor of actors) {
    actor.mesh.userData.swarmSpecialistVisual.update(actor.row, 5.4);
    assert.equal(actor.mesh.getObjectByName(actor.overlay).visible, false,
      'deleting an active tell immediately hides its previous effect');
    assert.equal(actor.row.data.swarmSpecialist, undefined);
  }
});

test('presentation frame stays bounded and invalid payloads cannot replace a live tell', () => {
  const view = { kind: 'jackal', phase: 'windup', targetId: 'x'.repeat(9000), arbitrary: 'not transported',
    salvoPoints: [{ x: 1, z: 2 }, { x: 3, z: 4 }, { x: 5, z: 6 }, { x: 7, z: 8 }] };
  const frame = swarmSpecialistPresentationFrame(view);
  assert.ok(frame.length < 2048);
  assert.equal(JSON.parse(frame).salvoPoints.length, 3);
  assert.equal(JSON.parse(frame).arbitrary, undefined);
  const row = { data: { swarmSpecialist: { kind: 'anchor', phase: 'active' } } };
  const before = row.data.swarmSpecialist;
  for (const invalid of ['{broken', '{}', JSON.stringify({ kind: 'anchor', phase: 'other' }), ' '.repeat(2049)]) {
    foldSwarmSpecialistPresentation(row, { swarmSpecialistFrame: invalid });
    assert.equal(row.data.swarmSpecialist, before);
  }
  foldSwarmSpecialistPresentation(row, { swarmSpecialistFrame: null });
  assert.equal(row.data.swarmSpecialist, undefined);
});
