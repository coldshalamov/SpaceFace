import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { pl16TwelvePointFour, PL16_MARKS } from '../src/systems/plants/pl16TwelvePointFour.js';
import { buildAdventureProp } from '../src/render/adventurePropVisuals.js';
import { storyProps } from '../src/render/adventurePropStories.js';
import { missionProps, clueDebris } from '../src/render/adventurePropFreight.js';
import { freezeStaticChildMatrices } from '../src/render/staticChildMatrices.js';

const enamel = new THREE.MeshStandardMaterial({ vertexColors: true });
const lamp = new THREE.MeshStandardMaterial({ emissive: 0xffb457 });
function mount(entity, seconds = () => 0) {
  return buildAdventureProp(entity, tinted => { assert.equal(tinted, true); return enamel; }, () => lamp, seconds);
}

test('the Swarm mascot wears its own two digits and flashes only during a signal', () => {
  let time = .03;
  const make = number => mount({ type: 'debris', radius: 6, data: {
    runtimeOwner: 'plants', parentType: 'story_prop', plants: { pl332: { role: 'mascot', number } },
    lampsFlashing: true, lampFlashUntil: .3,
  } }, () => time);
  const a = make(13), b = make(88), c = make(13);
  assert.equal(a.name, 'Pace drone N.13');
  const [body, lights] = a.children[0].children;
  assert.equal(body.geometry, b.children[0].children[0].geometry);
  assert.equal(lights.geometry, c.children[0].children[1].geometry);
  assert.ok(lights.geometry.index.count < b.children[0].children[1].geometry.index.count);
  assert.ok(body.geometry.index.count + b.children[0].children[1].geometry.index.count <= 800 * 3);
  assert.equal(lights.position.y, 0);
  time = .51;
  lights.onBeforeRender();
  assert.ok(lights.position.y < 0);
  assert.equal(c.children[0].children[1].position.y, 0);
  assert.equal(make(99), null);
});

test('the five Adventure towns inherit one physical 12.4 inscription from the live plant', () => {
  const plant = Object.create(pl16TwelvePointFour);
  const state = { mode: 'flight', world: {}, playerId: 0, entities: new Map([[0, { pos: { x: 0, z: 0 } }]]) };
  const helpers = { spawnEntity(e) {
    e.id = state.entities.size;
    state.entities.set(e.id, e);
    return e;
  } };
  plant.init({ state, helpers });
  let shared;
  try {
    for (const currentSectorId of Object.keys(PL16_MARKS)) {
      state.world.currentSectorId = currentSectorId;
      plant.update(1 / 60, state);
      const e = state.entities.get(state.entities.size - 1);
      const root = mount(e);
      assert.equal(root.userData.adventureProp, 'pl16Mark');
      assert.match(root.name, /12\.4/);
      const g = root.children[0].children[0].geometry;
      assert.ok(g.attributes.color.array.some(c => c > 4), 'cut metal catches the light above its dark plate');
      assert.equal(shared ||= g, g);
      const bounds = new THREE.Box3().setFromObject(root, true);
      assert.ok(bounds.max.x > e.radius * .8 && bounds.max.x < e.radius);
    }
    assert.equal(state.entities.size, 6);
    assert.deepEqual(state.world.pl16Found, {});
  } finally { plant.destroy(); }
});

test('identified finds fit their body in one enamel draw and at most one moving or lit fitting', () => {
  for (const [type, models] of [['prop', { ...storyProps, ...missionProps }], ['debris', clueDebris]]) {
    for (const flag of Object.keys(models)) {
      const data = models[flag].byKind ? { parentType: 'story_prop', storyPropKind: flag } : { [flag]: true };
      const e = Object.freeze({ type, data: Object.freeze(data), radius: 4 });
      const root = mount(e);
      assert.equal(root.userData.adventureProp, flag);
      const [frame] = root.children;
      assert.equal(frame.children[0].material, enamel);
      assert.ok(frame.children.length <= 2, flag);
      let triangles = 0;
      for (const mesh of frame.children) {
        assert.equal(mesh.isMesh, true);
        const g = mesh.geometry;
        triangles += g.index.count / 3;
        for (const part of ['position', 'normal', 'uv', 'color']) {
          assert.ok(g.attributes[part].array.every(Number.isFinite), flag + ' ' + part);
        }
      }
      assert.ok(triangles > 0 && triangles <= 800, flag);
      const bounds = new THREE.Box3().setFromObject(root, true);
      assert.ok(bounds.min.x > -4.5 && bounds.max.x < 4.5 && bounds.min.z > -4.5 && bounds.max.z < 4.5, flag);
      if (flag === 'pl96Leviathan') assert.ok(bounds.max.y < -4);
    }
  }
});

test('lights, heat, shutters, locks, lettering and balance follow their own actor after freezing static branches', () => {
  let t = 0;
  for (const [flag, from, to] of [
    ['pl13OrcusBeacon', { blinkOn: false }, { blinkOn: true }],
    ['pl19TwinBell', {}, { bellCracked: true }],
    ['pl20JCMark', { scanLabel: 'J.C.' }, { scanLabel: 'J.C. + you' }],
    ['pl21DarkLamp', { lit: false }, { lit: true }],
    ['pl34WicksScar', { litWindows: 1 }, { litWindows: 6 }],
    ['pl76Lighthouse', {}, {}],
    ['pl78Stall', {}, { foldedShut: true }],
    ['pl80Scale', { readingTipped: true }, { readingTipped: false }],
    ['pl82Vigil', { lit: true }, { lit: false }],
    ['pl99Sign', {}, { scanLabel: 'Gone fishing' }],
    ['heistNinthDoor', { sealed: true }, { sealed: false }],
    ['jobHotPlate', { workingHeat: 1 }, { workingHeat: .1 }],
    ['tumblerVaultClamp', { bolted: true }, { bolted: false }],
    ['pl24Container', {}, { doorShut: true }],
    ['bellhopCrystal', { bellhopCrystalIndex: 4 }, { bellhopCrystalIndex: 4, bellhopTuned: true }],
    ['plantsPl175Tag', {}, { plusAdded: true }],
  ]) {
    const e = { type: clueDebris[flag] ? 'debris' : 'prop', radius: 9, data: { [flag]: true, ...from } };
    const root = mount(e, () => t);
    const sameKind = mount({ ...e, data: { ...e.data } }, () => t);
    const [body, fitting] = root.children[0].children;
    const peer = sameKind.children[0].children[1];
    assert.equal(fitting.geometry, peer.geometry, flag);
    freezeStaticChildMatrices(root);
    root.updateMatrixWorld(true);
    sameKind.updateMatrixWorld(true);
    const before = fitting.matrixWorld.clone(), rigid = body.matrixWorld.clone();
    assert.deepEqual(before, peer.matrixWorld);
    e.data = { [flag]: true, ...to };
    t += 3;
    fitting.onBeforeRender();
    assert.ok(!fitting.matrixWorld.equals(before), flag + ' fitting moved');
    assert.ok(body.matrixWorld.equals(rigid), flag + ' housing stayed put');
    assert.ok(peer.matrixWorld.equals(before), flag + ' other actor unaffected');
  }
});

test('the five Choir chimes share their metalwork, show five pitches and open on the live worker reply', async t => {
  const { workerIntentLane } = await import('./helpers/workerIntentLane.mjs');
  const { bellhopCrystalSpec } = await import('../src/systems/bellhop.js');
  const { page, worker, flush } = await workerIntentLane(t);
  const bodies = Array.from({ length: 5 }, (_, i) => worker.runtime.spawn(bellhopCrystalSpec(i, false)));
  await flush();
  const actors = bodies.map(b => page.state.entities.get(b.id));
  const meshes = actors.map(e => mount(e).children[0].children);
  const lights = meshes.map(pair => pair[1]);
  assert.equal(new Set(meshes.map(([m]) => m.geometry)).size, 1);
  assert.equal(new Set(lights.map(m => m.geometry)).size, 1);
  assert.equal(new Set(lights.map(m => m.rotation.y)).size, 5);
  assert.ok(lights.every(m => m.scale.x === 1));
  for (const b of bodies) b.data.bellhopTuned = true;
  await flush();
  for (const light of lights) light.onBeforeRender();
  assert.ok(lights.every(m => m.scale.x > 1));
  assert.ok(actors.every(e => e.data.bellhopTuned && !('dataBellhopTuned' in e)));
});

test('arena owners, packaged bodies, abstract markers and unknown debris never acquire story art', () => {
  for (const [type, data] of [
    ['ship', { pl16Mark: true }], ['prop', { pl72Drone: true }], ['prop', { scanLabel: '12.4' }],
    ['debris', { parentType: 'story_prop', plantsPl195X: true }], ['debris', { pl16Mark: true }],
    ['debris', { welder_work: true, broken: true }], ['debris', { storyPropKind: 'welder_work' }],
    ['prop', { pl16Mark: true, volatileBarrel: true }], ['prop', { pl16Mark: true, yardSlag: true }],
    ['debris', { pl44TrapPod: true, assetRef: 'existing' }], ['prop', { pl16Mark: true, everydaySpaceKit: true }],
    ['prop', { jobTrenchPatch: true, packagedPropFile: 'existing.glb' }], ['prop', {}],
  ]) assert.equal(buildAdventureProp({ type, data }), null);
});
