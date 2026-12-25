// PQ-169.02 — Weekly mutators.
//
// Seed 16920. Five weekly Crucible twists must each change the top strategy.
// The week key is a UTC calendar week, not Date.now() inside the sim.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { createGameState } from '../src/core/gameState.js';

import { CRUCIBLE_WEEKLY_ROTATION } from '../src/data/survivalMutators.js';
import { SWARM_FLOOR_PAD_KIND } from '../src/data/swarmFloor.js';
import {
  applyWeaponsColdLoadout,
  clearQueuedChallenge,
  compileChallenge,
  offerDraftForChallenge,
  weeklyTelemetry,
} from '../src/systems/survivalMutators.js';
import {
  resetCrucibleMetaForTests,
  utcWeekKeyFromIso,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
  weeklyMutatorForNow,
  weeklyMutatorForWeekKey,
} from '../src/systems/survivalRecords.js';
import { SURVIVAL_WAVE_INTRO_TICKS } from '../src/systems/survivalRun.js';
import { clearCrucibleSetup } from '../src/ui/crucibleLaunch.js';
import { crucibleResultsScreen, crucibleScreen } from '../src/ui/screens/crucible.js';
import { mountScreen, textLines } from './helpers/fake-dom.mjs';

const SEED = 16920;
const WAVE = 1;

function resetMeta() {
  resetCrucibleMetaForTests();
  clearQueuedChallenge();
}

function strategySignature(row) {
  return JSON.stringify({
    wellCount: row.wellCount,
    heavyCount: row.heavyCount,
    fodder: row.fodder,
    physicsOnly: row.physicsOnly,
    skipDraft: row.skipDraft,
    hullAccretion: row.hullAccretion === true,
    weaponLock: row.weaponLock,
    reefLayoutId: row.reefLayoutId,
  });
}

test('same UTC week, two clocks yield the same weekly mutator id', () => {
  resetMeta();
  useCrucibleMetaClock(() => '2026-08-31T00:00:00.000Z');
  const keyA = utcWeekKeyFromIso('2026-08-31T00:00:00.000Z');
  const idA = weeklyMutatorForNow();

  useCrucibleMetaClock(() => '2026-09-06T23:59:59.000Z');
  const keyB = utcWeekKeyFromIso('2026-09-06T23:59:59.000Z');
  const idB = weeklyMutatorForNow();

  assert.equal(keyA, '2026-W36');
  assert.equal(keyB, '2026-W36');
  assert.equal(idA, idB);
  assert.equal(idA, 'heavies_only');
  assert.equal(weeklyMutatorForWeekKey('2026-W36'), 'heavies_only');
  console.log(`WEEKLY_MATCH=1 WEEK=${keyA} ID=${idA}`);
});

test('five consecutive UTC weeks are a permutation of the five weekly mutators', () => {
  resetMeta();
  const starts = [
    '2026-08-31T12:00:00.000Z',
    '2026-09-07T12:00:00.000Z',
    '2026-09-14T12:00:00.000Z',
    '2026-09-21T12:00:00.000Z',
    '2026-09-28T12:00:00.000Z',
  ];
  const ids = [];
  for (const iso of starts) {
    useCrucibleMetaClock(() => iso);
    ids.push(weeklyMutatorForNow());
  }
  assert.deepEqual(ids, ['heavies_only', 'weapons_cold', 'reef', 'hull_accretion', 'gravity_slalom']);
  assert.deepEqual([...ids].sort(), [...CRUCIBLE_WEEKLY_ROTATION].sort());
  assert.equal(new Set(ids).size, 5);
  console.log(`ROTATION=${ids.join(',')}`);
});

test('weeklyTelemetry on seed 16920 wave 1: five mutators, five strategies', () => {
  resetMeta();
  const before = weeklyTelemetry('', SEED, WAVE);
  assert.equal(before.wellCount, 0);
  assert.equal(before.physicsOnly, false);
  assert.equal(before.skipDraft, false);
  assert.equal(before.reefLayoutId, null);
  assert.equal(before.heavyCount, 0);
  assert.equal(before.fodder, 10);

  const rows = {};
  for (const id of CRUCIBLE_WEEKLY_ROTATION) {
    rows[id] = weeklyTelemetry(id, SEED, WAVE);
  }
  const slalom = rows.gravity_slalom;
  const heavies = rows.heavies_only;
  const cold = rows.weapons_cold;
  const reef = rows.reef;

  assert.equal(slalom.wellCount, 3);
  assert.notEqual(slalom.wellCount, before.wellCount);

  assert.equal(heavies.heavyCount, 10);
  assert.equal(heavies.fodder, 0);
  assert.notEqual(heavies.heavyCount, before.heavyCount);
  assert.notEqual(heavies.fodder, before.fodder);
  for (const role of heavies.roles) {
    assert.ok(role === 'anchor' || role === 'elite', role);
  }

  assert.equal(cold.physicsOnly, true);
  assert.equal(cold.skipDraft, true);
  assert.equal(cold.weaponLock, 'starting');
  const coldChallenge = compileChallenge(SEED, ['weapons_cold'], 'swarm');
  assert.deepEqual(offerDraftForChallenge({
    seed: SEED,
    wave: WAVE,
    pickCount: 0,
    hullId: 'ship_kestrel',
    fittings: ['wpn_pulse_laser_s', null, null, null, null, null],
  }, coldChallenge).offers, []);
  assert.deepEqual(applyWeaponsColdLoadout([
    { slotIndex: 0, defId: 'wpn_concussion_cannon_m' },
    { slotIndex: 1, defId: 'wpn_gravity_marker_s' },
    { slotIndex: 7, defId: 'mod_elastic_whip_m' },
  ]).map((slot) => slot.defId), ['mod_elastic_whip_m']);

  assert.equal(reef.reefLayoutId, 'crucible_reef');
  assert.notEqual(reef.reefLayoutId, before.reefLayoutId);

  const accretion = rows.hull_accretion;
  assert.equal(accretion.hullAccretion, true);
  assert.equal(accretion.accretionMaxBodies, 12);
  assert.equal(accretion.accretionMaxMass, 240);

  const signatures = CRUCIBLE_WEEKLY_ROTATION.map((id) => strategySignature(rows[id]));
  assert.equal(new Set(signatures).size, 5);
  assert.equal(signatures.includes(strategySignature(before)), false);

  console.log(
    'TELEMETRY_16920 '
    + `gravity_slalom wellCount=${slalom.wellCount}`
    + ` | heavies_only heavyCount=${heavies.heavyCount} fodder=${heavies.fodder}`
    + ` | weapons_cold physicsOnly=${cold.physicsOnly} skipDraft=${cold.skipDraft}`
    + ` | reef arena=${reef.reefLayoutId}`,
  );
});

test('Weapons cold skips the actual armory and stays on the result and same-seed Retry', async () => {
  resetMeta();
  clearCrucibleSetup();
  const saved = new Map();
  useCrucibleMetaStorage({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) });
  let now = '2026-09-13T23:59:59Z'; // W37 — the weapons_cold week under the five-week rotation
  useCrucibleMetaClock(() => now);
  const lane = createSimHost();
  const door = Object.create(crucibleScreen);
  const debrief = Object.create(crucibleResultsScreen);
  const oldDocument = globalThis.document;
  const click = (mounted, match) => {
    const button = mounted.buttons.find(match);
    assert.ok(button, 'the public control must be mounted');
    globalThis.document = mounted.doc;
    try { button.listeners.click[0](); } finally { globalThis.document = oldDocument; }
  };
  const launchRequest = (mounted) => {
    const event = mounted.emitted.find(e => e.event === 'game:new');
    assert.ok(event, 'launch uses the ordinary New Game request');
    return structuredClone(event.payload);
  };
  try {
    const match = mountScreen(door, { ctx: { state: createGameState(SEED) } });
    click(match, b => b.className.split(' ').includes('sf-crd-weekly'));
    assert.match(textLines(match.root).join(' '), /Weapons cold\. Guns stay in the rack/);
    click(match, b => b.textContent === 'Play Weapons cold');
    const original = launchRequest(match);
    const { seed } = original.crucibleSetup.survivalSetup;
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
    const init = await lane.init({ profile: 'production', seed, scenarioContract });
    const { state, registry } = lane.host;
    let tick = 0;
    let ackEnd = init.initRebuild?.end ?? 0;
    async function send(commands, steps = 0) {
      const ring = createSimCommandRing();
      for (const command of commands) pushLaneCommand(ring, command);
      const reply = await lane.tick({ tick: ++tick, steps, ackEnd, commands: ring.drain() });
      ackEnd = reply.rebuild?.end ?? ackEnd;
      return reply;
    }
    async function flyAndLose(opts) {
      clearQueuedChallenge(); // The worker never sees the page's queued mutator.
      const reply = await send([{ kind: 'mode', mode: 'loading' },
        { kind: 'rpc', id: 'weekly-boot', op: 'newGameBoot', args: { opts } }]);
      assert.equal(reply.rpcAcks.find(r => r.id === 'weekly-boot')?.ok, true);
      const offers = registry.get('survivalDraft').currentOffers();
      assert.equal(offers.length, 0, `Weapons cold must have no armory shelf, got ${offers.length} offers`);
      assert.deepEqual(state.run.arenaMutators, ['weapons_cold']);
      assert.equal(state.run.seed, seed);
      const hull = state.player.ownedShips[state.player.activeShipIndex];
      assert.ok(hull.fittings.every(defId => !defId?.startsWith('wpn_')));
      await send([{ kind: 'mode', mode: 'flight' }], SURVIVAL_WAVE_INTRO_TICKS + 2);
      assert.equal(state.run.phase, 'active', 'draftless run enters flight without a missing armory click');
      assert.equal(state.run.wave, 1);
      const floorKinds = state.entityList.filter(e => e.alive !== false && e.data?.kind === SWARM_FLOOR_PAD_KIND)
        .map(e => e.data.swarmFloorPad.kind);
      // Repair rack added deliberately in ca13228d4a (floor-lifeline); weapons_cold still opens both Taps, no gun pads.
      assert.deepEqual(floorKinds.sort(), ['repair', 'tap', 'tap'], 'the floor opens both Taps without selling guns');
      registry.get('combat').kill(state.entities.get(state.playerId), null, { context: 'collision_terrain' });
      const owner = registry.get('survivalResults');
      assert.equal(owner.lastResult().stopReason, 'player_death');
      assert.deepEqual(owner.lastResult().mutators, ['weapons_cold']);
      return owner;
    }
    const owner = await flyAndLose(original);
    now = '2026-09-14T00:00:01Z'; // W38 — the reef week after weapons_cold
    assert.equal(weeklyMutatorForNow(), 'reef');
    // 0ece156284 made Run Over take one claimed exit: Again only fires when the plate is the
    // top screen. Present it that way (the live flight state's empty stack would claim false).
    if (state.ui) state.ui.screenStack = ['crucibleResults'];
    const result = mountScreen(debrief, { ctx: { state }, registryGet: name => name === 'survivalResults' ? owner : null });
    // 2c868b8e75 added the Again readback (arena · hull · rules) beside the word; the
    // button's accessible name stays exactly 'Play again' (aria-label), its textContent no longer is.
    click(result, b => b.attributes?.['aria-label'] === 'Play again' || b.textContent === 'Play again');
    await flyAndLose(launchRequest(result));
  } finally {
    lane.shutdown();
    door.dispose();
    debrief.dispose();
    clearCrucibleSetup();
    resetMeta();
  }
});
