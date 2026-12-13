import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { chartScreen } from '../src/ui/chart/chartScreen.js';
import { rangeScreen } from '../src/ui/screens/range.js';
// The level draws live on the chart's marks stage (src/ui/chart/chartMarks.js); a fixture's stubs of
// stage methods ride over onto the stage the fixture paints through.
const STAGE_STUBS = ['_placeLabels', '_paintLabels', '_drawEdgeScale', '_edgeScaleReservedRect'];
const marksOf = (chart) => { const marks = chart._markStage(); for (const key of STAGE_STUBS) if (Object.hasOwn(chart, key)) marks[key] = chart[key]; return marks; };


test('the local chart draws a navigable course on the baked terrain, with no relief surface', () => {
  const state = createGameState(4242);
  state.world.currentSectorId = 'sector_helios_prime';
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList = [player];
  state.nav.waypoint = { kind: 'local', label: 'Player course', pos: { x: 150, z: 55 } };
  const text = [], gradient = { addColorStop() {} };
  const context = new Proxy({ globalAlpha: 1, measureText: value => ({ width: String(value).length * 7 }),
    createLinearGradient: () => gradient, createRadialGradient: () => gradient,
    fillText: value => text.push(String(value)), strokeText() {} },
  { get: (target, key) => key in target ? target[key] : () => {} });
  const screen = Object.create(chartScreen);
  Object.assign(screen, { _ctx: { state }, _canvas: { setAttribute() {} },
    _clickTargets: [], _scanRings: [], _previewPts: [], _reduceMotion: true,
    _layers: { route: true }, _cams: { local: { cx: 0, cy: 0, zoom: 1 } },
    _clearField: () => ({ x: 0, y: 0, width: 1000, height: 800 }),
    _placeLabels: candidates => candidates.map(candidate => ({ ...candidate, visible: true })),
  });
  marksOf(screen)._drawLocal(context, state, 1000, 800);
  assert.equal(typeof screen._paintAtlas, 'undefined', 'the WebGL relief surface is gone; baked terrain carries the local chart');
  assert.ok(text.some(value => value.includes('GOAL · PLAYER COURSE')));
  const goal = screen._clickTargets.find(target => target.id === 'active-waypoint');
  assert.deepEqual({ x: goal?.x, z: goal?.z }, state.nav.waypoint.pos);
});

test('the marks every scale shares are painted once, by the shared pass, at every scale', () => {
  const state = createGameState(4242);
  state.world.currentSectorId = 'sector_helios_prime';
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 }, rot: 0, data: {} };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList = [player];
  // An erased public identity reads the same at every scale (the scope used to print a bare YOU).
  state.story = { ...(state.story || {}), endgameChoice: 'B', endgameResolved: true, flags: { identityErased: true, identity_erased: true } };
  for (const level of ['local', 'system', 'galaxy']) {
    const text = [], gradient = { addColorStop() {} };
    const context = new Proxy({ globalAlpha: 1, measureText: value => ({ width: String(value).length * 7 }),
      createLinearGradient: () => gradient, createRadialGradient: () => gradient,
      fillText: value => text.push(String(value)), strokeText() {} },
    { get: (target, key) => key in target ? target[key] : () => {} });
    const screen = Object.create(chartScreen);
    Object.assign(screen, { _ctx: { state }, _canvas: { setAttribute() {} },
      _clickTargets: [], _scanRings: [], _previewPts: [], _reduceMotion: true,
      _layers: { route: true }, _cams: { local: { cx: 0, cy: 0, zoom: 1 }, system: { cx: 0, cy: 0, zoom: 1 }, galaxy: { cx: 0, cy: 0, zoom: 1 } },
      _clearField: () => ({ x: 0, y: 0, width: 1000, height: 800 }),
      // a line being laid onto empty space
      _line: { x: 700, y: 300 },
    });
    // The live producer: _draw hands the frame to the stage's paintLevel.
    screen._markStage().paintLevel(context, state, 1000, 800, level);
    assert.ok(text.some(value => /per bar$/.test(value)), `${level}: one edge ruler`);
    assert.equal(screen._lineReading?.title, 'LAY THE LINE', `${level}: the line being laid reads its plot`);
    if (level === 'local') {
      assert.ok(screen._youScreen && screen._youScreen.velocity, 'local: the ship is seated with its velocity');
      assert.ok(text.includes('OPERATOR: UNKNOWN'), 'local: the operator tag reads the public identity');
      assert.equal(text.includes('YOU'), false);
    }
  }
});

function node(attributes = {}) {
  const attrs = new Map(Object.entries(attributes));
  return { dataset: {}, writes: 0, textContent: '', hidden: true,
    getAttribute(key) { return attrs.get(key) ?? null; },
    setAttribute(key, value) { this.writes += 1; attrs.set(key, value); },
    removeAttribute(key) { this.writes += 1; attrs.delete(key); },
    classList: { toggle() {} }, querySelector() { return null; } };
}

test('Range unchanged rail frames do not repin buttons but rung and cleared changes publish immediately', () => {
  const screen = Object.create(rangeScreen);
  const a = node({ 'data-rung-id': 'a' }), b = node({ 'data-rung-id': 'b' });
  const aCheck = node(), bCheck = node();
  a.parentElement = { querySelector: () => aCheck };
  b.parentElement = { querySelector: () => bCheck };
  let repins = 0;
  a._fhSync = b._fhSync = () => { repins += 1; };
  screen._sim = { id: 'a' };
  screen._cleared = new Set(); screen._flown = new Set(['a']);
  screen._keepRungInView = () => {};
  screen._els = { rail: {}, rungButtons: [a, b], railRows: [] };
  screen._syncRail();
  const initialWrites = a.writes + b.writes;
  screen._syncRail();
  assert.equal(repins, 2);
  assert.equal(a.writes + b.writes, initialWrites);
  screen._sim.id = 'b'; screen._flown.add('b'); screen._cleared.add('a');
  screen._syncRail();
  assert.equal(repins, 4);
  assert.equal(a.getAttribute('aria-current'), null);
  assert.equal(b.getAttribute('aria-current'), 'true');
  assert.equal(aCheck.hidden, false);
  assert.equal(bCheck.hidden, true);
});

test('Range inactive energy beam does not force layout or repeat SVG writes', () => {
  const screen = Object.create(rangeScreen);
  let reads = 0, paths = 0, active = 0;
  screen._els = { canvas: { getBoundingClientRect() { reads += 1; return { width: 640, height: 360 }; } } };
  screen._beamFx = { setPath() { paths += 1; }, setActive() { active += 1; }, resize() {} };
  screen._sim = { id: 'heavy_turns_wide' };
  screen._syncBeam(); screen._syncBeam();
  assert.equal(reads, 0);
  assert.equal(paths, 1);
  assert.equal(active, 1);
  screen._sim = { id: 'you_can_run_dry', energy: { capRegen: 4, continuousDrain: 2, capMax: 20 } };
  screen._syncBeam(); screen._syncBeam();
  assert.equal(paths, 2, 'unchanged energy geometry is not republished');
  screen._sim.energy.continuousDrain = 8;
  screen._syncBeam();
  assert.equal(paths, 3, 'changed flow direction is published immediately');
});
