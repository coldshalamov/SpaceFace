import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { physics } from '../src/core/physics.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { createFlightPlaneProjection } from '../src/render/flightPlaneProjection.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { weapons } from '../src/systems/weapons.js';
import { world } from '../src/systems/world.js';
import { createWorldObjectInteraction } from '../src/ui/worldObjectInteraction.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const site = PASSAGE_BY_SECTOR.sector_kepler_scar;
const pos = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);

// Drive the local host from canvas events. One submitted box stands in for the
// hostile's mesh. The picker, starter mount, two ship bodies and all rails are live.
async function range(t, x, y, targetY, view = 'racing') {
  const clock = globalThis.performance;
  const { doc, restore } = installDom();
  t.after(restore);
  globalThis.performance = clock;
  const canvas = doc.createElement('canvas');
  canvas.id = 'gl-canvas';
  doc.body.appendChild(canvas);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 });
  const events = doc.createElement('div');
  const dispatch = (node, e) => { for (const fn of node._listeners.get(e.type) || []) fn(e); };
  Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout, performance: clock, PointerEvent: Event,
    requestAnimationFrame, cancelAnimationFrame, getComputedStyle,
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
  const camera = new THREE.PerspectiveCamera(62, 1280 / 720, .4, 1800);
  const project = createFlightPlaneProjection();
  const helpers = { raycastToPlane: (ndc, out) => project(camera, ndc, null, out, state.camera.zoomView === 'racing') };
  const order = [input, actions, flightV3, physics, weapons, combat];
  const sim = createSimulation({ seed: 42, systems: [...order, world, { name: 'ui' }], updateOrder: order, helpers });
  const { state, registry, bus } = sim;
  t.after(() => {
    registry.get('ui').worldObject?.destroy();
    registry.get('physics')._disableSg02DynamicAuthority();
    sim.dispose();
  });
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  Object.assign(state.settings.gameplay, { physicsBackend: 'rapier-dynamic', steeringView: view,
    steeringViewChosen: true, controlScheme: 'pilot' });
  state.camera.zoomView = view;
  state.camera.viewMix = view === 'racing' ? 1 : 0;
  state.world.currentSectorId = site.sectorId;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const player = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free', pos: pos(x, -71), rot: site.rot + Math.PI / 2,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  player.pos.y = y;
  state.playerId = player.id;
  const target = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    team: 1, factionId: 'faction_pirates', pos: pos(x, 48), rot: site.rot - Math.PI / 2,
  }));
  target.pos.y = targetY;
  materializePassage(owner, SECTORS.find(s => s.id === site.sectorId), active);
  bus.flush();
  assert.equal(await registry.get('physics').prepareBackend(state, { reset: true }), true);
  const hits = [], damage = [];
  bus.on('projectile:hit', e => hits.push(e.targetId));
  bus.on('combat:damage', e => { if (e.targetId === target.id && e.attackerId === player.id) damage.push(e.applied); });

  const scene = new THREE.Scene();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 12), new THREE.MeshBasicMaterial());
  scene.add(hull);
  hull.position.set(target.pos.x, targetY, target.pos.z);
  function frame(mode, mix) {
    state.camera.zoomView = mode;
    state.camera.viewMix = mix;
    if (mode === 'racing') {
      const eye = pos(x, -115);
      camera.position.set(eye.x, y + 15, eye.z);
      camera.up.set(0, 1, 0);
    } else {
      camera.position.set(player.pos.x, 230, player.pos.z);
      camera.up.set(0, 0, -1);
    }
    camera.lookAt(hull.position);
    camera.updateMatrixWorld();
  }
  frame(view, state.camera.viewMix);
  scene.updateMatrixWorld();
  Object.assign(state.render, { camera, scene, canvas, meshes: new Map([[target.id, hull]]), worldSubmittedFrames: 1 });
  const objects = registry.get('ui').worldObject = createWorldObjectInteraction(registry.ctx);
  const mouse = (type, clientX = 640) => {
    const e = { type, target: canvas, clientX, clientY: 360, movementX: 0, movementY: 0, button: 0 };
    dispatch(events, e);
    dispatch(canvas, e);
  };
  const key = code => dispatch(events, { type: 'keydown', target: doc.body, code, key: code, repeat: false });
  mouse('mousemove');
  objects.pointerPick(640, 360);
  const contact = objects.pointerSurface(640, 360);
  assert.equal(contact?.id, target.id);
  const plane = helpers.raycastToPlane({ x: 0, y: 0 }, {});
  const fire = () => {
    mouse('mousedown');
    sim.step();
    const shot = state.entityList.find(e => e.type === 'projectile');
    assert.ok(shot);
    return shot;
  };
  function finish(clear, overheadShot = null) {
    mouse('mouseup');
    let ticks = 30;
    if (overheadShot) {
      // The Hitch fires from a raised socket. Inspect the live round just
      // past one ship length, before either the rail or the hostile.
      const travel = Math.hypot(overheadShot.vel.x, overheadShot.vel.z) * SIM_DT;
      const steps = Math.floor(2 * player.radius / travel) + 1;
      sim.runTicks(steps);
      ticks -= steps;
      assert.ok(overheadShot.alive);
      assert.equal(overheadShot.pos.y, 0);
      assert.equal(overheadShot.vel.y, 0);
    }
    sim.runTicks(ticks);
    if (clear) {
      assert.deepEqual(hits, [target.id]);
      assert.ok(damage[0] > 0);
    } else {
      assert.equal(hits.length, 1);
      assert.ok(state.world.dressing.rows.some(r => r.id === hits[0] && r.data.passageKeel));
      assert.deepEqual(damage, []);
    }
  }
  function swap(mode) {
    for (const mix of [.5, mode === 'racing' ? 1 : 0]) {
      frame(mode, mix);
      state.render.worldSubmittedFrames++;
      objects.pointerPick(640, 360);
      sim.step();
      assert.equal(state.input.viewAimHeld, true);
    }
  }
  return { sim, player, state, mouse, key, objects, plane, contact: { x: contact.x, y: contact.y, z: contact.z }, fire, finish, swap };
}

for (const key of ['KeyW', 'KeyS']) {
  test('Chase ' + key + ' under Inverted Catapult keeps the gun on the visible ship and F on its own ray', async t => {
    const r = await range(t, -80, -46, -46);
    r.key(key);
    r.sim.runTicks(7);
    assert.deepEqual(r.state.input.aimWorld, r.contact);
    assert.equal(r.state.input.tetherPointer.x, r.plane.x);
    assert.equal(r.state.input.tetherPointer.z, r.plane.z);
    const shot = r.fire();
    assert.deepEqual(r.state.input.aimWorld, r.contact);
    assert.ok(Math.abs(r.player.pitch) > .25 && shot.vel.y * r.player.pitch < 0);
    r.finish(true);
  });
}

for (const [lane, clear] of [[-80, false], [-147, true]]) {
  test('overhead Hitch shot ' + (clear ? 'passes the side opening' : 'stops on the catapult'), async t => {
    const r = await range(t, lane, 0, 0, 'overhead');
    const shot = r.fire();
    assert.ok(shot.pos.y > 0 && shot.vel.y < 0, 'the raised muzzle converges on the flight plane');
    assert.deepEqual(r.state.input.aimWorld, r.plane);
    r.finish(clear, shot);
  });
}

test('the click keeps the shown hull when the next picture changes before the trigger is serviced', async t => {
  const r = await range(t, -147, 24, 0);
  r.key('KeyS');
  r.sim.runTicks(7);
  r.mouse('mousedown');
  r.mouse('mousemove', 950);
  r.state.render.worldSubmittedFrames++;
  r.objects.pointerPick(950, 360);
  r.sim.step();
  assert.deepEqual(r.state.input.aimWorld, r.contact);
  const shot = r.state.entityList.find(e => e.type === 'projectile');
  assert.ok(shot.vel.y < 0 && r.player.pitch > .25);
  r.sim.step();
  assert.equal(r.state.input.aimWorld.y, 0);
  assert.notEqual(r.state.input.aimWorld.x, r.contact.x);
  r.finish(true);
});

for (const restore of [false, true]) {
  test('the pilot below deck can fire up through the side gap after switching ' + (restore ? 'back to Chase' : 'overhead'), async t => {
    const r = await range(t, -119, -46, 0);
    r.sim.step();
    r.swap('overhead');
    if (restore) r.swap('racing');
    assert.deepEqual(r.state.input.aimWorld, r.contact);
    assert.equal(r.player.pos.y, -46);
    const shot = r.fire();
    const { x, y, z } = r.objects.pointerSurface(640, 360);
    assert.deepEqual(r.state.input.aimWorld, { x, y, z });
    assert.ok(shot.vel.y > 150);
    r.finish(true);
  });
}

test('moving the blue pointer into open sky drops the hull and returns the gun to nose pitch', async t => {
  const r = await range(t, -80, -46, -46);
  r.key('KeyW');
  r.sim.runTicks(7);
  assert.ok(r.state.input.aimWorld.y < -40);
  r.mouse('mousemove', 680);
  assert.ok(r.objects.pointerPick(680, 360).pickId, 'close enough for the rope');
  assert.equal(r.objects.pointerSurface(680, 360), null, 'the gun requires a visible surface');
  r.sim.step();
  assert.equal('y' in r.state.input.aimWorld, false);
  r.mouse('mousemove', 955);
  r.sim.step();
  assert.equal('y' in r.state.input.aimWorld, false);
  assert.equal(r.state.input.pointerScreen.x, 955);
  assert.equal(r.state.input.pointerScreen.y, 360);
  assert.equal(r.state.input.pointerScreen.active, true);
  r.mouse('mousedown', 955);
  r.sim.step();
  const shot = r.state.entityList.find(e => e.type === 'projectile');
  assert.ok(shot.vel.y < -120);
});
