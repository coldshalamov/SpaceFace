import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { ChartWorldModel } from '../src/ui/chart/chartWorldModel.js';
import { ChartView } from '../src/ui/chart/chartView.js';
import { collectChartMarks } from '../src/ui/chart/chartLayers.js';
import { chartScreen } from '../src/ui/chart/chartScreen.js';
import { openGalaxyMap, MAP_FOCUS } from '../src/ui/mapAuthority.js';
import { createChartGroundViewport } from '../src/ui/chart/chartMinimap.js';

test('flight chart uses the world snapshot, local marks and the same camera framing', () => {
  const state = createGameState(31);
  const helpers = {};
  const ctx = { state, bus: createBus(), helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({ type: 'ship', pos: { x: 120, z: -40 }, radius: 4, mass: 12, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  player.isPlayer = true;
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  world.newGame();
  const model = new ChartWorldModel();
  model.refresh(state);
  let drawnCamera;
  const view = new ChartView();
  const draw = view.draw.bind(view);
  view.draw = (g, args) => { drawnCamera = args.camera; return draw(g, args); };
  const minimap = createChartGroundViewport({ model, view });
  const g = new Proxy({}, { get: (_, key) => key === 'createRadialGradient' || key === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {} });
  state.world.currentSectorId = 'sector_helios_prime';
  state.simTime = 1420;
  const marks = minimap.draw(g, { pose: player, sizePx: { width: 360, height: 204 }, spanWU: 5000, state });
  const expected = collectChartMarks(model, 'local', drawnCamera, {
    layerIds: ['rock-fields', 'stations', 'hazards', 'world-events'],
    state,
    sectorId: model.sectorId,
  });
  assert.ok(expected.length > 0);
  assert.deepEqual(marks.map((m) => m.featureId), expected.map((m) => m.featureId));
  assert.ok(marks.some((m) => m.featureId === 'world-event:helios_candle_barge:2' && m.label === 'Candle barge · give way'),
    'the sector-clock mark reaches the flight scope through the production collector');
  assert.deepEqual(minimap.framing(), { focusGlobal: { x: player.pos.x, z: player.pos.z }, spanWU: drawnCamera.spanWU });
});


function recordingContext() {
  const arcs = [];
  const gradient = { addColorStop() {} };
  return {
    arcs,
    save() {}, restore() {}, beginPath() {}, clip() {}, rect() {}, translate() {}, rotate() {},
    arc(x, y, r) { arcs.push({ x, y, r }); },
    fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, moveTo() {}, lineTo() {}, closePath() {},
    fillText() {}, setLineDash() {}, drawImage() {}, clearRect() {},
    createRadialGradient() { return gradient; }, createLinearGradient() { return gradient; },
    measureText() { return { width: 10 }; },
  };
}

test('flight scope paints the collected world-event mark and drops it when Events is off', () => {
  const state = createGameState(31);
  const helpers = {};
  const ctx = { state, bus: createBus(), helpers, registry: null };
  core.init(ctx);
  const player = helpers.spawnEntity({ type: 'ship', pos: { x: 120, z: -40 }, radius: 4, mass: 12, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  player.isPlayer = true;
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  world.newGame();
  state.world.currentSectorId = 'sector_helios_prime';
  state.simTime = 1420;
  const model = new ChartWorldModel();
  model.refresh(state);
  const minimap = createChartGroundViewport({ model, view: new ChartView() });
  const sizePx = { width: 360, height: 204 };

  const first = minimap.draw(recordingContext(), { pose: player, sizePx, spanWU: 5000, state });
  const eventMark = first.find((m) => m.layerId === 'world-events');
  assert.ok(eventMark, 'the collector reaches a world-event mark for the scope');

  // Stand on the mark: it projects to the scope centre, so the painted ring's
  // arc lands there at the scope ring radius.
  const atMark = { pos: { x: eventMark.x, z: eventMark.z }, rot: 0 };
  const onCtx = recordingContext();
  const onMarks = minimap.draw(onCtx, { pose: atMark, sizePx, spanWU: 600, state });
  assert.ok(onMarks.some((m) => m.layerId === 'world-events'), 'Events on returns the mark');
  assert.ok(onCtx.arcs.some((a) => Math.abs(a.x - 180) < 0.5 && Math.abs(a.y - 102) < 0.5 && a.r === 5),
    'Events on paints the mark ring at the projected centre');

  const offCtx = recordingContext();
  const offMarks = minimap.draw(offCtx, { pose: atMark, sizePx, spanWU: 600, state, events: false });
  assert.ok(!offMarks.some((m) => m.layerId === 'world-events'), 'Events off returns no world-event marks');
  assert.ok(!offCtx.arcs.some((a) => Math.abs(a.x - 180) < 0.5 && Math.abs(a.y - 102) < 0.5 && a.r === 5),
    'Events off paints no mark ring at the projected centre');
});

test('local chart open takes the framing painted by flight', () => {
  const state = createGameState(31);
  const model = new ChartWorldModel();
  model.refresh(state);
  const minimap = createChartGroundViewport({ model, view: { draw() {} } });
  const g = new Proxy({}, { get: () => () => {} });
  minimap.draw(g, { state, pose: { pos: { x: 120, z: -40 } }, sizePx: 200, spanWU: 5000 });
  const screen = Object.create(chartScreen);
  for (const name of ['_syncReduceMotion', '_subscribeKills', '_restoreScreenState', '_syncMarketCommoditySelector', '_syncPublicIdentity', '_syncScaleButtons']) screen[name] = () => {};
  const ctx = { state, screenManager: { pushScreen() { screen.onShow(ctx); return true; } } };
  assert.equal(openGalaxyMap(ctx, { focus: MAP_FOCUS.LOCAL, source: 'keyboard' }), true);
  assert.deepEqual(screen._camera.focusGlobal, minimap.framing().focusGlobal);
  assert.ok(Math.abs(screen._camera.spanWU - minimap.framing().spanWU) < 1e-6);
});
