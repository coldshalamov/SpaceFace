import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BOLUS_SECTOR_ID } from '../src/data/theBolus.js';
import { syncBolusView, disposeBolusView } from '../src/render/bolusView.js';
import { syncMarrowCone, disposeMarrowCone } from '../src/render/marrowCone.js';
import { lightCensusSignature, shadowCensusEpoch } from '../src/render/shadowDepthAdmission.js';

test('Bolus lights are logical and never change the rendered light census across mount, exit and reentry', () => {
  const player = { alive: true, pos: { x: 0, z: 0 }, rot: 0 };
  const renderer = {
    scene: new THREE.Scene(),
    state: { meta: { seed: 7 }, simTime: 0, world: { currentSectorId: 'sector_helios' },
      playerId: 1, entities: new Map([[1, player]]), entityList: [player] },
    _frameMembrane: { toLocal(pos, out) { out.x = pos.x - 100; out.z = pos.z + 50; return out; } },
  };
  const initialEpoch = shadowCensusEpoch();
  const emptySignature = lightCensusSignature(renderer.scene);
  syncBolusView(renderer);
  syncMarrowCone(renderer);
  assert.equal(shadowCensusEpoch(), initialEpoch, 'ordinary sectors allocate and invalidate nothing');

  try {
    renderer.state.world.currentSectorId = BOLUS_SECTOR_ID;
    syncBolusView(renderer);
    assert.equal(shadowCensusEpoch(), initialEpoch, 'lanterns are logical lights: no census change');
    syncMarrowCone(renderer);
    assert.equal(shadowCensusEpoch(), initialEpoch, 'the searchlight is a logical light too');
    const view = renderer._bolusView;
    const spot = renderer._marrowSpot;
    const mountedEpoch = shadowCensusEpoch();
    const mountedSignature = lightCensusSignature(renderer.scene);
    assert.equal(mountedSignature, emptySignature, 'no GPU light is mounted or removed');
    assert.deepEqual(view.lightGroup.position.toArray(), view.group.position.toArray());
    assert.ok(view.lights.every((light) => light.intensity > 0));
    assert.ok(spot.intensity > 0);

    renderer.state.entities.delete(1);
    syncMarrowCone(renderer);
    assert.equal(spot.intensity, 0, 'the player-mounted spotlight is dark without a player');
    renderer.state.entities.set(1, player);
    syncMarrowCone(renderer);
    assert.ok(spot.intensity > 0, 'the spotlight returns when the player returns');
    assert.equal(shadowCensusEpoch(), mountedEpoch, 'player loss does not change light membership');

    renderer.state.world.currentSectorId = 'sector_helios';
    syncBolusView(renderer);
    syncMarrowCone(renderer);
    assert.equal(view.group.visible, false);
    assert.ok(view.lights.every((light) => light.intensity === 0));
    assert.equal(spot.intensity, 0);
    assert.equal(lightCensusSignature(renderer.scene), mountedSignature,
      'inactive lights remain in the same rendered census');
    assert.equal(shadowCensusEpoch(), mountedEpoch);

    renderer.state.world.currentSectorId = BOLUS_SECTOR_ID;
    syncBolusView(renderer);
    syncMarrowCone(renderer);
    assert.equal(renderer._bolusView, view);
    assert.equal(renderer._marrowSpot, spot);
    assert.ok(view.lights.every((light) => light.intensity > 0));
    assert.ok(spot.intensity > 0);
    assert.equal(lightCensusSignature(renderer.scene), mountedSignature);
    assert.equal(shadowCensusEpoch(), mountedEpoch);

    disposeBolusView(renderer);
    disposeMarrowCone(renderer);
    assert.equal(shadowCensusEpoch(), mountedEpoch, 'teardown leaves the census alone');
    assert.equal(lightCensusSignature(renderer.scene), emptySignature);
    assert.equal(view.lightGroup.parent, null);
    const retiredEpoch = shadowCensusEpoch();
    disposeBolusView(renderer);
    disposeMarrowCone(renderer);
    assert.equal(shadowCensusEpoch(), retiredEpoch, 'repeat retirement does not invalidate');
  } finally {
    disposeBolusView(renderer);
    disposeMarrowCone(renderer);
  }
});
