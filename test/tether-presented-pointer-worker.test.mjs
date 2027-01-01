import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { installSimCommandSink, laneCommandSink, uninstallSimCommandSink } from '../src/core/simLaneCommands.js';
import { ensurePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { COMBAT_DRAW_ATTACHMENT } from '../src/runtime/combatDrawPacket.js';
import { modelTruthRopeEnd } from '../src/data/modelTruth.js';
import { SECTORS } from '../src/data/sectors.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { createWorldObjectInteraction } from '../src/ui/worldObjectInteraction.js';
import { masslineHud } from '../src/ui/masslineHud.js';
import { createLightRowView } from '../src/render/lightCrowd.js';
import { lightBody, lightTick } from './helpers/lightRows.mjs';
import { objectInfoLine } from '../src/ui/targetPanel.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));

// The page and the worker share a process here. Only the lane can deliver the page's input.
async function inWorker(fn) {
  const { document, window } = globalThis;
  const sink = laneCommandSink();
  uninstallSimCommandSink();
  delete globalThis.document;
  delete globalThis.window;
  try { return await fn(); }
  finally {
    Object.assign(globalThis, { document, window });
    if (sink) installSimCommandSink(sink);
  }
}

async function pointerScene(t, populate, zoom = 1) {
  const clock = globalThis.performance;
  const { doc, hudRoot, restore } = installDom();
  t.after(restore);
  globalThis.performance = clock;
  const canvas = doc.createElement('canvas');
  canvas.id = 'gl-canvas';
  doc.body.appendChild(canvas);
  const width = 1280, height = 720;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: width, bottom: height, width, height });
  const events = doc.createElement('div');
  const dispatch = (target, event) => {
    for (const handler of target._listeners.get(event.type) || []) handler(event);
  };
  canvas.dispatchEvent = event => dispatch(canvas, event);
  Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout, performance: clock,
    PointerEvent: Event,
    requestAnimationFrame, cancelAnimationFrame, getComputedStyle,
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
  const camera = new THREE.OrthographicCamera(-640, 640, 360, -360, 1, 2000);
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  camera.position.set(0, 800, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const scene = new THREE.Scene();
  const meshes = new Map();
  const main = createGameState(47);
  const bus = createBus();
  const hud = Object.create(masslineHud);
  const ui = {};
  const registry = new Map([['ui', ui], ['masslineHud', hud]]);
  const helpers = {
    raycastToPlane(ndc, out) {
      out.x = ndc.x * 640 / zoom + camera.position.x;
      out.z = -ndc.y * 360 / zoom + camera.position.z;
      return out;
    },
    worldToScreen(pos) {
      const v = new THREE.Vector3(pos.x, 0, pos.z).project(camera);
      return { x: (v.x + 1) * 640, y: (1 - v.y) * 360, onScreen: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 };
    },
  };
  const posts = [];
  let receive, lean;
  const worker = createSimHost({ onStep: state => lean.onStep(state) });
  const lane = createSimLaneRuntime({ state: main, bus, registry, helpers,
    flags: { lane: 'worker', sab: false, warnings: [] },
    channelFactory: () => ({ onMessage(fn) { receive = fn; }, post(msg) { posts.push(msg); }, terminate() {} }) });
  t.after(() => { ui.worldObject?.destroy(); hud.destroy(); lane.close(); worker.shutdown(); });
  const init = posts.shift();
  lean = createLeanWorkerHarness({ init, host: worker.host });
  const ready = await inWorker(() => worker.init({ ...init, scenarioContract }));
  receive(structuredClone({ kind: 'ready', seq: init.seq, ...ready, leanTransport: lean.ready }));
  await lane.readyPromise;
  const { state, runtime } = worker.host;
  state.mode = main.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  function spawn(type, x, z, radius, options = {}) {
    const body = runtime.spawn({ type, team: 0, radius, mass: 200, hull: 500, hullMax: 500,
      pos: { x, z }, vel: { x: 0, z: 0 }, collides: true,
      data: type === 'ship' ? { defId: 'ship_kestrel', fittings: [], ai: {}, intent: {} }
        : type === 'asteroid' ? { name: 'Silicate Asteroid', typeId: 'ast_common_rock' } : {}, ...options });
    ensurePhysicsBodySpec(body);
    const root = new THREE.Mesh(new THREE.BoxGeometry(radius * 2, 2, radius * 2), new THREE.MeshBasicMaterial());
    root.position.set(x, 0, z);
    meshes.set(body.id, root);
    scene.add(root);
    return body;
  }
  const player = spawn('ship', 0, 0, 7, { isPlayer: true, team: 1 });
  state.playerId = player.id;
  const targets = populate(spawn, player, state);
  assert.ok(await inWorker(() => runtime.getSystem('physics').prepareBackend(state, { reset: true })));
  const latched = [], denied = [], receipts = [];
  worker.host.bus.on('tether:latched', p => { latched.push(p.targetId); receipts.push(p.selectionReceiptId); });
  worker.host.bus.on('tether:latchDenied', p => denied.push(p));
  let seq = 0;
  async function turn(steps, msg = { commands: [], generation: 0 }) {
    const reply = await inWorker(() => worker.tick({ ...msg, kind: 'tick', tick: ++seq, steps }));
    reply.commandSequence = msg.commandSequence ?? 0;
    lean.publish(reply, { deliver: receive });
    pumpLane(lane);
  }
  async function flush() {
    lane.runner.prepareWithoutAdvance();
    while (posts.length) {
      const msg = posts.shift();
      if (msg.kind === 'clockCommand') await turn(1, msg);
    }
  }
  await turn(3);
  // The headless host has no renderer. Populate the view from the real spawned
  // bodies and their presentation meshes. All picking runs in the production UI.
  main.playerId = player.id;
  const bodies = [player, ...Object.values(targets)];
  const start = bodies.map(body => ({ ...body.pos }));
  let mark = null;
  Object.assign(main.render, { camera, canvas, scene, meshes, worldSubmittedFrames: 0,
    getSubmittedLineMark: () => mark });
  const ctx = { state: main, bus, helpers, registry };
  ui.worldObject = createWorldObjectInteraction(ctx);
  hud.init(ctx);
  function move(x, z, target = canvas) {
    const { x: clientX, y: clientY } = helpers.worldToScreen({ x, z });
    // Mouse pointer motion followed by its compatibility event. Only the real
    // target gets the target phase, so the test cannot put a HUD move on the canvas.
    for (const type of ['pointermove', 'mousemove']) {
      const event = { type, pointerType: 'mouse', target, clientX, clientY, movementX: 0, movementY: 0 };
      dispatch(events, event);
      dispatch(target, event);
    }
  }
  function draw(farDrawX) {
    for (const body of bodies) {
      // The worker entity's generation is non-enumerable. Mirror it like the
      // actual presentation lane so a recycled id cannot supply the name.
      main.entities.set(body.id, { ...body, occupantGeneration: body.occupantGeneration, pos: { ...body.pos } });
      meshes.get(body.id).position.set(body.pos.x, 0, body.pos.z);
    }
    if (farDrawX != null) meshes.get(targets.far.id).position.x = farDrawX;
    scene.updateMatrixWorld(true);
    main.render.worldSubmittedFrames++;
    ui.worldObject.tick();
    hud.update(1 / 60, main);
    mark = hud.paintSubmittedLineMark(main, mark);
  }
  async function press(code = 'KeyF', shiftKey = false) {
    for (const type of ['keydown', 'keyup']) {
      dispatch(events, { type, target: doc.body, key: code, code, shiftKey, repeat: false });
      await flush();
    }
    await turn(2);
  }
  async function release() {
    await press();
    await turn(17);
    assert.equal(state.player.tether.active, false, 'second F detaches');
    // Reset the scene after each real release boost so every trial starts at
    // the specified distances. No input, acquisition or attachment is reset.
    for (const [i, body] of bodies.entries()) {
      Object.assign(body.pos, start[i]);
      body.vel.x = body.vel.z = 0;
    }
    await turn(1);
  }
  const hint = () => hudRoot.querySelector('.sf-woi__hint').textContent;
  const meta = () => hudRoot.querySelector('.sf-woi__meta').textContent;
  const card = hudRoot.querySelector('.sf-woi');
  return { state, main, ui, player, targets, bus: worker.host.bus, spawn, helpers,
    remove: id => runtime.getSystem('tetherGameplay').helpers.removeEntity(id, { immediate: true }), doc, hudRoot, card, hint, meta, latched, denied,
    move, draw, press, release, turn, flush, dispatch, events, canvas, camera, receipts, get mark() { return mark; } };
}

test('a displayed hull supplies gun elevation without changing the worker rope pick', async t => {
  const scene = await pointerScene(t, spawn => ({ target: spawn('asteroid', 120, 0, 13) }));
  const { main, state, targets, draw, move, press, flush, ui, helpers } = scene;
  main.camera.zoomView = 'racing';
  draw();
  move(120, 0);
  draw();
  const p = helpers.worldToScreen(targets.target.pos);
  const hit = ui.worldObject.pointerSurface(p.x, p.y);
  assert.equal(hit?.id, targets.target.id);
  assert.ok(Math.abs(hit.y - 1) < .001, 'a real hit on the roof of the box');
  await flush();
  assert.ok(Math.abs(state.input.aimWorld.y - 1) < .001, 'pointer height reached the worker');
  await press();
  assert.equal(state.player.tether.targetId, targets.target.id);
  move(-190, 180);
  draw();
  await flush();
  assert.equal(state.input.aimWorld.y, 0, 'the overhead test ray sees the open flight plane beyond the roof');
});

test('worker overhead reads the displayed hull while the pilot is still below deck', async t => {
  const s = await pointerScene(t, (spawn, player) => {
    player.pos.y = -46;
    return { target: spawn('asteroid', 120, 0, 13) };
  });
  s.main.camera.zoomView = 'overhead';
  s.draw();
  s.move(120, 0);
  s.draw();
  await s.flush();
  assert.ok(s.player.pos.y < -25);
  assert.ok(Math.abs(s.state.input.aimWorld.y - 1) < .001, 'held aim reads the actual surface');
  assert.equal(s.state.input.tetherPointer.y, undefined);
  const mouse = type => {
    const e = { type, target: s.canvas, clientX: 760, clientY: 360, button: 0, buttons: type === 'mousedown' ? 1 : 0 };
    s.dispatch(s.events, e);
    s.dispatch(s.canvas, e);
  };
  mouse('mousedown');
  await s.flush();
  assert.equal(s.state.input.fire, true);
  assert.ok(Math.abs(s.state.input.aimWorld.y - 1) < .001, 'the press keeps the height seen on the page');
  mouse('mouseup');
  await s.flush();
  await s.press();
  assert.equal(s.state.player.tether.targetId, s.targets.target.id);
});

test('Helios cargo stays on the solved line through blur and F lets go over the next HUD pick', async t => {
  const scene = await pointerScene(t, (spawn, pilot, state) => {
    state.world.currentSectorId = 'sector_helios_prime';
    pilot.vel.z = 16;
    return {
      crate: spawn('payload', 155, 40, 12, { mass: 2300, vel: { x: 75, z: 16 },
        data: { name: 'Helios freight' } }),
      next: spawn('asteroid', -120, 60, 14),
    };
  });
  const { state, targets: { crate, next }, dispatch, events, doc, hudRoot, move, draw, flush, turn,
    press, bus, latched, denied } = scene;
  const panel = hudRoot.appendChild(doc.createElement('article'));
  const key = { target: doc.body, code: 'KeyF', key: 'KeyF', repeat: false };
  const view = createCommittedLineView();
  const columns = { attachmentCapacity: 1, attachments: new Float64Array(COMBAT_DRAW_ATTACHMENT.STRIDE) };
  const commit = () => view.apply({ epoch: 1, tick: state.tick, attachments: columns.attachments,
    attachmentCount: fillCommittedLine(state, columns, 0) });
  draw();
  move(crate.pos.x, crate.pos.z, panel);
  draw();
  assert.equal(scene.mark?.selected.targetId, crate.id);
  dispatch(events, { ...key, type: 'keydown' });
  await flush();
  const line = state.player.tether;
  assert.equal(line.targetId, crate.id, JSON.stringify(denied));
  const joint = state.combat.attachments.byId[line.attachmentId];
  assert.equal(joint.targetGeneration, crate.occupantGeneration);
  assert.ok(joint.physicsHandle);
  dispatch(events, { type: 'blur', target: window });
  await flush();
  await turn(5);
  assert.equal(line.active, true);
  assert.ok(joint.lastTension > 0, 'outbound cargo loads the real spring');
  assert.equal(line.strain, joint.loadRatio);
  commit();
  assert.equal(view.tether.targetGeneration, crate.occupantGeneration);
  assert.equal(view.tether.target.pos.x, crate.pos.x);
  const { pos, rot } = scene.player;
  const dx = view.tether.sourceAnchor.x - pos.x, dz = view.tether.sourceAnchor.z - pos.z;
  const ahead = dx * Math.cos(rot) + dz * Math.sin(rot);
  assert.ok(ahead < 0 && ahead > -scene.player.radius, `the rendered cable leaves the winch on the aft deck (${ahead})`);
  assert.equal(Math.hypot(joint.sourceAnchorLocal.x, joint.sourceAnchorLocal.z), 0);
  assert.equal(view.tether.strain, joint.loadRatio);
  assert.ok(view.tether.load > 0);
  const cuts = [];
  bus.on('tether:cut', e => cuts.push({ id: e.targetId, vx: crate.vel.x, vz: crate.vel.z }));
  move(next.pos.x, next.pos.z, panel);
  draw();
  dispatch(events, { ...key, type: 'keydown' });
  await flush();
  assert.deepEqual(cuts, [{ id: crate.id, vx: crate.vel.x, vz: crate.vel.z }]);
  assert.equal(joint.state, 'broken');
  assert.equal(line.active, false);
  assert.deepEqual(latched, [crate.id]);
  commit();
  assert.equal(view.tether, null);
  assert.equal(view.cut, true);
  dispatch(events, { ...key, type: 'keyup' });
  await flush();
  draw();
  await press();
  assert.deepEqual(latched, [crate.id, next.id], JSON.stringify(denied));
});

test('a press on a retired mark leaves the next body alone until it is marked, and a retired tow leaves no line or sling', async t => {
  const scene = await pointerScene(t, spawn => ({
    marked: spawn('asteroid', 100, -60, 15),
    second: spawn('ship', 155, 60, 9, { team: 3, vel: { x: 45, z: 0 } }),
  }));
  const { state, targets: { marked, second }, draw, press, move, remove, denied, turn } = scene;
  draw();
  move(marked.pos.x, marked.pos.z);
  draw();
  assert.equal(scene.mark.selected.targetId, marked.id);
  remove(marked.id);
  await press();
  // The mark died under the press. F says so and never swings the pilot from a body they did not mark.
  assert.equal(state.player.tether.active, false);
  assert.deepEqual(scene.latched, []);
  assert.deepEqual(denied.map(({ reason, targetId }) => ({ reason, targetId })),
    [{ reason: 'target-lost', targetId: marked.id }]);
  move(second.pos.x, second.pos.z);
  draw();
  assert.equal(scene.mark.selected.targetId, second.id);
  await press();
  assert.equal(state.player.tether.targetId, second.id, JSON.stringify(denied));
  const columns = { attachmentCapacity: 1, attachments: new Float64Array(COMBAT_DRAW_ATTACHMENT.STRIDE) };
  const view = createCommittedLineView();
  const publish = () => view.apply({ epoch: 1, tick: state.tick, attachments: columns.attachments,
    attachmentCount: fillCommittedLine(state, columns, 0) });
  publish();
  const socket = modelTruthRopeEnd(second);
  assert.ok(Math.hypot(view.tether.targetAnchor.x - socket.x, view.tether.targetAnchor.z - socket.z) < 1e-5,
    'the moving hull presents its fitting while the solver pulls through its centre');
  remove(second.id);
  publish();
  assert.equal(view.tether, null, 'no stale link even before the next reconcile');
  await turn(1);
  assert.equal(state.player.tether.active, false);
  assert.equal(state.player.masslineImpacts.tracking, false);
});

test('worker F and the card follow the mouse across the HUD and forget it on a real exit', async t => {
  const scene = await pointerScene(t, spawn => {
    const ship = (name, x, z) => spawn('ship', x, z, 9,
      { team: 1, data: { name, defId: 'ship_kestrel', fittings: [], ai: {}, intent: {} } });
    return {
      nose: ship('Cutter', 110, 0),
      deck: ship('Dory', -50, 155),
      bar: ship('Tern', 30, -168),
      mission: ship('Kite', -245, -88),
      gap: ship('Ibis', 29, 157),
    };
  }, 2);
  const { doc, hudRoot, card, targets, state, canvas, events, dispatch, move, draw, press, release } = scene;
  const deck = hudRoot.appendChild(doc.createElement('div'));
  const button = deck.appendChild(doc.createElement('button'));
  deck.appendChild(doc.createElement('button'));
  const bar = hudRoot.appendChild(doc.createElement('header'));
  const mission = hudRoot.appendChild(doc.createElement('article'));
  const point = (target, body) => move(body.pos.x, body.pos.z, target);
  draw();
  point(canvas, targets.nose);
  draw();
  dispatch(canvas, { type: 'pointerleave', target: canvas, relatedTarget: button, clientX: 540, clientY: 670 });
  for (const [element, body] of [[button, targets.deck], [bar, targets.bar], [mission, targets.mission], [deck, targets.gap]]) {
    point(element, body);
    draw();
    assert.equal(card.hidden, false, body.data.name);
    assert.equal(card.querySelector('.sf-woi__name').textContent, body.data.name);
    assert.equal(scene.mark?.selected.targetId, body.id);
    await press();
    assert.equal(state.player.tether.targetId, body.id, JSON.stringify({ target: body.data.name,
      pointer: state.input.tetherPointer, denial: scene.denied.at(-1), latched: scene.latched }));
    await release();
  }
  point(mission, targets.mission);
  draw();
  point(button, targets.deck);
  await press();
  assert.equal(state.player.tether.targetId, targets.deck.id, 'the HUD move before the next picture wins');
  await release();
  for (const leave of [
    () => dispatch(events, { type: 'pointerleave', target: window, relatedTarget: null }),
    () => dispatch(events, { type: 'blur', target: window }),
    () => move(320, 0, deck),
  ]) {
    point(button, targets.deck);
    draw();
    assert.equal(scene.mark?.selected.targetId, targets.deck.id);
    leave();
    await press();
    assert.equal(card.hidden, true);
    assert.equal(state.input.tetherPointer, null);
    assert.equal(state.player.tether.targetId, targets.nose.id, 'the ship faces the Cutter');
    await release();
  }
});

test('inspection points back at a body behind the instruments without changing what F catches', async t => {
  const { ui, targets, state, card, hint, move, draw, press } = await pointerScene(t, spawn => ({
    rock: spawn('asteroid', -180, 96, 12),
    edge: spawn('asteroid', -296, 0, 12),
  }), 2);
  const panel = { owner: 'hud-rail', left: 40, top: 480, width: 690, height: 210 };
  ui.hud = { getFlightTextObstacles: () => [panel] };
  move(targets.edge.pos.x, targets.edge.pos.z);
  draw();
  assert.doesNotMatch(hint(), /ROPE|LET GO/);
  assert.equal(card.dataset.point, 'left', 'at x=48 the leader points back from the right, not down at a different pick');
  const edge = ui.worldObject.hoverCardBounds();
  assert.equal(Math.round(edge.y + edge.h / 2), 360);
  move(targets.rock.pos.x, targets.rock.pos.z);
  draw();
  const box = ui.worldObject.hoverCardBounds();
  assert.doesNotMatch(hint(), /ROPE|LET GO/);
  assert.equal(card.dataset.point, 'down');
  assert.ok(box.y + box.h < panel.top, 'the tag and leader both clear the ship outline');
  await press();
  assert.equal(state.player.tether.targetId, targets.rock.id);
});

test('the drawn body crossing the reach limit invalidates even a same-tick ready preview', async t => {
  const { targets, main, move, draw, hint, meta, flush, turn, state, press, denied, card, hudRoot } = await pointerScene(t, spawn => ({
    far: spawn('asteroid', 400, 0, 12),
  }));
  move(targets.far.pos.x, 0);
  draw();
  await flush();
  const standing = state.masslineAcquisition;
  assert.equal(standing.selected.status, 'ready');
  main.masslineAcquisition = structuredClone(standing);
  draw(454); // Outside the 390 m line plus its acquisition margin and the rock's radius.
  assert.equal(standing.publishedTick, main.tick);
  assert.match(meta(), /454 m/);
  assert.doesNotMatch(hint(), /Out of reach|F · ROPE/);
  // No other body is in reach for F to catch. Only the failed press earns the reason.
  targets.far.pos.x = 454;
  move(454, 0);
  draw();
  await press();
  assert.equal(denied.at(-1)?.reason, 'out-of-range');
  draw();
  assert.equal(card.dataset.refused, '1', 'the press highlights the reason in the existing card');
  assert.match(hint(), /Out of reach · rope 390 m/);
  assert.equal(hudRoot.querySelector('.ml2-preview').style.display, 'none', 'no duplicate denial over the card');
  // A shelf row may trail its draw. The response repeats the distance printed
  // on the card at the press, and the emphasis expires with the refusal.
  await turn(75);
  move(558, 0);
  draw(558);
  assert.equal(card.dataset.refused, '0', 'the transient emphasis expires');
  assert.doesNotMatch(hint(), /Out of reach/);
  assert.match(meta(), /558 m/);
  await press();
  assert.equal(denied.at(-1).targetId, targets.far.id);
  assert.equal(state.player.tether.active, false);
  draw(558);
  assert.equal(card.hidden, false);
  assert.match(meta(), /558 m/);
  assert.match(hint(), /Out of reach · rope 390 m/);
});

test('the hover card agrees with worker F on Ceres, rocks, wrecks and ships, including a move between pictures', async t => {
  const scene = await pointerScene(t, (spawn, player) => {
    const rock = spawn('asteroid', 90, 0, 18);
    const pebble = spawn('asteroid', 60, 0, 4);
    const wreck = spawn('wreck', 0, -40, 9);
    const hostile = spawn('ship', -200, 0, 12, { team: 3 });
    hostile.data.ai.hostileTeams = [player.team];
    const friendly = spawn('ship', -130, -165, 12, { team: player.team });
    const belt = SECTORS.find(sector => sector.id === 'sector_ceres_belt');
    const spec = makeCatalogStationSpawnSpec(belt.stations.find(s => s.id === 'station_ceres'), belt,
      { x: 0, z: 121 }, { x: 0, z: 0 });
    const ceres = spawn(spec.type, spec.pos.x, spec.pos.z, spec.radius, spec);
    const behindStation = spawn('asteroid', 0, 246, 12);
    const far = spawn('asteroid', 520, 0, 24);
    const nearFar = spawn('asteroid', 420, 0, 12);
    return { rock, pebble, wreck, hostile, friendly, ceres, behindStation, far, nearFar };
  });
  const { state, main, ui, player, targets, hudRoot, card, hint, meta, latched, denied, move, draw, press, release, turn, flush } = scene;
  const { rock, pebble, wreck, hostile, friendly, ceres, behindStation, far, nearFar } = targets;
  // Check beyond the stock line before the Ceres catches earn a higher class.
  await fallsBack(far.pos.x, far.pos.z, far, /520 m/, nearFar);
  const catches = [rock, wreck, hostile, pebble, friendly, ceres];
  for (let trial = 0; trial < 20; trial++) {
    const body = catches[trial % catches.length];
    const x = body.pos.x + (body === rock ? -17 : (trial % 3) - 1);
    const z = body.pos.z;
    if (trial === 0) assert.ok(Math.abs(pebble.pos.x - x) < Math.abs(rock.pos.x - x));
    if (trial === 19) { move(rock.pos.x, rock.pos.z); draw(); }
    move(x, z);
    if (trial !== 19) {
      draw();
      assert.equal(ui.worldObject.diagnostics().hoverId, body.id);
      assert.equal(card.hidden, false);
      if (body === ceres) {
        assert.equal(hudRoot.querySelector('.sf-woi__name').textContent, 'Ceres Refinery');
        assert.match(meta(), /121 m/);
      }
      if (body === hostile) assert.match(meta(), /Hostile/);
      if (body === friendly) assert.match(meta(), /Ally/);
      assert.equal(scene.mark?.selected.targetId, body.id, JSON.stringify({ trial, pick: main.render.linePointerAcquisition,
        hint: hint(), line: main.player.tether, verdict: main.masslineReleaseVerdict, denial: main.masslineDenial }));
      assert.doesNotMatch(hint(), /ROPE|LET GO/, 'ordinary inspection adds no tether prompt');
      assert.equal(hudRoot.querySelector('.ml2-preview').style.display, 'none');
      assert.equal(hudRoot.querySelector('.ml2-preview-mark').style.display, 'block');
    }
    // The selected-target readout for the rock, as the live presentation state has it.
    const rockLine = () => objectInfoLine(main.entities.get(rock.id), main, main.entities.get(main.playerId), 50);
    const looseRockLine = trial === 0 ? rockLine() : null;
    await press();
    assert.equal(state.player.tether.targetId, body.id, 'trial ' + trial + ' ' + JSON.stringify(denied));
    if (trial === 0) {
      draw();
      const heldRockLine = rockLine();
      assert.equal(heldRockLine, looseRockLine, 'the held rock keeps its work-tool readout');
      assert.doesNotMatch(heldRockLine, /THROW|LET GO/);
      const joint = state.combat.attachments.byId[state.player.tether.attachmentId];
      assert.equal(joint.targetId, rock.id);
      const { x, z } = joint.targetAnchorLocal;
      const lever = Math.hypot(x, z);
      t.diagnostic(`F latched ${rock.data.typeId}, radius ${rock.radius} WU, lever ${lever} WU`);
      assert.ok(lever <= rock.radius, 'the physical joint lies inside the rock');
      move(wreck.pos.x, wreck.pos.z);
      draw();
      assert.equal(ui.worldObject.diagnostics().hoverId, wreck.id);
      assert.doesNotMatch(hint(), /LET GO/, 'hovering another body must not offer to release it');
      const cue = hudRoot.querySelector('.ml2-preview');
      assert.equal(card.hidden, false);
      assert.equal(cue.style.display, 'none');
      assert.equal(scene.mark, null, 'a held load is no acquisition candidate');
      ui.hud = { getFlightTextObstacles: () => [{ x: 520, y: 145, w: 420, h: 430 }] };
      move(rock.pos.x, rock.pos.z);
      draw();
      assert.equal(cue.style.display, 'none');
      assert.equal(card.hidden, true, 'the held rock stays clear under a HUD panel');
      delete ui.hud;
    }
    await release();
  }
  assert.equal(latched.length, 21);
  move(69, 0); // Three pixels to the large rock's edge and five to the pebble.
  draw();
  assert.equal(scene.mark.selected.targetId, rock.id);
  await press();
  assert.equal(state.player.tether.targetId, rock.id);
  await release();
  // The sector sends its own traffic and wrecks while the trials run, and any of them can drift
  // nearer a press than the body under test. The headless view draws only this scene's bodies.
  function clearStrangers() {
    const laidOut = new Set([player.id, ...Object.values(targets).map(body => body.id)]);
    for (const stranger of state.entityList.filter(e => !laidOut.has(e.id))) scene.remove(stranger.id);
  }
  // A press the Line cannot take on the pointed body catches the reachable surface
  // nearest the press instead of refusing (tether-pointer-pick: "F skips a blocked
  // body"). The F mark names that catch before the press; the card stays on the
  // pointed body without refusal words, because nothing was refused.
  async function fallsBack(x, z, pointed, metaText, caught = null) {
    clearStrangers();
    move(x, z);
    draw();
    assert.equal(ui.worldObject.diagnostics().hoverId, pointed?.id ?? null);
    assert.equal(card.hidden, !pointed);
    if (pointed) assert.match(meta(), metaText);
    assert.doesNotMatch(hint(), /BLOCKED|Out of reach|F · ROPE/);
    await flush();
    await turn(1);
    // Carry the worker's preview across the headless harness, which has no combat draw packet.
    main.masslineAcquisition = structuredClone(state.masslineAcquisition);
    draw();
    const marked = scene.mark?.selected.targetId;
    assert.ok(marked != null && marked !== pointed?.id, 'the F mark names the fallback catch');
    if (caught) assert.equal(marked, caught.id);
    const refusals = denied.length;
    await press();
    assert.deepEqual(denied.slice(refusals), []);
    assert.equal(state.player.tether.targetId, marked, 'F catches what its mark named');
    draw();
    assert.equal(card.dataset.refused, '0');
    assert.equal(hudRoot.querySelector('.ml2-preview').style.display, 'none');
    assert.doesNotMatch(hint(), /ROPE|LET GO/);
    await release();
  }
  await fallsBack(behindStation.pos.x, behindStation.pos.z, behindStation, /246 m/, ceres); // Ceres blocks it.
  assert.ok(state.lineProgression.classIndex > 1);
  move(far.pos.x, far.pos.z);
  draw();
  assert.doesNotMatch(hint(), /ROPE|LET GO/);
  assert.equal(scene.mark?.selected.targetId, far.id);
  await press();
  assert.equal(state.player.tether.targetId, far.id, 'the upgraded line now takes the same rock directly');
  await release();
  await fallsBack(rock.pos.x, rock.pos.z + 70, null); // Empty space.
  move(rock.pos.x, rock.pos.z + 38);
  draw();
  assert.equal(scene.mark?.selected.targetId, rock.id, 'the last fallback cannot hide the next pick');
  assert.doesNotMatch(hint(), /ROPE|LET GO/);
  // A Shift-Tab selection does not outrank the surface nearest a canvas miss.
  // (The selection must differ from the catch: a lock on the catch itself stands in for its mark.)
  clearStrangers();
  move(rock.pos.x, rock.pos.z);
  draw();
  await press('Tab', true);
  const selected = state.player.targetId;
  assert.equal(state.player.targetKind, 'object');
  assert.notEqual(selected, nearFar.id);
  await fallsBack(330, 240, null, undefined, nearFar);
  assert.equal(state.player.targetId, selected, 'F leaves the selection alone');
});

test('F on a scaled display ropes through the drawn mark and flashes it', async t => {
  const scene = await pointerScene(t, spawn => ({ rock: spawn('asteroid', 150, -60, 18) }));
  const { targets, canvas, events, dispatch, draw, flush, turn, state, doc, hudRoot, receipts } = scene;
  // Display scaling gives pointermove subpixels; its compatibility mousemove stays on whole pixels.
  for (const [type, clientX, clientY] of [['pointermove', 790.4, 300.6], ['mousemove', 790, 300]]) {
    const event = { type, pointerType: 'mouse', target: canvas, clientX, clientY, movementX: 0, movementY: 0 };
    dispatch(events, event);
    dispatch(canvas, event);
  }
  draw();
  const drawn = scene.mark;
  assert.equal(drawn?.selected.targetId, targets.rock.id);
  const key = { target: doc.body, key: 'KeyF', code: 'KeyF', shiftKey: false, repeat: false, isTrusted: true };
  dispatch(events, { ...key, type: 'keydown', timeStamp: performance.now() });
  assert.equal(hudRoot.querySelector('.ml2-preview-mark').classList.contains('ml2-press-ack'), true,
    'the mark answers the press before the worker does');
  dispatch(events, { ...key, type: 'keyup', timeStamp: performance.now() });
  await flush();
  await turn(2);
  assert.equal(state.player.tether.targetId, targets.rock.id);
  assert.deepEqual(receipts, [drawn.id], 'the worker latched from the drawn mark, not from a fresh pick');
});

test('an offset high-DPI canvas keeps aim, tag and first rope on the displayed wreck during zoom', async t => {
  const scene = await pointerScene(t, spawn => ({
    wreck: spawn('wreck', 132, -40, 18),
    pebble: spawn('asteroid', 104, -40, 6),
  }), 1.5);
  const { canvas, camera, draw, dispatch, events, ui, state, targets: { wreck }, flush } = scene;
  const left = 90, top = 30, width = 1280, height = 720;
  canvas.width = width * 2;
  canvas.height = height * 2;
  canvas.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height });
  draw();
  // Inside the wreck, though closer to the pebble's centre.
  const { x, y } = scene.helpers.worldToScreen({ x: 116, z: -40 });
  for (const type of ['pointermove', 'mousemove']) {
    const event = { type, target: canvas, pointerType: 'mouse', clientX: x + left, clientY: y + top };
    dispatch(events, event);
    dispatch(canvas, event);
  }
  draw();
  assert.equal(ui.worldObject.diagnostics().hoverId, wreck.id);
  assert.equal(scene.mark?.selected.targetId, wreck.id);
  dispatch(events, { type: 'keydown', target: scene.doc.body, code: 'KeyF', key: 'KeyF', repeat: false });
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  camera.position.x -= 36;
  camera.updateMatrixWorld();
  await flush();
  const aim = state.input.aimWorld;
  assert.ok(Math.hypot(aim.x - 116, aim.z + 40) < 1e-5, JSON.stringify(aim));
  assert.equal(state.player.tether.targetId, wreck.id);
  assert.deepEqual(scene.receipts, [scene.mark.id]);
  const columns = { attachmentCapacity: 1, attachments: new Float64Array(COMBAT_DRAW_ATTACHMENT.STRIDE) };
  const view = createCommittedLineView();
  view.apply({ epoch: 1, tick: state.tick, attachments: columns.attachments, attachmentCount: fillCommittedLine(state, columns, 0) });
  assert.equal(view.tether.targetGeneration, wreck.occupantGeneration);
  const end = view.tether.targetAnchor;
  assert.ok(Math.hypot(end.x - wreck.pos.x, end.z - wreck.pos.z) <= wreck.radius + 1e-5);
});

test('F keeps the drawn rock and the presented aim while the camera slides before the next picture', async t => {
  const scene = await pointerScene(t, spawn => ({
    marked: spawn('asteroid', 150, -60, 18),
    other: spawn('asteroid', 150, 60, 18),
  }));
  const { targets, camera, state, move, draw, press, receipts } = scene;
  move(targets.marked.pos.x, targets.marked.pos.z);
  draw();
  const drawn = scene.mark;
  assert.equal(drawn?.selected.targetId, targets.marked.id);
  // Camera follow before the next picture: the same pixel now lies on the other rock, but the
  // glass still shows the marked one. Aim and F both belong to the displayed frame.
  camera.position.z += targets.other.pos.z - targets.marked.pos.z;
  camera.updateMatrixWorld();
  await press();
  assert.ok(Math.abs(state.input.aimWorld.z - targets.marked.pos.z) < 1e-6,
    'the worker aim is the presented ray, not the next camera');
  assert.equal(state.player.tether.targetId, drawn.selected.targetId);
  assert.deepEqual(receipts, [drawn.id]);
});

test('aim and F move to the next body once the next picture is drawn', async t => {
  const scene = await pointerScene(t, spawn => ({
    marked: spawn('asteroid', 150, -60, 18),
    other: spawn('asteroid', 150, 60, 18),
  }));
  const { targets, camera, state, move, draw, press, receipts } = scene;
  move(targets.marked.pos.x, targets.marked.pos.z);
  draw();
  camera.position.z += targets.other.pos.z - targets.marked.pos.z;
  camera.updateMatrixWorld();
  draw();
  assert.equal(scene.mark?.selected.targetId, targets.other.id);
  await press();
  assert.ok(Math.abs(state.input.aimWorld.z - targets.other.pos.z) < 1e-6);
  assert.equal(state.player.tether.targetId, targets.other.id);
  assert.deepEqual(receipts, [scene.mark.id]);
});

test('fire and F pass through a passive radar plate, stop at a real control and never fire into a modal', async t => {
  const scene = await pointerScene(t, spawn => {
    const ship = (name, x, z) => spawn('ship', x, z, 9,
      { team: 1, data: { name, defId: 'ship_kestrel', fittings: [], ai: {}, intent: {} } });
    return {
      plate: ship('Plate', 120, -60),
      control: ship('Control', -150, 80),
    };
  });
  const { state, targets: { plate, control }, doc, hudRoot, events, canvas, move, draw, flush, turn, press, release, denied } = scene;
  const plateEl = hudRoot.appendChild(doc.createElement('div'));
  const controlEl = hudRoot.appendChild(doc.createElement('button'));
  controlEl.closest = selector => String(selector).includes('button') ? controlEl : null;
  const at = body => scene.helpers.worldToScreen({ x: body.pos.x, z: body.pos.z });
  function mouseEdge(type, target, body, button = 0) {
    const { x: clientX, y: clientY } = at(body);
    const event = { type, pointerType: 'mouse', target, clientX, clientY, button,
      buttons: type === 'mousedown' ? 1 : 0, movementX: 0, movementY: 0 };
    scene.dispatch(events, event);
    scene.dispatch(target, event);
  }
  draw();
  // Passive radar plate: the press is transparent to world aim and fire.
  move(plate.pos.x, plate.pos.z, plateEl);
  draw();
  mouseEdge('mousedown', plateEl, plate);
  const nextAim = { ...control.pos };
  move(nextAim.x, nextAim.z, plateEl);
  await flush();
  assert.equal(state.input.fire, true, 'a passive HUD plate does not swallow fire');
  assert.ok(Math.abs(state.input.aimWorld.x - plate.pos.x) < 1e-6
    && Math.abs(state.input.aimWorld.z - plate.pos.z) < 1e-6, 'fire aims at the presented world point under the plate');
  await turn(1);
  assert.ok(Math.abs(state.input.aimWorld.x - nextAim.x) < 1e-6,
    `held fire follows the next mouse sample (${state.input.aimWorld.x} vs ${nextAim.x})`);
  move(plate.pos.x, plate.pos.z, plateEl);
  mouseEdge('mouseup', plateEl, plate);
  await flush();
  await turn(1);
  assert.equal(state.input.fire, false);
  await press();
  assert.equal(state.player.tether.targetId, plate.id, JSON.stringify(denied));
  await release();

  // An actual control owns its press: fire stays off, F still sees the ship underneath.
  move(control.pos.x, control.pos.z, controlEl);
  draw();
  mouseEdge('mousedown', controlEl, control);
  await flush();
  await turn(1);
  assert.equal(state.input.fire, false, 'clicking an interactive control does not fire');
  mouseEdge('mouseup', controlEl, control);
  await flush();
  await press();
  assert.equal(state.player.tether.targetId, control.id, JSON.stringify(denied));
  await release();

  // A modal blocks both fire and F, even over a passive plate.
  scene.main.ui.screenStack.push('pause');
  move(plate.pos.x, plate.pos.z, plateEl);
  draw();
  mouseEdge('mousedown', plateEl, plate);
  await flush();
  await turn(1);
  assert.equal(state.input.fire, false, 'no shot into a modal');
  mouseEdge('mouseup', plateEl, plate);
  await flush();
  const latchedBefore = scene.latched.length;
  await press();
  assert.equal(scene.latched.length, latchedBefore, 'F does not latch into a modal');
  scene.main.ui.screenStack.length = 0;
});

test('the first held canvas press after a card closes reaches the worker before the next frame', async t => {
  const scene = await pointerScene(t, () => ({}));
  const { state, main, canvas, events, dispatch, draw, flush, turn } = scene;
  const edge = (type, target = canvas) => {
    const event = { type, target, pointerType: 'mouse', button: 0, buttons: type === 'mousedown' ? 1 : 0,
      clientX: 775, clientY: 230, movementX: 0, movementY: 0 };
    dispatch(events, event);
    dispatch(target, event);
  };
  draw();
  edge('mousedown');
  await flush();
  assert.equal(state.input.fire, true, 'held shot before the draft');
  main.ui.screenStack.push('pilotCards');
  await flush();
  assert.equal(state.ui.screenStack.length, 1, 'worker still owns card input');
  assert.equal(state.input.fire, false, 'opening the hand retires held fire');
  edge('mouseup');
  await flush();
  // A selection press stays owned by the hand even if it closes on pointerdown.
  const card = scene.doc.createElement('button');
  card.closest = selector => selector.includes('button') ? card : null;
  edge('mousedown', card);
  main.ui.screenStack.length = 0;
  edge('mouseup');
  await flush();
  assert.equal(state.input.fire, false, 'a card dismissal never becomes a shot');
  main.ui.screenStack.push('pilotCards');
  await flush();
  // A keyboard choice closed the overlay between paints. No frame has shipped the close yet.
  main.ui.screenStack.length = 0;
  edge('mousedown');
  await flush();
  await turn(2);
  assert.equal(state.input.fire, true, 'a fresh canvas hold survives the worker UI handoff');
  edge('mouseup');
  await flush();
  await turn(1);
  assert.equal(state.input.fire, false, 'release retires that hold');
});

test('a break retires the old throw grip and admits the next attack without a spare worker tick', async t => {
  const s = await pointerScene(t, spawn => ({ rock: spawn('asteroid', 140, 0, 12) }));
  const { main, state, bus, events, dispatch, canvas, draw, flush, move } = s;
  for (const world of [state, main]) Object.assign(world.run, { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 2 });
  const mouse = (type, button, clientX, clientY) => {
    const event = { type, target: canvas, pointerType: 'mouse', button, buttons: type === 'mousedown' ? (button === 2 ? 2 : 1) : 0,
      clientX, clientY, movementX: 0, movementY: 0 };
    dispatch(events, event);
    dispatch(canvas, event);
  };
  const box = async () => {
    mouse('mousedown', 2, 760, 340);
    mouse('mouseup', 2, 800, 380);
    await flush();
    assert.equal(state.player.telekinesis.phase, 'aim');
  };
  const shoot = async () => {
    mouse('mousedown', 0, 785, 375);
    await flush();
    assert.equal(state.input.fire, true);
    assert.equal(state.input.fireGroup, 1);
    assert.ok(Math.abs(state.input.aimWorld.x - 145) < 1e-6 && Math.abs(state.input.aimWorld.z - 15) < 1e-6);
    mouse('mouseup', 0, 785, 375);
    await flush();
    assert.equal(state.input.fire, false);
  };
  move(140, 0);
  draw();
  await flush();
  await box();
  mouse('mousedown', 0, 657, 361);
  await flush();
  assert.ok(state.player.telekinesis.vectorFrom, 'holding a direction before the hand opens');
  bus.emit('run:transitioned', { phase: 'draft' });
  main.ui.screenStack.push('pilotCards');
  await flush();
  assert.equal(state.player.telekinesis.phase, 'idle');
  main.ui.screenStack.length = 0;
  bus.emit('run:transitioned', { phase: 'wave_intro' });
  mouse('mouseup', 0, 785, 375);
  await flush();
  assert.equal(state.input.fire, false, 'releasing the previous grip cannot shoot');
  assert.equal(state.player.telekinesis.lastCast, null);
  await shoot();
  await box();
  // A pause can start and end without any tick of the frozen simulation.
  bus.emit('sim:pause');
  bus.emit('sim:resume');
  await shoot();
  assert.equal(state.player.telekinesis.phase, 'idle');
});

test('a press on a picked life retired before the worker consumes it never latches the recycled life', async t => {
  const scene = await pointerScene(t, spawn => ({
    marked: spawn('asteroid', 100, -60, 15),
  }));
  const { state, targets: { marked }, spawn, move, draw, events, dispatch, flush, turn, denied, latched } = scene;
  draw();
  move(marked.pos.x, marked.pos.z);
  draw();
  assert.equal(scene.mark?.selected.targetId, marked.id);
  const key = { target: scene.doc.body, key: 'KeyF', code: 'KeyF', repeat: false };
  dispatch(events, { ...key, type: 'keydown' });
  // Replace the picked life with a new occupant of the same id before the worker sees the press.
  scene.remove(marked.id);
  const heir = spawn('asteroid', marked.pos.x, marked.pos.z, 15);
  assert.equal(heir.id, marked.id);
  assert.notEqual(heir.occupantGeneration, marked.occupantGeneration);
  await flush();
  dispatch(events, { ...key, type: 'keyup' });
  await flush();
  await turn(2);
  assert.deepEqual(latched, [], 'the recycled id is never silently latched');
  assert.equal(denied.at(-1)?.reason, 'target-lost');
  assert.equal(denied.at(-1)?.targetId, marked.id);
  assert.equal(state.player.tether.active, false);
});

test('a moving hostile crossing the cursor survives a short camera pan before F', async t => {
  const scene = await pointerScene(t, spawn => ({
    wasp: spawn('ship', 160, 0, 9, {team: 3, data: {ai: { hostileTeams: [1] }}}),
    rock: spawn('asteroid', 60, 42, 9),
  }));
  const { targets, camera, state, move, draw, press } = scene;
  move(160, 0);
  draw();
  assert.equal(scene.mark?.selected?.targetId, targets.wasp.id);
  camera.position.x -= 100;
  camera.updateMatrixWorld();
  draw();
  assert.equal(scene.mark?.selected?.targetId, targets.wasp.id);
  await press();
  assert.equal(state.player.tether.targetId, targets.wasp.id);
});

test('a Wasp crossing a parked pointer takes the mark from a nearby rock and receives F', async t => {
  const scene = await pointerScene(t, spawn => ({
    rock: spawn('asteroid', 160, 25, 9),
    wasp: spawn('ship', 160, -68, 8, { team: 3, data: { ai: { hostileTeams: [1] } } }),
    other: spawn('ship', 130, -26, 8),
  }));
  const { targets, main, move, draw, ui, press, state } = scene;
  main.render.activityFrame = { exactDynamicEntities: [targets.wasp, targets.other] };
  move(160, 0);
  draw();
  assert.equal(scene.mark?.selected.targetId, targets.rock.id, 'the rock offers a near catch');
  const picks = ui.worldObject.diagnostics().picks;
  draw();
  assert.equal(ui.worldObject.diagnostics().picks, picks, 'a stationary crowd reuses one ray');
  for (const z of [-45, -23, -3]) {
    targets.wasp.pos.z = z;
    draw();
  }
  assert.equal(ui.worldObject.diagnostics().hoverId, targets.wasp.id, 'the hand never moved');
  assert.equal(scene.mark?.selected.targetId, targets.wasp.id);
  await press();
  assert.equal(state.player.tether.targetId, targets.wasp.id);
});

test('first F in Swarm follows the foreground nose turning across a rock under a parked mouse', async t => {
  const s = await pointerScene(t, spawn => ({
    rock: spawn('asteroid', 160, 0, 4),
    ship: spawn('ship', 160, 20, 14, { team: 3, data: { ai: { hostileTeams: [1] } } }),
  }));
  const { main, state, targets, ui, move, draw, press, helpers } = s;
  for (const world of [state, main]) Object.assign(world.run, { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 });
  const hull = main.render.meshes.get(targets.ship.id);
  main.render.activityFrame = { exactDynamicEntities: [targets.ship] };
  Object.assign(hull.userData, { presentationOccupantGeneration: targets.ship.occupantGeneration,
    presentationEntityId: targets.ship.id, authoredAssetState: 'authored' });
  hull.geometry = new THREE.BoxGeometry(48, 6, 12);
  const at = helpers.worldToScreen(targets.rock.pos);
  const shown = body => {
    assert.equal(ui.worldObject.pointerSurface(at.x, at.y)?.id, body.id);
    assert.equal(ui.worldObject.diagnostics().hoverId, body.id);
    assert.equal(s.mark?.selected?.targetId, body.id);
  };
  move(160, 0);
  draw();
  shown(targets.rock);
  const picks = ui.worldObject.diagnostics().picks;
  hull.rotation.y = 0.01;
  draw();
  assert.equal(ui.worldObject.diagnostics().picks, picks, 'a subpixel turn reuses the ray');
  for (const angle of [Math.PI / 2, 0, Math.PI / 2]) {
    hull.rotation.y = angle;
    draw();
    shown(angle ? targets.ship : targets.rock);
  }
  await press();
  assert.deepEqual(s.latched, [targets.ship.id]);
  assert.equal(state.player.tether.targetId, targets.ship.id);
});

test('three quick F taps between pictures catch, release and recatch the shown body', async t => {
  const s = await pointerScene(t, spawn => ({
    rock: spawn('asteroid', 160, 0, 9), other: spawn('asteroid', 140, 22, 8),
  }));
  s.draw();
  s.move(160, 0);
  s.draw();
  assert.equal(s.mark?.selected.targetId, s.targets.rock.id);
  for (let i = 0; i < 3; i++) {
    for (const type of ['keydown', 'keyup']) {
      s.dispatch(s.events, { type, target: s.doc.body, key: 'f', code: 'KeyF', repeat: false });
    }
  }
  await s.flush();
  await s.turn(8);
  assert.deepEqual(s.denied, []);
  assert.deepEqual(s.latched, [s.targets.rock.id, s.targets.rock.id]);
  assert.equal(s.state.player.tether.targetId, s.targets.rock.id);
});

test('Swarm marks the drawn light Wasp at the pointer without waiting for a new worker answer', async t => {
  const scene = await pointerScene(t, spawn => ({
    rock: spawn('asteroid', 160, 29, 9),
  }));
  const { main, move, draw, ui, targets } = scene;
  main.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 2 };
  const tick = (z, generation, phase = 0) => {
    const wasp = lightBody({ slot: 256, x: 160, z, radius: 7, phase });
    wasp[1] = generation;
    // The last row in a tight pack passes over the hand. The first ring
    // reaches the pointer's slack but does not cover the cursor.
    const pack = Array.from({ length: 256 }, (_, slot) => {
      const radius = 15 + Math.floor(slot / 16) * 12;
      const angle = slot * Math.PI / 8 + z / 256;
      return lightBody({ slot, x: 160 + radius * Math.cos(angle), z: radius * Math.sin(angle), radius: 5 });
    });
    return lightTick([...pack, wasp]);
  };
  // The new tick has already flown past the hand. The drawn hull is still under it.
  const pair = { slotA: tick(-3, 0), slotB: tick(28, 0), alpha: .1, spanS: 1 / 60 };
  const view = createLightRowView(() => pair);
  Object.assign(main.render, { rowBody: view.body, rowsNear: view.near });
  move(160, 0);
  draw();
  assert.equal(scene.mark?.selected.targetId, 'light:256:0');
  assert.equal(scene.mark.selected.occupantGeneration, 0);
  assert.equal(scene.hint(), '');
  assert.equal(scene.card.hidden, true);
  assert.equal(scene.hudRoot.querySelector('.ml2-preview-mark').style.display, 'block');
  assert.equal(scene.hudRoot.querySelector('.ml2-preview').style.display, 'none');
  assert.equal(ui.worldObject.diagnostics().hoverId, scene.mark.selected.targetId);
  assert.equal(ui.worldObject.pointerPick(800, 360).pickId, scene.mark.selected.targetId);
  assert.equal(ui.worldObject.pointerSurface(800, 360), null, 'a circular catch never steers the gun');
  const picks = ui.worldObject.diagnostics().picks;
  pair.alpha = 1;
  draw();
  assert.equal(scene.mark?.selected.targetId, targets.rock.id, 'the passing Wasp leaves the rock available');
  assert.equal(ui.worldObject.diagnostics().picks, picks, 'a moving row costs no extra mesh ray');
  pair.slotB = tick(0, 3, 5);
  draw();
  assert.equal(scene.mark?.selected.targetId, targets.rock.id, 'a buried life cannot wear the mark');
  pair.slotB = tick(0, 3);
  draw();
  assert.equal(scene.mark?.selected.targetId, 'light:256:3');
  pair.slotB = tick(29, 3);
  move(160, 29);
  draw();
  assert.equal(scene.mark?.selected.targetId, targets.rock.id, 'the solid mesh under the hand is definitive');
});
