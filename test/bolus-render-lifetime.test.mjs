import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BOLUS_SECTOR_ID } from '../src/data/theBolus.js';
import { syncBolusView, disposeBolusView } from '../src/render/bolusView.js';
import { syncMarrowCone, disposeMarrowCone } from '../src/render/marrowCone.js';
import { bolusCableStyle, applyBolusCableProfile } from '../src/render/bolusCable.js';
import { resolveMasslineCableProfile } from '../src/render/masslinePresentation.js';
import { createMasslineCenterline, writeMasslineCenterline, createMasslineRibbonSurface, writeMasslineRibbonSurface } from '../src/render/masslineCableSurface.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';

test('Bolus roots are lazy, retired with their scene, and rebuilt for a new seed', () => {
  const renderer = {
    scene: new THREE.Scene(),
    state: { meta: { seed: 7 }, simTime: 0, world: { currentSectorId: 'sector_helios' }, entityList: [] },
  };
  syncBolusView(renderer);
  syncMarrowCone(renderer);
  assert.equal(renderer.scene.children.length, 0, 'an ordinary sector allocates no interior scene');
  renderer.state.world.currentSectorId = BOLUS_SECTOR_ID;
  syncBolusView(renderer);
  syncMarrowCone(renderer);
  const oldView = renderer._bolusView;
  const oldSpot = renderer._marrowSpot;
  let released = 0;
  oldView.ribs[0].geometry.addEventListener('dispose', () => released++);
  disposeBolusView(renderer);
  disposeMarrowCone(renderer);
  assert.equal(released, 1);
  assert.equal(oldView.group.parent, null);
  assert.equal(renderer._marrowSpot, null, 'the searchlight request is retired with the view');
  assert.equal(renderer.scene.children.length, 0);
  renderer.scene = new THREE.Scene();
  syncBolusView(renderer);
  syncMarrowCone(renderer);
  assert.notEqual(renderer._bolusView, oldView);
  assert.equal(renderer._bolusView.group.parent, renderer.scene);
  const second = renderer._bolusView;
  renderer.state.meta.seed = 8;
  syncBolusView(renderer);
  assert.notEqual(renderer._bolusView, second);
  assert.equal(second.group.parent, null);
  const lost = renderer._bolusView;
  lost.ribs[0].geometry.addEventListener('dispose', () => released++);
  disposeBolusView(renderer, { disposeGpu: false });
  disposeMarrowCone(renderer, { disposeGpu: false });
  assert.equal(released, 1, 'lost-context retirement detaches without emitting GPU disposal');
});

test('the Bolus holds its full throat pose until the presented world advances', () => {
  resetWorldFrame();
  const flags = { 'bolus:crestHoldUntil': 2.015, 'bolus:baleenKickUntil': 2.015 };
  const state = { meta: { seed: 7 }, simTime: 1.99, playerId: 1,
    entities: new Map([[1, { vel: { x: 20, z: 0 } }]]), entityList: [],
    world: { currentSectorId: BOLUS_SECTOR_ID, alienEcology: { sectorFlags: flags } } };
  const renderer = { state, scene: new THREE.Scene() };
  const present = (presentedS, wallDt = 0.016) => {
    beginWorldFrame({ presentedS, wallDt });
    syncBolusView(renderer);
  };
  try {
    present(1.99);
    const view = renderer._bolusView;
    const pose = () => [view.acid.position.z, view.cilia[0].rotation.x, view.iris[0].position.x,
      view.lights[0].intensity, view.ribRadial, view.baleen[0].rotation.x];
    const initial = pose();
    state.simTime = 2.2;
    present(1.99, 0.064);
    assert.deepEqual(pose(), initial, 'a worker reply cannot advance a held picture');

    present(2.006, 0.064);
    const slow = pose();
    assert.ok(Math.abs(slow[0] - initial[0] - 0.224) < 1e-9, 'acid moves at the 16 ms world step');
    assert.notEqual(slow[1], initial[1]);
    assert.equal(slow[2], 244, 'the iris opens at the displayed moment');
    assert.notEqual(slow[3], initial[3]);
    assert.deepEqual(slow.slice(4), initial.slice(4), 'crest and baleen have yet to expire');

    present(2.022);
    assert.equal(view.ribRadial, 0);
    assert.equal(view.baleen[0].rotation.x, 0);
  } finally {
    disposeBolusView(renderer);
    resetWorldFrame();
  }
});

test('uvula hold styles reach the resident cable shape without mutating attachments', () => {
  const attachment = Object.freeze({ state: 'active', ownerId: 1, targetId: 2 });
  const uvula = { id: 2, data: { bolus: { role: 'uvula', hold: 0.2 } } };
  const state = { playerId: 1, player: { tether: { phase: 'loaded' } },
    combat: { attachments: { byId: { line: attachment } } }, entityList: [uvula] };
  const line = createMasslineCenterline();
  const ribbon = createMasslineRibbonSurface();
  try {
    for (const [hold, sag, width] of [[0.2, 18, 1.2], [0.5, 0, 2.4]]) {
      uvula.data.bolus.hold = hold;
      const style = bolusCableStyle(state);
      const profile = applyBolusCableProfile(resolveMasslineCableProfile({ chord: 100, bowMagnitude: style.sag }), style);
      writeMasslineCenterline(line, { ax: 0, az: 0, dx: 100, dz: 0, px: 0, pz: 1, segments: profile.segments, slackBow: style.sag });
      writeMasslineRibbonSurface(ribbon, line, profile.coreHalfWidth, 1.5);
      assert.equal(style.sag, sag);
      assert.ok(Math.abs(ribbon.positions[2] - ribbon.positions[5] - width) < 0.2);
      assert.equal(profile.coreHalfWidth * 2, width);
      assert.ok(Math.abs(Math.max(...line.z.subarray(0, line.count)) - sag) < 0.3);
    }
    assert.equal(attachment.bolusCable, undefined);
  } finally { ribbon.geometry.dispose(); }
});
