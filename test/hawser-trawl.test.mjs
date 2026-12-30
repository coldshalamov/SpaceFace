import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { lookupAsset } from '../src/render/assetIndex.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { buildComposedShip } from '../src/render/partsLibrary.js';
import { evaluateMotionClip } from '../src/contracts/motionBank.js';
import { installAuthoredMotionBus } from '../src/render/authoredMotion.js';
import { createLineHardware } from '../src/render/lineHardware.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

const readBank = () => JSON.parse(readFileSync(new URL('../assets/ships/motions/yard-tug.motion.json', import.meta.url)));

async function yard(t, motionBank = null) {
  const asset = lookupAsset('assets/ships/release/parts/wholeships/yard_tug.glb');
  const metadata = JSON.parse(readFileSync(new URL('../' + asset.metadataUrl, import.meta.url)));
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      const { bytes } = readRenderPackage(asset.key);
      const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      parser.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
      return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    },
    prepareDecoded: (gltf, pkg, url, plan) => prepareRenderPackageBlueprint(asset, gltf, pkg, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: asset.hash });
  const record = { ...assembleRenderPackageRecord(pkg, asset.sourceUrl, asset.assetId, { flightStaticV3: asset.flightStaticV3 }), motionBank };
  const scene = new THREE.Scene(), library = new Map([['hull', [record]]]);
  let id = 1;
  return (isPlayer, settings) => {
    const owner = new THREE.Group();
    owner.userData.kind = 'ship';
    scene.add(owner);
    const entity = { id: id++, isPlayer, type: 'ship', team: 0, alive: true, radius: 22, pos: { x: 0, z: 0 },
      data: { defId: 'ship_hawser', ...settings } };
    const ship = buildComposedShip(entity, library, scene, owner, { requiredWholeShip: true });
    owner.add(ship.root);
    ship.root.updateMatrixWorld(true);
    return ship.root;
  };
}

const body = root => root.getObjectByName('SF_NPCWORK_YARD_TUG_ROOT');
function count(root, lod) {
  let draws = 0, triangles = 0;
  body(root).traverse(node => {
    if (!node.isMesh || !node.name.startsWith('LOD' + lod + '_')) return;
    draws++;
    triangles += node.geometry.index.count / 3;
  });
  return { draws, triangles };
}

test('working Hawser and showroom share the refit with no traffic, livery or draw cost spill', async t => {
  const make = await yard(t);
  const pilot = make(true, { weapons: [{ slotIndex: 0, defId: 'wpn_pulse_laser_m' }], appearance: { hullColor: '#db4850' } });
  const show = make(false, { showFittedGuns: true, fittings: ['wpn_flak_turret_s'] });
  const traffic = make(false, {});
  const repainted = make(true, { appearance: { hullColor: '#c8902f' } });
  assert.equal(body(repainted).getObjectByName('LOD0_Hull').material.color.getHexString(), 'c8902f');
  const frame = body(pilot), plates = frame.getObjectByName('LOD0_BrushedMetal');
  assert.equal(frame.getObjectByName('LOD0_Hull').material.color.getHexString(), 'db4850');
  for (const root of [traffic, show]) {
    const paint = body(root).getObjectByName('LOD0_Hull').material;
    assert.equal(paint.color.getHexString(), 'b4772c');
    assert.equal(paint.roughness, .61);
    assert.ok(Math.abs(paint.metalness - .0640564) < .00001);
    assert.ok(paint.map && paint.normalMap && paint.metalnessMap);
  }
  assert.equal(pilot.userData.fittedGuns[0].defId, 'wpn_pulse_laser_m');
  assert.equal(show.userData.fittedGuns[0].defId, 'wpn_flak_turret_s');
  assert.equal(show.getObjectByName(plates.name).geometry, plates.geometry);
  assert.notEqual(traffic.getObjectByName(plates.name).geometry, plates.geometry);
  assert.equal(plates.material.customProgramCacheKey(), frame.getObjectByName('LOD0_Hull').material.customProgramCacheKey());
  for (let lod = 0; lod < 3; lod++) {
    const fitted = count(pilot, lod), stock = count(traffic, lod);
    assert.equal(fitted.draws, stock.draws);
    assert.ok(fitted.triangles <= stock.triangles);
  }
  const toForge = frame.matrixWorld.clone().invert(), p = new THREE.Vector3();
  frame.traverse(node => {
    if (!node.isMesh || !node.geometry.name.startsWith('Hawser_')) return;
    const matrix = toForge.clone().multiply(node.matrixWorld), positions = node.geometry.attributes.position;
    for (const attribute of Object.values(node.geometry.attributes)) assert.ok(attribute.array.every(Number.isFinite));
    for (let j = 0; j < positions.count; j++) {
      p.fromBufferAttribute(positions, j).applyMatrix4(matrix);
      assert.ok(p.x >= -12.971 && p.x <= 13.32 && p.y >= -1.27 && p.y <= 4.53 && Math.abs(p.z) < 3.91);
      if (p.x >= 9.60 && Math.abs(p.z) < .86) assert.ok(p.y < .97, 'keep the turret bed open');
    }
  });
});

test('the payout clip moves the winding and safety hook on their own pivots, clear of the stationary gantry', async t => {
  const root = (await yard(t))(true, {});
  const bank = readBank();
  const clip = bank.clips.find(c => c.name === 'payout'), pose = evaluateMotionClip(bank, clip, 1.6);
  const drum = root.getObjectByName('LOD0_MOTION_YARD_TUG_WINCH_Mechanical');
  const hook = root.getObjectByName('LOD0_MOTION_YARD_TUG_HOOK_HOOK_SECONDARY_TOWGEAR_Warning_1');
  const deck = root.getObjectByName('LOD0_BrushedMetal'), socket = root.getObjectByName('SOCKET_Tether_Massline');
  assert.ok(drum.geometry.name.startsWith('Hawser_') && hook.geometry.name.startsWith('Hawser_'));
  const before = [drum, hook, deck, socket].map(m => m.matrixWorld.clone());
  const winch = root.getObjectByName('MOTION_YARD_TUG_WINCH'), tow = root.getObjectByName('MOTION_YARD_TUG_HOOK');
  winch.quaternion.fromArray(pose.get('yard_tug_winch').rotation);
  tow.position.add(new THREE.Vector3().fromArray(pose.get('yard_tug_hook').translation));
  winch.updateMatrix();
  tow.updateMatrix();
  root.updateMatrixWorld(true);
  assert.ok(!drum.matrixWorld.equals(before[0]) && !hook.matrixWorld.equals(before[1]));
  assert.ok(deck.matrixWorld.equals(before[2]) && socket.matrixWorld.equals(before[3]));
});

test("the pilot's drum follows his Rope while the hook still answers a catch, a release and a break", async t => {
  const make = await yard(t, { bank: readBank() });
  make(false, {});                                   // ship 1 is somebody else's
  const other = make(false, {}), root = make(true, {});
  const ship = { id: 3, alive: true, radius: 22, data: { defId: 'ship_hawser' }, view: { root } };
  const drum = root.getObjectByName('MOTION_YARD_TUG_WINCH'), hook = root.getObjectByName('MOTION_YARD_TUG_HOOK');
  const handlers = new Map(), state = { playerId: 3, simTime: 10, player: { tether: { active: true } },
    entities: new Map([[3, ship]]), lineProgression: { classIndex: 1 }, render: {} };
  const off = installAuthoredMotionBus({ on: (type, fn) => { handlers.set(type, fn); return () => handlers.delete(type); } },
    { clock: () => state.simTime, playerEntityId: () => state.playerId, state });
  t.after(off);
  const rig = createLineHardware(state);
  t.after(() => rig.dispose());
  assert.ok(await rig.ready);
  rig.update(ship);
  const home = hook.position.x, otherHook = other.getObjectByName('MOTION_YARD_TUG_HOOK'), otherHome = otherHook.position.x;
  const run = seconds => {
    for (let s = 0; s < seconds; s += 1 / 60) {
      state.simTime += 1 / 60;
      for (const [r, id] of [[root, 3], [other, 2]]) r.userData.updateAuthoredMotion({ id }, state.simTime);
    }
  };
  const turned = () => 2 * Math.atan2(drum.quaternion.z, drum.quaternion.w);

  run(.1);
  handlers.get('tether:attached')({ actorId: 3, targetId: 9 });
  run(2);
  assert.ok(hook.position.x < home - 1, 'the hook slides out');
  assert.equal(turned(), 0, 'a steady rope turns the drum 0, whatever the clip says');

  root.updateMatrixWorld(true);
  const radius = .864 * hullScale(drum);
  let sum = 0, last = turned();
  const pay = length => {
    for (let i = 0; i < 40; i++) {
      rig.payLine(length / 40);
      run(1 / 60);
      const now = turned();
      sum += Math.atan2(Math.sin(now - last), Math.cos(now - last));
      last = now;
    }
  };
  pay(-20);
  t.diagnostic(`20 units in: ${sum.toFixed(3)} rad, 20 / drawn radius ${(20 / radius).toFixed(3)}`);
  assert.ok(Math.abs(sum * radius / 20 - 1) < .05, `20 units in turned it ${sum} rad`);
  pay(20);
  assert.ok(Math.abs(sum) < 1e-6, '20 back out turns it back');

  const playing = name => root.userData.authoredMotionControllers[0].clipActive(name);
  handlers.get('tether:snapCatch')({ targetId: 9 });
  assert.ok(playing('catch'), 'his ship answers the snap of a catch');
  run(1);
  handlers.get('tether:reelPump')({ targetId: 9 });
  assert.ok(playing('reel'), 'and a pull on the reel');
  handlers.get('tether:released')({ targetId: 9 });
  run(1);
  handlers.get('tether:attached')({ actorId: 3, targetId: 9 });
  run(2);

  handlers.get('tether:latchDenied')({ reason: 'busy' });
  run(1);
  assert.ok(hook.position.x < home - 1, 'a refused second catch does not end the first');
  for (const end of ['tether:released', 'tether:broke']) {
    state.player.tether.active = false;
    handlers.get(end)({ targetId: 9 });
    run(1);
    assert.ok(Math.abs(hook.position.x - home) < .01, `${end}: the hook comes home`);
    state.player.tether.active = true;
    handlers.get('tether:attached')({ actorId: 3, targetId: 9 });
    run(2);
    assert.ok(hook.position.x < home - 1, `${end}: and goes out again on the next catch`);
  }
  assert.ok(Math.abs(otherHook.position.x - otherHome) < 1e-6, 'another tug never answers for him');
});

/** World units to one of the model's own at this node. */
function hullScale(node) {
  const a = node.getWorldPosition(new THREE.Vector3());
  return node.localToWorld(new THREE.Vector3(1, 0, 0)).distanceTo(a);
}
