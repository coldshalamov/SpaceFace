import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createLodState, SHIP_LOD_THRESHOLDS } from '../src/render/lod.js';
import {
  installWholeShipLodFamilyController,
  isPackagedLiveWholeShipFile,
  spawnableShipArchetypePrewarmUrls,
  wholeShipLodFileForEntity,
  wholeShipVisualForEntity,
} from '../src/render/partsLibrary.js';
import {
  WHOLE_SHIP_IN_FILE_TIER_FILES,
  WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID,
  wholeShipCarriesInFileTiers,
} from '../src/data/wholeShipVisualIdentity.js';
import {
  canInstallWholeShipLodFamily,
  deriveShipTierContract,
  hasCompleteShipTierContract,
  hasWholeShipLodFamily,
  initialShipLodFromProjection,
  initialShipLodStillSafe,
  lodFileFromFamily,
  resolveLiveWholeShipLodTransition,
  resolveWholeShipLodTransition,
  selectPrewarmLodLevel,
  selectSpawnLodLevel,
  shouldCommitWholeShipLodLoad,
  WHOLE_SHIP_LOD_RUNTIME_DEMOTION,
} from '../src/render/wholeShipLodPolicy.js';

const FAMILY_DEF_IDS = [
  'ship_wasp', 'ship_hornet', 'ship_pelican', 'ship_mule', 'ship_drifter',
  'ship_ironback', 'ship_bastion', 'ship_atlas', 'ship_ranger', 'ship_warden',
  'ship_saucer',
];

test('every catalogued whole-ship family except the player is installable', () => {
  for (const defId of FAMILY_DEF_IDS) {
    const npc = { type: 'ship', isPlayer: false, data: { defId } };
    const selection = wholeShipVisualForEntity(npc, { requiredWholeShip: true });
    assert.equal(hasWholeShipLodFamily(selection), true, defId);
    assert.equal(canInstallWholeShipLodFamily(npc, selection), true, defId);
  }
});

test('live lod admission never leaves a packaged lod0 for an unpackaged sibling', () => {
  for (const defId of FAMILY_DEF_IDS) {
    const npc = { type: 'ship', isPlayer: false, data: { defId } };
    const lod0 = wholeShipLodFileForEntity(npc, 'lod0', { requiredWholeShip: true });
    const lod2 = wholeShipLodFileForEntity(npc, 'lod2', { requiredWholeShip: true });
    if (isPackagedLiveWholeShipFile(lod0) && !isPackagedLiveWholeShipFile(
      wholeShipVisualForEntity(npc, { requiredWholeShip: true }).lodFamily.lod2,
    )) {
      assert.equal(lod2, lod0, `${defId} must keep packaged LOD0 instead of an unpackaged remaster sibling`);
    }
  }
});

test('first-sector roles use the distance family of their selected visual body', () => {
  const cases = [
    [{ defId: 'ship_hornet', trafficRole: 'pirate' }, 'wasp_production_v1'],
    [{ defId: 'ship_drifter', trafficRole: 'smuggler' }, 'drifter_production_v1'],
    [{ defId: 'ship_mule', trafficRole: 'express' }, 'massline_express_liner_v1'],
    [{ defId: 'ship_mule' }, 'mule_production_v1'],
    [{ defId: 'ship_atlas' }, 'atlas_production_v1'],
    [{ defId: 'ship_warden' }, 'warden_production_v1'],
    [{ defId: 'ship_hornet', lootTableId: 'lancer_sniper' }, 'wasp_production_v1'],
  ];
  for (const [data, stem] of cases) {
    const ship = { type: 'ship', data };
    assert.equal(wholeShipLodFileForEntity(ship, 'lod2', { requiredWholeShip: true }),
      `wholeships/${stem}_lod2.glb`, JSON.stringify(data));
  }
});

test('a faction kit never changes livery to a base-body distance sibling', () => {
  const ship = { type: 'ship', factionId: 'faction_scn', data: { defId: 'ship_wasp', trafficRole: 'patrol' } };
  const visual = wholeShipVisualForEntity(ship, { requiredWholeShip: true });
  assert.equal(visual.file, 'wholeships/wasp_scn_patrol.glb');
  assert.equal(visual.lodFamily, undefined);
  assert.equal(wholeShipLodFileForEntity(ship, 'lod2', { requiredWholeShip: true }), visual.file);
});

test('player ships never install a demotion family even when a catalog exists', () => {
  const player = { type: 'ship', isPlayer: true, data: { defId: 'ship_kestrel' } };
  const selection = wholeShipVisualForEntity(player, { requiredWholeShip: true });
  assert.equal(hasWholeShipLodFamily(selection), true);
  assert.equal(canInstallWholeShipLodFamily(player, selection), false);
});

test('distant spawn projected size selects cheaper resident files without touching LOD0 near', () => {
  assert.ok(SHIP_LOD_THRESHOLDS.LOD2_BELOW < SHIP_LOD_THRESHOLDS.LOD1_BELOW);
  assert.equal(selectSpawnLodLevel(400), 'lod0');
  assert.equal(selectSpawnLodLevel(200), 'lod1');
  assert.equal(selectSpawnLodLevel(80), 'lod2');
  const family = wholeShipVisualForEntity(
    { type: 'ship', data: { defId: 'ship_wasp' } },
    { requiredWholeShip: true },
  ).lodFamily;
  assert.equal(lodFileFromFamily(family, selectSpawnLodLevel(20)), family.lod2);
  assert.equal(lodFileFromFamily(family, selectSpawnLodLevel(400)), family.lod0);
});

test('in-flight lod2 demotion is cancelled when the ship is already back on resident lod0', () => {
  const far = resolveWholeShipLodTransition('lod0', 'lod2', { pendingLevel: null, residentReady: false });
  assert.equal(far.action, 'load');
  assert.equal(far.pendingLevel, 'lod2');

  const stillFar = resolveWholeShipLodTransition('lod0', 'lod2', {
    pendingLevel: 'lod2',
    residentReady: false,
  });
  assert.equal(stillFar.action, 'wait');
  assert.equal(stillFar.pendingLevel, 'lod2');

  const backClose = resolveWholeShipLodTransition('lod0', 'lod0', {
    pendingLevel: 'lod2',
    residentReady: true,
  });
  assert.equal(backClose.action, 'keep');
  assert.equal(backClose.pendingLevel, null, 'returning to the live level must cancel the pending swap');
  assert.equal(shouldCommitWholeShipLodLoad(backClose.pendingLevel, 'lod2', true), false);

  const swapResident = resolveWholeShipLodTransition('lod2', 'lod0', {
    pendingLevel: 'lod1',
    residentReady: true,
  });
  assert.equal(swapResident.action, 'swap');
  assert.equal(swapResident.pendingLevel, null);
  assert.equal(shouldCommitWholeShipLodLoad(null, 'lod1', true), false);
});

test('detached whole-ship lod loads never commit onto a disposed boundary', () => {
  const detached = resolveWholeShipLodTransition('lod0', 'lod2', { attached: false, pendingLevel: 'lod2' });
  assert.equal(detached.action, 'drop');
  assert.equal(detached.pendingLevel, null);
  assert.equal(shouldCommitWholeShipLodLoad('lod2', 'lod2', false), false);
  assert.equal(shouldCommitWholeShipLodLoad('lod2', 'lod2', true), true);
});

test('a resident whole-ship lod swap keeps the resolver level inside the hysteresis band', () => {
  // The boundary's `userData.lod` is rebound to the incoming root's own resolver on every
  // swap (setActive → syncActiveSurface). Each root's resolver wakes at lod0, so a ship parked
  // in the hysteresis dead band (95–145 px) used to read lod0 off the swapped-in resolver and
  // swap straight back — the every-frame lod0↔lod1 flicker the stability probe reports.
  // Resident roots are real scene nodes; the controller fits its draw bounds over their children.
  const lod0Root = { userData: { lod: createLodState() }, visible: true, parent: null, children: [] };
  const lod1Root = { userData: { lod: createLodState() }, visible: false, parent: null, children: [] };
  const boundary = {
    userData: {},
    children: [lod0Root],
    parent: {},
    add(child) { this.children.push(child); child.parent = this; },
    remove(child) {
      this.children = this.children.filter((entry) => entry !== child);
      if (child.parent === this) child.parent = null;
    },
  };
  lod0Root.parent = boundary;
  const setActive = (next) => {
    boundary.userData.lod = (next.userData && next.userData.lod) || null;
  };
  const npc = { type: 'ship', team: 1, isPlayer: false, data: { defId: 'ship_atlas' } };
  assert.equal(installWholeShipLodFamilyController(boundary, npc, setActive, {}), true);
  boundary.userData.lod = lod0Root.userData.lod;
  boundary.userData.wholeShipLodRoots.lod1 = lod1Root;

  // px dropped below the lod0 floor earlier: the live resolver holds 'lod1' and the last
  // projected width it saw.
  assert.equal(boundary.userData.lod.resolve(80), 'lod1');
  boundary.userData.updateLod('lod1');
  assert.equal(boundary.userData.wholeShipLodActiveLevel, 'lod1');
  assert.equal(lod1Root.parent, boundary);
  assert.ok(boundary.userData.__socketCache instanceof Map, 'swapping invalidates the old socket targets');

  // The swapped-in resolver must answer as the level now presented: inside the dead band it
  // stays lod1 instead of waking at lod0 and demanding a swap back.
  assert.equal(boundary.userData.lod, lod1Root.userData.lod);
  assert.equal(boundary.userData.lod.resolve(110), 'lod1');
  boundary.userData.updateLod('lod1');
  assert.equal(boundary.userData.wholeShipLodActiveLevel, 'lod1');

  // The return trip carries the same continuity — lod0 keeps answering lod0 at 110 px.
  npc.data.boss = { kind: 'sector' };
  boundary.userData.updateLod('lod1');
  assert.equal(boundary.userData.wholeShipLodActiveLevel, 'lod0');
  assert.equal(boundary.userData.lod, lod0Root.userData.lod);
  assert.equal(boundary.userData.lod.resolve(110), 'lod0');
});

test('only the owning controller can request a sibling and existing roots remain swappable', () => {
  assert.equal(WHOLE_SHIP_LOD_RUNTIME_DEMOTION, true);
  const far = resolveLiveWholeShipLodTransition('lod0', 'lod2', { pendingLevel: null, residentReady: false });
  assert.equal(far.action, 'keep');
  assert.equal(far.level, 'lod0');
  assert.equal(far.pendingLevel, null, 'nothing may be left pending — no load was scheduled');
  const owned = resolveLiveWholeShipLodTransition('lod0', 'lod2', { allowLoad: true, residentReady: false });
  assert.equal(owned.action, 'load');
  const resident = resolveLiveWholeShipLodTransition('lod2', 'lod0', { residentReady: true });
  assert.equal(resident.action, 'swap', 'an already-resident level still swaps in (instant, loads nothing)');
  const detached = resolveLiveWholeShipLodTransition('lod0', 'lod2', { attached: false });
  assert.equal(detached.action, 'drop');
  // Prewarm decodes the tier admission will actually present for this projected size.
  assert.equal(selectPrewarmLodLevel(300), 'lod0');
  assert.equal(selectPrewarmLodLevel(150), 'lod1');
  assert.equal(selectPrewarmLodLevel(70), 'lod2');
  assert.equal(selectPrewarmLodLevel(0), 'lod0', 'an unknown projection prewarms the fail-safe tier');
});

test('the spawn-time pick matches the live bands and stays fail-safe on bad input', () => {
  // Demote boundaries drive the initial pick; promote boundaries gate the publish recheck.
  assert.equal(initialShipLodFromProjection(400), 'lod0');
  assert.equal(initialShipLodFromProjection(280), 'lod0', 'inside the 240-400 dead band');
  assert.equal(initialShipLodFromProjection(200), 'lod1');
  assert.equal(initialShipLodFromProjection(90), 'lod2');
  assert.equal(initialShipLodFromProjection(0), 'lod0');
  assert.equal(initialShipLodFromProjection(Infinity), 'lod0');
  assert.equal(initialShipLodFromProjection(90, true), 'lod0', 'protected bodies always admit lod0');
  assert.equal(initialShipLodStillSafe('lod1', 390), true);
  assert.equal(initialShipLodStillSafe('lod1', 410), false, 'past the promote band the pick is stale');
  assert.equal(initialShipLodStillSafe('lod2', 185), true);
  assert.equal(initialShipLodStillSafe('lod2', 200), false);
  assert.equal(initialShipLodStillSafe('lod2', Infinity), false);
  assert.equal(initialShipLodStillSafe('lod0', Infinity), true);
});

test('shipped hull tiers do not regress beyond the asset cost ratchet', async () => {
  const { checkShipLodRatchet } = await import('../scripts/check-asset-cost.mjs');
  assert.deepEqual(checkShipLodRatchet(), []);
});

test('cost follows the visible drive, navigation and breakaway tier through anonymous mesh carriers', async () => {
  const { measurePackage } = await import('../scripts/engine/asset-cost.mjs');
  const { pilots } = JSON.parse(readFileSync('assets/ships/render-packages/pilots.json', 'utf8'));
  for (const key of ['ashline-choir-bell', 'ashline-dart', 'ashline-rig', 'stormshift-collector']) {
    const pilot = pilots.find(p => p.key === key);
    const { runtime, geometry } = JSON.parse(readFileSync(pilot.metadataUrl, 'utf8'));
    const tris = { lod0: 0, lod1: 0, lod2: 0 }, draws = { ...tris };
    for (const mesh of geometry) {
      if (!mesh.materialHash) continue;
      const part = runtime.primitives.find(p => p.name === mesh.meshName || p.name === mesh.meshName + '_1');
      assert.ok(part?.tags.lod, mesh.meshName);
      tris[part.tags.lod] += mesh.indexCount / 3;
      draws[part.tags.lod]++;
    }
    const price = measurePackage(pilot);
    assert.deepEqual(price.tris, tris, key);
    assert.deepEqual(price.draws, draws, key);
    assert.ok(tris.lod1 <= .30 * tris.lod0 && tris.lod2 <= .15 * tris.lod0, key);
  }
});

test('complete in-file packages drop external siblings while partial packages keep them', () => {
  const swarmHull = { type: 'ship', isPlayer: false, data: { lootTableId: 'wasp_swarmer' } };
  const swarmVisual = wholeShipVisualForEntity(swarmHull, { requiredWholeShip: true });
  assert.equal(swarmVisual.file, 'wholeships/ashline_dart.glb');
  assert.equal(wholeShipCarriesInFileTiers(swarmVisual.file), true);
  assert.equal(swarmVisual.lodFamily, undefined,
    'a complete package keeps one resident body instead of external tier siblings');
  for (const level of ['lod0', 'lod1', 'lod2']) {
    assert.equal(wholeShipLodFileForEntity(swarmHull, level, { requiredWholeShip: true }),
      'wholeships/ashline_dart.glb', `complete Swarm hull stays on its package for ${level}`);
  }

  const traffic = { type: 'ship', isPlayer: false, data: { defId: 'ship_mule', trafficRole: 'hauler' } };
  const trafficVisual = wholeShipVisualForEntity(traffic, { requiredWholeShip: true });
  assert.equal(trafficVisual.file, 'wholeships/helios_span.glb');
  assert.equal(wholeShipCarriesInFileTiers(trafficVisual.file), true);
  assert.equal(trafficVisual.lodFamily, undefined);
  for (const level of ['lod0', 'lod1', 'lod2']) {
    assert.equal(wholeShipLodFileForEntity(traffic, level, { requiredWholeShip: true }),
      'wholeships/helios_span.glb', `complete Adventure traffic stays on its package for ${level}`);
  }

  const partial = { type: 'ship', isPlayer: false, data: { defId: 'ship_wasp' } };
  const partialVisual = wholeShipVisualForEntity(partial, { requiredWholeShip: true });
  assert.equal(partialVisual.file, 'wholeships/wasp_production_v1.glb');
  assert.equal(wholeShipCarriesInFileTiers(partialVisual.file), false);
  assert.deepEqual(partialVisual.lodFamily, {
    lod0: 'wholeships/wasp_production_v1.glb',
    lod1: 'wholeships/wasp_production_v1_lod1.glb',
    lod2: 'wholeships/wasp_production_v1_lod2.glb',
  });
  assert.equal(wholeShipLodFileForEntity(partial, 'lod2', { requiredWholeShip: true }),
    'wholeships/wasp_production_v1_lod2.glb');
});

test('package prewarm never warms external siblings for complete in-file hulls', () => {
  const urls = spawnableShipArchetypePrewarmUrls();
  assert.ok(urls.includes('wholeships/ashline_dart.glb'));
  assert.ok(urls.includes('wholeships/helios_span.glb'));
  assert.equal(urls.includes('wholeships/ashline_dart_lod1.glb'), false,
    'complete in-file Dart never warms its redundant external LOD1 package');
  assert.equal(urls.includes('wholeships/ashline_dart_lod2.glb'), false,
    'complete in-file Dart never warms its redundant external LOD2 package');
  assert.ok(urls.includes('wholeships/wasp_production_v1_lod2.glb'),
    'a partial LOD0 package still prewarms its packaged external fallback tier');
});

test('shipped package metadata and the static in-file tier catalog agree', () => {
  const pilots = JSON.parse(readFileSync('assets/ships/render-packages/pilots.json', 'utf8')).pilots;
  const complete = new Set();
  for (const pilot of pilots.filter((entry) => entry.kind === 'ship' && !/-lod[12]$/.test(entry.key))) {
    const metadata = JSON.parse(readFileSync(pilot.metadataUrl, 'utf8'));
    const contract = deriveShipTierContract(metadata);
    assert.equal(hasCompleteShipTierContract(contract), contract.complete === true);
    if (contract.complete) {
      complete.add(pilot.sourceUrl.replace(/^assets\/ships\/release\/parts\//, ''));
    }
    const file = pilot.sourceUrl.replace(/^assets\/ships\/release\/parts\//, '');
    assert.equal(wholeShipCarriesInFileTiers(file), contract.complete,
      `${file} static capability matches its shipped package tier contract`);
    if (contract.complete) {
      for (const level of ['lod0', 'lod1', 'lod2']) {
        assert.ok(contract.tiers[level].range, `${file} ${level} range`);
        assert.ok(contract.tiers[level].materials.length > 0, `${file} ${level} material grouping`);
        assert.ok(contract.tiers[level].drivenParts.length > 0, `${file} ${level} driven parts`);
      }
      assert.ok(contract.sockets.length > 0, `${file} socket transforms`);
      for (const level of ['lod0', 'lod1', 'lod2']) {
        const range = contract.tiers[level].range;
        for (let axis = 0; axis < 3; axis++) {
          assert.ok(range.min[axis] >= contract.motionBounds.min[axis]
            && range.max[axis] <= contract.motionBounds.max[axis],
          `${file} ${level} range stays inside conservative motion bounds`);
        }
      }
    }
  }
  assert.deepEqual([...complete].sort(), [...WHOLE_SHIP_IN_FILE_TIER_FILES].sort(),
    'the static in-file catalog is exactly the shipped complete tier set');
  for (const [defId, family] of Object.entries(WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID)) {
    if (wholeShipCarriesInFileTiers(family.lod0)) continue;
    const selection = wholeShipVisualForEntity({ type: 'ship', data: { defId } }, { requiredWholeShip: true });
    assert.ok(selection && selection.lodFamily, `${defId} keeps its external fallback`);
  }
});
