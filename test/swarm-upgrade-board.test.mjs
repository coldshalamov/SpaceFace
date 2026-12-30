// Spending Scrap between runs: the five tiles on Run Over and the same five behind the door's
// Upgrades key. One press buys, the next press flies, and the ship that launches has the step.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { ownedUpgradeSteps, scrapBalance, swarmUpgradeRows } from '../src/data/swarmScrap.js';
import { loadCrucibleMeta, saveCrucibleMeta, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { clearCrucibleSetup, requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { crucibleResultsScreen, crucibleScreen } from '../src/ui/screens/crucible.js';
import { firstRoundUpgradeLine, leadUpgrade, scrapNote } from '../src/ui/swarmUpgradeBoard.js';
import { runShareSummary } from '../src/ui/screens/shareCode.js';
import { installDom } from './helpers/mini-dom.mjs';

let serial = 0;
const memory = () => {
  const rows = new Map();
  return { getItem: (key) => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, String(value)), removeItem: (key) => rows.delete(key) };
};
const defeat = (extra = {}) => ({
  outcome: 'defeat', stopReason: 'player_destroyed', ruleset: 'swarm', arenaId: 'helios_core', seed: 4242, wave: 4,
  deepestWave: 4, wavesCleared: 3, kills: 20, durationS: 200, score: 900, headline: 'Down.', picks: [],
  recordRules: { mode: 'swarm' }, endedAt: { tick: ++serial, simTime: serial }, ...extra,
});

/** A mounted screen over a wallet holding `scrap`, with one finished run behind it. */
function stage(t, screen, { scrap = 0, result = null } = {}) {
  clearCrucibleSetup();
  useCrucibleMetaStorage(memory());
  const profile = loadCrucibleMeta();
  profile.records.lifetime.runs = 5;
  profile.records.lifetime.deepestWave = 4;
  profile.scrap.earned = scrap;
  saveCrucibleMeta(profile);
  const { document, restore } = installDom();
  document.addEventListener = (...args) => document.body.addEventListener(...args);
  document.removeEventListener = (...args) => document.body.removeEventListener(...args);
  const root = document.createElement('div');
  document.body.appendChild(root);
  const events = [];
  const state = createGameState(4242);
  state.ui.screenStack = ['crucibleResults'];
  const bus = { emit: (name, payload) => events.push({ name, payload }), on() {}, off() {}, once() {} };
  const ctx = { state, bus, registry: { get: (name) => (name === 'survivalResults' ? { lastResult: () => result } : null) } };
  const setup = swarmPlaySetup({});
  requestCrucibleRun(bus, setup, setup.ruleset);
  events.length = 0;
  const mounted = Object.create(screen);
  mounted.mount(root, ctx);
  mounted.onShow?.();
  mounted._runOverOpenedAt = -1e9;
  t.after(() => { mounted.dispose?.(); restore(); useCrucibleMetaStorage(null); clearCrucibleSetup(); });
  const $ = (selector) => root.querySelector(selector);
  return { document, root, ctx, events, $, screen: mounted, bus,
    tile: (id) => [...root.querySelectorAll('.sf-upg__tile')].find((node) => node.dataset.upgrade === id),
    states: () => [...root.querySelectorAll('.sf-upg__tile')].map((node) => node.dataset.state),
    total: () => $('.sf-upg__total').querySelector('.sf-upg__n').textContent,
    launches: () => events.filter((event) => event.name === 'game:new'),
    focused: (node, note) => assert.ok(document.activeElement === node, `${note || ''} focus is on ${document.activeElement?.className}`) };
}
const arrow = (plate, node, key) => {
  let used = false;
  for (const fn of plate.listeners.keydown) fn({ key, target: node, preventDefault() { used = true; }, stopPropagation() {} });
  return used;
};

test('Run Over: one press buys, the change is said, and the next press flies with it', (t) => {
  const desk = stage(t, crucibleResultsScreen, { scrap: 1430, result: defeat({ scrapKept: 1430, scrapTotal: 1430 }) });
  const again = desk.$('.sf-runover__again'), plate = desk.$('.sf-runover__plate');
  desk.focused(again, 'Play again leads');
  assert.equal(desk.root.querySelectorAll('.sf-upg__tile').length, 5);
  assert.match(desk.$('.sf-upg__earned').textContent, /\+1,430/);
  assert.equal(desk.total(), '1,430');
  assert.deepEqual(desk.states(), ['buy', 'buy', 'buy', 'buy', 'short']);

  assert.ok(arrow(plate, again, 'ArrowUp'));
  desk.focused(desk.tile('hull'), 'Up reaches the buy the board points at');
  assert.ok(arrow(plate, desk.tile('hull'), 'ArrowRight'));
  desk.focused(desk.tile('guns'));
  // This page moves focus without announcing it; a browser fires the event.
  for (const fn of desk.tile('guns').listeners.focus) fn({});
  assert.match(desk.$('.sf-upg__say').textContent, /Your guns shoot faster/);
  assert.ok(arrow(plate, desk.tile('guns'), 'ArrowDown'));
  desk.focused(again);

  desk.tile('guns').click();
  assert.equal(scrapBalance(loadCrucibleMeta()), 930);
  assert.deepEqual(ownedUpgradeSteps(loadCrucibleMeta()), { guns: 1 });
  assert.equal(desk.total(), '930');
  assert.equal(desk.$('.sf-upg__say').textContent, 'Your guns now shoot 6% faster.');
  assert.equal(desk.tile('guns').querySelectorAll('.sf-upg__pip').filter((pip) => pip.dataset.on === 'true').length, 1);
  desk.focused(again, 'one press buys and hands back');

  again.click();
  assert.equal(desk.launches().length, 1);
  const run = { kind: 'survival', ruleset: 'swarm', telemetry: { startWave: 1, upgrades: { guns: 1 } } };
  assert.equal(firstRoundUpgradeLine({ ...run, telemetry: { startWave: 1, plainShip: true } }, 1), 'Plain ship. No upgrades.');
  assert.equal(firstRoundUpgradeLine(run, 2), '', 'only the first round says it');
  assert.equal(firstRoundUpgradeLine(run, 1), 'New: Faster Guns.');
  assert.equal(firstRoundUpgradeLine(run, 1), '', 'and only once');
});

test('Run Over: what costs too much says how far off it is and takes nothing', (t) => {
  const desk = stage(t, crucibleResultsScreen, { scrap: 120, result: defeat({ scrapKept: 120, scrapTotal: 120 }) });
  assert.deepEqual(desk.states(), ['short', 'short', 'short', 'short', 'short']);
  assert.equal(desk.tile('repair').querySelector('.sf-upg__price').textContent, '180 to go');
  desk.tile('repair').click();
  assert.equal(scrapBalance(loadCrucibleMeta()), 120);
  assert.match(desk.$('.sf-upg__say').textContent, /^Repair cells fly to you and mend more\. 180 to go\.$/);
});

test('Run Over: a trigger still being mashed at the death buys nothing', (t) => {
  const desk = stage(t, crucibleResultsScreen, { scrap: 1430, result: defeat({ scrapKept: 1430, scrapTotal: 1430 }) });
  desk.screen._runOverOpenedAt = performance.now() - 400;
  desk.tile('hull').click();
  assert.equal(scrapBalance(loadCrucibleMeta()), 1430);
});

test('Run Over: a buy made before the payout reaches this page does not hide the payout', (t) => {
  const desk = stage(t, crucibleResultsScreen, { scrap: 500, result: defeat({ scrapKept: 900, scrapTotal: 1400 }) });
  desk.tile('hull').click();
  desk.screen.refresh(desk.ctx);
  assert.equal(desk.total(), '100');
  const profile = loadCrucibleMeta();
  profile.scrap.earned = 1400;
  saveCrucibleMeta(profile);
  desk.screen.refresh(desk.ctx);
  assert.equal(desk.total(), '1,000');
});

test('Run Over: a payout that reaches this page late still lights the tiles', (t) => {
  const result = defeat({ scrapKept: 900, scrapTotal: 950 });
  const desk = stage(t, crucibleResultsScreen, { scrap: 50, result });
  assert.equal(desk.total(), '50');
  assert.ok(!desk.states().includes('buy'));
  desk.screen.refresh(desk.ctx);
  assert.equal(desk.total(), '50', 'nothing is promised before it is there');
  const profile = loadCrucibleMeta();
  profile.scrap.earned = 950;
  saveCrucibleMeta(profile);
  desk.screen.refresh(desk.ctx);
  assert.equal(desk.total(), '950');
  assert.ok(desk.states().includes('buy'));
  // The same plate drawn again after a buy shows the money as it stands, not the run's receipt.
  desk.tile('hull').click();
  desk.screen.dispose();
  desk.screen.mount(desk.root, desk.ctx);
  assert.equal([...desk.root.querySelectorAll('.sf-upg__total')].at(-1).querySelector('.sf-upg__n').textContent, '550');
});

test('Run Over: a win counts the money and leaves the tiles for the door; practice shows neither', (t) => {
  const win = stage(t, crucibleResultsScreen, { scrap: 9000,
    result: defeat({ outcome: 'victory', stopReason: 'victory', wave: 30, scrapKept: 9000, scrapTotal: 9000 }) });
  assert.equal(win.$('.sf-upg__say').textContent, '+50% for winning.');
  assert.equal(win.root.querySelectorAll('.sf-upg__tile').length, 0);
  const drill = stage(t, crucibleResultsScreen, { scrap: 9000, result: defeat({ recordRules: { mode: 'practice' } }) });
  assert.ok(!drill.$('.sf-upg'));
});

test('the door: Upgrades opens in place of the picks, buys, and hands back to Launch', (t) => {
  const door = stage(t, crucibleScreen, { scrap: 700 });
  const key = door.$('.sf-play__upgrades'), go = door.$('.sf-play__go');
  assert.equal(key.getAttribute('aria-label'), 'Upgrades. You have 700 Scrap.');
  assert.equal(key.dataset.ready, 'true');
  key.click();
  assert.equal(door.$('.sf-play__picks').hidden, true);
  door.focused(door.tile('hull'));
  door.tile('hull').click();
  assert.deepEqual(ownedUpgradeSteps(loadCrucibleMeta()), { hull: 1 });
  door.focused(go);
  door.tile('card').click();
  assert.equal(door.$('.sf-upg__say').textContent, 'Start with one extra card. 7,700 to go.');
  assert.equal(door.$('.sf-upg').dataset.said, 'short', 'and the row head shows it');
  assert.equal(door.screen.onEscape(), true, 'Back closes the upgrades before it leaves the door');
  assert.equal(door.$('.sf-play__picks').hidden, false);
  assert.ok(!door.$('.sf-upg'));
  assert.equal(key.getAttribute('aria-label'), 'Upgrades. You have 300 Scrap.');
  assert.equal(door.screen.onEscape(), false);
  // Scrap spent on Run Over while the door was away: the kept door reads the wallet again.
  door.screen.onHide();
  const profile = loadCrucibleMeta();
  profile.scrap.earned = 5700;
  saveCrucibleMeta(profile);
  door.screen.onShow();
  assert.equal(key.getAttribute('aria-label'), 'Upgrades. You have 5,300 Scrap.');
  go.click();
  assert.equal(door.launches().length, 1);
});

test('the board points at the least built upgrade it can sell, then at the nearest one', () => {
  const at = (earned, paid = {}) => leadUpgrade(swarmUpgradeRows({ scrap: { earned, paid, settled: [] } }));
  assert.equal(at(1430).id, 'hull');
  assert.equal(at(1430, { hull: [400] }).id, 'guns');
  assert.equal(at(10).id, 'repair');
  assert.equal(at(10).buyable, false);
  assert.equal(leadUpgrade([{ price: null }]), null);
  assert.equal(scrapNote({ threats: [] }, 'extracted', {}), '+50% for walking out.');
  assert.match(scrapNote({}, 'defeat', { scrap: { settled: ['a'] } }), /spent or not/);
  assert.match(runShareSummary(defeat({ upgradeSteps: 9 })), /9 upgrades$/);
});

test('on a phone the names and prices are at least 14px and the longest word fits its tile', (t) => {
  const over = stage(t, crucibleResultsScreen, { scrap: 0, result: defeat() });
  const css = over.document.getElementById('sf-upgrade-board-style').textContent;
  for (const [, size] of css.matchAll(/:is\(\.sf-upg__name,\.sf-upg__price\)\s*\{\s*font-size:(\d+)px/g)) assert.ok(Number(size) >= 14, `${size}px`);
  const small = css.slice(css.indexOf('@media (max-width:760px)'));
  const [, right, left] = small.match(/padding:\d+px (\d+)px \d+px (\d+)px/).map(Number);
  const threeUpTo = Number(small.match(/@media \(max-width:(\d+)px\)[^@]*repeat\(3,/)[1]);
  // Advance widths of the bold face at 14px, read from styles/fonts/instrument-sans-var.woff2.
  const widest = Math.max(...Object.values({ Magnet: 51.9, Thicker: 51.3, Powers: 50.0, '60,000': 46.0 }));
  assert.ok(swarmUpgradeRows(loadCrucibleMeta()).every((row) => row.name.split(' ').every((word) => word.length <= 7)), 'a longer name needs measuring');
  const room = (screen, columns) => (screen * 0.92 - 4 * (columns - 1)) / columns - left - right;
  assert.ok(room(threeUpTo + 1, 5) >= widest, `five across: ${room(threeUpTo + 1, 5).toFixed(1)}px`);
  assert.ok(room(320, 3) >= widest, `three across: ${room(320, 3).toFixed(1)}px`);
});
