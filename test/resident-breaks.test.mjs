import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { releaseOwnerInstances } from '../src/render/partsLibrary.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { collectSectorCastSpecs, resolveSectorCastItemLoadSpec, stackCastItems }
  from '../src/render/sectorArchetypeBank.js';
import { levelStackFor } from '../src/render/contentManifest.js';
import { captureReadyWreck, createVisualFactory, deadenPackagedHulkSteps, hulkExemplarSpecsForShips,
  wreckPackagedFile, wreckVisualExemplarSpecs } from '../src/render/visualFactory.js';
import { createSimulation } from '../src/core/sim.js';
import { spawnFracturePieces } from '../src/systems/hullFracture.js';
import { victimVisualFor } from '../src/systems/aftermathWrecks.js';

const ship = (defId, data = {}) => ({ id: defId, type: 'ship', radius: 18, data: { defId, ...data } });

test('sector arrival and the Swarm stack decode only reachable fracture children as place assets', () => {
  const cast = entityList => collectSectorCastSpecs({ entityList }, 'sector_helios_prime',
    { includeAmbientShips: false }).items;
  const fragments = items => items.filter(item => item.ref.includes('wasp_frag_'));
  assert.equal(fragments(cast([ship('ship_mule')])).length, 0);
  const adventure = fragments(cast([ship('ship_wasp'), ship('ship_wasp')]));
  const swarm = fragments(stackCastItems(levelStackFor({ mode: 'swarm' }), { includeMode: true }));
  assert.equal(adventure.length, 2);
  assert.deepEqual(adventure.map(item => item.ref), swarm.map(item => item.ref));
  for (const item of adventure) assert.equal(resolveSectorCastItemLoadSpec(item).slot, 'place');
});

test('the roster closes fracture files independently of shared hull selection', () => {
  const shared = { lootTableId: 'wasp_swarmer', silhouette: 'drone_swarm' };
  const specs = hulkExemplarSpecsForShips([ship('ship_hornet', shared), ship('ship_wasp', shared),
    ship('ship_wasp', shared), ship('ship_bastion', { lootTableId: 'dreadnought_boss' })]);
  const files = specs.map(wreckPackagedFile);
  for (const part of ['wasp_frag_bow', 'wasp_frag_aft', 'aftermath_aft_armor_slab', 'aftermath_aft_radiator_panel']) {
    assert.equal(files.filter(file => file.endsWith(part + '.glb')).length, 1, part);
  }
  assert.ok(wreckVisualExemplarSpecs().map(wreckPackagedFile)
    .includes('places/place_aftermath_aft_weapon_spar.glb'));
  assert.equal(hulkExemplarSpecsForShips([]).length, 0);
});

test('two unlike hulls split together from admitted graphs with their own heat and geometry', async () => {
  const owners = new Set();
  const cache = createReadyPackagedBodyCache({ residency: {
    retain(key, owner) { owners.add(owner); return true; },
    releaseOwner(owner) { owners.delete(owner); },
  } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const specs = hulkExemplarSpecsForShips([ship('ship_mule'), ship('ship_bastion')]);
  assert.equal(specs.length, 2);
  const geometry = new Map();
  for (const spec of specs) {
    const file = wreckPackagedFile(spec);
    const record = { assetId: file, residency: { key: file } };
    const body = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial();
    skin.name = 'Hull_nav';
    const metal = new THREE.BoxGeometry(2, 1, 1);
    geometry.set(file, metal);
    const light = new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, opacity: 0.8 });
    body.add(new THREE.Mesh(metal, skin), new THREE.Mesh(metal, light));
    for (const _ of deadenPackagedHulkSteps(body)) { /* paced producer */ }
    assert.equal(captureReadyWreck(cache, file, spec, body, record, cache.generation), true);
  }
  assert.equal(cache.diagnostics().reservedBreaks, 4);
  const duplicate = factory.build(specs[0]); // A hidden warm cannot spend a live reserve.
  await releaseOwnerInstances(duplicate);
  assert.equal(cache.diagnostics().reservedBreaks, 4);
  const live = [];
  for (const piece of ['remainder', 'seam']) {
    for (const spec of specs) {
      const file = wreckPackagedFile(spec);
      const root = factory.build({ ...spec, id: 501 + live.length, radius: 9,
        data: { ...spec.data, fracturePiece: piece, fractureVisual: spec.data.hulkVisual } });
      assert.equal(root.userData.authoredAssetState, 'authored');
      assert.equal(root.userData.requestAuthoredUpgrade, undefined);
      assert.equal(root.userData.assetId, file);
      const [metal, light] = root.userData.hull.children;
      assert.equal(metal.geometry, geometry.get(file));
      assert.equal(metal.material.userData.hulkEmberGain, 0, 'a nav lamp takes no heat on a split piece');
      assert.equal(light.visible, false, 'a split piece keeps no lamp on');
      assert.equal(root.userData.hull.scale.x, 0.5);
      live.push(root);
    }
  }
  assert.notEqual(live[0].userData.hull.children[0].material, live[2].userData.hull.children[0].material);
  assert.equal(cache.diagnostics().reserveHits, 4);
  assert.equal(cache.diagnostics().reservedBreaks, 0);
  cache.clear();
  assert.equal(owners.size, 4);
  for (const root of live) await releaseOwnerInstances(root);
  assert.equal(owners.size, 0);
});

test('a split hull from the production factory has every lamp out, on its cold load and from the ready cache', async () => {
  const owners = new Set();
  const cache = createReadyPackagedBodyCache({ residency: {
    retain(key, owner) { owners.add(owner); return true; },
    releaseOwner(owner) { owners.delete(owner); },
  } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const piece = id => ({ id, type: 'wreck', alive: true, radius: 9, pos: { x: 0, z: 0 },
    data: { hulkOfDefId: 'ship_wasp', fracturePiece: 'remainder', fractureVictimRadius: 14 } });
  const geometry = new THREE.BoxGeometry();
  const primitive = material => ({ geometry, material });
  const plate = name => primitive(new THREE.MeshStandardMaterial({ name, emissive: 0x39d0ff, emissiveIntensity: 3 }));
  const cold = factory.build(piece(601));
  assert.equal(cold.userData.authoredAssetState, 'awaiting-authored-admission');
  new THREE.Scene().add(cold);
  assert.equal(await cold.userData.requestAuthoredUpgrade({}, cold.parent, {
    loadAuthoredPart: async () => ({ assetId: 'split-lamps', residency: { key: 'split-lamps' }, primitives: [
      plate('Material_Hull'), plate('Material_Emissive_Strip'), plate('Material_Emissive_NavRed'),
      primitive(new THREE.MeshBasicMaterial({ name: 'Material_Nav_Bloom', blending: THREE.AdditiveBlending })),
    ] }),
    prepareAuthoredPipelines: async () => ({ ok: true }),
    prepareAuthoredGpuResidency: async () => ({ ok: true }),
  }), true);
  const ready = factory.build(piece(602));
  assert.equal(ready.userData.authoredAssetState, 'authored', 'the second split draws from the captured body');

  for (const [route, root] of [['cold load', cold], ['ready cache', ready]]) {
    const gains = new Map();
    let lamps = 0;
    root.userData.hull.traverse(node => {
      if (!node.isMesh) return;
      if (node.material.blending === THREE.AdditiveBlending) {
        lamps++;
        assert.equal(node.visible, false, `${route}: the lamp sheet is hidden`);
        return;
      }
      gains.set(node.material.name, node.material.userData.hulkEmberGain);
      assert.equal(node.material.emissive.getHex() === 0x39d0ff, false, `${route}: the lamp colour is gone`);
    });
    assert.equal(lamps, 1, `${route}: the fixture's lamp sheet reached the body`);
    assert.equal(gains.get('Material_Emissive_NavRed'), 0, `${route}: a nav lamp takes no heat`);
    assert.equal(gains.get('Material_Emissive_Strip'), gains.get('Material_Hull'),
      `${route}: a lamp strip takes no more heat than the plate beside it`);
  }

  cache.clear();
  await releaseOwnerInstances(cold);
  await releaseOwnerInstances(ready);
  assert.equal(owners.size, 0);
});

// The seam piece the real split spawns, for an entity id that draws the engine section.
function seamPieceDrawingTheEngineSection() {
  for (let filler = 0; filler < 40; filler++) {
    const { state, helpers } = createSimulation({ seed: 7 });
    for (let i = 0; i < filler; i++) {
      helpers.spawnEntity({ type: 'asteroid', pos: { x: 500 + i * 40, z: 500 }, radius: 4, data: {} });
    }
    const victim = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      mass: 900, radius: 14, flags: {}, data: { defId: 'ship_bastion' } });
    const note = { victimId: victim.id, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angVel: 0,
      mass: 900, radius: 14, closingSpeed: 40 };
    const split = spawnFracturePieces({ state, helpers, bus: null }, note,
      { victimVisual: victimVisualFor(victim.data) });
    const seam = split.pieces.find(piece => piece.data.fracturePiece === 'seam');
    if (wreckPackagedFile(seam).endsWith('aft_engine_section.glb')) return seam;
  }
  assert.fail('no seam piece drew the engine section');
}

test('a split piece drawing generic debris has its lamps out; plain debris of the same model keeps them', async () => {
  const piece = seamPieceDrawingTheEngineSection();
  const file = wreckPackagedFile(piece);
  const debris = wreckVisualExemplarSpecs().find(spec => wreckPackagedFile(spec) === file);
  assert.ok(debris, 'the load-time exemplars cover the model the piece draws');

  // Once with the model prewarmed (the ordinary route), once with the piece as its first owner.
  for (const prewarmed of [true, false]) {
    const route = prewarmed ? 'prewarmed model' : 'cold load';
    const owners = new Set();
    const cache = createReadyPackagedBodyCache({ residency: {
      retain(key, owner) { owners.add(owner); return true; },
      releaseOwner(owner) { owners.delete(owner); },
    } });
    const factory = createVisualFactory({ readyPackagedBodies: cache });
    const geometry = new THREE.BoxGeometry();
    const lamp = new THREE.MeshStandardMaterial({ name: 'Forge_ore_barge_glow_red',
      emissive: 0xff0a05, emissiveIntensity: 3 });
    const paint = new THREE.MeshStandardMaterial({ name: 'Forge_ore_barge_gunmetal', color: 0x667788 });
    const bloom = new THREE.MeshBasicMaterial({ name: 'Material_Nav_Bloom', blending: THREE.AdditiveBlending });
    const primitives = [lamp, paint, bloom].map(material => ({ geometry, material }));
    const load = async root => {
      new THREE.Scene().add(root);
      assert.equal(await root.userData.requestAuthoredUpgrade({}, root.parent, {
        loadAuthoredPart: async () => ({ assetId: 'generic-debris', residency: { key: 'generic-debris' }, primitives }),
        prepareAuthoredPipelines: async () => ({ ok: true }),
        prepareAuthoredGpuResidency: async () => ({ ok: true }),
      }), true);
      return root;
    };
    const read = root => {
      const seen = { lamp: null, bloom: null };
      root.userData.hull.traverse(node => {
        if (!node.isMesh) return;
        if (node.material.blending === THREE.AdditiveBlending) seen.bloom = node.visible;
        else if (node.material.emissive.getHex() !== 0) seen.lamp = node.material.emissiveIntensity;
      });
      return seen;
    };
    const built = [];
    if (prewarmed) built.push(await load(factory.build(debris)));
    let split = factory.build(piece);
    assert.equal(split.userData.authoredAssetState === 'authored', prewarmed, `${route}: route taken`);
    if (!prewarmed) await load(split);
    built.push(split);
    assert.deepEqual(read(split), { lamp: 0, bloom: false }, `${route}: every lamp on the piece is out`);
    const whole = factory.build(debris);
    assert.equal(whole.userData.authoredAssetState, 'authored');
    built.push(whole);
    assert.deepEqual(read(whole), { lamp: 3, bloom: true }, `${route}: the shared model is left as authored`);
    assert.equal(lamp.emissiveIntensity, 3, `${route}: the decoded material is not written to`);
    cache.clear();
    for (const root of built) await releaseOwnerInstances(root);
    assert.equal(owners.size, 0);
  }
});
