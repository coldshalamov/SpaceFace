import assert from 'node:assert/strict';
import test from 'node:test';
import { createVisualFactory, invalidateVisualFactoryCaches, setFactoryPresentationNow } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { freezeStaticChildMatrices } from '../src/render/staticChildMatrices.js';

const entity = (data, radius, type = 'prop') => ({
  id: 345, type, data, alive: true, pos: { x: 0, z: 0 }, radius, rot: .6,
});
const props = () => installVisualOverrides(createVisualFactory());

test.afterEach(() => {
  invalidateVisualFactoryCaches();
  setFactoryPresentationNow(null);
});

test('the three round props survive the live factory and share the pressure shell material', () => {
  const f = props();
  const barrel = f.build(entity({ volatileBarrel: true }, 7));
  const spilled = f.build(entity({ volatileBarrel: true }, 5, 'debris'));
  const drone = f.build(entity({ pl64Heckler: true }, 5));
  const repaired = f.build(entity({ pl64Heckler: true, tapedUp: true }, 5));
  assert.equal(barrel.name, 'VolatileBarrel');
  assert.equal(drone.name, 'HecklerDrone');
  assert.equal(barrel.children[0].geometry, spilled.children[0].geometry);
  assert.equal(spilled.children[0].scale.x, 5);
  assert.equal(barrel.children[0].scale.x, 7);
  assert.notEqual(drone.children[0].geometry, repaired.children[0].geometry);
  for (const obj of [barrel, spilled, drone, repaired]) {
    const [body] = obj.children;
    assert.equal(obj.children.length, 1);
    assert.ok(body.isMesh);
    assert.equal(body.material, barrel.children[0].material);
    assert.ok(body.material.vertexColors && body.material.map);
    const g = body.geometry;
    assert.equal(g.groups.length, 0);
    assert.equal(g.attributes.color.count, g.attributes.position.count);
    assert.equal(g.attributes.uv.count, g.attributes.position.count);
    assert.ok((g.index?.count ?? g.attributes.position.count) <= 1100 * 3);
  }
  const gong = f.build(entity({ isTheGong: true }, 18));
  assert.equal(gong.name, 'HangingGong');
  assert.equal(gong.getObjectByName('Suspended bronze striking plate').material, barrel.children[0].material);
});

test('the gong rocks from the strike and its signal settles with the presentation clock', () => {
  const f = props();
  const subject = entity({ isTheGong: true }, 18);
  const before = JSON.stringify(subject);
  const gong = f.build(subject);
  const plate = gong.getObjectByName('Suspended bronze striking plate');
  const lamps = gong.getObjectByName('Gong signal lenses');
  freezeStaticChildMatrices(gong);
  gong.updateMatrixWorld(true);
  const seated = lamps.matrixWorld.clone();
  const idle = lamps.position.y;
  const rest = plate.onBeforeRender;
  const draw = t => { setFactoryPresentationNow(t); plate.onBeforeRender(); };
  draw(1);
  gong.userData.onGongStrike({ dirX: 0, dirZ: 1 });
  draw(1.06);
  const brightest = lamps.position.y;
  assert.ok(brightest > idle && plate.parent.rotation.x < -.1);
  assert.equal(lamps.matrix.elements[13], brightest);
  assert.ok(!lamps.matrixWorld.equals(seated));
  const rocking = plate.parent.rotation.x;
  draw(1.06);
  assert.equal(plate.parent.rotation.x, rocking);
  draw(1.65);
  assert.ok(lamps.position.y < brightest && lamps.position.y > idle);
  draw(2.4);
  assert.equal(lamps.position.y, idle);
  assert.ok(lamps.matrixWorld.equals(seated));
  assert.ok(plate.parent.rotation.x === 0);
  assert.equal(plate.onBeforeRender, rest);
  gong.userData.onGongStrike({ dirZ: 1, reducedMotion: true, reducedFlash: true });
  draw(2.46);
  assert.ok(plate.parent.rotation.x === 0);
  assert.ok(lamps.position.y > idle && lamps.position.y < brightest);
  gong.userData.onGongStrike({ lampsOnly: true });
  draw(2.52);
  assert.ok(plate.parent.rotation.x === 0);
  assert.ok(Math.abs(lamps.position.y - brightest) < .00001);
  assert.equal(JSON.stringify(subject), before);
});
