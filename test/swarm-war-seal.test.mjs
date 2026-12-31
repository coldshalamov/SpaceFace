import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { getSystemEventModeScope } from '../src/sim/schedule.js';
import { factions } from '../src/systems/factions.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';

const sectorId = 'sector_helios_prime';
const pair = 'faction_reach:faction_scn';

for (const mode of ['swarm', null]) {
  test(`Swarm kills leave Helios and the next Adventure kill intact (dispatch ${mode ?? 'unscoped'})`, () => {
    const bus = createBus();
    const state = createGameState(4242);
    state.playerId = 1;
    state.world = { currentSectorId: sectorId, sectors: { [sectorId]: { owner: 'faction_reach' } } };
    state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
    bus.withInitModeScope(getSystemEventModeScope('factions'), () => factions.init({ state, bus, helpers: {} }));
    bus.setDispatchMode(mode);
    bus.emit('game:started', {});
    assert.ok(state.factions.faction_reach, 'arena faction data still initializes');
    state.conflicts[pair] = {
      tension: 90, state: 'war', playerLean: 0.4, momentum: 95,
      front: { frontKills: 0, blockade: 0, siege: 0, thrown: 0 },
    };
    const before = structuredClone(factions.serialize());
    const events = [];
    for (const name of ['conflict:frontAction', 'conflict:flip', 'toast']) {
      bus.on(name, p => events.push([name, p]));
    }
    const kill = { type: 'ship', id: 2, factionId: 'faction_reach', killerId: 1, witnessed: true };
    bus.emit('entity:killed', kill);
    bus.emit('entity:killed', { ...kill, id: 3, killerId: null,
      presentation: { cause: 'terrain_collision', playerCaused: true } });
    assert.deepEqual(events, []);
    assert.deepEqual(factions.serialize(), before);
    assert.equal(state.world.sectors[sectorId].owner, 'faction_reach');

    state.run.phase = 'ended';
    bus.setDispatchMode('flight');
    bus.emit('entity:killed', kill);
    assert.equal(state.world.sectors[sectorId].owner, 'faction_scn');
    assert.ok(events.some(([name, p]) => name === 'toast' && /HELIOS PRIME changes hands/i.test(p.text)));
  });
}

const DAY_SECONDS = 600;

test('a sealed run advances the clock without waking or banking campaign day ticks', () => {
  const sim = createSimulation({ seed: 17, systems: [factions], updateOrder: [] });
  sim.bus.emit('game:started', {});
  sim.state.factions.faction_reach.rep = -50;
  const ticks = [];
  sim.bus.on('day:tick', p => ticks.push({ ...p }));
  sim.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
  sim.state.simTime = DAY_SECONDS - SIM_DT / 2;
  sim.bus.emit('save:loaded', { slot: 'test' });
  sim.step(SIM_DT);
  assert.equal(sim.state.days, 1);
  sim.state.run.phase = 'refit';
  sim.state.simTime = DAY_SECONDS * 3;
  sim.step(SIM_DT);
  assert.equal(sim.state.days, 3);
  sim.state.run.phase = 'ended';
  sim.step(SIM_DT);
  assert.deepEqual(ticks, []);
  assert.equal(sim.state.factions.faction_reach.rep, -50);
  sim.state.simTime = DAY_SECONDS * 4;
  sim.step(SIM_DT);
  assert.equal(sim.state.factions.faction_reach.rep, -48);
  assert.deepEqual(ticks, [{ days: 4, elapsed: 1 }]);
});

test('an arena kill never wakes the law; an Adventure kill, or one outside a step, always does', () => {
  const law = Object.create(lawSecurity);
  let heard = 0;
  law._handleKilledAdjudication = () => { heard++; };
  const { bus } = createSimulation({ seed: 17, systems: [law], updateOrder: [] });
  const kill = { type: 'ship', id: 999, killerId: null };
  for (const [mode, calls] of [['swarm', 0], ['flight', 1], ['shipbreakingYard', 1], [null, 1]]) {
    heard = 0;
    bus.setDispatchMode(mode);
    bus.emit('entity:killed', kill);
    assert.equal(heard, calls, `dispatch ${mode ?? 'unscoped'}`);
  }
});
