// A station tab that has moved to one sheet is dressed by that sheet alone, and every rule in it weighs the
// same, so a change to the tab is one rule in one place. This reads the sheets the station installs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './helpers/mini-dom.mjs';
import { injectOrreryStation } from '../src/ui/orrery/stationLayouts.js';
import { injectOrreryStationTabs } from '../src/ui/orrery/stationTabsLayouts.js';
import { injectStationStandard } from '../src/ui/orrery/stationStandard.js';
import { injectStationPlaceLayouts } from '../src/ui/orrery/stationPlaceLayouts.js';
import { injectOrreryStationFlat } from '../src/ui/orrery/stationFlatLayouts.js';
import { injectOrreryMobileScreens } from '../src/ui/orrery/mobileScreenLayouts.js';
import { HOUSE_FINISH_CSS } from '../src/ui/orrery/houseFinish.js';
import { createShipLedgerPanel } from '../src/ui/shipLedgerPanel.js';
import { createFactionsScreen } from '../src/ui/station/screens/factions.js';
import { injectConsoleStandard } from '../src/ui/orrery/consoleStandard.js';
import { injectOrreryStationBar } from '../src/ui/orrery/station-barLayouts.js';
import { injectOrreryStationContracts } from '../src/ui/orrery/station-contractsLayouts.js';
import { injectOrreryStationFactions } from '../src/ui/orrery/station-factionsLayouts.js';
import { injectOrreryStationHub } from '../src/ui/orrery/station-hubLayouts.js';
import { injectOrreryStationLedger } from '../src/ui/orrery/station-ledgerLayouts.js';
import { injectStationMarketLayouts } from '../src/ui/orrery/station-marketLayouts.js';

const TABS = [
  { name: 'People', id: 'sf-orrery-station-bar', inject: injectOrreryStationBar,
    scope: '#screens #sx-panel .k-panel.sx-bar', only: /\.(?:sx-bar(?![a-z])|sx-talk|sx-choice|sx-intel|sx-portrait|orr-voicearc|orr-bardial)/ },
  { name: 'Jobs', id: 'sf-orrery-station-contracts', inject: injectOrreryStationContracts,
    scope: '#screens #sx-panel .k-panel.sx-ct', only: /\.(?:sx-ct(?![a-z])|sx-dossier|orr-ct-|sx-job(?![a-z])|sx-episode|sx-term|sx-nobr)/ },
  { name: 'Factions', id: 'sf-orrery-station-factions', inject: injectOrreryStationFactions,
    scope: '#screens #sx-panel .k-panel.sx-fac', only: /\.(?:sx-fac(?![a-z])|orr-fac-orbit|sx-ladder)/ },
  // its one filled key is the house's lit key, so the shared sheets still draw that key's metal
  { name: 'front page', id: 'sf-orrery-station-hub', inject: injectOrreryStationHub,
    scope: '#screens #sx-panel .sx-concourse', only: /\.(?:sx-cc(?!-svc__primary)(?![a-z])|sx-concourse)/ },
  // the receipt's stroke is drawn over the whole station, outside the tab
  { name: 'Market', id: 'sf-orrery-station-market', inject: injectStationMarketLayouts, card: /\.orr-mkt-stroke/,
    scope: '#screens #sx-panel .k-panel.sx-mkt', only: /\.(?:sx-mkt(?![a-z])|sx-trade|sx-qty|sx-market-history|so-trade|orr-mkt-)/ },
  // the entry list is the Codex's too, so the house sheet still dresses two of its parts for both screens; and the
  // page before the first receipt is one card with the house's one key, so it sits on the house layer
  { name: 'Ledger', id: 'sf-orrery-station-ledger', inject: injectOrreryStationLedger, card: /\.sx-ledger-(?:first|progress)/, both: 'sf-house-finish',
    scope: '#screens #sx-panel .k-panel.sx-ledger', only: /\.(?:sx-ledger(?![a-z])|st-ledger|dust-em|orr-ledger-(?:tape|purse))/ },
];

/** `:name(...)` groups removed, nesting included. */
function without(selector, names) {
  const open = new RegExp(`:(?:${names})\\(`);
  let out = selector;
  for (let m = open.exec(out); m; m = open.exec(out)) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (depth && i < out.length) { if (out[i] === '(') depth += 1; else if (out[i] === ')') depth -= 1; i += 1; }
    out = out.slice(0, m.index) + out.slice(i);
  }
  return out;
}

function selectors(css) {
  const out = [];
  for (const [, head] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{/g)) {
    if (head.trim().startsWith('@')) continue;
    let depth = 0;
    let from = 0;
    for (let i = 0; i <= head.length; i += 1) {
      if (head[i] === '(') depth += 1;
      else if (head[i] === ')') depth -= 1;
      else if (i === head.length || (head[i] === ',' && depth === 0)) { out.push(head.slice(from, i).trim()); from = i + 1; }
    }
  }
  return out;
}

function installed() {
  const { document } = installDom();
  for (const inject of [injectOrreryStation, injectOrreryStationTabs, injectStationStandard, injectStationPlaceLayouts,
    injectConsoleStandard, injectOrreryMobileScreens, ...TABS.map((t) => t.inject), injectOrreryStationFlat]) inject(document);
  return [...document.head.childNodes].filter((n) => n.tagName === 'STYLE').map((n) => ({ id: n.id, list: selectors(n.textContent) }));
}

for (const tab of TABS) {
  test(`only its own sheet styles the ${tab.name} tab`, () => {
    const sheets = installed();
    assert.ok(sheets.length >= 7, 'the station sheets installed');
    const strays = sheets.filter((s) => s.id !== tab.id && s.id !== tab.both)
      .flatMap((s) => s.list.filter((x) => tab.only.test(without(x, 'not|has'))).map((x) => `${s.id}: ${x}`));
    assert.deepEqual(strays, []);
  });

  test(`every ${tab.name} rule weighs the same, so the later one wins`, () => {
    const list = installed().find((s) => s.id === tab.id).list.filter((x) => !tab.card?.test(x) && !/^(?:from|to|[\d.]+%)$/.test(x));
    assert.ok(list.length > 100, `the ${tab.name} sheet carries the tab`);
    const weights = new Set(list.map((x) => without(x, 'where').replace(/::[\w-]+$/, '').replace(/[\s>]+$/, '').trim()));
    assert.deepEqual([...weights], [tab.scope]);
  });

  test(`what the ${tab.name} tab hides stays hidden`, () => {
    // the station's one [hidden] rule is !important, so only a display that is forced here can beat it
    const { document } = installDom();
    tab.inject(document);
    const css = document.getElementById(tab.id).textContent.replace(/\/\*[\s\S]*?\*\//g, '');
    const forced = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
      .filter(([, sel, body]) => !tab.card?.test(sel) && !/:not\(\[hidden\]\)/.test(sel)
        && /display\s*:\s*(?!none)[\w-]+\s*!important/.test(body))
      .map(([, sel]) => sel.trim());
    assert.deepEqual(forced, []);
  });
}

test('the Ledger with a receipt in it does not also say there are none', () => {
  const { document } = installDom();
  const state = { meta: { seed: 4242 }, player: { tradeLedger: [
    { side: 'sell', qty: 2, commodityId: 'cmdty_ore_iron', stationId: 'station_helios', total: 200, seenAt: 900 },
  ] } };
  const panel = createShipLedgerPanel({ state, bus: { emit() {} } }, { hostId: 'station' });
  const screens = document.createElement('div');
  screens.id = 'screens';
  screens.appendChild(panel.el);
  document.body.appendChild(screens);
  panel.onShow();
  const none = panel.el.querySelector('.st-ledger-empty');
  assert.equal(none.hidden, true, 'the panel hides the line once there is a receipt');
  // the house sheet is a layered one, so a display it forces beats every [hidden] rule in the game
  const house = HOUSE_FINISH_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const shown = [...house.matchAll(/([^{};]*st-ledger-empty[^{};]*)\{([^}]*)\}/g)]
    .filter(([, sel, body]) => /display\s*:\s*(?!none)[\w-]+\s*!important/.test(body) && none.matches(sel.trim()))
    .map(([, sel]) => sel.trim());
  assert.deepEqual(shown, []);
  panel.destroy();
});

test('the Ledger reading settles when it returns to the column', () => {
  const { document } = installDom();
  injectOrreryStationLedger(document);
  const css = document.getElementById('sf-orrery-station-ledger').textContent;
  const rule = /\.sx-ledger__read\.is-settle\)?\s*\{[^}]*animation:\s*([\w-]+)\s+140ms/.exec(css);
  assert.ok(rule, 'the settle class plays an animation');
  assert.ok(css.includes(`@keyframes ${rule[1]}`), 'and its keyframes are installed with it');
});

test('the Factions legend keeps its rivals marked once the arrival has played', () => {
  const { document } = installDom();
  document.documentElement.classList.remove('sf-reduce-motion');
  const screen = createFactionsScreen({ state: { ui: { dockedStationId: 'station_helios' }, factions: {} }, bus: { on() {}, off() {} } });
  document.body.appendChild(screen.el);
  screen.onShow();
  const label = screen.el.querySelector('.sx-fac__detail .k-caps');
  const legend = screen.el.querySelector('.sx-fac-legend');
  assert.ok(legend.querySelector('.is-hostile'), 'this power has rivals to mark');
  screen.dispose(); // ends every arrival effect on its final text
  assert.equal(label.textContent, 'Standing');
  assert.ok(legend.querySelector('.is-hostile'));
});
