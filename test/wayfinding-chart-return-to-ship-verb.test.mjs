import assert from 'node:assert/strict';
import test from 'node:test';
import { galaxyMapScreen } from '../src/ui/galaxyMap.js';
import { createMapCamera, chartKeyAction } from '../src/ui/chart/chartInput.js';
import { resolveMapFramingActions } from '../src/ui/mapAuthority.js';

test('the live chart pans and returns through C without losing the zoom or changing layers', () => {
  const playerGlobal = { x: 14200, z: -3920 };
  const context = { playerGlobal };
  const screen = Object.create(galaxyMapScreen);
  screen._ctx = { state: {} };
  screen._canvas = { getBoundingClientRect: () => ({ width: 1280, height: 720 }) };
  screen._camera = createMapCamera({ focusGlobal: playerGlobal, spanWU: 18500 });
  screen._navContext = () => context;
  screen._draw = screen._wake = screen._syncLegacyFromCamera = () => {};
  const framing = () => resolveMapFramingActions(context, { camera: screen._camera });
  assert.ok(framing().returnToShip.centred);
  screen._chartAction({ type: chartKeyAction({ key: 'ArrowRight' }) });
  screen._lastFramingActions = framing();
  assert.equal(screen._lastFramingActions.returnToShip.centred, false);
  assert.equal(chartKeyAction({ key: 'c', ctrlKey: true }), null);
  const span = screen._camera.spanWU;
  screen._chartAction({ type: chartKeyAction({ key: 'C' }) });
  assert.deepEqual(screen._camera.focusGlobal, playerGlobal);
  assert.equal(screen._camera.spanWU, span);
  assert.ok(framing().returnToShip.centred);
  assert.equal(resolveMapFramingActions({}, { camera: screen._camera }).returnToShip.available, false);
});
