// fh2-gap-accessibility-pack — Vision, Hearing and Controls through the live producers:
// the real settings write path (_set), the real audio play admission, and the real capture
// handlers. No hand-set result fields: every assertion reads state a producer wrote.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import {
  applyAccessibility, getFlashIntensity, getFlashReduced, normalizeFlashIntensity,
  semanticColor, semanticShape,
} from '../src/ui/accessibility.js';
import { screenShakeScale } from '../src/render/feel.js';
import { settingsScreen, uiScaleRow, shakeRow, REBINDABLE } from '../src/ui/screens/settings.js';
import { audio } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { DEFAULTS as INPUT_DEFAULTS, resolveActionCodes } from '../src/data/inputBindingLabels.js';
import { resolveGamepadBindings, GAMEPAD_DEFAULT_BINDINGS } from '../src/systems/gamepad.js';
import { getGamepadCaptureHandler, setGamepadCaptureHandler } from '../src/ui/bindings.js';

function fakeRoot() {
  const vars = new Map();
  const classes = new Set();
  return {
    vars, classes,
    classList: {
      add: (c) => classes.add(c), remove: (c) => classes.delete(c),
      toggle: (c, force) => { if (force) classes.add(c); else classes.delete(c); },
      contains: (c) => classes.has(c),
    },
    style: { setProperty: (k, v) => vars.set(k, v) },
  };
}

test('Vision: flash slider and shake slider take effect through _set + applyAccessibility + feel reader', () => {
  const state = createGameState(4242);
  const root = fakeRoot();
  const bus = createBus();
  // The boot/settings:changed path in main applies accessibility; mirror it exactly.
  bus.on('settings:changed', () => applyAccessibility(state.settings, root));
  const ctx = { state, bus };

  settingsScreen._set(ctx, 'accessibility', 'flashIntensity', 40);
  assert.equal(getFlashIntensity(), 40);
  assert.equal(getFlashReduced(), true, 'at the reduced preset, strobe suppression engages');
  assert.equal(state.settings.accessibility.flashReduce, true, 'the derived boolean every flash consumer reads');
  assert.equal(root.vars.get('--sf-flash-intensity'), '0.4');
  assert.equal(normalizeFlashIntensity(state.settings), 40);

  settingsScreen._set(ctx, 'accessibility', 'flashIntensity', 100);
  assert.equal(getFlashReduced(), false);
  assert.equal(state.settings.accessibility.flashReduce, false);

  settingsScreen._set(ctx, 'video', 'screenShake', 25);
  assert.equal(screenShakeScale(state.settings), 0.25, 'the one shake reader scales the camera amplitude');

  settingsScreen._set(ctx, null, 'uiScale', 1.2);
  assert.equal(root.vars.get('--ui-scale'), '1.2', 'UI scale reaches the real root variable');

  // Old blobs: no flashIntensity key derives from the boolean it replaced.
  assert.equal(normalizeFlashIntensity({ accessibility: { flashReduce: true } }), 40);
  assert.equal(normalizeFlashIntensity({ accessibility: {} }), 100);
  assert.equal(normalizeFlashIntensity({ accessibility: { flashIntensity: 'junk', flashReduce: true } }), 40);
});

test('Vision: UI scale editor is 80-130 step 10, shake row writes the one shake key', () => {
  const seen = [];
  const build = {
    slider: (label, get, min, max, step) => { seen.push([label, min, max, step]); return null; },
    shortcut: () => null,
  };
  uiScaleRow(build, { uiScale: 1 }, true, () => {});
  assert.deepEqual(seen[0], ['UI scale', 0.8, 1.3, 0.1]);

  let written = null;
  shakeRow(build, { video: { screenShake: 80 } }, true, (section, key, value) => { written = [section, key, value]; });
  assert.deepEqual(seen[seen.length - 1], ['Screen shake', 0, 100, 5]);
  assert.equal(written, null, 'building the row writes nothing');
});

test('Vision: colour-blind palettes swap hostile colour while silhouettes stay the primary read', () => {
  assert.notEqual(semanticColor('hostile', 'deuteranopia'), semanticColor('hostile', 'none'));
  assert.notEqual(semanticColor('hostile', 'protanopia'), semanticColor('hostile', 'none'));
  assert.notEqual(semanticColor('hostile', 'deuteranopia'), semanticColor('friendly', 'deuteranopia'),
    'hostile and friendly stay apart under the preset');
  assert.equal(semanticShape('hostile'), 'triangle');
  assert.equal(semanticShape('pickup'), 'diamond', 'pickup keeps its diamond silhouette');
});

// --- Hearing: real audio plays through audioSystem admission (Web Audio boundary only). ---
function param() {
  return { value: 0, cancelScheduledValues() {}, setValueAtTime() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} };
}
function node() {
  return { gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(),
    playbackRate: param(), connect() {}, disconnect() {}, start() {}, stop() {} };
}
function ear(settings) {
  const state = { tick: 1, simTime: 1, playerId: 1, player: { heat: 0 },
    settings, entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, rot: 0 }]]), entityList: [] };
  const bus = createBus(), captions = [];
  bus.on('presentation:caption', (p) => captions.push(p));
  const host = Object.create(audio);
  host.init({ state, bus });
  const ctx = { currentTime: 1, state: 'running', sampleRate: 1000,
    createGain: node, createOscillator: node, createBiquadFilter: node, createBufferSource: node,
    createStereoPanner: node, createWaveShaper: node, createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { sampleRate, getChannelData(i) { return data[i]; } };
    }, close() { this.state = 'closed'; return Promise.resolve(); } };
  Object.assign(host.rt, { ctx, sfxBus: node(), combatBus: node(), uiBus: node(),
    ambientBus: node(), engineBus: node(), commsBus: node(), _samples: null });
  return { host, bus, captions, state };
}

test('Hearing: the four key sounds caption by default even with Gameplay captions off', () => {
  const cases = [
    ['sfx_comms_key_click', 'hail', 'Radio keys open.'],
    ['sfx_lock_break', 'lockBreak', 'Target lock breaks.'],
    ['sfx_champion_arrive', 'bossPhase', 'A champion arrives.'],
    ['sfx_round_clear', 'handDeal', 'Round clear.'],
  ];
  for (const [recipeId, key, expected] of cases) {
    const settings = createGameState(777).settings;
    settings.accessibility.captions = false; // the shipped global default (opt-in)
    const h = ear(settings);
    try {
      const voice = h.host.play(recipeId, {});
      assert.ok(voice, `${recipeId} admits a real voice`);
      h.bus.flush();
      assert.deepEqual(h.captions.map((p) => p.text), [expected], `${recipeId} captions by default`);
      assert.equal(h.captions[0].keyCaption, key);
    } finally { h.host.destroy(); }
  }
});

test('Hearing: turning one key caption off through _set silences only that sound', () => {
  const state = createGameState(778);
  const bus = createBus();
  const ctx = { state, bus };
  settingsScreen._set(ctx, 'accessibility', 'captions', false);
  settingsScreen._set(ctx, 'accessibility', 'keyCaptions', { lockBreak: false });

  const h = ear(state.settings);
  try {
    assert.ok(h.host.play('sfx_lock_break', {}));
    h.bus.flush();
    assert.equal(h.captions.length, 0, 'lock break stays silent once its key is off');
  } finally { h.host.destroy(); }

  const h2 = ear(state.settings);
  try {
    assert.ok(h2.host.play('sfx_champion_arrive', {}));
    h2.bus.flush();
    assert.deepEqual(h2.captions.map((p) => p.text), ['A champion arrives.'], 'other keys still caption');
  } finally { h2.host.destroy(); }
});

// --- Controls: real capture handlers with the real commit paths. ---
function fakeWindow() {
  const listeners = { keydown: [], mousedown: [] };
  globalThis.window = {
    addEventListener(type, fn) { listeners[type]?.push(fn); },
    removeEventListener(type, fn) {
      const list = listeners[type] || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
  };
  return listeners;
}
function fakeBtn() {
  const classes = new Set();
  return {
    textContent: 'KeyX', id: '',
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
    setAttribute() {}, removeAttribute() {}, closest: () => null,
  };
}

test('Controls: a keyboard conflict swaps places and the swapped key fires the real action', () => {
  const listeners = fakeWindow();
  const state = createGameState(779);
  state.settings.controls = { bindings: null, flightMode: 'assisted' };
  const bus = createBus();
  const ctx = { state, bus, gamepad: {} };
  const base = INPUT_DEFAULTS.BINDINGS;
  const live = {};
  for (const action of REBINDABLE) live[action] = (base[action] || []).slice();
  const forwardDefault = base.forward[0];
  const scanDefault = base.scanPulse[0];
  const realRender = settingsScreen._render;
  settingsScreen._render = function () {};
  try {
    settingsScreen._capture(ctx, fakeBtn(), 'forward', live, base);
    listeners.keydown[0]({ code: scanDefault, preventDefault() {}, stopPropagation() {} });
    assert.equal(settingsScreen._capturing, false, 'a swap closes the listen, no refusal');
    // Both verbs kept a key, and the real input resolver now fires forward on scan's old key.
    assert.ok(resolveActionCodes({ settings: state.settings }, 'forward').includes(scanDefault));
    assert.ok(resolveActionCodes({ settings: state.settings }, 'scanPulse').includes(forwardDefault));
    // Persistence: the swapped map round-trips a save-shaped copy unchanged.
    const restored = JSON.parse(JSON.stringify(state.settings.controls.bindings));
    const restoredSettings = { controls: { bindings: restored } };
    assert.ok(resolveActionCodes({ settings: restoredSettings }, 'forward').includes(scanDefault));
    // No duplicate: each code resolves to exactly one of the pair.
    const fwd = resolveActionCodes({ settings: state.settings }, 'forward');
    const scan = resolveActionCodes({ settings: state.settings }, 'scanPulse');
    assert.ok(!(fwd.includes(scanDefault) && scan.includes(scanDefault)), 'never silently duplicated');
  } finally {
    settingsScreen._render = realRender;
    delete globalThis.window;
  }
});

test('Controls: a pad conflict swaps through the real pad commit and resolver', () => {
  fakeWindow();
  const state = createGameState(780);
  const bus = createBus();
  const ctx = { state, bus, gamepad: {} };
  const liveMap = resolveGamepadBindings(state.settings);
  const fireBtn = (liveMap.fire || [])[0] || GAMEPAD_DEFAULT_BINDINGS.fire[0];
  const scanBtn = (liveMap.scanPulse || [])[0];
  const realRender = settingsScreen._render;
  settingsScreen._render = function () {};
  try {
    settingsScreen._capturePad(ctx, fakeBtn(), 'scanPulse', liveMap);
    const handler = getGamepadCaptureHandler();
    assert.equal(typeof handler, 'function');
    handler(fireBtn);
    assert.equal(settingsScreen._capturing, false, 'a pad swap closes the listen');
    const resolved = resolveGamepadBindings(state.settings);
    assert.ok((resolved.scanPulse || []).includes(fireBtn), 'scanPulse now owns the pressed button');
    if (scanBtn) {
      assert.ok((resolved.fire || []).includes(scanBtn), 'fire took scanPulse\u2019s previous button');
    }
  } finally {
    settingsScreen._render = realRender;
    setGamepadCaptureHandler(null);
    delete globalThis.window;
  }
});
