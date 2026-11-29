import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createFoundryStreamWitness, observeFoundryDeck } from '../src/render/worker/foundryPacketPicture.js';

test('Foundry stream witness separates birth membership, per-life blocking, culling and native color', () => {
  const reports = [];
  const witness = createFoundryStreamWitness([{ id: 202, generation: 563 }, { id: 203, generation: 564 }],
    report => reports.push(report));
  const actor = { occupantGeneration: 562, birthTick: 572 };
  const snapshot = { observation: { epoch: 1, sequence: 230, coverageTick: 572 }, actors: { byId: new Map([[202, actor]]) } };
  witness(snapshot, 30, 'selected');
  assert.deepEqual(reports, []);

  actor.occupantGeneration = 563;
  snapshot.actors.byId.set(203, { occupantGeneration: 564, birthTick: 572 });
  witness(snapshot, 31, 'selected');
  const pending = exact => exact === actor
    ? { disposition: 'pending', eligibility: 'unknown', reason: 'queued' }
    : { disposition: 'unknown', eligibility: 'unknown', reason: 'another-life-blocked' };
  witness(snapshot, 31, 'roster-blocked', pending);
  witness(snapshot, 32, 'roster-blocked', pending);
  witness(snapshot, 33, 'confirmed', exact => exact === actor
    ? { disposition: 'culled', eligibility: 'culled', reason: 'outside-camera-or-layers' }
    : { disposition: 'no-color', eligibility: 'visible', reason: 'visible-life-without-native-color' });
  snapshot.observation.coverageTick++;
  snapshot.observation.sequence++;
  witness(snapshot, 34, 'confirmed', exact => exact === actor
    ? { disposition: 'drawn', eligibility: 'visible', reason: 'native-color' } : undefined);
  witness(snapshot, 35, 'confirmed', () => undefined);

  assert.deepEqual(reports.filter(({ id }) => id === 202).map(({ disposition }) => disposition),
    ['selected', 'pending', 'culled', 'drawn']);
  assert.deepEqual(reports.filter(({ id }) => id === 203).map(({ disposition }) => disposition),
    ['selected', 'unknown', 'no-color']);
  assert.deepEqual(reports.at(-1), { stage: 'picture', disposition: 'drawn',
    eligibility: 'visible', reason: 'native-color', id: 202, generation: 563,
    birthTick: 572, epoch: 1, packetSequence: 231, coverageTick: 573, presentationSequence: 34 });
  assert.equal(createFoundryStreamWitness(Array(8).fill({ id: 202, generation: 563 }), () => {}), null);
});

test('Foundry deck proof accepts exact off-camera geometry and requires fresh native color on return', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const geometry = new THREE.PlaneGeometry(1092, 1092);
  const material = new THREE.MeshStandardMaterial();
  const deck = new THREE.Mesh(geometry, material);
  deck.rotation.x = -Math.PI / 2;
  deck.receiveShadow = true;
  scene.add(root);
  root.add(deck);
  scene.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 2500);
  const aimAt = x => {
    camera.position.set(x, 90, 90);
    camera.lookAt(x, 0, 0);
    camera.updateMatrixWorld(true);
  };
  const graph = { sceneTarget: {}, normalTarget: {} };
  let target = graph.sceneTarget;
  const renderer = { getRenderTarget: () => target, info: { render: { calls: 0 } } };
  let sequence = 10;
  const proof = observeFoundryDeck(deck, root, scene, camera, renderer, graph, () => sequence);
  const draw = ({ increment = true, drawCamera = camera, drawMaterial = material } = {}) => {
    const args = [renderer, scene, drawCamera, geometry, drawMaterial];
    deck.onBeforeRender(...args);
    if (increment) renderer.info.render.calls++;
    deck.onAfterRender(...args);
  };

  aimAt(0);
  assert.equal(proof.failure(sequence).intersectsFrustum, true);
  draw({ increment: false });
  assert.ok(proof.failure(sequence));
  target = graph.normalTarget;
  draw();
  assert.ok(proof.failure(sequence));
  target = graph.sceneTarget;
  draw({ drawCamera: camera.clone() });
  draw({ drawMaterial: material.clone() });
  assert.ok(proof.failure(sequence));
  draw();
  assert.equal(proof.failure(sequence), null);

  sequence++;
  proof.reset();
  aimAt(2000);
  assert.equal(proof.failure(sequence), null);
  assert.equal(proof.submitted, null);
  assert.equal(deck.receiveShadow, true);
  assert.equal(deck.castShadow, false);
  root.visible = false;
  assert.equal(proof.failure(sequence).visible, false);
  root.visible = true;
  deck.layers.set(1);
  assert.equal(proof.failure(sequence).layerCompatible, false);
  deck.layers.set(0);
  geometry.setDrawRange(0, 0);
  assert.equal(proof.failure(sequence).validGeometry, false);
  geometry.setDrawRange(0, Infinity);
  deck.frustumCulled = false;
  assert.equal(proof.failure(sequence).intersectsFrustum, false);
  deck.frustumCulled = true;
  deck.removeFromParent();
  assert.equal(proof.failure(sequence).attached, false);
  root.add(deck);

  sequence++;
  aimAt(0);
  assert.equal(proof.failure(sequence).intersectsFrustum, true);
  draw();
  assert.equal(proof.failure(sequence), null);
  proof.reset();
  assert.ok(proof.failure(sequence), 'a same-sequence direct retry must draw again');
});
