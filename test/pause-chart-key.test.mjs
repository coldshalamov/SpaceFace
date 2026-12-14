import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createUiInput } from '../src/ui/input.js';
import { peekMapOpenIntent } from '../src/ui/mapAuthority.js';
import { pauseMapAction } from '../src/ui/kit/objectiveLines.js';
import { pauseScreen } from '../src/ui/screens/pause.js';

class Target {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) { const rows = this.listeners.get(type) || []; rows.push(fn); this.listeners.set(type, rows); }
  removeEventListener(type, fn) { this.listeners.set(type, (this.listeners.get(type) || []).filter((row) => row !== fn)); }
  dispatch(type, event) { for (const fn of this.listeners.get(type) || []) fn(event); }
}

const LOCAL_WAYPOINT = {
  sectorId: 'sector_helios_prime',
  pos: { x: 300, z: 100 },
  label: 'Depot rock',
  missionId: 'mission_47a',
};

function pauseState() {
  return {
    mode: 'paused',
    ui: {},
    settings: {},
    world: { currentSectorId: 'sector_helios_prime' },
    nav: { waypoint: { ...LOCAL_WAYPOINT } },
  };
}

// The pause sheet is top of the stack. uiInput's modal branch asks getActiveScreenDef() for the
// screen's own onKey, exactly as it does in the game; openPauseMapReview pushes through the same
// manager.
function withPauseInput(state, run) {
  const previousDoc = globalThis.document, previousWindow = globalThis.window;
  const doc = new Target(), win = new Target();
  doc.body = { tagName: 'BODY' };
  doc.activeElement = doc.body;
  doc.documentElement = { classList: { add() {}, remove() {} } };
  doc.getElementById = () => null;
  globalThis.document = doc; globalThis.window = win;
  const opened = [];
  const manager = {
    isOpen: () => true,
    top: () => 'pause',
    getActiveScreenDef: () => pauseScreen,
    pushScreen(id) { opened.push(id); return true; },
    popScreen() {},
    hasScreen() { return true; },
    locked: () => false,
  };
  const input = createUiInput(
    { state, bus: createBus(), registry: { get: () => null }, screenManager: manager },
    manager,
  );
  const press = (key, extra = {}) => {
    const ev = {
      key,
      code: `Key${key.toUpperCase()}`,
      target: doc.body,
      shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
      repeat: false,
      preventDefault() {}, stopPropagation() {},
      ...extra,
    };
    assert.doesNotThrow(() => doc.dispatch('keydown', ev), `the pause def handles ${key} without throwing`);
    return ev;
  };
  try {
    return run({ doc, press, opened });
  } finally {
    input.dispose();
    globalThis.document = previousDoc; globalThis.window = previousWindow;
  }
}

test('M and N on the pause sheet open the chart with the action the row names', () => {
  const state = pauseState();
  withPauseInput(state, ({ press, opened }) => {
    // A local marker: the row reads "Chart (M)" and frames the live marker.
    const local = pauseMapAction(state);
    assert.equal(local.label, 'Chart (M)');
    assert.equal(local.focus, 'local');

    press('m');
    assert.deepEqual(opened, ['galaxyMap'], 'M reaches the chart through openGalaxyMap');
    let intent = peekMapOpenIntent(state);
    assert.ok(intent, 'the open carries a chart intent, not a bare push');
    assert.equal(intent.focus, local.focus);
    assert.equal(intent.sectorId, local.sectorId);
    assert.equal(intent.stationId, local.stationId);
    assert.deepEqual(intent.pos, local.pos);
    assert.equal(intent.missionId, local.missionId);
    assert.equal(intent.label, local.label);
    assert.equal(intent.source, 'pause');
    assert.equal(state.ui.mapOpen, true, 'the map presence latch is set');

    // An inter-system route: the row now reads "Chart (N)" and opens at galaxy framing.
    opened.length = 0;
    state.ui.mapOpenIntent = null;
    state.nav.waypoint = { sectorId: 'sector_tethys_junction' };
    const remote = pauseMapAction(state);
    assert.equal(remote.label, 'Chart (N)');
    assert.equal(remote.focus, 'galaxy');
    press('n');
    assert.deepEqual(opened, ['galaxyMap'], 'N reaches the chart for an inter-system route');
    intent = peekMapOpenIntent(state);
    assert.equal(intent.focus, 'galaxy');
    assert.equal(intent.sectorId, 'sector_tethys_junction');
    assert.equal(intent.pos, null);
    assert.equal(intent.missionId, remote.missionId);
    assert.equal(intent.label, 'Chart (N)');
    assert.equal(intent.source, 'pause');
  });
});

test('T on the pause sheet opens the Pilot Tree its row keycap advertises', () => {
  withPauseInput(pauseState(), ({ press, opened }) => {
    press('t');
    assert.deepEqual(opened, ['pilotTree'], "T reaches the Pilot Tree through the row's own push");
  });
});

test('the pause chart key stays quiet for repeats, typing, Swarm runs, no marker and other keys', () => {
  const state = pauseState();
  withPauseInput(state, ({ doc, press, opened }) => {
    const nothingOpened = (label) => {
      assert.deepEqual(opened, [], `${label}: no screen is pushed`);
      assert.equal(peekMapOpenIntent(state), null, `${label}: no chart intent is written`);
    };

    press('m', { repeat: true });
    nothingOpened('key repeat');

    const field = { tagName: 'INPUT' };
    doc.activeElement = field;
    press('m', { target: field });
    nothingOpened('a text field focused');
    doc.activeElement = doc.body;

    state.run = { kind: 'survival', phase: 'active' };
    press('m');
    nothingOpened('a live Swarm run');
    delete state.run;

    state.nav = {};
    assert.equal(pauseMapAction(state), null, 'no waypoint means no chart row');
    press('n');
    nothingOpened('no waypoint');

    state.nav = { waypoint: { ...LOCAL_WAYPOINT } };
    press('z');
    nothingOpened('a key the row does not name');
    assert.equal(
      pauseScreen.onKey({ key: 'z', code: 'KeyZ', target: doc.body }, { state }),
      false,
      'the def itself declines a key it does not advertise',
    );
  });
});
