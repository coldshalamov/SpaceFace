import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { SYSTEM_DECLARATIONS } from '../src/sim/schedule.js';
import { loadWorkerSystemFactoryTable } from '../src/runtime/workerSystemFactoryTable.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { generateSystemBindings } from '../scripts/generate-system-bindings.mjs';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { capitalBossOrder, shapeCapitalBossManeuverRequest } from '../src/ai/capitalBossOrders.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { SWARM_BROOD_KILL_XP } from '../src/systems/swarmBrood.js';
import { createSimTestChannel, createSimTransitionHost } from '../src/testing/simTestHost.js';
import { buildSimInitPayload } from '../src/runtime/simWorkerChannel.js';
import { plantOrder } from '../scripts/lib/plantOrder.mjs';
import { plantsRuntime } from '../src/systems/plants/plantsRuntime.js';
import { requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import {
  PRESENTATION_PLATFORM_IDS,
  PRODUCTION_INIT_ORDER,
  PRODUCTION_UPDATE_ORDER,
  SYSTEM_ALIASES,
  bindSystemEntries,
  isMainLanePresentationSystemId,
  isWorkerLaneSystemId,
  getSystemClock,
  getSystemCapability,
  isNodeSafeSystemId,
  validateSystemClockDeclarations,
} from '../src/runtime/authoritativeSystemManifest.js';
import {
  authoritativeIdentityEqual,
  resolveRuntimeManifest,
} from '../src/runtime/resolveRuntimeManifest.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { weapons } from '../src/systems/weapons.js';
import { lastShiftPrompt } from '../src/ui/lastShiftPrompt.js';
import { ilexArkPrompt } from '../src/ui/ilexArkPrompt.js';
import { towlineTablePrompt } from '../src/ui/towlineTablePrompt.js';

test('production systems preserve unique membership and physical update boundaries', () => {
  assert.equal(new Set(PRODUCTION_INIT_ORDER).size, PRODUCTION_INIT_ORDER.length, 'a system initializes once');
  assert.equal(new Set(PRODUCTION_UPDATE_ORDER).size, PRODUCTION_UPDATE_ORDER.length, 'a system ticks once');
  assert.ok(PRODUCTION_INIT_ORDER.includes('swarmFortify'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('swarmFortify'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('swarmFortify') < PRODUCTION_UPDATE_ORDER.indexOf('fields'),
    'structure pulse state is published before the canonical field solve');
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('fields') < PRODUCTION_UPDATE_ORDER.indexOf('physics'));
  assert.ok(PRODUCTION_INIT_ORDER.includes('heroManeuvers'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('input') < PRODUCTION_UPDATE_ORDER.indexOf('heroManeuvers'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('heroManeuvers') < PRODUCTION_UPDATE_ORDER.indexOf('flightSlot'),
    'the maneuver lease reaches V3 before propulsion consumes the tick');
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('heroManeuvers') < PRODUCTION_UPDATE_ORDER.indexOf('bombs'),
    'an authored maneuver consumes its command before ordinary bomb release');
  assert.equal(getSystemClock('heroManeuvers'), 'table');
  assert.ok(PRODUCTION_INIT_ORDER.includes('furnaceIntake'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('furnaceIntake'));
  for (const id of ['orbitalGallery', 'kineticLeague', 'reactiveMatter', 'spectrum']) {
    assert.ok(PRODUCTION_INIT_ORDER.includes(id));
    assert.ok(PRODUCTION_UPDATE_ORDER.includes(id));
  }
  assert.equal(getSystemClock('environmentMaterials'), 'table');
  assert.equal(PRODUCTION_INIT_ORDER.includes('stuckTowPrompt'), true);
  assert.equal(PRODUCTION_UPDATE_ORDER.includes('stuckTowPrompt'), false);
  assert.equal(getSystemClock('moralTrap'), 'calendar');
  assert.equal(getSystemClock('moralTrapSystem'), 'calendar');
  assert.ok(PRODUCTION_INIT_ORDER.includes('ravel'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('bracket') < PRODUCTION_UPDATE_ORDER.indexOf('ravel'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('ravel') < PRODUCTION_UPDATE_ORDER.indexOf('physics'));
  assert.equal(PRODUCTION_UPDATE_ORDER[PRODUCTION_UPDATE_ORDER.length - 1], 'save');
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('save'));
  assert.equal(PRODUCTION_INIT_ORDER[0], 'core');
  assert.ok(PRODUCTION_INIT_ORDER.includes('render'));
  assert.ok(PRODUCTION_INIT_ORDER.includes('save'));
  assert.ok(PRODUCTION_INIT_ORDER.includes('massSeedHud'));
  assert.ok(PRODUCTION_INIT_ORDER.includes('miningHud'));
  assert.ok(!PRODUCTION_UPDATE_ORDER.includes('render'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('flightSlot'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('masslineSnares'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('massSeedHud'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('miningHud'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('stuntGrammar'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('collisionConsequences')
    < PRODUCTION_UPDATE_ORDER.indexOf('stuntGrammar'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('environmentalMachinery')
    < PRODUCTION_UPDATE_ORDER.indexOf('fields'));
  const worldIndex = PRODUCTION_UPDATE_ORDER.indexOf('world');
  const heistFacilitiesIndex = PRODUCTION_UPDATE_ORDER.indexOf('heistFacilities');
  const regionalEcologyIndex = PRODUCTION_UPDATE_ORDER.indexOf('regionalEcology');
  assert.ok(worldIndex < heistFacilitiesIndex);
  assert.ok(heistFacilitiesIndex < regionalEcologyIndex);
  // Nemesis packet ordering contract: engine -> encounter host -> tactical AI, and the
  // event-only signals adapter never enters the update order.
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('nemesis')
    < PRODUCTION_UPDATE_ORDER.indexOf('nemesisEncounter'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('nemesisEncounter')
    < PRODUCTION_UPDATE_ORDER.indexOf('aiSlot'));
  assert.ok(!PRODUCTION_UPDATE_ORDER.includes('nemesisSignals'));
  assert.ok(PRODUCTION_INIT_ORDER.includes('nemesisSignals'));
  // Packet 09 ordering contract: the capital score publishes before AI consumes on the same
  // fixed tick, and it initialises after the combat kernel installed the damage ports.
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('capitalBossEncounters')
    < PRODUCTION_UPDATE_ORDER.indexOf('aiSlot'));
  assert.ok(PRODUCTION_INIT_ORDER.indexOf('combat')
    < PRODUCTION_INIT_ORDER.indexOf('capitalBossEncounters'));
  assert.ok(PRODUCTION_INIT_ORDER.includes('capitalBossEncounters'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('palletJack')
    < PRODUCTION_UPDATE_ORDER.indexOf('secondRinse'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('secondRinse')
    < PRODUCTION_UPDATE_ORDER.indexOf('aiSlot'));
  assert.ok(PRODUCTION_INIT_ORDER.includes('secondRinse'));
});

// J6: every system in update order must also be initialized (update ⊆ init).
test('J6: production update order is a subset of init order', () => {
  const initSet = new Set(PRODUCTION_INIT_ORDER);
  const missing = PRODUCTION_UPDATE_ORDER.filter((id) => !initSet.has(id));
  assert.deepEqual(missing, [], `update systems missing from init: ${missing.join(', ')}`);
});

test('static lane bindings are current and the schedule satisfies the live handoffs', () => {
  generateSystemBindings({ check: true });
});

test('the worker initializes the filtered production order and steps the same instances', () => {
  const runtime = createAuthoritativeRuntime({ seed: 7, nodeSafeOnly: true, stepMode: 'worker' });
  try {
    const { manifest } = runtime;
    assert.equal(manifest.profileId, 'production');
    assert.equal(manifest.evidenceClass, 'production-manifest');
    assert.deepEqual(manifest.authoritativeSystemIds, PRODUCTION_INIT_ORDER.filter(isWorkerLaneSystemId));
    assert.deepEqual(manifest.authoritativeUpdateOrderIds, PRODUCTION_UPDATE_ORDER.filter(isWorkerLaneSystemId));
    for (const [i, id] of manifest.authoritativeSystemIds.entries()) {
      assert.equal(runtime.getSystem(id)?.definition, manifest.authoritativeSystems[i], id);
    }
    for (const [i, id] of manifest.authoritativeUpdateOrderIds.entries()) {
      assert.equal(runtime.getSystem(id)?.definition, manifest.authoritativeUpdateOrder[i], id);
    }
    for (const [alias, id] of SYSTEM_ALIASES.filter(([, id]) => isWorkerLaneSystemId(id))) {
      assert.equal(runtime.getSystem(alias), runtime.getSystem(id), alias);
    }
    const brain = runtime.getSystem('aiSlot'), flight = runtime.getSystem('flightSlot');
    assert.equal(brain.name, 'tacticalAI');
    assert.notEqual(brain, brain.definition);
    assert.equal(brain.handleAgentRequest({ method: 'ai.contract' }).ok, true);
    assert.equal(brain.brain, runtime.getHelpers().aiCore);
    assert.equal(flight.name, 'flight');
    assert.notEqual(flight, flight.definition);
    assert.equal(flight.state, runtime.state);
    assert.equal(flight.bus, runtime.bus);
    assert.equal(runtime.getSystem('masslineHud'), null);
  } finally {
    runtime.dispose();
  }
});

test('the live capital score dispatches orders and calls its own mission wing port', t => {
  const definition = getNodeSystemFactoryTable().get('capitalBossEncounters');
  const wing = [];
  const missions = {
    name: 'missions',
    init({ helpers }) {
      this.spawnOwnedCapitalBossActor = (mission, spec) => {
        const entity = helpers.spawnEntity(spec);
        wing.push(entity.id);
        return entity;
      };
    },
  };
  const sim = createSimulation({ seed: 4242, systems: [missions, definition],
    helpers: { routeCombatDamage() {} } });
  const { state, bus, registry } = sim;
  const owner = registry.get('capitalBossEncounters');
  t.after(() => { owner.destroy(); sim.dispose(); });
  assert.notEqual(owner, definition);
  assert.notEqual(owner.start, definition.start);
  assert.equal(missions.spawnOwnedCapitalBossActor, undefined);
  const encounterId = 'capital_boss_foreman', fightId = 'contract:foreman';
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.missions.active.push({ id: fightId, status: 'active', destSectorId: state.world.currentSectorId });
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  const boss = sim.spawn({ type: 'ship', team: 1, pos: { x: 300, z: 0 }, hull: 50, hullMax: 100 });
  bus.emit('capitalBoss:start', { encounterId, fightId, bossId: boss.id, targetId: player.id });
  const request = shapeCapitalBossManeuverRequest({ entityId: boss.id, forceLocal: { forward: 1 } }, state);
  assert.equal(request.brake, true);
  assert.equal(request.forceLocal.forward, 0);
  sim.runTicks(requireCapitalBossEncounter(encounterId).score.introTicks + 2);
  assert.equal(wing.length, 2);
  for (const id of wing) {
    const order = capitalBossOrder(state, id);
    assert.equal(order.fightId, fightId);
    assert.equal(order.scoreOwnsAttacks, false);
  }
});

test('ship and Brood kills pay the chain built by this simulation', t => {
  const table = getNodeSystemFactoryTable();
  const systems = ['survivalRewards', 'swarmArena', 'swarmChain'].map(id => table.get(id));
  const state = createGameState(4242);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  state.run.phase = 'active';
  state.run.wave = 2;
  const sim = createSimulation({ state, systems, updateOrder: [] });
  const { bus, registry } = sim;
  t.after(() => {
    for (const system of [...registry.systems].reverse()) system.destroy?.();
    sim.dispose();
  });
  const chain = registry.get('swarmChain');
  assert.notEqual(chain, table.get('swarmChain'));
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  const xp = [], chips = [];
  let broodCount = 0, broodXp = 0;
  bus.on('loot:drop', p => chips.push(p.items[0].credits));
  bus.on('run:awardRequested', p => {
    if (p.reason === 'kill') xp.push(p.xp);
    if (p.reason === 'brood') broodXp += p.xp;
  });
  bus.on('swarm:broodKills', p => { broodCount += p.count; });
  bus.emit('run:wavePlanned', { wave: 2, plan: {} });
  bus.emit('run:waveStarted', { wave: 2 });
  for (let i = 0; i < 11; i++) {
    const ship = sim.spawn({ type: 'ship', team: 1, pos: { x: 40, z: 0 },
      data: { level: 1, runWave: 2, runCohort: 'survival' } });
    ship.alive = false;
    bus.emit('entity:killed', { id: ship.id, killerId: player.id, type: 'ship', pos: ship.pos });
  }
  assert.equal(chain.chainState().chain, 11);
  assert.equal(xp[0], 3);
  assert.equal(xp[10], 6);
  assert.ok(chips[0] > 0);
  assert.equal(chips[10], 2 * chips[0]);
  bus.emit('bombs:detonated', { ownerId: player.id, pos: player.pos, radius: 5000 });
  assert.ok(broodCount > 0);
  assert.equal(broodXp, Math.round(broodCount * SWARM_BROOD_KILL_XP * chain.livePayMultiplier()));
});

test('Adventure, Swarm and returning to Adventure each bind the boss and their complete plant roster', async t => {
  const host = createSimTransitionHost({ workerUrl: new URL('./fixtures/simBootWorker.mjs', import.meta.url) });
  t.after(() => host.dispose());
  const seed = 73311;
  const page = createBus();
  let swarm;
  page.on('game:new', payload => { swarm = structuredClone(payload); });
  assert.equal(requestCrucibleRun(page, swarmPlaySetup({ seed }), 'swarm'), true);
  assert.equal(swarm.crucibleLaunch, true);
  let cold;
  const threads = new Set();
  for (const opts of [{ seed }, swarm, { seed }]) {
    await host.newGame(opts);
    await host.step();
    const run = await host.digest();
    assert.ok(!threads.has(run.threadId), 'each run has its own worker');
    threads.add(run.threadId);
    const door = opts === swarm ? 'swarm' : 'flight';
    assert.equal(run.ruleset === 'swarm', door === 'swarm');
    assert.equal(run.capitalBoss, true, door + ' installed the capital screen and initialized the encounter owner');
    assert.equal(run.starts, 1);
    const roster = plantsRuntime.children.filter(p => p.modes?.includes(door)
      || (door === 'flight' && !p.modes?.includes('swarm')) || p.setupDoors?.includes(door));
    assert.deepEqual(run.bound.map(p => p.name), roster.map(p => p.name));
    assert.deepEqual(run.loaded.sort(), roster.map(p => plantOrder[plantsRuntime.children.indexOf(p)][0]).sort());
    const expected = run.bound.filter(p => p.updates && (p.modes?.includes(door)
      || (door === 'flight' && !p.modes?.includes('swarm')))).map(p => p.name);
    assert.ok(expected.length > 0);
    assert.deepEqual(run[door], expected);
    if (!cold) cold = run;
    else if (door === 'flight') assert.equal(run.hash, cold.hash, 'returning Adventure matches the cold first step');
  }
});

test('a missing Swarm chunk rejects init before ready and retires that worker attempt', async t => {
  const worker = createSimTestChannel(new URL('./fixtures/missingPlantWorker.mjs', import.meta.url));
  t.after(() => worker.dispose());
  await worker.request({ kind: 'prepare' }, 'prepared');
  const init = buildSimInitPayload({ door: 'swarm', clockMode: 'explicit' });
  await assert.rejects(worker.request(init, 'ready'), /missing Swarm plant chunk/);
  await assert.rejects(worker.request(init, 'ready'), /already initialized or retired/);
});

test('the host lookup is consumed once and cannot retarget the initialized registry', t => {
  const table = getNodeSystemFactoryTable();
  const seen = new Set();
  const runtime = createAuthoritativeRuntime({
    nodeSafeOnly: true, seed: 23,
    systemLookup: { get(id) {
      assert.ok(!seen.has(id), 'second lookup of ' + id);
      seen.add(id);
      return table.get(id);
    } },
  });
  t.after(() => runtime.dispose());
  table.clear();
  const { manifest } = runtime;
  for (const [i, id] of manifest.authoritativeUpdateOrderIds.entries()) {
    const init = manifest.authoritativeSystems[manifest.authoritativeSystemIds.indexOf(id)];
    assert.equal(manifest.authoritativeUpdateOrder[i], init, id);
    assert.equal(runtime.getSystem(id).definition, init, id);
  }
  assert.equal(runtime.getSystem('ai'), runtime.getSystem('tacticalAI'));
  assert.equal(runtime.getSystem('flightV3'), runtime.getSystem('flight'));
});

test('production rejects name collisions and stale or dangling aliases before initialization', () => {
  const shared = { name: 'sameOwner' };
  assert.throws(() => getNodeSystemFactoryTable({ aiSlot: shared, flightSlot: shared }), /Duplicate system name/);
  assert.throws(() => getNodeSystemFactoryTable({ aiSlot: { name: 'render' } }), /Duplicate system name/);
  const table = getNodeSystemFactoryTable();
  const resolve = () => resolveRuntimeManifest({ nodeSafeOnly: true, systemLookup: table });
  table.set('ai', table.get('flightSlot'));
  assert.throws(resolve, /Misdirected system alias ai/);
  table.delete('aiSlot');
  assert.throws(resolve, /missing system "aiSlot" for init order/);
  const entries = PRODUCTION_INIT_ORDER.filter(isMainLanePresentationSystemId).map(id => [id, { name: id }]);
  assert.throws(() => bindSystemEntries('presentation', entries, [['panel', 'missing']]), /Dangling system alias/);
  assert.throws(() => bindSystemEntries('presentation', entries.toReversed(), []), /init order/);
  entries[1][1] = entries[0][1];
  assert.throws(() => bindSystemEntries('presentation', entries, []), /Duplicate system name/);
});

test('injected slots, aliases and per-runtime factories survive materialization', () => {
  const aiSlot = { name: 'testBrain' }, flightSlot = { name: 'testFlight' };
  const a = getNodeSystemFactoryTable({ aiSlot, flightSlot }), b = getNodeSystemFactoryTable();
  for (const name of ['ai', 'aiSlot', 'testBrain']) assert.equal(a.get(name), aiSlot);
  for (const name of ['flight', 'flightSlot', 'testFlight']) assert.equal(a.get(name), flightSlot);
  for (const id of ['chronicler', 'shipbreakingYard', 'salvageOutfits', 'special500DeathBell']) {
    assert.ok(a.has(id) && b.has(id));
    assert.notEqual(a.get(id), b.get(id), id);
  }
});

test('Node production resolve (nodeSafeOnly) shares profile identity and authoritative ID order with browser path', () => {
  const browserPath = resolveRuntimeManifest({ profileId: 'production', nodeSafeOnly: false });
  const nodePath = resolveRuntimeManifest({ profileId: 'production', nodeSafeOnly: true });

  assert.equal(browserPath.profileHash, nodePath.profileHash);

  // Node drops declared non-Node-safe systems, including presentation platform IDs,
  // and the worker lane drops main-lane presentation entirely (platform-phase and
  // domGuarded ids — their bus listeners own DOM; FIX-04).
  for (const id of PRESENTATION_PLATFORM_IDS) {
    assert.ok(browserPath.authoritativeSystemIds.includes(id));
    assert.ok(!nodePath.authoritativeSystemIds.includes(id));
  }
  for (const id of browserPath.authoritativeSystemIds) {
    if (isMainLanePresentationSystemId(id)) {
      assert.ok(!nodePath.authoritativeSystemIds.includes(id), `worker lane excludes ${id}`);
    }
  }

  const browserGameplayIds = browserPath.authoritativeSystemIds
    .filter((id) => isNodeSafeSystemId(id) && !isMainLanePresentationSystemId(id));
  assert.deepEqual([...nodePath.authoritativeSystemIds], [...browserGameplayIds]);
  assert.ok(nodePath.authoritativeSystemIds.includes('heistFacilities'));

  const browserUpdateGameplay = browserPath.authoritativeUpdateOrderIds
    .filter((id) => isNodeSafeSystemId(id) && !isMainLanePresentationSystemId(id));
  assert.deepEqual([...nodePath.authoritativeUpdateOrderIds], [...browserUpdateGameplay]);
});

test('manifest and profile fingerprints are stable', () => {
  const a = resolveRuntimeManifest({ profileId: 'production' });
  const b = resolveRuntimeManifest({ profileId: 'production' });
  assert.equal(a.manifestHash, b.manifestHash);
  assert.equal(a.profileHash, b.profileHash);
  assert.match(a.manifestHash, /^[a-f0-9]{64}$/);

  const legacy = resolveRuntimeManifest({ profileId: 'legacy47a' });
  assert.equal(legacy.manifestHash, a.manifestHash, 'legacy47a id resolves to production for compatibility');
});

test('the worker resolves control and line consequences in the same tick', () => {
  const { manifest } = createAuthoritativeRuntime({ nodeSafeOnly: true, createSimulation: false });
  const updates = manifest.authoritativeUpdateOrder.map(s => s.name);
  const consequenceIndex = updates.indexOf('collisionConsequences');
  assert.ok(consequenceIndex > updates.indexOf('aiPorts'));
  assert.ok(consequenceIndex < updates.indexOf('weapons'));
  assert.ok(updates.indexOf('masslineImpacts') < updates.indexOf('masslineSnares'));
  assert.ok(updates.indexOf('masslineSnares') < updates.indexOf('masslineThrow'));
});

test('focused explicit systems report exclusions and may not claim production-manifest evidence', () => {
  const systems = [actions, weapons, combat];
  const focused = resolveRuntimeManifest({
    profileId: 'production',
    explicitSystems: systems,
    exclusions: ['massline-family'],
  });

  assert.equal(focused.evidenceClass, 'focused-explicit');
  assert.ok(focused.exclusions.includes('production-manifest-claim'));
  assert.ok(focused.exclusions.includes('profile-full-system-set'));
  assert.ok(focused.exclusions.includes('massline-family'));
  assert.deepEqual([...focused.authoritativeSystemIds], ['actions', 'weapons', 'combat']);

  const sim = createSimulation({
    seed: 47,
    systems,
    runtimeManifest: focused,
    runtimeConfig: {
      profileId: 'production',
      evidenceClass: focused.evidenceClass,
      exclusions: focused.exclusions,
    },
  });

  assert.equal(sim.evidenceClassification.class, 'focused-explicit');
  assert.ok(sim.evidenceClassification.exclusions.includes('production-manifest-claim'));
  assert.notEqual(sim.evidenceClassification.class, 'production-manifest');
  sim.dispose();
});

test('authoritativeIdentityEqual detects profile and order drift', () => {
  const a = resolveRuntimeManifest({ profileId: 'production' });
  const b = resolveRuntimeManifest({ profileId: 'production' });
  const c = resolveRuntimeManifest({ profileId: 'legacy47a' });
  assert.equal(authoritativeIdentityEqual(a, b), true);
  assert.equal(authoritativeIdentityEqual(a, c), true, 'legacy47a id resolves to production for compatibility');
});

// FB-089: the table clock is declared, never defaulted. Every production update-order id
// must appear in exactly one clock list (or hold a glass capability) — a new system with
// no declaration fails here with its id named.
test('every production update-order system has exactly one declared clock', () => {
  const violations = validateSystemClockDeclarations();
  assert.deepEqual(violations, [], `clock declaration violations: ${violations.join('; ')}`);
});

test('every init owner has exactly one real binding across the two lanes', () => {
  const presentation = createPresentationRegistry({ state: createGameState(17), bus: createBus(), helpers: {} });
  const main = new Set(presentation.systems.map(system => system.name));
  const worker = getNodeSystemFactoryTable();
  assert.deepEqual(presentation.systems, PRODUCTION_INIT_ORDER.filter(isMainLanePresentationSystemId)
    .map(id => presentation.get(id)));
  assert.deepEqual(presentation.runtimeManifest.selectedSlots, {
    aiSlot: 'tacticalAI', flightSlot: 'flight', aiBackend: 'sg06-tactical',
  });
  for (const id of PRODUCTION_INIT_ORDER) {
    assert.equal(main.has(id), isMainLanePresentationSystemId(id), id);
    assert.equal(worker.has(id), !main.has(id), id);
  }
});

for (const [id, adapter] of [
  ['lastShiftPrompt', lastShiftPrompt],
  ['ilexArkPrompt', ilexArkPrompt],
  ['towlineTablePrompt', towlineTablePrompt],
]) test(`${id} remains an imported, main-realm, init-only HUD adapter`, async () => {
  const registry = createPresentationRegistry({ state: createGameState(19), bus: createBus(), helpers: {} });
  const nodePath = resolveRuntimeManifest({ profileId: 'production', nodeSafeOnly: true });
  assert.equal(registry.get(id), adapter, 'browser must materialize the real imported adapter');
  assert.equal(PRODUCTION_INIT_ORDER.filter((entry) => entry === id).length, 1);
  assert.equal(PRODUCTION_UPDATE_ORDER.includes(id), false);
  assert.deepEqual(getSystemCapability(id), { nodeSafe: false, phase: 'platform', capability: 'hud' });
  assert.equal(PRESENTATION_PLATFORM_IDS.includes(id), false, 'HUD adapters are not generic presentation platform systems');
  assert.equal(isNodeSafeSystemId(id), false);
  assert.equal(getNodeSystemFactoryTable().has(id), false);
  assert.equal(nodePath.authoritativeSystemIds.includes(id), false);
  assert.equal(nodePath.authoritativeUpdateOrderIds.includes(id), false);
});

test('missing required Node and main-realm factories still fail manifest materialization', async () => {
  const nodeTable = getNodeSystemFactoryTable();
  nodeTable.delete('actions');
  assert.throws(
    () => resolveRuntimeManifest({ profileId: 'production', nodeSafeOnly: true, systemLookup: nodeTable }),
    /missing system "actions" for init order/,
  );
  const presentation = createPresentationRegistry({ state: createGameState(23), bus: createBus(), helpers: {} });
  for (const id of ['lastShiftPrompt', 'ilexArkPrompt', 'towlineTablePrompt']) {
    const browserTable = getNodeSystemFactoryTable();
    for (const system of presentation.systems) browserTable.set(system.name, system);
    browserTable.delete(id);
    assert.throws(
      () => resolveRuntimeManifest({ profileId: 'production', nodeSafeOnly: false, systemLookup: browserTable }),
      new RegExp(`missing system "${id}" for init order`),
    );
  }
});

test('both door registries retain full manifest order and every shared setup owner', async () => {
  const full = resolveRuntimeManifest({ nodeSafeOnly: true, systemLookup: getNodeSystemFactoryTable() });
  for (const door of ['flight', 'swarm']) {
    const table = await loadWorkerSystemFactoryTable(door);
    const selected = resolveRuntimeManifest({ nodeSafeOnly: true, systemLookup: table });
    const keep = new Set(SYSTEM_DECLARATIONS.filter(d => !d.door || d.door === door).map(d => d.id));
    for (const key of ['authoritativeSystemIds', 'authoritativeUpdateOrderIds']) {
      assert.deepEqual(selected[key], full[key].filter(id => keep.has(id)));
    }
    assert.equal(table.has('swarmBossTricks'), door === 'swarm');
    for (const id of ['survivalWave', 'survivalArena', 'survivalResults']) {
      assert.ok(selected.authoritativeSystemIds.includes(id), `${door} needs ${id} for Crucible runs`);
      assert.ok(selected.authoritativeUpdateOrderIds.includes(id), `${door} must update ${id} in survival mode`);
    }
    for (const id of [
      'shipbreakingYard', 'spectrum', 'buildIdentity', 'special500', 'special500Spectacle',
      'special500Question', 'special500Invoice', 'special500PortraitBuoys',
      'special500Sommelier', 'special500CollectiveHours',
      'factionPresence', 'stationParts', 'planetRuntime', 'massSignature', 'understoryGardens',
      'vaelLiens', 'archiveRedaction', 'vergeCourt', 'frontierHomesteads', 'claims', 'chronicler',
      'longBerth', 'mail',
    ]) assert.equal(table.has(id), door === 'flight', id);
    // The campaign still records kills in Crucible matches entered from Adventure.
    assert.equal(SYSTEM_DECLARATIONS.find(d => d.id === 'special500').events, null);
    for (const row of SYSTEM_DECLARATIONS.filter(d => d.lane === 'worker' && !d.update)) {
      assert.ok(table.has(row.id), row.id);
    }
  }
});

test('the door filter applies on the presentation lane too, not only the worker lane', () => {
  // FND-SIM-DOOR-SYSTEMS fix round: resolveRuntimeManifest used to apply the door
  // filter only when nodeSafeOnly was set, so browser/deck prompt, HUD and platform
  // rows for the other door still entered a non-worker manifest.
  const canonical = new Set(SYSTEM_DECLARATIONS.map(d => d.id));
  const cache = new Map();
  const lookup = {
    door: 'swarm',
    get(id) {
      if (!canonical.has(id)) return undefined;
      if (!cache.has(id)) cache.set(id, { name: id });
      return cache.get(id);
    },
  };
  const resolved = resolveRuntimeManifest({ nodeSafeOnly: false, systemLookup: lookup });
  const excluded = SYSTEM_DECLARATIONS.filter(d => d.door && d.door !== 'swarm').map(d => d.id);
  assert.ok(excluded.length > 0, 'some declarations carry the other door');
  for (const id of excluded) {
    assert.equal(resolved.authoritativeSystemIds.includes(id), false, `${id} stays out of the Swarm presentation manifest`);
    assert.equal(resolved.authoritativeUpdateOrderIds.includes(id), false, `${id} stays out of the Swarm update manifest`);
  }
  assert.ok(resolved.authoritativeSystemIds.includes('barkDirector'), 'shared owners still resolve');
});

test('neutral and hinted prepare leave the first seeded worker state identical to cold init', async () => {
  for (const door of ['flight', 'swarm']) {
    const hashes = [];
    for (const warm of [false, true]) {
      const worker = createSimTestChannel();
      try {
        if (warm) {
          await worker.request({ kind: 'prepare' }, 'prepared');
          await worker.request({ kind: 'prepare', door }, 'prepared');
          await assert.rejects(worker.request({ kind: 'fixtureDigest' }, 'digest'), /null|undefined/);
        }
        await worker.request(buildSimInitPayload({ door, seed: 87311, clockMode: 'explicit' }), 'ready');
        const { value } = await worker.request({ kind: 'fixtureDigest' }, 'digest');
        assert.equal(value.seed, 87311);
        assert.equal(value.tick, 0);
        hashes.push(value.hash);
      } finally { await worker.dispose(); }
    }
    assert.equal(hashes[0], hashes[1], door);
  }
});
