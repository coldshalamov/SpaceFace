import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { loadCrucibleMeta, saveCrucibleMeta } from '../src/systems/survivalRecords.js';
import { createContractsScreen } from '../src/ui/station/screens/contracts.js';
import { installDom } from './helpers/mini-dom.mjs';

function press(target, key) {
  const ev = { target, key, preventDefault() {}, stopPropagation() {} };
  for (let node = target; node; node = node.parentNode) {
    for (const fn of node.listeners?.keydown || []) fn(ev);
  }
}

test('the Helios board reads a stored Swarm build and lets a pilot select and accept an episode without a pointer', async t => {
  const dom = installDom();
  const previous = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  t.after(() => {
    dom.restore();
    if (previous) globalThis.localStorage = previous;
    else delete globalThis.localStorage;
  });
  const profile = loadCrucibleMeta();
  profile.records.lifetime.bestBuild = 'Bankshot';
  saveCrucibleMeta(profile);
  const state = createGameState(47);
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  state.missions.boards = { station_helios: { slots: ['episode_yard_raid', 'episode_sluice_run'].map(id =>
    ({ id, kind: 'episode', type: 'episode', params: { episodeId: id } })) } };
  const ctx = { state, bus: createBus() };
  const screen = createContractsScreen(ctx);
  dom.document.body.appendChild(screen.el);
  t.after(() => screen.destroy?.());
  screen.onShow(ctx);
  const hint = screen.el.querySelector('[data-replay-standing-orders]');
  assert.match(hint.textContent, /Bankshot.*Swarm/);
  const rows = screen.el.querySelectorAll('[data-mid]');
  assert.equal(rows.length, 2);
  const first = [...rows].find(row => row.getAttribute('tabindex') === '0');
  first.focus();
  press(first, 'ArrowDown');
  const selected = dom.document.activeElement;
  assert.notEqual(selected.getAttribute('data-mid'), first.getAttribute('data-mid'));
  assert.equal(selected.getAttribute('aria-selected'), 'true');
  const accept = screen.el.querySelector('[data-accept]');
  assert.equal(accept.getAttribute('data-accept'), selected.getAttribute('data-mid'));
  assert.equal(accept.tagName, 'BUTTON');
  const intents = [];
  ctx.bus.on('ui:acceptMission', event => intents.push(event.missionId));
  globalThis.requestAnimationFrame = undefined; // Skip the cosmetic ring and drain in this DOM.
  accept.focus();
  press(accept, 'Enter');
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.deepEqual(intents, [selected.getAttribute('data-mid')]);
});
