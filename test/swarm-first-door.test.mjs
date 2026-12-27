// First-time pilots get quick launch and direct access to the loadout.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { installPageProfile } from '../src/save/store/saveFileStore.js';
import { clearCrucibleSetup, lastCrucibleSetup, swarmDoorIsFirst } from '../src/ui/crucibleLaunch.js';
import { crucibleResultsScreen, crucibleScreen, SWARM_FRONT_PITCH } from '../src/ui/screens/crucible.js';
import {
  emptyCrucibleProfile,
  loadCrucibleMeta,
  saveCrucibleMeta,
  settleCrucibleRun,
  useCrucibleMetaStorage,
  writeSwarmResume,
} from '../src/systems/survivalRecords.js';
import { pumpUiFrame, resetUiFrameClockForTests } from '../src/ui/uiFrameClock.js';
import { installDom } from './helpers/mini-dom.mjs';

function memoryStorage() {
  const rows = new Map();
  return { getItem: (key) => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, String(value)), removeItem: (key) => rows.delete(key) };
}

/** The real Swarm door, arrived at the way the screen manager does it: mount, then show. */
function arrive(t, { mutate = null, resume = false } = {}) {
  clearCrucibleSetup();
  useCrucibleMetaStorage(memoryStorage());
  const profile = loadCrucibleMeta();
  if (mutate) mutate(profile);
  saveCrucibleMeta(profile);
  if (resume) {
    assert.equal(writeSwarmResume({
      wave: 5, seed: 4242, arenaId: 'helios_core', ruleset: 'swarm',
      ship: { defId: 'ship_kestrel', loadout: [] }, run: { wave: 4, credits: 40 },
    }), true);
  }
  const { document, restore } = installDom();
  document.addEventListener = (...args) => document.body.addEventListener(...args);
  document.removeEventListener = (...args) => document.body.removeEventListener(...args);
  const createElement = document.createElement.bind(document);
  document.createElement = (tag) => {
    const node = createElement(tag);
    node.append = (...children) => {
      for (const child of children) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    };
    node.prepend = (child) => node.insertBefore(child, node.firstChild);
    node.removeChild = (child) => {
      node.childNodes.splice(node.childNodes.indexOf(child), 1);
      child.parentNode = null;
      return child;
    };
    node.replaceChild = (child, previous) => { previous.replaceWith(child); return previous; };
    node.replaceChildren = (...children) => {
      for (const child of [...node.childNodes]) node.removeChild(child);
      node.append(...children);
    };
    return node;
  };
  const root = document.createElement('div');
  document.body.appendChild(root);
  const screen = Object.create(crucibleScreen);
  const events = [];
  const bus = { emit(name) { events.push(name); }, on() {}, off() {}, once() {} };
  t.after(() => {
    screen.dispose?.();
    restore();
    useCrucibleMetaStorage(null);
    clearCrucibleSetup();
  });
  const ctx = { state: createGameState(4242), bus, registry: { get: () => null } };
  screen.mount(root, ctx);
  screen.onShow();
  const $ = (selector) => root.querySelector(selector);
  const pick = (id) => [...root.querySelectorAll('.sf-play-pick')].find((node) => node.dataset.pick === id);
  const press = (key) => {
    for (const fn of $('.sf-play').listeners.keydown) fn({ key, preventDefault() {}, stopPropagation() {} });
  };
  // Nodes are compared with ===, never handed to an assertion formatter: a failure there walks the whole tree.
  const focused = (node, message) => assert.ok(document.activeElement === node, message
    || `focus is on "${document.activeElement?.className}", not "${node?.className}"`);
  const focusedPick = (node) => assert.ok(document.activeElement.closest('.sf-play-pick') === node,
    `focus is on "${document.activeElement?.className}", not the ${node?.dataset.pick} row`);
  return { document, root, screen, ctx, events, $, pick, press, focused, focusedPick };
}

const oneFinishedRun = (profile) => {
  profile.records.lifetime.runs = 1;
  profile.records.lifetime.deepestWave = 3;
};

/** What the first door leaves off the screen. */
function assertSimpleDoor(door) {
  const front = door.$('.sf-play');
  assert.equal(front.dataset.first, 'true');
  assert.equal(door.screen.stage().scene, 'held-world', 'the opaque pit owns the picture while the first arena warms');
  for (const selector of ['.sf-play__picks', '.sf-play__more', '.sf-play__practice']) {
    assert.equal(door.$(selector).hidden, true, `${selector} is not drawn`);
    assert.equal(door.$(selector).inert, true, `${selector} takes no input`);
  }
  assert.equal(door.$('.sf-play-ship').inert, true, 'the ship is scenery');
  assert.equal(door.$('.sf-door-goal').hidden, true, 'nothing to chase is named yet');
  door.focused(door.$('.sf-play__go'), 'Launch holds focus');
}

test('only a finished run ends the first visit; launches alone do not', () => {
  assert.equal(swarmDoorIsFirst(null), true);
  assert.equal(swarmDoorIsFirst({}), true);
  assert.equal(swarmDoorIsFirst(emptyCrucibleProfile()), true);
  assert.equal(swarmDoorIsFirst({ ...emptyCrucibleProfile(), runsStarted: 3 }), true);
  assert.equal(swarmDoorIsFirst({ records: { lifetime: { runs: 1 } }, history: [] }), false);
  assert.equal(swarmDoorIsFirst({ records: { lifetime: { runs: 0, deepestWave: 2 } }, history: [] }), false);
  assert.equal(swarmDoorIsFirst({ records: { lifetime: {} }, history: [{ outcome: 'defeat' }] }), false);
});

test('a new pilot can launch, choose a loadout or go back', (t) => {
  const door = arrive(t);
  assertSimpleDoor(door);
  assert.equal(door.$('.sf-play__title').textContent, 'Swarm');
  assert.equal(door.$('.sf-play__pitch').textContent, SWARM_FRONT_PITCH);
  assert.equal(door.$('.sf-play__go').getAttribute('aria-label'), 'Launch round 1');
  assert.equal(door.$('.sf-play__back').hidden, false);
  assert.ok(!door.$('.sf-play__resume'), 'no run to resume, no Resume word');
  // Only visible actions receive focus.
  door.press('ArrowUp');
  door.focused(door.$('.sf-play__go'), 'there is nothing above Launch');
  door.press('ArrowDown');
  door.focused(door.$('.sf-play__choose'));
  door.press('ArrowDown');
  door.focused(door.$('.sf-play__back'));
  // A request to repair a pick cannot strand focus on a row that is not drawn.
  for (const repair of ['gun', 'ship']) {
    door.screen._front.focus(repair);
    door.focused(door.$('.sf-play__go'));
  }
});

test('the first visit can select a Mule with its own gun and launch without a prior run', t => {
  const prior = installPageProfile(memoryStorage());
  t.after(() => installPageProfile(prior, { clearMemory: true }));
  const door = arrive(t);
  door.$('.sf-play__choose').click();
  assert.equal(door.$('.sf-play__choose').hidden, true);
  assert.equal(door.$('.sf-play-ship').inert, false);
  const rack = [...door.root.querySelectorAll('.sf-play-ship .k-word')];
  door.focused(rack.find(b => b.getAttribute('aria-pressed') === 'true'));
  rack.find(b => b.dataset.hull === 'ship_mule').click();
  assert.equal(door.pick('gun').hidden, false);
  assert.ok(swarmDoorIsFirst(loadCrucibleMeta()));
  door.$('.sf-play__go').click();
  assert.equal(lastCrucibleSetup().hullId, 'ship_mule');
  assert.equal(lastCrucibleSetup().loadout[0].defId, 'wpn_concussion_cannon_s');
});

test('the ship names and gauges are off both sheets on a first door, and the ship stays in the painted one', (t) => {
  const door = arrive(t);
  const sheet = (id) => door.document.getElementById(id).textContent;
  assert.ok(door.$('.sf-play-ship__hero img').src.includes('ship_kestrel'));
  assert.match(sheet('sf-pit-door-style'), /\[data-first="true"\] :is\([^)]*\.sf-play-ship__sheet, \.sf-play-ship__names\) \{ display:none !important;/);
});

test('runs started but never finished still get the simple door', (t) => {
  assertSimpleDoor(arrive(t, { mutate: (profile) => { profile.runsStarted = 3; } }));
});

test('Launch on the first door flies exactly what the full door flies with its picks untouched', (t) => {
  const launch = (options) => {
    const door = arrive(t, options);
    door.$('.sf-play__go').click();
    assert.equal(door.events.filter((name) => name === 'game:new').length, 1);
    const { seed, ...setup } = lastCrucibleSetup();
    assert.ok(seed > 0);
    return setup;
  };
  const full = launch({ mutate: oneFinishedRun });
  const first = launch();
  assert.deepEqual(first, full);
  assert.equal(first.arenaId, 'helios_core');
  assert.ok(first.loadout[0].defId, 'the default gun is mounted');
});

test('a resting hull demonstrates its move only while its door is active', t => {
  resetUiFrameClockForTests();
  t.after(resetUiFrameClockForTests);
  const door = arrive(t, { mutate: oneFinishedRun });
  const move = () => door.$('.sf-play-ship__move');
  let now = 0;
  const frames = n => { for (let i = 0; i < n; i++) pumpUiFrame(now += 50); };
  frames(50);
  assert.ok(!move(), 'reduced motion keeps the poster');
  door.$('.sf-play__more').click();
  door.document.documentElement.classList.remove('sf-reduce-motion');
  door.screen._showFront();
  frames(38);
  assert.ok(!move());
  frames(6);
  assert.ok(move());
  const buttons = [...door.root.querySelectorAll('.sf-play-ship .k-word')];
  const mule = buttons.find(button => button.dataset.hull === 'ship_mule');
  mule.click();
  assert.ok(!move(), 'a new choice has its own rest');
  frames(37);
  assert.ok(!move());
  frames(8);
  assert.ok(move());
  assert.equal(move().dataset.hull, 'ship_mule');
  door.$('.sf-play__more').click();
  frames(45);
  assert.ok(!move());
  door.screen._showFront();
  frames(45);
  assert.ok(move());
  door.$('.sf-play__go').click();
  assert.ok(door.events.includes('game:new'));
  frames(45);
  assert.ok(!move(), 'launch retires the scene even before onHide');
});

test('one settled run brings the choices back on the same door', (t) => {
  const door = arrive(t);
  assertSimpleDoor(door);
  const settled = settleCrucibleRun({
    result: {
      outcome: 'defeat', seed: 11, ruleset: 'swarm', arenaId: 'helios_core', wave: 2, deepestWave: 2, wavesCleared: 1,
      highestRoundEntered: 2, lastRoundCleared: 1, roundThreatBudget: 100, roundThreatResolved: 50, score: 500, credits: 10, bestChain: 2,
    },
    run: { kind: 'survival', ruleset: 'swarm', seed: 11, arenaId: 'helios_core' },
  });
  assert.ok(settled, 'the run settled');
  door.screen.onShow();

  assert.equal(door.$('.sf-play').dataset.first, 'false');
  for (const selector of ['.sf-play__picks', '.sf-play__more', '.sf-play__practice']) {
    assert.equal(door.$(selector).hidden, false, `${selector} is back`);
    assert.equal(door.$(selector).inert, false);
  }
  assert.equal(door.$('.sf-play-ship').inert, false);
  assert.equal(door.root.querySelectorAll('.sf-play-ship .k-word').length, 3, 'the three ship names');
  assert.equal(door.pick('gun').hidden, false);
  assert.equal(door.pick('difficulty').hidden, false);
  assert.equal(door.pick('arena').hidden, true, 'one open room is no choice');
  assert.equal(door.$('.sf-door-goal').hidden, false);
  door.focused(door.$('.sf-play__go'));
  // Up from Launch reaches the difficulty, then the gun: the undrawn room is skipped.
  door.press('ArrowUp');
  door.focusedPick(door.pick('difficulty'));
  door.press('ArrowUp');
  door.focusedPick(door.pick('gun'));
});

test('Change ship after a retired first run opens a door that has ships to change', (t) => {
  const door = arrive(t);
  assertSimpleDoor(door);
  // End run from pause: the plate reads Run ended, and nothing is written to the record.
  const retired = {
    outcome: 'aborted', stopReason: 'player_retired', ruleset: 'swarm', arenaId: 'helios_core', seed: 11,
    wave: 2, deepestWave: 2, kills: 4, durationS: 60, picks: [], damageTrail: [], defeat: null,
  };
  const results = Object.create(crucibleResultsScreen);
  t.after(() => results.dispose());
  const plate = door.document.body.appendChild(door.document.createElement('div'));
  const ctx = { ...door.ctx, registry: { get: (name) => (name === 'survivalResults' ? { lastResult: () => retired } : null) } };
  // The screen manager holds the results plate on top while it is up.
  ctx.state.ui.screenStack = ['crucibleResults'];
  results.mount(plate, ctx);
  const change = [...plate.querySelectorAll('button')].find((button) => button.dataset.action === 'hangar');
  assert.ok(change, 'the plate offers Change ship');
  change.click();
  assert.ok(door.events.includes('ui:pushScreen'), 'the press leaves for the door');
  assert.equal(swarmDoorIsFirst(loadCrucibleMeta()), true, 'the retired run is still no finished run');
  door.screen.onShow();
  assert.equal(door.$('.sf-play').dataset.first, 'false');
  assert.equal(door.$('.sf-play-ship').inert, false);
  assert.equal(door.pick('gun').hidden, false);
});

// Down from Launch: the first door goes straight to Resume, the full door passes More on the way.
for (const [name, mutate, downs] of [['the first door', null, 1], ['the full door', oneFinishedRun, 2]]) {
  test(`a run to resume is offered on ${name}`, (t) => {
    const door = arrive(t, { mutate, resume: true });
    const resume = door.$('.sf-play__resume');
    assert.ok(resume);
    assert.equal(resume.hidden, false);
    assert.match(resume.textContent, /Resume round 5/);
    for (let i = 0; i < downs; i += 1) door.press('ArrowDown');
    door.focused(resume);
  });
}
