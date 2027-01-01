import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createGamepad, resolveGamepadBindings } from '../src/systems/gamepad.js';
import { createUiInput } from '../src/ui/input.js';
import { attachHoldVerb } from '../src/ui/kit/holdVerb.js';
import { confirm, dismissConfirm } from '../src/ui/confirm.js';
import { crucibleRefitScreen } from '../src/ui/screens/crucibleDraft.js';
import { crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { pauseScreen } from '../src/ui/screens/pause.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import { TITLE_DOORS_LAYOUT_CSS } from '../src/ui/orrery/titleDoorsLayouts.js';
import { CRUCIBLE_RESULTS_LAYOUT_CSS, RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';
import { createStationApp } from '../src/ui/station/stationApp.js';
import { createScreenMemory } from '../src/ui/screenMemory.js';
import { serviceQuote } from '../src/ui/station/serviceQuotes.js';
import { createTitleInput } from '../src/ui/titleEntry.js';
import { isPhotoModeActive } from '../src/render/camera.js';
import { createLoadingPresenter } from '../src/ui/loadingPresenter.js';
import { installDom } from './helpers/mini-dom.mjs';

function padMenu(t, simLane) {
  const dom = installDom();
  const { document } = dom;
  document.addEventListener ||= () => {};
  document.removeEventListener ||= () => {};
  const pad = { id: 'pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const win = globalThis.window;
  globalThis.window = new EventTarget();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [pad] } });
  const state = createGameState(42);
  state.mode = 'paused';
  state.ui.screenStack.push('settings');
  const bus = createBus();
  const gamepad = createGamepad({ state, bus });
  const manager = {
    isOpen: () => !!state.ui.screenStack.length,
    top: () => state.ui.screenStack.at(-1),
    getActiveScreenDef: () => ({ id: 'settings' }),
  };
  const ui = createUiInput({ state, bus, gamepad, simLane }, manager);
  t.after(() => {
    ui.dispose();
    dom.restore();
    globalThis.window = win;
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const press = (index, ticks = 1, dt = 0.05) => {
    pad.buttons.forEach((b, i) => { b.pressed = i === index; b.value = Number(b.pressed); });
    for (let i = 0; i < ticks; i++) { state.tick++; ui.tick(dt); }
  };
  return { document, state, manager, press, pad, bus, gamepad, tick: () => { state.tick++; ui.tick(.05); } };
}

test('a quick Back cancels only the current rebind, a deliberate hold binds it on release', t => {
  const ctx = padMenu(t);
  const { document, press, state, gamepad, manager } = ctx;
  const screen = Object.create(settingsScreen);
  screen._render = () => {};
  manager.getActiveScreenDef = () => screen;
  const btn = document.createElement('button');
  document.body.append(btn);
  btn.textContent = 'RT';
  const map = () => resolveGamepadBindings(state.settings);
  const before = map();
  press(-1);
  try {
    screen._capturePad(ctx, btn, 'fire', before);
    assert.match(btn.textContent, /B.*cancel.*hold.*bind/i);
    press(1, 2);
    press(-1);
    assert.equal(screen._capturing, false);
    assert.equal(gamepad.captureMode, false);
    assert.equal(btn.textContent, 'RT');
    assert.deepEqual(map(), before);
    assert.equal(manager.top(), 'settings');

    screen._capturePad(ctx, btn, 'fire', map());
    press(1, 30);
    assert.match(btn.textContent, /Release to bind B/i);
    assert.deepEqual(map(), before, 'no swap until release');
    window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', code: 'Escape' }));
    press(-1);
    assert.equal(screen._capturing, false);
    assert.deepEqual(map(), before, 'keyboard Escape cancels even an armed pad bind');
    assert.equal(manager.top(), 'settings');

    screen._capturePad(ctx, btn, 'fire', map());
    press(1, 30);
    press(-1);
    assert.deepEqual(map().fire, ['cancel']);
    assert.equal(screen._capturing, false);
    assert.equal(manager.top(), 'settings');
  } finally { screen.onEscape(); }
});

test('pad capture respects remapped Back and a carried opener never becomes its chord', t => {
  const ctx = padMenu(t);
  const { document, press, state, manager, pad, tick } = ctx;
  const screen = Object.create(settingsScreen);
  manager.getActiveScreenDef = () => screen;
  const btn = document.createElement('button');
  document.body.append(btn);
  const commits = [];
  screen._commitPadBind = (ctx, action, name) => commits.push([action, name]);
  state.settings.controls.gamepad = { enabled: true, bindings: { cancel: ['alt'] } };
  const map = resolveGamepadBindings(state.settings);
  press(-1);
  press(0);
  try {
    screen._capturePad(ctx, btn, 'fire', map);
    assert.match(btn.textContent, /Y.*cancel/i);
    pad.buttons[3] = { pressed: true, value: 1 };
    tick();
    press(-1);
    assert.deepEqual(commits, []);
    assert.equal(screen._capturing, false);
    assert.equal(manager.top(), 'settings');
  } finally { screen.onEscape(); }
});

function mountedRunScreen(t, def, owner) {
  const rig = padMenu(t);
  const { document, state, manager, bus } = rig;
  wireMiniDomDataset(document);
  const screen = Object.create(def);
  const screens = document.createElement('div');
  screens.id = 'screens';
  document.body.append(screens);
  const root = document.createElement('section');
  root.setAttribute('data-screen', screen.id);
  screens.append(root);
  state.ui.screenStack.push(screen.id);
  manager.getActiveScreenDef = () => screen;
  const ctx = { state, bus, screenManager: manager, registry: { get: () => owner } };
  state.run = { kind: 'survival', ruleset: 'swarm', phase: def === crucibleRefitScreen ? 'refit' : 'ended', wave: 10, credits: 25 };
  screen.mount(root, ctx);
  screen.onShow(ctx);
  t.after(() => screen.dispose());
  rig.press(-1);
  return { ...rig, root, screen };
}

for (const [outcome, wave, back] of [['defeat', 3, 'hangar'], ['victory', 30, 'take-win']]) {
  test(`Run Over ${outcome}: Back points to a way out without triggering it`, t => {
    const result = { outcome, wave, ruleset: 'swarm', seed: 4242, arenaId: 'helios_core', picks: [] };
    const { screen, document, bus, press, manager } = mountedRunScreen(t, crucibleResultsScreen, { lastResult: () => result });
    const emitted = [];
    for (const name of ['game:exitToMenu', 'ui:popScreen', 'ui:closeAll', 'run:swarmDeepRequested', 'game:new', 'ui:cancel']) {
      bus.on(name, () => emitted.push(name));
    }
    bus.on('audio:cue', p => { if (p.id === 'ui_back') emitted.push(p.id); });
    const primary = screen._regions.again;
    primary.focus();
    screen._runOverOpenedAt = performance.now();
    press(1);
    screen._runOverOpenedAt -= 1000;
    press(1, 3);
    assert.equal(document.activeElement, primary, 'holding B through the entrance cannot change the choice');
    press(-1);
    press(1);
    assert.equal(document.activeElement.dataset.action, back);
    press(-1);
    primary.focus();
    window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape', code: 'Escape' }));
    assert.equal(document.activeElement.dataset.action, back);
    assert.equal(manager.top(), screen.id);
    assert.deepEqual(emitted, []);
    press(0);
    assert.equal(emitted.filter(name => name === 'game:exitToMenu').length, 1);
    assert.ok(!emitted.includes('run:swarmDeepRequested'));
  });
}

test('Back on a challenge closes Share first and leaves Play again and Change ship available', t => {
  const result = { outcome: 'defeat', wave: 5, ruleset: 'swarm', seed: 4242, arenaId: 'helios_core', dailyDateKey: '2026-12-05' };
  const { screen, root, document, press } = mountedRunScreen(t, crucibleResultsScreen, { lastResult: () => result });
  screen._runOverOpenedAt -= 1000;
  const share = root.querySelector('.sf-runover__share-toggle');
  share.click();
  assert.equal(root.querySelector('.sf-runover__share').hidden, false);
  press(1);
  assert.equal(root.querySelector('.sf-runover__share').hidden, true);
  assert.equal(document.activeElement, share);
  press(-1);
  press(1);
  assert.equal(document.activeElement.dataset.action, 'hangar');
  assert.equal(screen._runOverDismissed, false);
  assert.equal(screen._regions.again.dataset.action, 'again');
});

test('Bench pad Left/Right steps the focused spare and only A fits the shown instance', t => {
  const spares = [{ instanceId: 11, name: 'Pulse laser' }, { instanceId: 22, name: 'Scattergun' }];
  const { screen, bus, document, press } = mountedRunScreen(t, crucibleRefitScreen, {
    lastNotice: () => '', currentOffers: () => [],
    refitRows: () => [{ slotIndex: 0, slotType: 'weapon', spares }],
  });
  const fits = [];
  bus.on('run:refitFitRequested', p => fits.push(p.instanceId));
  screen._stay?.click();
  screen._controls.find(b => b.dataset.control === 'part').focus();
  press(15);
  assert.match(document.activeElement.textContent, /Scattergun/);
  press(-1);
  press(14);
  assert.match(document.activeElement.textContent, /Pulse laser/);
  press(-1);
  press(15);
  assert.deepEqual(fits, []);
  press(-1);
  press(0);
  assert.deepEqual(fits, [22]);
});

test('Run Over pad A uses Play Again from screen focus and respects a deliberate second choice', t => {
  const { document, state, press } = padMenu(t);
  state.ui.screenStack.push('runOver');
  const screens = document.createElement('div');
  screens.id = 'screens';
  document.body.appendChild(screens);
  const panel = document.createElement('div');
  panel.setAttribute('data-screen', 'runOver');
  panel.setAttribute('tabindex', '-1');
  screens.appendChild(panel);
  panel.focus(); // screenManager's fallback when the actions have not mounted yet
  press(-1);
  const answers = [];
  const again = document.createElement('button');
  again.setAttribute('data-pad-primary', 'true');
  again.addEventListener('click', () => answers.push('again'));
  const leave = document.createElement('button');
  leave.addEventListener('click', () => answers.push('leave'));
  panel.appendChild(again);
  panel.appendChild(leave);
  press(0, 2);
  press(-1);
  leave.focus();
  press(0);
  assert.deepEqual(answers, ['again', 'leave']);
});

test('a failed launch answers the pad and Escape: A tries again, B and Escape go back to the menu', (t) => {
  for (const [how, expected] of [['a', 'game:retryStart'], ['b', 'game:exitToMenu'], ['escape', 'game:exitToMenu']]) {
    const { document, state, press } = padMenu(t);
    const keys = new EventTarget();
    document.defaultView = keys;
    const overlay = document.createElement('div');
    overlay.id = 'boot-overlay';
    document.body.appendChild(overlay);
    const bus = createBus();
    const heard = [];
    for (const name of ['game:retryStart', 'game:exitToMenu']) bus.on(name, () => heard.push(name));
    const presenter = createLoadingPresenter({ document, bus, state });
    bus.emit('game:startFailed', { code: 'SIM_WORKER_UNAVAILABLE', stage: 'render-pipelines' });
    const pane = overlay.querySelector('.sf-launch-failed');
    assert.equal(document.activeElement, pane.querySelector('button'), 'Try again holds focus');
    if (how === 'escape') {
      const event = new Event('keydown', { cancelable: true });
      event.key = 'Escape';
      keys.dispatchEvent(event);
      assert.equal(event.defaultPrevented, true);
    } else { press(-1); press(how === 'a' ? 0 : 1); }
    assert.deepEqual(heard, [expected], how);
    presenter.destroy();
  }
});

function wireMiniDomDataset(doc) {
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    node.dataset = new Proxy({}, {
      set(target, prop, value) {
        target[prop] = value;
        node.attributes['data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] = String(value);
        return true;
      },
      deleteProperty(target, prop) {
        delete target[prop];
        delete node.attributes['data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())];
        return true;
      },
    });
    node.style.removeProperty = (name) => { delete node.style[name]; };
    node.getClientRects = () => {
      for (let n = node; n && n.nodeType === 1; n = n.parentNode) if (n.hasAttribute('hidden')) return [];
      return [{}];
    };
    return node;
  };
}

function makeFakeWindow() {
  const listeners = new Map();
  return {
    innerWidth: 1600,
    innerHeight: 900,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'c' : 'b'}`;
      const list = listeners.get(key) || [];
      if (!list.includes(fn)) list.push(fn);
      listeners.set(key, list);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'c' : 'b'}`;
      const list = listeners.get(key);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    emitKey(type, init = {}) {
      const ev = {
        type,
        key: init.key || '',
        code: init.code || '',
        repeat: !!init.repeat,
        shiftKey: !!init.shiftKey,
        ctrlKey: !!init.ctrlKey,
        altKey: !!init.altKey,
        metaKey: !!init.metaKey,
        target: init.target || null,
        defaultPrevented: false,
        cancelBubble: false,
        stoppedImmediate: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.cancelBubble = true; },
        stopImmediatePropagation() { this.cancelBubble = true; this.stoppedImmediate = true; },
      };
      for (const phase of ['c', 'b']) {
        for (const fn of [...(listeners.get(`${type}:${phase}`) || [])]) {
          fn(ev);
          if (ev.stoppedImmediate) return ev;
        }
        if (ev.cancelBubble) return ev;
      }
      return ev;
    },
  };
}

test('X must start a fresh refit hold after flight, focus loss or a menu change', t => {
  const { document, state, manager, press } = padMenu(t, 'worker');
  let extracted = 0;
  const refit = Object.create(crucibleRefitScreen);
  refit._doorShowing = true;
  refit._extractHold = attachHoldVerb(document.createElement('button'), { ms: 600, onFire: () => extracted++ });
  manager.getActiveScreenDef = () => manager.top() === refit.id ? refit : { id: manager.top() };
  state.ui.screenStack.pop();
  state.mode = 'flight';
  press(-1);
  press(2);
  state.mode = 'paused';
  state.run = { kind: 'survival', phase: 'refit', ruleset: 'swarm', wave: 10, score: 5 };
  state.ui.screenStack.push(refit.id);
  press(2, 16);
  assert.equal(extracted, 0, 'holding X across the refit transition cannot end a run');
  press(-1);
  press(2, 1, 0.8);
  assert.equal(extracted, 0, 'a stalled frame before the press is not hold time');
  press(2, 6);
  window.dispatchEvent(new Event('blur'));
  press(-1);
  press(2, 16);
  window.dispatchEvent(new Event('focus'));
  press(2, 16);
  assert.equal(extracted, 0, 'background input cannot complete or re-arm a hold');
  press(-1);
  press(2, 7);
  state.ui.screenStack.push('settings');
  press(2);
  state.ui.screenStack.pop();
  press(2, 16);
  assert.equal(extracted, 0, 'returning to refit requires a new press');
  press(-1);
  press(2, 16);
  assert.equal(extracted, 1, 'a fresh hold still extracts exactly once');
});

test('a controller walks Reset, cancels with B, then commits only a fresh full hold', async t => {
  const { document, press } = padMenu(t);
  async function choose(cancel) {
    const result = settingsScreen._askBindingReset('pad layout');
    const ok = document.querySelector('.sf-confirm__ok');
    assert.match(ok.textContent, /^Hold · /);
    assert.ok(ok.querySelector('.dp-holdring'));
    assert.notEqual(document.activeElement, ok);
    press(-1);
    press(15); press(-1);
    assert.equal(document.activeElement, ok);
    press(0, 8); press(-1);
    assert.ok(document.querySelector('.sf-confirm__ok'));
    if (cancel) press(1);
    else press(0, 27);
    press(-1);
    return result;
  }
  assert.equal(await choose(true), false);
  assert.equal(await choose(false), true);
});

test('a single diagonal stick nudge moves a confirmation once, even if the stick wobbles', async t => {
  const { document, press, pad } = padMenu(t, 'worker');
  const result = settingsScreen._askBindingReset('pad layout');
  t.after(() => dismissConfirm());
  const ok = document.querySelector('.sf-confirm__ok');
  const onOk = () => document.activeElement === ok;
  press(-1);
  assert.equal(onOk(), false);
  pad.axes[0] = 0.62;
  pad.axes[1] = 0.7;
  press(-1);
  assert.equal(onOk(), true, 'moving down-right must not wrap straight back to Cancel');
  pad.axes[0] = 0.7;
  pad.axes[1] = 0.62;
  press(-1, 10);
  assert.equal(onOk(), true, 'a wobble near the diagonal is still one tilt');
  pad.axes[1] = 0;
  press(-1);
  assert.equal(onOk(), false, 'rolling to a clear horizontal direction is a fresh step');
  press(1);
  assert.equal(await result, false);
});

test('title B routes one Escape to the focused surface and never double-accepts', () => {
  const log = [];
  const button = { matches: () => true, click: () => log.push('click'), dispatchEvent: e => log.push(e.key) };
  const doc = { activeElement: button, defaultView: { KeyboardEvent: class {
    constructor(type, init) { this.key = init.key; }
  } } };
  const pad = { buttons: [{ pressed: false }, { pressed: false }] };
  const title = createTitleInput({ document: doc, window: { navigator: { getGamepads: () => [pad] } } });
  title.poll(0);
  pad.buttons.forEach(b => { b.pressed = true; });
  title.poll(16); title.poll(32);
  assert.deepEqual(log, ['Escape']);
});

test('title shows Adventure save state, opens Swarm synchronously, cancels stale transitions, and clears lifted veils', async (t) => {
  const dom = installDom();
  wireMiniDomDataset(dom.document);
  const win = makeFakeWindow();
  const prevWin = globalThis.window;
  globalThis.window = win;
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};

  const bus = createBus();
  const pushed = [];
  let top = 'mainMenu';
  let resolveSlots;
  const saveSys = {
    listSlots: () => new Promise((r) => { resolveSlots = r; }),
  };
  const ctx = {
    state: { mode: 'menu', settings: {} },
    bus,
    registry: { get: (id) => (id === 'save' ? saveSys : null) },
    screenManager: {
      top: () => top,
      mode: () => 'menu',
      hasScreen: () => true,
      pushScreen: (id) => { pushed.push(id); top = id; },
      syncVisibility() {},
    },
  };
  let resolveConfirm;
  const prevConfirm = mainMenuScreen._confirm;
  mainMenuScreen._confirm = () => new Promise((r) => { resolveConfirm = r; });

  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  t.after(() => {
    mainMenuScreen.onHide();
    mainMenuScreen.dispose();
    mainMenuScreen._confirm = prevConfirm;
    dom.restore();
    globalThis.window = prevWin;
  });

  mainMenuScreen.mount(root, ctx);
  mainMenuScreen.onShow(ctx);

  // While save scan is pending, picking Adventure then immediately reversing to Swarm opens Swarm
  // synchronously and cancels the stale Adventure chooser when slots resolve.
  root.querySelector('[data-action="newGame"]').click();
  root.querySelector('[data-action="swarm"]').click();
  assert.deepEqual(pushed, ['crucible'], 'Swarm navigation is synchronous');

  top = 'mainMenu';
  await Promise.resolve();
  assert.equal(typeof resolveSlots, 'function', 'listSlots scan started');
  resolveSlots({
    quick: { savedAt: Date.now(), sectorName: 'Helios Belt', shipName: 'ship_hornet', credits: 4200, playtimeS: 120 },
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(resolveConfirm, undefined, 'cancelled pending Adventure pick does not replay after Swarm');

  const advDoor = root.querySelector('[data-action="newGame"]');
  assert.match(advDoor.querySelector('.of-door__status').textContent, /Helios Belt/);
  assert.equal(advDoor.querySelector('.of-door__go').textContent, 'Continue');

  // Opening Adventure chooser then hiding before it resolves cancels the stale chooser callback.
  advDoor.click();
  assert.equal(typeof resolveConfirm, 'function');
  mainMenuScreen.onHide();
  resolveConfirm('load');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(pushed, ['crucible'], 'resolved confirm after leaving title cannot push Load');

  // Held Enter across onShow is blocked, and a failed Continue lifts its veil without pointer interception.
  mainMenuScreen.onShow(ctx);
  const held = {
    key: 'Enter', code: 'Enter', repeat: true, altKey: false, ctrlKey: false, metaKey: false,
    defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {},
  };
  for (const fn of root.listeners.keydown || []) fn(held);
  assert.equal(held.defaultPrevented, true, 'held Enter repeat is blocked on title ladder');

  mainMenuScreen._showContinueFade(ctx, 'Helios Belt');
  const fade = dom.document.querySelector('.sf-continue-fade');
  assert.ok(fade && fade.classList.contains('open'));
  bus.emit('save:error', { slot: 'quick', reason: 'checksum' });
  assert.equal(fade.classList.contains('open'), false, 'failed load lifts continue fade');
  assert.equal(fade.style.pointerEvents, 'none', 'lifted continue fade cannot intercept clicks');
  assert.equal(fade.getAttribute('aria-hidden'), 'true');
  assert.equal(root.querySelector('[role="alert"]')?.textContent?.length > 0, true);
  mainMenuScreen.onHide();
  assert.equal(root.querySelector('[role="alert"]'), null, 'leaving title clears stale failure alert');

  // The first press still opens the chooser if the in-flight scan fails.
  resolveConfirm = undefined;
  saveSys.listSlots = () => Promise.reject(new Error('save storage unavailable'));
  mainMenuScreen.onShow(ctx);
  root.querySelector('[data-action="newGame"]').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(typeof resolveConfirm, 'function', 'a failed read cannot swallow the first Adventure press');
  resolveConfirm(null);
  mainMenuScreen.onHide();

  // High-contrast, reduced-motion, and controller focus alignment exist on title and run-over styles.
  assert.match(TITLE_DOORS_LAYOUT_CSS, /html\.sf-gamepad-focus/);
  assert.match(TITLE_DOORS_LAYOUT_CSS, /@media \(forced-colors:active\)/);
  assert.equal((TITLE_DOORS_LAYOUT_CSS.match(/\.of-title-build \{/g) || []).length, 1);
  assert.match(RUN_OVER_CSS, /html\.sf-gamepad-focus/);
  assert.match(RUN_OVER_CSS, /@media \(forced-colors:active\)/);
  assert.match(CRUCIBLE_RESULTS_LAYOUT_CSS, /html\.sf-gamepad-focus/);
  assert.match(CRUCIBLE_RESULTS_LAYOUT_CSS, /@media \(forced-colors:active\)/);
  // FND-PLAY-BETWEEN-RUNS: the build line is plain text now; no button styling is left for it.
  assert.equal(RUN_OVER_CSS.includes('sf-runover__build'), false);
});

test('pause Pad B exits Photo without unpausing, confirm blocks P, and Enter on Close exits Photo', async (t) => {
  const dom = installDom();
  wireMiniDomDataset(dom.document);
  const win = makeFakeWindow();
  const prevWin = globalThis.window;
  globalThis.window = win;
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};

  const state = createGameState(9);
  state.mode = 'flight';
  const bus = createBus();
  let top = 'pause';
  const ctx = {
    state,
    bus,
    registry: { get: () => null },
    screenManager: { top: () => top, popScreen() { top = null; }, pushScreen(id) { top = id; }, closeAll() {}, replaceScreen() {} },
  };
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  t.after(() => {
    dismissConfirm();
    pauseScreen.onHide(ctx);
    pauseScreen.dispose();
    dom.restore();
    globalThis.window = prevWin;
  });

  pauseScreen.mount(root, ctx);
  pauseScreen.onShow(ctx);
  assert.equal(state.mode, 'paused');

  // While a confirm dialog is open over Pause, P cannot launch Photo Mode and strand the dialog.
  const pendingConfirm = confirm({ title: 'Test confirm', body: 'Hold still' });
  win.emitKey('keydown', { key: 'p', code: 'KeyP', repeat: false });
  assert.equal(isPhotoModeActive(state), false, 'P is ignored while a confirmation dialog is open');
  dismissConfirm();
  await pendingConfirm;

  // Fresh P enters Photo Mode and marks pause root inert.
  win.emitKey('keydown', { key: 'p', code: 'KeyP', repeat: false });
  assert.equal(isPhotoModeActive(state), true);
  assert.equal(root.inert, true);

  // Held P repeat cannot immediately exit Photo Mode.
  win.emitKey('keydown', { key: 'p', code: 'KeyP', repeat: true });
  assert.equal(isPhotoModeActive(state), true, 'held P repeat cannot bounce out of Photo Mode');

  // Pressing Enter while focused on Close is NOT hijacked into a capture.
  const closeBtn = dom.document.body.querySelectorAll('button').find((b) => b.textContent === 'Close');
  assert.ok(closeBtn);
  const enterOnClose = win.emitKey('keydown', { key: 'Enter', code: 'Enter', target: closeBtn });
  assert.equal(enterOnClose.defaultPrevented, false, 'Enter on Close button is left to button activation');

  // Pad B (onEscape) exits Photo Mode back to Pause without popping Pause or unpausing flight.
  assert.equal(pauseScreen.onEscape({}, ctx), true);
  assert.equal(isPhotoModeActive(state), false);
  assert.equal(state.mode, 'paused');
  assert.equal(root.inert, false);
  assert.equal(top, 'pause');
});

test('settings key/pad capture ignores repeat, clears conflicts and captureMode, and marks destructive resets', (t) => {
  const dom = installDom();
  wireMiniDomDataset(dom.document);
  const win = makeFakeWindow();
  const prevWin = globalThis.window;
  globalThis.window = win;
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};

  const state = createGameState(17);
  const bus = createBus();
  const gamepad = { captureMode: false };
  const ctx = {
    state,
    bus,
    gamepad,
    registry: { get: () => null },
    screenManager: { top: () => 'settings', popScreen() {} },
  };
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  t.after(() => {
    settingsScreen.onHide();
    settingsScreen.dispose();
    dom.restore();
    globalThis.window = prevWin;
  });

  settingsScreen.mount(root, ctx);
  settingsScreen.onShow(ctx);

  // Destructive reset on Audio carries danger emphasis.
  const resetPageBtn = root.querySelectorAll('button').find((b) => b.textContent === 'Reset this page');
  assert.ok(resetPageBtn?.classList.contains('k-word--danger'), 'Reset this page carries danger emphasis');

  // Switch to Controls and exercise keyboard capture repeat + conflict cleanup + onEscape.
  settingsScreen._select(ctx, 'Controls', { silent: true });
  const keyBtns = root.querySelectorAll('button.sf-bind-btn');
  assert.ok(keyBtns.length > 0);
  const targetBtn = keyBtns[0];
  const beforeText = targetBtn.textContent;
  targetBtn.click();
  assert.equal(settingsScreen._capturing, true);

  // Held Enter repeat must not bind or exit capture.
  win.emitKey('keydown', { key: 'Enter', code: 'Enter', repeat: true });
  assert.equal(settingsScreen._capturing, true, 'repeat keydown cannot bind during key capture');

  // Conflicting interface key (KeyP) announces conflict; onEscape cancels capture and clears stale status.
  win.emitKey('keydown', { key: 'p', code: 'KeyP', repeat: false });
  assert.ok(root.querySelector('[data-bind-conflict]'), 'conflict announcement renders');
  assert.equal(settingsScreen.onEscape(), true, 'onEscape consumes capture cancel');
  assert.equal(settingsScreen._capturing, false);
  assert.equal(targetBtn.textContent, beforeText);
  assert.equal(root.querySelector('[data-bind-conflict]'), null, 'cancelling capture clears stale conflict status');

  // Gamepad capture sets and restores gamepad.captureMode on cancel.
  settingsScreen._capturePad(ctx, targetBtn, 'fire', {});
  assert.equal(gamepad.captureMode, true);
  assert.equal(settingsScreen.onEscape(), true);
  assert.equal(gamepad.captureMode, false, 'cancelling pad capture restores gamepad.captureMode');
  assert.equal(settingsScreen._capturing, false);
});

test('station neutralizes fading popovers immediately, closes comms on back, and blocks failed purchase receipts', (t) => {
  const dom = installDom();
  wireMiniDomDataset(dom.document);
  const win = makeFakeWindow();
  const prevWin = globalThis.window;
  globalThis.window = win;
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};

  const state = createGameState(55);
  state.mode = 'flight';
  state.ui.docked = true;
  state.ui.stationId = 'station_helios';
  state.player.credits = 5000;
  state.entities.set(1, { id: 1, type: 'ship', hull: 40, hullMax: 100, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, defId: 'ship_hornet' });
  state.playerId = 1;
  const bus = createBus();
  const undocks = [];
  bus.on('dock:undocked', (p) => undocks.push(p));

  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  const ctx = {
    state,
    bus,
    registry: { get: () => null },
    screenMemory: createScreenMemory(),
    screenManager: { top: () => 'station' },
  };
  const app = createStationApp(root, ctx, { serviceQuote });
  t.after(() => {
    app.onHide();
    app.dispose();
    dom.restore();
    globalThis.window = prevWin;
  });
  app.onShow();

  // Open Departure Check, dismiss it, and immediately verify a fading click cannot replay undock
  // and digit 2 navigates to Market immediately without waiting 150 ms.
  bus.emit('station:exitRequest', { intent: 'implicit', source: 'backdrop' });
  const pop = root.querySelector('.sx-pop');
  const launchBtn = pop.querySelector('[data-pop-launch]');
  assert.ok(launchBtn);
  assert.ok(dom.document.activeElement === launchBtn, 'Departure Check focuses Launch synchronously');

  assert.equal(app.back(), true, 'back closes open Departure Check');
  assert.equal(pop.inert, true, 'fading popover is immediately inert');
  assert.equal(pop.style.pointerEvents, 'none', 'fading popover immediately drops pointer events');
  launchBtn.click();
  assert.equal(undocks.length, 0, 'click on fading popover cannot replay commitUndock');

  const handledDigit = app.handleKey({ key: '2', code: 'Digit2', repeat: false, altKey: false, ctrlKey: false, metaKey: false, target: root });
  assert.equal(handledDigit, true, 'digit 2 works immediately after popover dismiss');
  assert.equal(root.dataset.operation, 'market');

  // Pad B / back() closes open comms history cleanly before leaving the current door.
  const commsToggle = root.querySelector('.sx-comms__toggle');
  commsToggle.click();
  assert.equal(commsToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(app.back(), true);
  assert.equal(commsToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(root.dataset.operation, 'market', 'closing comms stays on Market');

  // Failed purchase/fit/service receipts never display or trigger accepted outcome; valid ones do.
  const receipt = root.querySelector('.sx-receipt');
  bus.emit('module:purchased', { ok: false, price: 800, reason: 'insufficient_credits' });
  bus.emit('module:equipped', { refused: true, reason: 'slot_mismatch' });
  bus.emit('credits:changed', { reason: 'service:repair', delta: 0 });
  assert.equal(receipt.hidden, true, 'failed transactions never show paid/fitted receipt');
  assert.equal(app.el.dataset.acceptedOutcome, 'refused');

  bus.emit('module:purchased', { ok: true, price: 450 });
  assert.equal(receipt.hidden, false, 'accepted purchase shows receipt');
  assert.equal(app.el.dataset.acceptedOutcome, 'accepted');
  assert.match(receipt.textContent, /Part bought/);
  bus.emit('module:unequipped', { ok: true, slotIndex: 0 });
  assert.match(receipt.textContent, /Part removed/);
  assert.match(receipt.textContent, /No cargo space used/);

  // Starting a new game clears stale receipt banner and history.
  bus.emit('game:new', {});
  assert.equal(receipt.hidden, true, 'new game clears stale receipt banner');
  assert.equal(receipt.querySelector('.sx-receipt__title').textContent, '');
});
