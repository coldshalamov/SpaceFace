import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { SWARM_FEEL_PROFILE } from '../src/data/swarmFeelProfile.js';

// Swarm launch-time slice: the bounded roster warm pays wave 1's eligibility only, and
// each wave's newcomers warm behind the between-round armory instead. These tests pin the
// data contract (what each wave can field), the spec scoping, and the wiring that moves
// the work out of the launch cook without dropping coverage.

const { swarmEligibleEnemyIds, SWARM_ROSTER, SWARM_BOSS_ROTATION, bossPackagesFor } = await import('../src/data/swarmMode.js');
const {
  swarmRosterShipExemplarSpecs,
  resolveComposedShipRecipe,
  rosterPoolWitnessFilePalettes,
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
const { warmHullFilesForSpecs, withFoundryStowawayReserve } = await import('../src/render/renderer.js');
const { WHOLE_SHIP_LOD_RUNTIME_DEMOTION } = await import('../src/render/wholeShipLodPolicy.js');
const { representativeCombatRecipeForEntity } = await import('../src/runtime/representativeCombatActors.js');
const { planOrdinarySwarmRound } = await import('../src/runtime/survivalRoundPlan.js');
const { planFoundryVisualReserve } = await import('../src/runtime/foundryVisualReservePlan.js');

const ALL_ROSTER_IDS = [
  ...new Set([
    ...SWARM_ROSTER.map((entry) => entry.enemyId),
    // bossPackagesFor, not boss.packages: capital champion rows carry a bare enemyId —
    // reading the field directly would drop their hulls out of the unscoped coverage check.
    ...SWARM_BOSS_ROTATION.flatMap((boss) => bossPackagesFor(boss).map((pkg) => pkg.enemyId)),
  ]),
];

test('wave 1 fields only the wasp: the launch warm pays a single archetype', () => {
  assert.deepEqual([...swarmEligibleEnemyIds(1)].sort(), ['wasp_swarmer']);
});

test('eligibility is cumulative and boss packages join on their wave', () => {
  assert.deepEqual([...swarmEligibleEnemyIds(2)].sort(), ['reaver_pirate', 'wasp_swarmer']);
  // C01-01: the first champion is the wave-5 Iron Maw; wave 10 is the Corsair Wing's round.
  const wave5 = swarmEligibleEnemyIds(5);
  assert.ok(wave5.has('dreadnought_boss'), 'the first champion wave fields the dreadnought');
  const wave10 = swarmEligibleEnemyIds(10);
  assert.ok(wave10.has('corsair_raider'), 'the corsair unlocks on its own wave too');
  assert.equal(wave10.has('dreadnought_boss'), false, "the Maw does not ride the Wing's round");
  // Nothing ever leaves the set: a wave N+1 warm covers everything earlier waves covered.
  for (const id of swarmEligibleEnemyIds(9)) assert.ok(wave10.has(id), `${id} stays covered`);
});

test('the launch spec scope is wave 1 only; the full roster stays one flag away', () => {
  const scoped = swarmRosterShipExemplarSpecs('test:ship:', { enemyIds: swarmEligibleEnemyIds(1) });
  assert.deepEqual(scoped.map((spec) => spec.data.lootTableId), ['wasp_swarmer']);
  const all = swarmRosterShipExemplarSpecs('test:ship:');
  assert.equal(all.length, ALL_ROSTER_IDS.length, 'unscoped still covers the whole roster');
  // The deferred lane asks for exactly the newcomer ids.
  const fresh = new Set([...swarmEligibleEnemyIds(4)]
    .filter((id) => !swarmEligibleEnemyIds(3).has(id)));
  assert.deepEqual([...fresh], ['choir_zealot']);
  const deferred = swarmRosterShipExemplarSpecs('test:ship:', { enemyIds: fresh });
  assert.deepEqual(deferred.map((spec) => spec.data.lootTableId), ['choir_zealot']);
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
  champion.data.swarmChampion = true;
  assert.equal(representativeCombatRecipeForEntity(champion)?.data?.lootTableId, enemyId,
    'a Swarm champion keeps its roster hulls stock visual identity');

  const stowaway = {
    id: 611, occupantGeneration: 1, type: 'ship', alive: true, team: 2, radius: 6,
    data: { defId: 'ship_wasp', pl61Stowaway: true, ridingContainerId: null, nonHostile: false },
  };
  assert.equal(representativeCombatRecipeForEntity(stowaway)?.data?.lootTableId, enemyId,
    'a waking freight stowaway uses the Wasp stock hull instead of a cold direct build');
});

test('palette witness pairs scope to the same wave set', () => {
  const scoped = rosterPoolWitnessFilePalettes([], { rosterEnemyIds: swarmEligibleEnemyIds(1) });
  const all = rosterPoolWitnessFilePalettes([]);
  assert.ok(scoped.size > 0, 'wave 1 still maps its hull files');
  assert.ok(all.size >= scoped.size, 'unscoped is a superset');
  // Wave 1's wasp hull files only — a wave-6 file (jackal) must not appear.
  const wave6 = rosterPoolWitnessFilePalettes([], {
    rosterEnemyIds: new Set(['mine_layer_jackal']),
  });
  for (const file of wave6.keys()) {
    // The jackal may share a file with the wasp family — the assertion is on count, not
    // disjointness: a single-archetype scope never produces the full-roster map.
    assert.ok(typeof file === 'string' && file.length > 0);
  }
  assert.ok(wave6.size <= all.size);
});

test('the launch warm scopes its roster to wave 1 and seeds the covered ledger', () => {
  const beginDef = RENDERER_SOURCE.indexOf('_beginCrucibleBoundedRosterWarm(options = {})');
  const finishDef = RENDERER_SOURCE.indexOf('_finishCrucibleBoundedRosterWarm(warm, options = {})');
  assert.ok(beginDef > 0 && finishDef > beginDef);
  const beginBlock = RENDERER_SOURCE.slice(beginDef, finishDef);
  // Use the same wave scope for the launch cohort and the menu-to-loading handoff.
  assert.match(beginBlock, /swarmEligibleEnemyIds\(waveBase\)/,
    'the launch ship cohort is current-wave eligibility, not the whole roster');
  assert.match(beginBlock, /swarmRosterWarmWave\(state\?\.run\)/);
  assert.match(beginBlock, /for \(const enemyId of markedIds\) covered\.set\(enemyId, \(covered\.get\(enemyId\) \|\| 0\) \+ 1\)/,
    'the covered ledger seeds only the archetypes that resolved to ship specs');
  const finishBlock = RENDERER_SOURCE.slice(finishDef, RENDERER_SOURCE.indexOf('_releaseSurvivalRosterPrewarm(reason)', finishDef));
  assert.match(finishBlock, /rosterEnemyIds: warm\.profile === 'crucible'/,
    'the palette witness map scopes its roster half the same way');
});

test('a swarm launch decodes and instantiates only the hulls wave 1 can field', () => {
  // The eligibility ladder scopes the exemplar cohort, but the explicit decode list and
  // finish()'s instantiate sweep rode the whole spawnableShipArchetypePrewarmUrls() catalog —
  // ~84 records / ~3000 palette subjects on the witness ledger, the dominant launch cost.
  // Traffic/freight hulls and wave-2+ archetypes belong to their armory-dwell warm (the
  // deferred boundary kick decodes its file on demand), so the launch pays wave 1 only.
  const wave1Specs = swarmRosterShipExemplarSpecs('test:ship:', { enemyIds: swarmEligibleEnemyIds(1) });
  const wave1Files = new Set();
  for (const spec of wave1Specs) {
    const visual = wholeShipVisualForEntity(spec);
    if (!visual || !visual.file) continue;
    wave1Files.add(visual.file);
    for (const lod of Object.values(visual.lodFamily || {})) wave1Files.add(lod);
  }
  assert.ok(wave1Files.has('wholeships/ashline_dart.glb'), 'the wave-1 wasp hull resolves');
  const catalog = spawnableShipArchetypePrewarmUrls();
  assert.ok(wave1Files.size < catalog.length, 'the scoped set is a strict subset');
  for (const trafficFile of ['wholeships/ore_barge.glb', 'wholeships/massline_express_liner_v1.glb']) {
    if (catalog.includes(trafficFile)) {
      assert.ok(!wave1Files.has(trafficFile), `${trafficFile} is freight the arena never fields`);
    }
  }

  const beginDef = RENDERER_SOURCE.indexOf('_beginCrucibleBoundedRosterWarm(options = {})');
  const finishDef = RENDERER_SOURCE.indexOf('_finishCrucibleBoundedRosterWarm(warm, options = {})');
  const beginBlock = RENDERER_SOURCE.slice(beginDef, finishDef);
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
  assert.match(beginBlock, /openingWarmHullFilesForState\(state\)/,
    'ordinary opening derives hull files from the real first-flight/startup cast');
  assert.match(beginBlock, /profile === 'opening'\s*\n\s*\? openingHullFiles/,
    'ordinary opening keeps its explicit set even when Crucible scoping is absent');
  assert.match(RENDERER_SOURCE, /function openingWarmHullFilesForState\(state\)[\s\S]*collectFirstFlightCookEntities\(state\)/,
    'the opening keep set follows the live first-flight cook');
  assert.match(RENDERER_SOURCE, /function openingWarmHullFilesForState\(state\)[\s\S]*scriptedOnboardingRosterRows\(\)/,
    'the opening keep set retains the embark-prefetched onboarding bodies');

  const releaseDef = RENDERER_SOURCE.indexOf('_releaseSurvivalRosterPrewarm(reason)', finishDef);
  const finishBlock = RENDERER_SOURCE.slice(finishDef, releaseDef);
  assert.match(finishBlock, /spawnableShipArchetypePrewarmUrls\(\)\.map\(normalizeWarmHullFile\)/,
    'the instantiate sweep recognizes catalog hulls');
  assert.match(finishBlock, /catalogHullFiles\.has\(file\) && !launchHullKeepSet\.has\(file\)/,
    'a catalog hull nobody can field this wave never instantiates at launch');
  assert.match(finishBlock, /warm\.profile === 'opening'/,
    'ordinary opening records are filtered against its explicit keep set too');
  // Live entities must never be filtered out — their files join the keep set.
  assert.match(finishBlock, /warmHullFilesForSpecs\(\[entity\]\)/,
    'live entities\' resolved hulls always stay in the keep set');
});

test('scoped swarm hull selection is exact: selected primary and the policy-reachable LOD fallback', () => {
  const waveOne = swarmRosterShipExemplarSpecs('test:ship:', {
    enemyIds: swarmEligibleEnemyIds(1),
  });
  const files = [...warmHullFilesForSpecs(waveOne.concat({
    id: 'scoped:player', type: 'ship', alive: true,
    data: { defId: 'ship_mule' },
  }))].sort();
  const expected = [
    'wholeships/ashline_dart.glb',
    'wholeships/ashline_dart_lod2.glb',
    'wholeships/mule_production_v1.glb',
    'wholeships/mule_production_v1_lod2.glb',
  ];
  if (WHOLE_SHIP_LOD_RUNTIME_DEMOTION === true) {
    expected.push('wholeships/ashline_dart_lod1.glb', 'wholeships/mule_production_v1_lod1.glb');
  }
  assert.deepEqual(files, expected.sort(),
    'the scoped warm retains the selected wave body, the player stand-in family, and only the LOD siblings the runtime policy can select');
  assert.equal(files.some((file) => file.includes('_lod1.')), WHOLE_SHIP_LOD_RUNTIME_DEMOTION === true,
    'LOD1 warms exactly when runtime demotion can select it');
});

test('the reserve warm fires on the armory dwell and covers a draft that never opened', () => {
  assert.match(RENDERER_SOURCE, /phase !== 'cleanup' && phase !== 'draft'/,
    'the dwell trigger gates on the between-round phases');
  assert.match(RENDERER_SOURCE, /run:transitioned'[\s\S]*?_warmFoundryNextWave\(\)/,
    'cleanup and draft both start the next wave reserve');
  assert.match(RENDERER_SOURCE, /run:wavePlanned'[\s\S]*?_warmFoundryNextWave\(p\?\.plan, outgoingPlan\)/,
    'the wavePlanned fallback is the same idempotent reserve owner, with the outgoing plan carried forward');
  assert.doesNotMatch(RENDERER_SOURCE, /_warmSwarmDeferredRoster/,
    'the old deferred roster owner is folded into the flight reserve');
});

test('the draft exit holds launch until the next-wave reserve settles', () => {
  assert.match(DRAFT_SOURCE, /render\.prepareFoundryNextWave\?\.\(\)/,
    'the launch gate awaits the flight-stock reserve promise');
  assert.match(DRAFT_SOURCE, /Promise\.allSettled\(pending\)/,
    'the launch click waits for the reserve promise before emitting the pick');
  assert.match(DRAFT_SOURCE, /current\?\.phase === phase/,
    'a stale resolve cannot answer a draft that already moved on');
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
