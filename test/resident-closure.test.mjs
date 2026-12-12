import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeLoadoutFingerprint } from '../src/render/flightRenderPackage.js';
import * as THREE from 'three';
import { authoredCriticalVisualReadiness, authoredPreloadPlanForEntity, buildComposedShip,
  resolveComposedShipRecipe, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { prepareOpeningActors } from '../src/render/openingAdmission.js';

function playerFit() {
  const player = { id: 421, team: 0, isPlayer: true, type: 'ship', alive: true, radius: 12,
    occupantGeneration: 3, data: { defId: 'ship_kestrel', appearance: { decalId: 'none' },
      fittings: ['mod_ram_plate'], weapons: [{ defId: 'pulse', slotIndex: 0, facing: 'front' }] } };
  const options = { requiredWholeShip: true };
  const plan = authoredPreloadPlanForEntity(player, options);
  const scene = new THREE.Scene();
  const owner = new THREE.Group();
  scene.add(owner);
  const library = new Map(Object.entries(plan).map(([slot, files]) => [slot, files.map(file => ({
    slot, url: 'assets/ships/release/parts/' + file,
    assetId: slot === 'hull' ? wholeShipVisualForEntity(player, options).assetId : file,
    metadata: { integratedHardpoints: true },
    bounds: { min: [-1, -0.5, -0.5], max: [1, 0.5, 0.5], size: [2, 1, 1], center: [0, 0, 0] },
    primitives: [{ name: 'LOD0_' + slot, key: slot, geometry: new THREE.BoxGeometry(2, 1, 1),
      material: new THREE.MeshStandardMaterial(), matrix: new THREE.Matrix4(), tags: { lod: 'lod0' } }],
    markers: slot === 'hull' ? [{ name: 'SOCKET_Weapon_Port', matrix: new THREE.Matrix4(),
      tags: { socket: true, socketRole: 'weapon' }, userData: {} }] : [],
  }))]));
  const compose = () => buildComposedShip(player, library, scene, owner, options).root;
  const recipe = () => resolveComposedShipRecipe(player, library, options);
  return { player, plan, scene, library, compose, recipe };
}

test('the live player recipe requires the verb mount, livery and socket rig but no sampled pose', () => {
  const { player, plan, library, compose, recipe } = playerFit();
  const parts = library.get('greeble');
  assert.ok(parts?.length, 'ram plate has an authored child');
  library.delete('greeble');
  assert.throws(compose, error => error.message.includes(plan.greeble[0]));
  library.set('greeble', parts);
  const first = compose();
  assert.ok(first.getObjectByName('SOCKET_Weapon_Port'));
  assert.deepEqual(first.userData.playerFlightPackage.metadata.required, Object.values(plan).flat());
  assert.ok(first.userData.playerFlightPackage.sockets.some(s => s.name === 'SOCKET_Weapon_Port'));
  assert.ok(first.userData.renderContract.authoredParts.some(file => file.endsWith(plan.greeble[0])));
  const fingerprint = first.userData.loadoutFingerprint;
  player.data.weapons[0].cooldown = 0.4;
  player.data.weapons[0].angle = 1.3;
  assert.equal(compose().userData.loadoutFingerprint, fingerprint);
  const hull = library.get('hull')[0];
  hull.motionBank = { bank: { bindings: [{ id: 'yaw', node: 'TurretPivot' }] } };
  assert.notEqual(recipe().loadoutFingerprint, fingerprint);
  delete hull.motionBank;
  parts[0].generation = 4;
  assert.notEqual(recipe().loadoutFingerprint, fingerprint);
  delete parts[0].generation;
  player.data.appearance.decalId = 'borrowed_time';
  assert.notEqual(recipe().loadoutFingerprint, fingerprint);
});

test('a refit during exact admission cannot present the previous muzzle under the new fit', async () => {
  const { player, scene, compose } = playerFit();
  const state = { playerId: player.id, entities: new Map([[player.id, player]]), entityList: [player] };
  const meshes = new Map();
  const stage = () => {
    const root = compose();
    Object.assign(root.userData, { presentationEntityId: player.id,
      presentationOccupantGeneration: player.occupantGeneration, authoredAssetState: 'authored-prepared' });
    meshes.set(player.id, root);
    scene.add(root);
  };
  stage();
  const ready = () => authoredCriticalVisualReadiness(state, { rootForEntity: e => meshes.get(e.id) });
  let shown = 0;
  const options = { width: 1, meshes, scene, active: () => true, requiresExactLife: () => true,
    resolve: id => state.entities.get(id), request: async () => true, retryable: () => false,
    admit: async () => { player.data.weapons[0].defId = 'replacement'; },
    publish: () => { shown++; return true; } };
  await assert.rejects(prepareOpeningActors([player], options), /player-refit:replacement/);
  assert.equal(shown, 0);
  assert.equal(ready().ready, false);
  assert.equal(ready().flightReadyBlockers[0].metadata.failedKey, 'player-refit:replacement');
  stage();
  await prepareOpeningActors([player], options);
  assert.equal(shown, 1);
  assert.equal(ready().ready, true);
});

const base = {
  hull: 'hull.glb',
  mountedChildren: [{ slotIndex: 1, file: 'turret.glb' }],
  livery: { decalId: 'check', hullColor: '#112233' },
  sockets: [{ name: 'SOCKET_Weapon_Front', node: 'gunbarrel', moving: true }],
};

const variant = (mutate) => {
  const input = structuredClone(base);
  mutate(input);
  return computeLoadoutFingerprint(input);
};

test('resident loadout fingerprint tracks child, decal, socket node and moving flag', () => {
  const fingerprint = computeLoadoutFingerprint(structuredClone(base));

  assert.notEqual(
    variant((input) => { input.mountedChildren[0].file = 'other-turret.glb'; }),
    fingerprint,
  );
  assert.notEqual(
    variant((input) => { input.livery.decalId = 'stripes'; }),
    fingerprint,
  );
  assert.notEqual(
    variant((input) => { input.sockets[0].node = 'otherbarrel'; }),
    fingerprint,
  );
  assert.notEqual(
    variant((input) => { input.sockets[0].moving = false; }),
    fingerprint,
  );
});

test('resident loadout fingerprint ignores sampled socket pose', () => {
  const fingerprint = computeLoadoutFingerprint(structuredClone(base));

  assert.equal(
    variant((input) => {
      input.sockets[0].position = [10, -5, 3];
      input.sockets[0].rotation = [0.25, -0.5, 0.75];
    }),
    fingerprint,
  );
});
