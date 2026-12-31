// Drive the shipped flight and Settings bindings with laptop and Deck events.
import assert from 'node:assert/strict';
import test from 'node:test';

import { handsFlight } from './helpers/handsFlight.mjs';
import { createUiInput } from '../src/ui/input.js';
import {
  DECK_VIEWPORT,
  DECK_UI_SCALE,
  DECK_CAPTURE_SEED,
  applyDeckUiScale,
  deckViewportFits,
  measureDeckCapture,
} from '../src/systems/touch.js';
import {
  STEAM_DECK_HEADER,
  STEAM_DECK_NOTE,
} from '../src/ui/screens/settings.js';
import { runDeckSettingsCapture } from '../scripts/lib/pq16402-deck.mjs';

const SEED = 16402;
const GLOBALS = ['window', 'document', 'innerWidth', 'innerHeight'];

function trackpadFlight(t, helpers = {}) {
  const prior = GLOBALS.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => {
    for (const [k, d] of prior) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  });
  const win = new EventTarget();
  const doc = new EventTarget();
  const canvas = new EventTarget();
  let captured = null;
  Object.assign(canvas, {
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1280, bottom: 800, width: 1280, height: 800 }),
    setPointerCapture(id) { captured = id; },
    hasPointerCapture: (id) => captured === id,
  });
  Object.assign(doc, {
    body: {}, documentElement: {}, hasFocus: () => true,
    getElementById: (id) => (id === 'gl-canvas' ? canvas : null),
  });
  doc.activeElement = doc.body;
  Object.assign(win, { document: doc, innerWidth: DECK_VIEWPORT.width, innerHeight: DECK_VIEWPORT.height });
  Object.assign(globalThis, { window: win, document: doc, innerWidth: DECK_VIEWPORT.width, innerHeight: DECK_VIEWPORT.height });

  // input.init binds the production flight capture to this window.
  const flight = handsFlight(t);
  const { state, bus, host } = flight;
  state.input.autoFire = false;
  (state.camera ||= {}).zoom = 144;
  const screenManager = { isOpen: () => false, pushScreen() {}, popScreen() {}, top: () => null, getActiveScreenDef: () => null };
  const ui = createUiInput({ state, bus, helpers, gamepad: host.gamepad, registry: { get: (id) => (id === 'input' ? host : null) } }, screenManager);
  t.after(() => ui.dispose());
  const zooms = [];
  bus.on('camera:zoom', ({ delta }) => zooms.push(delta));

  const send = (target, type, props = {}) => {
    const ev = Object.assign(new Event(type, { cancelable: true }), { pointerType: 'mouse', pointerId: 1, ...props });
    target.dispatchEvent(ev);
    return ev;
  };
  let at = { clientX: 640, clientY: 400 };
  return {
    ...flight, win, doc, ui, canvas, zooms, send,
    glide(clientX, clientY) { at = { clientX, clientY }; send(win, 'mousemove', { ...at, movementX: 1, movementY: 0 }); },
    tapDown() { send(canvas, 'pointerdown', { ...at, button: 0, buttons: 1 }); send(canvas, 'mousedown', { ...at, button: 0, buttons: 1 }); },
    tapUp() { send(win, 'pointerup', { ...at, button: 0, buttons: 0 }); send(win, 'mouseup', { ...at, button: 0, buttons: 0 }); },
    wheel(props) { return send(win, 'wheel', { deltaMode: 0, deltaX: 0, ...at, ...props }); },
  };
}

function assertNoLineOrThrow(state, acts, why) {
  assert.ok(!acts.tetherFire, `${why}: no latch`);
  assert.ok(!acts.tetherCut, `${why}: no cut`);
  assert.ok(!acts.reelDelta, `${why}: no reel`);
  assert.ok(!acts.throwArm && !acts.chargeThrow, `${why}: no throw`);
  assert.equal(state.input.telekinesisEdges?.length ?? 0, 0, `${why}: no cast`);
}

test('the pointer leash ignores touch echoes and an outside press without stranding a release', t => {
  const { doc, state, bus, send } = trackpadFlight(t);
  state.player.targetId = 2;
  const breaks = [];
  bus.on('ui:selectBreak', dir => breaks.push(dir));
  const drag = props => send(doc, 'mousemove', { movementX: 200, movementY: 0, buttons: 0, ...props });
  drag({ sourceCapabilities: { firesTouchEvents: true } });
  assert.equal(breaks.length, 0, 'compatibility mouse events belong to the thumb');
  drag({ buttons: 1 });
  assert.equal(breaks.length, 0, 'a held shot moved onto the game from elsewhere');
  send(doc, 'mousedown', { button: 0, buttons: 1 });
  drag();
  assert.deepEqual(breaks, [{ x: 1, y: 0 }], 'an outside release cannot strand the pointer');
});

test('the pointer leash follows a moving lock while firing, then a smooth pull breaks once', t => {
  const { doc, ui, state, bus, send, line, step, glide, tapDown } = trackpadFlight(t, {
    worldToScreen: (pos, out) => Object.assign(out, { x: pos.x, y: pos.z, onScreen: true }),
  });
  line.active = false;
  const mark = state.entities.get(2);
  Object.assign(mark, { type: 'ship', team: 1, pos: { x: 640, z: 400 } });
  state.player.targetId = mark.id;
  state.player.targetKind = 'hostile';
  const breaks = [];
  bus.on('ui:selectBreak', dir => breaks.push(dir));
  tapDown();
  step();
  assert.equal(state.input.fire, true);
  const move = clientX => {
    glide(clientX, 400);
    send(doc, 'mousemove', { buttons: 1, clientX, clientY: 400 });
    ui.tick(1 / 60);
  };
  move(640);
  for (let i = 0; i < 45; i++) {
    mark.pos.x += 5;
    move(mark.pos.x + 4);
  }
  assert.deepEqual(breaks, [], 'a four-pixel lead for 225 px keeps the lock');
  for (let i = 1; i <= 75; i++) move(mark.pos.x + 4 + i * 2);
  assert.deepEqual(breaks, [{ x: 1, y: 0 }]);
  step();
  assert.equal(state.input.fire, true);
  assert.deepEqual(state.input.selectEdges.map(e => e.kind), ['break']);
  assert.equal(state.input.pointerScreen.x, mark.pos.x + 154, 'the blue pointer stays with the hand');
});

test('the pointer leash drops partial pulls on cancel, lock change, auto and telekinesis', t => {
  const { doc, win, state, bus, send } = trackpadFlight(t);
  state.player.targetId = 2;
  const breaks = [];
  bus.on('ui:selectBreak', dir => breaks.push(dir));
  const drag = (movementX = 65) => send(doc, 'mousemove', { movementX, movementY: 0, buttons: 0 });
  drag();
  send(win, 'pointercancel');
  drag();
  state.entities.get(2).occupantGeneration = 2;
  drag();
  state.player.targetId = 3;
  drag();
  state.input.autoFire = true;
  drag(200);
  state.input.autoFire = false;
  drag();
  state.player.telekinesis = { phase: 'aim' };
  drag(200);
  state.player.telekinesis = null;
  drag();
  assert.deepEqual(breaks, []);
  send(win, 'pointercancel', { pointerType: 'touch' });
  send(doc, 'mousedown', { button: 0, buttons: 1 });
  send(doc, 'mousemove', { movementX: 50, movementY: 0, buttons: 1 });
  assert.deepEqual(breaks, [{ x: 1, y: 0 }], 'a local press takes the very first held move');
});

test('native blur without a DOM event drops pointer stretch and ignores background motion', t => {
  const { doc, ui, state, bus, send } = trackpadFlight(t);
  state.player.targetId = 2;
  const breaks = [];
  bus.on('ui:selectBreak', dir => breaks.push(dir));
  const drag = movementX => send(doc, 'mousemove', { movementX, movementY: 0, buttons: 0 });
  drag(65);
  ui.onShellFocus(false);
  drag(200);
  assert.equal(breaks.length, 0);
  ui.onShellFocus(true);
  drag(65);
  assert.equal(breaks.length, 0, 'a partial drag from before blur has been discarded');
  drag(65);
  assert.deepEqual(breaks, [{ x: 1, y: 0 }]);
});

test('PQ-164.02 trackpad glide aims the Line, F latches and cuts it, a tap fires once', (t) => {
  const { state, line, step, key, glide, tapDown, tapUp } = trackpadFlight(t);
  key(true, 1000, 'KeyW');
  glide(900, 300);
  let acts = step();
  assert.equal(state.input.moveZ, 1, 'the keyboard flies');
  assert.equal(state.input.aimWorld.x, 80, 'the trackpad cursor aims');
  assert.equal(state.input.tetherPointer?.active, true, 'the cursor over the canvas paints the Line target');
  assert.equal(state.input.tetherPointer.x, 80);
  assertNoLineOrThrow(state, acts, 'a glide');

  key(true, 1010, 'KeyF'); key(false, 1018, 'KeyF');
  acts = step();
  assert.equal(acts.tetherCut, true, 'F on the attached Line cuts it');
  line.active = false;
  step();
  key(true, 1100, 'KeyF'); key(false, 1108, 'KeyF');
  acts = step();
  assert.equal(acts.tetherFire, true, 'F on a free Line latches at the trackpad cursor');
  assert.equal(state.input.tetherPointer?.x, 80);
  line.active = true;

  tapDown();
  acts = step();
  assert.equal(state.input.fire, true, 'a trackpad click fires');
  assert.ok(!acts.tetherFire && !acts.tetherCut, 'a click is not a Line press');
  tapUp();
  step();
  assert.equal(state.input.fire, false, 'the release ends the shot');
});

for (const [type, onCanvas] of [['blur', false], ['pointercancel', false], ['lostpointercapture', true]]) {
  test(`PQ-164.02 ${type} mid-press drops the shot and leaves the Line alone`, (t) => {
    const { state, step, key, win, canvas, send, glide, tapDown, tapUp } = trackpadFlight(t);
    key(true, 1000, 'KeyW');
    glide(900, 300);
    step();
    tapDown();
    // Focus loss takes the whole hand; a lost capture takes only the pointer, so F is pressed
    // only where it must be swallowed with the rest.
    if (!onCanvas) key(true, 1010, 'KeyF');
    send(onCanvas ? canvas : win, type, { clientX: 900, clientY: 300, buttons: 1 });
    let acts = step();
    assert.equal(state.input.fire, false, `${type} cancels the held click`);
    assertNoLineOrThrow(state, acts, type);
    if (!onCanvas) assert.equal(state.input.tetherPointer, null, `${type} drops the Line aim`);
    // The late releases arrive after the cancel; neither may finish a gesture.
    if (!onCanvas) key(false, 1030, 'KeyF');
    tapUp();
    acts = step();
    assert.equal(state.input.fire, false, 'a late mouseup does not fire');
    assertNoLineOrThrow(state, acts, `${type} then the late release`);
  });
}

test('PQ-164.02 two-finger scroll and pinch zoom the camera and press no flight key', (t) => {
  const { state, step, zooms, glide, wheel } = trackpadFlight(t);
  state.player.tether.active = false; // on a loaded Rope the wheel is the winch
  glide(900, 300);
  step();
  const out = wheel({ deltaY: 100 });
  const back = wheel({ deltaY: -100 });
  const pinch = wheel({ deltaY: -10, ctrlKey: true });
  const acts = step();
  assert.equal(zooms.length, 3, JSON.stringify(zooms));
  assert.ok(zooms[0] > 0 && zooms[1] < 0 && zooms[2] < 0, JSON.stringify(zooms));
  assert.ok(Math.abs(zooms[2]) < Math.abs(zooms[1]), 'a small pinch is a fine step, not a notch');
  assert.equal(pinch.defaultPrevented, true, 'a pinch never zooms the page');
  assert.equal(out.defaultPrevented || back.defaultPrevented, false, 'scroll stays a plain wheel');
  assert.ok(!state.input.boost, 'a pinch is not boost');
  assert.ok(!state.input.moveX && !state.input.moveZ, 'a scroll is not thrust');
  assert.ok(!state.input.fire, 'a scroll is not a shot');
  assertNoLineOrThrow(state, acts, 'scroll and pinch');
});

test('with a catch on the Rope the wheel is the winch, and Ctrl+wheel still zooms', (t) => {
  const { state, step, zooms, wheel } = trackpadFlight(t);
  const tether = { active: false };
  state.player.tether = tether;
  wheel({ deltaY: -100 });
  assert.equal(zooms.length, 1, 'an empty Rope leaves the wheel on the camera');
  assert.equal(step().reelDelta, 0);

  tether.active = true;
  wheel({ deltaY: -100 });
  assert.equal(zooms.length, 1, 'the reel notch does not also zoom');
  let turns = 0;
  for (let i = 0; i < 60; i++) if (step().reelDelta < 0) turns += 1;
  assert.ok(turns >= 11 && turns <= 13, `one notch turns the winch for a fifth of a second (${turns} ticks)`);

  for (let i = 0; i < 9; i++) wheel({ deltaY: -100 });
  step();
  wheel({ deltaY: 100, shiftKey: false });
  assert.equal(step().reelDelta, 1, 'rolling back pays out at once');
  wheel({ deltaY: 0, deltaX: -100, shiftKey: true });
  assert.equal(step().reelDelta, -1, 'boosting (Shift) does not take the wheel away');

  wheel({ deltaY: -100, ctrlKey: true });
  assert.equal(zooms.length, 2, 'Ctrl+wheel zooms mid-swing');

  tether.active = false;
  assert.equal(step().reelDelta, 0, 'a let-go line stops the winch');
  tether.active = true;
  assert.equal(step().reelDelta, 0, 'and nothing is left over for the next catch');
});

test('PQ-164.02 settings names the Deck and the trackpad route', () => {
  assert.match(STEAM_DECK_HEADER, /Steam Deck/);
  assert.match(STEAM_DECK_NOTE, /1280/);
  assert.match(STEAM_DECK_NOTE, /Trackpad/);
});

test('PQ-164.02 Deck viewport is 1280x800; other sizes fail the capture pin', () => {
  assert.equal(DECK_CAPTURE_SEED, SEED);
  assert.equal(DECK_VIEWPORT.width, 1280);
  assert.equal(DECK_VIEWPORT.height, 800);
  assert.equal(DECK_UI_SCALE, 1);
  assert.equal(deckViewportFits(1280, 800), true);
  assert.equal(deckViewportFits(1920, 1080), false);
  assert.equal(deckViewportFits(1280, 720), false);
  const root = { style: { props: Object.create(null), setProperty(k, v) { this.props[k] = String(v); }, getPropertyValue(k) { return this.props[k]; } } };
  assert.equal(applyDeckUiScale(root, DECK_UI_SCALE), 1);
  assert.equal(root.style.props['--ui-scale'], '1');
  const miss = measureDeckCapture({
    width: 1920, height: 1080, uiScale: 1, overflowX: 0, overflowY: 0,
    noteVisible: true, noteInView: true,
  });
  assert.equal(miss.ok, false);
  assert.equal(miss.sizeOk, false);
});

test('PQ-164.02 seed 16402: shipped Settings sheet names Deck at 1280x800', () => {
  const report = runDeckSettingsCapture({ seed: SEED, width: 1280, height: 800, uiScale: 1 });
  assert.equal(report.seed, SEED);
  assert.equal(report.ok, true, `deck pin failed ${JSON.stringify(report)}`);
  assert.equal(report.noteVisible, true);
  assert.equal(report.noteInView, true);
  assert.equal(report.header, STEAM_DECK_HEADER);
  assert.match(report.note, /click to fire/i);
  assert.match(report.note, /scroll or pinch to zoom/i);
});
