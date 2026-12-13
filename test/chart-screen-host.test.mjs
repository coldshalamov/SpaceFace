// The full-screen Map is the chart host in src/ui/chart/chartScreen.js. These tests reach it the way the
// game does: uiRoot's SCREEN_MODULES row is read from source and its literal import is followed, the named
// export is taken exactly as uiRoot.registerScreens takes it (`mod[name] || mod.default`), and the result
// must answer to the one map screen key that every opener (mapAuthority, pause, mission log, footprint) pushes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function chartRow() {
  const uiRoot = read('../src/ui/uiRoot.js');
  const body = uiRoot.match(/const SCREEN_MODULES\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(body, 'uiRoot.js defines SCREEN_MODULES');
  const rows = [...body[1].matchAll(/\{\s*path:\s*'([^']+)',\s*load:\s*\(\)\s*=>\s*import\('([^']+)'\),\s*name:\s*'([^']+)'\s*\}/g)]
    .map(([, path, spec, name]) => ({ path, spec, name }));
  const chart = rows.filter((r) => /chart/.test(r.path));
  assert.equal(chart.length, 1, 'exactly one chart row in the screen registry (no second live map)');
  assert.ok(!rows.some((r) => /galaxyMap\.js$/.test(r.path)), 'the old galaxy map module is not registered');
  return chart[0];
}

test('the screen registry loads the chart host from src/ui/chart/chartScreen.js under the map screen key', async () => {
  const row = chartRow();
  assert.equal(row.path, './chart/chartScreen.js');
  assert.equal(row.spec, row.path, 'the literal import is the registered path (esbuild bundles the literal)');
  const mod = await import(new URL(`../src/ui/${row.spec.slice(2)}`, import.meta.url));
  const def = mod[row.name] || mod.default;
  const { MAP_SCREEN_ID } = await import('../src/ui/mapAuthority.js');
  assert.ok(def && def.id, 'registry export resolves to a screen definition');
  assert.equal(def.id, MAP_SCREEN_ID, 'the chart keeps the map screen key every opener pushes');
  assert.equal(def, mod.default, 'one screen object: the named and default exports are the same host');
  for (const hook of ['mount', 'onShow', 'onHide', 'onKey']) {
    assert.equal(typeof def[hook], 'function', `chart host keeps its screen-manager ${hook}()`);
  }
});

test('map open/focus handoff, plot, route-engage and claim verbs are served by the chart host', async () => {
  const chart = await import('../src/ui/chart/chartScreen.js');
  for (const fn of [
    'resolveMapOpenTarget', 'applyMapOpenIntentToView', 'resolveGalaxyMapPlotAction',
    'resolveGalaxyMapPrimaryAction', 'emitGalaxyMapPrimaryAction', 'resolveRouteEngageAction',
    'emitRouteEngageAction', 'applyMapEngage', 'resolveClaimIgnoreAction', 'emitClaimDefenseIgnore',
    'resolveInspectorTabAvailability', 'bestKnownSectorMarket', 'computePreviewRoute', 'getSearchTargets',
    'isSectorCharted', 'buildGalaxyModel', 'buildSystemModel', 'buildLocalModel',
  ]) {
    assert.equal(typeof chart[fn], 'function', `${fn} lives on the chart host`);
  }
});

test('the footprint board opens the chart through the chart host, not the deleted galaxy map', async () => {
  const source = read('../src/ui/screens/footprint.js');
  assert.match(source, /from '\.\.\/chart\/chartScreen\.js'/);
  assert.doesNotMatch(source, /galaxyMap\.js/);
  const footprint = await import('../src/ui/screens/footprint.js');
  assert.ok(footprint.footprintScreen && footprint.footprintScreen.id, 'footprint loads with the chart host import');
});

test('the old galaxy map path is at most a one-line alias of the chart host, and only while a bridge imports it', async () => {
  // The map-parity bridge (once in src/ui/radar.js, now src/ui/map/mapParityBridge.js) dynamic-imports the chart
  // by literal. While a bridge still names the old path, that path is a one-line alias so the bridge reads the live
  // chart's click targets, never a second map; once no bridge names it, the old file must be gone.
  const aliasPath = new URL('../src/ui/galaxyMap.js', import.meta.url);
  const bridges = ['../src/ui/radar.js', '../src/ui/map/mapParityBridge.js'];
  const needsAlias = bridges.some((rel) => existsSync(new URL(rel, import.meta.url))
    && /import\('(?:\.|\.\.)\/galaxyMap\.js'\)/.test(read(rel)));
  if (!needsAlias) {
    assert.ok(!existsSync(aliasPath), 'no bridge imports src/ui/galaxyMap.js any more: the old map path must be deleted');
    return;
  }
  assert.ok(existsSync(aliasPath), 'a bridge imports the old galaxyMap.js path, so the alias must resolve');
  const code = read('../src/ui/galaxyMap.js').split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
  assert.deepEqual(code, ["export { chartScreen as galaxyMapScreen } from './chart/chartScreen.js';"]);
  const alias = await import(aliasPath);
  const { chartScreen } = await import('../src/ui/chart/chartScreen.js');
  assert.equal(alias.galaxyMapScreen, chartScreen);
});
