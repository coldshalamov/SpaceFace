import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { combat } from '../src/systems/combat.js';
import { loadCrucibleMeta, saveCrucibleMeta, resetCrucibleMetaForTests, recordKey, settleCrucibleRun } from '../src/systems/survivalRecords.js';
import { saucerFlightAvailable } from '../src/data/swarmCrossover.js';
import { requestCrucibleRun, buildSwarmAgainRequest, crucibleSetupFor } from '../src/ui/crucibleLaunch.js';
import { applySandboxSetup } from '../src/ui/sandbox/sandboxSetup.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { ships, shipyardPurchaseQuote } from '../src/systems/ships.js';
import { recoveryCostQuote } from '../src/combat/playerDefeat.js';
import { battle } from '../src/systems/battle.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import { createBroodWaves } from '../src/systems/swarmBroodWaves.js';

function settle(wavesCleared, practice = false) {
  const run = { ruleset: 'swarm', arenaId: 'helios_core', seed: 70 + wavesCleared, telemetry: {}, practice };
  return settleCrucibleRun({ run, result: { ...run, wave: wavesCleared + 1, wavesCleared,
    outcome: 'defeat', endedAt: 'end' + wavesCleared, runId: 'k' + wavesCleared } });
}
function scene() {
  resetCrucibleMetaForTests();
  const state = createGameState(23), bus = createBus();
  const registry = new Map();
  const ctx = { state, bus, registry, helpers: {} };
  for (const sys of [ships, runSession, survivalRun, survivalResults]) {
    const owner = Object.create(sys);
    registry.set(sys.name, owner);
    owner.init(ctx);
    owner.newGame?.();
  }
  return ctx;
}

for (const ending of ['departure', 'retire', 'death']) test('one off-book flight through launch and ' + ending, () => {
  const ctx = scene();
  const { bus, state, registry } = ctx;
  settle(10, true);
  settle(4);
  assert.equal(saucerFlightAvailable(loadCrucibleMeta()), false);
  settle(5);
  settle(2);
  assert.ok(saucerFlightAvailable(loadCrucibleMeta()));
  const setup = crucibleSetupFor({ seed: 42, starterId: 'ricochet_runner' });
  assert.ok(requestCrucibleRun(bus, setup));
  const before = loadCrucibleMeta();
  let cfg;
  bus.on('game:new', opts => { cfg = opts.crucibleSetup; });
  const trial = { saucerFlight: true, seed: 43 };
  assert.ok(requestCrucibleRun(bus, trial));
  assert.equal(cfg.shipId, 'ship_saucer');
  assert.equal(cfg.practice, true);
  assert.deepEqual(cfg.survivalSetup.loadout, []);
  state.mode = 'loading';
  const launched = applySandboxSetup(ctx, cfg);
  assert.equal(launched.ok, true, launched.reason);
  bus.emit('run:openingPrepareRequested', {});
  assert.equal(state.run.phase, 'active');
  const director = registry.get('survivalRun');
  director.update(1/60);
  assert.deepEqual(loadCrucibleMeta(), before);
  state.mode = 'flight';
  director.update(1/60);
  bus.emit('run:awardRequested', { credits: 900, xp: 500, score: 800 });
  assert.equal(state.run.credits + state.run.xp + state.run.score, 0);
  assert.equal(requestCrucibleRun(bus, trial), false);
  if (ending === 'departure') {
    for (let i = 1; i < 1799; i++) director.update(1/60);
    assert.equal(state.run.phase, 'active');
    assert.ok(state.run.telemetry.discharge);
    director.update(1/60);
  } else if (ending === 'retire') bus.emit('run:retireRequested', { token: state.run.retireToken });
  else bus.emit('player:death', {});
  assert.equal(state.run.phase, 'ended');
  const result = registry.get('survivalResults').lastResult();
  assert.ok(result.saucerFlight);
  assert.equal(settleCrucibleRun({ result, run: state.run }), null);
  assert.equal(buildSwarmAgainRequest(null).setup.hullId, setup.value.hullId);
  assert.deepEqual(loadCrucibleMeta(), { ...before, crossover: { ...before.crossover, saucerFlown: true } });
});

test('Round 10 earns one Adventure issue. A sale returns no cash and replacements cost full price', () => {
  const { state, bus, registry } = scene();
  const id = 'ship_saucer';
  assert.equal(shipyardPurchaseQuote(state, id).listed, false);
  const earned = settle(10);
  assert.ok(earned.result.crossoverEarned.includes('hull:ship_saucer'));
  assert.equal(saucerFlightAvailable(loadCrucibleMeta()), false);
  const profile = loadCrucibleMeta();
  delete profile.crossover.earned['hull:ship_saucer'];
  saveCrucibleMeta(profile);
  assert.equal(shipyardPurchaseQuote(state, id).price, 0);
  const writer = registry.get('ships');
  const cash = [];
  bus.on('economy:grantCredits', p => cash.push(p.amount));
  bus.on('economy:chargeCredits', p => cash.push(-p.amount));
  assert.ok(writer.buyShip({ defId: id }));
  const owned = state.player.ownedShips.at(-1);
  assert.equal(recoveryCostQuote(id, { deductibleCr: 500 }, owned).coveredCostCr, 0);
  assert.ok(writer.sellShip(state.player.ownedShips.length - 1));
  assert.deepEqual(cash, []);
  assert.equal(shipyardPurchaseQuote(state, id).price, 1500000);
  state.player.credits = 1500000;
  assert.ok(writer.buyShip({ defId: id }));
  assert.deepEqual(cash, [-1500000]);
  assert.notEqual(recordKey({ hullId: id }), recordKey({ hullId: 'ship_kestrel' }));
});

await preloadBattleCore();

function discRoom() {
  const state = createGameState(9), bus = createBus();
  state.mode = 'flight'; state.simTime = 5;
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 9 }),
    { wave: 1, phase: 'active', telemetry: { saucerFlight: true } });
  const player = { id: state.nextEntityId++, type: 'ship', isPlayer: true, alive: true, hull: 900, hullMax: 900,
    radius: 11, mass: 520, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  state.playerId = player.id;
  state.entities.set(player.id, player); state.entityList.push(player);
  state.entityIndex = { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [] };
  const helpers = { routeCombatDamage: () => {} };
  battle.init({ state, bus, helpers, registry: { get: () => null } });
  const rows = helpers.broodRows;
  const waves = createBroodWaves({ ...rows, state: () => state, emit: (name, p) => bus.emit(name, p) });
  waves.prepareWave(state.run, 1);
  waves.spawnWave(state);
  const run = (s) => { for (let i = 0; i < s * 60; i++) {
    state.tick++; state.simTime += 1 / 60;
    player.pos.x += player.vel.x / 60; player.pos.z += player.vel.z / 60;
    waves.step(state);
    battle.update(1 / 60, state);
  } };
  const near = (r = Infinity) => rows.live().filter((b) => Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z) <= r).length;
  return { state, bus, helpers, player, rows, near, run };
}

test('one dense pack finds the disc at rest and in flight, and leaving bursts what is left', () => {
  const { state, player, near, run } = discRoom();
  run(3);
  assert.ok(near(165) > 25, `the pack is on the glass at rest: ${near(165)}`);
  let met = 0;
  for (const [x, z] of [[340, 0], [0, 340], [-340, 0], [0, -340]]) {
    player.vel = { x, z };
    for (let i = 0; i < 20; i++) { run(0.1); met = Math.max(met, near(165)); }
    assert.ok(met > 20, `flying ${x},${z} meets the pack: ${met}`);
    met = 0;
  }
  state.run.telemetry.discharge = true;
  player.vel = { x: 0, z: 0 };
  run(1);
  assert.equal(near(), 0);
});

test('a held beam cuts the mites on its line', () => {
  const { state, bus, helpers, player, rows, near, run } = discRoom();
  run(3);
  const before = near(), at = rows.live()[0].pos;
  state.combat = { beams: [{ ownerId: player.id, weaponId: 'wpn_saucer_death_ray', dmgType: 'energy',
    dpsThisTick: 6, from: { x: player.pos.x, z: player.pos.z },
    to: { x: player.pos.x + (at.x - player.pos.x) * 3, z: player.pos.z + (at.z - player.pos.z) * 3 } }] };
  combat._applyBeamDamage.call({ bus, helpers, registry: { get: () => null } }, state);
  run(0.1);
  assert.ok(near() < before, `${before} mites before the ray, ${near()} after`);
});
