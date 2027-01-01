import assert from 'node:assert/strict';
import test from 'node:test';
import { getEventListeners } from 'node:events';
import { createBus } from '../src/core/eventBus.js';
import { startLoop } from '../src/core/loop.js';
import { registerLaneRpcHandler } from '../src/core/simLaneCommands.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createGamepad, sampleGamepadFrame, setCommsReplayPadHandler } from '../src/systems/gamepad.js';
import { createUiInput } from '../src/ui/input.js';
import { getPromptDevice, setPromptDevice } from '../src/ui/bindings.js';
import { createInputEcho } from '../src/ui/orrery/helpRig.js';
import { createTitleInput } from '../src/ui/titleEntry.js';
import { createContractsScreen } from '../src/ui/station/screens/contracts.js';
import { createIndustryScreen } from '../src/ui/station/screens/industry.js';
import { pumpUiFrame, startBrowserFrameHost } from '../src/ui/uiFrameClock.js';
import { fakeDom } from './helpers/fake-dom.mjs';

function page(t, nativePads = false) {
  const pad = {
    index: 0, id: 'pilot', mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    vibrationActuator: { playEffect() {} },
  };
  const devices = [pad];
  let reads = 0;
  const reader = { getGamepads() { reads++; return devices; } };
  const nav = nativePads ? Object.create(reader) : reader;
  const win = Object.assign(new EventTarget(), {
    navigator: nav, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  });
  if (nativePads) Object.assign(win, { ongamepadconnected: null, ongamepaddisconnected: null });
  const root = Object.assign(new EventTarget(), {
    classList: { add() {}, remove() {}, contains: () => false }, style: {},
    contains: () => true, querySelector: () => root, querySelectorAll: () => [],
  });
  const doc = Object.assign(new EventTarget(), {
    defaultView: win, body: root, documentElement: root, activeElement: null,
    getElementById: id => id === 'screens' ? root : null, querySelector: () => null,
  });
  root.ownerDocument = win.document = doc;
  for (const [name, value] of Object.entries({ window: win, document: doc, navigator: nav })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; });
  }
  const state = {
    mode: 'flight', timeScale: 1, tick: 0, simTime: 0, entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } }, meta: { seed: 1 }, ui: { screenStack: [] }, render: {}, input: {},
  };
  const ctx = { state, bus: createBus(), simLane: 'worker' };
  const manager = {
    top: () => state.ui.screenStack.at(-1),
    isOpen: () => !!state.ui.screenStack.length,
    getActiveScreenDef: () => ({ id: manager.top() }),
    pushScreen: name => state.ui.screenStack.push(name),
  };
  function adopt() {
    ctx.gamepad = createGamepad(ctx, { connectionEvents: false, laneHaptics: true });
    const ui = createUiInput(ctx, manager);
    t.after(() => { ui.dispose(); ctx.gamepad.destroy(); });
    return ui;
  }
  return { doc, win, root, ctx, pad, devices, adopt, reads: () => reads };
}

test('an empty browser sleeps until a connection and samples every live frame, including sparse slots', t => {
  const { ctx, win, pad, devices, adopt, reads } = page(t, true);
  devices[0] = null;
  const ui = adopt(), tick = () => ui.tick(1 / 60);
  for (let i = 0; i < 120; i++) tick();
  assert.equal(reads(), 1);
  const plug = type => win.dispatchEvent(Object.assign(new Event(type), { gamepad: pad }));
  pad.index = 2;
  plug('gamepadconnected');
  assert.equal(reads(), 1, 'connection events never sample outside the input phase');
  tick(); // the host can publish its slot one frame after the notification
  devices[2] = pad;
  pad.buttons[7].value = .8;
  tick();
  assert.equal(ctx.gamepadCapture.current.pads[2].buttons[7].value, .8);
  pad.buttons[7].value = 0;
  tick();
  assert.equal(ctx.gamepadCapture.current.pads[2].buttons[7].value, 0);
  assert.equal(reads(), 4);
  devices[2] = null;
  plug('gamepaddisconnected');
  tick();
  tick();
  assert.equal(reads(), 5);
  assert.ok(ctx.gamepadCapture.current.pads.every(p => p === null));
  ui.dispose();
  for (const type of ['gamepadconnected', 'gamepaddisconnected']) {
    assert.equal(getEventListeners(win, type).length, 0);
  }
  ctx.gamepadCapture.poll();
  ctx.gamepadCapture.poll();
  assert.equal(reads(), 7, 'a page without a listener resumes ordinary polling');
});

test('focus and screen handoff refresh dormant pads, and a synthetic override never has to emit events', t => {
  const { ctx, win, pad, devices, adopt, reads } = page(t, true);
  devices.length = 0;
  const ui = adopt(), tick = () => ui.tick(1 / 60);
  tick();
  tick();
  assert.equal(reads(), 1);
  win.dispatchEvent(new Event('blur'));
  tick();
  assert.equal(reads(), 1);
  win.dispatchEvent(new Event('focus'));
  tick();
  tick();
  assert.equal(reads(), 2);
  ctx.state.ui.screenStack.push('mainMenu');
  tick();
  tick();
  assert.equal(reads(), 3);
  // Synthetic browser fixtures override the instance, even on a native window.
  Object.defineProperty(win.navigator, 'getGamepads', { value: win.navigator.getGamepads });
  tick();
  devices[0] = pad;
  tick();
  assert.equal(reads(), 5);
  assert.equal(ctx.gamepadCapture.current.pads[0].id, pad.id);
});

test('the idle title wakes on the first pad press and releases only its own listeners on adoption', t => {
  const { ctx, doc, win, pad, devices, adopt, reads } = page(t, true);
  const before = getPromptDevice();
  t.after(() => setPromptDevice(before));
  setPromptDevice('kbm');
  const classes = new Set();
  doc.documentElement.classList = {
    add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name),
  };
  devices[0] = null;
  let clicks = 0;
  doc.activeElement = { matches: () => true, click() { clicks++; } };
  const title = createTitleInput({ document: doc, window: win, ctx });
  t.after(title.stop);
  for (let i = 0; i < 120; i++) title.poll(i * 16);
  assert.equal(reads(), 1);
  assert.equal(classes.has('sf-gamepad-focus'), false);
  const plug = type => win.dispatchEvent(Object.assign(new Event(type), { gamepad: pad }));
  pad.buttons[0].pressed = true;
  devices[0] = pad;
  plug('gamepadconnected');
  assert.equal(reads(), 1);
  title.poll(1920);
  assert.equal(clicks, 1);
  assert.equal(classes.has('sf-gamepad-focus'), true, 'the cold title uses the pad focus ring immediately');
  assert.equal(reads(), 2);
  const ui = adopt();
  title.stop();
  ui.tick(1 / 60);
  assert.equal(ctx.gamepad.actions.accept.held, false);
  assert.equal(getPromptDevice(), 'gamepad', 'carry the device, without replaying the press into the new screen');
  assert.equal(reads(), 3);
  devices[0] = null;
  plug('gamepaddisconnected');
  ui.tick(1 / 60);
  ui.tick(1 / 60);
  assert.equal(reads(), 4);
  ui.dispose();
  for (const type of ['gamepadconnected', 'gamepaddisconnected']) {
    assert.equal(getEventListeners(win, type).length, 0);
  }
});

test('a touch after title navigation takes the hints back from the pad on adoption', t => {
  const { ctx, doc, win, pad, adopt } = page(t);
  const before = getPromptDevice();
  t.after(() => setPromptDevice(before));
  doc.activeElement = { matches: () => true, click() {} };
  const title = createTitleInput({ document: doc, window: win, ctx });
  t.after(title.stop);
  title.poll(0);
  pad.buttons[0].pressed = true;
  title.poll(16);
  pad.buttons[0].pressed = false;
  title.poll(32);
  doc.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
  const ui = adopt();
  title.stop();
  ui.tick(1 / 60);
  assert.equal(getPromptDevice(), 'touch');
});

test('a controller switched off in Settings cannot open a cold title door', t => {
  const { ctx, doc, win, pad } = page(t);
  ctx.state.settings.controls.gamepad = { enabled: false };
  let clicks = 0;
  doc.activeElement = { matches: () => true, click() { clicks++; } };
  const title = createTitleInput({ document: doc, window: win, ctx });
  t.after(title.stop);
  title.poll(0);
  pad.buttons[0].pressed = true;
  title.poll(16);
  assert.equal(clicks, 0);
});

for (const departing of ['title', 'UI']) {
  test(`a late controller slot survives the ${departing} releasing an overlapping listener`, t => {
    const { ctx, doc, win, pad, devices, adopt, reads } = page(t, true);
    devices.length = 0;
    const title = createTitleInput({ document: doc, window: win, ctx });
    t.after(title.stop);
    title.poll(0);
    const plug = type => win.dispatchEvent(Object.assign(new Event(type), { gamepad: pad }));
    plug('gamepadconnected');
    title.poll(16);
    const ui = adopt();
    assert.equal(getEventListeners(win, 'gamepadconnected').length, 1);
    if (departing === 'title') title.stop();
    else ui.dispose();
    const tick = now => departing === 'title' ? ui.tick(1 / 60) : title.poll(now);
    tick(32);
    pad.buttons[7].value = .73;
    devices[0] = pad;
    tick(48);
    assert.equal(ctx.gamepadCapture.current.pads[0]?.buttons[7].value, .73);
    assert.equal(reads(), 4);
    devices.length = 0;
    plug('gamepaddisconnected');
    tick(64);
    tick(80);
    assert.equal(reads(), 5);
    title.stop();
    ui.dispose();
    for (const type of ['gamepadconnected', 'gamepaddisconnected']) {
      assert.equal(getEventListeners(win, type).length, 0);
    }
  });
}

test('the title keeps sampling native slots without connection notifications', t => {
  const { ctx, doc, win, pad, devices, reads } = page(t, true);
  delete win.ongamepadconnected;
  devices.length = 0;
  let clicks = 0;
  doc.activeElement = { matches: () => true, click() { clicks++; } };
  const title = createTitleInput({ document: doc, window: win, ctx });
  t.after(title.stop);
  title.poll(0);
  title.poll(16);
  pad.buttons[0].pressed = true;
  devices.push(pad);
  title.poll(32);
  assert.equal(reads(), 3);
  assert.equal(clicks, 1);
});

test('the title hands a held A and Start to the UI without another click, pause or poll', t => {
  const { ctx, doc, win, pad, adopt, reads } = page(t);
  let next, clicks = 0;
  win.requestAnimationFrame = callback => { next = callback; return 1; };
  win.cancelAnimationFrame = () => { next = null; };
  const host = startBrowserFrameHost(win);
  t.after(host.stop);
  const title = createTitleInput({ document: doc, window: win, ctx });
  host.setTitleInput(title);
  ctx.state.ui.screenStack.push('mainMenu');
  const ui = adopt(); // Registry initialization precedes the callback handoff.
  function gameplay() {
    ui.tick(1 / 60);
    host.requestFrame(gameplay);
  }
  doc.activeElement = { matches: () => true, click() { clicks++; host.requestFrame(gameplay); } };
  next(0);
  pad.buttons[0].pressed = pad.buttons[9].pressed = true;
  next(16);
  assert.equal(clicks, 1);
  next(32);
  assert.equal(title.isStopped(), true);
  title.poll(33);
  assert.equal(reads(), 3);
  assert.equal(clicks, 1);
  assert.equal(ctx.gamepad.actions.accept.held, false);
  assert.equal(sampleGamepadFrame(false, ctx).pads[0].buttons[0].pressed, false);
  ctx.state.ui.screenStack.pop();
  next(48);
  assert.deepEqual(ctx.state.ui.screenStack, []);
  pad.buttons[0].pressed = pad.buttons[9].pressed = false;
  next(64);
  pad.buttons[9].pressed = true;
  next(80);
  assert.deepEqual(ctx.state.ui.screenStack, ['pause']);
  assert.equal(reads(), 6);
  host.stop();
  ui.dispose();
  ui.tick(1 / 60);
  assert.equal(reads(), 6);
});

test('UI, Help, diagnostics and the worker see one stable sample, including analog edges', t => {
  const { ctx, root, pad, adopt, reads } = page(t);
  const ui = adopt();
  const events = [];
  const echo = createInputEcho({ root, onInput: e => events.push([e.button ?? e.axis, e.down]) });
  t.after(() => echo.dispose());
  const posts = [];
  let receive;
  const lane = createSimLaneRuntime({
    state: ctx.state, registry: { ctx }, bus: ctx.bus, clockMode: 'worker-local',
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({ post: msg => posts.push(msg), onMessage(fn) { receive = fn; }, terminate() {} }),
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: { enabled: true, renderTable: false } });
  lane.runner.setClockActive(true);
  const frames = () => posts.flatMap(m => m.commands || []).map(c => c.p.d).filter(d => d?.type === 'gamepadFrame');
  ui.tick(1 / 60);
  lane.runner.prepareWithoutAdvance();
  pad.axes[0] = 0.8;
  pad.buttons[7].value = 0.7;
  pad.buttons[10].pressed = true; // L3, the boost click
  ui.tick(1 / 60);
  assert.equal(ctx.gamepad.actions.fire.pressed, true);
  assert.equal(ctx.gamepad.actions.boost.pressed, true);
  assert.ok(ctx.gamepad.axes.leftX > 0.5);
  // A live browser object can change while controls are being dispatched.
  pad.axes[0] = 0;
  pad.buttons[7].value = 0;
  pad.buttons[10].pressed = false;
  lane.runner.prepareWithoutAdvance();
  const press = frames().at(-1);
  assert.equal(press.edge, true);
  assert.equal(press.frame.pads[0].buttons[7].value, 0.7);
  assert.equal(press.frame.pads[0].axes[0], 0.8);
  assert.equal(press.frame.pads[0].buttons[10].pressed, true);
  assert.doesNotThrow(() => structuredClone(press.frame));
  assert.deepEqual(lane.runner.getDiagnostics().gamepadIds, ['pilot']);
  assert.equal(reads(), 2);
  assert.deepEqual(events, [['r2', true], ['l3', true], ['right', true]]);
  ui.tick(1 / 60);
  lane.runner.prepareWithoutAdvance();
  assert.equal(frames().at(-1).frame.pads[0].buttons[7].value, 0);
  assert.equal(ctx.gamepad.actions.fire.released, true);
  assert.equal(ctx.gamepad.actions.boost.released, true);
  assert.equal(press.frame.pads[0].buttons[7].value, 0.7);
  assert.equal(reads(), 3);
});

test('Help and comms follow the active pad, release on unplug and stop with their owner', t => {
  const { ctx, pad, devices, root, adopt, reads } = page(t);
  const other = { ...pad, index: 1, id: 'second', axes: pad.axes.slice(), buttons: structuredClone(pad.buttons) };
  devices.push(other);
  const ui = adopt();
  const events = [];
  const echo = createInputEcho({ root, onInput: e => events.push([e.button ?? e.axis, e.down]) });
  t.after(() => echo.dispose());
  t.after(setCommsReplayPadHandler(buttons => buttons?.[3]?.pressed));
  const step = () => { ui.tick(1 / 60); return sampleGamepadFrame(false, ctx); };
  step();
  other.axes[2] = 0.75;
  other.buttons[3].pressed = true;
  const frame = step();
  assert.equal(ctx.gamepad.rawPad.id, other.id);
  assert.equal(frame.pads[1].buttons[3].pressed, false, 'only the worker copy loses the comms tap');
  assert.equal(ctx.gamepad.rawPad.buttons[3].pressed, true);
  devices[1] = null;
  step();
  assert.deepEqual(events, [['alt', true], ['aim', true], ['alt', false], ['aim', false]]);
  echo.dispose();
  devices[1] = other;
  step();
  assert.equal(ctx.gamepad.isConnected(), false, 'a held button cannot reclaim the controller');
  other.buttons[3].pressed = false;
  step();
  other.buttons[3].pressed = true;
  step();
  assert.equal(ctx.gamepad.rawPad.id, other.id);
  assert.equal(events.length, 4);
  assert.equal(reads(), 6);
});

test('native shell focus loss cancels the UI hold even when DOM blur never arrives', t => {
  const { ctx, win, pad, adopt } = page(t);
  const input = adopt();
  const registry = { ctx, get: name => name === 'ui' ? { input } : null };
  let shell;
  const loop = startLoop(ctx.state, registry, {
    requestFrame: win.requestAnimationFrame, cancelFrame: win.cancelAnimationFrame,
    lifecyclePort: { subscribe(fn) { shell = fn; } },
    simulationRunner: { prepareWithoutAdvance() {} },
  });
  t.after(() => loop.close());
  pad.buttons[0].pressed = true;
  input.tick(1 / 60);
  assert.ok(ctx.gamepad.actions.accept.held);
  shell({ state: 'foreground-occluded', sequence: 1 });
  assert.equal(ctx.gamepad.actions.accept.held, false);
  win.dispatchEvent(new Event('focus'));
  input.tick(1 / 60);
  assert.equal(ctx.gamepad.actions.accept.held, false);
  shell({ state: 'foreground-visible', sequence: 2 });
  input.tick(1 / 60);
  assert.equal(ctx.gamepad.actions.accept.held, false);
  pad.buttons[0].pressed = false;
  input.tick(1 / 60);
  pad.buttons[0].pressed = true;
  input.tick(1 / 60);
  assert.ok(ctx.gamepad.actions.accept.pressed);
});

function industry(t, { ctx, doc, win, adopt }) {
  const dom = fakeDom();
  const panel = dom._make('div'), list = dom._make('div'), stage = dom._make('div');
  const button = dom._make('button');
  button.setAttribute('data-build', 'bp_refine_metals');
  button.closest = selector => selector === '[data-build]' ? button : null;
  button.click = () => { for (const fn of stage.listeners.click) fn({ target: button }); };
  panel.querySelector = s => s === '.sx-ind__list' ? list : s === '.sx-ind__stage' ? stage : null;
  stage.querySelector = s => s.startsWith('.sx-fab-build') ? button : null;
  doc.head = dom.head;
  doc.createElement = tag => tag === 'div' ? panel : dom._make(tag);
  doc.activeElement = button;
  ctx.state.ui = { screenStack: ['station'], docked: true, dockedStationId: 'station_ceres' };
  ctx.state.player = { researchedNodes: [], moduleInventory: [], ownedShips: [],
    cargo: { items: { cmdty_ore_iron: 30 } } };
  ctx.station = { type: 'refinery' };
  let now = 10000;
  const built = { count: 0 };
  ctx.crafting = { build() { built.count++; return true; } };
  const raf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  globalThis.requestAnimationFrame = win.requestAnimationFrame;
  t.after(() => {
    if (raf) Object.defineProperty(globalThis, 'requestAnimationFrame', raf);
    else delete globalThis.requestAnimationFrame;
  });
  t.mock.method(performance, 'now', () => now);
  const ui = adopt();
  const screen = createIndustryScreen(ctx);
  t.after(() => screen.dispose());
  screen.onShow();
  const frame = () => { ui.tick(0.05); pumpUiFrame(now += 50); };
  const paint = () => pumpUiFrame(now += 50);
  return { button, built, screen, frame, paint };
}

test('one held A builds exactly once, and letting go halfway builds nothing', t => {
  const host = page(t);
  const { button, built, frame } = industry(t, host);
  frame();
  host.pad.buttons[0].pressed = true;
  for (let i = 0; i < 6; i++) frame();
  assert.ok(button.classList.contains('is-holding'));
  host.pad.buttons[0].pressed = false;
  for (let i = 0; i < 40; i++) frame();
  assert.equal(built.count, 0);
  host.pad.buttons[0].pressed = true;
  for (let i = 0; i < 80; i++) frame();
  assert.equal(built.count, 1);
});

test('the Industry hold follows one pad, starts over on a swap and retires on hide', t => {
  const host = page(t);
  const { ctx, pad, devices, reads } = host;
  const other = { ...pad, index: 1, id: 'second', buttons: structuredClone(pad.buttons) };
  devices.push(other);
  const { button, built, screen, frame, paint } = industry(t, host);
  frame();
  pad.buttons[0].pressed = true;
  frame();
  assert.ok(button.classList.contains('is-holding'));
  pad.buttons[0].pressed = false;
  paint();
  assert.ok(button.classList.contains('is-holding'), 'paint does not resample hardware');
  assert.equal(reads(), 2);
  frame();
  assert.equal(button.classList.contains('is-holding'), false);
  pad.buttons[0].pressed = true;
  for (let i = 0; i < 12; i++) frame();
  other.buttons[0].pressed = true;
  for (let i = 0; i < 10; i++) frame();
  assert.equal(ctx.gamepad.rawPad.id, other.id);
  assert.equal(built.count, 0, 'two short holds on different controllers cannot add up to a build');
  assert.ok(button.classList.contains('is-holding'));
  screen.onHide();
  const before = reads();
  for (let i = 0; i < 25; i++) paint();
  assert.equal(reads(), before);
  assert.equal(built.count, 0);
});

function contracts(t, { ctx, doc, win, adopt }) {
  const dom = fakeDom();
  const panel = dom._make('div'), frameNode = dom._make('div'), dossier = dom._make('div');
  const dispatch = dom._make('div'), board = dom._make('div'), active = dom._make('div');
  for (const node of [dispatch, board, dossier, active]) frameNode.appendChild(node);
  const key = dom._make('button');
  key.setAttribute('data-accept', 'm_alpha');
  key.closest = selector => /data-accept|sx-ct-commit/.test(selector) ? key : null;
  key.click = () => { for (const fn of panel.listeners.click) fn({ target: key }); };
  const regions = { '.sx-ct-dispatch__label': dispatch, '.sx-ct__board': board,
    '.sx-ct__dossier': dossier, '.sx-ct__active': active };
  panel.querySelector = selector => regions[selector] ?? null;
  dossier.querySelector = selector => selector === '.sx-dossier' ? dossier
    : selector.includes('sx-ct-commit') ? key : null;
  doc.head = dom.head;
  let made = false;
  doc.createElement = tag => {
    const node = tag === 'div' && !made && (made = true) ? panel : dom._make(tag);
    node.remove = node.removeEventListener = () => {};
    return node;
  };
  doc.activeElement = key;
  ctx.state.player = { credits: 5_000_000, cargo: { capVolume: 100, usedVolume: 0, items: {} } };
  ctx.state.missions = { config: { maxActive: 8 }, active: [], boards: { station_alpha: { dispatchLabel: 'LIVE',
    slots: [{ id: 'm_alpha', title: 'Alpha Run', type: 'delivery', reward: 5000, collateral: 1000,
      destStationId: 'station_beta', destSectorId: 'sector_beta', factionId: null, clauses: [] }] } } };
  ctx.station = { name: 'Alpha Station' };
  let now = 10000;
  const accepted = [];
  ctx.bus.on('ui:acceptMission', payload => accepted.push(payload.missionId));
  for (const [name, value] of Object.entries({ requestAnimationFrame: win.requestAnimationFrame,
    getComputedStyle: () => ({ position: 'relative' }) })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    globalThis[name] = value;
    t.after(() => { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; });
  }
  t.mock.method(performance, 'now', () => now);
  const ui = adopt();
  const frame = () => { ui.tick(0.05); pumpUiFrame(now += 50); };
  const dock = () => {
    ctx.state.ui = { screenStack: ['station'], docked: true, dockedStationId: 'station_alpha' };
    frame();
    const screen = createContractsScreen(ctx);
    t.after(() => screen.dispose?.());
    screen.onShow(ctx);
    return screen;
  };
  return { key, board, accepted, frame, dock };
}

test('a collateral contract takes one fresh held A: not a carried one, not half of one', async t => {
  const host = page(t);
  const { key, accepted, frame, dock } = contracts(t, host);
  const run = async count => { for (let i = 0; i < count; i++) { frame(); await Promise.resolve(); } };
  frame();
  host.pad.buttons[0].pressed = true;
  await run(2);
  dock();
  await run(60);
  assert.deepEqual(accepted, [], 'A held from before the board opened does nothing');
  host.pad.buttons[0].pressed = false;
  await run(2);
  host.pad.buttons[0].pressed = true;
  await run(6);
  assert.ok(key.classList.contains('is-holding'), 'the fresh press arms the hold');
  host.pad.buttons[0].pressed = false;
  await run(60);
  assert.deepEqual(accepted, [], 'letting go halfway accepts nothing');
  host.pad.buttons[0].pressed = true;
  await run(100);
  assert.deepEqual(accepted, ['m_alpha']);
});

test('an accept still on the lane when the board closes paints nothing stale and is never sent twice', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const host = page(t);
  const { key, board, frame, dock } = contracts(t, host);
  const sent = [];
  let answer;
  t.after(registerLaneRpcHandler('missionsCall', args => {
    sent.push(args.missionId);
    return new Promise(resolve => { answer = resolve; });
  }));
  const cues = [];
  host.ctx.bus.on('audio:cue', payload => cues.push(payload.id));
  const run = async count => { for (let i = 0; i < count; i++) { frame(); await Promise.resolve(); } };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const holdA = async () => {
    host.pad.buttons[0].pressed = false;
    await run(2);
    host.pad.buttons[0].pressed = true;
    await run(100);
    host.pad.buttons[0].pressed = false;
    await run(2);
  };
  frame();
  const screen = dock();
  await holdA();
  assert.deepEqual(sent, ['m_alpha'], 'the held A reaches the mission owner');
  screen.onHide();
  screen.onShow(host.ctx);
  // a real repaint builds a fresh enabled key; the fake dossier hands back the same node
  key.disabled = false;
  await holdA();
  assert.deepEqual(sent, ['m_alpha'], 'the board reopened mid-accept does not send the contract again');
  board.innerHTML = 'REOPENED';
  const cuesBefore = cues.length;
  answer(true);
  await settle();
  t.mock.timers.tick(1000);
  assert.equal(board.innerHTML, 'REOPENED', 'the old visit\'s verdict does not repaint the reopened board');
  assert.deepEqual(cues.slice(cuesBefore), [], 'no accept cue from a board the player left');
  screen.dispose();
  t.mock.timers.tick(1000);
  await settle();
});

test('a held stick keeps steering across a menu; a held trigger asks for a new press', t => {
  const { ctx, pad, adopt } = page(t);
  const ui = adopt();
  const worker = createGamepad({ state: ctx.state, bus: createBus() }, { connectionEvents: false });
  const step = () => {
    ui.tick(1 / 60);
    worker.applyLaneFrame(structuredClone(sampleGamepadFrame(false, ctx)));
    worker.tick(1 / 60);
  };
  step();
  pad.axes[0] = 0.9;
  pad.buttons[7] = { pressed: true, value: 1 };
  step();
  step();
  assert.equal(worker.actions.fire.held, true);
  for (const owner of ['crucibleDraft', null]) {
    ctx.state.ui.screenStack.length = 0;
    if (owner) ctx.state.ui.screenStack.push(owner);
    step();
    step();
    assert.ok(worker.axes.leftX > 0.5, `stick after ${owner ?? 'the menu closed'}`);
    assert.equal(worker.actions.fire.held, false);
  }
  ctx.state.ui.commsBacklogOpen = true;
  step();
  assert.ok(worker.axes.leftX > 0.5, 'the live comms backlog does not cut steering');
  pad.buttons[7] = { pressed: false, value: 0 };
  step();
  pad.buttons[7] = { pressed: true, value: 1 };
  step();
  assert.equal(worker.actions.fire.held, true);
});

test('a blur whose focus event never arrives does not leave the title or the game deaf', t => {
  const { ctx, doc, win, pad, adopt } = page(t);
  let focused = true, clicks = 0;
  doc.hasFocus = () => focused;
  doc.activeElement = { matches: () => true, click() { clicks++; } };
  const title = createTitleInput({ document: doc, window: win, ctx });
  title.poll(0);
  focused = false;
  win.dispatchEvent(new Event('blur'));
  title.poll(16);
  focused = true;
  title.poll(32);
  pad.buttons[0].pressed = true;
  title.poll(48);
  assert.equal(clicks, 1);
  pad.buttons[0].pressed = false;
  title.poll(64);
  const ui = adopt();
  title.stop();
  ui.tick(1 / 60);
  focused = false;
  win.dispatchEvent(new Event('blur'));
  pad.buttons[10].pressed = true;
  ui.tick(1 / 60);
  assert.equal(ctx.gamepad.actions.boost.held, false, 'an unfocused window stays deaf');
  focused = true;
  ui.tick(1 / 60);
  assert.equal(ctx.gamepad.actions.boost.held, false, 'a button held through the gap stays released');
  pad.buttons[10].pressed = false;
  ui.tick(1 / 60);
  pad.buttons[10].pressed = true;
  ui.tick(1 / 60);
  assert.equal(ctx.gamepad.actions.boost.pressed, true);
});

test('the press that reveals a pad to the browser reaches the title', t => {
  const { ctx, doc, win, pad, devices } = page(t);
  let focuses = 0;
  const primary = { focus() { focuses++; } };
  doc.querySelector = () => primary;
  devices.length = 0;
  const title = createTitleInput({ document: doc, window: win, ctx });
  title.poll(0);
  pad.buttons[0].pressed = true;
  devices.push(pad);
  title.poll(16);
  title.poll(32);
  assert.equal(focuses, 1);
});
