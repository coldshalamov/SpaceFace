// The fleet board and the tech tree print prices and shortfalls whole, the drone shop sells each machine on
// its own terms, and the income strip is a readout whose types add up to its total.
import test from 'node:test';
import assert from 'node:assert/strict';

import { DRONES, TRADERS } from '../src/data/automation.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { automationNextAction, automationScreen, describeAutomationPurchase } from '../src/ui/screens/automationPanel.js';
import { describeTechNodeReadiness } from '../src/ui/screens/techTree.js';
import { installDom } from './helpers/mini-dom.mjs';

function gameState({ credits = 1e6, automation = {}, nodes = [] } = {}) {
  const state = createGameState(4242);
  state.player.credits = credits;
  state.player.researchedNodes = nodes;
  Object.assign(state.automation, automation);
  return state;
}

/** The mounted board, with the cards of the named tabs drawn into it. */
function board(t, state, ...tabs) {
  const dom = installDom();
  t.after(() => dom.restore());
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  const screen = Object.create(automationScreen);
  screen.refresh = () => {};
  screen.mount(root, { state, bus: createBus() });
  screen._syncHeader();
  for (const tab of tabs) screen[tab](root.querySelector('[data-body]'));
  return root;
}

test('a shortfall is the exact amount still to earn, on the fleet board and the tech tree', () => {
  const trader = TRADERS[0];
  const state = gameState({ credits: 0, nodes: ['tech_autonomous_fleets'] });
  const buy = describeAutomationPurchase('trader', { ...trader, hireCost: 10499 }, state);
  assert.equal(buy.label, 'Need 10,499 cr');
  assert.match(buy.title, /costs 10,499 cr\. You need 10,499 more credits\./);

  state.player.credits = 10498.6;
  assert.equal(describeAutomationPurchase('trader', { ...trader, hireCost: 10499 }, state).label, 'Need 1 cr',
    'a part credit short is never "Need 0 cr"');

  state.player.credits = 10499;
  assert.equal(describeAutomationPurchase('trader', { ...trader, hireCost: 10499 }, state).label, 'Hire 10,499 cr');

  const node = { id: 'tech_probe', name: 'Probe', prereqs: [], cost: { credits: 10499, rp: 0 } };
  const readiness = describeTechNodeReadiness(node, gameState({ credits: 0 }), [node]);
  assert.match(JSON.stringify(readiness), /10,499 cr/);
});

test('the drone shop recommends one starter, and only to a player with no drone', (t) => {
  const notes = (automation) => {
    const state = gameState({ automation });
    state.player.droneTierCap = DRONES.length;
    return board(t, state, '_renderDrones').querySelectorAll('.au-shop--drones').map((card) => card.querySelector('.au-note').textContent);
  };

  const first = notes({});
  assert.equal(first.length, DRONES.length);
  assert.deepEqual(first.map((note) => /first asset/i.test(note)), [true, false, false, false]);
  assert.deepEqual(first.slice(1), DRONES.slice(1).map((def) => def.note));

  const later = notes({ drones: [{ id: 'd1', defId: 'drone_mk1', status: 'mining', ratePerMin: 100 }] });
  assert.deepEqual(later, DRONES.map((def) => def.note), 'an owner reads what each machine is for');
  assert.equal(new Set(later).size, DRONES.length, 'each machine has its own line');
});

test('the income strip is a readout: every type prints its rate and they add up to the total', (t) => {
  const state = gameState({
    automation: {
      drones: [{ id: 'd1', defId: 'drone_mk1', status: 'mining', ratePerMin: 100 },
        { id: 'd2', defId: 'drone_mk1', status: 'mining', ratePerMin: 50 }],
      traders: [{ id: 't1', defId: TRADERS[0].id, status: 'enroute', ratePerMin: -20 }],
      outposts: [{ id: 'o1', defId: 'outpost_habhub', status: 'producing', ratePerMin: 720 }],
    },
  });
  const flow = board(t, state).querySelector('[data-flow]');
  const read = (kind) => flow.querySelector(`[data-node="${kind}"] .au-node__t`).querySelectorAll('b, i')
    .map((node) => node.textContent);
  assert.deepEqual(read('drones'), ['150', '2 drones']);
  assert.deepEqual(read('traders'), ['-20', '1 trader']);
  assert.deepEqual(read('outposts'), ['720', '1 outpost']);
  assert.equal(flow.querySelector('[data-node="fleet"]'), null, 'escorts earn nothing, so they have no place in it');
  assert.deepEqual(read('purse'), ['850', 'before upkeep']);
});

const HUB = { id: 'o1', defId: 'outpost_habhub', status: 'producing', ratePerMin: 720 };

test('the dial is the share of the income you keep, and no ceiling is left in it', (t) => {
  const dial = (automation) => {
    const root = board(t, gameState({ automation }));
    return { kept: 100 - Number(root.querySelector('[data-gaugefill]').style.strokeDashoffset),
      spent: parseFloat(root.querySelector('[data-gaugeghost]').style.strokeDasharray) };
  };
  assert.deepEqual(dial({}), { kept: 0, spent: 0 }, 'no machines, an empty dial');
  const one = dial({ outposts: [HUB] });
  assert.ok(Math.abs(one.kept - 87.5) < 0.1 && Math.abs(one.spent - 12.5) < 0.1, '90 of 720 goes to upkeep');
  assert.deepEqual(dial({ outposts: [HUB, { ...HUB, id: 'o2' }] }), one, 'a bigger fleet on the same terms reads the same');
  assert.deepEqual(dial({ outposts: [{ ...HUB, ratePerMin: 10 }] }), { kept: 0, spent: 100 }, 'upkeep eats it all');
});

test('a machine that has stopped earns nothing, is named first, and its key is the act that restarts it', (t) => {
  const state = gameState({ automation: {
    drones: [{ id: 'd1', defId: 'drone_mk1', status: 'mining', ratePerMin: 100 }],
    outposts: [{ ...HUB, status: 'distressed' }],
    accumulators: { upkeepDebt: 540 },
  } });
  const root = board(t, state);
  assert.equal(root.querySelector('[data-node="purse"] b').textContent, '100', 'its last rate is not income');

  const next = automationNextAction(state);
  assert.deepEqual([next.title, next.cta, next.action, next.targetRef, next.tab],
    ['Hab Hub has stopped: upkeep unpaid', 'Pay 540 cr', 'resumeOutpost', 'o1', 'outposts']);

  state.player.credits = 40;
  const short = automationNextAction(state);
  assert.match(short.body, /It owes 540 cr\. You need 500 cr more\./);
  assert.deepEqual([short.action, short.tab], ['switchTab', 'outposts'], 'a key that would be refused is not offered');
});

test('the board opens where something has stopped, and never offers a key to the tab already open', (t) => {
  const state = gameState({ automation: {
    drones: [{ id: 'd1', defId: 'drone_mk1', status: 'distressed', ratePerMin: 100 }], outposts: [HUB] } });
  const dom = installDom();
  t.after(() => dom.restore());
  const bar = (tab) => {
    const screen = Object.create(automationScreen);
    screen._ctx = { state }; screen._tab = tab; screen._cycleNote = '';
    const host = dom.document.createElement('div');
    screen._renderOperationsBoard(host);
    return host.querySelector('.au-cta');
  };
  assert.equal(bar('drones'), null);
  assert.equal(bar('outposts').dataset.act, 'switchTab');
});

test('nothing on the board poses as a control: every button acts on the fleet, a tab or the screen', (t) => {
  const state = gameState({ nodes: ['tech_autonomous_fleets', 'tech_outpost_charter'] });
  state.player.ownedShips = [{ defId: 'ship_mule' }, { defId: 'ship_mule' }];
  state.player.activeShipIndex = 0;
  const root = board(t, state, '_renderDrones', '_renderTraders', '_renderOutposts', '_renderFleet');
  assert.equal(root.querySelector('[data-flow]').querySelectorAll('button').length, 0);
  const verbs = new Set(root.querySelectorAll('.au-shop button').map((button) => button.dataset.act));
  assert.deepEqual([...verbs].sort(), ['assignFleet', 'buildOutpost', 'buyDrone', 'hireTrader']);
});

test('upkeep is worded one way on every shop card', (t) => {
  const root = board(t, gameState(), '_renderDrones', '_renderTraders', '_renderOutposts');
  const upkeep = root.querySelectorAll('.au-shop .meta span').map((span) => span.textContent)
    .filter((text) => text.startsWith('upkeep'));
  assert.ok(upkeep.length > DRONES.length);
  for (const text of upkeep) assert.match(text, /^upkeep \d+ per minute$/);
});
