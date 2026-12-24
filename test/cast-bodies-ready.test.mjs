import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  authoredUpgradePriority, enqueueBoundaryUpgrade, prepareAuthoredVisualPipelines, resumeAuthoredUpgradeQueueAfterOpening,
} from '../src/render/partsLibrary.js';

test('a cast loads one ship of each kind at a time, and its brothers bind once the kind is in', async () => {
  const frames = [];
  const previousRaf = globalThis.requestAnimationFrame;
  const previousWindow = globalThis.window;
  globalThis.requestAnimationFrame = (callback) => frames.push(callback);
  globalThis.window = { SF: { state: {
    mode: 'flight', playerId: 'player', entities: new Map([['player', { pos: { x: 0, z: 0 } }]]),
    render: stageLoadSession({ 'paint.firstPlayableFrameAt': 1, 'holds.sectorShellAdmission': false }),
  } } };
  const scene = new THREE.Scene();
  const finish = new Map();
  const add = (id, hull, tier = 'R0_GLASS', x = 10) => {
    const boundary = new THREE.Group();
    scene.add(boundary);
    const entity = { id, type: 'ship', alive: true, mesh: boundary, pos: { x, z: 0 },
      activity: { presentationTier: tier }, data: {} };
    globalThis.window.SF.state.entities.set(id, entity);
    enqueueBoundaryUpgrade(scene, { boundary, entity, options: { initialLodFile: hull },
      run: (context) => {
        context.options.onAuthoredPipelineStaged?.();
        return new Promise((resolve) => finish.set(id, () => {
          boundary.userData.authoredAssetState = 'authored';
          resolve();
        }));
      } });
  };
  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      frames.splice(0).forEach((frame) => frame(0));
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  try {
    for (const id of ['choir1', 'choir2', 'choir3', 'choir4']) add(id, 'choir.glb');
    add('hornet1', 'hornet.glb');
    await settle();
    // Three choir ships once held every seat for 27 s with the same pictures in hand.
    assert.deepEqual([...finish.keys()], ['choir1', 'hornet1']);
    finish.get('choir1')();
    await settle();
    assert.equal(finish.has('choir2') && finish.has('choir3'), true, 'the first arrival wakes its brothers together');
    for (const done of [...finish.values()]) done();
    await settle();
    for (const done of [...finish.values()]) done();
    await settle();
    assert.equal(finish.size, 5, 'nobody is left behind');

    // A body being readied out of sight does not hold back one the player is looking at.
    add('far', 'wasp.glb', 'R1_RUNWAY', 680);
    await settle();
    add('near', 'wasp.glb');
    await settle();
    assert.equal(finish.has('far') && finish.has('near'), true);
  } finally {
    for (const done of finish.values()) done();
    resumeAuthoredUpgradeQueueAfterOpening(scene);
    if (previousRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = previousRaf;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('a body whose kind is already on the card is not prepared again', async () => {
  const calls = [];
  const prepare = (isBodyOnCard, more = {}) => prepareAuthoredVisualPipelines(new THREE.Group(), {
    prepareAuthoredPipelines: async () => { calls.push('compile'); return {}; },
    prepareAuthoredGpuResidency: async () => { calls.push('upload'); return {}; },
    yieldBetweenGpuStages: true,
    yieldToNextPresent: async () => { calls.push('frame'); },
    isBodyOnCard,
    ...more,
  });
  const result = await prepare(() => true);
  assert.deepEqual(calls.filter((call) => call !== 'frame'), [], 'a slow machine may give up a frame, nothing more');
  assert.equal(result.skipped, false);
  await prepare(() => false);
  assert.ok(calls.includes('compile') && calls.includes('upload'));
  calls.length = 0;
  await prepare(() => true, { deferFoundryColor: true });
  assert.ok(calls.includes('compile'), 'a reserved seat still collects its whole receipt');
});

test('the next round\'s first body of a kind goes ahead of dressing and behind the fight', () => {
  const ship = { type: 'ship', alive: true, data: { defId: 'ship_wasp' } };
  const next = authoredUpgradePriority({ entity: ship, options: { foundryRosterWitness: true } });
  assert.ok(next < authoredUpgradePriority({ entity: ship, options: {} }));
  assert.ok(next > authoredUpgradePriority({ entity: ship, options: { admissionVisible: true } }));
});
