import test from 'node:test';
import assert from 'node:assert/strict';
import { workerIntentLane } from './helpers/workerIntentLane.mjs';
import { fakeDom } from './helpers/fake-dom.mjs';
import { MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { requestCodexTab } from '../src/ui/codexRequests.js';
import { codexScreen } from '../src/ui/screens/codex.js';

test('reopening Ending Archive returns the filed manuscript to the visible Codex through the worker', async t => {
  assert.ok(MAIN_TO_SIM_BUS_EVENTS.has('ui:endingArchiveOpen'));
  assert.equal(KNOWN_UNFORWARDED_BUS_EVENTS.has('ui:endingArchiveOpen'), false);
  const { page, worker, flush } = await workerIntentLane(t);
  const { state, bus } = worker;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ashfall_reach';
  state.player.stats.smuggledValue = 5000;
  Object.assign(state.story, { beatIndex: 7, branch: 'free', endgameOffered: true,
    flags: { endgame: true, deep_reach_operation_complete: true, ashfall_visited: true,
      deep_reach_ashfall_docked: true, kurtz_desk_opened: true } });
  const archives = [];
  page.bus.on('endgame:archive', p => archives.push(p));
  bus.emit('ui:endgameChoose', { choice: 'B', confirm: true });
  await flush();
  assert.equal(archives.length, 1, 'drain the original filing before asking for a refresh');
  assert.equal(archives[0].choiceId, 'B');
  assert.ok(archives[0].transmission.length);

  // Keep the real Codex subscription and observe its refresh independently of layout.
  const previous = globalThis.document;
  const doc = globalThis.document = fakeDom();
  const codex = Object.create(codexScreen);
  t.after(() => { clearTimeout(codex._arriveTimer); globalThis.document = previous; });
  const renders = [];
  codex._render = () => renders.push(codex._activeTab);
  codex.mount(doc.createElement('div'), page);
  requestCodexTab('Archive');
  codex.onShow(page);
  renders.length = 0;
  page.bus.emit('ui:endingArchiveOpen');
  await flush();
  assert.equal(archives.length, 2);
  assert.deepEqual(archives[1], archives[0]);
  assert.deepEqual(renders, ['Archive']);
});
