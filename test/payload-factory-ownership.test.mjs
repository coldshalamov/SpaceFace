import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bracketEntitySpec } from '../src/systems/bracket.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides, packagedPropSpec } from '../src/render/visualOverrides.js';

function payload(data) {
  return { type: 'payload', radius: 5, pos: { x: 0, z: 0 }, data };
}

test('the release factory keeps active payload artwork through cargo admission', () => {
  const factory = installVisualOverrides(createVisualFactory(), {
    releaseMode: true, directAuthoredMount: true, authoredWholeShipsOnly: true,
  });
  let id = 20;
  function build(spec) {
    const entity = { id: id++, alive: true, ...spec };
    assert.equal(packagedPropSpec(entity), null);
    const root = factory.build(entity);
    assert.equal(root.userData.requestAuthoredUpgrade, undefined);
    assert.ok(root.children.length);
    return root;
  }
  const pod = build(payload({ payloadType: 'survivor_pod' }));
  const lamp = pod.getObjectByName('SurvivorPodDistressLamp');
  assert.ok(lamp?.visible && lamp.material === pod.userData.survivorMaydayLamp.material);
  for (const switchyardDerailed of [false, true]) {
    const car = build(payload({ payloadType: 'switchyard_freight', commodityId: 'cmdty_food', switchyardDerailed }));
    assert.equal(car.userData.visualLanguage, switchyardDerailed ? 'switchyard-freight-derailed' : 'switchyard-freight');
  }
  const ball = build(bracketEntitySpec('ball'));
  assert.ok(ball.getObjectByName('stitched_scrapball')?.visible);
  assert.equal(build(payload({ foldAberrant: { role: 'corner' } })).name, 'SF_UnclosedCorner');
  assert.equal(build(payload({ foldAberrant: { role: 'plate' } })).name, 'SF_UnclosedPlate');
});

test('explicit packages and rescue hardware take priority, and loose cargo still upgrades', () => {
  const survivor = { payloadType: 'survivor_pod' };
  const file = 'places/place_lane_beacon.glb';
  assert.equal(packagedPropSpec(payload({ ...survivor, packagedPropFile: file })).file, file);
  assert.equal(packagedPropSpec(payload({ ...survivor, rescuePriority: true })).file, 'places/place_47a_rescue_capsule.glb');
  for (const data of [
    { payloadType: 'wreck_squatter', tetherRole: 'survivor_pod' },
    { commodityId: 'cmdty_food' },
    { foldAberrant: { role: 'unknown' } },
  ]) {
    assert.equal(packagedPropSpec(payload(data)).file, 'pods/pod_cargo_container.glb');
  }
});
