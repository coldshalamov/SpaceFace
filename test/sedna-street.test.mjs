import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { createSimulation } from '../src/core/sim.js';
import { RINGWORLD_GRID_READING as grid } from '../src/data/landmarkMissions.js';
import { presentSednaStreet, disposeSednaStreet } from '../src/render/sednaStreet.js';
import { missions } from '../src/systems/missions.js';
import { scanner } from '../src/systems/scanner.js';
import { world } from '../src/systems/world.js';

function survey(t) {
  const sim = createSimulation({ seed: 741, systems: [world, missions, scanner], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.simTime = 15;
  state.world.currentSectorId = grid.sectorId;
  const owner = registry.get('world');
  owner.enterSector(grid.sectorId);
  const active = state.world.activeSector;
  const discovery = owner._discoveryFor(grid.sectorId);
  const arc = state.entities.get(active.pois.find(p => p.poiId === grid.poiId).id);
  assert.equal(registry.get('missions')._livePoiEntity(grid.sectorId, grid.poiId)?.id, arc.id);
  const p = sim.spawn({ type: 'ship', team: 0, flags: {}, radius: 10, hull: 100, hullMax: 100,
    pos: { x: arc.pos.x - 178, z: arc.pos.z }, vel: { x: 0, z: 0 }, data: {} });
  state.playerId = p.id;
  owner._tickPOIScan(state);
  bus.flush();
  const record = discovery.pois[grid.poiId];
  assert.ok(record.identified);
  const model = new THREE.Group(), deck = new THREE.Group();
  model.userData.authoredAssetState = 'authored';
  deck.name = 'GLTFKit_place_sedna_ringworld_arc';
  deck.position.x = -83.875;
  model.add(deck);
  const renderer = { state, scene: new THREE.Scene(), _meshes: new Map([[arc.id, model]]) };
  t.after(() => disposeSednaStreet(renderer));
  const pulse = () => {
    registry.get('scanner')._pulse(state, p, state.simTime);
    bus.flush();
  };
  const read = () => {
    assert.equal(registry.get('missions').acceptMission(grid.id), true);
    state.simTime += 10;
    pulse();
    assert.ok(record.landmarkArtifact);
  };
  const frame = () => { presentSednaStreet(renderer, state.simTime); return renderer._sednaStreet?.mesh; };
  return { state, renderer, p, arc, record, read, frame, pulse };
}

test('only the real Survey Post reading wakes the Arc, and another close return reverses the wave', t => {
  const { state, renderer, arc, record, read, frame, pulse } = survey(t);
  assert.equal(arc.data.placeTargetRadius, 420);
  const dormant = frame();
  assert.equal(renderer._sednaStreet.piers.length, 18);
  const lightSlot = i => renderer._sednaStreet.piers[i].lights[0].slot;
  const brightness = i => dormant.instanceColor.getY(lightSlot(i));
  const dim = brightness(0);
  const lift = renderer._sednaStreet.piers[0].lights.find(({ slot }) => {
    const pose = new THREE.Matrix4();
    dormant.getMatrixAt(slot, pose);
    const { x, z } = new THREE.Vector3().setFromMatrixPosition(pose);
    return Math.atan2(z, x) < -2.1 && Math.hypot(x, z) < 0.42;
  });
  assert.ok(lift, 'the exposed landing belongs to the first lighting circuit');
  const landing = () => dormant.instanceColor.getX(lift.slot);
  const standby = landing();
  pulse();
  assert.equal(frame(), dormant);
  assert.equal(brightness(0), dim, 'early scanner discovery is not a filed reading');
  assert.equal(landing(), standby);
  read();
  assert.equal(record.landmarkArtifact.id, grid.artifact.id);
  const lamp = frame();
  assert.equal(renderer.scene.children.length, 1);
  assert.equal(lamp.isInstancedMesh, true);
  assert.ok(lamp === dormant);
  assert.ok(lamp.count <= lamp.instanceMatrix.count);
  t.diagnostic(lamp.count + ' modules in a single draw');
  state.simTime += 2;
  frame();
  assert.ok(brightness(0) > brightness(17));
  assert.ok(landing() > standby);
  state.simTime += 5;
  frame();
  assert.ok(brightness(17) > 1);
  state.simTime += 28;
  frame();
  assert.ok(brightness(17) < 0.1);
  pulse();
  state.simTime += 2;
  frame();
  assert.ok(brightness(0) < brightness(17));
  state.settings.video.motionReduce = true;
  frame();
  assert.equal(brightness(0), brightness(17));
  const staticLevel = brightness(0);
  state.simTime += 30;
  state.world.frameOrigin = { x: arc.pos.x - 110, z: arc.pos.z + 80 };
  frame();
  assert.equal(brightness(0), staticLevel);
  assert.deepEqual(lamp.position.toArray(), [26.125, 0, -80]);
  const disposed = [];
  for (const obj of [lamp, lamp.material, lamp.geometry]) obj.addEventListener('dispose', () => disposed.push(obj));
  state.world.currentSectorId = 'sector_helios_prime';
  assert.equal(frame(), undefined);
  assert.equal(disposed.length, 3);
  assert.equal(renderer.scene.children.length, 0);
  assert.equal(frame(), undefined);
  state.world.currentSectorId = grid.sectorId;
  record.landmarkArtifact.sourceRef = 'unrelated';
  const dark = frame();
  assert.equal(dark.instanceColor.getY(lightSlot(0)), dim);
});

test('every lit block fits an actual inner city block in the released Ringworld Arc', async t => {
  const { frame, read, renderer } = survey(t);
  read();
  const mesh = frame();
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  await MeshoptDecoder.ready;
  const buf = readFileSync(new URL('../assets/ships/release/render-packages/sedna-ringworld-arc/render.glb', import.meta.url));
  const root = (await io.readBinary(buf)).getRoot();
  const roofs = [];
  for (const node of root.listNodes()) {
    const transform = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const primitive of node.getMesh()?.listPrimitives() || []) {
      if (primitive.getMaterial()?.getName() !== 'RingworldCityGrid') continue;
      const points = primitive.getAttribute('POSITION');
      for (let i = 0; i < points.getCount(); i++) {
        const v = new THREE.Vector3().fromArray(points.getElement(i, [])).applyMatrix4(transform);
        if (v.y > 0.084) roofs.push(v);
      }
    }
  }
  const piers = renderer._sednaStreet.piers;
  for (let i = 0; i < piers.length; i++) {
    const row = piers[i];
    const pier = new THREE.Matrix4().makeRotationY(-Math.atan2(row.z, row.x)).setPosition(row.x, 0, row.z);
    for (const x of [-0.07, 0.07]) for (const z of [-0.045, 0.045]) {
      const corner = new THREE.Vector3(x, 0.085, z).applyMatrix4(pier);
      assert.ok(roofs.some(v => v.distanceTo(corner) < 0.001), 'misplaced city block ' + i);
    }
  }
  mesh.computeBoundingBox();
  assert.ok(mesh.boundingBox.max.y >= 0.12 && mesh.boundingBox.min.y <= -0.025,
    'the skyline rises beyond the roof and carries down the inner wall');
});
