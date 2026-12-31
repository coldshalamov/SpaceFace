// The sustained-fire cases use world aim in a stock Hornet. The two throws
// use screen pixels with the same party, in the first starter and the Hornet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openingFlight } from './helpers/swarmOpeningFlight.mjs';
import { SWARM_DEFAULT_HULL_ID } from '../src/ui/crucibleLaunch.js';
import { CRUCIBLE_RUPTURE, firePotDamage } from '../src/data/redBarrel.js';
import { PL66_DETONATED_EVENT } from '../src/systems/plants/pl66RedBarrels.js';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { uninstallSimCommandSink } from '../src/core/simLaneCommands.js';
import { spillCrateSteel } from '../src/render/foundrySpillCrate.js';
import { createChaseCamera } from '../src/render/camera.js';
import { buildInductionCrucibleVisual } from '../src/render/vfx/hazardFireVfx.js';
import { fitPackagedGroup } from '../src/render/visualFactory.js';
import { packagedPropSpec } from '../src/render/visualOverrides.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import { masslineHud } from '../src/ui/masslineHud.js';
import { createWorldObjectInteraction } from '../src/ui/worldObjectInteraction.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

for (const big of [false, true]) test((big ? 'Big swarm' : 'Swarm') + ' can use the first Crucible from the Hornet starting seat', async t => {
  const { state, bus, pilot, aimAt, hold, up, send, step, close } = await openingFlight({ production: true, big });
  t.after(close);
  const pot = state.entityList.find(e => e.alive && e.data?.hazardTotemSpot === 'fire_wing_west');
  assert.ok(pot, 'west pot in the court');
  const initialGap = Math.hypot(pot.pos.x - pilot.pos.x, pot.pos.z - pilot.pos.z);
  assert.ok(initialGap > CRUCIBLE_RUPTURE.safeTow && initialGap < CRUCIBLE_RUPTURE.radius,
    'the pilot starts in the shove ring, outside the band where their own blast hurts');
  const aim = () => aimAt(pot.pos);
  const bursts = [], cracks = [], hits = [];
  let shots = 0, intercepted = 0, hurt = 0;
  bus.on(PL66_DETONATED_EVENT, e => { if (e.barrelId === pot.id) bursts.push(e); });
  bus.on('combat:damage', e => {
    if (e.targetId === pot.id && e.attackerId === pilot.id) hits.push(state.tick);
    if (e.targetId === pilot.id) hurt += (e.shieldDamage || 0) + (e.hullDamage || 0);
  });
  bus.on('audio:cue', e => { if (e.id === 'sfx_crucible_crack') cracks.push(state.tick); });
  bus.on('combat:fire', e => { if (e.ownerId === pilot.id) shots++; });
  bus.on('projectile:hit', e => {
    if (e.ownerId === pilot.id && String(e.targetId).startsWith('light:')) intercepted++;
  });
  const start = state.tick;
  hold('KeyF', pot.pos);
  step();
  up('KeyF');
  step();
  assert.equal(state.player.tether?.targetId, pot.id, 'the marked pot wins the catch');
  send({ type: 'mousedown', button: 0, cursorWorld: aim() });
  for (let i = 0; i < 300 && pot.alive; i++) {
    aim();
    step();
  }
  send({ type: 'mouseup', button: 0 });
  t.diagnostic(JSON.stringify({ ticks: state.tick - start, initialGap, shots, intercepted,
    hitTicks: hits, damage: firePotDamage(pot), crackTicks: cracks }));
  assert.ok(hits.length > 1, 'the pilot has a chance to stop firing after the crack');
  assert.equal(cracks.length, 1);
  assert.equal(bursts.length, 1);
  assert.equal(bursts[0].cause, 'shot');
  assert.ok(cracks[0] < hits.at(-1));
  assert.equal(bursts[0].blastRadius, CRUCIBLE_RUPTURE.radius);
  step(); // the queued blast reaches physics
  const dx = pilot.pos.x - bursts[0].pos.x, dz = pilot.pos.z - bursts[0].pos.z;
  const outward = (pilot.vel.x * dx + pilot.vel.z * dz) / Math.hypot(dx, dz);
  assert.ok(outward > 25, 'even at rest a shot can sling the pilot free');
  assert.equal(hurt, 0, 'the shove leaves the hull and shield intact');
});

// Shooting overhead, a near miss on F and a real release. Only the page knows
// the camera and meshes. The production Swarm schedule sees the posted inputs.
const width = 1280, height = 720;

// Use the release triangles, including the lip around the animated melt. The
// authored pot sits upright at Y=0 after its diameter fit (visualOverrides).
async function crucible(t, target) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const file = await io.read('assets/ships/release/parts/' + packagedPropSpec(target).file);
  const steel = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const node of file.getRoot().listNodes()) for (const part of node.getMesh()?.listPrimitives() || []) {
    const position = part.getAttribute('POSITION');
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position.getArray(), 3, position.getNormalized()));
    if (part.getIndices()) geometry.setIndex(new THREE.BufferAttribute(part.getIndices().getArray(), 1));
    const leaf = new THREE.Mesh(geometry, material);
    leaf.applyMatrix4(new THREE.Matrix4().fromArray(node.getWorldMatrix()));
    steel.add(leaf);
  }
  fitPackagedGroup(steel, target.radius);
  steel.position.y = 0;
  const root = buildInductionCrucibleVisual(target, new THREE.Group().add(steel));
  t.after(() => {
    root.userData.disposeOwned();
    material.dispose();
    for (const leaf of steel.children) leaf.geometry.dispose();
  });
  return root;
}

async function controls(t, flight, target, root) {
  const clock = performance;
  const { doc, restore } = installDom();
  t.after(restore);
  t.after(resetWorldFrame);
  globalThis.performance = clock;
  const canvas = doc.createElement('canvas');
  canvas.id = 'gl-canvas';
  doc.body.appendChild(canvas);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height });
  const events = doc.createElement('div'), keys = doc.createElement('div');
  doc.addEventListener = keys.addEventListener.bind(keys);
  doc.removeEventListener = keys.removeEventListener.bind(keys);
  Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout, performance: clock, PointerEvent: Event,
    requestAnimationFrame, cancelAnimationFrame, getComputedStyle,
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
  const send = (node, e) => { for (const listener of node._listeners.get(e.type) || []) listener(e); };
  const key = (code, down) => {
    const e = { type: down ? 'keydown' : 'keyup', code, key: code, target: doc.body, repeat: false,
      preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
    send(keys, e); send(events, e);
  };
  const mouse = (type, { x, y }) => {
    const e = { type, target: canvas, clientX: x, clientY: y, movementX: 0, movementY: 0, button: 0, pointerType: 'mouse' };
    send(events, e); send(canvas, e);
    // A physical mouse sends both. Hover samples pointermove, the worker
    // deliberately takes the subsequent whole-pixel mousemove when up.
    if (type === 'pointermove') send(events, { ...e, type: 'mousemove' });
  };

  const state = createGameState(73311), bus = createBus();
  const ui = {}, hud = Object.create(masslineHud);
  const registry = new Map([['ui', ui], ['masslineHud', hud]]);
  const wire = [];
  let receive, init;
  const lane = createSimLaneRuntime({
    state, registry, bus, helpers: {}, flags: { lane: 'worker', sab: false, warnings: [] },
    channelFactory: () => ({
      onMessage(fn) { receive = fn; },
      post(message) {
        if (message.kind === 'init') init = message;
        if (message.kind !== 'clockCommand') return;
        for (const command of message.commands) if (command.t === 'dom') {
          const event = structuredClone(command.p.d);
          wire.push(event);
          flight.send(event);
        }
      },
      terminate() {},
    }),
  });
  t.after(() => lane.close());
  const lean = createLeanWorkerHarness({ init, host: null });
  receive({ kind: 'ready', seq: init.seq, leanTransport: lean.ready });
  await lane.readyPromise;
  uninstallSimCommandSink();
  // The two ends share the live read model in this in-process test. Camera,
  // pointer, pick, and submitted mark belong exclusively to the page.
  const sim = flight.state;
  for (const k of ['mode', 'playerId', 'player', 'entities', 'entityList', 'combat', 'settings', 'run', 'input']) state[k] = sim[k];
  state.timeScale = 1;
  const rig = createChaseCamera(state, window), camera = rig.obj;
  // The neighbouring crate competes for this pixel with its real steel faces.
  const crate = sim.entityList.find(e => e.alive && e.data?.propRole === 'spill_crate');
  const cage = new THREE.Group();
  const steel = new THREE.Mesh(spillCrateSteel(crate.radius), new THREE.MeshBasicMaterial());
  cage.add(steel);
  t.after(() => { steel.geometry.dispose(); steel.material.dispose(); });
  const scene = new THREE.Scene().add(root, cage);
  const meshes = new Map([[target.id, root], [crate.id, cage]]);
  let mark = null;
  Object.assign(state.render, { camera, canvas, meshes, scene, worldSubmittedFrames: 0, getSubmittedLineMark: () => mark });
  const worldToScreen = (pos, out = {}) => {
    const p = new THREE.Vector3(pos.x, pos.y || 0, pos.z).project(camera);
    return Object.assign(out, { x: (1 + p.x) * width / 2, y: (1 - p.y) * height / 2,
      onScreen: Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1 });
  };
  const ctx = { state, registry, bus, helpers: { worldToScreen } };
  ui.worldObject = createWorldObjectInteraction(ctx);
  hud.init(ctx);
  t.after(() => { hud.destroy(); ui.worldObject.destroy(); });
  lane.runner.setClockActive(true);
  state.mode = 'loading';
  rig.follow({ gameDt: 0, steerDt: 0, wallDt: 0, wallNowMs: 0 }, 1);
  state.mode = 'flight';
  beginWorldFrame({ presentedS: sim.simTime, jumped: true });
  function draw() {
    state.tick = sim.tick;
    state.simTime = sim.simTime;
    state.masslineAcquisition = sim.masslineAcquisition;
    const history = { count: 1, ticks: [{ tick: sim.tick, simTime: sim.simTime, rate: 1 }] };
    rig.follow(beginWorldFrame({ wallDt: 1 / 60, presentedS: sim.simTime, history }), 1, flight.pilot.pos);
    root.position.set(target.pos.x, target.pos.y || 0, target.pos.z);
    root.rotation.y = -target.rot;
    cage.position.set(crate.pos.x, crate.pos.y || 0, crate.pos.z);
    cage.rotation.y = -crate.rot;
    cage.visible = crate.alive;
    camera.updateMatrixWorld(true);
    scene.updateMatrixWorld(true);
    state.render.worldSubmittedFrames++;
    hud.update(1 / 60, state);
    mark = hud.paintSubmittedLineMark(state, mark);
    lane.runner.prepareWithoutAdvance();
  }
  function meltPixel() {
    const melt = root.userData.hazardCrucible.melt;
    const local = new THREE.Matrix4();
    melt.getMatrixAt(0, local);
    const p = worldToScreen(new THREE.Vector3().setFromMatrixPosition(local).applyMatrix4(melt.matrixWorld));
    assert.ok(p.onScreen);
    return { x: Math.round(p.x), y: Math.round(p.y) };
  }
  const ray = new THREE.Raycaster();
  function hit({ x, y }) {
    ray.setFromCamera({ x: x / width * 2 - 1, y: 1 - y / height * 2 }, camera);
    return ray.intersectObjects(scene.children, true)[0];
  }
  return { draw, mouse, key, wire, hit, meltPixel, mark: () => mark, ui };
}

// Each nose has a different gun and each tow takes a different arc.
const pilots = [
  { name: 'Hitch', hullId: SWARM_DEFAULT_HULL_ID, gun: 'wpn_pulse_laser_s', rounds: 2,
    fireUntil: 15, grab: 28, go: 33, turn: 'KeyA', release: 93 },
  { name: 'Hornet', hullId: 'ship_hornet', gun: 'wpn_autocannon_s', rounds: 1,
    fireUntil: 6, grab: 23, go: 27, turn: 'KeyD', release: 112 },
];

// Shooting alone used to start the fast camera dive. The same stationary
// pixel then caught the rock behind the pilot, even with two hits on the pot.
const casts = [
  ...pilots,
  ...[0, 58].map(wait => ({ ...pilots[0], wait })),
];
for (const play of casts) test(play.wait == null
  ? play.name + ' can shoot the visible melt, catch just outside the rim and sling it'
  : 'Hitch fires and catches without moving the pointer ' + (play.wait ? 'mid-dive' : 'on arrival'), async t => {
  const still = play.wait != null;
  const { hullId, gun, rounds, fireUntil, grab, go, turn, release } = play;
  const flight = await openingFlight({ production: true, seed: 73311, hullId });
  t.after(flight.close);
  const { state, pilot, bus } = flight;
  const pot = state.entityList.find(e => e.alive && e.data?.hazardTotemSpot === 'fire_wing_west');
  assert.equal(pilot.data.defId, hullId);
  assert.equal(pilot.data.weapons[0].defId, gun);
  const root = await crucible(t, pot);
  const page = await controls(t, flight, pot, root);
  let shots = 0, cracks = 0, hurt = 0, paid = 0, cut, burst, fling;
  bus.on('combat:fire', e => { if (e.ownerId === pilot.id) shots++; });
  bus.on('audio:cue', e => { if (e.id === 'sfx_crucible_crack') cracks++; });
  bus.on('combat:damage', e => { if (e.targetId === pilot.id) hurt += (e.hullDamage || 0) + (e.shieldDamage || 0); });
  bus.on('tether:cut', e => { if (e.targetId === pot.id) cut = state.tick; });
  bus.on('massline:throw', e => { fling = e; });
  bus.on(PL66_DETONATED_EVENT, e => {
    if (e.barrelId === pot.id) burst = { cause: e.cause, tick: state.tick };
  });
  bus.on('run:awarded', e => { if (e.reason === 'kill' && cut) paid++; });
  let shot, near, pictured;
  for (let i = 0; i < (play.wait || 0); i++) { page.draw(); flight.step(); }
  for (let i = 0; i < 220 && (!burst || state.tick - burst.tick < 7); i++) {
    if (i <= release + 1) page.draw();
    if (i === 1) page.mouse('pointermove', page.meltPixel());
    if (i === 2) {
      shot = page.meltPixel();
      assert.equal(page.hit(shot)?.object.name, 'crucible-melt', 'the shot goes into the visible opening');
      page.mouse('pointermove', shot);
      page.mouse('mousedown', shot);
    }
    if (i === fireUntil) page.mouse('mouseup', shot);
    if (!still && i === grab - 1) {
      near = page.meltPixel();
      let clear = 0;
      while (near.x > 0 && clear < 4) {
        near.x--;
        clear = page.hit(near) ? 0 : clear + 1;
      }
      assert.equal(clear, 4);
      page.mouse('pointermove', near);
    }
    if (i === grab) {
      const damage = firePotDamage(pot);
      pictured = page.mark();
      t.diagnostic(JSON.stringify({ shot, near, shots, damage, cracks, mark: pictured?.selected }));
      assert.equal(shots, rounds);
      assert.equal(cracks, 1);
      assert.ok(damage >= CRUCIBLE_RUPTURE.primeDamage && damage < CRUCIBLE_RUPTURE.burstDamage);
      assert.ok(!state.player.tether?.active);
      if (still) {
        const melt = page.meltPixel();
        t.diagnostic(JSON.stringify({ shot, melt, moved: Math.hypot(melt.x - shot.x, melt.y - shot.y) }));
        assert.ok(page.hit(shot), 'the visible casing is still under the original mouse pixel');
        assert.equal(page.ui.worldObject.pointerSurface(shot.x, shot.y)?.id, pot.id);
      } else {
        assert.equal(page.ui.worldObject.pointerSurface(near.x, near.y), null);
      }
      assert.equal(pictured?.selected?.targetId, pot.id);
      assert.equal(pictured.selected.status, 'ready');
      page.key('KeyF', true);
    }
    if (i === grab + 1) {
      page.key('KeyF', false);
      const press = page.wire.find(e => e.type === 'keydown' && e.code === 'KeyF');
      assert.deepEqual(press.tetherPreview, pictured);
      assert.equal(press.tetherPreview.submittedPicture, true);
      assert.equal(press.tetherPreview.selected.occupantGeneration, pot.occupantGeneration);
      assert.equal(state.player.tether?.targetId, pot.id);
      if (still) return;
    }
    if (i === go) { page.key('KeyW', true); page.key(turn, true); }
    if (i === release) {
      assert.equal(state.player.tether?.targetId, pot.id);
      page.key('KeyF', true);
    }
    if (i === release + 1) page.key('KeyF', false);
    flight.step();
  }
  t.diagnostic(JSON.stringify({ cut, burst, paid, hurt }));
  assert.equal(fling?.payloadId, pot.id);
  assert.ok(cut && burst?.tick > cut);
  assert.equal(burst.cause, 'impact');
  assert.ok(paid > 0, 'the impact paid the pilot');
  assert.equal(hurt, 0);
});
