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
import { injectOrreryStationFactions } from '../src/ui/orrery/station-factionsLayouts.js';

const TABS = [
  { name: 'Factions', id: 'sf-orrery-station-factions', inject: injectOrreryStationFactions,
    scope: '#screens #sx-panel .k-panel.sx-fac', only: /\.(?:sx-fac(?![a-z])|orr-fac-orbit|sx-ladder)/ },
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
    injectOrreryMobileScreens, ...TABS.map((t) => t.inject), injectOrreryStationFlat]) inject(document);
  return [...document.head.childNodes].filter((n) => n.tagName === 'STYLE').map((n) => ({ id: n.id, list: selectors(n.textContent) }));
}

for (const tab of TABS) {
  test(`only its own sheet styles the ${tab.name} tab`, () => {
    const sheets = installed();
    assert.ok(sheets.length >= 7, 'the station sheets installed');
    const strays = sheets.filter((s) => s.id !== tab.id)
      .flatMap((s) => s.list.filter((x) => tab.only.test(without(x, 'not|has'))).map((x) => `${s.id}: ${x}`));
    assert.deepEqual(strays, []);
  });

  test(`every ${tab.name} rule weighs the same, so the later one wins`, () => {
    const { list } = installed().find((s) => s.id === tab.id);
    assert.ok(list.length > 100, `the ${tab.name} sheet carries the tab`);
    const weights = new Set(list.map((x) => without(x, 'where').replace(/::[\w-]+$/, '').replace(/\s*>?\s*$/, '').trim()));
    assert.deepEqual([...weights], [tab.scope]);
  });
}
