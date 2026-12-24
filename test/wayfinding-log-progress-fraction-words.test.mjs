import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { CAL_DAY_S } from '../src/data/worldCalendar.js';
import { missions } from '../src/systems/missions.js';
import { addCargo } from '../src/systems/cargo.js';
import { missionLogScreen } from '../src/ui/screens/missionLog.js';
import { installDom } from './helpers/mini-dom.mjs';

const ore = 'cmdty_ore_iron';
const dock = 'station_ceres';
function order(id, type = 'cargo_delivery') {
  return {
    id, type, title: 'Ore order ' + id, status: 'active', params: { qty: 5, cmdtyId: ore },
    stationId: 'station_helios', factionId: 'faction_dmc', reward_cr: 100,
    destStationId: dock, destSectorId: 'sector_ceres_belt',
    objectiveProgress: 0, objectiveTarget: 5, targetEntityIds: [],
  };
}

function openLog(t, active) {
  const { document, restore } = installDom();
  t.after(restore);
  document.createDocumentFragment = () => document.createElement('div');
  const createNS = document.createElementNS;
  document.createElementNS = undefined; // No SVG layout while mounting under Node.
  const state = createGameState(4242);
  const bus = createBus();
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  state.simTime = 2 * CAL_DAY_S;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 120 };
  state.missions.active = active;
  state.ui.screenStack = ['missionLog'];
  const owner = Object.create(missions);
  owner.init({ state, bus, helpers: { voice: { say() {} } }, registry: { get: () => null } });
  if (active.length) bus.emit('ui:trackMission', { missionId: active[0].id });
  const root = document.createElement('div');
  document.body.appendChild(root);
  const log = Object.create(missionLogScreen);
  log._offs = [];
  log.mount(root, { state, bus });
  t.after(() => log.dispose());
  return { state, bus, log, root, document, createNS };
}

test('a partial trade updates the active dial, return selects the tracked row without pinning it again', t => {
  const job = order('sale', 'bulk_trade');
  const second = order('freight');
  delete second.objectiveTarget;
  const { state, bus, log, root, document, createNS } = openLog(t, [job, second]);
  const sell = qty => bus.emit('economy:tradeCompleted', { side: 'sell', stationId: dock, commodityId: ore, qty });
  sell(3);
  assert.equal(root.querySelector('.orr-mdial__w').textContent, '3 of 5');
  assert.match(root.querySelector('.orr-mdial').getAttribute('aria-label'), /60% complete, 3 of 5/);
  log._listEl.querySelectorAll('.k-row')[1].click();
  assert.equal(root.querySelector('.orr-mdial'), null, 'a job with nothing to count and no clock has no dial');
  let repins = 0;
  bus.on('ui:trackMission', () => { repins++; });
  const jump = root.querySelector('.sf-mlog-jump');
  const hang = log._hangEl;
  hang.clientHeight = 300;
  hang.getBoundingClientRect = () => ({ top: 40, bottom: 340 });
  hang.style.removeProperty = () => {};
  document.createElementNS = createNS;
  log._trackedRow.getBoundingClientRect = () => ({ top: 65, bottom: 115 });
  log._fadeOnRow();
  assert.equal(jump.hidden, true);
  log._trackedRow.getBoundingClientRect = () => ({ top: -40, bottom: 10 });
  log._fadeOnRow();
  assert.equal(jump.hidden, false);
  document.createElementNS = undefined;
  jump.click();
  assert.equal(document.activeElement.dataset.id, job.id);
  assert.equal(root.querySelector('.orr-mdial__w').textContent, '3 of 5');
  assert.equal(repins, 0);
  assert.equal(state.ui.trackedMissionId, job.id);
  sell(2);
  assert.equal(state.missions.receipts[0].missionId, job.id);
  assert.equal(jump.hidden, true);
});

test('the fourth docked delivery folds only older receipts under the latest settlement day', t => {
  const { state, bus, root } = openLog(t, []);
  const titles = () => root.querySelectorAll('.sf-mlog-receipt-title').map(node => node.textContent);
  function deliver(id) {
    state.missions.active.push(order(id));
    addCargo(state, ore, 5);
    bus.emit('dock:docked', { stationId: dock });
    assert.equal(state.missions.receipts[0].missionId, id);
  }
  for (const id of ['A', 'B', 'C']) deliver(id);
  assert.deepEqual(titles(), ['Ore order C', 'Ore order B', 'Ore order A']);
  state.simTime += CAL_DAY_S;
  deliver('D');
  assert.deepEqual(titles(), ['Ore order D']);
  assert.match(root.querySelector('.sf-mlog-section-comp').textContent, /Day 3/);
  const toggle = root.querySelector('[aria-controls="sf-mlog-completed-list"]');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  toggle.click();
  assert.deepEqual(titles(), ['Ore order D', 'Ore order C', 'Ore order B', 'Ore order A']);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  toggle.click();
  assert.deepEqual(titles(), ['Ore order D']);
});
