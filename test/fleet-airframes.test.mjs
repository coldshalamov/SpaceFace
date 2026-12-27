import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import * as fleet from '../src/data/wholeShipVisualIdentity.js';
import { buildComposedShip, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { vfx } from '../src/render/vfx.js';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const read = async file => (await io.read('assets/ships/release/parts/' + file)).getRoot().listNodes();

test('released player, traffic, faction and enemy meshes keep one flight basis', async () => {
  const files = new Set();
  for (const [name, map] of Object.entries(fleet)) {
    if (name.startsWith('WHOLE_SHIP_FILE_BY_')) for (const file of Object.values(map)) files.add(file);
    if (name.includes('_FACTION_KIT_BY_')) for (const kit of Object.values(map)) files.add(kit.file);
  }
  assert.equal(Object.keys(fleet.WHOLE_SHIP_FILE_BY_DEF_ID).length, 15);
  for (const file of files) {
    assert.ok(fleet.isPackagedLiveWholeShipFile(file), file);
    const nodes = await read(file);
    const box = new THREE.Box3(), vertex = new THREE.Vector3(), matrix = new THREE.Matrix4(), xyz = [];
    const nav = {};
    for (const node of nodes) {
      if (!node.getMesh() || !node.getName().startsWith('LOD0_')) continue;
      const local = new THREE.Box3();
      matrix.fromArray(node.getWorldMatrix());
      for (const primitive of node.getMesh().listPrimitives()) {
        const points = primitive.getAttribute('POSITION');
        // getElement decodes the normalized Int16 attributes of the release meshes.
        for (let i = 0; i < points.getCount(); i++) {
          local.expandByPoint(vertex.fromArray(points.getElement(i, xyz)).applyMatrix4(matrix));
        }
      }
      box.union(local);
      for (const side of ['PORT', 'STARBOARD']) {
        if (node.getName().includes('HOOK_NAV_' + side)) nav[side] = local.getCenter(vertex).z;
      }
    }
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(vertex);
    assert.ok(size.x > 0 && size.y > 0 && size.z > 0, file);
    assert.ok(Math.abs(center.x) < size.x * 0.07 && Math.abs(center.z) < size.z * 0.05, file);
    assert.ok(nav.PORT < 0 && nav.STARBOARD > 0, file);
    const socket = name => nodes.find(n => n.getName() === 'SOCKET_' + name)?.getWorldTranslation();
    assert.ok(socket('Utility_Dorsal')[1] > socket('Cargo_Ventral')[1], file);
    // Hornets have wing stations, the Saucer's central engine is ventral.
    assert.ok((socket('Trail_Main') || socket('Trail_Port'))[0] < 0, file);
    assert.ok(socket('Weapon_Front')?.[0] > 0 ||
      (socket('Weapon_Port')[2] < 0 && socket('Weapon_Starboard')[2] > 0), file);
  }
});

// Assemble the released socket matrices through the ordinary ship builder.
// No textures or GL needed. The visual bounds above use the full meshes.
async function assemble(data, isPlayer = false) {
  const entity = { id: 37, isPlayer, type: 'ship', alive: true, team: 0, radius: 14, data };
  const options = { requiredWholeShip: true };
  const { file, assetId } = wholeShipVisualForEntity(entity, options);
  const nodes = await read(file);
  const markers = nodes.filter(n => n.getName().startsWith('SOCKET_')).map(n => ({
    name: n.getName(), matrix: new THREE.Matrix4().fromArray(n.getWorldMatrix()),
    tags: { socket: true }, userData: n.getExtras().spaceface || {},
  }));
  const record = { slot: 'hull', url: 'assets/ships/release/parts/' + file, assetId, markers,
    bounds: { size: [2, 1, 1], center: [0, 0, 0] }, metadata: { integratedHardpoints: true },
    primitives: [{ key: 'LOD0_Hull', name: 'LOD0_Hull', tags: { lod: 'lod0' },
      matrix: new THREE.Matrix4(), material: new THREE.MeshStandardMaterial(), geometry: new THREE.BoxGeometry() }] };
  const scene = new THREE.Scene(), owner = new THREE.Group();
  scene.add(owner);
  const { root } = buildComposedShip(entity, new Map([['hull', [record]]]), scene, owner, options);
  return { entity, scene, root, point: name => root.getObjectByName('SOCKET_' + name)?.position,
    plumes: vfx._trailSocketObjects({ view: { root } }).map(node => node.position.z) };
}

test('first-hour mounted hardware, ribbon and plasma sit on their own hull', async () => {
  const hitch = await assemble({ defId: 'ship_kestrel' });
  assert.ok(hitch.point('Utility_Dorsal').z < -3 && hitch.point('Weapon_Front').x >= 13.39);
  const wasp = await assemble({ defId: 'ship_wasp' });
  assert.equal(wasp.point('Utility_Dorsal').y, 1.12);
  assert.equal(wasp.point('Trail_Port').z, -4.3);
  const mule = await assemble({ defId: 'ship_mule' });
  // 77f75888eb [FND:FX-MULE-RIGHT-OF-WAY] remodelled the Mule; its dorsal socket sits at 1.16.
  assert.equal(mule.point('Utility_Dorsal').y, 1.16);
  assert.deepEqual(mule.point('Trail_Starboard').toArray(), [-6.2, 0.42, 2.25]);
  const hornet = await assemble({ defId: 'ship_hornet' });
  assert.equal(hornet.point('Weapon_Front'), undefined);
  assert.deepEqual(hornet.plumes, [-0.5, 0.5]);
  for (const [lootTableId, offset] of [['mine_layer_jackal', 2.8], ['reaver_pirate', 0.85], ['bruiser_brawler', 1.2]]) {
    const hostile = await assemble({ defId: 'ship_wasp', lootTableId });
    assert.deepEqual(hostile.plumes, [-offset, offset], lootTableId);
  }
  const express = await assemble({ defId: 'ship_mule', trafficRole: 'express' });
  for (const role of ['RCS', 'Trail']) {
    assert.ok(express.point(role + '_Port').z < 0 && express.point(role + '_Starboard').z > 0);
  }
});

const outlets = count => Array.from({ length: count }, (_, i) => 'Engine_Bank_' + i);
test('Bastion seats the small centre bell above the two larger outboard mouths', async () => {
  const { point } = await assemble({ defId: 'ship_bastion' }, true);
  const [center, port, starboard] = outlets(3).map(point);
  assert.ok(Math.abs(center.y - 0.0204) < 0.001);
  assert.ok(Math.abs(port.y + 0.0082) < 0.001);
  assert.equal(starboard.y, port.y);
  assert.equal(port.z, -starboard.z);
});

for (const [defId, bells, radii] of [
  ['ship_wasp', ['Trail_Port', 'Trail_Starboard'], [.052, .052]],
  ['ship_kestrel', ['Engine_Main'], [.087]],
  ['ship_hornet', ['Engine_Port', 'Engine_Starboard'], [.061, .061]],
  ['ship_mule', outlets(3), [.084, .051, .051]],
  ['ship_atlas', outlets(4), [.037, .037, .037, .037]],
]) {
  test(`${defId} flies a jet and a fading path from each released bell`, async t => {
    const { entity: player, scene, root } = await assemble({ defId }, true);
    Object.assign(player, { view: { root }, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      rot: 0, maxSpeed: 195, hull: 100, hullMax: 100, flags: {} });
    const state = { mode: 'flight', simTime: 0, playerId: player.id, player: {},
      entities: new Map([[player.id, player]]), entityList: [player],
      input: { moveZ: 1 }, render: { scene, camera: new THREE.PerspectiveCamera() },
      settings: { video: { engineTrails: true, particleQuality: 'medium' } } };
    const fx = Object.create(vfx);
    fx.init({ state, bus: createBus(), helpers: {} });
    t.after(() => fx.destroy());
    const dt = 1 / 60;
    const fly = (ticks, speed, turn = 0) => {
      for (let i = 0; i < ticks; i++) {
        state.simTime += dt;
        player.rot += turn * dt;
        player.vel.x = Math.cos(player.rot) * speed;
        player.vel.z = Math.sin(player.rot) * speed;
        player.pos.x += player.vel.x * dt;
        player.pos.z += player.vel.z * dt;
        player.presentationThrottle = state.input.moveZ;
        root.position.set(player.pos.x, 0, player.pos.z);
        root.rotation.set(0.14, -player.rot, 0.06, 'YXZ');
        root.updateMatrixWorld(true);
        fx._updateEnergy(dt);
        fx._presentPlayerBells();
      }
    };

    fly(45, 195);
    const stream = fx._energy.plasmaStream;
    const jet = stream._ribbons, u = jet.material.uniforms;
    const cruiseLength = u.uJetLength.value, cruiseHeat = u.uRadiance.value;
    const cruiseSpan = stream._contrail.inspect().maxVisibleSpanWU;
    player.flags.boosting = true;
    fly(60, 390, 1.4);
    assert.ok(jet.mesh.visible && jet.mesh.isInstancedMesh);
    assert.equal(jet.mesh.count, bells.length);
    assert.equal(stream._throat.count, bells.length);
    assert.equal(stream._forge.mesh.count, bells.length);
    const boostHeat = u.uRadiance.value;
    assert.ok(u.uJetLength.value > cruiseLength && boostHeat > cruiseHeat);
    assert.ok(stream._contrail.inspect().maxVisibleSpanWU > cruiseSpan);
    assert.ok(stream.inspect().lag.tipBendRad > 0, 'the jet bends with the flown path');
    const ends = bells.map((name, i) => {
      const socket = root.getObjectByName('SOCKET_' + name);
      const pos = socket.getWorldPosition(new THREE.Vector3());
      const pose = new THREE.Matrix4();
      const r = radii[i] * player.radius;
      assert.ok(Math.abs(u.uSeatScale.value.getComponent(i) * stream.recipe.throat.radiusWU - r) < .001);
      stream._throat.getMatrixAt(i, pose);
      assert.ok(Math.abs(new THREE.Vector3().setFromMatrixScale(pose).x - r) < .001);
      jet.mesh.getMatrixAt(i, pose);
      assert.ok(new THREE.Vector3().setFromMatrixPosition(pose).distanceTo(pos) < 0.001, name);
      const aim = new THREE.Vector3(-1, 0, 0).transformDirection(socket.matrixWorld);
      assert.ok(u.uAft.value.clone().transformDirection(pose).dot(aim) > 0.9999, name);
      const samples = stream._trails[i].samplePositions();
      assert.ok(samples.length > 2);
      const first = i * u.uCenterCount.value * 4;
      const stations = u.uCenters.value;
      assert.ok(new THREE.Vector3().fromArray(stations, first).distanceTo(pos) < 0.001);
      const tangent = new THREE.Vector3().fromArray(stations, first + 4).sub(pos).normalize();
      assert.ok(tangent.dot(new THREE.Vector3().copy(samples[1]).sub(pos).normalize()) > 0.999,
        'each jet follows its own first recorded chord');
      assert.ok(new THREE.Vector3().copy(samples[0]).distanceTo(pos) < 0.001, name);
      return samples[0];
    });

    player.flags.boosting = false;
    state.input.moveZ = 0;
    fly(6, 320, -2);
    assert.ok(jet.mesh.visible && u.uRadiance.value < boostHeat);
    fly(30, 110, -2);
    assert.ok(!jet.mesh.visible && stream._throat.visible, 'coast has only the lit bell and fading history');
    assert.ok(stream._throat.material.uniforms.uDrive.value < 0.3);
    for (const [i, end] of ends.entries()) {
      const last = stream._trails[i].samplePositions()[0];
      const socket = root.getObjectByName('SOCKET_' + bells[i]);
      const pos = socket.getWorldPosition(new THREE.Vector3());
      assert.ok(pos.distanceTo(end) > 1 && pos.distanceTo(last) < 0.001, 'faint coast follows the moving bell');
      assert.equal(last.drive, 0);
    }
    fly(26, 75);
    assert.ok(stream._trails.slice(0, bells.length).every(trail => trail.mesh.visible));
    assert.equal(stream._throat.count, bells.length, 'idle glow while coasting');
    fly(45, 0);
    assert.ok(stream._trails.every(trail => !trail.mesh.visible), 'tails retract at rest');
    const plate = stream._throat;
    assert.ok(plate.visible && plate.count === bells.length, 'only the actual emitters carry pilot current');
    assert.equal(plate.material.uniforms.uDrive.value,0);
    assert.equal(stream.isDrawingJet(),false);
    assert.equal(stream.isFading(),false);
    assert.ok(!stream._lightSource.on);
    for (const [i, name] of bells.entries()) {
      const pose = new THREE.Matrix4();
      plate.getMatrixAt(i, pose);
      assert.ok(Math.abs(new THREE.Vector3().setFromMatrixScale(pose).x - radii[i] * player.radius) < .001);
      const actual = new THREE.Vector3().setFromMatrixPosition(pose).add(plate.position);
      assert.ok(actual.distanceTo(root.getObjectByName('SOCKET_'+name).getWorldPosition(new THREE.Vector3()))<.001);
    }
    const revision=plate.instanceMatrix.version;
    fx._presentPlayerBells();
    assert.equal(plate.instanceMatrix.version,revision,'unchanged parked faces skip the upload');
    player.data.defId = 'ship_saucer';
    fx._presentPlayerBells();
    assert.equal(plate.visible,false,'the gravitic field has no stern lamp');
  });
}
