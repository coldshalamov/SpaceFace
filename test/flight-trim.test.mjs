import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { bindAuthoredMotion } from '../src/contracts/motionBank.js';
import { attachAuthoredMotionDriver } from '../src/render/authoredMotion.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { createDamagePose } from '../src/render/ships/shipDamage.js';

const { pilots } = JSON.parse(readFileSync('assets/ships/render-packages/pilots.json'));

// Use the actual released scene hierarchy, transforms, mesh membership and
// linked bank. The visibility walk needs no vertex data or textures.
function rig(key, id = 17) {
  const pilot = pilots.find(entry => entry.key === key);
  const meta = JSON.parse(readFileSync(pilot.metadataUrl));
  const bank = JSON.parse(readFileSync(meta.runtime.motionBank.uri));
  const bytes = readFileSync(pilot.outputDir + '/render.glb');
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const root = new THREE.Group();
  function load(index) {
    const source = gltf.nodes[index];
    const node = source.mesh == null ? new THREE.Group() : new THREE.Mesh();
    node.name = source.name;
    if (source.translation) node.position.fromArray(source.translation);
    if (source.rotation) node.quaternion.fromArray(source.rotation);
    if (source.scale) node.scale.fromArray(source.scale);
    if (source.matrix) node.applyMatrix4(new THREE.Matrix4().fromArray(source.matrix));
    for (const child of source.children || []) node.add(load(child));
    return node;
  }
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) root.add(load(index));
  const controller = bindAuthoredMotion(root, bank);
  const ship = { id, type: 'ship', rot: 0, angVel: 2.2, _nozzleControl: { main: 80 } };
  const detach = attachAuthoredMotionDriver(root, ship, [controller]);
  function step(at, reducedMotion = false) {
    root.userData.updateAuthoredMotion(ship, at, { reducedMotion });
  }
  return { ship, root, step, controller, detach, part: name => controller.groups.get(name).nodes[0] };
}

for (const lod of [0, 1, 2]) {
  const suffix = lod ? '-lod' + lod : '';
  test('Hitch counter-steers the dish and throttles all six blades on released LOD' + lod, () => {
    const { part, step, detach, ship } = rig('kestrel' + suffix);
    const before = JSON.stringify(ship);
    const blades = Array.from({ length: 6 }, (_, i) => part('kestrel_iris_' + i));
    const radius = node => Math.hypot(node.position.y, node.position.z);
    const home = blades.map(radius);
    const dish = part('kestrel_dish');
    for (let frame = 0; frame <= 24; frame++) step(frame / 60);
    assert.ok(dish.rotation.y > .43 && dish.rotation.y < .46);
    blades.forEach((node, i) => assert.ok(Math.abs(home[i] - radius(node) - .3) < .001));
    const held = dish.rotation.y;
    step(.4);
    assert.equal(dish.rotation.y, held);
    assert.equal(JSON.stringify(ship), before);
    step(.42, true);
    assert.equal(dish.rotation.y, 0);
    assert.deepEqual(blades.map(radius), home);
    detach();
  });

  test('Shiv and Hornet turn, then flare differentially on released LOD' + lod, () => {
    for (const [key, group] of [
      [lod ? 'wasp-production-v1' : 'wasp', 'wasp_winglet'], ['hornet-production-v1', 'hornet_flap'],
    ]) {
      const { ship, step, part, detach } = rig(key + suffix);
      const port = part(group + '_p'), starboard = part(group + '_s');
      for (let i = 0; i <= 30; i++) step(i / 60);
      assert.ok(port.rotation.x > .13 && starboard.rotation.x > .13);
      const turn = starboard.rotation.x;
      ship.angVel = 0;
      ship._nozzleControl = { reverse: 100 };
      step(31 / 60);
      assert.ok(starboard.rotation.x > turn * .75, 'a reversal eases in');
      for (let i = 32; i <= 62; i++) step(i / 60);
      assert.ok(port.rotation.x > .13 && starboard.rotation.x < -.13);
      if (group === 'hornet_flap') assert.ok(part('hornet_canard_p').rotation.z > .10);
      starboard.visible = false;
      step(63 / 60);
      assert.equal(Math.abs(starboard.rotation.x), 0);
      assert.ok(port.rotation.x > .13);
      detach();
    }
  });
}

test('patrol and faction variants have real moving hardware and never clone it on reattach', () => {
  for (const key of ['wasp-free-militia', 'wasp-mts-escort', 'wasp-quiet-ghost', 'wasp-scn-patrol',
    'hornet-scn-customs-cutter', 'hornet-scn-interdictor']) {
    const { step, root, controller, ship, part, detach } = rig(key);
    ship.angVel = 0;
    const isWasp = key.startsWith('wasp');
    const gun = part(isWasp ? 'wasp_guns' : 'hornet_tippod_s');
    const leaf = gun.children[0];
    assert.ok(leaf.isMesh && leaf.geometry.index.count > 0, key);
    step(0);
    root.updateMatrixWorld(true);
    const before = leaf.matrixWorld.clone();
    controller.handleEvent('encounter:predationEngaged', {}, 0);
    for (let i = 1; i <= 14; i++) step(i / 60);
    root.updateMatrixWorld(true);
    assert.ok(leaf.matrixWorld.elements[12] - before.elements[12] > .2, key);
    detach();
    const detachAgain = attachAuthoredMotionDriver(root, ship, [controller]);
    assert.equal(gun.children.length, 1);
    assert.equal(gun.children[0].id, leaf.id);
    detachAgain();
  }
});

test('the Hornet sheds and restores the collar with its port gun, even with motion reduced', () => {
  const { root, step, part, detach } = rig('hornet-production-v1');
  const port = part('hornet_tippod_p').children[0], starboard = part('hornet_tippod_s').children[0];
  const pod = root.getObjectByName('LOD0_MOTION_HORNET_TIPPOD_P_HOOK_SECONDARY_TIPPOD_Armor');
  const damage = createDamagePose(root, { secondary: [pod] });
  damage({ hull: 7, hullMax: 100 });
  step(.2, true);
  assert.ok(!pod.visible && !port.visible && starboard.visible);
  damage({ hull: 100, hullMax: 100 });
  step(.3);
  assert.ok(pod.visible && port.visible && starboard.visible);
  detach();
});

test('three ships share one hardware draw while the carrier follows each pivot', () => {
  for (const key of ['wasp', 'hornet-production-v1']) {
    const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
    const ships = [1, 2, 3].map(id => rig(key, id));
    const roots = ships.map(craft => craft.root);
    const leaves = [];
    for (const { root, ship, step } of ships) {
      scene.add(root);
      root.position.x = ship.id * 30;
      root.traverse(node => {
        if (!node.isMesh) return;
        if (node.name?.startsWith('FlightTrim_')) leaves.push(node);
        else node.visible = false; // measure only the added hardware
      });
      step(0);
      crowd.bind(root, null, ship.id, 1, 'ship', null);
    }
    const group = key === 'wasp' ? 'wasp_winglet_p' : 'hornet_flap_p';
    const foil = ships[0].part(group).children[0];
    for (const direction of [1, -1]) {
      ships[0].ship.angVel = direction * 2.2;
      ships[0].step(direction > 0 ? .4 : .8);
      scene.updateMatrixWorld(true);
      const stats = crowd.sync(roots);
      assert.equal(stats.instances, key === 'wasp' ? 9 : 18);
      assert.equal(stats.drawCalls, 1);
      assert.ok(leaves.every(leaf => leaf.layers.mask === 0 && crowd.shares(leaf)));
      const draw = scene.children.find(node => node.isBatchedMesh);
      const matrices = Array.from({ length: draw.count }, (_, i) => {
        const matrix = new THREE.Matrix4();
        draw.getMatrixAt(i, matrix);
        return matrix;
      });
      assert.ok(matrices.some(m => m.elements.every((x, i) => Math.abs(x - foil.matrixWorld.elements[i]) < .0001)));
      crowd.end();
    }
    crowd.dispose();
    for (const craft of ships) craft.detach();
  }
});

test('idle fallback observes wrapped yaw and world acceleration without mistaking drift for thrust', () => {
  const { ship, step, part, detach } = rig('kestrel');
  delete ship._nozzleControl;
  const blade = part('kestrel_iris_1'), home = blade.position.clone();
  ship.angVel = 0;
  ship.vel = { x: 80, z: 20 };
  ship.rot = Math.PI - .04;
  step(0);
  ship.rot = -Math.PI + .04;
  step(.04);
  assert.ok(part('kestrel_dish').rotation.y > 0);
  assert.equal(blade.position.distanceTo(home), 0);
  ship.vel.x -= 20;
  step(.14);
  assert.ok(blade.position.distanceTo(home) > .15);
  ship.flags = { docked: true };
  step(.16);
  assert.equal(blade.position.distanceTo(home), 0);
  detach();
});

test('discrete ignition owns travel, then throttle comes back after stow, reset clears all motion', () => {
  const { step, part, root, controller, detach } = rig('kestrel');
  const petal = part('kestrel_iris_1'), rest = petal.position.clone();
  const travel = () => petal.position.distanceTo(rest);
  for (let i = 0; i <= 24; i++) step(i / 60);
  assert.ok(travel() > .29);
  controller.handleEvent('ship:boostPreKick', {}, .4);
  step(.4);
  assert.ok(travel() > .29, 'same-time handoff preserves the current pose');
  for (let i = 25; i <= 48; i++) step(i / 60);
  assert.ok(Math.abs(travel() - .4) < .001);
  controller.handleEvent('ship:boostStart', {}, .8);
  for (let i = 49; i <= 110; i++) step(i / 60);
  assert.ok(Math.abs(travel() - .72) < .001);
  controller.handleEvent('ship:boostStop', {}, 110 / 60);
  for (let i = 111; i <= 200; i++) step(i / 60);
  assert.ok(Math.abs(travel() - .3) < .001);
  assert.equal(root.userData.resetAuthoredMotionForReuse(), true);
  step(201 / 60);
  assert.equal(travel(), 0);
  detach();
});

test('trim is independent of frame subdivision and forgets a rewind', () => {
  const poses = [30, 60, 120].map(rate => {
    const { step, part, detach } = rig('kestrel');
    for (let i = 0; i <= rate / 10; i++) step(i / rate);
    const angle = part('kestrel_dish').rotation.y;
    step(0);
    assert.equal(part('kestrel_dish').rotation.y, 0);
    detach();
    return angle;
  });
  assert.ok(poses[0] > .1 && Math.max(...poses) - Math.min(...poses) < 1e-10);
});

test('retaliating turret tracks pilot zero via combat, ramps and brakes, then parks on loss', () => {
  const tracker = createShipMicroMotionTracker();
  const root = new THREE.Group(), hull = new THREE.Group(), mount = new THREE.Group(), head = new THREE.Group();
  root.add(hull); hull.add(mount); mount.add(head);
  Object.assign(root.userData, { hull, weapons: [mount] });
  Object.assign(mount.userData, { isTurret: true, turretHead: head });
  const owner = { id: 42, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    data: { combat: { targetId: 0 } } };
  const pilot = { id: 0, pos: { x: 100, z: 100 } };
  const options = { playerId: 0, entities: new Map([[0, pilot]]) };
  const speeds = [];
  for (let i = 0; i < 40; i++) {
    tracker.updateCraftMicroMotion(owner, root, 1 + i / 60, 1 / 60, options);
    speeds.push(mount.userData.turretSpeed);
  }
  assert.ok(speeds[0] > 0 && speeds[0] < speeds[4]);
  assert.ok(Math.max(...speeds) <= 3.4 + 1e-10);
  assert.ok(speeds[17] < speeds[10]);
  assert.ok(Math.abs(head.rotation.y + Math.PI / 4) < 1e-8);
  pilot.alive = false;
  for (let i = 40; i < 100; i++) tracker.updateCraftMicroMotion(owner, root, 1 + i / 60, 1 / 60, options);
  assert.equal(head.rotation.y, 0);
});
