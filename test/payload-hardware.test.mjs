import assert from 'node:assert/strict';
import test from 'node:test';
import { Raycaster, Vector3 } from 'three';
import { createVisualFactory, invalidateVisualFactoryCaches } from '../src/render/visualFactory.js';
import { stubCanvas } from './helpers/canvasStub.mjs';

function visibleParts(root) {
  const parts = [];
  root.traverseVisible(o => { if (o.isMesh || o.isPoints) parts.push(o); });
  return parts;
}

test('the rescue viewport faces out and the five idle props share the original triangle budget', t => {
  const prior = globalThis.document;
  globalThis.document = { createElement: stubCanvas };
  t.after(() => {
    invalidateVisualFactoryCaches();
    if (prior === undefined) delete globalThis.document;
    else globalThis.document = prior;
  });
  const factory = createVisualFactory();
  let id = 0;
  const build = (type, data) => factory.build({ id: ++id, type, data, team: 1, radius: 6, pos: { x: 0, z: 0 } });
  const cargo = build('payload', {});
  const rescue = build('payload', { payloadType: 'survivor_pod' });
  const bottle = build('payload', { volatileClass: 'explosive' });
  const node = build('ship', { circuitNode: true });
  const robot = build('drone', { kind: 'excavation_robot' });
  const parts = [cargo, rescue, bottle, node, robot].map(visibleParts);
  assert.deepEqual(parts.map(p => p.length), [4, 5, 2, 2, 3]);
  let triangles = 0;
  for (const { geometry, material } of parts.flat()) {
    assert.ok(!Array.isArray(material));
    triangles += (geometry.index?.count ?? geometry.attributes.position.count) / 3;
  }
  assert.ok(triangles <= 3164, `idle props have ${triangles} triangles`);

  rescue.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(10, 0, 0), new Vector3(-1, 0, 0));
  const [hit] = ray.intersectObjects(visibleParts(rescue), false);
  assert.equal(hit.object.name, 'SurvivorPodViewportGlass');

  const other = build('drone', { kind: 'excavation_robot' });
  const gear = robot.getObjectByName('ExcavatorDriveGear');
  const twin = other.getObjectByName(gear.name);
  assert.equal(gear.geometry.uuid, twin.geometry.uuid);
  const dig = { data: { digging: true } };
  robot.userData.updateRuntimeState(dig, 1);
  assert.notEqual(gear.rotation.y, twin.rotation.y);
  const active = visibleParts(robot);
  assert.equal(active.length, 6);
  const chips = active.find(o => o.isPoints);
  const tip = chips.parent.children.find(o => o.isMesh && o.position.x > 0);
  const reach = tip.position.x, revision = chips.geometry.attributes.position.version;
  robot.userData.updateRuntimeState(dig, 1.2);
  assert.notEqual(tip.position.x, reach);
  assert.ok(chips.geometry.attributes.position.version > revision);
  robot.userData.updateRuntimeState({ data: { digging: false } }, 2);
  assert.equal(visibleParts(robot).length, 3);
});
