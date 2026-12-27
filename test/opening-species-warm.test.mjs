import { beginPacedFrame, idlePacedFrames } from '../src/core/pacedSlice.js';
import { WHOLE_SHIP_LOD_RUNTIME_DEMOTION } from '../src/render/wholeShipLodPolicy.js';
import { getLoadSession, stageLoadSession } from '../src/core/loadSession.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

// Scripted-intro species prewarm (PQ-210.00 follow-up): the rescue cast and lane traffic mint
// after the opening composition snapshot, so the entity-driven cook never sees them. The bounded
// warm must therefore carry exemplar specs for every species the intro can spawn — through the
// same production build + requestAuthoredUpgrade boundary a live entity uses. Ordinary Adventure
// now uses exact first-picture admission and bounded per-object streaming instead of this catalog.

// No jsdom in this repo: hull panels paint to canvas, so stub document the way
// pq-193-05-census-a-bodies does. The stub is installed before any vf.build runs.
function makeStubCanvas() {
  const context = {
    canvas: { width: 256, height: 256 }, fillRect() {}, strokeRect() {}, clearRect() {},
    fillText() {}, strokeText() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {}, drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    getImageData(_x, _y, width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    putImageData() {}, measureText() { return { width: 10 }; },
    fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, globalAlpha: 1,
  };
  return { width: 256, height: 256, getContext: () => context, style: {}, addEventListener() {} };
}
globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? makeStubCanvas() : { style: {}, appendChild() {}, addEventListener() {} }),
};

const {
  combatSpawnableExemplarSpecs,
  wreckVisualExemplarSpecs,
  asteroidLeafResources,
  createVisualFactory,
} = await import('../src/render/visualFactory.js');
const { installVisualOverrides } = await import('../src/render/visualOverrides.js');
const { makeRescueCastSpecs } = await import('../src/onboarding/rescueOpening.js');
const { render: renderSystem, warmHullFilesForSpecs, disposeRendererOwnedResources } = await import('../src/render/renderer.js');
const { cruciblePlayerShipExemplarSpec, openingWarmShipSpecsForState } = await import('../src/render/load/warmShared.js');
const { warmPlayerSpecKey: productionWarmPlayerSpecKey } = await import('../src/render/load/warmPaths.js');
const { normalizeLivingHull: testNormalizeLivingHull, defaultLivingHull } = await import('../src/core/livingHull.js');
const { makeShipEntitySpec, fittingsFromDefaultModules } = await import('../src/systems/ships.js');
const { defaultShipAppearance } = await import('../src/core/shipAppearance.js');
const { NEW_GAME } = await import('../src/data/newGameDefaults.js');
const { createFlightCook } = await import('../src/render/flightCook.js');
const { scriptedOnboardingRosterRows } = await import('../src/render/scriptedOnboardingRoster.js');
const {
  authoredPrewarmRequestsForEntities, authoredPreloadPlanForEntity, preloadAuthoredPartLibrary,
  wholeShipVisualForEntity, invalidatePartsLibraryCaches,
} = await import('../src/render/partsLibrary.js');
const { enemyHullDecodeKey, makeWaveHullDecodeStub } = await import('../src/world/presentationSources.js');
const { authoredPartCacheKey } = await import('../src/render/assetLoader.js');
const { lookupAsset } = await import('../src/render/assetIndex.js');
const { SURVIVAL_ARENAS } = await import('../src/data/survivalArenas.js');
const { planArenaInstall, SURVIVAL_ARENA_PHASES } = await import('../src/systems/survivalArena.js');
const { getTitleDwellRunner, resetTitleDwellRunnerForTests } = await import('../src/core/titleDwellRunner.js');

const RENDERER_SOURCE = readFileSync(
  new URL('../src/render/renderer.js', import.meta.url), 'utf8',
);
const FACTORY_SOURCE = readFileSync(
  new URL('../src/render/visualFactory.js', import.meta.url), 'utf8',
);

function liveFactory() {
  return installVisualOverrides(createVisualFactory(), { directAuthoredMount: true });
}

function specIndex(specs) {
  const bySpecies = new Map();
  for (const spec of specs) {
    const list = bySpecies.get(spec.type) || [];
    list.push(spec);
    bySpecies.set(spec.type, list);
  }
  return bySpecies;
}

test('spawnable exemplar manifest covers every scripted-intro species', () => {
  const specs = combatSpawnableExemplarSpecs('test-warm:spawnable:');
  const bySpecies = specIndex(specs);
  // The rescue cast's drone (scout), payload (grab pod) and beacon (run target) plus the
  // generic payload shell and the live/dead procedural beacons.
  assert.equal(bySpecies.get('drone').length, 1, 'drone exemplar');
  assert.ok(bySpecies.get('payload').length >= 2, 'generic + rescue payload exemplars');
  assert.ok(bySpecies.get('beacon').length >= 3, 'live + dead + rescueExit beacon exemplars');
  // Lane traffic: one exemplar covers the one mule body every seeded layout builds.
  const freighters = bySpecies.get('freighter') || [];
  assert.equal(freighters.length, 1, 'one exemplar for the lane-freighter family');
  assert.equal(freighters[0].data && freighters[0].data.laneVariant, 0, 'the exemplar carries a lane variant for the opening warm filter');
  // The rescue-flagged exemplars carry exactly the data packagedPropSpec switches on.
  const rescuePod = specs.find((spec) => spec.type === 'payload' && spec.data.distressBeacon);
  assert.ok(rescuePod && rescuePod.data.rescuePriority === true, 'rescue pod flags');
  const rescueBeacon = specs.find((spec) => spec.type === 'beacon' && spec.data.rescueExit);
  assert.ok(rescueBeacon, 'rescueExit beacon flag');
});

test('intro exemplars build the same packaged-body boundary a live spawn uses', () => {
  const vf = liveFactory();
  const specs = combatSpawnableExemplarSpecs('test-warm:spawnable:');
  const find = (type, pred) => specs.find((spec) => spec.type === type && pred(spec));
  const cases = [
    ['drone', find('drone', () => true), 'places/place_mining_drone.glb'],
    ['payload:rescue', find('payload', (s) => s.data.distressBeacon === true),
      'places/place_47a_rescue_capsule.glb'],
    ['payload:generic', find('payload', (s) => s.data.distressBeacon !== true),
      'pods/pod_cargo_container.glb'],
    ['beacon:rescue', find('beacon', (s) => s.data.rescueExit === true),
      'places/place_lane_beacon.glb'],
  ];
  for (const [label, spec, file] of cases) {
    assert.ok(spec, `${label} exemplar spec exists`);
    const visual = vf.build(spec);
    assert.ok(visual, `${label} builds`);
    assert.equal(
      visual.userData && visual.userData.authoredPackageUrl,
      `assets/ships/release/parts/${file}`,
      `${label} carries the production packaged-body pointer`,
    );
    assert.equal(
      typeof (visual.userData && visual.userData.requestAuthoredUpgrade),
      'function',
      `${label} exposes the requestAuthoredUpgrade hook the warm kicks`,
    );
  }
});

test('rescue cast members resolve onto the warmed species and packages', () => {
  const cast = makeRescueCastSpecs({ x: 0, z: 0 }, () => 0.5);
  const vf = liveFactory();
  // The swing rock and the wall alias onto ast_common_rock: the leaf warm group and the
  // instance-pool variants already cover every (type, variant) pair behind the shell.
  for (const key of ['rock', 'asteroid']) {
    const leaf = asteroidLeafResources(cast[key].data.typeId, 0);
    assert.equal(leaf.typeId, 'ast_common_rock', `${key} canonicalizes to the warmed rock type`);
  }
  // The derelict resolves to one of the six packaged wreck bodies the explicit decode list
  // warms; its procedural shell shares the wreck role materials the wreck exemplars build.
  const derelict = vf.build({ ...cast.derelict, pos: { x: 0, y: 0, z: 0 } });
  assert.ok(derelict, 'derelict wreck builds');
  assert.match(
    String(derelict.userData && derelict.userData.authoredPackageUrl),
    /places\/place_aftermath_.*\.glb$/,
    'derelict resolves to a packaged wreck body',
  );
  assert.equal(typeof derelict.userData.requestAuthoredUpgrade, 'function');
});

test('ordinary scenePrepared leaves future roster work to streaming and discards an unrelated door warm', () => {
  for (const staged of [false, true]) {
    let begins = 0, discards = 0;
    const owner = Object.create(renderSystem);
    Object.assign(owner, {
      state: { mode: 'loading' }, scene: {}, _earlyCrucibleWarm: staged ? {} : null,
      _beginCrucibleBoundedRosterWarm() { begins++; throw new Error('ordinary launch started future roster'); },
      _discardEarlyCrucibleWarm() { discards++; this._earlyCrucibleWarm = null; },
    });
    owner._beginEarlyCrucibleRosterWarm();
    assert.equal(begins, 0);
    assert.equal(discards, staged ? 1 : 0);
    assert.equal(owner._earlyCrucibleWarm, null);
  }
});

test('survival warm does not duplicate a live player mesh boundary', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const beginWithPlayer = async ({ mesh = null, mounted = null } = {}) => {
    const builds = [];
    const player = {
      id: 1, type: 'ship', alive: true, isPlayer: true, mesh,
      data: { defId: 'ship_kestrel', fittings: [] },
    };
    const owner = Object.assign(Object.create(renderSystem), {
      scene: new THREE.Scene(), renderer: { extensions: { has: () => false } },
      vf: { build(spec) { builds.push(spec); return null; } },
      state: {
        mode: 'loading', render: { meshes: mounted ? new Map([[1, mounted]]) : new Map() }, world: {}, playerId: 1,
        entities: new Map([[1, player]]),
        player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
        run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
      },
      _rosterPrewarmRoots: [], _rosterPrewarmPending: new Set(), _rosterPrewarmPendingLabels: new WeakMap(),
    });
    const warm = owner._beginCrucibleBoundedRosterWarm({ profile: 'crucible', yieldToMain: async () => {} });
    assert.ok(warm);
    await warm.buildsReady;
    return builds;
  };

  assert.equal((await beginWithPlayer({ mesh: new THREE.Group() })).some(spec => spec.id === 'crucible-warm:ship:player'), false,
    'a live player mesh already owns its authored boundary');
  assert.equal((await beginWithPlayer({ mounted: new THREE.Group() })).some(spec => spec.id === 'crucible-warm:ship:player'), false,
    'the renderer mesh map also proves the live boundary exists while a replacement entity heals');
  assert.equal((await beginWithPlayer()).some(spec => spec.id === 'crucible-warm:ship:player'), true,
    'a player whose mesh has not mounted yet still gets the warm exemplar');
});

test('survival warm rechecks the player mesh before kicking a late exemplar admission', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const player = {
    id: 1, type: 'ship', alive: true, isPlayer: true, mesh: null,
    data: { defId: 'ship_kestrel', fittings: [] },
  };
  const requests = [];
  const owner = Object.assign(Object.create(renderSystem), {
    scene: new THREE.Scene(), renderer: { extensions: { has: () => false } },
    vf: {
      build(spec) {
        if (spec?.id === 'crucible-warm:ship:player') player.mesh = new THREE.Group();
        const boundary = new THREE.Group();
        boundary.userData.requestAuthoredUpgrade = () => {
          requests.push(spec?.id);
          return Promise.resolve({ status: 'authored' });
        };
        return boundary;
      },
    },
    state: {
      mode: 'loading', render: { meshes: new Map() }, world: {}, playerId: 1,
      entities: new Map([[1, player]]),
      player: { ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0 },
      run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
    },
    _rosterPrewarmRoots: [], _rosterPrewarmPending: new Set(), _rosterPrewarmPendingLabels: new WeakMap(),
  });
  const warm = owner._beginCrucibleBoundedRosterWarm({ profile: 'crucible', yieldToMain: async () => {} });
  assert.ok(warm);
  await warm.buildsReady;
  assert.equal(requests.includes('crucible-warm:ship:player'), false,
    'a live mesh appearing during the paced build cancels the duplicate player warm kick');
});

test('the Foundry cooks the live ship lighting before taking its first fitted snapshot', async () => {
  const scene = new THREE.Scene(), ship = new THREE.Mesh(), other = new THREE.Mesh();
  const entities = new Map([[1, { id: 1, type: 'ship' }], [2, { id: 2, type: 'prop' }]]);
  const state = { mode: 'loading', render: stageLoadSession({}), playerId: 1, entities,
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', arenaId: FOUNDRY_ARENA_ID, wave: 1 } };
  getLoadSession(state).roster.liveSectorFirstFlightIds = new Set(entities.keys());
  let tinted = false, observed = false, finished = false;
  const owner = {
    _meshes: new Map([[1, ship], [2, other]]), _asteroidInstancePool: {}, _rosterPrewarmRoots: [],
    _foundrySet: { tintBodies(records, rocks, world) {
      assert.deepEqual(records.map(row => row.mesh), [ship]);
      assert.equal(rocks, owner._asteroidInstancePool);
      assert.equal(world, scene);
      tinted = true;
    } },
    _bakeEnv() {}, _beginCrucibleBoundedRosterWarm() { return { root: new THREE.Group() }; },
    _finishCrucibleBoundedRosterWarm() { finished = true; },
  };
  const { cook } = createFlightCook(owner, {
    state, scene, renderer: {}, resolveWorldPresentationEntity: (st, id) => st.entities.get(id),
    captureGpuPass: () => ({ current: () => true, life(root) {
      if (root === ship) { assert.equal(tinted, true); observed = true; }
    } }),
    captureLiveSectorCookStale: () => () => finished,
    createOpeningSpecimenCohort: () => ({ dispose() {} }),
  });
  await cook({ warmFirstFlightFx: true });
  assert.ok(observed);
});

test('the explicit optional opening cook retains the intro species profile', async () => {
  const state = { mode: 'loading', render: stageLoadSession({}), entityList: [], entities: new Map() };
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  let finished = false;
  const owner = {
    _meshes: new Map(), _rosterPrewarmRoots: [], _bakeEnv() {},
    _beginCrucibleBoundedRosterWarm(options) {
      assert.equal(options.profile, 'opening');
      return { root };
    },
    _finishCrucibleBoundedRosterWarm(roster) {
      assert.equal(roster.root, root);
      finished = true;
    },
  };
  const { cook } = createFlightCook(owner, {
    state, scene, renderer: {},
    captureLiveSectorCookStale: () => () => finished,
    createOpeningSpecimenCohort: () => ({ dispose() {} }),
  });
  // Stop at the GPU boundary after exercising the same optional roster path as a live cook.
  await cook({ holdLeftoverFx: true, warmFirstFlightFx: true });
  assert.ok(finished);
  assert.equal(root.parent, scene);
  assert.deepEqual(owner._rosterPrewarmRoots, [root]);
  const block = cook.toString();
  assert.match(block, /resources\.add\(roster\.root\)/);
  assert.match(block, /const roots = \[\.\.\.resources\]/);
  // The roster root reaches upload and the program table as leaves selected from the
  // one opening attachment index, not as a second subtree walk.
  assert.match(block, /const uploadDraws = frame\.select\(roots\)/);
  assert.match(block, /const tableDraws = frame\.select\(\[\.\.\.roots, \.\.\.extras\]\)/);
  assert.match(block, /prepareOpeningDrawBatches\(frame, tableDraws, uploadDraws,/);
});

test('ordinary opening keeps its live/embark hull set and releases the warm after first paint', () => {
  const menuWarms = [];
  const menuOwner = Object.create(renderSystem);
  Object.assign(menuOwner, {
    renderer: {},
    _warmSectorRecipeStubs(...args) { menuWarms.push(args); },
  });
  menuOwner._prefetchEmbarkVisuals({
    sectorId: 'sector_helios_prime', seed: 123, shipDefId: 'ship_mule',
  });
  assert.equal(menuWarms.length, 1);
  const [placeStubs, shipStubs, roster, sectorId] = menuWarms[0];
  assert.equal(sectorId, 'sector_helios_prime');
  assert.deepEqual(placeStubs.map(stub => stub.data.packagedPropFile), [
    'pods/pod_47a_evidence_spindle.glb', 'places/place_dead_hulk.glb',
  ], 'menu dwell keeps the 47-A spindle and carrier hulk');
  assert.deepEqual(shipStubs.map(stub => stub.data.defId), [
    'ship_wasp', 'ship_mule', 'ship_mule',
  ], 'fixed intro hulls and the selected starter remain warm');
  assert.deepEqual(roster, scriptedOnboardingRosterRows(),
    'scripted onboarding hulls remain warm without enumerating sector recipes');
  const embark = renderSystem._prefetchEmbarkVisuals.toString();
  assert.doesNotMatch(embark, /saveEnvelope|sectorLoadRequests|loadSector/);

  const helper = openingWarmShipSpecsForState.toString();
  assert.match(helper, /collectFirstFlightCookEntities\(state\)/,
    'the ordinary warm follows the same live first-flight source as the opening cook');
  assert.match(helper, /cruciblePlayerShipExemplarSpec\(state\)/,
    'the starter/player hull remains in the opening keep set');
  assert.match(helper, /defId: 'ship_wasp'/);
  assert.match(helper, /defId: 'ship_mule'/);
  assert.match(helper, /scriptedOnboardingRosterRows\(\)/,
    'the _prefetchEmbarkVisuals onboarding roster remains covered');

  const begin = renderSystem._beginCrucibleBoundedRosterWarm.toString();
  assert.match(begin, /const openingHullFiles = profile === 'opening'/);
  assert.match(begin, /profile === 'opening'\s*\n\s*\? openingHullFiles/,
    'ordinary opening uses its explicit set instead of the generic catalog fallback');
  const finish = renderSystem._finishCrucibleBoundedRosterWarmCore.toString();
  assert.match(finish, /launchPackageKeys\(warm, state\)/,
    'settled ordinary records use the same opening keep filter');
  const paintRelease = RENDERER_SOURCE.indexOf('export function applyFirstPlayablePaintRelease(owner)');
  const park = RENDERER_SOURCE.indexOf('owner\._parkBoundedWarmRoots', paintRelease);
  const teardown = RENDERER_SOURCE.indexOf('owner?\._releaseOrdinaryOpeningWarm', paintRelease);
  assert.ok(park > paintRelease && teardown > park,
    'first paint parks the root before releasing its residency owner');
});

test('opening hulls include faction primaries and only reachable LOD siblings', () => {
  const files = [...warmHullFilesForSpecs([
    {
      id: 'opening:hauler', type: 'ship', alive: true,
      data: { defId: 'ship_mule' },
    },
    {
      id: 'opening:patrol', type: 'ship', alive: true, factionId: 'faction_free',
      data: { defId: 'ship_wasp', trafficRole: 'patrol' },
    },
  ])].sort();
  assert.deepEqual(files, [
    'wholeships/mule_production_v1.glb',
    ...(WHOLE_SHIP_LOD_RUNTIME_DEMOTION ? ['wholeships/mule_production_v1_lod1.glb'] : []),
    'wholeships/mule_production_v1_lod2.glb',
    'wholeships/wasp_free_militia.glb',
  ], 'opening warms the selected faction body plus the policy-required stand-in set');
  assert.equal(files.some((file) => file.includes('wasp_free_militia_lod1.')), false,
    'friendly traffic keeps its primary, so it does not use the LOD1 sibling');
});

test('the bounded warm decodes the rescue intro packaged bodies explicitly', () => {
  const block = renderSystem._beginCrucibleBoundedRosterWarm.toString();
  assert.match(block, /places\/place_47a_rescue_capsule\.glb/);
  assert.match(block, /places\/place_lane_beacon\.glb/);
  assert.match(block, /PQ_193_05_DRONE_PACKAGED_FILE/);
  assert.match(block, /PQ_193_05_WRECK_PACKAGED_FILES/);
  assert.match(block, /_ensureCrucibleWarmResidencyTeardown\(warm\)/,
    'the warm residency owner and teardown hook exist before explicit decodes start');
  assert.match(block, /residencyOwner: warm\.decodeResidencyOwner/,
    'explicit warm decodes retain under the warm lifetime, not the session cache');
  // The survival roster ship exemplars stay crucible-scoped: the 20 s opening shell cannot
  // settle sixteen whole-ship compose jobs before flight.
  assert.match(block, /profile === 'crucible'\s*\?\s*swarmRosterShipExemplarSpecs/);
  // finish() must still wait on the rock-surface library so the PBR reskin recompiles behind
  // the shell rather than mid-flight.
  const finishBlock = renderSystem._finishCrucibleBoundedRosterWarmCore.toString();
  assert.match(finishBlock, /rockSurfaceLibraryReady/);
  assert.match(finishBlock, /root\.add\(holder\)/);
  assert.match(renderSystem._beginMenuAdventureOpeningWarm.toString(), /await this\._finishCrucibleBoundedRosterWarm\(warm,[\s\S]*await this\._compileMenuOpeningWarm\(warm, \{ gate: 'adventure'/,
    'the menu compiles the scoped holders after they have been attached');
});

test('Swarm arena warm leaves the campaign transit ring to its live admission owner', async (t) => {
  const transitRing = 'places/place_gate_jump_ring.glb';
  for (const arena of SURVIVAL_ARENAS) {
    for (const arenaPhase of SURVIVAL_ARENA_PHASES) {
      const plan = planArenaInstall({ arenaId: arena.id, arenaPhase, wave: 1, seed: 4242 });
      for (const toy of plan.toys || []) {
        assert.notEqual(toy.packagedPropFile, transitRing, `${arena.id}/${arenaPhase}`);
      }
    }
  }

  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  async function decodeLabels(profile, ruleset) {
    const owner = Object.assign(Object.create(renderSystem), {
      scene: new THREE.Scene(), renderer: { extensions: { has: () => false } }, vf: { build: () => null },
      state: { mode: 'loading', render: {}, run: ruleset ? { kind: 'survival', ruleset, phase: 'draft', wave: 0 } : null },
      _rosterPrewarmRoots: [], _rosterPrewarmPending: new Set(), _rosterPrewarmPendingLabels: new WeakMap(),
    });
    const warm = owner._beginCrucibleBoundedRosterWarm({ profile, yieldToMain: async () => {} });
    assert.ok(warm);
    const labels = new Set(warm.decodes.map(promise => owner._rosterPrewarmPendingLabels.get(promise)));
    assert.equal(warm.requestKeys.size, warm.decodes.length, 'one tracked decode per unique url and slot');
    await Promise.allSettled([warm.buildsReady, ...warm.decodes]);
    return labels;
  }

  const swarm = await decodeLabels('crucible', 'swarm');
  assert.ok(!swarm.has(`decode:${transitRing}`));
  assert.ok(swarm.has('decode:pods/pod_cargo_container.glb'));
  const opening = await decodeLabels('opening');
  assert.ok(opening.has(`decode:${transitRing}`));
  const circuit = await decodeLabels('crucible', 'boss_circuit');
  assert.ok(circuit.has(`decode:${transitRing}`));
  const gate = { id: 1, type: 'station', alive: true, data: { isGate: true } };
  const demand = authoredPrewarmRequestsForEntities([gate], { includeSpawnableArchetypes: false });
  assert.ok(demand.some(request => request.slot === 'place' && request.url.endsWith(transitRing)));
});

test('wreck and asteroid exemplar helpers still cover the intro bodies', () => {
  // Six packaged wreck variants: the exemplar id scan keeps going until every residue class
  // is represented, so the derelict's hashId pick is always among the warmed set.
  const wreckSpecs = wreckVisualExemplarSpecs('test-warm:wreck:');
  assert.ok(wreckSpecs.length >= 6, 'wreck exemplars cover all packaged variants');
  // Sanity on the exemplar contract: they are admission subjects, never live entities.
  for (const spec of wreckSpecs) {
    assert.ok(spec.id.startsWith('test-warm:wreck:'), 'prefixed admission id');
    assert.equal(spec.type, 'wreck');
  }
});

test('opening warm compiles the exact double-sided hulk program keys instead of minting hulks', () => {
  const src = renderSystem._beginCrucibleBoundedRosterWarm.toString();
  assert.match(src, /warmHullFilesForSpecs\(warm\.shipSpecs\)/);
  assert.match(src, /const hulkShipSpecs = profile === 'opening' \? \[\] : shipSpecs;/);
  assert.match(src, /if \(profile === 'opening'\) this\._warmOpeningHulkProgramKeys\(\);/);
  const body = renderSystem._warmOpeningHulkProgramKeys.toString();
  assert.match(body, /material\.side = THREE\.DoubleSide;/);
  assert.match(body, /installIllustratedSurface\(material\);/);
  // Trimmed to the one key that linked post-lift (lt12-lt14): no batched or depth-twin variants.
  assert.doesNotMatch(body.slice(0, body.indexOf('return receipt;')), /BatchedMesh|MeshDepthMaterial/);
  // The frame host below drives the production first-use queue.
  const releaseBody = body.slice(body.indexOf('const release = ('), body.indexOf('const idle = ('));
  assert.match(releaseBody, /hold\.geometry\?\.dispose\?\.\(\);/);
  assert.doesNotMatch(releaseBody, /material[s]?\S*\.dispose\(/, 'materials must not dispose: that would release the warmed programs');
});


function hulkFrameHost(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(idlePacedFrames);
  return async () => {
    beginPacedFrame();
    t.mock.timers.tick(0);
    await new Promise(resolve => setImmediate(resolve));
  };
}

test('stale opening hulk compile completion cannot release or use the replacement warm owner', async t => {
  assert.equal(typeof renderSystem._warmOpeningHulkProgramKeys, 'function');
  const drainFirstUseFrame = hulkFrameHost(t);
  const pending = [];
  let firstUseCalls = 0;
  const programs = new Map([['hulk', { cacheKey: 'hulk-key', getUniforms() { firstUseCalls += 1; } }]]);
  const state = {
    mode: 'loading', world: {}, contextRestoreSeq: 1,
    render: stageLoadSession({ admissionRunGeneration: 1, 'paint.firstPlayableFrameAt': null }),
  };
  const owner = {
    state,
    scene: new THREE.Scene(),
    cam: { obj: new THREE.PerspectiveCamera() },
    renderer: { properties: { get: () => ({ programs }) } },
    _openingHulkKeyWarmHold: null,
    _selectPostRoute: () => 'test-route',
    _compilePostRoute: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };

  const oldReceipt = renderSystem._warmOpeningHulkProgramKeys.call(owner);
  assert.equal(renderSystem._warmOpeningHulkProgramKeys.call(owner), oldReceipt,
    'duplicate requests share one issued warm per admission owner');
  assert.equal(pending.length, 1, 'same-owner reuse does not compile another material');
  const oldHold = owner._openingHulkKeyWarmHold;
  let oldMaterialDisposals = 0;
  oldHold.material.addEventListener('dispose', () => { oldMaterialDisposals += 1; });
  state.render.admissionRunGeneration = 2;
  const newReceipt = renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const newHold = owner._openingHulkKeyWarmHold;
  assert.notEqual(newReceipt, oldReceipt);
  assert.notEqual(newHold, oldHold);
  assert.equal(oldHold.released, false, 'candidate buffers wait for the async compile before final retirement');

  pending[0].resolve();
  await Promise.resolve();
  assert.equal(owner._openingHulkKeyWarmHold, newHold, 'stale completion cannot clear the replacement hold');
  assert.notEqual(newHold.released, true, 'stale completion cannot release the replacement hold');
  assert.equal(oldReceipt.linkMs, null, 'stale completion cannot run first-use work');
  assert.equal(firstUseCalls, 0);
  assert.equal(oldMaterialDisposals, 1, 'stale compile retires only its candidate material when it settles');

  const newMaterial = newHold.material;
  let newMaterialDisposals = 0;
  newMaterial.addEventListener('dispose', () => { newMaterialDisposals += 1; });
  pending[1].resolve();
  await Promise.resolve();
  assert.equal(newReceipt.error, null);
  assert.equal(newHold.released, false, 'private geometry remains until both first-use idle turns complete');
  assert.equal(firstUseCalls, 0, 'compile waits for a presented frame before first use');
  await drainFirstUseFrame();
  assert.equal(firstUseCalls, 1, 'first idle turn touches the acquired program once');
  assert.equal(newHold.released, false, 'one idle touch does not finish the multi-key first-use walk');
  await drainFirstUseFrame();
  assert.equal(newHold.released, true, 'the active owner releases its private geometry after first use');
  assert.equal(owner._openingHulkKeyWarmHold, null);
  assert.equal(owner._openingHulkKeyWarmResource.material, newMaterial, 'the compiled material is retained as one renderer/context program pin');
  assert.equal(newMaterialDisposals, 0);
  assert.equal(firstUseCalls, 1);
  assert.equal(renderSystem._warmOpeningHulkProgramKeys.call(owner), newReceipt,
    'completed same-owner receipt remains idempotent after its transient hold is released');
  assert.equal(pending.length, 2, 'completed receipt reuse does not mint another program-cache reference');

  state.render.admissionRunGeneration = 3;
  const thirdReceipt = renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const thirdHold = owner._openingHulkKeyWarmHold;
  const thirdMaterial = thirdHold.material;
  assert.notEqual(thirdMaterial, newMaterial, 'a new generation compiles a replacement candidate');
  assert.equal(newMaterialDisposals, 0, 'the previous pin stays alive until replacement has acquired its key');
  pending[2].resolve();
  await Promise.resolve();
  assert.equal(owner._openingHulkKeyWarmResource.material, thirdMaterial);
  assert.equal(newMaterialDisposals, 1, 'successful replacement retires the old pin exactly once');
  assert.equal(firstUseCalls, 1, 'replacement waits for its own frame');
  await drainFirstUseFrame();
  await drainFirstUseFrame();
  assert.equal(thirdHold.released, true);
  assert.equal(renderSystem._warmOpeningHulkProgramKeys.call(owner), thirdReceipt);
  assert.equal(pending.length, 3, 'completed receipt remains idempotent in the replacement generation');

  state.render.admissionRunGeneration = 4;
  const livePin = owner._openingHulkKeyWarmResource;
  const noKeyReceipt = renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const noKeyHold = owner._openingHulkKeyWarmHold;
  programs.clear();
  pending[3].resolve();
  await Promise.resolve();
  assert.match(noKeyReceipt.error, /without an acquired program key/);
  assert.equal(noKeyReceipt.linkMs, null, 'an empty program map is not a completed warm');
  assert.equal(owner._openingHulkKeyWarmResource, livePin, 'no-key candidate cannot displace the retained program pin');
  assert.equal(noKeyHold.released, true);
  programs.set('hulk', { cacheKey: 'hulk-key', getUniforms() { firstUseCalls += 1; } });

  let pinDisposals = 0;
  let textureDisposals = 0;
  thirdMaterial.addEventListener('dispose', () => { pinDisposals += 1; });
  for (const texture of owner._openingHulkKeyWarmResource.textures) texture.addEventListener('dispose', () => { textureDisposals += 1; });
  disposeRendererOwnedResources(owner);
  assert.equal(pinDisposals, 1, 'live renderer teardown releases its retained material pin');
  assert.equal(textureDisposals, 6, 'live renderer teardown releases all six warm textures');
  assert.equal(owner._openingHulkKeyWarmResource, null);
});

test('compile rejection releases its own hold and a released loading owner cannot first-use later', async () => {
  const pending = [];
  let firstUseCalls = 0;
  const programs = new Map([['hulk', { cacheKey: 'hulk-key', getUniforms() { firstUseCalls += 1; } }]]);
  const state = {
    mode: 'loading', world: {}, contextRestoreSeq: 4,
    render: stageLoadSession({ admissionRunGeneration: 9, 'paint.firstPlayableFrameAt': null }),
  };
  const owner = {
    state, scene: new THREE.Scene(), cam: { obj: new THREE.PerspectiveCamera() },
    renderer: { properties: { get: () => ({ programs }) } }, _openingHulkKeyWarmHold: null,
    _selectPostRoute: () => 'test-route',
    _compilePostRoute: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };
  const receipt = renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const hold = owner._openingHulkKeyWarmHold;
  pending[0].reject(new Error('compile rejected'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(receipt.error, /compile rejected/);
  assert.equal(hold.released, true);
  assert.equal(owner._openingHulkKeyWarmHold, null);

  // A fresh compile may finish, but a released/non-loading owner cannot issue the deferred
  // program touch on a later timer turn.
  state.render.admissionRunGeneration = 10;
  const later = renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const laterHold = owner._openingHulkKeyWarmHold;
  state.mode = 'flight';
  pending[1].resolve();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(later.linkMs, null);
  assert.equal(laterHold.released, true);
  assert.equal(firstUseCalls, 0);
});



test('a stale queued first-use cannot double-retire a pin already replaced by a newer generation', async t => {
  const drainFirstUseFrame = hulkFrameHost(t);
  const pending = [];
  const programs = new Map([['hulk', { cacheKey: 'hulk-key', getUniforms() {} }]]);
  const state = {
    mode: 'loading', world: {}, contextRestoreSeq: 7,
    render: stageLoadSession({ admissionRunGeneration: 1, 'paint.firstPlayableFrameAt': null }),
  };
  const owner = {
    state, scene: new THREE.Scene(), cam: { obj: new THREE.PerspectiveCamera() },
    renderer: { properties: { get: () => ({ programs }) } }, _openingHulkKeyWarmHold: null,
    _selectPostRoute: () => 'test-route',
    _compilePostRoute: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };
  renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const firstHold = owner._openingHulkKeyWarmHold;
  const firstMaterial = firstHold.material;
  const firstTextures = [...firstHold.textures];
  let materialDisposals = 0, textureDisposals = 0;
  firstMaterial.addEventListener('dispose', () => { materialDisposals += 1; });
  for (const texture of firstTextures) texture.addEventListener('dispose', () => { textureDisposals += 1; });
  pending[0].resolve();
  await Promise.resolve();
  assert.equal(firstHold.released, false, 'first generation is still waiting for a frame');

  state.render.admissionRunGeneration = 2;
  renderSystem._warmOpeningHulkProgramKeys.call(owner);
  pending[1].resolve();
  await Promise.resolve();
  assert.equal(owner._openingHulkKeyWarmResource.material, owner._openingHulkKeyWarmHold.material);
  assert.equal(materialDisposals, 1, 'new successful candidate retires the previous program pin once');
  assert.equal(textureDisposals, 6, 'old pin textures are retired once on replacement');

  await drainFirstUseFrame();
  assert.deepEqual(firstHold.receipt.useMs, [], 'retired program is never touched');
  assert.equal(owner._openingHulkKeyWarmHold.receipt.useMs.length, 1, 'only the replacement uses the frame');
  assert.equal(materialDisposals, 1, 'retired callback cannot dispose the replaced pin again');
  assert.equal(textureDisposals, 6, 'retired callback cannot dispose its textures twice');
  assert.equal(owner._openingHulkKeyWarmResource.material, owner._openingHulkKeyWarmHold.material,
    'newer program pin remains active after stale first-use callback');
});

test('a lost or replaced WebGL owner abandons its stale warm without GPU disposal or first use', async () => {
  const pending = [];
  let firstUseCalls = 0;
  const programs = new Map([['hulk', { cacheKey: 'hulk-key', getUniforms() { firstUseCalls += 1; } }]]);
  const state = {
    mode: 'loading', world: {}, contextRestoreSeq: 12,
    render: stageLoadSession({ admissionRunGeneration: 22, 'paint.firstPlayableFrameAt': null }),
  };
  const owner = {
    state, scene: new THREE.Scene(), cam: { obj: new THREE.PerspectiveCamera() },
    renderer: { properties: { get: () => ({ programs }) } }, _openingHulkKeyWarmHold: null,
    _selectPostRoute: () => 'test-route',
    _compilePostRoute: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };
  const receipt = renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const hold = owner._openingHulkKeyWarmHold;
  let textureDisposals = 0;
  let geometryDisposals = 0;
  let materialDisposals = 0;
  hold.material.addEventListener('dispose', () => { materialDisposals += 1; });
  for (const texture of hold.textures) texture.addEventListener('dispose', () => { textureDisposals += 1; });
  hold.geometry.addEventListener('dispose', () => { geometryDisposals += 1; });
  owner._contextLost = true;
  state.contextRestoreSeq += 1;
  pending[0].resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(receipt.linkMs, null);
  assert.equal(hold.released, true);
  assert.equal(textureDisposals, 0, 'lost-context textures are abandoned without dispose events');
  assert.equal(geometryDisposals, 0, 'lost-context geometry is abandoned without dispose events');
  assert.equal(materialDisposals, 0, 'lost-context candidate materials are abandoned without dispose events');
  assert.equal(firstUseCalls, 0, 'lost-context programs are never touched');
});


test('live teardown retires a settled candidate before its deferred idle first-use', async t => {
  hulkFrameHost(t);
  const pending = [];
  const programs = new Map([['hulk', { cacheKey: 'hulk-key', getUniforms() {} }]]);
  const state = {
    mode: 'loading', world: {}, contextRestoreSeq: 33,
    render: stageLoadSession({ admissionRunGeneration: 44, 'paint.firstPlayableFrameAt': null }),
  };
  const owner = {
    state, scene: new THREE.Scene(), cam: { obj: new THREE.PerspectiveCamera() },
    renderer: { properties: { get: () => ({ programs }) } }, _openingHulkKeyWarmHold: null,
    _selectPostRoute: () => 'test-route',
    _compilePostRoute: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };
  renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const hold = owner._openingHulkKeyWarmHold;
  const material = hold.material;
  const geometry = hold.geometry;
  let materialDisposals = 0, geometryDisposals = 0, textureDisposals = 0;
  material.addEventListener('dispose', () => { materialDisposals += 1; });
  geometry.addEventListener('dispose', () => { geometryDisposals += 1; });
  for (const texture of hold.textures) texture.addEventListener('dispose', () => { textureDisposals += 1; });
  pending[0].resolve();
  await Promise.resolve();
  assert.equal(owner._openingHulkKeyWarmResource.material, material, 'compile has promoted the candidate pin');
  assert.equal(hold.released, false, 'deferred first-use still owns its transient hold');
  disposeRendererOwnedResources(owner);
  assert.equal(materialDisposals, 1, 'live teardown releases the active material pin before renderer disposal');
  assert.equal(geometryDisposals, 1, 'live teardown releases transient geometry');
  assert.equal(textureDisposals, 6, 'live teardown releases candidate textures');
  assert.equal(owner._openingHulkKeyWarmResource, null);
  assert.equal(state.render.openingHulkKeyWarm, null, 'teardown clears the issued receipt');
});


test('teardown force-retires a compile-pending candidate before native renderer disposal', async () => {
  const pending = [];
  const programs = new Map([['hulk', { cacheKey: 'hulk-key', getUniforms() {} }]]);
  const state = {
    mode: 'loading', world: {}, contextRestoreSeq: 61,
    render: stageLoadSession({ admissionRunGeneration: 72, 'paint.firstPlayableFrameAt': null }),
  };
  const owner = {
    state, scene: new THREE.Scene(), cam: { obj: new THREE.PerspectiveCamera() },
    renderer: { properties: { get: () => ({ programs }) } }, _openingHulkKeyWarmHold: null,
    _selectPostRoute: () => 'test-route',
    _compilePostRoute: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };
  renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const hold = owner._openingHulkKeyWarmHold;
  let materialDisposals = 0, geometryDisposals = 0, textureDisposals = 0;
  hold.material.addEventListener('dispose', () => { materialDisposals += 1; });
  hold.geometry.addEventListener('dispose', () => { geometryDisposals += 1; });
  for (const texture of hold.textures) texture.addEventListener('dispose', () => { textureDisposals += 1; });
  disposeRendererOwnedResources(owner);
  assert.equal(materialDisposals, 1, 'pending candidate material lease retires before renderer disposal');
  assert.equal(geometryDisposals, 1);
  assert.equal(textureDisposals, 6);
  pending[0].resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(materialDisposals, 1, 'late completion is idempotent after forced teardown retirement');
  assert.equal(geometryDisposals, 1);
  assert.equal(textureDisposals, 6);
});

test('explicit contextLost teardown abandons candidate handles even before owner loss flag changes', () => {
  const pending = [];
  const programs = new Map([['hulk', { cacheKey: 'hulk-key', getUniforms() {} }]]);
  const state = {
    mode: 'loading', world: {}, contextRestoreSeq: 81,
    render: stageLoadSession({ admissionRunGeneration: 92, 'paint.firstPlayableFrameAt': null }),
  };
  const owner = {
    state, scene: new THREE.Scene(), cam: { obj: new THREE.PerspectiveCamera() },
    renderer: { properties: { get: () => ({ programs }) } }, _openingHulkKeyWarmHold: null,
    _selectPostRoute: () => 'test-route',
    _compilePostRoute: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  };
  renderSystem._warmOpeningHulkProgramKeys.call(owner);
  const hold = owner._openingHulkKeyWarmHold;
  let materialDisposals = 0, geometryDisposals = 0, textureDisposals = 0;
  hold.material.addEventListener('dispose', () => { materialDisposals += 1; });
  hold.geometry.addEventListener('dispose', () => { geometryDisposals += 1; });
  for (const texture of hold.textures) texture.addEventListener('dispose', () => { textureDisposals += 1; });
  disposeRendererOwnedResources(owner, { contextLost: true });
  assert.equal(materialDisposals, 0);
  assert.equal(geometryDisposals, 0);
  assert.equal(textureDisposals, 0);
  assert.equal(hold.candidate.retired, true, 'dead-context references are dropped immediately');
});

test('a present Continue save suppresses the fixed harbour opening warm', () => {
  const state = { mode: 'menu', menuContinueSavePresent: true };
  const loads = [];
  const owner = Object.assign(Object.create(renderSystem), {
    state, scene: {}, renderer: {},
    _beginCrucibleBoundedRosterWarm() { assert.fail('Continue warmed the fixed harbour cast'); },
    _sectorArchetypeBank: { loadSector(...args) { loads.push(args); } },
  });
  owner._beginMenuAdventureOpeningWarm();
  owner._prefetchSaveEnvelopeVisuals({ slot: 1, data: { world: { currentSectorId: 'saved-sector' } } });
  assert.deepEqual(loads, [['saved-sector', { owner: 'continue', state }]]);
  assert.match(RENDERER_SOURCE, /onBus\('save:envelopePrepared', \(p\) => this\._prefetchSaveEnvelopeVisuals\(p\)/);
  assert.match(RENDERER_SOURCE, /ui:titleContinueSave/,
    'late save-index validation retires a warm that started before the title knew Continue existed');
});

test('the first title render never starts the harbour warm ahead of the Swarm stock lead', () => {
  const MENU_SOURCE = readFileSync(new URL('../src/ui/screens/mainMenu.js', import.meta.url), 'utf8');
  assert.ok(MENU_SOURCE.includes("prev !== hasSave && (typeof prev === 'boolean' || hasSave)"),
    'a first-mount "no save" stays silent so ui:screenTop owns the first begin, after the stock offer');
  const handler = RENDERER_SOURCE.slice(RENDERER_SOURCE.indexOf("onBus('ui:titleContinueSave'"));
  assert.ok(handler.slice(0, 900).includes('if (this._menuAdventureWarmDeferredForStock === true) return;'),
    'a late "no save" flip never re-begins a warm that is waiting on the stock lead');
});

test('survival scenePrepared retains its bounded whole-roster warm', () => {
  const warm = { root: new THREE.Group() }, begins = [];
  const owner = Object.create(renderSystem);
  Object.assign(owner, {
    state: { mode: 'loading', run: { kind: 'survival', phase: 'draft' } }, scene: new THREE.Scene(),
    _rosterPrewarmRoots: [], _beginCrucibleBoundedRosterWarm(options) { begins.push(options); return warm; },
    _noteShadowMeshAdded() {},
  });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(begins.length, 1);
  assert.equal(begins[0].profile, 'crucible');
  assert.equal(owner._earlyCrucibleWarm, warm);
  assert.equal(warm.root.parent, owner.scene);
  assert.deepEqual(owner._rosterPrewarmRoots, [warm.root]);
});

// --- F2 stamped-warm adoption (warm-dedupe hardening) ---
// A title-minted warm carries an equipment stamp (warmPlayerSpecKey over its player exemplar).
// Every adoption/reuse branch must discard a stamped warm whose stamp no longer matches the
// selected ship+fit, and adopt it while it matches. Deleting any one warmPlayerSpecStale call
// turns exactly its branch tests red; fresh/stamp-absent controls pin the other direction.
function replicaWarmPlayerSpecKey(spec) {
  // HEAD fallback only: before the stamp existed this file must still load so the stale-branch
  // assertions fail on adoption behavior, not at import time. Production key wins when present.
  if (!spec) return null;
  try {
    const fittings = Array.isArray(spec.data?.fittings) ? [...spec.data.fittings] : [];
    while (fittings.length > 0 && fittings[fittings.length - 1] == null) fittings.pop();
    return JSON.stringify({
      defId: spec.data?.defId || null,
      fittings,
      appearance: spec.data?.appearance || null,
      livingHull: testNormalizeLivingHull(spec.data?.livingHull || null, 0),
    });
  } catch (_) {
    return String(spec.data?.defId || '');
  }
}
const warmPlayerSpecKey = productionWarmPlayerSpecKey || replicaWarmPlayerSpecKey;

function stampedWarmForState(state, extra = {}) {
  return { root: {}, playerSpecKey: warmPlayerSpecKey(cruciblePlayerShipExemplarSpec(state)), ...extra };
}
function adoptionState(ownedShips, run) {
  return {
    mode: 'loading', run,
    world: { currentSectorId: 'sector_x', enterSerial: 1 },
    render: { meshes: new Map() },
    playerId: null, entities: new Map(),
    player: { ownedShips, activeShipIndex: 0 },
  };
}
const ordinaryRun = { kind: 'adventure' };
const survivalRun = { kind: 'survival', phase: 'draft', ruleset: 'swarm', arenaId: 'arena_x', wave: 1 };
const kestrelOwned = [{ defId: 'ship_kestrel', fittings: [{ defId: 'gun_x' }], appearance: null, livingHull: null }];
const waspOwned = [{ defId: 'ship_wasp', fittings: [], appearance: null, livingHull: null }];

function adoptionHarness(state, { staged = null, openingWarm = null } = {}) {
  const counts = { discardAdv: 0, discardEarly: 0, topUps: 0, stage: 0, begins: 0 };
  const owner = Object.create(renderSystem);
  Object.assign(owner, {
    scene: new THREE.Scene(), state, counts,
    _earlyCrucibleWarm: staged, _menuAdventureOpeningWarm: openingWarm,
    _menuSwarmSpec: null, _menuSwarmSceneWarm: null, _rosterPrewarmRoots: [],
    _cancelTitleSwarmLoad() {},
    _noteShadowMeshAdded() {},
    _discardMenuAdventureOpeningWarm() { counts.discardAdv++; this._menuAdventureOpeningWarm = null; },
    _discardEarlyCrucibleWarm() { counts.discardEarly++; this._earlyCrucibleWarm = null; },
    _discardMenuSwarmSceneWarm() {},
    _topUpEarlyCrucibleWarmPlayerSpec() { counts.topUps++; },
    _stageSwarmProgramCache() { counts.stage++; return null; },
    _warmTitleSwarmRun() {},
    _armMenuSwarmSceneWarm() {},
    _beginCrucibleBoundedRosterWarm() { counts.begins++; return { root: new THREE.Group() }; },
    _finishCrucibleBoundedRosterWarm() { return Promise.resolve(); },
    _compileMenuOpeningWarm() { return Promise.resolve(); },
  });
  return { owner, counts };
}

test('title scene residency follows only a completed Swarm launch', () => {
  for (const run of [ordinaryRun, survivalRun]) for (const building of [true, false]) {
    const { owner } = adoptionHarness(adoptionState(kestrelOwned, run));
    const scene = { root: new THREE.Group(), building };
    owner._menuSwarmSceneWarm = scene;
    owner._discardMenuSwarmSceneWarm = expected => {
      assert.equal(expected, scene);
      owner._menuSwarmSceneWarm = null;
    };
    owner._beginEarlyCrucibleRosterWarm();
    assert.equal(owner._menuSwarmSceneWarm, run === survivalRun && !building ? scene : null);
  }
});

test('F2 survival adoption discards a stamped-stale staged warm', () => {
  const staged = stampedWarmForState(adoptionState(waspOwned, survivalRun),
    { swarmScoped: false, courseWindow: false, menuStaged: true });
  const { owner, counts } = adoptionHarness(adoptionState(kestrelOwned, survivalRun), { staged });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardEarly, 1, 'stale staged warm discarded');
  assert.equal(counts.topUps, 0, 'stale staged warm not adopted/topped up');
  assert.equal(counts.stage, 1, 'launch stages a fresh warm for the current selection');
});

test('F2 survival adoption discards a stamped warm when no player spec resolves', () => {
  const staged = stampedWarmForState(adoptionState(kestrelOwned, survivalRun),
    { swarmScoped: false, courseWindow: false, menuStaged: true });
  const { owner, counts } = adoptionHarness(adoptionState([], survivalRun), { staged });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardEarly, 1, 'stamp-present/current-null staged warm discarded');
  assert.equal(counts.topUps, 0);
});

test('F2 survival adoption keeps a stamped-fresh staged warm', () => {
  const state = adoptionState(kestrelOwned, survivalRun);
  const staged = stampedWarmForState(state, { swarmScoped: false, courseWindow: false, menuStaged: true });
  const { owner, counts } = adoptionHarness(state, { staged });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardEarly, 0);
  assert.equal(counts.topUps, 1, 'fresh staged warm adopted and topped up');
  assert.equal(counts.stage, 0);
  assert.equal(staged.menuStaged, false, 'launch owns the staged warm');
});

test('F2 Adventure claim via staged branch discards a stamped-stale opening warm', () => {
  const openingWarm = stampedWarmForState(adoptionState(waspOwned, ordinaryRun));
  const { owner, counts } = adoptionHarness(adoptionState(kestrelOwned, ordinaryRun),
    { staged: { root: {} }, openingWarm });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardAdv, 1, 'stale opening warm discarded exactly once');
  assert.notEqual(owner._earlyCrucibleWarm, openingWarm, 'stale opening warm not adopted');
});

test('F2 Adventure claim via staged branch keeps a stamped-fresh opening warm', () => {
  const state = adoptionState(kestrelOwned, ordinaryRun);
  const openingWarm = stampedWarmForState(state);
  const { owner } = adoptionHarness(state, { staged: { root: {} }, openingWarm });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(owner._earlyCrucibleWarm, openingWarm, 'fresh opening warm adopted');
});

test('F2 Adventure direct claim discards a stamped-stale opening warm', () => {
  const openingWarm = stampedWarmForState(adoptionState(waspOwned, ordinaryRun));
  const { owner, counts } = adoptionHarness(adoptionState(kestrelOwned, ordinaryRun), { openingWarm });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardAdv, 1, 'stale opening warm discarded on direct claim');
  assert.notEqual(owner._earlyCrucibleWarm, openingWarm);
});

test('F2 Adventure direct claim keeps a stamp-absent opening warm', () => {
  const openingWarm = { root: {} };
  const { owner, counts } = adoptionHarness(adoptionState(kestrelOwned, ordinaryRun), { openingWarm });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardAdv, 0, 'nothing to compare: stamp-absent warm keeps prior adoption behavior');
  assert.equal(owner._earlyCrucibleWarm, openingWarm);
});

// Mint-vs-live stamp equality through production spec builders (reviewer probe P1/P2/P3):
// the stamp is minted from the owned record at the title and checked against the exemplar
// spec derived from the live player entity after bootstrap.
function mintLiveStates(owned, { legacyWeaponFallback = true } = {}) {
  const player = { ownedShips: [owned], activeShipIndex: 0, researchedNodes: [], researchPoints: 0 };
  const mintState = { entities: new Map(), playerId: null, player, render: { meshes: new Map() } };
  const liveEntity = makeShipEntitySpec(owned.defId, {
    team: 0, factionId: 'faction_free', isPlayer: true, player,
    fittings: owned.fittings || [], appearance: owned.appearance || null,
    livingHull: owned.livingHull || null, legacyWeaponFallback, pos: { x: 0, z: 0 },
  });
  liveEntity.id = 7;
  const checkState = {
    mode: 'loading', run: ordinaryRun, world: { currentSectorId: 'sector_x' },
    render: { meshes: new Map() }, playerId: 7,
    entities: new Map([[7, liveEntity]]), player,
  };
  return { mintStamp: warmPlayerSpecKey(cruciblePlayerShipExemplarSpec(mintState)), checkState };
}

test('F2 P1 production starter record: mint stamp matches live check and is adopted', () => {
  const owned = {
    defId: 'ship_kestrel',
    fittings: fittingsFromDefaultModules('ship_kestrel', NEW_GAME.fittedModules || []),
    appearance: defaultShipAppearance('ship_kestrel'),
    livingHull: defaultLivingHull(0),
  };
  const { mintStamp, checkState } = mintLiveStates(owned);
  assert.ok(mintStamp, 'mint produced a stamp');
  const openingWarm = { root: {}, playerSpecKey: mintStamp };
  const { owner, counts } = adoptionHarness(checkState, { openingWarm });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardAdv, 0);
  assert.equal(owner._earlyCrucibleWarm, openingWarm, 'production mint/live keys match: adopted');
});

test('F2 P3 unfitted starter: padding-only difference normalizes to a match and is adopted', () => {
  // Live fittings arrive padded [null × 7] where the bare owned record has []; trailing-null
  // trimming in warmPlayerSpecKey makes them the same empty fit. Without normalization this
  // test discards (false-stale) — it pins the normalization, not just adoption.
  const owned = {
    defId: 'ship_kestrel', fittings: [],
    appearance: defaultShipAppearance('ship_kestrel'), livingHull: defaultLivingHull(0),
  };
  const { mintStamp, checkState } = mintLiveStates(owned, { legacyWeaponFallback: false });
  const openingWarm = { root: {}, playerSpecKey: mintStamp };
  const { owner, counts } = adoptionHarness(checkState, { openingWarm });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardAdv, 0);
  assert.equal(owner._earlyCrucibleWarm, openingWarm, 'padding-only difference adopted after normalization');
});

test('F2 P2 bare record: legacy weapon backfill still reads stale and is discarded (safe direction)', () => {
  // The live spawn backfills wpn_pulse_laser_s into the empty slot — a real fitted entry, not
  // padding — so trimming/normalization cannot equate it with the bare record's []. Discarding
  // is the safe direction: decodes reuse, the exemplar redoes behind the veil.
  const { mintStamp, checkState } = mintLiveStates({ defId: 'ship_kestrel', fittings: [] });
  const openingWarm = { root: {}, playerSpecKey: mintStamp };
  const { owner, counts } = adoptionHarness(checkState, { openingWarm });
  owner._beginEarlyCrucibleRosterWarm();
  assert.equal(counts.discardAdv, 1, 'backfilled-weapon mismatch discarded');
  assert.notEqual(owner._earlyCrucibleWarm, openingWarm);
});

test('F2 menu Adventure guard discards a stamped-stale held warm and re-begins', () => {
  const menuState = { ...adoptionState(kestrelOwned, ordinaryRun), mode: 'menu', menuContinueSavePresent: false };
  const held = stampedWarmForState(adoptionState(waspOwned, ordinaryRun));
  held.root = new THREE.Group();
  const { owner, counts } = adoptionHarness(menuState, { openingWarm: held });
  owner.scene.add(held.root);
  owner._rosterPrewarmRoots = [held.root];
  owner._beginMenuAdventureOpeningWarm();
  assert.equal(counts.discardAdv, 1, 'stale held warm discarded at the menu guard');
  assert.equal(counts.begins, 1, 'guard re-begins for the current selection');
  assert.notEqual(owner._menuAdventureOpeningWarm, held);
});

test('F2 menu Adventure guard reuses a stamped-fresh held warm', () => {
  const menuState = { ...adoptionState(kestrelOwned, ordinaryRun), mode: 'menu', menuContinueSavePresent: false };
  const held = stampedWarmForState(menuState);
  held.root = new THREE.Group();
  const { owner, counts } = adoptionHarness(menuState, { openingWarm: held });
  owner.scene.add(held.root);
  owner._rosterPrewarmRoots = [held.root];
  owner._beginMenuAdventureOpeningWarm();
  assert.equal(counts.discardAdv, 0);
  assert.equal(counts.begins, 0, 'fresh held warm reused without re-begin');
  assert.equal(owner._menuAdventureOpeningWarm, held);
});

test('F2 menu Crucible guard discards a stamped-stale staged warm and restages', () => {
  const menuState = { ...adoptionState(kestrelOwned, ordinaryRun), mode: 'menu' };
  const staged = stampedWarmForState(adoptionState(waspOwned, ordinaryRun));
  const { owner, counts } = adoptionHarness(menuState, { staged });
  owner._menuSwarmSpec = { sectorId: 'sector_x', seed: 1 };
  owner._beginMenuCrucibleRosterWarm();
  assert.equal(counts.discardEarly, 1, 'stale staged warm discarded at the menu guard');
  assert.equal(counts.stage, 1, 'staging proceeded for the current selection');
});

test('F2 menu Crucible guard reuses a stamped-fresh staged warm', () => {
  const menuState = { ...adoptionState(kestrelOwned, ordinaryRun), mode: 'menu' };
  const staged = stampedWarmForState(menuState);
  const { owner, counts } = adoptionHarness(menuState, { staged });
  owner._beginMenuCrucibleRosterWarm();
  assert.equal(counts.discardEarly, 0);
  assert.equal(counts.stage, 0, 'fresh staged warm reused without restaging');
});

// --- F2 stamp producer pin ---
// Every F2 guard above consumes warm.playerSpecKey, but the stamps there are fabricated.
// The sole producer is the mint inside _beginCrucibleBoundedRosterWarm (the isPlayer find
// over shipSpecs/warm.shipSpecs). If that assignment is deleted, or its profile ternary is
// flipped (opening then reads the empty shipSpecs and finds no player), no warm is ever
// stamped — and absent stamp means never-stale by design, so all five guards go inert while
// the adoption tests above stay green on their fabricated stamps. These two tests drive the
// real begin for each profile and pin warm.playerSpecKey to the production key. The stamp is
// minted synchronously inside begin(), ahead of the paced exemplar builds, so it is asserted
// immediately on return; buildsReady/decodes are then settled like the decodeLabels rig.
function mintRigOwner(state) {
  return Object.assign(Object.create(renderSystem), {
    scene: new THREE.Scene(), renderer: { extensions: { has: () => false } },
    vf: { build: () => null },
    state,
    _rosterPrewarmRoots: [], _rosterPrewarmPending: new Set(), _rosterPrewarmPendingLabels: new WeakMap(),
  });
}
const mintOwnedShips = [{ defId: 'ship_kestrel', fittings: [{ defId: 'gun_x' }] }];

test('F2 mint: crucible profile stamps warm.playerSpecKey from the owned player record', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const state = {
    mode: 'loading', render: { meshes: new Map() }, world: {},
    playerId: null, entities: new Map(),
    player: { ownedShips: mintOwnedShips, activeShipIndex: 0 },
    run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
  };
  const owner = mintRigOwner(state);
  const warm = owner._beginCrucibleBoundedRosterWarm({ profile: 'crucible', yieldToMain: async () => {} });
  assert.ok(warm);
  assert.equal(typeof productionWarmPlayerSpecKey, 'function',
    'production warmPlayerSpecKey is exported (absent at HEAD: no stamp producer existed)');
  assert.equal(warm.playerSpecKey, productionWarmPlayerSpecKey(cruciblePlayerShipExemplarSpec(state)),
    'crucible begin stamps the player exemplar equipment signature');
  await Promise.allSettled([warm.buildsReady, ...warm.decodes]);
});

test('F2 mint: opening profile stamps warm.playerSpecKey from the owned player record', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  const state = {
    mode: 'menu', render: { meshes: new Map() }, world: {},
    playerId: null, entities: new Map(),
    player: { ownedShips: mintOwnedShips, activeShipIndex: 0 },
    run: null,
  };
  const owner = mintRigOwner(state);
  const warm = owner._beginCrucibleBoundedRosterWarm({ profile: 'opening', yieldToMain: async () => {} });
  assert.ok(warm);
  assert.equal(typeof productionWarmPlayerSpecKey, 'function',
    'production warmPlayerSpecKey is exported (absent at HEAD: no stamp producer existed)');
  assert.equal(warm.playerSpecKey, productionWarmPlayerSpecKey(cruciblePlayerShipExemplarSpec(state)),
    'opening begin stamps the player exemplar equipment signature');
  await Promise.allSettled([warm.buildsReady, ...warm.decodes]);
});

// --- runway poll device-scope check ---
// The decode-runway poll must not treat a ledger entry minted for a dead device as covered:
// a context restore bumps only contextRestoreSeq (same renderer/generation identities), and
// nothing clears the packaged ledger on restore, so a raw Map.has(fkey) stays true forever
// and pre-existing approaching entities would never re-post their decode. The poll asks
// hasSharedWarmRequest (full scope stamp); this test pins both the semantics and the call site.
test('runway poll scope check: settled entry under a dead device scope is not covered', async () => {
  const { sharedWarmRequest, hasSharedWarmRequest } = await import('../src/render/load/warmShared.js');
  assert.equal(typeof sharedWarmRequest, 'function', 'warm ledger exported (absent at HEAD)');
  assert.equal(typeof hasSharedWarmRequest, 'function', 'scope-check helper exported (absent at HEAD)');
  const owner = {
    renderer: {}, _rendererGeneration: 3,
    state: { contextRestoreSeq: 0, world: { currentSectorId: 'sector_x' } },
  };
  const sectorId = 'sector_x';
  const fkey = 'place::places/x.glb';
  await sharedWarmRequest(owner, '_decodeRunwayPackagedFiles', fkey, async () => ({ record: true }), { sectorId });
  assert.equal(hasSharedWarmRequest(owner, '_decodeRunwayPackagedFiles', fkey, { sectorId }), true,
    'matching scope: settled entry covers the file');
  assert.equal(hasSharedWarmRequest(owner, '_decodeRunwayPackagedFiles', fkey, { sectorId: 'sector_y' }), false,
    'different sector: not covered');
  owner.state.contextRestoreSeq = 1; // WebGL context restore: identities/generation unchanged
  assert.equal(owner._decodeRunwayPackagedFiles.has(fkey), true,
    'raw Map.has still true under the bumped seq — the pre-fix poll read (the defect)');
  assert.equal(hasSharedWarmRequest(owner, '_decodeRunwayPackagedFiles', fkey, { sectorId }), false,
    'dead-device entry not covered after context restore: poll must re-post');
  // Call-site pin: without this, reverting the poll to the raw Map read passes every
  // semantic assertion above while the defect returns.
  assert.match(RENDERER_SOURCE, /hasSharedWarmRequest\(owner, '_decodeRunwayPackagedFiles', fkey/,
    'runway poll asks the scope check');
  assert.doesNotMatch(RENDERER_SOURCE, /inFlight\.has\(fkey\)/,
    'runway poll no longer reads the raw ledger Map');
});

// --- LD05 embark roster joins the ship warm owner ---
// _warmSectorRecipeStubs warms embark ship stubs through warmSaveEnvelopeEntityDecode
// (ledgered by exact plan signature) and then the scripted onboarding roster. A roster
// row resolving to the same hull key as an embark stub must join that stub's shared
// preload instead of posting a second direct preloadAuthoredAssetsForEntity past the
// ledger. The roster stub shape (type 'ship', alive, not player) is the shape the
// helper's ship branch runs warmShipPreloadRequest + warmKillHulkDecode on, so one
// helper call per resulting roster stub preserves hulk/fragment warming verbatim.
test('LD05 roster entry sharing an embark stub plan joins one shared preload, distinct faction files stay distinct, and failure retries', async (t) => {
  const fetches = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = typeof input === 'string' ? input : (input?.url || input?.href || String(input));
    fetches.push(url);
    throw new Error('fixture does not decode GLBs');
  });
  if (typeof globalThis.ProgressEvent !== 'function') {
    globalThis.ProgressEvent = class ProgressEvent {
      constructor(type, init = {}) { this.type = type; Object.assign(this, init); }
    };
  }
  const sectorId = 'sector_helios_prime';
  const releaseUrlFor = (file) => `assets/ships/release/parts/${file}`;
  const relFile = (file) => String(file || '').replace(/\\/g, '/').split(/[?#]/, 1)[0].replace(/^.*\/parts\//, '');
  // Loader fetches for a plan's files: the pilot metadata/source URLs the real loader
  // fetches for those release parts, so decoder-runtime fetches stay out of the count.
  function signatureCount(files, urls) {
    const sigs = new Set();
    for (const file of files) {
      const rel = relFile(file);
      if (!rel) continue;
      const url = releaseUrlFor(rel);
      sigs.add(url);
      const pilot = lookupAsset(url);
      if (pilot && pilot.metadataUrl) sigs.add(pilot.metadataUrl);
      if (pilot && pilot.sourceUrl) sigs.add(pilot.sourceUrl);
    }
    return urls.filter((u) => [...sigs].some((s) => u === s || u.includes(s))).length;
  }
  function expectedLedgerKey(plan) {
    return Object.entries(plan).flatMap(([slot, files]) =>
      files.map((file) => authoredPartCacheKey(releaseUrlFor(file), slot))).sort().join('|');
  }
  // Seed the canonical library through the injected-loader seam (as
  // authored-preload-scope does) so the live warm preload reaches the entity plan
  // instead of dying on the bootstrap await.
  async function seededOwner() {
    const renderer = { capabilities: { isWebGL2: false }, extensions: { has: () => false } };
    await preloadAuthoredPartLibrary(renderer, {
      releaseMode: true,
      loadAuthoredPart: async (url) => ({ url, assetId: 'fixture' }),
    });
    const owner = Object.create(renderSystem);
    Object.assign(owner, {
      renderer,
      state: { mode: 'menu', contextRestoreSeq: 0, world: { currentSectorId: sectorId } },
    });
    return { owner, renderer };
  }
  async function settle(owner) {
    let stable = 0;
    let last = fetches.length;
    for (let i = 0; i < 200 && stable < 5; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      const pending = [
        ...(owner._warmShipPreloadLedger?.values() || []),
        ...(owner._decodeRunwayHulkFiles?.values() || []),
      ].map((entry) => entry.promise).filter(Boolean);
      if (pending.length) await Promise.allSettled(pending);
      if (fetches.length === last) stable += 1;
      else { stable = 0; last = fetches.length; }
    }
  }
  function ledgerSnapshot(owner) {
    return {
      shipKeys: [...(owner._warmShipPreloadLedger?.keys() || [])],
      shipPromises: [...(owner._warmShipPreloadLedger?.values() || [])].map((entry) => entry.promise),
      hulkKeys: [...(owner._decodeRunwayHulkFiles?.keys() || [])],
    };
  }

  const rows = scriptedOnboardingRosterRows();
  const row = rows.find((r) => r.archetype === 'reaver_pirate') || rows[0];
  assert.ok(row, 'real scripted onboarding roster row');
  const rosterKey = enemyHullDecodeKey(row.archetype, row.factionId || null, row.trafficRole || null);
  assert.ok(rosterKey, 'roster row resolves a hull decode key');
  const shipStub = makeWaveHullDecodeStub(rosterKey);
  assert.ok(shipStub && shipStub.type === 'ship' && shipStub.alive === true && shipStub.isPlayer !== true,
    'roster stub shape reaches the helper ship branch (warmShipPreloadRequest + warmKillHulkDecode)');
  const plan = authoredPreloadPlanForEntity(shipStub);
  const planFiles = Object.values(plan).flat();
  assert.ok(planFiles.length > 0, 'shared plan is non-empty so the ledgered warm owns it');
  const hulkFile = (wholeShipVisualForEntity(shipStub, { requiredWholeShip: true }) || {}).file;
  assert.ok(hulkFile, 'roster stub resolves its kill hulk file');
  const warmFiles = [...planFiles, hulkFile];
  const hulkKeyed = (snap) => snap.hulkKeys.includes(relFile(hulkFile)) || snap.hulkKeys.includes(hulkFile);

  // Control: the embark stub alone (no roster) — one ledgered preload + hulk request.
  const control = await seededOwner();
  const controlStart = fetches.length;
  control.owner._warmSectorRecipeStubs([], [shipStub], [], sectorId);
  const controlSnap = ledgerSnapshot(control.owner);
  await settle(control.owner);
  const controlFetches = signatureCount(warmFiles, fetches.slice(controlStart));
  assert.deepEqual(controlSnap.shipKeys, [expectedLedgerKey(plan)],
    'control: one shared warm request for the exact plan');
  assert.ok(hulkKeyed(controlSnap), 'control: hulk request posted for the stub');
  assert.ok(controlFetches > 0, 'control ship-only warm reached the loader');
  invalidatePartsLibraryCaches(control.renderer);

  // Ship stub + scripted roster row resolving the same key: one shared request, and
  // loader fetches identical to the ship-only control (no second direct preload).
  const both = await seededOwner();
  const bothStart = fetches.length;
  both.owner._warmSectorRecipeStubs([], [shipStub], [row], sectorId);
  const bothSnap = ledgerSnapshot(both.owner);
  await settle(both.owner);
  const bothFetches = signatureCount(warmFiles, fetches.slice(bothStart));
  assert.deepEqual(bothSnap.shipKeys, [expectedLedgerKey(plan)],
    'embark stub and roster entry sharing one exact plan join one shared warm request');
  assert.ok(hulkKeyed(bothSnap), 'shared plan still posts the hulk request');
  assert.equal(bothFetches, controlFetches,
    'roster posts no additional direct preload for the shared plan');
  assert.equal(bothSnap.shipPromises.length, 1, 'one in-flight shared preload backs both entries');
  assert.equal(await bothSnap.shipPromises[0], false,
    'fixture failure settles the shared request as failed (failure path preserved)');
  assert.equal(both.owner._warmShipPreloadLedger?.size || 0, 0,
    'failed shared request leaves the ledger so a later call can retry');
  const retryStart = fetches.length;
  both.owner._warmSectorRecipeStubs([], [shipStub], [row], sectorId);
  await settle(both.owner);
  assert.ok(signatureCount(warmFiles, fetches.slice(retryStart)) > 0,
    'later call retries the failed shared plan through the loader');
  invalidatePartsLibraryCaches(both.renderer);

  // Distinct faction-specific files stay distinct: a faction_free patrol wasp embark
  // stub and a faction_scn patrol wasp roster row resolve different kits and must
  // keep separate shared requests, each reaching the loader.
  const freeStub = {
    id: 'ld05:faction-free-wasp', type: 'ship', alive: true, factionId: 'faction_free',
    data: { defId: 'ship_wasp', trafficRole: 'patrol' },
  };
  const scnRow = { archetype: 'lancer_sniper', factionId: 'faction_scn', trafficRole: 'patrol' };
  const scnKey = enemyHullDecodeKey(scnRow.archetype, scnRow.factionId, scnRow.trafficRole);
  assert.ok(scnKey, 'scn roster row resolves a hull decode key');
  const freePlan = authoredPreloadPlanForEntity(freeStub);
  const scnPlan = authoredPreloadPlanForEntity(makeWaveHullDecodeStub(scnKey));
  assert.notDeepEqual(scnPlan, freePlan,
    'fixture: faction_free and faction_scn wasp kits resolve different files');
  const distinct = await seededOwner();
  const distinctStart = fetches.length;
  distinct.owner._warmSectorRecipeStubs([], [freeStub], [scnRow], sectorId);
  const distinctSnap = ledgerSnapshot(distinct.owner);
  await settle(distinct.owner);
  assert.equal(distinctSnap.shipKeys.length, 2, 'distinct faction files keep distinct shared requests');
  assert.ok(distinctSnap.shipKeys.includes(expectedLedgerKey(freePlan)),
    'free-militia plan has its own shared request');
  assert.ok(distinctSnap.shipKeys.includes(expectedLedgerKey(scnPlan)),
    'scn patrol plan has its own shared request');
  const distinctFetches = fetches.slice(distinctStart);
  assert.ok(signatureCount(Object.values(freePlan).flat(), distinctFetches) > 0,
    'free faction file reached the loader');
  assert.ok(signatureCount(Object.values(scnPlan).flat(), distinctFetches) > 0,
    'scn faction file reached the loader');
  invalidatePartsLibraryCaches(distinct.renderer);
});

function swarmTitleOwner(calls, overrides = {}) {
  return Object.assign(Object.create(renderSystem), {
    scene: new THREE.Scene(),
    state: { mode: 'menu', render: {} },
    renderer: { info: { programs: [1, 2] } },
    _rosterPrewarmRoots: [],
    _earlyCrucibleWarm: null,
    _programCensusNote() {},
    _noteShadowMeshAdded() {},
    _beginCrucibleBoundedRosterWarm() { return { root: new THREE.Group() }; },
    _finishCrucibleBoundedRosterWarm: async () => null,
    _compileMenuOpeningWarm: async (w, opts) => { calls.push(opts); return { units: 3, compiledUnits: 3 }; },
  }, overrides);
}

test('the Swarm title warm finishes its census and compiles the roster through its own compile gate', async () => {
  const calls = [];
  const owner = swarmTitleOwner(calls, {
    _beginCrucibleBoundedRosterWarm() {
      const root = new THREE.Group();
      root.add(new THREE.Group(), new THREE.Group(), new THREE.Group());
      return { root };
    },
  });
  const warm = owner._stageSwarmProgramCache(async () => {}, { menu: true });
  await warm.menuCensusPromise;
  assert.deepEqual(calls.map(({ gate, debugBy }) => ({ gate, debugBy })),
    [{ gate: 'compile', debugBy: 'swarm-opening-menu-warm' }]);
  assert.equal(owner.state.render.titleSwarmWarm.outcome, 'compiled');
  assert.equal(owner.state.render.titleSwarmWarm.compiledUnits, 3);
  assert.equal(owner.state.render.titleSwarmWarm.programsAtStart, 2);
  assert.equal(typeof owner.state.render.titleSwarmWarm.finishedAt, 'number');
});

test('the Swarm title warm compiles nothing once the pilot has left the title', async () => {
  resetTitleDwellRunnerForTests();
  const compiled = [];
  const owner = swarmTitleOwner([], {
    cam: { obj: {} },
    _beginCrucibleBoundedRosterWarm() {
      const root = new THREE.Group();
      root.add(new THREE.Group());
      return { root };
    },
    _finishCrucibleBoundedRosterWarm: async () => { owner.state.mode = 'loading'; return null; },
    _compileMenuOpeningWarm: renderSystem._compileMenuOpeningWarm,
  });
  owner.state.render.compileObjectPipelines = async (unit) => { compiled.push(unit); };
  const warm = owner._stageSwarmProgramCache(async () => {}, { menu: true });
  await warm.menuCensusPromise;
  assert.equal(owner.state.render.titleSwarmWarm.outcome, 'left-title');
  assert.equal(compiled.length, 0);
});

test('the title also builds the shaders a crowd of each hull is drawn with, once', async () => {
  const { createCrowdDraw, crowdProgramLayouts } = await import('../src/render/instanceLayer/bodyArchetypes.js');
  const scene = new THREE.Scene(), warmRoot = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), normalMap: new THREE.Texture() });
  const hulls = [0, 1].map(() => {
    const hull = new THREE.Group();
    hull.userData.kind = 'ship';
    hull.add(new THREE.Mesh(new THREE.BoxGeometry(5, 2, 4), paint));
    warmRoot.add(hull);
    return hull;
  });
  const issued = [];
  const owner = {
    scene, cam: { obj: {} }, _renderGraph: {}, _crowdDraw: createCrowdDraw(scene),
    _compilePostRoute: async (_route, subject) => { subject.traverse(draw => issued.push(draw.material)); },
  };
  const warm = { root: warmRoot };
  for (const hull of hulls) await renderSystem._compileCrowdLayouts.call(owner, warm, hull, () => true);
  assert.equal(issued.length, 2, 'one batched and one instanced shader for the two of them');
  // The launch walks the whole warm root and must land on the very materials the title linked.
  const launch = crowdProgramLayouts([warmRoot], { lease: owner._crowdDraw.surfaceLease });
  assert.deepEqual(new Set(launch.draws.map(draw => draw.material)), new Set(issued));
  launch.dispose();
  owner._crowdDraw.dispose();
});

// Six units from the live exemplar build (the late-combat group, the site fixture, two spawnables,
// two ships), one body per build slice, on the live title lanes and the live dwell runner. Only the packaged bodies, the
// census and the driver link are stood in for.
function liveSwarmTitle(t) {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('fixture does not decode GLBs'); });
  // An earlier test mocks setTimeout under the paced queue; drop its lost wake so a yield resolves.
  idlePacedFrames();
  resetTitleDwellRunnerForTests();
  t.after(resetTitleDwellRunnerForTests);
  let clock = 0;
  const frames = [];
  const runner = getTitleDwellRunner({ requestFrame: (fn) => frames.push(fn), now: () => clock, isHidden: () => false });
  const bodies = [];
  const made = { spawnable: 0, ship: 0 };
  const wanted = { spawnable: 2, ship: 2 };
  const compiles = [];
  const held = { at: 0, release: null };
  const scene = new THREE.Scene();
  const owner = Object.assign(Object.create(renderSystem), {
    scene, cam: { obj: {} },
    renderer: { extensions: { has: () => false }, info: { programs: [] } },
    state: { mode: 'menu', menuContinueSavePresent: false, world: {}, render: {} },
    _rosterPrewarmRoots: [], _rosterPrewarmPending: new Set(), _rosterPrewarmPendingLabels: new WeakMap(),
    _earlyCrucibleWarm: null, _menuSwarmSpec: { sectorId: 'fixture', seed: 1 },
    _programCensusNote() {}, _noteShadowMeshAdded() {},
    _warmTitleSwarmRun() {}, _armMenuSwarmSceneWarm() {}, _beginMenuAdventureOpeningWarm() {},
    _finishCrucibleBoundedRosterWarm: async () => null,
    vf: {
      build(spec) {
        const kind = ['spawnable', 'ship'].find((name) => spec.id.startsWith(`crucible-warm:${name}:`));
        if (!kind || made[kind] >= wanted[kind]) return null;
        made[kind] += 1;
        const until = performance.now() + 9; // longer than a title build slice
        while (performance.now() < until) { /* one unit per slice */ }
        const unit = new THREE.Group();
        unit.name = spec.id;
        if (kind === 'ship') {
          let arrive;
          const body = new Promise((resolve) => { arrive = () => resolve({ status: 'authored' }); });
          unit.userData.requestAuthoredUpgrade = () => body;
          bodies.push({ unit, arrive });
        }
        return unit;
      },
    },
  });
  owner.state.render.compileObjectPipelines = (unit) => {
    compiles.push({ unit, unitsBuilt: owner._earlyCrucibleWarm.root.children.length });
    if (compiles.length !== held.at) return Promise.resolve();
    return new Promise((resolve) => { held.release = resolve; });
  };
  const pump = async (until) => {
    for (let i = 0; i < 600; i++) {
      if (until()) return;
      clock += 16;
      frames.shift()?.();
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.fail('the title warm never got there');
  };
  owner._offerTitleWarmLanes();
  runner.start();
  return { owner, runner, bodies, compiles, held, pump, warm: () => owner._earlyCrucibleWarm };
}

test('the title compiles each unit as it is built and waits for a ship\'s real body', async (t) => {
  const title = liveSwarmTitle(t);
  const { owner, bodies, compiles, pump, warm } = title;
  await pump(() => compiles.length >= 1);
  assert.ok(compiles[0].unitsBuilt < 6, 'the first compile is issued before the last unit is built');
  await pump(() => bodies.length === 2);
  const [first, second] = bodies;
  second.arrive();
  await pump(() => compiles.length >= 5);
  let spare = 20;
  await pump(() => spare-- <= 0);
  assert.equal(compiles.length, 5, 'the ship with a stand-in body is left alone');
  assert.ok(compiles.every(({ unit }) => unit !== first.unit), 'no stand-in is compiled');
  assert.equal(owner.state.render.titleSwarmWarm.outcome, 'running');
  first.arrive();
  await pump(() => owner.state.render.titleSwarmWarm.outcome !== 'running');
  await warm().menuCensusPromise;
  assert.ok(compiles.length === 6 && compiles[5].unit === first.unit, 'the ship is compiled once its body is in');
  assert.equal(new Set(compiles.map(({ unit }) => unit)).size, 6, 'no unit is compiled twice');
  const record = owner.state.render.titleSwarmWarm;
  assert.equal(record.outcome, 'compiled');
  assert.equal(record.units, 6);
  assert.equal(record.compiledUnits, 6);
  assert.equal(typeof record.buildMs, 'number');
  assert.equal(typeof record.compileMs, 'number');
});

for (const linkHeld of [false, true]) {
  test(`a press at three units stops the reader and keeps the build going${linkHeld ? '; an issued link is waited for' : ''}`, async (t) => {
    const title = liveSwarmTitle(t);
    const { owner, runner, compiles, held, pump, warm } = title;
    if (linkHeld) held.at = 3;
    await pump(() => compiles.length >= 3);
    const root = warm().root;
    assert.ok(root.children.length < 6, 'the press comes before the build is done');
    let unitsAtSettle = null;
    const settled = warm().menuCensusPromise.then(() => { unitsAtSettle = root.children.length; });
    // Play: the dwell hands over, then the game leaves the menu.
    runner.abortAndHandOver();
    owner.state.mode = 'loading';
    await warm().buildsReady;
    for (const { arrive } of title.bodies) arrive();
    if (linkHeld) {
      for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
      assert.equal(unitsAtSettle, null, 'the issued link has not ended');
      held.release();
    }
    await settled;
    assert.equal(unitsAtSettle, 6, 'the census promise settles only with the sixth unit on the root');
    assert.equal(compiles.length, 3, 'the reader issues no more after the press');
    const record = owner.state.render.titleSwarmWarm;
    assert.equal(record.outcome, 'partial');
    assert.equal(record.units, 6);
    assert.equal(record.compiledUnits, 3);
  });
}

test('with the dwell lanes down and the player still on the title, the reader finishes one link at a time', async (t) => {
  // A starved dwell hands over while the mode is still the menu (a screen press no longer does).
  const { owner, runner, bodies, compiles, held, warm, pump } = liveSwarmTitle(t);
  await pump(() => compiles.length >= 1);
  runner.abortAndHandOver();
  held.at = compiles.length + 1;
  await warm().buildsReady;
  for (const { arrive } of bodies) arrive();
  const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
  for (let i = 0; i < 50 && compiles.length < held.at; i++) await pause();
  await pause();
  assert.equal(compiles.length, held.at, 'with no dwell pacing it, one link is waited for before the next');
  held.release();
  await warm().menuCensusPromise;
  assert.equal(owner.state.render.titleSwarmWarm.outcome, 'compiled');
  assert.equal(owner.state.render.titleSwarmWarm.compiledUnits, 6);
});

test('coming back to the title does not strand the warm that was waiting on the old lanes', async (t) => {
  const { owner, bodies, compiles, pump } = liveSwarmTitle(t);
  await pump(() => compiles.length >= 2);
  // ui:screenTop 'mainMenu' again, as after Settings.
  owner._offerTitleWarmLanes();
  await pump(() => bodies.length === 2);
  for (const { arrive } of bodies) arrive();
  await pump(() => owner.state.render.titleSwarmWarm.outcome !== 'running');
  assert.equal(owner.state.render.titleSwarmWarm.outcome, 'compiled');
  assert.equal(owner.state.render.titleSwarmWarm.compiledUnits, 6);
});

test('the Adventure title warm still compiles all of its own units', async () => {
  resetTitleDwellRunnerForTests();
  const compiled = [];
  const root = new THREE.Group();
  root.add(new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group());
  const owner = swarmTitleOwner([], {
    cam: { obj: {} },
    _menuAdventureOpeningWarm: null,
    _beginCrucibleBoundedRosterWarm: () => ({ root }),
    _compileMenuOpeningWarm: renderSystem._compileMenuOpeningWarm,
  });
  owner.state.render.compileObjectPipelines = async (unit, options) => { compiled.push([unit, options.debugBy]); };
  owner._beginMenuAdventureOpeningWarm();
  await owner._menuAdventureOpeningWarm.menuCensusPromise;
  assert.equal(compiled.length, 4);
  assert.equal(new Set(compiled.map(([unit]) => unit)).size, 4);
  assert.ok(compiled.every(([, debugBy]) => debugBy === 'adventure-opening-menu-warm'));
});

test('a Launch stage starts no title census', () => {
  const owner = swarmTitleOwner([]);
  const warm = owner._stageSwarmProgramCache(async () => {}, { menu: false });
  assert.equal(warm.menuCensusPromise, undefined);
  assert.equal(owner.state.render.titleSwarmWarm, undefined);
});

test('discarding the Swarm title warm mid-census waits for the census before disposing', async () => {
  let release;
  const root = new THREE.Group();
  const scene = new THREE.Scene();
  scene.add(root);
  const warm = { root, censusActive: true, menuCensusPromise: new Promise(resolve => { release = resolve; }) };
  const owner = Object.assign(Object.create(renderSystem), { scene, _earlyCrucibleWarm: warm, _rosterPrewarmRoots: [root], _warmDisposeQueue: [], _warmDisposeHead: 0, _discardMenuSwarmSceneWarm() {}, _noteShadowMeshRemoved() {} });
  owner._discardEarlyCrucibleWarm();
  assert.equal(root.parent, null);
  assert.equal(owner._warmDisposeQueue.length, 0);
  release();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(owner._warmDisposeQueue.includes(root), true);
});

function topUpOwner() {
  const shipGroup = new THREE.Group();
  shipGroup.userData.requestAuthoredUpgrade = () => Promise.resolve({ status: 'ready' });
  const calls = { finish: 0 };
  const owner = Object.assign(Object.create(renderSystem), {
    scene: new THREE.Scene(),
    renderer: {},
    vf: { build: () => shipGroup },
    state: {
      mode: 'loading', render: {}, entityList: [], world: { currentSectorId: 'sector_helios_prime' },
      player: { ownedShips: [{ defId: 'ship_wasp' }], activeShipIndex: 0 },
    },
    _rosterPrewarmPending: new Set(),
    _rosterPrewarmPendingLabels: new WeakMap(),
    _noteHullWitness() {},
    _finishCrucibleBoundedRosterWarm: async () => { calls.finish += 1; return null; },
  });
  return { owner, calls };
}

function censusedWarm(overrides = {}) {
  const root = new THREE.Group();
  root.userData.warmBuilding = false;
  return Object.assign({
    root, playerSpecDefId: undefined, shipSpecs: [], boundaryKicks: [], pendingAttachments: [],
    launchHullFiles: new Set(), building: false, censusFinished: true, censusActive: false,
    menuCensusPromise: Promise.resolve(null),
  }, overrides);
}

test('a player hull topped up after the title census re-arms the warm and chains a follow-up census Launch joins', async () => {
  // Fresh title: ownedShips is empty when the warm is minted, so the title census runs with
  // no player hull and settles both building latches. Launch resolves ownedShips, adopts the
  // warm (no stamp to stale against) and tops the hull up — before this fix its kick aborted
  // as owner-inactive and the already-resolved menuCensusPromise meant no census ever ran
  // for the player record.
  const { owner, calls } = topUpOwner();
  const warm = censusedWarm();
  const titleCensus = warm.menuCensusPromise;
  owner._topUpEarlyCrucibleWarmPlayerSpec(warm);
  assert.equal(warm.playerSpecDefId, 'ship_wasp', 'the resolved player hull joined the warm');
  assert.equal(warm.building, true, 'building latch re-armed before the player kick runs');
  assert.equal(warm.root.userData.warmBuilding, true, 'root latch re-armed for the late re-kick guard');
  assert.equal(warm.boundaryKicks.length, 1, 'its authored compose was kicked');
  assert.notEqual(warm.menuCensusPromise, titleCensus, 'Launch no longer joins the resolved title census');
  await warm.menuCensusPromise;
  assert.equal(calls.finish, 1, 'the follow-up census ran once for the late player hull');
});

test('a player hull topped up mid title census re-arms after the title census drops the latch', async () => {
  // Launch pressed while the title census is still running: the census drops the building
  // latch on its way out, after the top-up armed it. The follow-up must re-arm, or the core
  // returns at its building guard and the player hull links in flight.
  const { owner } = topUpOwner();
  let finishTitle;
  const warm = censusedWarm({
    building: true, censusFinished: false, censusActive: true,
    menuCensusPromise: new Promise((resolve) => { finishTitle = resolve; }),
  });
  warm.root.userData.warmBuilding = true;
  owner._rosterPrewarmRoots = [warm.root];
  const latchAtFollowUp = [];
  owner._finishCrucibleBoundedRosterWarm = async (w) => { latchAtFollowUp.push(w.building === true && w.root.userData.warmBuilding === true); };
  owner._topUpEarlyCrucibleWarmPlayerSpec(warm);
  warm.building = false;
  warm.root.userData.warmBuilding = false;
  finishTitle(null);
  await warm.menuCensusPromise;
  assert.deepEqual(latchAtFollowUp, [true], 'the follow-up census ran with the latch re-armed');
});

test('a discarded warm is not re-armed by a pending follow-up census', async () => {
  const { owner } = topUpOwner();
  let finishTitle;
  const warm = censusedWarm({
    building: true, censusFinished: false, censusActive: true,
    menuCensusPromise: new Promise((resolve) => { finishTitle = resolve; }),
  });
  owner._rosterPrewarmRoots = [];
  owner._finishCrucibleBoundedRosterWarm = async () => null;
  owner._topUpEarlyCrucibleWarmPlayerSpec(warm);
  warm.building = false;
  finishTitle(null);
  await warm.menuCensusPromise;
  assert.equal(warm.building, false, 'an unlisted (discarded) root keeps its latch down');
});

test('a player hull topped up before any census keeps the ordinary single-census path', async () => {
  const { owner, calls } = topUpOwner();
  const warm = censusedWarm({ building: true, censusFinished: false, menuCensusPromise: undefined });
  warm.root.userData.warmBuilding = true;
  owner._topUpEarlyCrucibleWarmPlayerSpec(warm);
  assert.equal(warm.playerSpecDefId, 'ship_wasp', 'the resolved player hull joined the warm');
  assert.equal(warm.menuCensusPromise, undefined, 'no follow-up census is chained');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(calls.finish, 0, 'the Launch cook still owns the only census');
});

test('a stale settle arm cannot drop the building latch a player top-up re-armed', async () => {
  const owner = Object.create(renderSystem);
  owner.state = { mode: 'menu', render: {} };
  const root = new THREE.Group();
  root.userData.warmBuilding = true;
  const warm = { root, building: true, pendingAttachments: [Promise.resolve(null)] };
  owner._armCrucibleWarmBuildingSettle(warm);
  // The top-up supersedes the pending arm and re-arms both latches for the late player kick.
  warm.settleGeneration = (warm.settleGeneration || 0) + 1;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(warm.building, true, 'superseded arm did not drain the re-armed latch');
  assert.equal(root.userData.warmBuilding, true);
  // The newest arm still settles the warm once its attachments land.
  owner._armCrucibleWarmBuildingSettle(warm);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(warm.building, false, 'the follow-up census arm drains the latch again');
  assert.equal(root.userData.warmBuilding, false);
});

test('the bounded census dedupes holders and brood twins a follow-up census would remount', () => {
  const finish = renderSystem._finishCrucibleBoundedRosterWarmCore.toString();
  assert.match(finish, /censusInstantiatedKeys/, 'already-mounted holders are skipped on a re-peek');
  assert.match(finish, /broodTwinsMounted/, 'pool twins mount once per warm');
});


test('an opening warm holds its producer across yields and stops minting after detachment', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('no fixture GLBs'); });
  let built = 0;
  const owner = Object.assign(Object.create(renderSystem), {
    scene: new THREE.Scene(), renderer: { extensions: { has: () => false } },
    vf: { build() { built++; return new THREE.Group(); } },
    state: { mode: 'loading', render: { meshes: new Map() }, world: {}, entities: new Map(), player: {} },
    _rosterPrewarmRoots: [], _rosterPrewarmPending: new Set(), _rosterPrewarmPendingLabels: new WeakMap(),
  });
  const warm = owner._beginCrucibleBoundedRosterWarm({ profile: 'opening', yieldToMain: async () => {} });
  assert.ok(warm.pendingAttachments.includes(warm.buildsReady));
  const before = built;
  warm.root.removeFromParent();
  assert.equal(await warm.buildsReady, false);
  assert.equal(built, before);
});
