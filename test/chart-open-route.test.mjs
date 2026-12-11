import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createUiInput } from '../src/ui/input.js';
import { takeMapOpenIntent } from '../src/ui/mapAuthority.js';
import { applyMapOpenIntentToView, galaxyMapScreen } from '../src/ui/galaxyMap.js';
import { MAP_PRESET_SPAN_WU } from '../src/ui/chart/chartInput.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';

class Target {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) { const rows = this.listeners.get(type) || []; rows.push(fn); this.listeners.set(type, rows); }
  removeEventListener(type, fn) { this.listeners.set(type, (this.listeners.get(type) || []).filter(row => row !== fn)); }
  dispatch(type, event) { for (const fn of this.listeners.get(type) || []) fn(event); }
}

test('M and N open the same chart with ship and system framing through the keyboard route', () => {
  const previousDoc = globalThis.document, previousWindow = globalThis.window;
  const doc = new Target(), win = new Target();
  doc.body = { tagName: 'BODY' }; doc.activeElement = doc.body;
  doc.documentElement = { classList: { add() {}, remove() {} } };
  doc.getElementById = () => null;
  globalThis.document = doc; globalThis.window = win;
  const sectorId = 'sector_tethys_junction';
  const playerPos = sectorLocalToGlobalForSector({ x: 300, z: 100 }, sectorId);
  const state = { mode: 'flight', ui: {}, settings: {}, playerId: 1,
    entities: new Map([[1, { id: 1, pos: playerPos }]]),
    world: { currentSectorId: sectorId },
    nav: { waypoint: { sectorId: 'sector_helios_prime', label: 'Remote objective' } } };
  const opened = [];
  const manager = { isOpen: () => false, top: () => null,
    pushScreen(id) { opened.push({ id, intent: takeMapOpenIntent(state) }); return true; } };
  const input = createUiInput({ state, bus: createBus(), registry: { get: () => null } }, manager);
  const press = key => doc.dispatch('keydown', { key, code: `Key${key.toUpperCase()}`, target: doc.body,
    preventDefault() {}, stopPropagation() {} });
  try {
    press('m'); press('n');
    assert.deepEqual(opened.map(row => row.id), ['galaxyMap', 'galaxyMap']);
    assert.equal(opened[0].intent.focus, 'local');
    assert.equal(opened[1].intent.focus, 'system');
    assert.equal(opened[1].intent.sectorId, sectorId);
    const view = applyMapOpenIntentToView({}, opened[1].intent, state);
    assert.equal(view.zoom, 2, 'a remote objective cannot replace the system view with galaxy scale');
    const priorCtx = galaxyMapScreen._ctx, priorCamera = galaxyMapScreen._camera;
    try {
      galaxyMapScreen._ctx = { state };
      const camera = galaxyMapScreen._adoptCameraFromLegacyView(state, view);
      assert.deepEqual(camera.focusGlobal, sectorLocalToGlobalForSector({ x: 0, z: 0 }, sectorId));
      assert.equal(camera.spanWU, galaxyMapScreen._systemSpan() || MAP_PRESET_SPAN_WU.system);
    } finally { galaxyMapScreen._ctx = priorCtx; galaxyMapScreen._camera = priorCamera; }
  } finally {
    input.dispose(); globalThis.document = previousDoc; globalThis.window = previousWindow;
  }
});

