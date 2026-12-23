// PQ-159.03 — Photo presentation: HUD hidden, free camera, exposure, first Look (chrome)
// applied on entry. Seed 15903. The last test drives the live pause route (real GameState,
// real pause producer, real P keydown through the window listener pause registers).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  PHOTO_EXPOSURE_DEFAULT,
  PHOTO_MODE_SEED,
  PHOTO_STORE_ZOOM_FACTOR,
  composePhotoStoreFrame,
  createChaseCamera,
  createPhotoModeState,
  isPhotoModeActive,
  stepPhotoFreeCamera,
  syncPhotoFilterStage,
} from '../src/render/camera.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { pauseScreen, pauseTabStops } from '../src/ui/screens/pause.js';
import {
  CameraDirectorMode,
  createCameraDirector,
  photoModeHoldsDirector,
} from '../src/render/cameraDirector.js';
import {
  photoModeFeelPresentation,
  resolveCollisionFeel,
} from '../src/render/feel.js';

const SEED = PHOTO_MODE_SEED;

test('free camera pans from photo inputs without chasing the hull', () => {
  globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 7, mass: 20, maxSpeed: 120, flags: {}, data: {},
  };
  const state = {
    playerId: 1,
    mode: 'paused',
    entities: new Map([[1, player]]),
    settings: { video: { fov: 50, bloom: true, motionReduce: false } },
    camera: { zoom: 144, tilt: 60, lookAhead: 18, lerp: 6, trauma: 0, focus: { x: 0, z: 0 } },
    input: { aimWorld: null, axes: { x: 0, z: 0 } },
    player: {},
    ui: { screenStack: ['pause'], docked: false },
    render: {},
  };
  const camera = createChaseCamera(state);
  camera.snapToPlayer();
  const photo = createPhotoModeState(state);
  photo.inputX = 1;
  state.render.photoMode = photo;
  for (let i = 0; i < 30; i++) camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 });
  assert.ok(state.camera.focus.x > 10, `free camera must pan (focus.x=${state.camera.focus.x})`);
  player.pos.x = 80;
  const held = state.camera.focus.x;
  photo.inputX = 0;
  camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 });
  assert.ok(Math.abs(state.camera.focus.x - held) < 2, 'photo camera does not chase the hull');
  const stepped = stepPhotoFreeCamera({ ...photo, inputX: 0, inputZ: 1, focusX: 0, focusZ: 0 }, null, 1);
  assert.ok(stepped.focusZ > 0, 'WASD/step helper moves the free camera');
});

test('director holds FOLLOW on a taut line while photo presentation is live', () => {
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 7,
  };
  const rock = {
    id: 2, type: 'asteroid', alive: true,
    pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 }, radius: 12,
  };
  const state = {
    playerId: 1,
    entities: new Map([[1, player], [2, rock]]),
    player: { tether: { active: true, targetId: 2, phase: 'loaded', load: 0.55, restLength: 100 } },
    render: {
      photoMode: { active: true, focusX: 12, focusZ: -8, zoom: 170 },
    },
    camera: { zoom: 144, tilt: 60 },
    settings: { video: { fov: 50 } },
  };
  assert.equal(photoModeHoldsDirector(state), true);
  const director = createCameraDirector();
  const view = { followX: 0, followZ: 0, followZoom: 144, fov: 50, aspect: 16 / 9, tiltDeg: 60 };
  const out = director.step(1 / 60, state, player, view);
  assert.equal(out.mode, CameraDirectorMode.FOLLOW);
  assert.equal(out.focusX, 12);
  assert.equal(out.focusZ, -8);
  assert.equal(out.zoom, 170);
  state.render.photoMode.active = false;
  const live = director.step(1 / 60, state, player, view);
  // A plain taut tow no longer leases the camera (owner feel verdict 2026-09-16): FOLLOW before,
  // during, and after photo mode.
  assert.equal(live.mode, CameraDirectorMode.FOLLOW);
  console.log(`SEED=${SEED} directorPhoto=FOLLOW directorLive=${live.mode}`);
});

test('feel punch is silent in photo mode so a store still is clean', () => {
  // del-feel-zombie: resolveCollisionFeel is the contact-size curve — no camera kick to punch
  // with. Ordinary flight still gets a contact answer; photo mode silences it entirely.
  const flight = resolveCollisionFeel({ id: 'contact' }, {
    mode: 'flight', deltaV: 80, momentum: 2000, kickDirX: 1, kickDirZ: 0,
  });
  assert.ok(flight && flight.trauma > 0, 'ordinary flight still gets a contact-size answer');

  const silenced = resolveCollisionFeel({ id: 'contact' }, {
    mode: 'flight', deltaV: 80, momentum: 2000, kickDirX: 1, kickDirZ: 0, photoMode: true,
  });
  assert.equal(silenced, null);

  const viaState = resolveCollisionFeel({ id: 'contact' }, {
    mode: 'flight', deltaV: 80, momentum: 2000,
    state: { render: { photoMode: { active: true } } },
  });
  assert.equal(viaState, null);

  const flags = photoModeFeelPresentation({ render: { photoMode: { active: true } } });
  assert.equal(flags.silencePunch, true);
  assert.equal(flags.hideVignette, true);
  assert.equal(flags.hideSpeedLines, true);

  const off = photoModeFeelPresentation({ render: { photoMode: { active: false } } });
  assert.equal(off.silencePunch, false);

  const state = {
    camera: { zoom: 144 },
    render: {},
    settings: { video: { bloom: true, fov: 50 } },
  };
  const photo = createPhotoModeState(state);
  composePhotoStoreFrame(state, photo);
  // Store composition opens the frame; it must not take the player's Look off.
  assert.equal(photo.filterLook, 'chrome', 'a photo starts with the chrome Look');
  assert.equal(photo.filters, true, 'a photo starts with the chrome Look applied');
  // R10 (69b72e5f7ea): camera shake is gone, so there is no trauma channel to zero. The rule
  // that remains: store composition leaves the sim camera untouched and never grows a kick field.
  assert.deepEqual(state.camera, { zoom: 144 });
  const held = photo.zoom;
  composePhotoStoreFrame(state, photo);
  assert.equal(photo.zoom, held, 'store composition must not compound');
  console.log(`SEED=${SEED} feelPhoto=silent storeZoom=${held.toFixed(1)}`);
});

// The live route: a real GameState paused through pause's own onShow, P pressed through the
// window listener pause registers, the real photo bar clicked, capture through the real
// capture path, and both exits (P, then resume) leaving photo off and the follow camera back.
function installLiveDom() {
  const previous = {
    document: globalThis.document, window: globalThis.window,
    requestAnimationFrame: globalThis.requestAnimationFrame, matchMedia: globalThis.matchMedia,
  };
  class Mini {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase(); this.children = []; this.parentElement = null;
      this.attributes = new Map(); this.listeners = new Map(); this._class = new Set(); this._text = '';
      this.hidden = false; this.tabIndex = 0; this.disabled = false; this.type = '';
      this.style = { setProperty() {}, removeProperty() {} };
      const owner = this;
      this.classList = {
        add(...names) { names.forEach((n) => n && owner._class.add(n)); },
        remove(...names) { names.forEach((n) => owner._class.delete(n)); },
        contains(name) { return owner._class.has(name); },
      };
      this.dataset = new Proxy(Object.create(null), {
        set(target, key, value) { target[key] = value; owner.attributes.set('data-' + String(key), String(value)); return true; },
        deleteProperty(target, key) { delete target[key]; owner.attributes.delete('data-' + String(key)); return true; },
      });
    }
    get className() { return [...this._class].join(' '); }
    set className(value) { this._class.clear(); String(value || '').split(/\s+/).forEach((n) => n && this._class.add(n)); }
    get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; }
    set textContent(value) { this._text = String(value ?? ''); this.children = []; }
    set innerHTML(value) { if (value === '') this.textContent = ''; }
    getAttribute(name) { return name === 'class' ? this.className : (this.attributes.get(name) ?? null); }
    setAttribute(name, value) { this.attributes.set(name, String(value)); if (name === 'class') this.className = value; }
    removeAttribute(name) { this.attributes.delete(name); }
    appendChild(child) { if (child) { child.parentElement = this; this.children.push(child); } return child; }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    replaceChildren(...nodes) { for (const c of this.children) c.parentElement = null; this.children = []; this._text = ''; nodes.forEach((n) => this.appendChild(n)); }
    addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(listener); }
    removeEventListener(type, listener) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter((fn) => fn !== listener));
    }
    dispatch(type, ev = {}) {
      const event = { target: this, type, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(this.listeners.get(type) || [])]) fn(event);
      return event;
    }
    focus() { globalThis.document.activeElement = this; }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    querySelectorAll(selector) {
      const matches = (node) => {
        if (selector.startsWith('.')) return node.classList.contains(selector.slice(1));
        if (selector.startsWith('#')) return node.getAttribute('id') === selector.slice(1);
        if (selector.startsWith('[')) { const m = selector.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/); return m ? (m[2] == null ? node.getAttribute(m[1]) != null : node.getAttribute(m[1]) === m[2]) : false; }
        return node.tagName === selector.toUpperCase();
      };
      const result = [];
      const visit = (node) => { for (const child of node.children) { if (matches(child)) result.push(child); visit(child); } };
      visit(this); return result;
    }
  }
  const body = new Mini('body');
  body.classList.add('sf-reduce-motion'); // settle() parks immediately; no motion timers in node
  const keyListeners = [];
  const win = {
    innerWidth: 1600, innerHeight: 900,
    addEventListener(type, fn) { keyListeners.push({ type, fn }); },
    removeEventListener(type, fn) {
      for (let i = keyListeners.length - 1; i >= 0; i--) {
        if (keyListeners[i].type === type && keyListeners[i].fn === fn) keyListeners.splice(i, 1);
      }
    },
  };
  globalThis.document = {
    body, documentElement: body, head: new Mini('head'), activeElement: body,
    createElement: (tag) => new Mini(tag), getElementById: () => null,
    querySelector: () => null,
  };
  globalThis.window = win;
  globalThis.requestAnimationFrame = (fn) => { fn(0); return 1; };
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const pressKey = (key, code) => {
    const ev = {
      key, code, type: 'keydown', target: body, repeat: false, shiftKey: false,
      preventDefault() {}, stopPropagation() { ev._stopped = true; },
      stopImmediatePropagation() { ev._stopped = true; },
    };
    for (const { type, fn } of [...keyListeners]) {
      if (type !== 'keydown') continue;
      fn(ev);
      if (ev._stopped) break;
    }
    return ev;
  };
  return {
    body, pressKey,
    restore() {
      globalThis.document = previous.document; globalThis.window = previous.window;
      globalThis.requestAnimationFrame = previous.requestAnimationFrame;
      globalThis.matchMedia = previous.matchMedia;
    },
  };
}

test('live route: pause -> P -> photo (chrome Look, HUD hidden, capture) -> P/resume back to follow', async () => {
  const dom = installLiveDom();
  let ctx = null;
  try {
    const state = createGameState(SEED);
    const bus = createBus();
    state.bus = bus;
    const player = {
      id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 }, radius: 7, mass: 20, maxSpeed: 120, flags: {}, data: {},
    };
    state.entities.set(1, player);
    state.playerId = 1;
    state.mode = 'flight';
    state.ui.screenStack = ['flight'];
    const camera = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
    camera.snapToPlayer();
    const graphCalls = [];
    state.render.renderGraph = { setPhotoFilters: (next) => graphCalls.push(next) };
    const screenManager = {
      pushScreen(id) { state.ui.screenStack = [...(state.ui.screenStack || []), id]; },
      popScreen() { state.ui.screenStack = (state.ui.screenStack || []).slice(0, -1); },
    };
    const canvas = { toDataURL: () => 'data:image/png;base64,AAAA' };
    let draws = 0;
    const captureRender = {
      state, renderer: { domElement: canvas },
      drawPreparedFrame() { draws += 1; return true; },
    };
    state.render.renderer = captureRender.renderer;
    ctx = {
      state, bus, screenManager,
      registry: { get: (name) => (name === 'render' ? captureRender : null) },
      helpers: {},
    };
    const root = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(root);
    pauseScreen.mount(root, ctx);

    // Settings names the real control for P (the refusal a player meets when trying to bind
    // a flight verb onto the pause-owned photo key).
    const { INTERFACE_KEY_OWNERS } = await import('../src/ui/screens/settings.js');
    assert.equal(INTERFACE_KEY_OWNERS.get('KeyP'), 'Photo (in Pause)');

    dom.pressKey('p', 'KeyP');
    assert.equal(isPhotoModeActive(state), false, 'P does nothing before pause is shown');

    pauseScreen.onShow(ctx);
    assert.equal(state.mode, 'paused', 'onShow is the real pause producer');

    const tickBefore = state.tick;
    const simTimeBefore = state.simTime;
    dom.pressKey('p', 'KeyP');
    assert.equal(isPhotoModeActive(state), true, 'P opens photo mode while paused');
    const photo = state.render.photoMode;
    assert.equal(photo.filterLook, 'chrome', 'a photo starts with the chrome Look');
    assert.equal(photo.filters, true, 'a photo starts with the chrome Look applied');
    assert.equal(photo.hideHud, true);
    assert.ok(dom.body.classList.contains('k-photo'), 'body.k-photo is on');
    assert.match(
      readFileSync(new URL('../styles/kit.css', import.meta.url), 'utf8'),
      /body\.k-photo #hud/,
      'the live stylesheet hides the HUD layer in photo mode',
    );
    assert.equal(root.getAttribute('aria-hidden'), 'true', 'the pause sheet leaves the a11y tree');

    // Free camera pans on wall time while the world holds still.
    photo.inputX = 1;
    for (let i = 0; i < 30; i++) camera.follow({ gameDt: 0, wallDt: 1 / 60, steerDt: 0 }, 1);
    photo.inputX = 0;
    assert.ok(state.camera.focus.x > 10, `free camera panned (focus.x=${state.camera.focus.x})`);
    assert.deepEqual([state.tick, state.simTime], [tickBefore, simTimeBefore], 'photo does not advance the sim');

    // The Look control cycles the real filter through the camera->graph sync.
    const barButtons = () => dom.body.querySelectorAll('button');
    const lookBtn = () => barButtons().find((b) => b.textContent.startsWith('Look'));
    assert.ok(lookBtn(), 'the photo bar shows the Look control');
    assert.equal(lookBtn().textContent, 'Look · chrome');
    lookBtn().dispatch('click');
    assert.equal(state.render.photoMode.filterLook, 'warm');
    camera.follow({ gameDt: 0, wallDt: 1 / 60, steerDt: 0 }, 1);
    assert.deepEqual(graphCalls.at(-1), { enabled: true, look: 'warm' });
    lookBtn().dispatch('click');
    assert.equal(state.render.photoMode.filterLook, 'mono');
    lookBtn().dispatch('click');
    assert.equal(state.render.photoMode.filterLook, 'off');
    assert.equal(state.render.photoMode.filters, false);
    camera.follow({ gameDt: 0, wallDt: 1 / 60, steerDt: 0 }, 1);
    assert.deepEqual(graphCalls.at(-1), { enabled: false, look: null });
    lookBtn().dispatch('click');
    assert.equal(state.render.photoMode.filterLook, 'chrome', 'the cycle comes home to chrome');

    // Capture writes through the real capture path (draw the held frame, then read it back);
    // it runs from the click, never mid-sim-step, and the sim clocks do not move.
    const captureBtn = barButtons().find((b) => b.textContent.startsWith('Capture'));
    assert.ok(captureBtn, 'the photo bar shows Capture');
    captureBtn.dispatch('click');
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(draws, 1, 'capture drew the held frame exactly once');
    assert.equal(captureBtn.textContent, 'Captured');
    assert.ok(
      String(state.render.storePage?.screenshot || '').startsWith('data:image/png'),
      'the capture owns the store-page still slot',
    );
    assert.deepEqual([state.tick, state.simTime], [tickBefore, simTimeBefore], 'capture did not step the sim');

    // P leaves back to the pause bar, and the follow camera takes the frame back over.
    dom.pressKey('p', 'KeyP');
    assert.equal(isPhotoModeActive(state), false, 'P exits photo mode');
    assert.equal(state.mode, 'paused', 'still paused on the pause bar');
    assert.ok(!dom.body.classList.contains('k-photo'), 'body.k-photo is off');
    assert.equal(root.getAttribute('aria-hidden'), null, 'the pause sheet rejoins the a11y tree');
    for (let i = 0; i < 900; i++) camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1);
    const gap = Math.hypot(state.camera.focus.x, state.camera.focus.z);
    assert.ok(gap < 5, `follow camera reclaims the frame with no residual offset (gap=${gap})`);

    // Re-enter through the verb, then leave through resume: photo must end off.
    pauseTabStops(root).find(b => b.textContent === 'More').dispatch('click');
    const photoBtn = root.querySelectorAll('button').find((b) => b.textContent.startsWith('Photo'));
    assert.ok(photoBtn, 'the pause bar lists Photo');
    assert.ok(pauseTabStops(root).includes(photoBtn), 'Photo is a tab stop on the pause bar');
    assert.equal(photoBtn.tabIndex, 0, 'Photo takes keyboard focus like every verb');

    photoBtn.dispatch('click');
    assert.equal(isPhotoModeActive(state), true, 'the Photo verb enters photo mode');
    pauseScreen._resume(ctx);
    assert.equal(isPhotoModeActive(state), false, 'resume leaves photo off');
    assert.equal(state.mode, 'flight', 'resume returns the run to flight');
    pauseScreen.onHide(ctx);
    dom.pressKey('p', 'KeyP');
    assert.equal(isPhotoModeActive(state), false, 'P flatly does nothing once pause is gone');
    console.log(`SEED=${SEED} livePhoto=ok`);
  } finally {
    try { if (ctx && isPhotoModeActive(ctx.state)) pauseScreen.onHide(ctx); } catch (e) {}
    dom.restore();
  }
});
