// SHIFT-57 — the retry card never sends a pilot to a machine their room does not have.
//
// The Bruiser Brawler's counter closes "...or lead it into crushers", which is the Foundry's own
// machinery. After losing to a Bruiser in Cryo Drift the card must name Cryo's hazard instead,
// and a room with no hazard table must not name one at all. The Foundry line is unchanged.
// The live half drives the real defeat receipt, the real queue and the real wave-start edge.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { buildDefeatReceipt } from '../src/combat/playerDefeat.js';
import { swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { clearCrucibleSetup } from '../src/ui/crucibleLaunch.js';
import {
  mountSwarmTeaching,
  queueSwarmRetryCounter,
  resetSwarmTeachingSession,
  swarmRetryCounterLine,
} from '../src/ui/swarmTeaching.js';
import { SWARM_CHARACTER_SHEET } from '../src/data/swarmCharacter.js';
import { installDom } from './helpers/mini-dom.mjs';

const bruiser = SWARM_CHARACTER_SHEET.find((row) => row.enemyId === 'bruiser_brawler');
const raider = SWARM_CHARACTER_SHEET.find((row) => row.enemyId === 'tether_control_raider');

test('the Foundry keeps the Bruiser line word for word', () => {
  assert.equal(bruiser.counter, 'Sidestep the charge and let it ram its pack, or lead it into crushers.');
  assert.equal(swarmRetryCounterLine(bruiser, 'helios_core'), bruiser.counter);
});

test('another room closes the line on its own hazard, or on nothing', () => {
  assert.equal(swarmRetryCounterLine(bruiser, 'cryo_drift'),
    'Sidestep the charge and let it ram its pack, or lead it into the heat core.');
  // Lagrange's first hazard is its gravity core; the shield bell protects, so it is never "led into".
  assert.equal(swarmRetryCounterLine(bruiser, 'lagrange_crucible'),
    'Sidestep the charge and let it ram its pack, or lead it into the gravity core.');
  // Rooms with no hazard table end at the stem, and an unknown room never invents one.
  for (const arenaId of ['the_hive', 'storm_lattice', 'asteroid_mill', 'cinder_sluice', 'no_such_room', undefined]) {
    const line = swarmRetryCounterLine(bruiser, arenaId);
    assert.equal(line, 'Sidestep the charge and let it ram its pack.', String(arenaId));
    assert.doesNotMatch(line, /crusher/i);
  }
});

test('counters that never named a machine are untouched in every room', () => {
  for (const row of SWARM_CHARACTER_SHEET) {
    if (row.enemyId === 'bruiser_brawler') continue;
    for (const arenaId of ['helios_core', 'cryo_drift', 'the_hive']) {
      assert.equal(swarmRetryCounterLine(row, arenaId), row.counter, `${row.enemyId} in ${arenaId}`);
    }
  }
  assert.equal(swarmRetryCounterLine(raider, 'cryo_drift'), raider.counter);
  assert.equal(swarmRetryCounterLine(null, 'cryo_drift'), '');
});

function lostTo(t, lootTableId, arenaId) {
  const { document, restore } = installDom();
  const state = createGameState(42);
  state.playerId = 1;
  const player = { id: 1, type: 'ship', pos: { x: 0, z: 0 }, data: { defId: 'ship_kestrel' } };
  state.entities.set(1, player);
  state.entities.set(2, { id: 2, type: 'ship', pos: { x: 40, z: 0 }, data: { lootTableId } });
  const setup = swarmPlaySetup({ seed: 42, arenaId });
  const result = { ruleset: 'swarm', seed: 42, arenaId: setup.arenaId, wave: 9, outcome: 'defeat',
    defeat: buildDefeatReceipt(state, player, 2) };
  state.ui.screenStack = ['crucibleResults'];
  state.run = { ...result, kind: 'survival', phase: 'ended' };
  const bus = createBus();
  const lane = mountSwarmTeaching({ state, bus });
  t.after(() => {
    lane.destroy();
    resetSwarmTeachingSession();
    clearCrucibleSetup();
    restore();
  });
  queueSwarmRetryCounter(result, setup);
  state.run = { kind: 'survival', ruleset: 'swarm', seed: setup.seed, arenaId: setup.arenaId, wave: 1, phase: 'active' };
  bus.emit('run:started', { kind: 'survival', ruleset: 'swarm', seed: setup.seed });
  // A pilot who reached round nine has had a ship stick, so the Rope's lesson does not take the glass first.
  bus.emit('haul:grew', { count: 1, coreId: 3, memberId: 4, x: 0, z: 0, radius: 10, lumpRadius: 20, word: '', victimId: 4 });
  bus.emit('run:waveStarted', { wave: 1 });
  return { lane };
}

test('live: losing to a Bruiser in Cryo Drift shows Cryo\'s hazard, not crushers', (t) => {
  const { lane } = lostTo(t, 'bruiser_brawler', 'cryo_drift');
  assert.deepEqual(lane.liveIds(), ['swarm:round:1']);
  const text = lane.laneEl().textContent;
  assert.match(text, /Bruiser Brawler/);
  assert.match(text, /lead it into the heat core/);
  assert.doesNotMatch(text, /crusher/i);
});

test('live: the same loss in the Foundry still reads crushers', (t) => {
  const { lane } = lostTo(t, 'bruiser_brawler', 'helios_core');
  assert.match(lane.laneEl().textContent, /lead it into crushers/);
});
