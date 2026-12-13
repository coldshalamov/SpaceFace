// Pure source & contract ratchet for INVARIANTS I53: the chart (galaxyMap) is the one map.
// Legacy starmap/localmap screens, their screen ids, dangerGradient and retired chart branches
// stay deleted.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MAP_CONTEXT_SCREEN_IDS } from '../src/data/inputContexts.js';
import { isMapScreenId, normalizeMapOpenIntent } from '../src/ui/mapAuthority.js';
import { controlSections } from '../src/ui/screens/help.js';
import { aftermathChartMarkers } from '../src/ui/chart/chartScreen.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(path.join(ROOT, ...parts), 'utf8');

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (/\.(?:js|mjs|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('the retired map screen files and dangerGradient do not exist', () => {
  assert.equal(existsSync(path.join(ROOT, 'src', 'ui', 'screens', 'starmap.js')), false,
    'the chart is the one map — legacy starmap screen stays deleted');
  assert.equal(existsSync(path.join(ROOT, 'src', 'ui', 'screens', 'localmap.js')), false,
    'the chart is the one map — legacy localmap screen stays deleted');
  assert.equal(existsSync(path.join(ROOT, 'src', 'ui', 'dangerGradient.js')), false,
    'dangerGradient only decorated the retired star map and stays deleted');
});

test('uiRoot SCREEN_MODULES registers neither legacy map screen', () => {
  const uiRoot = read('src', 'ui', 'uiRoot.js');
  const match = uiRoot.match(/const SCREEN_MODULES\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(match, 'uiRoot.js defines SCREEN_MODULES');
  const body = match[1];
  assert.match(body, /chartScreen/, 'galaxyMap stays registered as the one chart');
  assert.doesNotMatch(body, /starmap/i, 'starmap is not a registered screen');
  assert.doesNotMatch(body, /localmap/i, 'localmap is not a registered screen');
});

test('map context and mapAuthority recognize only galaxyMap as a map screen id', () => {
  assert.deepEqual([...MAP_CONTEXT_SCREEN_IDS], ['galaxyMap']);
  assert.equal(isMapScreenId('galaxyMap'), true);
  assert.equal(isMapScreenId('starmap'), false);
  assert.equal(isMapScreenId('localmap'), false);
  assert.equal(normalizeMapOpenIntent({ screenId: 'galaxyMap', focus: 'local' }).focus, 'local');
  assert.equal(normalizeMapOpenIntent({ screenId: 'galaxyMap', focus: 'galaxy' }).focus, 'galaxy');
});

test('I53 ratchet: no file under src/ imports the deleted map screen modules', () => {
  const forbiddenImport = new RegExp(`(?:import|from)\\s*[^;\\n]*screens[/\\\\](?:star${'map'}|local${'map'})`);
  const hits = [];
  for (const file of walkFiles(path.join(ROOT, 'src'))) {
    const src = readFileSync(file, 'utf8');
    if (forbiddenImport.test(src)) hits.push(path.relative(ROOT, file));
  }
  assert.deepEqual(hits, [], `forbidden legacy map screen imports: ${hits.join(', ')}`);
});

test('Help rows and gate alert use Chart wording instead of Star-map', () => {
  const sections = controlSections({ settings: {}, ui: {} });
  const labels = sections.flatMap(([, rows]) => rows.map(([label]) => String(label || '')));
  for (const label of labels) {
    assert.doesNotMatch(label, /Star-map|Open star-map/i, `retired Help label remained: ${label}`);
  }
  assert.ok(labels.includes('Chart'), 'Help sheet lists the Chart row');
  assert.ok(labels.includes('Open chart'), 'Help sheet lists the Open chart row');

  const alerts = read('src', 'ui', 'alerts.js');
  assert.match(alerts, /OPEN CHART \(\$\{BINDINGS\.starmap\.label\}\) TO JUMP/,
    'gate prompt directs the pilot to OPEN CHART');
  assert.doesNotMatch(alerts, /OPEN STARMAP/, 'gate prompt no longer says OPEN STARMAP');
});

test('aftermathChartMarkers hides destroyed site wrecks without a state.ui latch', () => {
  const state = {
    entities: new Map(),
    aftermathWrecks: {
      bySector: {
        sector_helios_prime: [
          {
            markerId: 'wreck_live',
            victimLabel: 'Vesper Freighter',
            pos: { x: 100, z: -50 },
            siteOutcome: 'active',
          },
          {
            markerId: 'wreck_destroyed',
            victimLabel: 'Broken Hauler',
            pos: { x: 220, z: 80 },
            siteOutcome: 'destroyed',
          },
        ],
      },
    },
  };
  const markers = aftermathChartMarkers(state, 'sector_helios_prime');
  assert.deepEqual(markers.map((m) => m.markerId), ['wreck_live']);
});

test('galaxyMap source keeps none of the retired chart branches', () => {
  const chartSrc = read('src', 'ui', 'chart', 'chartScreen.js');
  for (const token of [
    '_systemWarp',
    '_dialScreen',
    'layoutMapLabels',
    'retiredAftermathChart',
    'safeChartContext',
    'buildMapModel',
  ]) {
    assert.equal(chartSrc.includes(token), false, `retired token ${token} remained in src/ui/chart/chartScreen.js`);
  }
});
