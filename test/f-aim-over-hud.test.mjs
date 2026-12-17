import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';
import { input } from '../src/systems/input.js';
import { createGameState } from '../src/core/gameState.js';
import { flightMouseDownDescriptor, flightPointerDescriptor } from '../src/core/inputCapture.js';

test('HUD motion uses the canvas rectangle, including offsets, and respects the screen stack', () => {
  const canvas = { getBoundingClientRect: () => ({ left: 50, top: 20, width: 1280, height: 720 }) };
  const state = { mode: 'flight', ui: { screenStack: [] } };
  const button = { closest: () => button };
  const move = (clientX, clientY) => flightPointerDescriptor({
    type: 'pointermove', pointerType: 'mouse', target: button, clientX, clientY,
  }, canvas, state);
  assert.equal(move(50, 20).overFlightCanvas, true);
  assert.equal(move(1329, 739).overFlightCanvas, true);
  assert.equal(move(640, 710).uiCommand, true, 'the HUD still owns its commands');
  for (const [x, y] of [[49, 30], [1330, 30], [60, 19], [60, 740]]) {
    assert.equal(move(x, y).overFlightCanvas, false);
  }
  state.ui.screenStack.push('chart');
  assert.equal(move(640, 710).overFlightCanvas, false);
});

test('input edges capture the presented ray and picked life, and a passive HUD plate is not off-canvas', () => {
  const canvas = { getBoundingClientRect: () => ({ left: 50, top: 20, width: 1280, height: 720 }) };
  const state = { mode: 'flight', ui: { screenStack: [] } };
  const plate = { closest: () => null };
  const control = { closest: selector => String(selector).includes('button') ? control : null };
  const captureWorld = () => ({ x: 10, z: -20, active: true, pickId: 7, pickGeneration: 3 });
  const pointer = (target, x = 640, y = 710) => flightPointerDescriptor({
    type: 'mousedown', pointerType: 'mouse', target, clientX: x, clientY: y,
  }, canvas, state, captureWorld);
  const down = (target, x, y) => flightMouseDownDescriptor(
    { target, clientX: x, clientY: y, button: 0, timeStamp: 1 }, canvas, pointer(target, x, y), state);

  flightPointerDescriptor({ type: 'mousemove', target: plate, clientX: 640, clientY: 710 },
    canvas, state, () => assert.fail('raw motion must not walk the scene'));
  const plateDown = down(plate, 640, 710);
  assert.equal(plateDown.offCanvas, false, 'a passive plate inside the canvas is transparent to world aim');
  assert.equal(plateDown.uiCommand, false);
  assert.deepEqual(plateDown.cursorWorld, { x: 10, z: -20, active: true, pickId: 7, pickGeneration: 3 });

  const controlDown = down(control, 640, 710);
  assert.equal(controlDown.uiCommand, true, 'an interactive control keeps its click');
  assert.equal(controlDown.offCanvas, false);

  const outside = down(plate, 49, 710);
  assert.equal(outside.offCanvas, true);
  assert.equal(outside.cursorWorld, undefined, 'outside the canvas has no presented world point');
});

test('HUD motion before a quick F tap keeps its press point even if the mouse moves before the tick', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const win = new EventTarget(), canvas = new EventTarget();
  const host = Object.create(input);
  try {
    globalThis.window = win;
    globalThis.document = Object.assign(new EventTarget(), { getElementById: () => canvas });
    const state = createGameState(47);
    state.mode = 'flight';
    state.playerId = 1;
    state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 });
    host.init({ state, helpers: { raycastToPlane: ndc => ({ x: ndc.x * 100, z: -ndc.y * 100 }) } });
    const move = x => {
      const event = Object.assign(new Event('pointermove'), { pointerType: 'mouse', clientX: x, clientY: 0.5 });
      const button = { closest: () => button };
      Object.defineProperty(event, 'target', { value: button });
      win.dispatchEvent(event);
    };
    move(0.75);
    win.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyF' }));
    win.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyF' }));
    move(0.25);
    host.update(1 / 60, state);
    assert.equal(state.input.actions.tetherFire, true);
    assert.equal(state.input.actions.tetherPreview.aim.x, 50);
    assert.equal(state.input.fire, false);
    host.update(1 / 60, state);
    assert.equal(state.input.actions.tetherFire, false);
  } finally {
    host.destroy();
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

// The bench mounts the live HUD over a still. Supply the missing canvas and
// two pickable hulls, then let Chromium choose the event targets.
test('the flight HUD keeps mouse hits while its hover card and F see the ship underneath', async t => {
  const { chromium } = await loadPlaywright();
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const executablePath = process.env.SF_CHROMIUM || (existsSync(chrome) ? chrome : undefined);
  const browser = await chromium.launch({ headless: true, executablePath });
  t.after(() => browser.close());
  const server = await startBenchServer();
  t.after(() => server.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(server.baseUrl + 'tools/ui-bench.html?screen=flight&chrome=0', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__BENCH_READY === true);
  // The bench is ready a few HUD frames after mount, but the context row that reveals the mission
  // card runs on the HUD's frame-task cadence and can still be pending. Tick the HUD as the live
  // loop would until both controls are laid out; otherwise the card's button is display:none.
  await page.waitForFunction(() => {
    window.__benchHud?.frame?.(1 / 60);
    return ['.orr-visor__more', '.sf-mt-details-button'].every(selector => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      return rect && rect.width > 0 && rect.height > 0;
    });
  }, null, { polling: 'raf', timeout: 10_000 });
  const { points, passive } = await page.evaluate(async () => {
    const THREE = await import('three');
    const { createGameState } = await import('/src/core/gameState.js');
    const { input } = await import('/src/systems/input.js');
    const { createWorldObjectInteraction } = await import('/src/ui/worldObjectInteraction.js');
    const canvas = document.createElement('canvas');
    canvas.id = 'gl-canvas';
    canvas.style.cssText = 'position:fixed; inset:0; width:100%; height:100%; z-index:1';
    document.body.append(canvas);
    const state = createGameState(47);
    state.mode = 'flight';
    const camera = new THREE.OrthographicCamera(-320, 320, 180, -180, 1, 2000);
    camera.position.set(0, 800, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const scene = new THREE.Scene(), meshes = new Map();
    Object.assign(state.render, { canvas, camera, scene, meshes, worldSubmittedFrames: 1 });
    state.playerId = 1;
    state.entities.set(1, { id: 1, type: 'ship', alive: true, team: 1, pos: { x: 0, z: 0 }, radius: 7 });
    const spawnAt = (id, name, x, y) => {
      const pos = { x: (x - 640) / 2, z: (y - 360) / 2 };
      state.entities.set(id, { id, type: 'ship', alive: true, team: 1, pos, radius: 9, mass: 200,
        hull: 500, hullMax: 500, data: { name, defId: 'ship_kestrel' }, presentationAdmission: 'ready' });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(18, 2, 18));
      mesh.position.set(pos.x, 0, pos.z);
      scene.add(mesh);
      meshes.set(id, mesh);
      return pos;
    };
    const points = ['.orr-visor__more', '.sf-mt-details-button'].map((selector, i) => {
      const { left, top, width, height } = document.querySelector(selector).getBoundingClientRect();
      const x = Math.round(left + width / 2), y = Math.round(top + height / 2);
      const id = i + 2, name = ['Dory', 'Kite'][i];
      spawnAt(id, name, x, y);
      return { selector, x, y, id, name };
    });
    // A passive plate on the radar dock: inside the HUD, but not an interactive control.
    const passive = (() => {
      const dock = document.querySelector('#hud .sf-rightdock');
      if (!dock) return null;
      const rect = dock.getBoundingClientRect();
      const interactive = 'button, [role="button"], a[href], input, textarea, select, [contenteditable="true"], [contenteditable=""], .sf-overview-row, #screens';
      for (let i = 0; i < 160; i++) {
        const x = Math.round(rect.left + (i * 29) % Math.max(1, Math.floor(rect.width)));
        const y = Math.round(rect.top + (i * 47) % Math.max(1, Math.floor(rect.height)));
        if (x < 0 || y < 0 || x >= 1280 || y >= 720) continue;
        const el = document.elementFromPoint(x, y);
        if (el && el.closest('#hud') && dock.contains(el) && !el.closest(interactive)) {
          spawnAt(4, 'Radar', x, y);
          return { x, y };
        }
      }
      return null;
    })();
    scene.updateMatrixWorld(true);
    const host = Object.create(input);
    const ctx = { state, registry: new Map(), helpers: { raycastToPlane: ndc => ({ x: ndc.x * 320, z: -ndc.y * 180 }) } };
    host.init(ctx);
    const worldObject = createWorldObjectInteraction(ctx);
    ctx.registry.set('ui', { worldObject });
    let target;
    window.addEventListener('pointermove', e => { if (e.isTrusted) target = e.target; }, true);
    window.readAim = selector => {
      host.update(1 / 60, state);
      worldObject.presentLinePointer();
      const card = document.querySelector('.sf-woi');
      const aim = state.input.actions.tetherPreview?.aim;
      return { hit: !!target?.closest(selector), name: card.hidden ? null : card.querySelector('.sf-woi__name').textContent,
        pick: aim?.active ? aim.pickId : null, latch: state.input.actions.tetherFire };
    };
    window.readFire = () => {
      host.update(1 / 60, state);
      return { fire: state.input.fire, aim: { x: state.input.aimWorld.x, z: state.input.aimWorld.z } };
    };
    return { points, passive };
  });
  for (const { selector, x, y, name, id } of points) {
    await page.mouse.move(x, y);
    await page.keyboard.down('f');
    const aim = await page.evaluate(selector => window.readAim(selector), selector);
    assert.deepEqual(aim, { hit: true, name, pick: id, latch: true });
    await page.keyboard.up('f');
    await page.evaluate(selector => window.readAim(selector), selector);
  }
  // Passive radar plate: fire and F both read the world point under the plate.
  assert.ok(passive, 'the flight HUD has a passive radar plate');
  const passiveWorld = { x: (passive.x - 640) / 2, z: (passive.y - 360) / 2 };
  await page.mouse.move(passive.x, passive.y);
  await page.mouse.down();
  const plateShot = await page.evaluate(() => window.readFire());
  assert.equal(plateShot.fire, true, 'fire passes through a passive HUD plate');
  assert.ok(Math.abs(plateShot.aim.x - passiveWorld.x) < 1e-6
    && Math.abs(plateShot.aim.z - passiveWorld.z) < 1e-6, 'fire aims at the presented world point');
  await page.mouse.up();
  assert.equal((await page.evaluate(() => window.readFire())).fire, false);
  // The game's HUD input guard prevents mouse focus on the dock; mirror it in this minimal bench.
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.down('f');
  const onPlate = await page.evaluate(() => window.readAim('#hud'));
  assert.equal(onPlate.name, 'Radar');
  assert.equal(onPlate.pick, 4);
  assert.equal(onPlate.latch, true);
  await page.keyboard.up('f');
  await page.evaluate(() => window.readAim('#hud'));
  // Exit over the mission control without visiting bare canvas again.
  await page.mouse.move(-5, -5);
  await page.keyboard.down('f');
  const outside = await page.evaluate(() => window.readAim('.sf-mt-details-button'));
  assert.equal(outside.name, null);
  assert.equal(outside.pick, null);
  assert.equal(outside.latch, true, 'F is still available without a mouse target');
  await page.keyboard.up('f');
  await page.evaluate(() => document.body.classList.add('ui-modal-open'));
  await page.mouse.move(points[0].x, points[0].y);
  await page.keyboard.down('f');
  const modal = await page.evaluate(selector => window.readAim(selector), points[0].selector);
  assert.equal(modal.latch, false);
  assert.equal(modal.name, null);
  await page.keyboard.up('f');
  await page.evaluate(() => document.body.classList.remove('ui-modal-open'));
  // An actual control keeps its click: no shot fires through it.
  await page.mouse.move(points[0].x, points[0].y);
  await page.mouse.down();
  assert.equal((await page.evaluate(() => window.readFire())).fire, false,
    'an interactive control owns its click; no shot');
  await page.mouse.up();
});
