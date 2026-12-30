import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { lookupAsset } from '../src/render/assetIndex.js';
import { prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { hitchUv } from '../src/render/ships/hitchFinish.js';
import { fitHitchTowRig } from '../src/render/ships/hitchTowRig.js';
import { assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { createLineHardware } from '../src/render/lineHardware.js';
import { freezeStaticChildMatrices } from '../src/render/staticChildMatrices.js';
import { buildComposedShip } from '../src/render/partsLibrary.js';
import { visualLineMount } from '../src/runtime/combatLineFrames.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

async function releaseHull(t, lod, compose = null) {
  const file = lod ? 'kestrel_lod' + lod : 'kestrel';
  const asset = lookupAsset('assets/ships/release/parts/wholeships/' + file + '.glb');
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
  if (compose) return compose(pkg, asset);
  return () => {
    const instance = pkg.createInstance();
    t.after(() => instance.dispose());
    instance.root.updateMatrixWorld(true);
    return instance.root;
  };
}

for (const lod of [0, 1, 2]) {
  test('Hitch fits the existing salvage hardware and preserves damage and motion owners at LOD' + lod, async t => {
    const make = await releaseHull(t, lod);
    const player = make(), npc = make();
    const prefix = 'LOD' + lod + '_';
    const winch = player.getObjectByName(prefix + 'Lights_Cyan');
    const cap = player.getObjectByName(prefix + 'MOTION_KESTREL_ARMOR_CAP_HOOK_ARMOR_PORT_Armor_1');
    const pod = player.getObjectByName(prefix + 'HOOK_SECONDARY_POD_Hull_green_1');
    const leaves = [winch, cap, pod];
    const stock = leaves.map(o => o.geometry);
    const others = [];
    player.traverse(m => { if (m.isMesh && !leaves.includes(m)) others.push([m, m.geometry, m.material]); });
    const pilot = { isPlayer: true, data: { defId: 'ship_kestrel' } };
    fitHitchTowRig(player, player, pilot);
    fitHitchTowRig(player, player, pilot);
    let count = 0, cost = 0;
    player.traverse(m => { if (m.isMesh) count++; });
    assert.equal(count, others.length + 4, 'the drum is one more draw, once');
    for (const [m, g, material] of others) {
      assert.equal(m.geometry, g, m.name);
      assert.equal(m.material, material, m.name);
    }
    const drum = player.getObjectByName(prefix + 'LineDrum');
    assert.equal(drum.parent, winch, 'shown and hidden with the winch it hangs on');
    assert.equal(npc.getObjectByName(prefix + 'LineDrum'), undefined);
    cost += drum.geometry.index.count / 3;
    for (const [i, mesh] of leaves.entries()) {
      assert.notEqual(mesh.geometry.id, stock[i].id);
      assert.equal(mesh.material, winch.material);
      assert.equal(npc.getObjectByName(mesh.name).geometry, stock[i]);
      for (const attr of Object.values(mesh.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
      cost += mesh.geometry.index.count / 3;
    }
    assert.ok(cost < 2200);
    const base = player.getObjectByName(prefix + 'Armor').material;
    assert.equal(base.customProgramCacheKey(), winch.material.customProgramCacheKey());
    assert.equal(winch.material.map.image.width, 256);
    const pixel = (tile, texture) => {
      const uv = [];
      hitchUv(uv, tile, .5, .5);
      const i = 4 * (Math.floor(uv[1] * 256) * 256 + Math.floor(uv[0] * 256));
      return Array.from(texture.image.data.subarray(i, i + 3));
    };
    assert.ok(pixel('ivory', winch.material.map).every(c => c > 165));
    assert.ok(pixel('wire', winch.material.map)[2] > 70);
    assert.deepEqual(pixel('arc', winch.material.emissiveMap), [15, 188, 214]);
    assert.deepEqual(pixel('stop', winch.material.emissiveMap), [255, 55, 16]);
    assert.deepEqual(pixel('number', winch.material.emissiveMap), [0, 0, 0]);
    if (lod < 2) {
      // This press has four sides. The custody stamp belongs only on the
      // starboard deck face, where the player can actually see the strike.
      const ray = new THREE.Raycaster(new THREE.Vector3(3.09, 4, 4.4), new THREE.Vector3(0, -1, 0));
      const [plate] = ray.intersectObject(winch);
      const center = [];
      hitchUv(center, 'intake', .5, .5);
      assert.ok(plate.uv.distanceTo(new THREE.Vector2(...center)) < .002);
      const [red, green, blue] = pixel('intake', winch.material.map);
      assert.ok(red > 180 && green < 115 && blue < 70);
    }
    const box = new THREE.Box3().setFromObject(winch, true);
    assert.ok(box.min.x > -14.15 && box.max.x < 12.1 && box.max.y < 3.78);
    assert.ok(box.min.z > -6.61 && box.max.z < 6.61);
    if (lod < 2) {
      // At chase distance the six lock lamps must sit flush with the circular
      // bell. A rectangular end cap used to show just its outside corner.
      const { position, uv } = winch.geometry.attributes;
      const p = new THREE.Vector3();
      let lamps = 0;
      for (let i = 0; i < position.count; i++) {
        const tile = Math.floor(4 * uv.getX(i)) + 4 * Math.floor(4 * uv.getY(i));
        if (tile !== 9 && tile !== 10) continue;
        p.fromBufferAttribute(position, i).applyMatrix4(winch.matrixWorld);
        if (p.x > -12) continue;
        lamps++;
        assert.ok(p.x < -14.06 && Math.abs(Math.hypot(p.y, p.z) - 2.74) < .09);
      }
      assert.equal(lamps, 6 * 4);
    }
    const podBox = new THREE.Box3().setFromObject(pod, true);
    assert.ok(podBox.max.y < 1.88 && podBox.max.x <= .16 && podBox.min.x > -3.06);
    const before = new THREE.Box3().setFromObject(cap, true);
    const hinge = player.getObjectByName('MOTION_KESTREL_ARMOR_CAP');
    hinge.position.y += .5;
    hinge.updateMatrix();
    player.updateMatrixWorld(true);
    const moved = new THREE.Box3().setFromObject(cap, true);
    assert.ok(Math.abs(moved.max.y - before.max.y - .5) < .0001);
    assert.ok(new THREE.Box3().setFromObject(pod, true).equals(podBox));
    fitHitchTowRig(npc, npc, pilot);
    assert.equal(npc.getObjectByName(winch.name).geometry, winch.geometry);
  });
}

const turned = node => 2 * Math.atan2(node.quaternion.z, node.quaternion.w);
const apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('the capstan of the ship in flight turns by the rope that runs over it, both ways', async t => {
  const ship = await releaseHull(t, 0, (pkg, asset) => {
    const record = assembleRenderPackageRecord(pkg, asset.sourceUrl, asset.assetId, { flightStaticV3: asset.flightStaticV3 });
    const scene = new THREE.Scene(), owner = new THREE.Group();
    scene.add(owner);
    const entity = { id: 1, isPlayer: true, type: 'ship', team: 0, alive: true, radius: 14, pos: { x: 0, z: 0 },
      data: { defId: 'ship_kestrel' } };
    const { root } = buildComposedShip(entity, new Map([['hull', [record]]]), scene, owner, { requiredWholeShip: true });
    owner.add(root);
    freezeStaticChildMatrices(root); // as every composed ship is before it is shown
    entity.view = { root };
    return entity;
  });
  const { root } = ship.view, drum = root.getObjectByName('LOD0_LineDrum'), winch = drum.parent;
  const rig = createLineHardware({ simTime: 1, playerId: 1, player: { tether: { active: true } },
    entities: new Map([[1, ship]]), lineProgression: { classIndex: 1 }, render: {} });
  t.after(() => rig.dispose());
  assert.ok(await rig.ready);
  rig.update(ship);

  // Measure the drum as it is drawn: a point on the wound cable, in world units from its axle.
  root.updateMatrixWorld(true);
  const wire = drum.geometry.attributes.position, axle = drum.getWorldPosition(new THREE.Vector3());
  let radius = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < wire.count; i++) {
    if (Math.abs(wire.getZ(i)) !== Math.fround(1.01)) continue;
    p.fromBufferAttribute(wire, i).applyMatrix4(drum.matrixWorld).sub(axle);
    radius = Math.max(radius, Math.hypot(p.x, p.y));
  }
  assert.ok(radius > .6 && radius < .66, `drawn radius ${radius}`);
  const mouth = visualLineMount(ship, null, true);
  assert.ok(axle.distanceTo(new THREE.Vector3(mouth.x, mouth.y, mouth.z)) < .5, `its axle ${axle.toArray()} is where the Rope starts`);

  // A top point goes aft as line pays out over it.
  const top = drum.worldToLocal(axle.clone().add(new THREE.Vector3(0, radius, 0)));
  const fixed = winch.matrixWorld.clone();
  rig.payLine(.2);
  root.updateMatrixWorld(); // the scene's own pass, which skips what is frozen
  assert.ok(drum.localToWorld(top.clone()).x < axle.x - .15);
  assert.ok(winch.matrixWorld.equals(fixed), 'its frame stays put');
  rig.payLine(-.2);

  let sum = 0, last = turned(drum);
  const run = length => {
    for (let i = 0; i < 40; i++) {
      rig.payLine(length / 40);
      const now = turned(drum);
      sum += Math.atan2(Math.sin(now - last), Math.cos(now - last));
      last = now;
    }
  };
  run(-20);
  t.diagnostic(`20 units in: ${sum.toFixed(3)} rad, 20 / drawn radius ${(20 / radius).toFixed(3)}`);
  assert.ok(Math.abs(-sum * radius / 20 - 1) < .05, `20 units in turned it ${sum} rad`);
  run(20);
  assert.ok(Math.abs(sum) < 1e-6 && apart(turned(drum), 0) < 1e-6, '20 back out turns it back');
  rig.payLine(0);
  rig.update(ship);
  assert.equal(turned(drum), last, 'a steady rope turns it 0');
});
