import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { buildFaunaMesh } from '../src/render/faunaVisuals.js';
import { FAUNA_SPECIES } from '../src/data/alienFauna.js';

function animal(speciesId, id = 314) {
  const e = { id, alive: true, data: { strainId: 'charon_grave', ecology: { speciesId, driveState: 'drift' } } };
  const root = buildFaunaMesh(e);
  const state = { entities: new Map([[id, e]]) };
  function pose(t, drive = 'drift', reduced = false) {
    e.data.ecology.driveState = drive;
    root.userData.updateAuthoredMotion(e, t, { reducedMotion: reduced, reducedFlash: reduced }, state);
    root.updateMatrixWorld(true);
  }
  return { e, root, pose };
}

function sample(root) {
  const result = [];
  root.traverse(node => {
    result.push(...node.matrixWorld.elements);
    if (node.morphTargetInfluences) result.push(...node.morphTargetInfluences);
    if (node.material?.emissive) result.push(node.material.emissiveIntensity);
  });
  return result;
}

test('each open animal holds its pose on repeated frames and respects reduced motion and flash', () => {
  for (const id of Object.keys(FAUNA_SPECIES)) {
    const { e, root, pose } = animal(id);
    assert.ok(root, id);
    root.position.set(13, 8, -12);
    root.rotation.y = 2.1;
    pose(1);
    pose(1.1, 'flee');
    const first = sample(root);
    assert.ok(first.every(Number.isFinite), id);
    const before = JSON.stringify(e);
    pose(1.1, 'flee');
    assert.deepEqual(sample(root), first, id + ' held');
    assert.equal(JSON.stringify(e), before, id);
    assert.equal(root.rotation.y, 2.1);
    assert.deepEqual(root.position.toArray(), [13, 8, -12]);
    pose(1.2, 'charge', true);
    const still = sample(root);
    pose(4.7, 'charge', true);
    assert.deepEqual(sample(root), still, id + ' reduced');
  }
});

test('real-time pose changes have a bounded first step and recover, with no phase jump on a held clock', () => {
  const { root, pose } = animal('bristle_ram');
  const quill = root.getObjectByName('br_quill');
  pose(2);
  const start = quill.rotation.x;
  pose(2, 'charge');
  assert.equal(quill.rotation.x, start);
  pose(2 + 1/60, 'charge');
  assert.ok(Math.abs(quill.rotation.x - start) < .11);
  pose(2.4, 'charge');
  assert.ok(root.rotation.x < -.12);
  pose(2.6, 'flee');
  assert.ok(root.scale.y < .9);
  pose(3.1, 'drift');
  assert.ok(root.scale.y > .94);
});

test('the eel drives its fins and signal strip from the body wave without mutating shared geometry', () => {
  const a = animal('wake_eel'), b = animal('wake_eel', 900);
  const body = a.root.getObjectByName('we_body');
  const other = b.root.getObjectByName('we_body');
  assert.equal(body.geometry, other.geometry);
  const pos = body.geometry.attributes.position;
  const original = pos.array.slice();
  a.pose(2, 'flee');
  b.pose(2, 'flee');
  assert.notDeepEqual(body.morphTargetInfluences, other.morphTargetInfluences);
  for (const part of a.root.children[0].children) {
    assert.deepEqual(part.morphTargetInfluences, body.morphTargetInfluences);
    const { position, normal } = part.geometry.morphAttributes;
    assert.equal(position.length, 2);
    assert.ok(normal.every(n => n.array.every(Number.isFinite)));
    for (let i = 0; i < position[0].count; i++) {
      const z = part.geometry.attributes.position.getZ(i);
      const bend = Math.hypot(position[0].getX(i), position[1].getX(i));
      if (z > 9) assert.equal(bend, 0, 'eyes stay pinned');
      if (z < -15) assert.ok(bend > 2.7, 'tail flexes');
    }
  }
  assert.deepEqual(original, pos.array);
});

test('gait rotates around each shoulder and the kite cradle stays attached to the end of the line', () => {
  const { root, pose } = animal('archive_crab');
  const legs = root.children.filter(node => node.name === 'ac_leg');
  const joint = leg => new Vector3(5.8, -.6, 0).applyMatrix4(leg.matrix);
  pose(0);
  const anchors = legs.map(joint);
  const kite = animal('mourning_kite');
  for (let n = 1; n <= 90; n++) {
    pose(n/30, n < 45 ? 'flee' : 'forage');
    legs.forEach((leg, i) => assert.ok(joint(leg).distanceTo(anchors[i]) < 1e-6));
    kite.pose(n/30);
    const end = new Vector3(.7, -3.6, -6).applyMatrix4(kite.root.getObjectByName('mk_line').matrix);
    for (const name of ['mk_cradle', 'mk_knot']) assert.ok(end.distanceTo(kite.root.getObjectByName(name).position) < 1e-6);
  }
  assert.equal(legs.length, 6);
});

test('feeding closes the seven jaws locally, the spine carries a stroke and nearby animals have different timing', () => {
  const maw = animal('furnace_maw');
  maw.pose(2, 'feed');
  const jaws = maw.root.children.filter(n => n.name === 'fm_jaw');
  assert.equal(jaws.length, 7);
  const travel = jaws.map(() => 0);
  for (let frame = 1; frame <= 90; frame++) {
    maw.pose(2 + frame / 60, 'feed');
    jaws.forEach((jaw, i) => { travel[i] = Math.min(travel[i], jaw.rotation.x); });
  }
  assert.ok(travel.every(angle => angle < -.4), 'every jaw bites during the cycle');
  const worm = animal('casket_worm'), second = animal('casket_worm', 12);
  worm.pose(3); second.pose(3);
  assert.notEqual(worm.root.children[0].position.x, second.root.children[0].position.x);
  assert.ok(new Set(worm.root.children.map(o => o.position.x)).size === 7);
});
