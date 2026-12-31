import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimulation } from '../src/core/sim.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { uninstallSimCommandSink } from '../src/core/simLaneCommands.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { PASSAGE_BY_SECTOR, PASSAGE_ENTRY, passageBest, passagePoint } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { LOOK_HEADLIGHT } from '../src/data/lookMoods.js';
import { createChaseCamera } from '../src/render/camera.js';
import { createFlightPlaneProjection } from '../src/render/flightPlaneProjection.js';
import { createPassageView } from '../src/render/flightPassageView.js';
import { capturePresentedCamera } from '../src/render/frameView.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { freezeStaticChildMatrices, freezeStaticTransformRoot } from '../src/render/staticChildMatrices.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';
import { NocturneHeadlightSources } from '../src/render/nocturne/headlightSources.js';
import { actions } from '../src/systems/actions.js';
import { cargo } from '../src/systems/cargo.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { lootShards } from '../src/systems/lootShards.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { mining } from '../src/systems/mining.js';
import { missions } from '../src/systems/missions.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { weapons } from '../src/systems/weapons.js';
import { world } from '../src/systems/world.js';
import { masslineHud } from '../src/ui/masslineHud.js';
import { createWorldObjectInteraction } from '../src/ui/worldObjectInteraction.js';
import { toggleSteeringView } from '../src/ui/racingControls.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';
import { observePassage } from '../src/world/flightPassageRun.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const site = PASSAGE_BY_SECTOR.sector_helios_prime;
const cellKey = site.freightLift.released;
const at = (x, z) => passagePoint(site, x, z);

function screenPoint(camera, pos) {
  const p = new THREE.Vector3(pos.x, pos.y ?? 0, pos.z).project(camera);
  const onScreen = Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1;
  return { x:(1 + p.x) * 640, y:(1 - p.y) * 360, onScreen };
}

// The page owns the screen ray. Only posted inputs reach the simulation,
// which has no camera helper to repair a missing or misprojected edge.
async function pageControls(t, state, registry) {
  let init, receive;
  const wire = [];
  const page = createGameState(42);
  const lane = createSimLaneRuntime({
    state:page, registry:new Map([['ui', registry.get('ui')]]), bus:createBus(), helpers:{},
    flags:{ lane:'worker', sab:false, warnings:[] },
    channelFactory:() => ({
      onMessage(fn) { receive = fn; },
      post(message) {
        if (message.kind === 'init') init = message;
        if (message.kind !== 'clockCommand') return;
        for (const command of message.commands) if (command.t === 'dom') {
          const event = structuredClone(command.p.d);
          wire.push(event);
          registry.get('input').ingestLaneDomEvent(event);
        }
      },
      terminate() {},
    }),
  });
  t.after(() => lane.close());
  const lean = createLeanWorkerHarness({ init, host:null });
  receive({ kind:'ready', seq:init.seq, leanTransport:lean.ready });
  await lane.readyPromise;
  // The in-process simulation keeps its own writes, just like the worker.
  uninstallSimCommandSink();
  Object.assign(page, { mode:'flight', timeScale:1, playerId:state.playerId, entities:state.entities,
    player:state.player, camera:state.camera, render:state.render, settings:state.settings, run:state.run, input:state.input });
  lane.runner.setClockActive(true);
  return { wire, frame:() => lane.runner.prepareWithoutAdvance(), submit() {
    page.tick = state.tick;
    page.simTime = state.simTime;
    capturePresentedCamera(page);
  } };
}

// Submit the packaged steel triangles. A surrogate box can hide a clamp
// the real mesh leaves visible, or let the pointer slip between real ribs.
async function crane(row) {
  const arm = new THREE.Group();
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const file = await io.read('assets/ships/release/parts/places/' + row.data.placeId + '.glb');
  for (const node of file.getRoot().listNodes()) for (const p of node.getMesh()?.listPrimitives() || []) {
    const a = p.getAttribute('POSITION'), xyz = [];
    for (let i = 0; i < a.getCount(); i++) xyz.push(...a.getElement(i, []));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    g.setIndex(new THREE.BufferAttribute(p.getIndices().getArray(), 1));
    g.applyMatrix4(new THREE.Matrix4().fromArray(node.getWorldMatrix()));
    arm.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side:THREE.DoubleSide })));
  }
  const scale = site.bars[0][3] / new THREE.Box3().setFromObject(arm).getSize(new THREE.Vector3()).x;
  for (const mesh of arm.children) mesh.scale.setScalar(scale);
  arm.rotation.y = -row.rot;
  arm.position.set(row.pos.x, 0, row.pos.z);
  return arm;
}

async function run(t, keyCode, { targetX = 4, burst = false, dir = 1 } = {}) {
  const clock = globalThis.performance;
  const { doc, restore } = installDom();
  t.after(restore);
  t.after(resetWorldFrame);
  globalThis.performance = clock;
  const canvas = doc.createElement('canvas');
  canvas.id = 'gl-canvas';
  doc.body.appendChild(canvas);
  canvas.getBoundingClientRect = () => ({ left:0, top:0, width:1280, height:720, right:1280, bottom:720 });
  const events = doc.createElement('div');
  const documentEvents = doc.createElement('div');
  doc.addEventListener = documentEvents.addEventListener.bind(documentEvents);
  doc.removeEventListener = documentEvents.removeEventListener.bind(documentEvents);
  const dispatch = (node, e) => { for (const fn of node._listeners.get(e.type) || []) fn(e); };
  Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout, performance:clock, PointerEvent:Event,
    requestAnimationFrame, cancelAnimationFrame, getComputedStyle,
    addEventListener:events.addEventListener.bind(events), removeEventListener:events.removeEventListener.bind(events) });
  const project = createFlightPlaneProjection();
  const helpers = burst ? {} : { raycastToPlane:(ndc, out) => project(camera, ndc, null, out, true) };
  const order = [input, actions, flightV3, physics, weapons, combat, tetherGameplay, masslineThrow, collisionConsequences, lootShards, mining];
  const sim = createSimulation({ seed:42, systems:[...order, cargo, world, { name:'ui' }], updateOrder:order, helpers });
  const { state, registry, bus } = sim;
  t.after(() => {
    registry.get('ui').worldObject?.destroy();
    registry.get('physics')._disableSg02DynamicAuthority();
    sim.dispose();
  });
  state.mode = 'flight';
  state.run = { kind:'adventure' };
  Object.assign(state.settings.gameplay, { physicsBackend:'rapier-dynamic', steeringView:'racing',
    steeringViewChosen:true, controlScheme:'pilot' });
  state.camera.viewMix = 1;
  state.world.currentSectorId = site.sectorId;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const pilot = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer:true, team:0, player:state.player, factionId:'faction_free',
    pos:dir > 0 ? { ...site.entry } : at(0, -PASSAGE_ENTRY + 38), rot:site.rot + dir * Math.PI / 2,
    fittings:fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = pilot.id;
  materializePassage(owner, SECTORS.find(s => s.id === site.sectorId), active);
  const foe = burst ? sim.spawn(makeEnemySpawnSpec('corsair_raider', 10, at(72, 745), { startedTick:state.tick })) : null;
  bus.flush();
  assert.equal(await registry.get('physics').prepareBackend(state, { reset:true }), true);
  const row = state.world.dressing.rows.find(r => r.data.passageKeel);
  const arm = await crane(row);
  const scene = new THREE.Scene();
  scene.add(arm);
  freezeStaticChildMatrices(arm);
  freezeStaticTransformRoot(arm);
  const meshes = new Map([[row.id, arm]]);
  const rig = createChaseCamera(state, { innerWidth:1280, innerHeight:720 });
  const camera = rig.obj;
  const lamp = new THREE.SpotLight(LOOK_HEADLIGHT.colorHex, 0, LOOK_HEADLIGHT.range, LOOK_HEADLIGHT.angle, LOOK_HEADLIGHT.penumbra);
  Object.assign(state.render, { camera, scene, canvas, meshes, worldSubmittedFrames:1, nocturne:{ playerHeadlight:lamp } });
  const view = createPassageView(scene, state, { _meshes:meshes });
  t.after(() => view.dispose());
  const objects = registry.get('ui').worldObject = createWorldObjectInteraction(registry.ctx);
  const keys = registry.get('input');
  const page = burst ? await pageControls(t, state, registry) : null;
  const key = (code, down) => {
    if (!page) return keys.ingestLaneDomEvent(down ? flightKeyDownDescriptor(state, { code }) : flightKeyUpDescriptor({ code }));
    const e = { type:down ? 'keydown' : 'keyup', code, key:code, target:doc.body, repeat:false,
      preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
    dispatch(documentEvents, e);
    dispatch(events, e);
  };
  const z = () => dir * ((pilot.pos.z - row.pos.z) * site.cos - (pilot.pos.x - row.pos.x) * site.sin);
  function step() {
    sim.step();
    observePassage(state, bus);
    const history = { count:1, ticks:[{ tick:state.tick, simTime:state.simTime, rate:1 }] };
    rig.follow(beginWorldFrame({ wallDt:1/60, presentedS:state.simTime, history }), 1, pilot.pos);
    if (page) {
      camera.updateMatrixWorld(true);
      state.render.worldSubmittedFrames++;
      capturePresentedCamera(state);
      page.submit();
    }
  }
  const hits = [], impacts = [];
  bus.on('projectile:hit', e => hits.push(e));
  bus.on('physics:impact', e => { if (e.aId === pilot.id || e.bId === pilot.id) impacts.push(e); });
  rig.snapToPlayer();
  beginWorldFrame({ presentedS:0, jumped:true });
  key(keyCode, true);
  for (let i = 0; i < 240 && z() < -152; i++) {
    if (i === 75) key(keyCode, false);
    step();
  }
  camera.updateMatrixWorld(true);
  const headlights = new NocturneHeadlightSources(new NocturneRegistry(), { capacity:1 });
  headlights.update(state, 1/60, { toLocal:(p, out) => Object.assign(out, p) }, { meshes });
  const { source } = headlights.rows[0];
  assert.ok(source.enabled);
  lamp.position.copy(source.position);
  lamp.target.position.copy(source.target);
  lamp.intensity = source.intensity;
  view.frame();
  scene.updateMatrixWorld(true);
  const jaws = arm.children.filter(c => c.name === 'Freight Lift fuel latch');
  assert.equal(jaws.length, 2);
  const spot = { ...at(targetX, 0), y:-row.data.passageKeel - .4 };
  let cursor = screenPoint(camera, spot);
  assert.ok(cursor.onScreen);
  const mouse = (type, point = cursor) => {
    cursor = point;
    const e = { type, target:canvas, clientX:Math.round(point.x), clientY:Math.round(point.y), movementX:0, movementY:0, button:0 };
    if (type === 'mousemove') dispatch(canvas, { ...e, type:'pointermove', pointerType:'mouse' });
    dispatch(events, e); dispatch(canvas, e);
    return e;
  };
  const { clientX, clientY } = mouse('mousemove');
  if (!page) objects.pointerPick(clientX, clientY);
  const light = jaws[0].material.emissive.r;
  lamp.intensity = 0;
  view.frame();
  assert.equal(jaws[0].material.emissive.r, 0);
  lamp.intensity = source.intensity;
  lamp.target.position.copy(source.position).multiplyScalar(2).sub(source.target);
  view.frame();
  assert.equal(jaws[0].material.emissive.r, 0);
  lamp.target.position.copy(source.target);
  view.frame();
  assert.equal(jaws[0].material.emissive.r, light);
  mouse('mousedown');
  const contact = { ...objects.pointerSurface(clientX, clientY) };
  assert.equal(contact.id, row.id);
  if (page) {
    const press = page.wire.find(e => e.type === 'mousedown');
    assert.equal(press.cursorWorld.pickId, row.id);
    const projection = page.wire.findLast(e => e.type === 'cursorProjection');
    for (const p of [press.cursorWorld, projection]) {
      assert.deepEqual([p.x, p.y, p.z], [contact.x, contact.y, contact.z]);
      const pixel = screenPoint(camera, p);
      assert.ok(Math.hypot(pixel.x - clientX, pixel.y - clientY) < .01);
    }
    assert.ok(Math.hypot(projection.tetherPointer.x - contact.x, projection.tetherPointer.z - contact.z)
      > 2 * site.freightLift.latchHalfDepth, 'the deck ray would miss the latch');
  }
  step();
  if (page) {
    const { aimWorld, pointerScreen } = state.input;
    assert.deepEqual([aimWorld.x, aimWorld.y, aimWorld.z], [contact.x, contact.y, contact.z]);
    assert.deepEqual([pointerScreen.x, pointerScreen.y], [clientX, clientY]);
  }
  const shot = state.entityList.find(e => e.type === 'projectile');
  const shotY = shot.vel.y;
  for (let i = 0; i < 40; i++) {
    if (i === (burst ? 19 : 0)) mouse('mouseup');
    if (page && i < 19) {
      // Keep the mouse on the latch as the ship moves underneath it.
      mouse('mousemove', screenPoint(camera, spot));
      objects.presentLinePointer();
      page.frame();
    }
    step(); view.frame();
  }
  assert.ok(burst ? hits.length > 1 : hits.length === 1, `${hits.length} contacts`);
  const hit = hits[0].receipt;
  assert.equal(hit.surfaceId, row.id);
  assert.equal(hit.material, 'prop');
  const pods = state.entityList.filter(e => e.data?.commodityId === 'cmdty_fuel_cells');
  assert.ok(pods.length <= 1);
  return { state, pilot, row, light, contact, shotY, jaws, hit, pod:pods[0], step, key, mouse, page, bus, z, impacts, foe, camera, ctx:registry.ctx };
}

test('a stock Freight Lift dive frees one live fuel pod to catch, carry home or throw', async t => {
  const { state, pilot, row, light, contact, shotY, jaws, hit, pod, step, key, mouse, page, bus, z, impacts, foe, camera, ctx } =
    await run(t, 'KeyW', { burst:true });
  assert.ok(light > .25);
  assert.ok(contact.y < -row.data.passageKeel && shotY > 0);
  assert.equal(hit.normal.y, -1);
  assert.ok(hit.point.y < -row.data.passageKeel);
  assert.equal(state.story.flags[cellKey], true);
  assert.deepEqual(jaws.map(j => j.position.x), [-11, 11]);
  assert.equal(jaws[0].material.emissive.r, 0);
  assert.ok(pod?.alive);
  assert.equal(pod.type, 'payload');
  assert.equal(pod.data.amount, site.freightLift.fuelCells);
  assert.equal(pod.data.volatileClass, 'explosive');
  assert.equal(pod.data.originId, site.id);
  assert.ok(!state.player.cargo.items.cmdty_fuel_cells);
  assert.ok(pod.flags.persistent);
  const saved = Object.assign(Object.create(missions), ctx).serialize();
  const resumed = createGameState(42);
  Object.assign(Object.create(missions), ctx, { state:resumed }).deserialize(JSON.parse(JSON.stringify(saved)));
  assert.equal(resumed.story.flags[cellKey], true);
  for (let i = 0; i < 160 && z() < 32; i++) step();
  const bottle = createVisualFactory().build(pod);
  bottle.position.copy(pod.pos);
  bottle.rotation.y = -pod.rot;
  state.render.scene.add(bottle);
  state.render.meshes.set(pod.id, bottle);
  state.render.scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const grab = screenPoint(camera, pod.pos);
  assert.ok(grab.onScreen && Math.abs(grab.x - 640) < 512 && Math.abs(grab.y - 360) < 288);
  mouse('mousemove', grab);
  const hud = Object.create(masslineHud);
  hud.init({ state, registry:ctx.registry, helpers:{ worldToScreen:pos => screenPoint(camera, pos) } });
  t.after(() => hud.destroy());
  hud.update(1/60, state);
  const mark = hud.paintSubmittedLineMark(state);
  assert.equal(mark?.selected?.status, 'ready');
  assert.equal(mark.selected.targetId, pod.id);
  state.render.getSubmittedLineMark = () => mark;
  page.frame();
  function tapF() {
    key('KeyF', true);
    step();
    key('KeyF', false);
    step();
  }
  tapF();
  const press = page.wire.find(e => e.type === 'keydown' && e.code === 'KeyF');
  delete state.render.getSubmittedLineMark;
  assert.ok(press.tetherPreview.submittedPicture);
  assert.deepEqual(press.tetherPreview, mark);
  assert.equal(press.cursorWorld.pickId, pod.id);
  assert.equal(press.cursorWorld.pickGeneration, pod.occupantGeneration);
  assert.equal(state.player.tether.targetId, pod.id);
  for (let i = 0; i < 300 && z() < 250; i++) step();
  assert.ok(passageBest(state, site, 'dive') > 0);
  assert.equal(toggleSteeringView(state, bus), true);
  for (let i = 0; i < 140; i++) step();
  assert.equal(pilot.pos.y, 0);
  assert.equal(pod.pos.y, 0);
  assert.equal(state.player.tether.targetId, pod.id);
  assert.equal(pilot.hull, pilot.hullMax);
  assert.ok(impacts.every(e => e.aId === pod.id || e.bId === pod.id), 'no steel strike');
  assert.ok(!pod.data.volatileDetonated);
  const slams = [];
  bus.on('cargo:volatileSlam', e => slams.push(e));
  tapF();
  assert.ok(!state.player.tether.active);
  for (let i = 0; i < 95 && !slams.length; i++) step();
  assert.equal(slams.length, 1);
  assert.equal(slams[0].podId, pod.id);
  assert.ok(slams[0].thrownFuse && slams[0].appliedImpulse > 0);
  step();
  assert.ok(Math.hypot(foe.vel.x, foe.vel.z) > 1, 'the released pod actually throws the Corsair');
});

test('the same shot from over the crane hits steel', async t => {
  const { state, pilot, row, light, contact, shotY, jaws, hit, pod, bus, z, step, impacts } = await run(t, 'KeyS');
  assert.equal(light, 0);
  assert.ok(contact.y > -row.data.passageKeel && shotY < 0);
  assert.equal(hit.normal.y, 0);
  assert.ok(hit.point.y > -row.data.passageKeel);
  assert.equal(state.story.flags[cellKey], undefined);
  assert.ok(jaws.every(j => j.position.x === 0));
  assert.ok(!pod);
  for (let i = 0; i < 120 && z() < 0; i++) step();
  assert.ok(z() >= 0 && z() < 3);
  assert.equal(toggleSteeringView(state, bus), true);
  for (let i = 0; i < 175; i++) step();
  assert.equal(pilot.pos.y, 0);
  assert.deepEqual(impacts, []);
});

test('striking steel beside the lit latch from below leaves the pod in its cradle', async t => {
  const { state, row, hit, pod } = await run(t, 'KeyW', { targetX:29 });
  assert.ok(Math.abs((hit.point.x - row.pos.x) * site.cos + (hit.point.z - row.pos.z) * site.sin) > site.freightLift.latchHalfWidth);
  assert.equal(state.story.flags[cellKey], undefined);
  assert.ok(!pod);
});

test('a reverse dive feeds the pod ahead of the bow, with time to leave it or take the line', async t => {
  const { hit, pod, z, step, camera, impacts } = await run(t, 'KeyW', { dir:-1 });
  assert.equal(hit.normal.y, -1);
  assert.ok(pod?.alive);
  let frames = 0;
  for (let i = 0; i < 180 && z() < 250; i++) {
    step();
    if (z() < 32) continue;
    camera.updateMatrixWorld(true);
    const p = new THREE.Vector3().copy(pod.pos).project(camera);
    if (Math.abs(p.x) < .85 && Math.abs(p.y) < .85 && Math.abs(p.z) < 1) frames++;
  }
  assert.ok(frames > 60, 'more than a second in reach and inside the frame');
  assert.ok(!pod.data.volatileDetonated);
  assert.deepEqual(impacts, []);
});

test('the worker sends the crane and the spent latch to the page', async t => {
  const { workerIntentLane } = await import('./helpers/workerIntentLane.mjs');
  const { page, worker, flush } = await workerIntentLane(t);
  const { state, registry, runtime } = worker;
  state.mode = page.state.mode = 'flight';
  state.world.currentSectorId = site.sectorId;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const ship = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer:true, player:state.player, team:0, pos:at(0, PASSAGE_ENTRY),
  }));
  state.playerId = ship.id;
  materializePassage(owner, SECTORS.find(s => s.id === site.sectorId), active);
  state.story.flags[cellKey] = true;
  // The story and dressing domains follow a slower cadence than moving hulls.
  for (let i = 0; i < 20 && (!page.state.story.flags[cellKey] || !page.state.world.activeSector?.dressing); i++) await flush();
  const ref = active.dressing.find(d => d.passageId === site.id);
  assert.equal(page.state.entities.get(ref.id)?.data?.passageId, site.id);
  const scene = new THREE.Scene(), arm = new THREE.Group();
  scene.add(arm);
  const view = createPassageView(scene, page.state, { _meshes:new Map([[ref.id, arm]]) });
  t.after(() => view.dispose());
  view.frame();
  assert.deepEqual(arm.children.map(j => j.position.x), [-11, 11]);
  view.dispose();
  assert.equal(arm.children.length, 0);
});
