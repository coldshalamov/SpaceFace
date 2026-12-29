import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { openStationDestination, postBarBounty } from '../scripts/lib/stationProbe.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { missions } from '../src/systems/missions.js';
import { missionPreflight } from '../src/ui/missionPreflight.js';
import { buildReply } from '../src/ui/station/barContacts.js';
import { buildConcourseDoors } from '../src/ui/station/concourseModel.js';

const stationId = 'station_coalition';

test('station probes wait for the intended dock, then enter through the active door or rail', async () => {
  const state = createGameState(4242);
  const clicks = [];
  const buttons = new Map();
  for (const door of buildConcourseDoors(state, stationId, null, { peopleTarget: 'bar' })) {
    for (const selector of [`[data-cc-door="${door.id}"]`, `.sx-dock [data-nav="${door.id}"]`]) {
      buttons.set(selector, {
        closest: () => null, getBoundingClientRect: () => ({ width: 100, height: 60 }),
        click: () => clicks.push(selector),
      });
    }
  }
  const app = { dataset: {}, querySelector: selector => buttons.get(selector) };
  let disposed = 0;
  const page = {
    async waitForFunction(fn, arg) {
      const read = runInNewContext(`(${fn})`, {
        window: { SF: { state, ctx: { screenManager: { top: () => 'station' } } } },
        document: { querySelector: sel => sel === '[data-screen="station"] .sx-app' ? app : null },
        getComputedStyle: () => ({ visibility: 'visible' }),
      });
      state.ui.docked = true;
      state.ui.dockedStationId = 'station_helios';
      assert.equal(read(arg), false);
      state.ui.dockedStationId = stationId;
      assert.equal(read(arg), false, 'the wrapper alone is not a station surface');
      app.dataset.operation = arg.destination === 'market' ? 'contracts' : 'concourse';
      const button = read(arg);
      assert.equal(read(arg), button);
      assert.equal(clicks.length, disposed, 'a late or repeated poll never acts on the station');
      return { asElement: () => button, dispose() { disposed++; delete app.dataset.operation; } };
    },
  };
  await openStationDestination(page, stationId, 'bar', 100);
  await openStationDestination(page, stationId, 'market', 100);
  assert.deepEqual(clicks, ['[data-cc-door="bar"]', '.sx-dock [data-nav="market"]']);
  assert.equal(disposed, 2);
  buttons.get('.sx-dock [data-nav="market"]').click = () => { throw new Error('door detached'); };
  await assert.rejects(openStationDestination(page, stationId, 'market', 100), /door detached/);
  assert.equal(disposed, 3);
});

test('Rook offers the posted job, refuses missing collateral and tracks the accepted replacement', async () => {
  const state = createGameState(4242), bus = createBus();
  const owner = Object.create(missions);
  owner.init({ state, bus, helpers: {}, registry: { get: () => null } });
  Object.assign(state.ui, { docked: true, dockedStationId: stationId });
  state.player.credits = 100;
  const laneRpc = (op, { method, offer }) => {
    assert.equal(op, 'missionsCall');
    assert.equal(method, 'postBoardOffer');
    return { ok: true, result: { ok: true, result: owner.postBoardOffer(offer) } };
  };
  const evaluate = (fn, arg) => runInNewContext(`(${fn})`, { window: { SF: { state, laneRpc } } })(arg);
  const page = { evaluate, waitForFunction: (fn, arg) => assert.equal(evaluate(fn, arg), true) };
  const ask = () => buildReply('bounty_hunter', 'bounties', { state, bus }, stationId,
    { id: 'rook', name: 'Rook', role: 'bounty_hunter', canonicalKey: 'rook' });
  await postBarBounty(page, false, 100);
  const blocked = ask();
  assert.match(blocked.text, /Probe Bounty/);
  assert.match(blocked.text, /1,200 cr/);
  assert.equal(missionPreflight(blocked.missionOffer, state).blocker, 'Need 500 cr collateral');
  assert.equal(owner.acceptMission(blocked.missionOffer.id), false);
  assert.equal(state.player.credits, 100);
  await postBarBounty(page, true, 100);
  const ready = ask().missionOffer;
  assert.equal(ready.id, 'bar_probe_ready_bounty');
  assert.equal(missionPreflight(ready, state).blocker, null);
  assert.equal(owner.acceptMission(ready.id), true);
  const tracked = state.missions.active.find(m => m.id === state.ui.trackedMissionId);
  assert.equal(tracked.sourceOfferId, ready.id);
  assert.equal(tracked.title, 'Ready Bar Bounty');
  assert.equal(state.player.credits, 100);
});

test('a refused worker posting cannot pass as a locally fabricated board', async () => {
  const page = { evaluate: () => ({ ok: true, result: { ok: true, result: { ok: false } } }) };
  await assert.rejects(postBarBounty(page, true, 100), /Bar board rejected bar_probe_ready_bounty/);
});
