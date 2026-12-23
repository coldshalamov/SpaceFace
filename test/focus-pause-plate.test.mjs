// Ruling (owner, 2026-11-21): the world is never held silently. The focus-loss
// hold stops the clock while effects keep animating and nothing on screen says
// why — indistinguishable from the freeze bug. A pause plate must appear for
// exactly as long as that hold pauses the clock. These pin the plate's contract
// and the hold/plate decision the presentation loop applies.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearWorldHoldPlate, focusPausePlateVisible, prepareWorldHoldPicture, setFocusPausePlate,
  submitWorldHoldPicture, worldHoldPlateVisible, worldHoldPlateWillClearOnSubmit,
} from '../src/render/focusPausePlate.js';
import { syncFocusLossHold, readFocusLossPrefs } from '../src/core/focusLossHold.js';
import { readWorldRunState } from '../src/core/presentationFreeze.js';
import { currentWindowFlightPicture } from '../src/core/simLaneMain.js';

function pictureWatch(clock = { requiredSince: null }) {
  return (at, required, packetAt = null, legacyAt = null, pace = 1) => {
    const state = required
      ? { mode: 'flight', timeScale: pace, ui: { screenStack: [] }, render: {} }
      : { mode: 'paused', timeScale: 0, ui: { screenStack: [] }, render: {} };
    return readWorldRunState(state, { picture: { clock, now: at, packetAt, legacyAt } }).pictureStale;
  };
}

function stubElement(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    style: {},
    dataset: {},
    children: [],
    listeners: [],
    textContent: '',
    id: '',
    append(...kids) { this.children.push(...kids); },
    appendChild(kid) { this.children.push(kid); return kid; },
    addEventListener(type, fn, opts) { this.listeners.push({ type, fn, opts }); },
    remove() { this.removed = true; },
    preventDefault() { this.defaultPrevented = true; },
  };
  return el;
}

function installDocumentStub() {
  const created = [];
  const body = stubElement('body');
  const doc = {
    body,
    documentElement: stubElement('html'),
    createElement(tag) { const el = stubElement(tag); created.push(el); return el; },
  };
  globalThis.document = doc;
  return { created, body };
}

test('the focus pause plate appears when told, says why, and swallows the resume click', () => {
  const { created } = installDocumentStub();
  try {
    assert.equal(focusPausePlateVisible(), false);
    setFocusPausePlate(true);
    assert.equal(focusPausePlateVisible(), true);
    const plate = created[0];
    assert.equal(plate.id, 'sf-focus-pause');
    assert.equal(plate.children[0].textContent, 'Paused');
    assert.match(plate.children[1].textContent, /click or press any key/i);
    // The click that re-focuses the window must not also reach the ship.
    const swallow = plate.listeners.find((l) => l.type === 'pointerdown');
    assert.ok(swallow, 'plate listens for pointerdown');
    assert.equal(swallow.opts.capture, true);
    const click = stubElement('event');
    swallow.fn(click);
    assert.equal(click.defaultPrevented, true);
    // Idempotent while shown; a second show must not stack a plate.
    setFocusPausePlate(true);
    assert.equal(created.filter((el) => el.id === 'sf-focus-pause').length, 1);
    // Hiding removes it; hiding again is a no-op.
    setFocusPausePlate(false);
    assert.equal(focusPausePlateVisible(), false);
    assert.equal(plate.removed, true);
    setFocusPausePlate(false);
    assert.equal(created.filter((el) => el.id === 'sf-focus-pause').length, 1);
  } finally {
    delete globalThis.document;
    setFocusPausePlate(false);
  }
});

test('the hold the plate reports is exactly the focus-loss hold: default settings pause on blur', () => {
  const state = { render: {}, settings: {}, input: {}, timeEffects: {} };
  const paused = syncFocusLossHold(state, true);
  assert.deepEqual(paused, { paused: true, muted: false },
    'default prefs: blur pauses the clock (the plate must show)');
  const resumed = syncFocusLossHold(state, false);
  assert.equal(resumed.paused, false, 'focus releases the hold (the plate must hide)');
});

test('pauseOnFocusLoss=false keeps the world running, so no plate is warranted', () => {
  const prefs = readFocusLossPrefs({ gameplay: { pauseOnFocusLoss: false } });
  assert.equal(prefs.pause, false);
  const state = { render: {}, settings: { gameplay: { pauseOnFocusLoss: false } }, input: {}, timeEffects: {} };
  assert.equal(syncFocusLossHold(state, true).paused, false,
    'the opt-out never pauses — a plate here would lie about a running world');
});

test('flight picture watchdog follows the accepted player packet through graphics recovery', () => {
  const held = pictureWatch();
  assert.equal(held(100, true, 100, 100), false);
  assert.equal(held(400, true, 392, 100), false, 'a fresh committed picture clears despite an old legacy pose');
  assert.equal(held(600, true, 392, 600), true, 'a fresh legacy pose cannot conceal a stale committed picture');
  assert.equal(held(700, false), false, 'intentional graphics suspension disarms the active deadline');
  assert.equal(held(5000, true, 392, 5000), false, 'the retained pre-loss packet ages from active demand');
  assert.equal(held(5200, true, 392, 5200), false);
  assert.equal(held(5201, true, 392, 5201), true, 'a genuine delivery stall still trips the same deadline');
  assert.equal(held(5202, true, 5201, null), false, 'a valid packet clears the hold during legacy mismatch');
  assert.equal(held(5500, true, null, 5499), false, 'handback may use a fresh compatibility pose');
  assert.equal(held(5700, true, null, 5499), true);
});

test('only the eligible window picture can supersede the fresh compatibility source', () => {
  const stale = { admissionGeneration: 4, lifecycleGeneration: 3, epoch: 8, gameplayCommit: 1, at: 100 };
  const held = pictureWatch();
  assert.equal(held(100, true, stale.at, 100), false);
  const current = (packet) => currentWindowFlightPicture(packet, 4, 3, 7);
  assert.equal(held(400, true, current(stale)?.at, 399), true, 'a stale current packet owns the cover');
  for (const ineligible of [
    { lifecycleGeneration: 2 }, { admissionGeneration: 3 }, { epoch: 7 }, { gameplayCommit: 0 },
  ]) {
    const rejected = current({ ...stale, ...ineligible });
    assert.equal(rejected, null);
    assert.equal(held(400, true, rejected?.at, 399), false);
  }
});

test('a hold plate lifts on a fresh world submit and resets before a new flight', () => {
  const { created } = installDocumentStub();
  try {
    prepareWorldHoldPicture(true);
    const first = created.at(-1);
    assert.equal(worldHoldPlateWillClearOnSubmit(), false);
    prepareWorldHoldPicture(false);
    assert.equal(worldHoldPlateWillClearOnSubmit(), true);
    assert.equal(worldHoldPlateVisible(), true, 'a fresh sample with no successful draw keeps the plate');
    prepareWorldHoldPicture(true);
    submitWorldHoldPicture();
    assert.equal(worldHoldPlateVisible(), true, 'a stale draw cannot release the previous ready picture');
    prepareWorldHoldPicture(false);
    submitWorldHoldPicture();
    assert.equal(worldHoldPlateVisible(), false);
    assert.equal(worldHoldPlateWillClearOnSubmit(), false);
    assert.equal(first.removed, true);
    prepareWorldHoldPicture(true);
    const second = created.at(-1);
    assert.notEqual(second, first, 'the next live stall opens its own plate');
    prepareWorldHoldPicture(false);
    clearWorldHoldPlate();
    assert.equal(second.removed, true, 'an intentional stop clears the plate immediately');
    prepareWorldHoldPicture(true);
    submitWorldHoldPicture();
    assert.equal(worldHoldPlateVisible(), true, 'the previous flight cannot release the current plate');
  } finally {
    clearWorldHoldPlate();
    delete globalThis.document;
  }
});

test('a hold plate whose fresh draw never reaches the submit seam still leaves on its own (no Loading text over live combat)', async () => {
  installDocumentStub();
  try {
    prepareWorldHoldPicture(true);
    assert.equal(worldHoldPlateVisible(), true);
    prepareWorldHoldPicture(false);
    assert.equal(worldHoldPlateVisible(), true, 'the plate waits for the fresh draw first');
    await new Promise((resolve) => setTimeout(resolve, 380));
    assert.equal(worldHoldPlateVisible(), false, 'the fallback clock takes it down once the picture has been fresh');
    prepareWorldHoldPicture(true);
    prepareWorldHoldPicture(false);
    prepareWorldHoldPicture(true);
    await new Promise((resolve) => setTimeout(resolve, 380));
    assert.equal(worldHoldPlateVisible(), true, 'a picture that went stale again keeps its plate');
  } finally {
    clearWorldHoldPlate();
    delete globalThis.document;
  }
});

test('a short hitch says nothing: the Loading word waits out the stall and is off the glass on the first live picture', async () => {
  installDocumentStub();
  try {
    prepareWorldHoldPicture(true);
    const plate = globalThis.document.body.children.at(-1);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.match(plate.style.transition, / 3000ms$/, 'the word is written only when the stall is a real one');
    prepareWorldHoldPicture(false);
    assert.equal(plate.style.opacity, '0', 'the first live picture has no cover, before any draw receipt');
    assert.equal(plate.style.transition, 'none');
    assert.equal(worldHoldPlateVisible(), true, 'the hold itself still waits for the draw');
  } finally {
    clearWorldHoldPlate();
    delete globalThis.document;
  }
});

test('a round that opens on late pictures never says Loading: every new one starts the wait again', () => {
  const { body } = installDocumentStub();
  const priorRaf = globalThis.requestAnimationFrame;
  let queued = [];
  globalThis.requestAnimationFrame = (fn) => queued.push(fn);
  // One callback of the page: what was asked for last frame runs first, then the lane reads its picture.
  const frame = (stale, madeAt) => {
    const due = queued;
    queued = [];
    for (const fn of due) fn();
    prepareWorldHoldPicture(stale, madeAt);
  };
  try {
    frame(true, 1000);
    const plate = body.children.at(-1);
    frame(true, 1000);
    assert.equal(plate.style.opacity, '1', 'the wait is running');
    assert.match(plate.style.transition, / 3000ms$/);
    for (const madeAt of [1300, 1600, 1900]) {
      frame(true, madeAt);
      assert.equal(plate.style.opacity, '0', 'a new picture, late as it is, puts the word away');
      assert.equal(plate.style.transition, 'none');
      frame(true, madeAt);
      assert.equal(plate.style.opacity, '1', 'and the wait starts from nothing');
    }
    frame(true, 1900);
    frame(true, 1900);
    assert.equal(plate.style.opacity, '1', 'with no new picture the wait runs on: a real stall still says so');
    assert.equal(plate.textContent, 'Loading…');
  } finally {
    clearWorldHoldPlate();
    globalThis.requestAnimationFrame = priorRaf;
    delete globalThis.document;
  }
});

test('slow world time never raises the Loading plate over a live fight (a crawl makes ticks rarer, not the picture stale)', () => {
  const held = pictureWatch();
  assert.equal(held(0, true, 0, null, 0.15), false);
  // Telekinesis slows the world to a crawl: one picture every ~330 ms is current, not a stall.
  assert.equal(held(400, true, 100, null, 0.15), false, 'a 300 ms old picture at 15% time is live');
  assert.equal(held(400, true, 100, null, 1), true, 'the same age at full speed is still a real stall');
  assert.equal(held(5000, true, 100, null, 0.15), true, 'a genuine stall in slow time still trips the plate, later');
});
