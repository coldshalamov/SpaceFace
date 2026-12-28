// Every screen that is given a painted room can load it, and the room goes when the screen does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dispatch, installDom } from './helpers/mini-dom.mjs';
import { createScreenManager } from '../src/ui/screenManager.js';
import { createGameState } from '../src/core/gameState.js';
import { resetRunUiState } from '../src/core/newGameBoot.js';
import { SCREEN_ROOMS, hangRoom } from '../src/ui/screenRooms.js';
import { mountPlace, PLACES, seatPlace, warmPlace } from '../src/ui/placeBackdrop.js';

const ROOT = new URL('../', import.meta.url);
const picture = (id) => PLACES[id].src || `assets/ui/generated/places/${id}.webp`;

test('every place has its painting on disk, and every screen is given a place that exists', () => {
  for (const id of Object.keys(PLACES)) assert.ok(existsSync(fileURLToPath(new URL(picture(id), ROOT))), `${id} has no painting at ${picture(id)}`);
  for (const [screen, id] of Object.entries(SCREEN_ROOMS)) assert.ok(PLACES[id], `${screen} is given ${id}, which placeBackdrop does not know`);
});

function openWindow({ wide, still = false }) {
  const env = installDom();
  const doc = globalThis.document;
  globalThis.matchMedia = () => ({ matches: wide, addEventListener() {}, removeEventListener() {} });
  doc.documentElement.classList[still ? 'add' : 'remove']('sf-reduce-motion');
  const el = doc.createElement('div');
  doc.body.appendChild(el);
  return { env, el, rooms: () => [...el.childNodes].filter((n) => String(n.className).split(' ').includes('sf-place')).length };
}

test('a room is hung once per visit and taken down with its screen', () => {
  const { el, rooms } = openWindow({ wide: true });
  for (let visit = 0; visit < 2; visit += 1) {
    const room = hangRoom('settings', el);
    room.enter();
    room.enter();
    assert.equal(rooms(), 1, 'the screen stands in one room however often it is shown');
    room.dispose();
    assert.equal(rooms(), 0, 'a closed screen holds no room');
  }
});

function trackPictures(t) {
  const { env, el } = openWindow({ wide: true, still: true });
  t.after(() => env.restore());
  const doc = el.ownerDocument;
  const images = [];
  const make = doc.createElement;
  doc.createElement = tag => {
    const node = make(tag);
    if (tag === 'img') images.push(node);
    return node;
  };
  return { doc, el, images };
}

test('an immediate visit adopts the pending painting once, even with a simultaneous launch overlay', t => {
  const { doc, el, images } = trackPictures(t);
  warmPlace('pit-bay', doc);
  const seat = seatPlace(el, 'pit-bay');
  seat.show();
  assert.equal(images.length, 1);
  const overlay = mountPlace(doc.body, 'pit-bay');
  assert.equal(images.length, 2);
  assert.ok(el.contains(images[0]));
  assert.ok(overlay.el.contains(images[1]));
  dispatch(images[0], 'load');
  assert.ok(el.querySelector('.sf-place__fit').classList.contains('is-on'));
  seat.hide();
  assert.ok(overlay.el.contains(images[1]));
  seat.dispose();
  overlay.dispose();
});

test('failed room preloads retry, completed ones keep only the URL warm', t => {
  const { doc, el, images } = trackPictures(t);
  warmPlace('save-hall', doc);
  dispatch(images[0], 'error');
  warmPlace('save-hall', doc);
  assert.equal(images.length, 2);
  dispatch(images[1], 'load');
  warmPlace('save-hall', doc);
  assert.equal(images.length, 2);
  const room = mountPlace(el, 'save-hall');
  assert.equal(images.length, 3);
  assert.ok(el.contains(images[2]));
  assert.equal(images[2].src, images[1].src);
  room.dispose();
});

test('closing a screen lets its room go once it has faded, and coming straight back keeps it', async () => {
  const { el, rooms } = openWindow({ wide: true });
  const room = hangRoom('settings', el);
  room.enter();
  room.leave();
  room.enter();
  await new Promise((done) => setTimeout(done, 420));
  assert.equal(rooms(), 1, 'a screen reopened during its fade keeps its room');
  room.leave();
  assert.equal(rooms(), 1, 'the room stands behind the screen while it fades');
  await new Promise((done) => setTimeout(done, 420));
  assert.equal(rooms(), 0, 'a closed screen holds no picture');
});

test('with reduced motion there is no fade to wait for: the room goes at once', () => {
  const { el, rooms } = openWindow({ wide: true, still: true });
  const room = hangRoom('settings', el);
  room.enter();
  assert.equal(rooms(), 1);
  room.leave();
  assert.equal(rooms(), 0, 'a closed screen holds no picture');
});

test('a screen built ahead of time holds no picture until it is shown, and none once it is closed', () => {
  const { el } = openWindow({ wide: true, still: true });
  const pictures = () => el.querySelectorAll('.sf-place__img').length;
  const place = seatPlace(el, 'save-hall');
  assert.equal(pictures(), 0, 'building a screen hangs nothing');
  for (let visit = 0; visit < 2; visit += 1) {
    place.show();
    place.show();
    assert.equal(pictures(), 1, 'the shown screen stands in one painting');
    place.hide();
    assert.equal(pictures(), 0, 'the closed screen lets it go');
  }
  place.dispose();
});

test('a phone or a short window loads no painting, and a screen without a room is left alone', () => {
  const { el, rooms } = openWindow({ wide: false });
  const room = hangRoom('settings', el);
  room.enter();
  assert.equal(rooms(), 0, 'the painted rooms are for desktop windows');
  room.dispose();
  assert.equal(hangRoom('galaxyMap', el), null, 'the chart is its own place');
});

test('the screen manager hangs the room of a screen opened before the rooms module has loaded, and lets it go on close', async () => {
  openWindow({ wide: true, still: true });
  const doc = globalThis.document;
  const screens = doc.createElement('div');
  screens.id = 'screens';
  doc.body.appendChild(screens);
  const bus = { on: () => () => {}, off() {}, once: () => () => {}, emit() {} };
  const manager = createScreenManager({ state: createGameState(42), bus, registry: { get: () => null } });
  let root = null;
  manager.register({ id: 'settings', mount(el) { root = el; el.appendChild(doc.createElement('button')); } });
  const rooms = () => [...root.childNodes].filter((n) => String(n.className).split(' ').includes('sf-place')).length;
  manager.pushScreen('settings');
  assert.equal(rooms(), 0, 'the first open does not wait for the rooms');
  await import('../src/ui/screenRooms.js');
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(rooms(), 1, 'the room arrives behind the open screen');
  manager.popScreen();
  assert.equal(rooms(), 0, 'a closed screen holds no picture');
  manager.pushScreen('settings');
  assert.equal(rooms(), 1, 'and it is hung again on the next visit');
});

test('launching a run closes the screen it was launched from, though the new game has already emptied the stack', () => {
  openWindow({ wide: true, still: true });
  const doc = globalThis.document;
  const screens = doc.createElement('div');
  screens.id = 'screens';
  doc.body.appendChild(screens);
  const bus = { on: () => () => {}, off() {}, once: () => () => {}, emit() {} };
  const state = createGameState(42);
  const manager = createScreenManager({ state, bus, registry: { get: () => null } });
  const told = [];
  for (const id of ['mainMenu', 'crucible']) manager.register({ id, mount(el) { el.appendChild(doc.createElement('button')); }, onShow: () => told.push(`${id} shown`), onHide: () => told.push(`${id} hidden`) });
  manager.pushScreen('mainMenu');
  manager.pushScreen('crucible');
  resetRunUiState(state);
  told.length = 0;
  manager.closeAll();
  assert.deepEqual(told, ['crucible hidden'], 'the door is told once; the title below it was told when it was covered');
  manager.closeAll();
  assert.equal(told.length, 1, 'and never twice');
  manager.pushScreen('crucible');
  assert.deepEqual(told, ['crucible hidden', 'crucible shown'], 'the next visit starts it again');
});
