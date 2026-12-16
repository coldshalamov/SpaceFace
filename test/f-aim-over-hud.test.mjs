import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';
import { input } from '../src/systems/input.js';
import { createGameState } from '../src/core/gameState.js';
import { flightPointerDescriptor } from '../src/core/inputCapture.js';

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
  const points = await page.evaluate(async () => {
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
    const points = ['.orr-visor__more', '.sf-mt-details-button'].map((selector, i) => {
      const { left, top, width, height } = document.querySelector(selector).getBoundingClientRect();
      const x = Math.round(left + width / 2), y = Math.round(top + height / 2);
      const id = i + 2, name = ['Dory', 'Kite'][i];
      const pos = { x: (x - 640) / 2, z: (y - 360) / 2 };
      state.entities.set(id, { id, type: 'ship', alive: true, team: 1, pos, radius: 9, mass: 200,
        hull: 500, hullMax: 500, data: { name, defId: 'ship_kestrel' }, presentationAdmission: 'ready' });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(18, 2, 18));
      mesh.position.set(pos.x, 0, pos.z);
      scene.add(mesh);
      meshes.set(id, mesh);
      return { selector, x, y, id, name };
    });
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
    return points;
  });
  for (const { selector, x, y, name, id } of points) {
    await page.mouse.move(x, y);
    await page.keyboard.down('f');
    const aim = await page.evaluate(selector => window.readAim(selector), selector);
    assert.deepEqual(aim, { hit: true, name, pick: id, latch: true });
    await page.keyboard.up('f');
    await page.evaluate(selector => window.readAim(selector), selector);
  }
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
});
