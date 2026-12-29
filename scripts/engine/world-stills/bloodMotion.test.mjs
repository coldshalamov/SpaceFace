// No browser or full world. Exercise the real kernel, death → salvage → native weld,
// render-table publication and instance batches. Only the pilot, room and joint are fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { preloadBattleCore } from '../../../src/core/battle/battleCore.js';
import { createBus } from '../../../src/core/eventBus.js';
import { createPresentationJournal } from '../../../src/core/presentationJournal.js';
import { createRunState } from '../../../src/core/runState.js';
import { getActivePoseFeed, setActivePoseFeed } from '../../../src/core/simPoseTable.js';
import { createDisplaySample } from '../../../src/render/snapshotFence.js';
import { createPresentationPublisher } from '../../../src/render/presentationPublisher.js';
import { createPresentationWorld } from '../../../src/render/presentationWorld.js';
import { ensureLightHullBytes } from '../../../src/render/lightHulls.js';
import { createLightSwarm } from '../../../src/render/lightSwarm.js';
import { battle } from '../../../src/systems/battle.js';
import { combat } from '../../../src/systems/combat.js';
import { bloodMotion } from './bloodMotion.mjs';

test('Foundry motion shows native welds and painted moving hulls and rejects a missing draw', async t => {
  await preloadBattleCore();
  const bus = createBus(), dt = 1 / 60;
  const pl = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 73311 }), { phase: 'active', wave: 1 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 73311 }, run,
    entities: new Map([[1, pl]]), entityList: [pl], settings: { gameplay: {}, video: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [pl], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const spawn = spec => {
    const e = { id: 1 + state.entities.size, alive: true, ...spec };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    state.entityIndex[e.type + 's'].push(e);
    return e;
  };
  const helpers = { spawnEntity: spawn, routeCombatDamage() {} };
  battle.init({ state, bus, helpers, registry: { get: () => null } });
  const fence = createDisplaySample(), journal = createPresentationJournal();
  const swarm = createLightSwarm(new THREE.Scene(), { hullBytes: await ensureLightHullBytes() });
  t.after(() => { battle.destroy(); fence.dispose(); swarm.dispose(); setActivePoseFeed(null); });
  bus.on('swarm:broodRemains', p => combat._onBroodRemains.call({ state, helpers }, p));
  const joint = { create({ targetId }) { state.player.tether = { active: true, targetId }; } };
  let pilot;
  function step(n) {
    for (let i = 0; i < n; i++) {
      state.tick++;
      state.simTime += dt;
      battle.update(dt, state);
    }
  }
  const scene = bloodMotion({ state, spawn, step, pilot(fn) { pilot = fn; },
    system: id => id === 'battle' ? battle : { kernel: { attachments: joint } } }, pl);
  const camera = new THREE.OrthographicCamera(-150, 150, 85, -85, .1, 500);
  camera.position.y = 200;
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  state.render = { lightSwarm: swarm, camera };
  const owner = { _snapshotFence: fence, _foundrySet: { root: { visible: true } } };
  const world = createPresentationWorld();
  const publisher = createPresentationPublisher(world, state, { journal });
  function present() {
    const frame = review.publish(journal);
    publisher.consume(frame, { atomic: true, tableOwnsPose: true });
    const feed = getActivePoseFeed();
    if (feed?.active) world.applySharedPoseTable(feed.snapshot, true, feed.tableReader);
  }
  const { review, preCaptureSteps, holdFrames, strip } = scene;
  for (let i = 0; i < preCaptureSteps + holdFrames; i++) {
    pilot(i);
    step(1);
    if (i === 0) journal.requestRebuild('world-stills');
    present();
    if (i === 0) {
      assert.equal(journal.needsRebuild(), false);
      const first = getActivePoseFeed();
      assert.ok(first?.active);
      journal.requestRebuild('world-stills-final');
      present();
      assert.equal(journal.needsRebuild(), false);
      const final = getActivePoseFeed();
      assert.ok(final?.active);
      assert.notEqual(final, first);
      present();
      assert.equal(getActivePoseFeed(), final);
      assert.equal(publisher.getDiagnostics().fullRebuilds, 2);
      assert.equal(publisher.getDiagnostics().fallbackRebuilds, 0);
    }
    fence.publish(world, state.simTime, 1, getActivePoseFeed());
    swarm.update(fence.pair, { x: 0, z: 0 }, true, !!state.settings.video.motionReduce, camera);
    if (i >= preCaptureSteps && (i + 1 - preCaptureSteps) % (holdFrames / strip) === 0) review.picture(owner, true);
  }
  const result = review.report();
  assert.equal(getActivePoseFeed(), null);
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(state.entityIndex.payloads.filter(e => e.data?.broodRemain?.kind === 'drone_hull').length, 3);
  assert.equal(result.panels[0].welds, 0);
  assert.ok(result.panels.some(p => p.welds > 0 && p.rope > 0));
  result.panels[2].submitted = false;
  assert.deepEqual(review.report().missing, ['nine submitted Foundry panels']);
  result.panels[2].submitted = true;
  for (const p of result.panels) p.welds = 0;
  assert.deepEqual(review.report().missing, ['welds']);
});
