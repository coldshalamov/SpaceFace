import assert from 'node:assert/strict';
import test from 'node:test';
import { economy } from '../src/systems/economy.js';
import { SAVE_JOURNAL_EVENT } from '../src/save/saveDirtyJournal.js';
import { decodeSaveEnvelopeText } from '../src/save/saveWorker.js';
import { checkpointFlight, takeCheckpointTow } from './helpers/checkpoint-flight.mjs';

function slicedFlight(t) {
  const flight = checkpointFlight(t, [economy]);
  const { save, state, sim } = flight;
  const tasks = [];
  save._scheduleAutosaveWork = callback => tasks.push(callback);
  const stock = sim.registry.get('economy').ensureMarket('station_helios');
  state.aceMemory ??= {};
  state.aceMemory.ledger = [{ alias: 'Lockjaw', sightings: 1 }];
  const cargo = takeCheckpointTow(flight);
  const player = state.entities.get(state.playerId);
  assert.equal(save.requestAutosave('undock', { force: true }), true);
  tasks.shift()();
  const capture = save._activeAutosaveJob.capture;
  function reachFinalTurn() {
    for (let n = 0; n < 100 && (capture.pending.length || capture.marketWork); n++) tasks.shift()();
    assert.ok(capture.cold.has('aceMemory'), 'memory captured before the physical tick');
    assert.ok(capture.markets.station_helios?.length);
  }
  async function finish() {
    while (tasks.length) await tasks.shift()();
    assert.equal(await save._lastSaveDurability, true);
    const raw = save._rawForBlobKey('sf.save.auto');
    const stored = JSON.parse((await decodeSaveEnvelopeText(raw)).text);
    const expected = save.serializeData();
    expected.meta.lastSavedAt = stored.data.meta.lastSavedAt;
    assert.equal(JSON.stringify(stored.data), JSON.stringify(expected), 'one tick in canonical key order');
    return stored;
  }
  return { ...flight, stock, tasks, capture, cargo, player, reachFinalTurn, finish };
}

test('the final tick owns drift, target state, playtime, journal and in-place quote repairs', async t => {
  const h = slicedFlight(t);
  h.reachFinalTurn();
  const { state, save, capture, player, stock } = h;
  const cid = Object.keys(stock)[0];
  stock[cid].stock += 1;
  stock[cid].dents = [{ t: state.simTime, q: -4 }];
  state.tick++;
  state.meta.playtimeS++;
  player.pos.x += 400;
  h.cargo.title = 'Tow on final approach';
  state.aceMemory.ledger[0].sightings++;
  save.recordDirty(SAVE_JOURNAL_EVENT.PLAYER, { id: state.playerId });
  const stored = await h.finish();
  assert.equal(capture.snapshotBoundary.tick, state.tick);
  assert.equal(capture.snapshotBoundary.throughSequence, save._dirtyJournal.sequence);
  assert.equal(save._dirtyJournal.pending, 0);
  assert.equal(stored.playtimeS, state.meta.playtimeS);
  assert.equal(stored.data.entities.player.pos.x, player.pos.x);
  assert.equal(stored.data.aceMemory.ledger[0].sightings, 2);
  assert.deepEqual(stored.data.economy.markets.station_helios[0][4], [state.simTime, -4]);
});

test('a sector crossing and a dock each discard pending station work', async t => {
  const h = slicedFlight(t);
  h.reachFinalTurn();
  const first = h.capture.markets;
  h.state.world.currentSectorId = 'sector_ceres_belt';
  h.tasks.shift()();
  h.reachFinalTurn();
  assert.notEqual(h.capture.markets, first);
  const second = h.capture.markets;
  h.state.ui.docked = true;
  h.state.ui.dockedStationId = 'station_ceres';
  h.tasks.shift()();
  h.reachFinalTurn();
  assert.notEqual(h.capture.markets, second);
  h.state.aceMemory.ledger[0].sightings = 7;
  const stored = await h.finish();
  assert.equal(stored.data.aceMemory.ledger[0].sightings, 7, 'unstamped memory mutation is still caught');
});
