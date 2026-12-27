import assert from 'node:assert/strict';
import test from 'node:test';
import { Raycaster, Vector3 } from 'three';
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

test('the inverted Heckler has a continuous rear cap and recessed speaker button', () => {
  const f = props();
  const axis = new Vector3(1, 0, 0);
  for (const tapedUp of [false, true]) {
    const drone = f.build(entity({ pl64Heckler: true, tapedUp }, 5));
    drone.rotation.z = Math.PI;
    drone.updateMatrixWorld(true);
    const [body] = drone.children;
    // Probe just inside the apothem, starting below the repair tape.
    for (const [radius, y, sign] of [[.27, -.64, 1], [.061, .478, -1]]) {
      const direction = new Vector3(0, sign, 0).applyAxisAngle(axis, .68).transformDirection(body.matrixWorld);
      for (let i = 0; i < 32; i++) {
        const a = i * Math.PI / 16 + .005;
        const start = new Vector3(radius * .972 * Math.sin(a), y - .04 * sign, radius * .972 * Math.cos(a))
          .applyAxisAngle(axis, .68).applyMatrix4(body.matrixWorld);
        const hit = new Raycaster(start, direction).intersectObject(body)[0];
        assert.ok(Math.abs(hit?.distance - .2) < 1e-5, `cap y=${y}, sample ${i}, taped=${tapedUp}`);
      }
    }
  }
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

test('the janitor roller follows real displacement and holds when the sweeper stops', () => {
  const bot = props().build(entity({ isJanitorBot: true }, 8));
  freezeStaticChildMatrices(bot);
  const brush = bot.getObjectByName('Scrap intake roller');
  function move(x) {
    bot.position.x = x;
    bot.updateMatrixWorld(true);
    brush.onBeforeRender();
    return brush.matrix.clone();
  }
  const start = move(0), out = move(2);
  assert.ok(!out.equals(start));
  assert.ok(move(2).equals(out));
  assert.ok(move(0).equals(start));
});

test('the severed jaw closes, recocks, and stays spent without animating a reduced-motion snap', () => {
  const jaw = props().build(entity({ pl68IronMawJaw: true, jawArmed: true }, 16));
  freezeStaticChildMatrices(jaw);
  jaw.updateMatrixWorld(true);
  const spring = jaw.getObjectByName('Iron Maw spring block');
  const gauge = jaw.getObjectByName('Remaining spring travel');
  const left = jaw.getObjectByName('Upper cutting jaw');
  const right = jaw.getObjectByName('Lower cutting jaw');
  const draw = t => {
    setFactoryPresentationNow(t);
    spring.onBeforeRender();
    return Math.abs(left.matrix.elements[2]);
  };
  const open = draw(1);
  jaw.userData.onJawSnap(1, false);
  const closed = draw(1.1);
  assert.ok(open > .35 && closed < .06);
  assert.ok(left.matrix.elements[2] * right.matrix.elements[2] < 0);
  assert.ok(gauge.scale.z < .7);
  assert.ok(draw(2.1) > closed);
  assert.equal(draw(3.7), open);
  jaw.userData.onJawSnap(2, true);
  assert.equal(draw(3.81), open);
  assert.ok(gauge.scale.z < .35);
  jaw.userData.onJawSnap(3, false);
  assert.equal(draw(4), closed);
  assert.equal(draw(14), closed);
  assert.ok(gauge.position.y < .21);
});
