import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createGameState } from '../src/core/gameState.js';
import { installVisualBounds } from '../src/render/visualCullRadius.js';
import { input } from '../src/systems/input.js';
import { mining, isBeamTargetEligible } from '../src/systems/mining.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { applyWorldObjectSelection, createWorldObjectInteraction } from '../src/ui/worldObjectInteraction.js';
import { engagedContactReadout, targetDisplayName } from '../src/ui/targetPanel.js';
import { insertDressingRow } from '../src/world/dressingTable.js';
import { throwActionCue } from '../src/ui/throwCue.js';
import { emptyCrucibleProfile, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';

const VP = { width: 1000, height: 800 };

class FakeEventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, listener, options) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Map());
    this.listeners.get(type).set(listener, options === true || options?.capture === true);
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  dispatch(type, event = {}) {
    event.type = type;
    if (typeof event.preventDefault !== 'function') event.preventDefault = () => { event.defaultPrevented = true; };
    const listeners = [...(this.listeners.get(type) || [])].sort((a, b) => Number(b[1]) - Number(a[1]));
    for (const [listener] of listeners) listener(event);
  }
  listenerCount(type) { return this.listeners.get(type)?.size || 0; }
}

function fakeElement() {
  const el = {
    children: [],
    dataset: {},
    style: {},
    className: '',
    textContent: '',
    hidden: false,
    parentNode: null,
    setAttribute() {},
    appendChild(child) { child.parentNode = el; el.children.push(child); return child; },
    removeChild(child) { el.children = el.children.filter((c) => c !== child); child.parentNode = null; },
    getBoundingClientRect() { return { left: 0, top: 0, width: VP.width, height: VP.height }; },
  };
  let innerHTML = '';
  Object.defineProperty(el, 'innerHTML', {
    get() { return innerHTML; },
    set(html) {
      innerHTML = html;
      el.children = html ? [fakeElement(), fakeElement(), fakeElement()] : [];
      for (const c of el.children) c.parentNode = el;
    },
  });
  return el;
}

function makeCamera() {
  const camera = new THREE.PerspectiveCamera(50, VP.width / VP.height, 0.1, 4000);
  camera.position.set(0, 100, 0.0001);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return camera;
}

function bodyRootAt(x, z, size = 10) {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial());
  root.add(mesh);
  root.position.set(x, 0, z);
  root.updateMatrixWorld(true);
  return root;
}

function screenPosFor(worldX, worldZ, camera) {
  const v = new THREE.Vector3(worldX, 0, worldZ).project(camera);
  return { x: (v.x + 1) * 0.5 * VP.width, y: (-v.y + 1) * 0.5 * VP.height };
}

function withWorldObjectHarness(fn, opts = {}) {
  const names = ['window', 'document', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener', 'ResizeObserver'];
  const previous = {};
  for (const name of names) previous[name] = { present: Object.hasOwn(globalThis, name), value: globalThis[name] };

  const win = new FakeEventTarget();
  if (opts.pointerEvents) win.PointerEvent = class {};
  win.innerWidth = VP.width; win.innerHeight = VP.height;
  let advanceUiClock = null;
  if (opts.uiClock) {
    const timers = [];
    let seq = 0;
    let now = 0;
    win.setTimeout = (cb, ms) => {
      const t = { id: ++seq, cb, ms, at: now + ms, cancelled: false, fired: false };
      timers.push(t);
      return t.id;
    };
    win.clearTimeout = (id) => {
      for (const t of timers) if (t.id === id) t.cancelled = true;
    };
    win.__timers = timers;
    advanceUiClock = (ms) => {
      const target = now + ms;
      for (;;) {
        let next = null;
        for (const t of timers) {
          if (!t.cancelled && !t.fired && t.at <= target && (!next || t.at < next.at)) next = t;
        }
        if (!next) break;
        next.fired = true;
        now = Math.max(now, next.at);
        next.cb();
      }
      now = target;
    };
  }
  const canvas = new FakeEventTarget();
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: VP.width, height: VP.height });
  const hudEl = fakeElement();
  const headEl = fakeElement();
  const bodyEl = {
    classList: { contains: () => false },
    appendChild(child) { child.parentNode = bodyEl; },
    removeChild() {},
  };
  const doc = new FakeEventTarget();
  doc.body = bodyEl;
  doc.head = headEl;
  doc.visibilityState = 'visible';
  doc.pointerLockElement = null;
  doc.getElementById = (id) => (id === 'gl-canvas' ? canvas : (id === 'hud' ? hudEl : null));
  doc.createElement = () => fakeElement();
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.innerWidth = VP.width;
  globalThis.innerHeight = VP.height;
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.removeEventListener = win.removeEventListener.bind(win);

  // 'auto' (default) installs a recording fake; 'off' leaves ResizeObserver absent;
  // 'throwing' makes observe() fail so the interaction must re-measure every pick.
  const roMode = opts.resizeObserver || 'auto';
  let roCallback = null;
  let roDisconnects = 0;
  let roInstalled = false;
  let observedCanvas = null;
  if (roMode === 'off') {
    delete globalThis.ResizeObserver;
  } else {
    globalThis.ResizeObserver = class FakeResizeObserver {
      constructor(cb) { roCallback = cb; }
      observe(target) {
        if (roMode === 'throwing') throw new Error('ResizeObserver.observe failed');
        roInstalled = true;
        observedCanvas = target;
      }
      disconnect() { roDisconnects += 1; }
    };
  }
  const ro = {
    get installed() { return roInstalled; },
    get observedCanvas() { return observedCanvas; },
    get disconnects() { return roDisconnects; },
    fire() { if (roCallback) roCallback([]); },
  };

  const state = createGameState(11);
  state.mode = 'flight';
  state.ui = { screenStack: [], docked: false, dockInRange: false };
  const player = {
    id: 1, type: 'ship', alive: true, team: 1,
    pos: { x: 0, z: -40 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 100, data: { defId: 'ship_kestrel' },
  };
  const rock = {
    id: 50, type: 'asteroid', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 400,
    data: { typeId: 'ast_common_rock', oreHP: 100, oreHPMax: 100, yieldU: 50 },
  };
  const hostile = {
    id: 60, type: 'ship', alive: true, team: 9,
    pos: { x: 60, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 120, hull: 80, hullMax: 100,
    presentationAdmission: 'ready',
    data: { ai: { huntPlayer: true } },
  };
  const station = {
    id: 70, type: 'station', alive: true,
    pos: { x: -60, z: 0 }, vel: { x: 0, z: 0 }, radius: 20, mass: 5000,
    presentationAdmission: 'ready',
    data: { name: 'Refuge Dock' },
  };
  state.entities.set(player.id, player);
  state.entities.set(rock.id, rock);
  state.entities.set(hostile.id, hostile);
  state.entities.set(station.id, station);
  state.entityList = [player, rock, hostile, station];
  state.playerId = player.id;
  state.player.tether = { active: false, targetId: null };
  state.input.pointerScreen = { x: VP.width / 2, y: VP.height / 2, active: true };

  const camera = makeCamera();
  const scene = new THREE.Scene();
  const meshes = new Map([
    [rock.id, bodyRootAt(0, 0)],
    [hostile.id, bodyRootAt(60, 0)],
    [station.id, bodyRootAt(-60, 0, 20)],
  ]);
  for (const root of meshes.values()) scene.add(root);
  scene.add(camera);
  scene.updateMatrixWorld(true);
  state.render = Object.assign(state.render || {}, { camera, meshes, scene });

  const emitted = [];
  const subs = new Map();
  const bus = {
    on(name, fn) {
      if (!subs.has(name)) subs.set(name, new Set());
      subs.get(name).add(fn);
      return () => subs.get(name)?.delete(fn);
    },
    emit(name, payload) {
      emitted.push({ name, payload });
      for (const fn of [...(subs.get(name) || [])]) fn(payload);
    },
  };

  const host = Object.create(input);
  const ctx = {
    state,
    bus,
    helpers: { raycastToPlane: (ndc) => ({ x: ndc.x * 100, z: -ndc.y * 100 }) },
    registry: { get: (name) => (name === 'input' ? host : null) },
  };
  host.init(ctx);
  let modalOpen = false;
  const woi = createWorldObjectInteraction(ctx, {
    isOpen: () => modalOpen,
    isLiveOverlay: () => modalOpen,
  });
  const miner = Object.create(mining);
  miner.state = state;
  miner.helpers = {};
  const thrower = Object.create(masslineThrow);
  thrower.init({ state, bus, helpers: {} });

  const fireGroups = [];
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1;
      state.simTime = state.tick / 60;
      host.update(1 / 60, state);
      woi.tick(1 / 60);
      fireGroups.push(state.input.fireGroup);
    }
  };
  const clickDownAt = (x, y) => canvas.dispatch('mousedown', { button: 2, target: canvas, clientX: x, clientY: y });
  const clickUp = () => win.dispatch('mouseup', { button: 2 });
  const lineDown = () => win.dispatch('keydown', { code: 'KeyF' });
  const lineUp = () => win.dispatch('keyup', { code: 'KeyF' });
  const pointOn = (entity) => screenPosFor(entity.pos.x, entity.pos.z, camera);

  try {
    return fn({ state, win, doc, canvas, bus, emitted, tick, clickDownAt, clickUp, lineDown, lineUp, pointOn, woi, miner, thrower, player, rock, hostile, station, hudEl, host, ctx, advanceUiClock, ro, setModal: (v) => {
      modalOpen = v;
      state.ui.screenStack = v ? ['modal'] : [];
    } });
  } finally {
    woi.destroy();
    thrower.destroy();
    host.destroy();
    for (const name of names) {
      if (previous[name].present) globalThis[name] = previous[name].value;
      else delete globalThis[name];
    }
  }
}

// Check the press tick itself and every held tick. Reading just the last frame misses a second toggle.
function expectRopeTick(state, tick, action = null) {
  tick();
  const { tetherFire, tetherCut, throwArm, reelDelta } = state.input.actions;
  assert.equal(tetherFire, action === 'latch', 'only a fresh press on a free rope latches');
  assert.equal(tetherCut, action === 'cut', 'only a fresh press on an attached rope lets go');
  assert.equal(throwArm, false, 'the Rope never arms an aimed throw');
  assert.equal(reelDelta, 0, 'F alone never reels');
}

test('even a legacy Arm setting lets go on the F press, with no hold or key-up action', () => {
  withWorldObjectHarness(({ state, tick, lineDown, lineUp, hostile }) => {
    state.settings.gameplay.masslineReleaseAssist = 'arm';
    state.player.tether = { active: true, targetId: hostile.id, phase: 'taut' };
    state.input.worldObjectTargetId = hostile.id;
    state.player.targetId = hostile.id;
    lineDown();
    expectRopeTick(state, tick, 'cut');
    expectRopeTick(state, tick);
    lineUp();
    expectRopeTick(state, tick);
  });
});

test('holding F over a station cuts the attached rope once and never steers it', () => {
  withWorldObjectHarness(({ state, tick, lineDown, lineUp, station, hostile }) => {
    state.player.tether = { active: true, targetId: hostile.id, phase: 'taut' };
    state.input.worldObjectTargetId = station.id;
    state.player.targetId = station.id;
    lineDown();
    expectRopeTick(state, tick, 'cut');
    for (let i = 0; i < 18; i++) expectRopeTick(state, tick);
    lineUp();
    expectRopeTick(state, tick);
  });
});

test('a modal or open screen never selects or fires behind the UI', () => {
  withWorldObjectHarness(({ state, tick, clickDownAt, pointOn, rock, setModal }) => {
    setModal(true);
    const pt = pointOn(rock);
    clickDownAt(pt.x, pt.y);
    assert.equal(state.player.targetId, null, 'no selection behind a modal');
    assert.equal(Object.hasOwn(state.input, 'worldObjectTargetId'), false, 'no gesture behind a modal');
    tick(19);
    assert.notEqual(state.input.fireGroup, 2, 'nothing fires behind the UI');
  });
});

test('F lets go while selecting a damaged friendly and the wheel still owns the weld beam', () => {
  withWorldObjectHarness(({ state, tick, clickDownAt, clickUp, lineDown, lineUp, pointOn, hostile, host }) => {
    state.player.tether = { active: true, targetId: hostile.id, phase: 'taut' };
    const friend = {
      id: 80, type: 'ship', alive: true, team: 1,
      pos: { x: 0, z: 30 }, vel: { x: 0, z: 0 }, radius: 9, mass: 120,
      hull: 40, hullMax: 100, data: { name: 'Limping Freighter' },
      presentationAdmission: 'ready',
    };
    state.entities.set(friend.id, friend);
    state.entityList.push(friend);
    const friendRoot = bodyRootAt(0, 30, 9);
    state.render.scene.add(friendRoot);
    state.render.scene.updateMatrixWorld(true);
    state.render.meshes.set(friend.id, friendRoot);
    const pt = pointOn(friend);
    clickDownAt(pt.x, pt.y);
    lineDown();
    expectRopeTick(state, tick, 'cut');
    expectRopeTick(state, tick);
    lineUp();
    clickUp();
    host.applyWheelVerb({ action: 'aimedMine', phase: 'toggle' });
    tick(2);
    assert.equal(state.input.fireGroup, 2, 'the weld rides the wheel beam');
    assert.equal(state.input.actions.throwArm, false, 'the beam never arms a throw');
    friend.hull = friend.hullMax;
    tick(3);
    assert.equal(state.input.fireGroup, 2, 'the beam stays on the wheel, never the rope');
    host.applyWheelVerb({ action: 'aimedMine', phase: 'toggle' });
  });
});

test('holding F through a cut cannot re-latch or cut a replacement rope without a new press', () => {
  withWorldObjectHarness(({ state, tick, clickDownAt, clickUp, lineDown, lineUp, pointOn, station, hostile }) => {
    const pod = {
      id: 90, type: 'payload', alive: true,
      pos: { x: 30, z: 30 }, vel: { x: 0, z: 0 }, radius: 5, mass: 40,
      data: { payloadType: 'cargo_pod' },
    };
    state.entities.set(pod.id, pod);
    state.entityList.push(pod);
    state.player.tether = { active: true, targetId: hostile.id, phase: 'taut' };
    const pt = pointOn(station);
    state.input.worldObjectTargetId = station.id;
    state.player.targetId = station.id;
    lineDown();
    expectRopeTick(state, tick, 'cut');

    state.player.tether = { active: false, targetId: null };
    for (let i = 0; i < 3; i++) expectRopeTick(state, tick);

    state.player.tether = { active: true, targetId: pod.id, phase: 'taut' };
    for (let i = 0; i < 5; i++) expectRopeTick(state, tick);
    lineUp();
    clickUp();
    expectRopeTick(state, tick);

    clickDownAt(pt.x, pt.y);
    lineDown();
    expectRopeTick(state, tick, 'cut');
    lineUp();
    clickUp();
  });
});

test('only the held rock shows Let Go and its visible cue takes priority over the hover card', () => {
  withWorldObjectHarness(({ state, win, doc, canvas, tick, pointOn, rock, hostile, hudEl }) => {
    const cue = { style: { display: 'block' }, dataset: {}, classList: { contains: () => false }, textContent: throwActionCue(state) };
    doc.querySelector = () => cue;
    rock.data.throwable = true;
    state.player.tether = { active: true, targetId: rock.id, phase: 'taut' };
    const pt = pointOn(rock);
    win.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    canvas.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    tick(1);
    const tag = hudEl.children[0];
    const hint = tag.children.find((c) => c.className === 'sf-woi__hint');
    assert.equal(hint.textContent, '');
    // One voice on the body (08 §4): while the held body's F · LET GO tag is painted, the hover
    // card steps aside instead of printing a second card over the same spot.
    assert.equal(tag.hidden, true, 'the card steps aside for the held body aim tag');
    cue.style.display = 'none';
    tick(1);
    assert.equal(tag.hidden, false, 'the card returns when the held cue is hidden');
    assert.ok(tag.children[0].textContent, 'the object name is back');
    assert.match(hint.textContent, /F · LET GO/i, 'the hover hint fills in when the held cue is hidden');
    cue.style.display = 'block';
    state.player.tether.targetId = hostile.id;
    tick(1);
    assert.equal(tag.hidden, false);
    assert.match(hint.textContent, /Mine Beam/i, 'the free rock keeps its own work tool');
    assert.doesNotMatch(hint.textContent, /LET GO/i);
  });
});

test('in a fight the ball on your Rope says F · LET GO only until you have let one go', () => {
  for (const letGo of [0, 1]) {
    const profile = JSON.stringify({ ...emptyCrucibleProfile(), toolsSeen: { letGo } });
    useCrucibleMetaStorage({ getItem: () => profile, setItem() {}, removeItem() {} });
    try {
      withWorldObjectHarness(({ state, win, canvas, tick, pointOn, rock, hudEl }) => {
        state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
        state.player.tether = { active: true, targetId: rock.id, phase: 'taut' };
        const pt = pointOn(rock);
        win.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
        canvas.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
        tick(1);
        assert.equal(hudEl.children[0].hidden, letGo === 1);
        assert.equal(state.render.worldObjectHover.subject, null, 'and it is never tinted');
      });
    } finally { useCrucibleMetaStorage(null); }
  }
});

test('the charging gate keeps its hover target but the preview clears the aperture', () => {
  withWorldObjectHarness(({ state, win, canvas, tick, pointOn, rock, hudEl }) => {
    rock.type = 'station';
    rock.data = { isGate: true, gateTo: 'ceres', name: 'Ceres' };
    const pt = pointOn(rock);
    win.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    canvas.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    tick(1);
    const tag = hudEl.children[0];
    assert.equal(tag.hidden, false);
    state.jump = { via: 'gate', targetSectorId: 'ceres', state: 'CHARGING' };
    tick(1);
    assert.equal(tag.hidden, true);
    state.world.currentSectorId = 'helios';
    rock.data.homeSectorId = 'tethys';
    tick(1);
    assert.equal(tag.hidden, false, 'a different ring to Ceres still owns its hover card');
    rock.data.homeSectorId = 'helios';
    tick(1);
    assert.equal(tag.hidden, true);
    state.jump.state = 'IDLE';
    tick(1);
    assert.equal(tag.hidden, false);
  });
});

test('a depleted rock keeps its mining status when the rope holds a different body', () => {
  withWorldObjectHarness(({ state, win, canvas, tick, pointOn, rock, hostile, hudEl }) => {
    rock.data.respawnAt = state.simTime + 999;
    const pt = pointOn(rock);
    win.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    canvas.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    tick(1);
    const tagEl = hudEl.children[0];
    assert.ok(tagEl, 'hover tag is mounted');
    const hintEl = tagEl.children.find((c) => c.className === 'sf-woi__hint');
    assert.ok(hintEl, 'hint row exists');
    assert.match(hintEl.textContent, /depleted/i);
    state.player.tether = { active: true, targetId: hostile.id, phase: 'taut' };
    tick(1);
    assert.match(hintEl.textContent, /depleted/i);
    assert.doesNotMatch(hintEl.textContent, /LET GO/i);
    state.player.tether.targetId = rock.id;
    tick(1);
    assert.match(hintEl.textContent, /F · LET GO/i);
  });
});

test('the marked recovery rock names the next tool and current wheel key', () => {
  withWorldObjectHarness(({ state, win, canvas, tick, pointOn, rock, hudEl }) => {
    rock.occupantGeneration = 11;
    state.nav.waypoint = { kind: 'local', label: '47-A sample', pos: { ...rock.pos } };
    state.onboarding = {
      active: true, finished: false, beatDoneAt: {}, firedFollowups: {},
      plottedSeam: { markerId: 'onboarding:seam', label: '47-A sample',
        coursePos: { ...state.nav.waypoint.pos },
        presentationEntityId: rock.id, presentationEntityGeneration: rock.occupantGeneration },
    };
    const pt = pointOn(rock);
    win.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    canvas.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    tick();
    const tag = hudEl.children[0];
    const hint = tag.children.find((child) => child.className === 'sf-woi__hint');
    assert.equal(tag.children[0].textContent, '47-A sample');
    // R17: Scan and Mine are real bound keys now — the hint names the direct key, not the wheel.
    assert.equal(hint.textContent, 'F · ROPE · C · Scan');

    state.onboarding.firedFollowups['seam:scan:hit'] = true;
    state.settings.controls.bindings = { contextWheel: ['KeyG'] };
    tick();
    assert.equal(hint.textContent, 'F · ROPE · Hold G → Mine Beam');

    rock.occupantGeneration += 1;
    tick();
    assert.notEqual(tag.children[0].textContent, '47-A sample');
  });
});

test('the pointer card keeps the current rope verb in Swarm', () => {
  withWorldObjectHarness(({ state, win, doc, canvas, tick, pointOn, rock, hudEl }) => {
    state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
    rock.occupantGeneration = 41;
    state.masslineAcquisition = {
      selected: { status: 'ready', targetId: rock.id, occupantGeneration: rock.occupantGeneration },
      validUntil: state.simTime + 1,
    };
    document.body.dataset = {};
    document.documentElement = { dataset: {} };
    document.documentElement.dataset.sfMobileFlight = '0';
    const bracket = {
      style: { display: 'block' }, textContent: 'RMB / F · ROPE', dataset: { targetId: String(rock.id) },
      classList: { contains: () => true }, hasAttribute: () => true, isConnected: true, getAttribute: () => null,
    };
    doc.querySelector = () => bracket;
    const pt = pointOn(rock);
    win.dispatch('mousemove', { clientX: pt.x, clientY: pt.y });
    canvas.dispatch('mousemove', { target: canvas, clientX: pt.x, clientY: pt.y });
    tick();
    const tag = hudEl.children[0];
    const hint = tag.children.find((child) => child.className === 'sf-woi__hint');
    assert.equal(hint.textContent, 'F · ROPE', 'the new card owns the verb even before the old label clears');
  });
});

test('a rope acquired mid-hold stays latched until the next F press', () => {
  withWorldObjectHarness(({ state, tick, clickDownAt, clickUp, lineDown, lineUp, pointOn, station, hostile }) => {
    const pt = pointOn(station);
    clickDownAt(pt.x, pt.y);
    lineDown();
    expectRopeTick(state, tick, 'latch');
    expectRopeTick(state, tick);
    state.player.tether = { active: true, targetId: hostile.id, phase: 'taut' };
    for (let i = 0; i < 5; i++) expectRopeTick(state, tick);
    lineUp();
    clickUp();
    expectRopeTick(state, tick);

    clickDownAt(pt.x, pt.y);
    lineDown();
    expectRopeTick(state, tick, 'cut');
    lineUp();
    clickUp();
    expectRopeTick(state, tick);
  });
});

function rectCounter(canvas) {
  const raw = canvas.getBoundingClientRect;
  const counter = { reads: 0 };
  canvas.getBoundingClientRect = () => { counter.reads += 1; return raw(); };
  return counter;
}

test('observed canvas bounds are measured once per layout change, not once per pick', () => {
  withWorldObjectHarness(({ state, canvas, woi, pointOn, rock, ro }) => {
    assert.equal(ro.installed, true, 'precondition: the observer path is live');
    const counter = rectCounter(canvas);
    const pt = pointOn(rock);
    state.input.pointerScreen = { x: pt.x, y: pt.y, active: true };
    canvas.dispatch('mousemove', { target: canvas, clientX: pt.x, clientY: pt.y });
    woi.tick(1 / 60);
    assert.equal(counter.reads, 1, 'the first observed pick measures the canvas exactly once');
    assert.equal(woi.diagnostics().hoverId, rock.id);
    counter.reads = 0;
    for (let i = 0; i < 10; i += 1) woi.tick(1 / 60);
    assert.equal(counter.reads, 0, 'an unchanged layout reuses the measured record');
    assert.equal(woi.diagnostics().hoverId, rock.id, 'the cached record still hovers the rock');
  });
});

test('cached bounds never freeze the raycast — a moved world target still updates hover', () => {
  withWorldObjectHarness(({ state, canvas, woi, pointOn, rock, hostile }) => {
    const pt = pointOn(rock);
    state.input.pointerScreen = { x: pt.x, y: pt.y, active: true };
    canvas.dispatch('mousemove', { target: canvas, clientX: pt.x, clientY: pt.y });
    woi.tick(1 / 60);
    assert.equal(woi.diagnostics().hoverId, rock.id);

    const over = pointOn(hostile);
    state.input.pointerScreen.x = Math.min(VP.width - 1, over.x);
    state.input.pointerScreen.y = over.y;
    woi.tick(1 / 60);
    assert.equal(woi.diagnostics().hoverId, hostile.id,
      'a moving cursor still raycasts fresh hits under cached bounds');

    rock.pos.x = 200;
    rock.pos.z = 200;
    const root = state.render.meshes.get(rock.id);
    root.position.set(200, 0, 200);
    state.render.scene.updateMatrixWorld(true);
    state.input.pointerScreen.x = pt.x;
    state.input.pointerScreen.y = pt.y;
    woi.tick(1 / 60);
    assert.notEqual(woi.diagnostics().hoverId, rock.id,
      'a moved body leaves the previously-hovered point');
  });
});

test('the next picture drops a stale rock when another body or empty sky moves under the cursor', () => {
  withWorldObjectHarness(({ state, canvas, woi, pointOn, rock, hostile }) => {
    const pt = pointOn(rock);
    canvas.dispatch('mousemove', { target: canvas, clientX: pt.x, clientY: pt.y });
    woi.tick();
    assert.equal(woi.diagnostics().hoverId, rock.id);
    state.render.meshes.get(rock.id).position.set(200, 0, 200);
    state.render.meshes.get(hostile.id).position.set(0, 0, 0);
    state.render.scene.updateMatrixWorld(true);
    woi.tick();
    assert.equal(woi.diagnostics().hoverId, hostile.id, 'the drawn pose wins over stale sim positions');
    state.render.meshes.get(hostile.id).visible = false;
    woi.tick();
    assert.equal(woi.diagnostics().hoverId, null, 'no hover grace on an absent draw');
  });
});

test('a resize observer delivery re-measures new canvas bounds', () => {
  withWorldObjectHarness(({ state, canvas, woi, pointOn, rock, ro }) => {
    state.input.pointerScreen = { x: 500, y: 400, active: true };
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    woi.tick(1 / 60);
    assert.equal(woi.diagnostics().hoverId, rock.id, 'precondition: the center hits the rock');

    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 400 });
    state.input.pointerScreen.x = 250;
    state.input.pointerScreen.y = 200;
    woi.tick(1 / 60);
    assert.notEqual(woi.diagnostics().hoverId, rock.id,
      'without invalidation the stale 1000x800 record misses the new center');

    ro.fire();
    woi.tick(1 / 60);
    assert.equal(woi.diagnostics().hoverId, rock.id,
      'the observer callback re-measures and the 500x400 center selects');
  });
});

test('a captured document scroll re-measures moved canvas offsets', () => {
  withWorldObjectHarness(({ state, canvas, doc, woi, pointOn, rock }) => {
    state.input.pointerScreen = { x: 500, y: 400, active: true };
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    woi.tick(1 / 60);
    assert.equal(woi.diagnostics().hoverId, rock.id);

    canvas.getBoundingClientRect = () => ({ left: 100, top: 50, width: 1000, height: 800 });
    state.input.pointerScreen.x = 600;
    state.input.pointerScreen.y = 450;
    woi.tick(1 / 60);
    assert.notEqual(woi.diagnostics().hoverId, rock.id,
      'the stale zero offset misses the shifted client point');

    doc.dispatch('scroll');
    woi.tick(1 / 60);
    assert.equal(woi.diagnostics().hoverId, rock.id,
      'scroll invalidates and the refreshed (100,50) offset centers the rock');
  });
});

test('a window resize invalidates the cached record', () => {
  withWorldObjectHarness(({ state, win, canvas, woi, pointOn, rock }) => {
    state.input.pointerScreen = { x: 500, y: 400, active: true };
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    woi.tick(1 / 60);
    assert.equal(woi.diagnostics().hoverId, rock.id);

    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 400 });
    state.input.pointerScreen.x = 250;
    state.input.pointerScreen.y = 200;
    woi.tick(1 / 60);
    assert.notEqual(woi.diagnostics().hoverId, rock.id, 'precondition: the stale record misses');

    win.dispatch('resize');
    woi.tick(1 / 60);
    assert.equal(woi.diagnostics().hoverId, rock.id,
      'window resize re-measures and the new center selects');
  });
});

test('a host without a working ResizeObserver re-measures every pick and follows changes', () => {
  for (const mode of ['off', 'throwing']) {
    withWorldObjectHarness(({ state, canvas, woi, pointOn, rock, ro }) => {
      assert.equal(ro.installed, false, `${mode}: no observation is active`);
      const counter = rectCounter(canvas);
      const pt = pointOn(rock);
      state.input.pointerScreen = { x: pt.x, y: pt.y, active: true };
      canvas.dispatch('mousemove', { target: canvas, clientX: pt.x, clientY: pt.y });
      woi.tick(1 / 60);
      woi.tick(1 / 60);
      assert.equal(counter.reads, 2, `${mode}: every pick re-measures without an observer`);
      assert.equal(woi.diagnostics().hoverId, rock.id);

      canvas.getBoundingClientRect = () => {
        counter.reads += 1;
        return { left: 0, top: 0, width: 500, height: 400 };
      };
      state.input.pointerScreen.x = 250;
      state.input.pointerScreen.y = 200;
      woi.tick(1 / 60);
      assert.equal(counter.reads, 3, `${mode}: the changed rect is read on the next pick`);
      assert.equal(woi.diagnostics().hoverId, rock.id,
        `${mode}: unobserved picks always follow the real bounds`);
    }, { resizeObserver: mode });
  }
});

test('destroy disconnects the observer once and drops the invalidation listeners', () => {
  withWorldObjectHarness(({ state, win, doc, canvas, woi, ro, pointOn, rock }) => {
    const counter = rectCounter(canvas);
    state.input.pointerScreen = { x: 500, y: 400, active: true };
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    woi.tick(1 / 60);
    const resizeBefore = win.listenerCount('resize');
    const scrollBefore = doc.listenerCount('scroll');
    assert.ok(resizeBefore >= 1, 'the resize listener is installed');
    assert.ok(scrollBefore >= 1, 'the captured scroll listener is installed');
    assert.ok(counter.reads >= 1, 'a pick measured the canvas');

    woi.destroy();
    assert.equal(ro.disconnects, 1, 'the observer is disconnected exactly once');
    assert.equal(win.listenerCount('resize'), resizeBefore - 1,
      'the resize listener leaves with destroy (the input host keeps its own)');
    assert.equal(doc.listenerCount('scroll'), scrollBefore - 1,
      'the scroll listener leaves with destroy');

    counter.reads = 0;
    ro.fire();
    woi.tick(1 / 60);
    woi.destroy();
    assert.equal(counter.reads, 0, 'a stale observer delivery after destroy is inert');
    assert.equal(ro.disconnects, 1, 'a second destroy cannot double-disconnect');
  });
});

test('overlapping bodies use frontmost drawn depth and range follows the drawn pose', () => {
  withWorldObjectHarness(({ state, canvas, woi, rock, hostile, hudEl }) => {
    const render = state.render;
    render.worldSubmittedFrames = 1;
    rock.pos.x = 3700;
    const front = render.meshes.get(hostile.id);
    front.position.set(0, 15, 0);
    render.scene.updateMatrixWorld(true);
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    woi.presentLinePointer();
    assert.equal(woi.diagnostics().hoverId, hostile.id);
    front.visible = false;
    render.worldSubmittedFrames++;
    woi.presentLinePointer();
    assert.equal(woi.diagnostics().hoverId, rock.id);
    assert.match(hudEl.children[0].children[1].textContent, /40 m/);
    assert.equal(render.linePointerAcquisition.aim.pickId, rock.id);
    assert.equal(render.linePointerAcquisition.selected, null, 'the physical rock is still 3700 m away');
    const hint = hudEl.children[0].children.find(child => child.className === 'sf-woi__hint');
    assert.doesNotMatch(hint.textContent, /Out of reach|F · ROPE/);
  });
});

test('the card and input reuse a miss across submissions until the pixel or camera changes', () => {
  withWorldObjectHarness(({ state, canvas, woi }) => {
    state.render.worldSubmittedFrames = 1;
    canvas.dispatch('mousemove', { target: canvas, clientX: 20, clientY: 20 });
    woi.presentLinePointer();
    assert.equal(woi.diagnostics().hoverId, null);
    assert.equal(woi.pointerPick(20, 20).pickId, null);
    assert.equal(woi.diagnostics().picks, 1);
    state.render.worldSubmittedFrames++;
    woi.presentLinePointer();
    assert.equal(woi.diagnostics().picks, 1, 'presenting the same picture does not repeat the mesh walk');
    const { camera } = state.render;
    for (let i = 1; i <= 4; ++i) {
      camera.position.x = i * 0.1;
      camera.updateMatrixWorld(true);
      state.render.worldSubmittedFrames++;
      woi.presentLinePointer();
      assert.equal(woi.diagnostics().picks, i < 4 ? 1 : 2, 'small pans accumulate from the last ray');
    }
    camera.zoom = 1.1;
    camera.updateProjectionMatrix();
    state.render.worldSubmittedFrames++;
    woi.presentLinePointer();
    assert.equal(woi.diagnostics().picks, 3, 'a projection change also moves the ray');
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    woi.presentLinePointer();
    assert.equal(woi.diagnostics().picks, 4, 'a new pixel picks immediately, even within a submission');
    assert.equal(woi.pointerPick(500, 400).pickId, woi.diagnostics().hoverId);
  });
});

test('canvas pointermove and the worker mousemove share a ray for one CSS pixel', () => {
  withWorldObjectHarness(({ state, woi, canvas }) => {
    state.render.worldSubmittedFrames = 1;
    canvas.dispatch('pointermove', { target: canvas, clientX: 500.85, clientY: 400.25 });
    const receipt = woi.presentLinePointer();
    assert.ok(receipt.aim.pickId != null);
    assert.equal(woi.pointerPick(500, 400).pickId, receipt.aim.pickId);
    state.render.worldSubmittedFrames++;
    woi.presentLinePointer();
    assert.equal(woi.diagnostics().picks, 1);
    woi.pointerPick(501, 400);
    assert.equal(woi.diagnostics().picks, 2, 'the adjacent pixel still picks immediately');
  }, { pointerEvents: true });
});

test('a ray inside the body skips the fit but still picks a moving extension beyond it', () => {
  withWorldObjectHarness(({ state, woi, rock }) => {
    const { meshes, scene, camera } = state.render;
    const root = meshes.get(rock.id);
    assert.ok(installVisualBounds(root, true));
    let fits = 0, boltReads = 0;
    Object.defineProperty(rock.data, 'visualRadius', { get() { fits++; return 0; } });
    const bolt = { id: 90, type: 'projectile', alive: true, get data() { boltReads++; return {}; } };
    state.entities.set(bolt.id, bolt);
    meshes.set(bolt.id, bodyRootAt(0, 0, 20));
    scene.add(meshes.get(bolt.id));
    state.render.worldSubmittedFrames = 1;
    assert.equal(woi.pointerPick(500, 400).pickId, rock.id);
    assert.equal(fits, 0, 'the centred ray only needs live surfaces');
    assert.equal(boltReads, 0, 'projectiles never need selection flags');
    root.children[0].position.x = 32;
    scene.updateMatrixWorld(true);
    state.render.worldSubmittedFrames++;
    const pt = screenPosFor(32, 0, camera);
    assert.equal(woi.pointerPick(pt.x, pt.y).pickId, rock.id);
    assert.ok(fits > 0, 'outlying surfaces still use the current fit');
    assert.equal(woi.pointerPick(500, 400).pickId, null, 'the inner disc itself is not a hit');
  });
});

test('a raised boom remains selectable outside its small deck footprint in chase', () => {
  withWorldObjectHarness(({ state, woi, hostile, rock }) => {
    const { camera, scene, meshes } = state.render;
    camera.position.set(0, 18, 100);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    meshes.get(hostile.id).visible = false;
    const root = meshes.get(rock.id);
    const arm = root.children[0];
    arm.position.y = 33;
    assert.ok(installVisualBounds(root, true));
    scene.updateMatrixWorld(true);
    const point = arm.getWorldPosition(new THREE.Vector3()).project(camera);
    const x = (point.x + 1) * VP.width / 2, y = (1 - point.y) * VP.height / 2;
    state.render.worldSubmittedFrames = 1;
    assert.ok(y > 0 && y < 180);
    assert.equal(woi.pointerPick(x, y).pickId, rock.id);
    assert.equal(woi.pointerPick(500, 400).pickId, null, 'only the live boom can be hit');
  });
});

test('a stationary chase ray releases a rising load and sees it again on descent', () => {
  withWorldObjectHarness(({ state, woi, hostile, rock }) => {
    const render = state.render, { camera, scene, meshes } = render;
    camera.position.set(0, 18, 100);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    meshes.get(rock.id).visible = false;
    meshes.get(hostile.id).visible = false;
    const load = { id: 98, type: 'payload', alive: true, pos: { x: 0, y: 0, z: 0 }, radius: 3, data: {} };
    state.entities.set(load.id, load);
    const root = bodyRootAt(0, 0, 6);
    meshes.set(load.id, root);
    scene.add(root);
    render.activityFrame = { exactDynamicEntities: [load] };
    render.worldSubmittedFrames = 0;
    const sample = (height) => {
      root.position.y = load.pos.y = height;
      scene.updateMatrixWorld(true);
      render.worldSubmittedFrames++;
      return woi.pointerPick(500, 400).pickId;
    };
    assert.equal(sample(0), load.id);
    assert.equal(sample(0.05), load.id);
    assert.equal(woi.diagnostics().picks, 1, 'subpixel drift retains the hit');
    assert.equal(sample(30), null);
    assert.equal(sample(30), null);
    assert.equal(woi.diagnostics().picks, 2, 'the new miss is retained too');
    assert.equal(sample(0), load.id);
    assert.equal(woi.diagnostics().picks, 3);
  });
});

test('a cached miss at the screen edge checks eligibility only for crossing bodies', () => {
  withWorldObjectHarness(({ state, woi, hostile, rock }) => {
    const render = state.render;
    const move = (entity, x) => {
      entity.pos.x = x;
      render.meshes.get(entity.id).position.x = x;
      render.scene.updateMatrixWorld(true);
    };
    let reads = 0;
    render.activityFrame = { exactDynamicEntities: [
      { ...rock, get data() { reads++; return rock.data; } }, hostile,
    ] };
    move(hostile, 200);
    render.worldSubmittedFrames = 1;
    const sample = () => { render.worldSubmittedFrames++; return woi.pointerPick(990, 400).pickId; };
    assert.equal(sample(), null);
    reads = 0;
    assert.equal(sample(), null);
    assert.equal(reads, 0, 'off-pointer rock did not need its selection flags');
    rock.data.selectable = false;
    move(rock, 57);
    assert.equal(sample(), null);
    assert.ok(reads > 0);
    assert.equal(woi.diagnostics().picks, 1, 'unselectable overlap leaves the same miss valid');
    move(hostile, 57);
    assert.equal(sample(), hostile.id, 'the next eligible crossing still wakes the ray');
  });
});

test('a ship crossing a stationary miss becomes the hover and F target together', () => {
  withWorldObjectHarness(({ state, woi, canvas, hostile, rock }) => {
    const render = state.render;
    render.worldSubmittedFrames = 1;
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    render.meshes.get(rock.id).visible = false;
    assert.equal(woi.presentLinePointer().aim.pickId, null);
    render.meshes.get(hostile.id).position.set(0, 0, 0);
    render.scene.updateMatrixWorld(true);
    render.worldSubmittedFrames++;
    assert.equal(woi.presentLinePointer().aim.pickId, hostile.id);
    assert.equal(woi.diagnostics().hoverId, hostile.id);
  });
});

test('one submitted pointer crosses quiet dressing, salvage, ore and a hostile, then forgets the run', () => {
  withWorldObjectHarness(({ state, win, canvas, hudEl, woi, ctx, rock, hostile, bus, pointOn, lineDown, tick }) => {
    const { render } = state;
    render.worldSubmittedFrames = 0;
    const arch = insertDressingRow(state, {
      id: 81, pos: { x: -34, z: 0 }, radius: 7, collides: true,
      data: { worldDressing: true, placeId: 'ring_segment', name: 'Patched Service Arch' },
    });
    const fragment = {
      id: 82, type: 'wreck', alive: true, occupantGeneration: 5, mass: 20, radius: 4,
      pos: { x: -17, z: 0 }, data: { name: 'Loose Fragment', scanned: true, salvagePool: { iron: 2 } },
    };
    state.entities.set(fragment.id, fragment);
    state.entityList.push(fragment);
    hostile.pos.x = 23;
    hostile.data.name = 'Jackal';
    hostile.data.ai.hostileTeams = [1];
    render.meshes.get(hostile.id).position.x = hostile.pos.x;
    for (const body of [arch, fragment]) {
      const root = bodyRootAt(body.pos.x, 0, body.radius * 2);
      render.meshes.set(body.id, root);
      render.scene.add(root);
    }
    render.scene.updateMatrixWorld(true);
    const registry = ctx.registry.get;
    ctx.registry.get = name => name === 'ui' ? { worldObject: woi } : registry(name);
    const tag = hudEl.children[0];
    const [name, meta] = tag.children;
    const hint = tag.children.find(child => child.className === 'sf-woi__hint');
    function over(body) {
      const pt = pointOn(body);
      const event = { target: canvas, clientX: pt.x, clientY: pt.y };
      win.dispatch('mousemove', event);
      canvas.dispatch('mousemove', event);
      render.worldSubmittedFrames++;
      const receipt = woi.presentLinePointer();
      assert.equal(receipt.aim.pickId, body.id);
      assert.equal(woi.diagnostics().hoverId, body.id);
      if (body !== arch) {
        assert.equal(receipt.selected?.targetId, body.id);
        assert.equal(receipt.selected.status, 'ready');
        assert.equal(tag.hidden, false);
        assert.equal(hint.textContent.match(/F · ROPE/g)?.length, 1);
      }
      return receipt;
    }
    assert.equal(over(arch).selected, null);
    assert.equal(woi.diagnostics().presentationAdmission, 'pending');
    assert.equal(woi.hoverCardBounds(), null);
    assert.equal(arch.collides, true);
    over(fragment);
    assert.match(meta.textContent, /Salvage/);
    over(rock);
    assert.match(hint.textContent, /Mine Beam/);
    over(hostile);
    assert.equal(name.textContent, 'Jackal');
    assert.match(meta.textContent, /Hostile/);
    lineDown();
    tick();
    assert.equal(state.input.actions.tetherPreview.aim.pickId, hostile.id);
    assert.equal(state.input.actions.tetherFire, true);
    over(arch);
    assert.equal(tag.hidden, true);
    assert.equal(hint.textContent, '');
    applyWorldObjectSelection(state, arch, 'pointer');
    assert.equal(targetDisplayName(engagedContactReadout(state).subject), arch.data.name);
    over(arch);
    assert.equal(name.textContent, arch.data.name);
    assert.doesNotMatch(meta.textContent, /loading|unavailable/i);
    assert.equal(hint.textContent, '');
    bus.emit('game:new');
    assert.equal(woi.presentLinePointer(), null);
    assert.equal(woi.diagnostics().hoverId, null);
    assert.equal(state.player.targetId, null);
    assert.equal(tag.hidden, true);
    assert.equal(name.textContent, '');
  });
});

test('rebound presentation ownership drops the card and highlight before the next draw', () => {
  withWorldObjectHarness(({ state, woi, canvas, rock, hudEl }) => {
    const { render } = state;
    const root = render.meshes.get(rock.id);
    rock.occupantGeneration = root.userData.presentationOccupantGeneration = 9;
    render.worldSubmittedFrames = 1;
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    assert.equal(woi.presentLinePointer().aim.pickId, rock.id);
    assert.equal(render.worldObjectHover.subject, root);
    assert.equal(hudEl.children[0].hidden, false);
    root.userData.presentationOccupantGeneration++;
    woi.tick();
    assert.equal(render.linePointerAcquisition, null);
    assert.equal(render.worldObjectHover.subject, null);
    assert.equal(woi.hoverCardBounds(), null);
    assert.equal(woi.presentLinePointer().aim.pickId, null);
    rock.occupantGeneration++;
    rock.data.name = 'New ore';
    render.worldSubmittedFrames++;
    canvas.dispatch('mousemove', { target: canvas, clientX: 501, clientY: 400 });
    assert.equal(woi.presentLinePointer().aim.pickGeneration, 10);
    assert.equal(hudEl.children[0].children[0].textContent, 'New ore');
  });
});

test('a retained hover still updates the range and follows the current occupant', () => {
  withWorldObjectHarness(({ state, woi, canvas, rock }) => {
    const render = state.render;
    render.worldSubmittedFrames = 1;
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    assert.equal(woi.presentLinePointer().aim.pickDistance, 40);
    state.entities.get(state.playerId).pos.z = -60;
    render.worldSubmittedFrames++;
    assert.equal(woi.presentLinePointer().aim.pickDistance, 60);
    assert.equal(woi.diagnostics().picks, 1);
    rock.occupantGeneration = 42;
    render.worldSubmittedFrames++;
    assert.equal(woi.presentLinePointer().aim.pickGeneration, 42);
    assert.equal(woi.diagnostics().picks, 2);
  });
});

test('a moving pilot updates the displayed range without rewriting settled hover text or flags', () => {
  withWorldObjectHarness(({ state, woi, canvas, player, rock, hudEl }) => {
    const render = state.render;
    render.worldSubmittedFrames = 1;
    canvas.dispatch('mousemove', { target: canvas, clientX: 500, clientY: 400 });
    assert.equal(woi.presentLinePointer().aim.pickDistance, 40);
    const tag = hudEl.children[0];
    const [name, meta] = tag.children;
    const hint = tag.children.find(child => child.className === 'sf-woi__hint');
    const writes = [];
    for (const el of [name, meta, hint]) {
      let text = el.textContent;
      Object.defineProperty(el, 'textContent', {
        get() { return text; }, set(value) { writes.push(el.className); text = value; },
      });
    }
    tag.dataset = new Proxy(tag.dataset, {
      set(data, key, value) { writes.push(key); data[key] = value; return true; },
    });
    player.pos.z = -60;
    render.worldSubmittedFrames++;
    assert.equal(woi.presentLinePointer().aim.pickDistance, 60);
    assert.match(meta.textContent, /60 m/);
    assert.deepEqual(writes, [meta.className]);
    assert.equal(render.linePointerAcquisition.selected.targetId, rock.id);

    state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
    render.worldSubmittedFrames++;
    woi.presentLinePointer();
    assert.equal(meta.textContent, '');
    writes.length = 0;
    player.pos.z = -70;
    render.worldSubmittedFrames++;
    assert.equal(woi.presentLinePointer().aim.pickDistance, 70);
    assert.deepEqual(writes, [], 'the hidden Swarm range still feeds the pick without a DOM mutation');
  });
});
