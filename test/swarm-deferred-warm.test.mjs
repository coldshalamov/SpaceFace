import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { SWARM_FEEL_PROFILE } from '../src/data/swarmFeelProfile.js';

// One manifest supplies all launch hulls. Wave eligibility still scopes the
// between-round additions and confirms which entries can spawn together.

const { swarmEligibleEnemyIds, SWARM_ROSTER, SWARM_BOSS_ROTATION, bossPackagesFor } = await import('../src/data/swarmMode.js');
const { swarmRunEnemyIds, swarmOpeningFamilies } = await import('../src/render/contentManifest.js');
const {
  swarmRosterShipExemplarSpecs,
  resolveComposedShipRecipe,
  rosterPoolWitnessFilePalettes,
  poolWitnessPalettesForState,
  wholeShipVisualForEntity,
  spawnableShipArchetypePrewarmUrls,
} = await import('../src/render/partsLibrary.js');

const RENDERER_SOURCE = readFileSync(
  new URL('../src/render/renderer.js', import.meta.url), 'utf8',
);
const DRAFT_SOURCE = readFileSync(
  new URL('../src/ui/screens/crucibleDraft.js', import.meta.url), 'utf8',
);
const PARTS_SOURCE = readFileSync(
  new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8',
);
const { openingWarmShipSpecsForState } = await import('../src/render/load/warmShared.js');
const { render, launchPackageKeys, warmHullFilesForSpecs, withFoundryStowawayReserve } = await import('../src/render/renderer.js');
const { WHOLE_SHIP_LOD_RUNTIME_DEMOTION } = await import('../src/render/wholeShipLodPolicy.js');
const { representativeCombatRecipeForEntity } = await import('../src/runtime/representativeCombatActors.js');
const { planOrdinarySwarmRound } = await import('../src/runtime/survivalRoundPlan.js');
const { planFoundryVisualReserve } = await import('./helpers/foundryStockForecast.mjs');

const ALL_ROSTER_IDS = [
  ...new Set([
    ...SWARM_ROSTER.map((entry) => entry.enemyId),
    // bossPackagesFor, not boss.packages: capital champion rows carry a bare enemyId —
    // reading the field directly would drop their hulls out of the unscoped coverage check.
    ...SWARM_BOSS_ROTATION.flatMap((boss) => bossPackagesFor(boss).map((pkg) => pkg.enemyId)),
  ]),
];

test('Foundry prepares the next cast and its champion once, two rounds ahead', () => {
  const run = { ruleset: 'swarm', seed: 73311, arenaId: 'helios_core', modifiers: [], telemetry: {} };
  const opening = swarmOpeningFamilies(1, run.arenaId);
  assert.deepEqual([...opening].sort(), ['corsair_raider', 'detonator_dart', 'reaver_pirate', 'wasp_swarmer']);
  const prepared = [];
  const host = {
    state: { run }, _swarmWarmCoveredEnemyIds: opening, _rosterPrewarmIds: new Set(),
    // The production hull-carrier window. With no crowd draw it has nothing to reserve.
    _prepareHullRoster: render._prepareHullRoster,
    _trackRosterPrewarm: render._trackRosterPrewarm,
    _admitSurvivalRosterPrewarm({ specs }, { scope }) {
      assert.equal(scope, 'wave');
      for (const spec of specs) {
        prepared.push(spec.data.lootTableId);
        this._rosterPrewarmIds.add(spec.id);
      }
    },
  };
  const advance = wave => render._advanceFoundryRoster.call(host, {
    wave, plan: planOrdinarySwarmRound(run, wave),
  });
  advance(1);
  assert.deepEqual(prepared, []);
  advance(2);
  advance(2);
  assert.deepEqual(prepared, ['bruiser_brawler', 'load_tug']);
  advance(3);
  assert.ok(prepared.includes('dreadnought_boss'));
  advance(4);
  assert.ok(!prepared.includes('lancer_sniper'), 'no Lancer is built for rounds that have none');
  advance(5);
  assert.ok(prepared.includes('lancer_sniper'), 'the Lancer is ready two rounds before round 7');
  for (let wave = 6; wave <= 30; ++wave) {
    advance(wave);
    for (const id of swarmEligibleEnemyIds(wave + 2)) {
      assert.ok(opening.has(id) || prepared.includes(id), 'missing ' + id + ' at wave ' + wave);
    }
  }
  assert.equal(prepared.length, new Set(prepared).size);
  prepared.length = 0;
  host._rosterPrewarmIds.clear();
  run.telemetry.circuit = { stage: 1 };
  advance(2);
  assert.deepEqual(prepared, []);
});

test('wave 1 fields only the wasp', () => {
  assert.deepEqual([...swarmEligibleEnemyIds(1)].sort(), ['wasp_swarmer']);
});

test('eligibility is cumulative and boss packages join on their wave', () => {
  assert.deepEqual([...swarmEligibleEnemyIds(2)].sort(), ['corsair_raider', 'wasp_swarmer']);
  // C01-01: the first champion is the wave-5 Iron Maw; wave 10 is the Corsair Wing's round.
  const wave5 = swarmEligibleEnemyIds(5);
  assert.ok(wave5.has('dreadnought_boss'), 'the first champion wave fields the dreadnought');
  const wave10 = swarmEligibleEnemyIds(10);
  assert.ok(wave10.has('corsair_raider'), 'the corsair unlocks on its own wave too');
  assert.equal(wave10.has('dreadnought_boss'), false, "the Maw does not ride the Wing's round");
  // Regular enemies persist across boss rotations.
  for (const id of swarmEligibleEnemyIds(9)) assert.ok(wave10.has(id), `${id} stays covered`);
});

test('the exemplar set covers the whole run (content manifest); a scope is still honoured', () => {
  const scoped = swarmRosterShipExemplarSpecs('test:ship:', { enemyIds: swarmEligibleEnemyIds(1) });
  assert.deepEqual(scoped.map((spec) => spec.data.lootTableId), ['wasp_swarmer']);
  const all = swarmRosterShipExemplarSpecs('test:ship:');
  assert.equal(all.length, swarmRunEnemyIds().length, 'unscoped covers every archetype the run can field');
  for (const id of ALL_ROSTER_IDS) assert.ok(all.some((spec) => spec.data.lootTableId === id), `${id} is covered`);
  // A scoped request can ask for just the new bodies.
  const fresh = new Set([...swarmEligibleEnemyIds(4)]
    .filter((id) => !swarmEligibleEnemyIds(3).has(id)));
  assert.deepEqual([...fresh].sort(), ['bruiser_brawler', 'load_tug']);
  const deferred = swarmRosterShipExemplarSpecs('test:ship:', { enemyIds: fresh });
  assert.deepEqual(new Set(deferred.map((spec) => spec.data.lootTableId)), fresh);
});

test('a live Wasp resolves the same authored records and template key after firing', () => {
  const enemyId = 'wasp_swarmer';
  const [prepared] = swarmRosterShipExemplarSpecs('test:ship:', { enemyIds: new Set([enemyId]) });
  const live = applySwarmFeelSpec(makeEnemySpawnSpec(enemyId, 1, { x: 400, z: -180 }), enemyId, SWARM_FEEL_PROFILE);
  live.id = 123;
  assert.equal(prepared.radius, live.radius);
  assert.deepEqual(prepared.data.fittings, live.data.fittings);
  assert.ok(prepared.data.weapons.length);
  const options = { releaseMode: true, requiredWholeShip: true };
  const visual = wholeShipVisualForEntity(prepared, options);
  const hull = { url: `assets/ships/release/parts/${visual.file}`, assetId: visual.assetId };
  const library = new Map([['hull', [hull]]]);
  const resolve = (entity) => resolveComposedShipRecipe(entity, library, options);
  const warm = resolve(prepared);
  assert.equal(warm.selected.get('hull'), hull);
  const weapon = live.data.weapons[0];
  weapon.cooldown = 0.2;
  weapon.dmg = 8;
  weapon.rof = 3.6;
  assert.equal(resolve(live).templateKey, warm.templateKey);
  live.data.swarmCharacter.scale *= 1.2;
  assert.notEqual(resolve(live).templateKey, warm.templateKey);
  live.data.swarmCharacter.scale = prepared.data.swarmCharacter.scale;
  weapon.facing = 'turret';
  assert.notEqual(resolve(live).templateKey, warm.templateKey);
});


test('a champion and a freight stowaway keep stock visual recipes', () => {
  const enemyId = 'wasp_swarmer';
  const champion = applySwarmFeelSpec(makeEnemySpawnSpec(enemyId, 1, { x: 0, z: 0 }), enemyId, SWARM_FEEL_PROFILE);
  champion.id = 610;
  champion.occupantGeneration = 1;
  champion.data.runCohort = 'survival';
  champion.data.boss = { kind: 'swarm', wave: 0 };
  assert.equal(representativeCombatRecipeForEntity(champion)?.data?.lootTableId, enemyId,
    'a Swarm champion keeps its roster hulls stock visual identity');

  const stowaway = {
    id: 611, occupantGeneration: 1, type: 'ship', alive: true, team: 2, radius: 6,
    data: { defId: 'ship_wasp', pl61Stowaway: true, ridingContainerId: null, nonHostile: false },
  };
  assert.equal(representativeCombatRecipeForEntity(stowaway)?.data?.lootTableId, enemyId,
    'a waking freight stowaway uses the Wasp stock hull instead of a cold direct build');
});

test('palette witness pairs cover the whole run, not one wave', () => {
  const all = rosterPoolWitnessFilePalettes([]);
  assert.ok(all.size > 0, 'the run maps its hull files');
  const waveOne = swarmRosterShipExemplarSpecs('test:ship:', { enemyIds: swarmEligibleEnemyIds(1) });
  assert.ok(swarmRosterShipExemplarSpecs('test:ship:').length > waveOne.length,
    'the witness roster is larger than wave 1 alone');
});

test('a closed course warms the actual liveries for each hull including shared LOD siblings', () => {
  const specs = swarmRosterShipExemplarSpecs();
  const roster = rosterPoolWitnessFilePalettes(specs, []);
  const palettesFor = poolWitnessPalettesForState({}, specs, true);
  const traffic = poolWitnessPalettesForState({}, specs);
  let omitted = 0;
  for (const [file, palettes] of roster) {
    assert.deepEqual(palettesFor(file), [...palettes.values()], file);
    omitted += traffic(file).length - palettes.size;
  }
  assert.ok(omitted > 0, 'unrelated civilian paint is kept off the course');
  assert.ok(palettesFor('unknown').length, 'unscoped equipment retains a safe palette set');
});

test('a swarm launch decodes the run hulls and never the freight catalog', () => {
  // The eligibility ladder scopes the exemplar cohort, but the explicit decode list and
  // finish()'s instantiate sweep rode the whole spawnableShipArchetypePrewarmUrls() catalog —
  // ~84 records / ~3000 palette subjects on the witness ledger, the dominant launch cost.
  // The manifest includes late waves but excludes unrelated local traffic.
  const courseSpecs = swarmRosterShipExemplarSpecs('test:ship:');
  const courseFiles = new Set();
  for (const spec of courseSpecs) {
    const visual = wholeShipVisualForEntity(spec);
    if (!visual || !visual.file) continue;
    courseFiles.add(visual.file);
    for (const lod of Object.values(visual.lodFamily || {})) courseFiles.add(lod);
  }
  assert.ok(courseFiles.has('wholeships/ashline_dart.glb'), 'the wave-1 wasp hull resolves');
  const catalog = spawnableShipArchetypePrewarmUrls();
  assert.ok(courseFiles.size < catalog.length, 'the run set is a strict subset of the catalog');
  for (const trafficFile of ['wholeships/ore_barge.glb', 'wholeships/massline_express_liner_v1.glb']) {
    if (catalog.includes(trafficFile)) {
      assert.ok(!courseFiles.has(trafficFile), `${trafficFile} is freight the arena never fields`);
    }
  }

  const beginBlock = render._beginCrucibleBoundedRosterWarm.toString();
  assert.match(beginBlock, /warmHullFilesForSpecs\(shipSpecs\)/,
    'the scoped file set resolves through the same selection path a live spawn uses');
  assert.match(beginBlock, /warm\.launchHullFiles = launchHullFiles/,
    'finish() needs the same set to bound its instantiate sweep');
  assert.match(beginBlock,
    /\.\.\.\(launchHullFiles \? \[\.\.\.launchHullFiles\] : spawnableShipArchetypePrewarmUrls\(\)\)/,
    'the explicit decode list takes the scoped set, not the whole catalog');
  // The ordinary opening has its own live/startup/embark keep set; scored/boss_circuit survival
  // still falls back to the full roster because it has no eligibility ladder.
  assert.match(beginBlock, /profile === 'crucible' && swarmScoped === true/);
  assert.match(beginBlock, /openingWarmShipSpecsForState\(state\)/,
    'ordinary opening derives hull files from the real first-flight/startup cast');
  assert.match(beginBlock, /profile === 'opening'\s*\n\s*\? openingHullFiles/,
    'ordinary opening keeps its explicit set even when Crucible scoping is absent');
  assert.match(openingWarmShipSpecsForState.toString(), /collectFirstFlightCookEntities\(state\)/,
    'the opening keep set follows the live first-flight cook');
  assert.match(openingWarmShipSpecsForState.toString(), /scriptedOnboardingRosterRows\(\)/,
    'the opening keep set retains the embark-prefetched onboarding bodies');

});

test('launch admission is scoped to warm and live packages, ordered by nearest actor', () => {
  const a = 'places/restored-cargo.glb';
  const b = 'places/rival-salvage.glb';
  const prop = (id, file, x) => ({ id, alive: true, type: 'pickup', pos: { x, z: 0 },
    data: { packagedPropFile: file, packagedPropSlot: 'place' } });
  const entityList = [prop(1, a, 110), prop(2, b, 50), prop(3, a, 4)];
  const state = { playerId: 0, entities: new Map([[0, { pos: { x: 0, z: 0 } }]]), entityList };
  const warm = { profile: 'crucible', requestKeys: new Set(['stock::place']),
    launchHullFiles: new Set(['late-swap.glb']) };
  const keys = [...launchPackageKeys(warm, state)];
  const hits = file => keys.filter(key => key.endsWith(file + '::place'));
  assert.equal(hits(a).length, 1);
  assert.equal(hits(b).length, 1);
  assert.ok(keys.indexOf(hits(a)[0]) < keys.indexOf(hits(b)[0]));
  assert.ok(keys.some(key => key.endsWith('/late-swap.glb::hull')));
  assert.equal(keys.at(-1), 'stock::place');
  const next = launchPackageKeys(warm, { ...state, entityList: [] });
  assert.ok(!next.has(hits(a)[0]), 'another run never inherits this room from renderer history');
});

test('scoped swarm hull selection is exact: selected primary and the policy-reachable LOD fallback', () => {
  const waveOne = swarmRosterShipExemplarSpecs('test:ship:', {
    enemyIds: swarmEligibleEnemyIds(1),
  });
  const files = [...warmHullFilesForSpecs(waveOne.concat({
    id: 'scoped:player', type: 'ship', team: 0, isPlayer: true, alive: true,
    data: { defId: 'ship_mule' },
  }))].sort();
  const expected = [
    'wholeships/ashline_dart.glb',
    'wholeships/mule_production_v1.glb',
    'wholeships/mule_production_v1_lod2.glb',
  ];
  assert.deepEqual(files, expected.sort(),
    'the scoped warm retains the complete in-file Dart body and the partial player stand-in family; complete packages warm no sibling tiers');
  assert.equal(files.some((file) => file.startsWith('wholeships/ashline_dart_lod')), false,
    'complete in-file Dart never warms redundant external LOD siblings');
});

test('the draft screens hold no render promise: Launch emits straight into the ordinary load', () => {
  for (const name of ['waitForCrucibleLaunchWarm', 'launchAfterFieldWarm', 'prepareFoundryNextWave', 'swarmDeferredWarm', 'Promise.allSettled', '_warmHold']) {
    assert.equal(DRAFT_SOURCE.includes(name), false, `crucibleDraft.js must not contain ${name}: screens never wait on render`);
  }
});

test('a freight-bearing round reserves two provably touched stowaway Wasp bodies before opening', () => {
  const wavePlan = planOrdinarySwarmRound({
    ruleset: 'swarm', seed: 73311, arenaId: 'helios_core', modifiers: [], telemetry: {},
  }, 6);
  const planned = planFoundryVisualReserve(wavePlan, {
    arenaId: 'helios_core', seed: 73311, carried: [], carriedSharesWaveBudget: true, oneFamilyRootBudget: 64,
  });
  const rows = withFoundryStowawayReserve(planned.rows);
  const wasp = rows.find((row) => row.enemyId === 'wasp_swarmer');
  const base = planned.rows.find((row) => row.enemyId === 'wasp_swarmer');
  assert.equal(rows[0], wasp, 'the round reserve stages the shared Wasp family first');
  assert.equal(wasp.warmCount, base.warmCount + 2, 'the round plan carries both stowaway bodies');
  assert.equal(wasp.stowawayCount, 2, 'those two seats stay reserved for the riders');
  assert.match(PARTS_SOURCE, /publishPreparedAuthoredBoundary\(boundary\)[\s\S]*?await receipt\.touch/,
    'a stock body enters the reserve only after its attached programs have been touched');
});

test('freight stowaway seats lead the same Wasp flight-stock reserve', () => {
  const wasp = { enemyId: 'wasp_swarmer', key: 10, capacity: 5, warmCount: 4 };
  const bastion = { enemyId: 'bastion_cutter', key: 11, capacity: 7, warmCount: 6 };
  const rows = withFoundryStowawayReserve([bastion, wasp]);
  assert.equal(rows[0].enemyId, 'wasp_swarmer',
    'the Wasp family stages first so stowaway seats are prepared before the round opens');
  assert.equal(rows[0].capacity, 7);
  assert.equal(rows[0].warmCount, 6);
  assert.equal(rows[0].stowawayCount, 2,
    "PL-61's two riders are extra seats in the ordinary Wasp family, not a parallel system");
  assert.equal(rows[1], bastion, 'other families keep their existing rows and order');
  assert.match(PARTS_SOURCE, /available\.length > reservedForStowaways/,
    'ordinary Wasps cannot consume the two earmarked stowaway seats before the riders appear');
  assert.match(RENDERER_SOURCE, /entityRidesConcealed\(actor, this\.state\)/,
    'a hidden direct bridge still hands the slot to prepared stock while the rider is concealed');
});
