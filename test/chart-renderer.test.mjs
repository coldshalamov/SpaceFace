// fh2-d-chart-renderer: one continuous zoom over baked terrain tiles.
//
// Driven through the live producers: a real GameState booted by core + world
// newGame (the seam test/chart-world-model.test.mjs boots), rocks/traffic
// spawned through the live spawn seam, the model refreshed from that
// snapshot, and the chart screen's own terrain pass called on the singleton.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { ChartWorldModel } from '../src/ui/chart/chartWorldModel.js';
import { ChartCamera } from '../src/ui/chart/chartCamera.js';
import { ChartView, bandWeightsForZoom, scatterRockfieldPoints } from '../src/ui/chart/chartView.js';
import { radiiForSpan } from '../src/ui/chart/chartStyle.js';
import { galaxyMapScreen } from '../src/ui/galaxyMap.js';

const HELIOS = 'sector_helios_prime';

function bootWorld(seed = 31) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship',
    pos: { x: 120, z: -40 },
    radius: 4,
    mass: 12,
    hull: 100,
    hullMax: 100,
    collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  player.vel = player.vel || { x: 0, z: 0 };
  player.flags = player.flags || { boosting: false, docked: false, invuln: false, collides: true };
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  world.newGame();
  state.world.currentSectorId = HELIOS;
  return { state, helpers, player };
}

function stubGradient() {
  return { addColorStop() {} };
}

function stubContext(record) {
  const calls = record;
  return {
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    beginPath() { calls.push('beginPath'); },
    arc(...a) { calls.push(['arc', ...a]); },
    fill() { calls.push('fill'); },
    stroke() { calls.push('stroke'); },
    fillRect(...a) { calls.push(['fillRect', ...a]); },
    strokeRect() { calls.push('strokeRect'); },
    moveTo() {}, lineTo() {}, closePath() {},
    fillText() { calls.push('fillText'); },
    setLineDash() {},
    translate() {}, rotate() {},
    drawImage(...a) { calls.push(['drawImage', ...a]); },
    createRadialGradient() { return stubGradient(); },
    createLinearGradient() { return stubGradient(); },
    measureText() { return { width: 10 }; },
  };
}

function fakeCanvasFactory(record) {
  return () => ({
    width: 0,
    height: 0,
    getContext() { return stubContext(record); },
  });
}

test('chart camera: log zoom eases about the cursor anchor; reduced motion cuts; fit frames a feature', () => {
  const viewport = { x: 0, y: 0, width: 1000, height: 1000 };
  const cam = new ChartCamera({ focusGlobal: { x: 0, z: 0 }, spanWU: 20480 });
  const cursorWorld = { x: 1000, z: 500 };
  const before = cam.worldToScreen(cursorWorld, viewport);

  cam.zoomAtWorld(cursorWorld, 2);
  assert.equal(cam.isSettled, false, 'zoom is easing, not instant');
  assert.ok(Math.abs(Math.exp(cam.current.logSpan) - 20480) < 1, 'current span has not moved before tick');
  cam.tick(0.05);
  const midway = cam.spanWU;
  assert.ok(midway < 20480 && midway > 10240, `span eases geometrically through ${midway}`);
  for (let i = 0; i < 40 && !cam.isSettled; i += 1) cam.tick(0.05);
  assert.ok(cam.isSettled, 'camera settles');
  assert.ok(Math.abs(cam.spanWU - 10240) < 1, 'target span is half (one octave in)');
  const after = cam.worldToScreen(cursorWorld, viewport);
  assert.ok(Math.abs(after.x - before.x) < 0.01 && Math.abs(after.y - before.y) < 0.01,
    'the world point under the cursor stays under it across the zoom');

  const cut = new ChartCamera({ focusGlobal: { x: 0, z: 0 }, spanWU: 20480, reducedMotion: true });
  cut.zoomBy(4);
  assert.ok(cut.isSettled && Math.abs(cut.spanWU - 5120) < 1, 'reduced motion cuts straight to the target');

  const fit = new ChartCamera({ focusGlobal: { x: 0, z: 0 }, spanWU: 20480, reducedMotion: true });
  fit.fitToFeature({ x: 100, z: -50, radius: 1000 }, viewport);
  assert.deepEqual(fit.focusGlobal, { x: 100, z: -50 });
  assert.ok(Math.abs(fit.spanWU - 4800) < 1, `feature disc framed with pad (span ${fit.spanWU})`);

  // Log-space pan: dragging on screen moves the focus the other way in world.
  const pan = new ChartCamera({ focusGlobal: { x: 0, z: 0 }, spanWU: 10000, reducedMotion: true });
  const pxBefore = pan.worldToScreen({ x: 0, z: 0 }, viewport);
  pan.panByScreen(100, 0, viewport);
  const pxAfter = pan.worldToScreen({ x: 0, z: 0 }, viewport);
  assert.ok(Math.abs((pxAfter.x - pxBefore.x) - 100) < 0.01, 'dragged point follows the pointer');
});

test('chart view: bands cross-fade in log zoom; terrain tiles bake once and blit; local marks go live', () => {
  // Weight curve: fully system at galaxy zoom, fully local at the local threshold.
  assert.deepEqual(bandWeightsForZoom(1), { system: 1, mid: 0, local: 0 });
  const local = bandWeightsForZoom(2.8);
  assert.equal(local.local, 1);
  const midZoom = bandWeightsForZoom(2.2);
  assert.ok(Math.abs(midZoom.system + midZoom.mid + midZoom.local - 1) < 1e-9, 'weights sum to one at every zoom');
  assert.ok(radiiForSpan(20480).length >= 2 && radiiForSpan(20480).every((r) => r <= 20480 * 0.78));

  const { state, helpers, player } = bootWorld();
  const rock = helpers.spawnEntity({
    type: 'asteroid',
    pos: { x: player.pos.x + 300, z: player.pos.z + 120 },
    radius: 18,
  });
  const traffic = helpers.spawnEntity({
    type: 'ship',
    team: 2,
    pos: { x: player.pos.x + 40, z: player.pos.z + 10 },
    vel: { x: 10, z: 0 },
    rot: 0,
    data: { name: 'Patrol', hostile: true },
    factionId: 'faction_outlaw',
  });
  assert.ok(rock && traffic);

  const model = new ChartWorldModel();
  model.refresh(state);

  // Rock-field scatter is deterministic and stays inside the field disc.
  const field = model.featuresForBand('mid').find((f) => f.kind === 'rockfield' && f.sectorId === HELIOS);
  assert.ok(field, 'rock-field feature at mid band');
  const ptsA = scatterRockfieldPoints(field);
  const ptsB = scatterRockfieldPoints(field);
  assert.deepEqual(ptsA, ptsB, 'scatter is deterministic');
  assert.ok(ptsA.length > 0 && ptsA.every((p) => Math.hypot(p.x - field.x, (p.z - field.z) / 0.86) <= field.radius + 1));

  const bakeRecord = [];
  const view = new ChartView({ createCanvas: fakeCanvasFactory(bakeRecord) });
  const viewport = { x: 0, y: 0, width: 1200, height: 800 };

  // Galaxy span (zoom 1): system tiles bake and blit.
  const wide = new ChartCamera({ focusGlobal: { x: 0, z: 0 }, spanWU: 40960, reducedMotion: true });
  const gWide = stubContext([]);
  const statsWide = view.draw(gWide, { model, camera: wide, viewport });
  assert.equal(statsWide.bands.system, 1, 'system band owns the wide view');
  assert.ok(statsWide.tilesDrawn > 0, 'tiles blitted');
  assert.ok(statsWide.tilesBaked > 0, 'tiles baked on first draw');
  assert.ok(view.tileCount > 0, 'baked tiles are cached');

  // Same world, same camera: every tile is reused, nothing rebakes.
  const statsAgain = view.draw(stubContext([]), { model, camera: wide, viewport });
  assert.equal(statsAgain.tilesBaked, 0, 'unchanged tiles are not rebaked');

  // Local span beside the ship: the individual rock is baked terrain and the
  // live traffic is drawn fresh (not baked).
  const close = new ChartCamera({
    focusGlobal: { x: player.pos.x, z: player.pos.z }, spanWU: 3000, reducedMotion: true,
  });
  const statsClose = view.draw(stubContext([]), { model, camera: close, viewport });
  assert.equal(statsClose.bands.local, 1, 'local band owns the close view');
  assert.ok(statsClose.liveMarks >= 1, 'live traffic mark drawn at local zoom');
  assert.ok(bakeRecord.some((c) => Array.isArray(c) && c[0] === 'arc'), 'terrain was drawn into baked tiles');

  view.release();
  assert.equal(view.tileCount, 0, 'release frees the tile cache');
});

test('the chart screen paints the new terrain on its live route', () => {
  const { state } = bootWorld(41);
  const model = new ChartWorldModel();
  model.refresh(state);

  const saved = {
    intel: galaxyMapScreen._localIntel,
    sectorId: galaxyMapScreen._localIntelSectorId,
    syncedAt: galaxyMapScreen._localIntelSyncedAtS,
    ctx: galaxyMapScreen._ctx,
    camera: galaxyMapScreen._camera,
    view: galaxyMapScreen._chartView,
    chartCamera: galaxyMapScreen._chartCamera,
  };
  galaxyMapScreen._ctx = { state };
  galaxyMapScreen._camera = null;
  galaxyMapScreen._chartView = null;
  galaxyMapScreen._chartCamera = null;
  try {
    const record = [];
    const g = stubContext(record);
    galaxyMapScreen._paintChartTerrain(g, state, 1200, 800, model);
    assert.ok(galaxyMapScreen._chartView, 'screen owns a ChartView after the terrain pass');
    assert.ok(record.some((c) => Array.isArray(c) && c[0] === 'arc')
      || record.some((c) => Array.isArray(c) && c[0] === 'fillRect'),
      'terrain paint reached the canvas context');
  } finally {
    galaxyMapScreen._localIntel = saved.intel;
    galaxyMapScreen._localIntelSectorId = saved.sectorId;
    galaxyMapScreen._localIntelSyncedAtS = saved.syncedAt;
    galaxyMapScreen._ctx = saved.ctx;
    galaxyMapScreen._camera = saved.camera;
    galaxyMapScreen._chartView = saved.view;
    galaxyMapScreen._chartCamera = saved.chartCamera;
  }
});
