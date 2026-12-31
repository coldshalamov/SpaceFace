import { HudDocument } from './helpers/hud-fake-dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createHud,
  objectiveTravelReadout,
} from '../src/ui/hud.js';
import { resolveObjectiveEdgePlacement } from '../src/ui/hudEdgeMarkerPlacement.js';
import { createBus } from '../src/core/eventBus.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';

// Pin for the off-screen objective arrow (D135 seam). The edge cue must agree with the radar's
// fixed north-up convention: world +Z is screen UP and world +X is screen LEFT, the chase camera
// never yaws, and a goal behind the player must guide toward its true world bearing instead of the
// perspective-mirrored one.


// Mounts the real flight HUD at 1920x1080 with the player at the world origin. `worldToScreen`
// stands in for the chase camera; the edge-math path (resolveObjectiveEdgePlacement) never reads
// it, so an off-screen stub only has to report onScreen:false honestly.
function mountArrowFixture({ worldToScreen, viewport = [1920, 1080] } = {}) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevPerf = globalThis.performance;
  const prevGetComputedStyle = globalThis.getComputedStyle;

  const doc = new HudDocument({ layout: 'plates' });
  const hudRoot = doc.createElement('div');
  hudRoot.id = 'hud';
  doc.body.appendChild(hudRoot);
  const toastsLane = doc.createElement('div');
  toastsLane.id = 'toasts';
  doc.body.appendChild(toastsLane);

  globalThis.document = doc;
  globalThis.window = {
    innerWidth: viewport[0],
    innerHeight: viewport[1],
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  // The obstacle snapshot has a 100 ms floor (2c50e11639); a fixture clock that never advances
  // would pin every publish after the first, so `advance()` moves it on demand.
  let clockMs = 1000;
  globalThis.performance = { now: () => clockMs };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none' ? 'none' : (element?.style?.display || 'block'),
    visibility: element?.style?.visibility || 'visible',
    opacity: element?.style?.opacity || '1',
    getPropertyValue: () => '',
  });

  const player = {
    id: 'player',
    type: 'ship',
    team: 1,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    angle: 0,
    angVel: 0,
    hull: 100,
    hullMax: 100,
    shield: 60,
    shieldMax: 60,
    cap: 100,
    capMax: 100,
    data: { defId: 'hitch', weapons: [], combat: { lockProgress: 0, lockTarget: null } },
  };

  const state = {
    mode: 'flight',
    playerId: 'player',
    simTime: 0,
    tick: 0,
    entities: new Map([[player.id, player]]),
    entityList: [player],
    player: {
      targetId: null,
      credits: 0,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900,
      heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      accessibility: { colorblindMode: 'none', reducedMotion: true, reducedFlash: true },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: {}, pointerScreen: { active: true, x: 960, y: 540 } },
    missions: { active: [] },
    story: { beatIndex: -1 },
    nav: {},
    world: { currentSectorId: 'helios', scanPings: {} },
    fuel: { current: 100, max: 100 },
  };

  const helpers = {
    worldToScreen: worldToScreen || ((point, out) => {
      const o = out || {};
      o.x = 960 + (point?.x || 0);
      o.y = 540 + (point?.z || 0);
      o.onScreen = true;
      return o;
    }),
  };

  const bus = createBus();
  const hud = createHud({ bus, state, helpers });

  return {
    doc,
    player,
    state,
    hud,
    bus,
    toastsLane,
    arrow: () => hudRoot.querySelector('.sf-objarrow'),
    step(dt = 1 / 60) {
      clockMs += dt * 1000;
      state.simTime += dt;
      state.tick += 1;
      hud.frame(dt);
    },
    // Content invalidations now only mark the lane dirty (5e64b404ed) and obstacle snapshots
    // respect a 100 ms floor (2c50e11639); a caller that wants the new geometry in this turn
    // advances the fixture clock past the floor and asks the HUD to place.
    place(ms = 250) {
      clockMs += ms;
      hud.flushReceiptLane();
    },
    restore() {
      if (typeof hud.destroy === 'function') hud.destroy();
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.performance = prevPerf;
      globalThis.getComputedStyle = prevGetComputedStyle;
    },
  };
}

for (const [viewport, originX, originY, phone] of [
  [[960, 540], 499, 248, false],
  [[390, 844], 149, 424, true],
]) test(`a Swarm incoming warning clears the visible crate label at ${viewport.join('×')}`, () => {
  const fx = mountArrowFixture({
    viewport,
    worldToScreen: (point, out = {}) => Object.assign(out, {
      x: originX + point.x, y: originY + 12 * point.z, onScreen: true,
    }),
  });
  try {
    fx.doc.defaultView = globalThis.window;
    if (phone) fx.doc.documentElement.setAttribute('data-sf-mobile-flight', '1');
    const createElement = fx.doc.createElement.bind(fx.doc);
    fx.doc.createElement = (tag) => {
      const el = createElement(tag);
      Object.defineProperties(el, {
        offsetWidth: { get: () => el.classList.contains('sf-fp') ? 248 : 1 },
        offsetHeight: { get: () => el.classList.contains('sf-fp') ? 54 : 0 },
      });
      return el;
    };
    const crate = { id: 'crate', type: 'asteroid', alive: true, pos: { x: 30, z: 0 },
      data: { swarmFloorPad: { kind: 'crate', label: 'THE CRATE · 950', fitPreview: 'Fits a random compatible gun' } } };
    const incoming = { id: 'incoming', type: 'projectile', alive: true, pos: { x: 40, z: 1 } };
    fx.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
    // 00ea9e25d49 invalidates the pad cache on membership changes. Publish both live views.
    fx.state.entities.set(incoming.id, incoming);
    fx.state.entityList.push(incoming);
    fx.bus.emit('ai:telegraph', { phase: 'incoming_mass', entityId: incoming.id, targetId: fx.player.id });
    fx.step(1 / 30);
    const tell = fx.doc.querySelector('.sf-tell--INCOMING');
    const center = () => {
      const parts = tell.style.transform.match(/translate(?:3d)?\((-?[.\d]+)px,\s*(-?[.\d]+)px/);
      assert.ok(parts, 'the live chip receives a screen placement');
      return parts.slice(1).map(Number);
    };
    assert.equal(tell.hidden, false);
    assert.equal(tell.textContent.trim(), 'Send it back', 'incoming mass teaches the Rope counter');
    assert.equal(tell.classList.contains('is-on'), true);
    assert.equal(tell.classList.contains('is-edge'), !phone,
      'a desktop tell is pinned to the viewport edge; a phone tell rides the body seat');
    // On a phone the 76px wrapped chip clears the pilot's 24px safety radius by 8px.
    // Its centre stays aligned with the incoming body.
    assert.deepEqual(center(), phone ? [originX + incoming.pos.x, originY - 24 - 8 - 76 / 2] : [772, 96],
      'the chip clears the pilot and takes its normal seat while there is no crate');

    fx.state.entities.set(crate.id, crate);
    fx.state.entityList.push(crate);
    fx.step(1 / 30);
    const [pad] = fx.hud.getFloorPadLabelRects();
    assert.ok(pad, 'the visible priced crate publishes its actual label bounds');
    const clearOfPad = () => {
      const [x, y] = center();
      const compact = tell.classList.contains('is-compact');
      const halfWidth = compact ? 42 : 120;
      const halfHeight = compact ? 12 : 15;
      return x + halfWidth <= pad.x || x - halfWidth >= pad.x + pad.w
        || y + halfHeight <= pad.y || y - halfHeight >= pad.y + pad.h;
    };
    assert.ok(clearOfPad(), 'the active warning clears the crate on the same update that shows it');
    const seated = center();
    const crateSeat = { ...pad };
    fx.step(1 / 30);
    assert.deepEqual(center(), seated, 'the warning holds its settled position');
    assert.deepEqual(fx.hud.getFloorPadLabelRects(), [crateSeat], 'the crate does not move in response to the warning');

    crate.pos.z = (seated[1] + 26 - originY) / 12;
    fx.step(1 / 30);
    assert.notDeepEqual(pad, crateSeat, 'the visible crate follows its moved body');
    assert.ok(clearOfPad(), 'the moving crate is reserved on the frame that updates its seat');
  } finally {
    fx.restore();
  }
});

function readAngleRad(arrow) {
  const transform = arrow.querySelector('.sf-objarrow__glyph')?.style.transform || '';
  const rotation = /rotate\(([^)]+)rad\)/.exec(transform);
  return rotation ? Number(rotation[1]) : null;
}

function edgePresentation(arrow) {
  return {
    display: arrow.style.display,
    onScreenClass: arrow.classList.contains('sf-objarrow--onscreen'),
    edgeClass: arrow.classList.contains('sf-objarrow--edge'),
    edge: arrow.dataset.edge || null,
    transform: arrow.style.transform,
    angleRad: readAngleRad(arrow),
    label: arrow.querySelector('.sf-objarrow__label').textContent,
    aria: arrow.getAttribute('aria-label'),
  };
}

test('flight text obstacles omit deferred captions and include visible captions', () => {
  const fx = mountArrowFixture();
  const deferred = fx.doc.createElement('div');
  deferred.style.opacity = '0';
  deferred.getBoundingClientRect = () => ({ left: 40, top: 90, right: 240, bottom: 120, width: 200, height: 30 });
  fx.doc.body.appendChild(deferred);
  try {
    assert.equal(fx.hud.registerExternalFlightCaption(deferred), true);
    fx.place();
    assert.equal(fx.hud.getFlightTextObstacles().some((row) => row.owner === 'flight-caption'), false,
      'a no-room deferred discovery does not claim world-label space while transparent');

    let rectReads = 0;
    const visibleCaption = fx.doc.createElement('div');
    visibleCaption.getBoundingClientRect = () => {
      rectReads += 1;
      return { left: 240, top: 90, right: 440, bottom: 120, width: 200, height: 30 };
    };
    fx.doc.body.appendChild(visibleCaption);
    assert.equal(fx.hud.registerExternalFlightCaption(visibleCaption), true);
    fx.place();
    const visible = fx.hud.getFlightTextObstacles().find((row) => row.owner === 'flight-caption');
    assert.deepEqual(visible && [visible.left, visible.top, visible.right, visible.bottom], [240, 90, 440, 120],
      'a live caption reserves its actual box');
    const readsAfterRefresh = rectReads;
    fx.hud.getFlightTextObstacles();
    assert.equal(rectReads, readsAfterRefresh, 'reading the published snapshot does not touch the DOM');

    visibleCaption.hidden = true;
    fx.hud.refreshExternalFlightCaption(visibleCaption);
    fx.place();
    assert.equal(fx.hud.getFlightTextObstacles().some((row) => row.owner === 'flight-caption'), false,
      'a hidden caption is omitted on the next cached refresh');
  } finally {
    fx.restore();
  }
});

test('the decision deck beside the HUD reserves the complete response stack for edge markers', () => {
  const fx = mountArrowFixture();
  const deck = fx.doc.createElement('div');
  deck.id = 'sf-prompt-deck';
  deck.getBoundingClientRect = () => ({
    left: 1490, top: 26, right: 1900, bottom: 412, width: 410, height: 386,
  });
  fx.doc.body.appendChild(deck);
  try {
    fx.bus.emit('hud:receiptGeometryChanged');
    fx.place();
    const decision = fx.hud.getFlightTextObstacles().find(row => row.owner === 'decision');
    assert.equal(decision?.bottom, 412);
    deck.hidden = true;
    fx.bus.emit('hud:receiptGeometryChanged');
    fx.place();
    assert.ok(!fx.hud.getFlightTextObstacles().some(row => row.owner === 'decision'));
  } finally {
    fx.restore();
  }
});

test('active entering receipt reserves its measured box while transparent', () => {
  const fx = mountArrowFixture();
  const receipt = fx.doc.createElement('div');
  receipt.className = 'sf-toast sf-toast--info';
  receipt.style.opacity = '0';
  receipt.getBoundingClientRect = () => ({
    left: 40, top: 90, right: 240, bottom: 130, width: 200, height: 40,
  });
  fx.toastsLane.appendChild(receipt);
  // This fixture's small selector shim does not parse :not(), so model the production active-card
  // queries explicitly while keeping createHud and its toast listener real.
  fx.toastsLane.querySelector = (selector) => selector.includes('.sf-toast')
    && !receipt.classList.contains('sf-toast--out') ? receipt : null;
  fx.toastsLane.querySelectorAll = (selector) => selector.includes('.sf-toast')
    && !receipt.classList.contains('sf-toast--out') ? [receipt] : [];
  try {
    fx.bus.emit('toast', { text: 'New delivery receipt', kind: 'info' });
    // The HUD stopped listening to bare `toast` when receipt placement was coalesced per paint
    // (eadf3e78b1); the lane now hears the real geometry signal toasts.js emits once the card is
    // in the DOM (invalidateReceiptGeometry → hud:receiptGeometryChanged).
    fx.bus.emit('hud:receiptGeometryChanged', {});
    fx.place();
    const active = fx.hud.getFlightTextObstacles().find((row) => row.owner === 'receipt');
    assert.deepEqual(active && [active.left, active.top, active.right, active.bottom], [40, 90, 240, 130],
      'an entering active receipt reserves its actual box before the opacity transition starts');

    receipt.classList.add('sf-toast--out');
    fx.bus.emit('toast', { text: 'Receipt dismissed', kind: 'info' });
    fx.bus.emit('hud:receiptGeometryChanged', {});
    fx.place();
    assert.equal(fx.hud.getFlightTextObstacles().some((row) => row.owner === 'receipt'), false,
      'a retired receipt releases its box');
  } finally {
    fx.restore();
  }
});

test('an entering visible presentation caption reserves its measured box while transparent', () => {
  const fx = mountArrowFixture();
  const prevSetTimeout = globalThis.setTimeout;
  const prevClearTimeout = globalThis.clearTimeout;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.setTimeout = () => 1; // Keep the real caption TTL/fade timers from outliving this DOM fixture.
  globalThis.clearTimeout = () => {};
  // 07b12285d7a moved the fade-in's show class onto the next presented UI frame; the fixture
  // owns the host's rAF and pumps that real clock below, instead of pinning the old synchronous add.
  globalThis.requestAnimationFrame = () => 1;
  const caption = fx.doc.querySelector('.sf-caption');
  caption.style.opacity = '0'; // Models the computed opacity at the first frame of the production fade-in.
  caption.getBoundingClientRect = () => ({
    left: 700, top: 720, right: 1220, bottom: 780, width: 520, height: 60,
  });
  try {
    fx.bus.emit('presentation:caption', { text: 'Impact registered', assertive: false });
    pumpUiFrame();
    fx.place();
    assert.equal(caption.hidden, false);
    assert.equal(caption.classList.contains('show'), true);
    const active = fx.hud.getFlightTextObstacles().find((row) => row.owner === 'caption');
    assert.deepEqual(active && [active.left, active.top, active.right, active.bottom], [700, 720, 1220, 780],
      'a visible entering caption reserves its actual box before the opacity transition starts');
  } finally {
    fx.restore();
    globalThis.setTimeout = prevSetTimeout;
    globalThis.clearTimeout = prevClearTimeout;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('an in-camera objective never arms the edge chevron (the diamond owns the mark)', () => {
  const fx = mountArrowFixture({
    worldToScreen: (_point, out) => {
      const o = out || {};
      o.x = 900;
      o.y = 420;
      o.onScreen = true;
      return o;
    },
  });
  try {
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Ore Silo', pos: { x: 0, z: 600 } };
    fx.step();
    fx.step();
    const arrow = fx.arrow();
    assert.ok(arrow, 'the objective arrow mounts with the HUD');
    const view = edgePresentation(arrow);
    assert.equal(view.display, 'block', 'the mark itself stays mounted in world space');
    assert.equal(view.onScreenClass, true, 'an in-camera objective takes the on-screen diamond state');
    assert.equal(view.edgeClass, false, 'the edge chevron state is off');
    assert.equal(view.angleRad, null, 'the in-camera diamond stays unrotated');
    assert.equal(view.transform, 'translate3d(900px,420px,0)',
      'the mark rides the projected world point, not an edge seat');
    assert.equal(view.edge, 'left', 'the label side is still decided for the on-screen diamond');
  } finally {
    fx.restore();
  }
});

test('a top-edge caption clears the tracker even when the chevron alone would fit', () => {
  const fx = mountArrowFixture({
    viewport: [1280, 720],
    worldToScreen: () => ({ x: 380, y: -999, onScreen: false }),
  });
  try {
    const left = fx.doc.querySelector('.sf-leftcontext');
    left.getBoundingClientRect = () => ({
      left: 30, top: 27, right: 336, bottom: 206, width: 306, height: 179,
    });
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Gate to Helios Prime', pos: { x: 800, z: 1000 } };
    fx.bus.emit('hud:receiptGeometryChanged');
    fx.place();
    fx.step();
    const view = edgePresentation(fx.arrow());
    assert.equal(view.edge, 'top');
    const x = Number(/translate3d\(([\d.]+)px/.exec(view.transform)[1]);
    const captionWidth = Math.min(440, Math.max(80, view.label.length * 8));
    assert.ok(x - 5 > 336 && x + 8 - captionWidth / 2 > 336,
      'the entire caption and glyph are clear of the objective panel');
  } finally {
    fx.restore();
  }
});

test('the Lockjaw bearing clears the two-line asteroid warning and returns when it clears', () => {
  const fx = mountArrowFixture({
    viewport: [1280, 720],
    worldToScreen: () => ({ x: 536, y: -999, onScreen: false }),
  });
  try {
    const host = fx.doc.createElement('div');
    host.id = 'alerts';
    fx.doc.body.appendChild(host);
    const hazard = fx.doc.createElement('div');
    hazard.className = 'sf-alert';
    hazard.textContent = 'DENSE ASTEROID FIELD · HULL ON COLLISION';
    hazard.getBoundingClientRect = () => ({
      left: 411, top: 22, right: 865, bottom: 79, width: 454, height: 57,
    });
    host.appendChild(hazard);
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Lockjaw Quarry', pos: { x: 20, z: 980 } };
    function seat() {
      fx.bus.emit('hud:receiptGeometryChanged');
      fx.place();
      fx.step();
      const view = edgePresentation(fx.arrow());
      assert.equal(view.edge, 'top');
      const x = Number(/translate3d\(([\d.]+)px/.exec(view.transform)[1]);
      const half = Math.min(440, Math.max(80, view.label.length * 8)) / 2;
      return x + 8 - half > 865 || x + 8 + half < 411;
    }
    const clear = seat();
    assert.ok(fx.hud.getFlightTextObstacles().some(row => row.owner === 'alert'));
    assert.ok(clear, 'the whole arrow caption must clear the hazard');
    hazard.hidden = true;
    assert.ok(!seat(), 'the edge becomes available as soon as the warning retires');
  } finally {
    fx.restore();
  }
});

function labelBox(fx, el) {
  const match = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px/.exec(el.style.transform);
  const x = Number(match[1]), y = Number(match[2]), width = Math.max(80, el.querySelector('.sf-objarrow__label').textContent.length * 8);
  if (el.dataset.edge === 'left') return { left: x - 5, right: x + 20 + width, top: y - 5, bottom: y + 21 };
  if (el.dataset.edge === 'right') return { left: x - 4 - width, right: x + 21, top: y - 5, bottom: y + 21 };
  const top = el.dataset.edge === 'top';
  return { left: x + 8 - width / 2, right: x + 8 + width / 2, top: top ? y - 5 : y - 30, bottom: top ? y + 46 : y + 21 };
}

function selectOffscreenRock(fx, pos) {
  const rock = { id: 'rock', type: 'asteroid', name: 'Silicate Asteroid', alive: true, radius: 12, pos, vel: { x: 0, z: 0 }, data: {} };
  fx.state.entities.set(rock.id, rock);
  fx.state.entityList.push(rock);
  fx.state.player.targetId = rock.id;
  fx.state.player.targetKind = 'object';
  return rock;
}

test('a goal and a selected target on the same bearing keep two readable labels', () => {
  for (const [name, at] of [['top right', { x: 1262, y: -300 }], ['right', { x: 2400, y: 300 }],
    ['left', { x: -900, y: 380 }], ['top', { x: 800, y: -900 }], ['bottom', { x: 700, y: 1900 }]]) {
    const fx = mountArrowFixture({ viewport: [1280, 720],
      worldToScreen: (point, out = {}) => Object.assign(out, point?.x || point?.z
        ? { ...at, onScreen: false } : { x: 640, y: 360, onScreen: true }) });
    try {
      selectOffscreenRock(fx, { x: 380, z: 5 });
      fx.state.nav.waypoint = { kind: 'navigation', label: 'Loose rock', pos: { x: 384, z: 9 } };
      for (let i = 0; i < 4; i += 1) fx.step();
      const target = fx.doc.querySelector('.sf-target-edge');
      const goal = fx.arrow();
      assert.equal(target.style.display === 'none', false, `${name}: the target keeps its label`);
      assert.equal(goal.style.display === 'none', false, `${name}: the goal keeps its label`);
      const a = labelBox(fx, target), b = labelBox(fx, goal);
      assert.ok(a.left >= b.right || a.right <= b.left || a.top >= b.bottom || a.bottom <= b.top,
        `${name}: the labels overlap ${JSON.stringify([a, b])}`);
    } finally {
      fx.restore();
    }
  }
});

test('a goal bound to the selected body shares its one label and returns when the target drops', () => {
  const fx = mountArrowFixture({ viewport: [1280, 720],
    worldToScreen: (point, out = {}) => Object.assign(out, point?.x || point?.z
      ? { x: 2400, y: 40, onScreen: false } : { x: 640, y: 360, onScreen: true }) });
  try {
    const rock = selectOffscreenRock(fx, { x: 380, z: 5 });
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Loose rock', pos: { x: 380, z: 5 },
      targetEntityId: rock.id, presentationEntityId: rock.id };
    for (let i = 0; i < 4; i += 1) fx.step();
    assert.notEqual(fx.doc.querySelector('.sf-target-edge').style.display, 'none');
    assert.equal(fx.arrow().style.display, 'none', 'one body wears one label');
    fx.state.player.targetId = null;
    for (let i = 0; i < 4; i += 1) fx.step();
    assert.equal(fx.doc.querySelector('.sf-target-edge').style.display, 'none');
    assert.notEqual(fx.arrow().style.display, 'none', 'the goal label comes back');
  } finally {
    fx.restore();
  }
});

// Feed both bearings through the same north-up view. The HUD uses the
// committed camera projection when one exists, including for offscreen marks.
function northUp(point) {
  const x = 960 - point.x, y = 540 - point.z;
  return { x, y, onScreen: x >= 0 && x < 1920 && y >= 0 && y < 1080 };
}

test('an airborne fix changes edges as its height changes and forgets altitude on a flat fix', () => {
  const fx = mountArrowFixture({
    worldToScreen(point, out = {}) {
      const y = 540 - (point.y || 0) * 20;
      return Object.assign(out, { x: 960 + point.x, y, onScreen: y >= 0 && y < 1080 });
    },
  });
  try {
    const pos = { x: 16, y: 40, z: 250 };
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Surveyor', pos };
    fx.step(); fx.step();
    const first = edgePresentation(fx.arrow());
    assert.equal(first.edge, 'top');
    pos.y = -40;
    fx.step(); fx.step();
    const second = edgePresentation(fx.arrow());
    assert.equal(second.edge, 'bottom');
    assert.equal(second.aria, first.aria, 'the chart range stays planar');
    delete pos.y;
    for (let i = 0; i < 8; ++i) fx.step();
    assert.ok(fx.arrow().classList.contains('sf-objarrow--onscreen'));
  } finally { fx.restore(); }
});

test('an off-screen objective seats the chevron on the true edge with the direction angle and the tracker label', () => {
  // Goal 600 WU north of the player (+Z). Radar and chase view draw +Z as screen UP, so the
  // chevron must sit on the TOP edge pointing up-screen (-pi/2).
  const fx = mountArrowFixture({ worldToScreen: northUp });
  try {
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Ore Silo', pos: { x: 0, z: 600 } };
    fx.step();
    fx.step();
    const travel = objectiveTravelReadout(fx.state, { pos: { x: 0, z: 600 } });
    assert.equal(travel.distanceText, '600 m');
    assert.equal(travel.etaText, 'ETA —');
    const view = edgePresentation(fx.arrow());
    assert.equal(view.edgeClass, true, 'an off-camera objective takes the edge state');
    assert.ok(!fx.arrow().classList.contains('sf-objarrow--compact'), 'an off-screen bearing names its goal');
    assert.equal(view.onScreenClass, false);
    assert.equal(view.edge, 'top', 'a northern goal seats on the top edge');
    assert.equal(view.transform, 'translate3d(960px,34px,0)',
      'the chevron seats centered on the top margin (1920x1080, 34px inset)');
    assert.ok(view.angleRad != null, 'the edge chevron glyph has a rotation');
    assert.ok(Math.abs(view.angleRad - (-Math.PI / 2)) < 1e-9,
      `the angle must name up-screen toward +Z, got ${view.angleRad}`);
    assert.equal(view.label, 'GOAL · ORE SILO', 'the bearing leaves the range on the tracker');
    assert.doesNotMatch(view.label, /ETA|—/, 'an unknown ETA is hidden entirely');
    assert.equal(view.aria, 'Current objective: ORE SILO, 600 m',
      'the accessible name retains the range and hides the unknown ETA');
    assert.equal(fx.arrow().title, 'Ore Silo', 'the hover title names the goal');
  } finally {
    fx.restore();
  }
});

test('D135 north-up: flying SOUTH toward the goal seats the chevron on the LOW edge pointing down-screen', () => {
  // The player heading does not steer the cue (the camera never yaws); the world bearing does.
  // A goal ahead while flying south (-Z) must seat at the bottom edge with a positive (down-screen)
  // angle — never mirrored to the top by heading or projection, which is how D135 broke.
  const fx = mountArrowFixture({ worldToScreen: northUp });
  try {
    fx.player.vel.x = 0;
    fx.player.vel.z = -50;
    fx.state.nav.waypoint = { kind: 'navigation', label: 'South Beacon', pos: { x: 0, z: -800 } };
    fx.step();
    fx.step();
    const travel = objectiveTravelReadout(fx.state, { pos: { x: 0, z: -800 } });
    assert.equal(travel.distanceText, '800 m');
    assert.equal(travel.etaText, 'ETA 16s', 'closing flight reports an honest ETA');
    const view = edgePresentation(fx.arrow());
    assert.equal(view.edge, 'bottom', 'a southern goal seats on the low edge');
    assert.notEqual(view.edge, 'top', 'the seat must never mirror to the high edge');
    assert.equal(view.transform, 'translate3d(960px,1046px,0)',
      'the chevron seats on the bottom margin, below screen center');
    assert.ok(view.angleRad != null && Math.abs(view.angleRad - Math.PI / 2) < 1e-9,
      `the angle must point down-screen (+pi/2), got ${view.angleRad}`);
    assert.equal(view.label, 'GOAL · SOUTH BEACON', 'closing does not duplicate the tracker readings');
    assert.equal(view.aria, 'Current objective: SOUTH BEACON, 800 m, ETA 16s',
      'the accessible name carries the same closing ETA');
  } finally {
    fx.restore();
  }
});

test('extreme bearings stay seated on one edge — a nearly-behind goal takes the side edge, never off the corner', () => {
  const w = 1920;
  const h = 1080;
  const margin = 34;
  const player = { pos: { x: 0, z: 0 } };

  // Every bearing of the full circle: the seat stays inside the margin-inset viewport and touches
  // at least one inset boundary (it is ON an edge), and the named edge agrees with its band.
  for (let i = 0; i < 72; i += 1) {
    const theta = (i / 72) * Math.PI * 2;
    const target = { x: 1000 * Math.cos(theta), z: 1000 * Math.sin(theta) };
    const seat = resolveObjectiveEdgePlacement(w, h, player, target);
    assert.ok(seat, `placement exists at bearing ${i}`);
    const eps = 1e-6;
    assert.ok(seat.x >= margin - eps && seat.x <= w - margin + eps,
      `bearing ${i}: x ${seat.x} stays inside the inset viewport`);
    assert.ok(seat.y >= margin - eps && seat.y <= h - margin + eps,
      `bearing ${i}: y ${seat.y} stays inside the inset viewport`);
    const gaps = [seat.x - margin, seat.y - margin, w - margin - seat.x, h - margin - seat.y];
    assert.ok(Math.min(...gaps) <= eps,
      `bearing ${i}: the seat touches an edge (gaps ${gaps.map((g) => g.toFixed(3)).join(',')})`);
    if (seat.edge === 'left') assert.ok(seat.x <= w * 0.28 + eps, `bearing ${i}: left seat rides the left band`);
    else if (seat.edge === 'right') assert.ok(seat.x >= w * 0.72 - eps, `bearing ${i}: right seat rides the right band`);
    else if (seat.edge === 'top') assert.ok(seat.y < h / 2, `bearing ${i}: top seat is the up-screen half`);
    else if (seat.edge === 'bottom') assert.ok(seat.y > h / 2, `bearing ${i}: bottom seat is the down-screen half`);
  }

  // Nearly behind and off to one side: the side band owns the seat (data-edge 'left'/'right'),
  // the seat touches a boundary exactly, and neither coordinate escapes the inset viewport.
  const behindLeft = resolveObjectiveEdgePlacement(w, h, player, { x: 1400, z: -1000 });
  assert.equal(behindLeft.edge, 'left', 'a behind-left goal seats as a left-edge cue');
  assert.ok(behindLeft.x >= margin - 1e-6 && behindLeft.x <= w * 0.28 + 1e-6,
    `the left seat stays in the left band, got x ${behindLeft.x}`);
  assert.ok(Math.abs(behindLeft.y - (h - margin)) < 1e-6,
    'the left-band seat still touches a boundary exactly (never floats off-corner)');

  const behindRight = resolveObjectiveEdgePlacement(w, h, player, { x: -1400, z: -1000 });
  assert.equal(behindRight.edge, 'right', 'a behind-right goal seats as a right-edge cue');
  assert.ok(behindRight.x >= w * 0.72 - 1e-6 && behindRight.x <= w - margin + 1e-6,
    `the right seat stays in the right band, got x ${behindRight.x}`);
  assert.ok(Math.abs(behindRight.y - (h - margin)) < 1e-6,
    'the right-band seat still touches a boundary exactly (never floats off-corner)');

  // Almost directly behind (slightly east): still a real edge seat inside the band, not a corner escape.
  const behind = resolveObjectiveEdgePlacement(w, h, player, { x: 30, z: -1000 });
  assert.equal(behind.edge, 'bottom');
  assert.ok(Math.abs(behind.y - (h - margin)) < 1e-6, 'the nearly-behind seat rides the bottom boundary');
  assert.ok(behind.x > w * 0.28 && behind.x < w * 0.72, 'the nearly-behind seat stays inside the bottom band');

  // The angle keeps naming the true world bearing at the extremes: world east (+X) is screen left.
  // atan2(±0, -1) lands on ±pi — same direction, so compare with wrap-aware angular distance.
  const east = resolveObjectiveEdgePlacement(w, h, player, { x: 1000, z: 0 });
  assert.equal(east.edge, 'left');
  const eastDelta = Math.atan2(Math.sin(east.angleRad - Math.PI), Math.cos(east.angleRad - Math.PI));
  assert.ok(Math.abs(eastDelta) < 1e-9,
    `world east must point screen-left (pi, wrap-aware), got ${east.angleRad}`);
});
