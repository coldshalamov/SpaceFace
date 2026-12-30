// The Market tab is dressed by one installed stylesheet in which every rule weighs the same, so a change to
// the tab is one rule in one place. This reads the sheets the station installs, not their source files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './helpers/mini-dom.mjs';
import { injectOrreryMarket } from '../src/ui/orrery/marketLayouts.js';
import { injectOrreryStation } from '../src/ui/orrery/stationLayouts.js';
import { injectOrreryStationTabs } from '../src/ui/orrery/stationTabsLayouts.js';
import { injectStationStandard } from '../src/ui/orrery/stationStandard.js';
import { injectStationPlaceLayouts } from '../src/ui/orrery/stationPlaceLayouts.js';
import { injectOrreryStationFlat } from '../src/ui/orrery/stationFlatLayouts.js';
import { injectOrreryMobileScreens } from '../src/ui/orrery/mobileScreenLayouts.js';

const MARKET_ONLY = /\.(?:sx-mkt(?:__|-(?:row|table|browser|filter|search|title|instrument|readouts|drivers|chart))|sx-trade\b|sx-trade__|sx-qty|so-trade|orr-qdial|orr-mkt-(?:find|holdarc)|sx-market-history)/;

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
    injectOrreryMobileScreens, injectOrreryMarket, injectOrreryStationFlat]) inject(document);
  return [...document.head.childNodes].filter((n) => n.tagName === 'STYLE').map((n) => ({ id: n.id, list: selectors(n.textContent) }));
}

test('only the Market sheet styles the Market tab', () => {
  const sheets = installed();
  assert.ok(sheets.length >= 7, 'the station sheets installed');
  assert.ok(sheets.find((s) => s.id === 'sf-orrery-market').list.length > 500, 'the Market sheet carries the tab');
  const strays = sheets.filter((s) => s.id !== 'sf-orrery-market')
    .flatMap((s) => s.list.filter((x) => MARKET_ONLY.test(without(x, 'is|where|not|has'))).map((x) => `${s.id}: ${x}`));
  assert.deepEqual(strays, []);
});

test('every Market rule weighs the same, so the later one wins', () => {
  const { list } = installed().find((s) => s.id === 'sf-orrery-market');
  const weights = new Set(list
    .map((x) => without(x, 'where').replace(/::[\w-]+$/, '').replace(/\s*>?\s*$/, '').trim())
    .filter((x) => /\.orr-market/.test(without(x, 'has'))));
  assert.deepEqual([...weights], ['#screens .orr-station .sx-mkt.orr-market']);
});
