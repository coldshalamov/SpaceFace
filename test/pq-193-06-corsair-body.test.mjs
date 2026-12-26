import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { parseStrictEmbeddedGlb } from '../tools/art/lib/strictGlbValidation.mjs';
import {
  isPackagedLiveWholeShipFile,
  wholeShipVisualForEntity,
} from '../src/render/partsLibrary.js';
import { lookupAsset } from '../src/render/assetIndex.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PART_ROOT = 'assets/ships/release/parts/';
const CORSAIR_FILE = 'wholeships/ashline_rig_corsair_blade.glb';
const RIG_FILE = 'wholeships/ashline_rig.glb';
const CORSAIR_ID = 'SF_WHOLESHIP_ASHLINE_RIG_CORSAIR_BLADE';
const RIG_ID = 'SF_WHOLESHIP_ASHLINE_RIG';

function visual(data) {
  return wholeShipVisualForEntity({ type: 'ship', data }, { requiredWholeShip: true });
}

test('corsair raiders publish a distinct packaged body, not the pirate Rig', () => {
  const corsair = visual({ lootTableId: 'corsair_raider', silhouette: 'corsair_blade', defId: 'ship_hornet' });
  const pirate = visual({ lootTableId: 'reaver_pirate', silhouette: 'pirate_swoop', defId: 'ship_drifter' });
  const blade = visual({ silhouette: 'corsair_blade', defId: 'ship_hornet' });
  const swoop = visual({ silhouette: 'pirate_swoop', defId: 'ship_drifter' });
  const tether = visual({ lootTableId: 'tether_control_raider', silhouette: 'corsair_blade', defId: 'ship_hornet' });
  const jackal = visual({ lootTableId: 'mine_layer_jackal', silhouette: 'pirate_swoop', defId: 'ship_drifter' });

  assert.equal(corsair.file, CORSAIR_FILE);
  assert.equal(corsair.assetId, CORSAIR_ID);
  assert.equal(blade.file, CORSAIR_FILE);
  assert.equal(blade.assetId, CORSAIR_ID);

  assert.equal(pirate.file, RIG_FILE);
  assert.equal(pirate.assetId, RIG_ID);
  assert.equal(swoop.file, RIG_FILE);
  assert.equal(swoop.assetId, RIG_ID);
  // 2d70612ed0 (FX-TETHER-RAIDER-HULL): "The Tether Raider flies its own cable-drum and harpoon hull".
  assert.equal(tether.file, 'wholeships/ashline_rig_hook.glb', 'tether-control flies its own hook hull');
  assert.equal(tether.assetId, 'SF_WHOLESHIP_ASHLINE_RIG_HOOK');
  assert.equal(jackal.file, 'wholeships/swarm_jackal.glb', 'mine_layer_jackal has its own authored Swarm body, not the pirate Rig');
  assert.notEqual(corsair.file, pirate.file);

  assert.equal(isPackagedLiveWholeShipFile(corsair.file), true);
  const pilot = lookupAsset(`${PART_ROOT}${CORSAIR_FILE}`);
  assert.ok(pilot, 'corsair body must have a render-package pilot');
  assert.equal(pilot.runtimeAssetId, CORSAIR_ID);

  const source = parseStrictEmbeddedGlb(
    readFileSync(resolve(ROOT, 'assets/ships/parts', CORSAIR_FILE)),
    'corsair source',
  );
  const names = new Set((source.gltf.nodes || []).map((node) => node.name).filter(Boolean));
  assert.equal(source.gltf.asset?.extras?.spacefaceAsset?.assetId, CORSAIR_ID);
  // ASSET-COOK-1 (a6a5ec350a8) merged the kit blades into the hull mesh, so the blade nodes are
  // gone by name: the corsair proves its blades by carrying more LOD0 hull geometry than the Rig.
  const lod0Triangles = (gltf) => {
    const mesh = (gltf.meshes || []).find((row) => row.name === 'LOD0_MOTION_HULL_CORE_Hull');
    return mesh ? gltf.accessors[mesh.primitives[0].indices].count / 3 : 0;
  };
  const rigSource = parseStrictEmbeddedGlb(
    readFileSync(resolve(ROOT, 'assets/ships/parts', RIG_FILE)),
    'rig source',
  );
  assert.ok(lod0Triangles(source.gltf) > lod0Triangles(rigSource.gltf) * 1.05,
    'corsair kit blades must be on the hull (more LOD0 hull triangles than the pirate Rig)');
  assert.ok(names.has('SOCKET_Engine_Main'));
  assert.ok(!names.has('SF_M4_ASHLINE_RIG_ROOT'), 'corsair must not steal the pirate Rig root identity');
});
