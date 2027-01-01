// The first raid of a new Adventure is a robbery the pilot has time to see. It starts inside Helios'
// protected ring, which used to stand the raiders down a tenth of a second in.
import assert from 'node:assert/strict';
import test from 'node:test';

import { releaseBoundRaiderForRetaliation } from '../src/ai/ambientPredation.js';
import { orderRun } from '../src/ai/breakOff.js';
import { physics } from '../src/core/physics.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { actions } from '../src/systems/actions.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { makeEnemySpawnSpec } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { isFairGame } from '../src/systems/scannerReadModel.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { weapons } from '../src/systems/weapons.js';

const DT = 1 / 60;

test('a raider that breaks off flies away under power, not at the pace of its old wing slot', async () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', seed: 11,
    systems: [createTacticalAISystem(), actions, flightV3, aiPorts, weapons, physics] });
  try {
    const { state } = runtime;
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    state.settings.gameplay.aiBackend = 'sg06-tactical';
    state.input.actions ||= {};
    state.playerId = runtime.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player,
      fittings: [], pos: { x: 0, z: 0 }, rot: 0, team: 0, factionId: 'faction_free' })).id;
    const crew = [['wasp_swarmer', 200], ['reaver_pirate', 0], ['reaver_pirate', -60]].map(([type, z]) => {
      const spec = makeEnemySpawnSpec(type, 1, { x: 200, z },
        { motive: 'probe', engagementTrigger: 'authorized_hostile_spawn', zoneId: 'probe' });
      Object.assign(spec.data.ai, { roe: 'weapons_free', squadId: 'wing', encounterRole: 'raider' });
      spec.data.reinforcements = null;
      return runtime.spawn(spec);
    });
    assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
    for (let i = 0; i < 300; i++) runtime.step(DT);
    const pilot = state.entities.get(state.playerId);
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    for (const e of crew) {
      const away = { x: (e.pos.x - pilot.pos.x) / range(e), z: (e.pos.z - pilot.pos.z) / range(e) };
      orderRun(e, state, away, { reason: 'probe', leashRadius: 1800 });
    }
    for (let i = 0; i < 300; i++) runtime.step(DT); // time to turn round
    const from = crew.map(range);
    for (let i = 0; i < 300; i++) runtime.step(DT);
    for (const [i, e] of crew.entries()) {
      const pace = (range(e) - from[i]) / 5;
      assert.ok(pace > 60, `${e.data.defId} opens the gap at ${pace.toFixed(0)} WU/s`);
    }
  } finally {
    runtime.dispose();
  }
});

test('the opening raiders rob the barge inside the station ring until a patrol comes for them', { timeout: 600_000 }, async () => {
  const systemLookup = getNodeSystemFactoryTable();
  systemLookup.set('input', { name: 'input', init() {}, update() {}, destroy() {} });
  const runtime = await createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 8008,
    systemLookup, exclusions: ['input:no-op-headless'] });
  try {
    const { state, bus } = runtime;
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    state.settings.gameplay.aiBackend = 'sg06-tactical';
    state.settings.gameplay.tutorialHints = false;
    state.input.actions ||= {};
    state.player.credits = NEW_GAME.credits;
    const ships = runtime.getSystem('ships');
    ships.newGame();
    state.playerId = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, { team: 0, factionId: 'faction_free', isPlayer: true,
      player: state.player, fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules || []),
      pos: { x: 0, z: 0 }, rot: 0 })).id;
    ships.recomputeActiveShip?.();
    runtime.getSystem('world').newGame?.();
    runtime.getSystem('economy').newGame?.();
    runtime.getSystem('world').enterSector('sector_helios_prime', {});
    bus.emit('game:started', {});
    await runtime.getSystem('physics').prepareBackend(state, { reset: true });

    let raid = null;
    while (!raid && state.simTime < 180) {
      runtime.runTicks(1, DT);
      raid = Object.values(state.encounterDirector.live)
        .find(l => l.shapeId === 'opening_hauler_raid' && l.phase === 'conflict');
    }
    assert.ok(raid, 'the raid starts');
    const started = state.simTime;
    const crew = raid.ids.filter(id => raid.roles[id] === 'raider').map(id => state.entities.get(id));
    const barge = raid.ids.find(id => raid.roles[id] === 'hauler');
    assert.equal(crew.length, 3);
    for (const e of crew) assert.equal(isFairGame(e, 0, state), true, 'the pilot can see who the robbers are');
    let hits = 0;
    let quit = null;
    bus.on('combat:damage', p => {
      if (p.targetId === barge && p.origin?.kind === 'weapon' && crew.some(e => e.id === p.attackerId)) hits++;
    });
    bus.on('pirateDisengage:triggered', p => {
      if (!quit && p.memberIds?.some(id => crew.some(e => e.id === id))) quit = { after: state.simTime - started, reason: p.reason };
    });
    runtime.runTicks(20 * 60, DT);
    assert.equal(quit, null, 'nobody gives up in the first twenty seconds');
    for (const e of crew) assert.notEqual(e.data.ai.passive, true, 'the station ring does not stand them down');
    assert.ok(hits > 0, 'the barge is under fire');
    // The pilot draws the thief off. Its mates used to give up a second later, for no reason he could see.
    const thief = state.entities.get(raid.data.predationRaiderId);
    assert.equal(releaseBoundRaiderForRetaliation(state, thief, {}), true);
    runtime.runTicks(3 * 60, DT);
    for (const e of crew) assert.notEqual(e.data.ai.passive, true, 'the others keep at the robbery');
    while (!quit && state.simTime - started < 60) runtime.runTicks(1, DT);
    assert.equal(quit?.reason, 'lawful-patrol-nearby', 'left alone, they run when the patrol arrives');
    assert.ok(quit.after >= 30, `the pilot had ${quit.after.toFixed(0)} s to step in`);
  } finally {
    runtime.dispose?.();
  }
});
