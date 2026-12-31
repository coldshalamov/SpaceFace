// The launch totem (src/systems/launchTotem.js), in real rounds of the real rooms, run without a screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { runLaunchDark } from '../src/core/runState.js';
import { SIM_DT } from '../src/core/sim.js';
import { createRacingCameraBlend, launchCameraHeading, stepRacingCameraBlend, swingRide } from '../src/render/racingCameraBlend.js';
import { applyDomainPathUpdate, createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { LAUNCH_TOTEM, LAUNCH_TOTEM_ROOMS } from '../src/data/launchTotems.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { castLaunch, launchCharge, launchPath, launchPostSpec, launchWalls } from '../src/systems/launchTotem.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import * as THREE from 'three';
import { installLaunchTotemVisuals, updateLaunchTotemVisuals } from '../src/render/vfx/launchTotemVfx.js';
import { entityVisualCullRadius, visualCameraRadius } from '../src/render/visualCullRadius.js';
import { isOnLiveCameraView, rootOnLiveGlass } from '../src/render/cameraClearanceGuard.js';

test('the launch column and old post base stay in view beyond the rope footprint', t => {
  const factory = { build: () => null };
  installLaunchTotemVisuals(factory);
  for (const [kind, y, z, pitch] of [['post', -40, 70, -10], ['totem', 95, 100, 15]]) {
    const e = { ...launchPostSpec(kind, 1, { x: 0, z: 0 }), id: 42 };
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
    camera.position.set(0, y, z);
    camera.rotation.x = THREE.MathUtils.degToRad(pitch);
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const before = visualCameraRadius(null, e.radius, e);
    assert.equal(isOnLiveCameraView(frustum, e.pos, e.radius), false);
    assert.equal(isOnLiveCameraView(frustum, e.pos, before), true);
    const root = factory.build(e);
    t.after(() => root.userData.disposeOwned());
    scene.add(root);
    const footprint = entityVisualCullRadius(e, root);
    assert.equal(footprint, 14);
    assert.equal(visualCameraRadius(root, footprint), before);
    assert.equal(rootOnLiveGlass(null, frustum, e.pos, footprint, root), true);
    assert.equal(rootOnLiveGlass(null, frustum, { x: 600, z: 0 }, footprint, root), false);
    const vertex = new THREE.Vector3();
    for (const charge of kind === 'totem' ? [0, .5, 1] : [0]) {
      if (charge) {
        const ride = { id: e.id, phase: 'spin', charge, turns: 1, angle: 0, way: 1 };
        const state = { player: { launchTotem: ride }, entities: new Map() };
        updateLaunchTotemVisuals({ scene, state }, charge, .1, {});
      }
      root.updateMatrixWorld(true);
      let seen = 0, far = 0;
      root.traverseVisible(node => {
        const p = node.geometry?.attributes.position;
        if (!p) return;
        for (let i = 0; i < p.count; i++) {
          vertex.fromBufferAttribute(p, i).applyMatrix4(node.matrixWorld);
          if (frustum.containsPoint(vertex)) seen++;
          far = Math.max(far, vertex.length());
        }
      });
      assert.ok(seen && far <= before && (charge || before <= far * 1.04), kind);
    }
  }
});

/** Round seven of a room with the pilot in it, as the game runs it. */
async function round(t, arenaId = 'helios_core', startWave = 7) {
  const bus = createBus(), aim = { x: 0, z: 0 };
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 5, bus,
    helpers: { raycastToPlane: () => ({ ...aim }) } });
  t.after(() => { runtime.getSystem('physics')._disableSg02DynamicAuthority?.(); runtime.dispose?.(); });
  const { state } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.aiBackend = 'sg06-tactical';
  const { spawnPos } = COMBAT_LAB_ARENAS.find(arena => arena.id === arenaId);
  const pilot = runtime.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player, fittings: [],
    pos: spawnPos, rot: 0, team: 0 }));
  state.playerId = pilot.id;
  await runtime.getSystem('physics').prepareBackend(state, { reset: true });
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 5, arenaId, startWave });
  bus.emit('run:loadoutReady', {});
  const step = (n = 1) => { while (n-- > 0) runtime.step(SIM_DT); };
  for (let i = 0; i < 2400 && state.run.phase !== 'active'; i++) step();
  assert.equal(state.run.phase, 'active');
  const place = activeFoundryHall(state) || activeSwarmSpaceLevel(state);
  const seen = {};
  for (const event of ['caught', 'fired', 'swept', 'struck', 'landed', 'spent', 'dark'].map(name => `launchTotem:${name}`)
    .concat('entity:killed', 'voice:say', 'combat:wallBank')) { seen[event] = []; bus.on(event, p => seen[event].push(p)); }
  const input = runtime.getSystem('input');
  input._screen.active = input._tetherPointerOnCanvas = true; // his mouse is over the picture
  const key = (code, on) => { (input._keys ||= Object.create(null))[code] = on; };
  const tap = code => { key(code, true); step(2); key(code, false); step(2); };
  const post = id => state.entityList.find(body => body.data?.launchSpot === id && body.alive !== false);
  const put = (x, z, vx = 0, vz = 0) => { Object.assign(pilot.pos, { x: place.at.x + x, z: place.at.z + z }); Object.assign(pilot.vel, { x: vx, z: vz }); };
  const point = (x, z) => { aim.x = place.at.x + x; aim.z = place.at.z + z; };
  const local = body => ({ x: body.pos.x - place.at.x, z: body.pos.z - place.at.z });
  return { runtime, state, bus, pilot, place, seen, step, key, tap, post, put, point, local };
}

/** Rope a post by pointing at it and pressing F, as a player does. */
function rope(h, id) {
  const { x, z } = h.local(h.post(id));
  h.point(x, z);
  h.step(3);
  h.tap('KeyF');
  const held = h.state.entities.get(h.state.player.tether.targetId);
  assert.equal(held?.data?.launchSpot, id, `on his rope at ${JSON.stringify(h.local(h.pilot))}: ${held?.type} ${held?.data?.displayName} ${held && JSON.stringify(h.local(held))}`);
}

test('chased through the hall: off the plain post, onto the totem, and back through the pack', async t => {
  const h = await round(t);
  const { state, seen, pilot } = h;
  for (const { id } of [...LAUNCH_TOTEM_ROOMS.helios_core.totems, ...LAUNCH_TOTEM_ROOMS.helios_core.posts]) assert.ok(h.post(id), id);
  // The round's own ships, come in through the doors to where he is waiting for them.
  const pilotHull = pilot.hull;
  const about = () => state.entityList.filter(b => b.type === 'ship' && b.data?.runCohort === 'survival' && b.alive !== false
    && Math.hypot(b.pos.x - pilot.pos.x, b.pos.z - pilot.pos.z) < 420);
  for (let i = 0; i < 90 && about().length < 8; i++) {
    h.put(60, 120); pilot.hull = pilotHull; pilot.shield = pilot.shieldMax;
    h.step(30);
  }
  h.put(60, 120); pilot.rot = -Math.PI / 2;
  const pack = about();
  assert.ok(pack.length >= 8, 'a pack came');
  // He runs, and they come after him.
  h.point(25, -285); h.step(46);
  h.key('KeyW', true);
  for (let i = 0; i < 400 && h.local(pilot).z > -190; i++) h.step();
  rope(h, 'swing_mid');
  assert.equal(seen['launchTotem:caught'].length, 0, 'a plain post is a plain post');
  h.step(30);
  h.tap('KeyF');
  h.step(20);
  rope(h, 'launch_east');
  h.key('KeyW', false);
  assert.equal(seen['launchTotem:caught'].length, 1);
  const hull = pilot.hull;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const { way } = state.player.launchTotem;
  let widest = 0, turned = 0, was = pilot.rot;
  for (let i = 0; i < 100; i++) {
    const mid = h.local(pack.filter(b => b.alive !== false).sort((a, b) => a.id - b.id)[0] || pilot);
    h.point(mid.x, mid.z);
    h.step();
    turned += wrap(pilot.rot - was); was = pilot.rot;
    const at = h.local(pilot);
    if (i > 40) widest = Math.max(widest, Math.hypot(at.x - 300, at.z + 400));
  }
  assert.ok(widest <= LAUNCH_TOTEM.sweep + 8, `he stays on the plate, ${widest}`);
  assert.ok(turned * way > 4, `the ship itself spins, the way it goes round: ${turned} ${way}`);
  assert.equal(state.player.launchTotem.phase, 'spin');
  assert.ok(state.player.launchTotem.charge > 0.98);
  const alive = pack.filter(b => b.alive !== false);
  const c = alive.reduce((s, b) => ({ x: s.x + h.local(b).x / alive.length, z: s.z + h.local(b).z / alive.length }), { x: 0, z: 0 });
  h.point(c.x, c.z); h.step(4);
  const swept = new Set(seen['launchTotem:swept'].map(p => p.id)).size;
  const path = state.player.launchTotem.path;
  h.tap('KeyF');
  assert.equal(seen['launchTotem:fired'].length, 1);
  let top = 0, nose = 9;
  const fast = new Set();
  for (let i = 0; i < 150; i++) {
    h.step();
    if (i === 30) nose = wrap(pilot.rot - Math.atan2(pilot.vel.z, pilot.vel.x));
    if (state.player.launchTotem) top = Math.max(top, Math.hypot(pilot.vel.x, pilot.vel.z));
    for (const { id } of seen['launchTotem:struck']) { // whole, or broken by the blow
      const body = state.entities.get(id);
      if (body && pack.some(b => b.id === id) && Math.hypot(body.vel.x, body.vel.z) > 260) fast.add(id);
    }
  }
  const flew = fast.size;
  const landed = seen['launchTotem:landed'][0];
  const kills = seen['entity:killed'].filter(p => p.killerId === state.playerId && pack.some(b => b.id === p.id)).length;
  t.diagnostic(`swept ${swept}, struck ${seen['launchTotem:struck'].length}, flew ${flew}, mites ${landed?.mites}, killed ${kills} of ${pack.length}, top ${Math.round(top)}, `
    + `bounces ${seen['combat:wallBank'].filter(p => p.entityId === pilot.id).length}, ended ${landed?.how}, path end ${path.slice(-2).map(Math.round)} real ${[landed?.x, landed?.z].map(Math.round)}`);
  assert.ok(top > 600, `${top}`);
  assert.ok(Math.abs(nose) < 0.35, `nose first, ${nose}`);
  assert.ok(swept + new Set(seen['launchTotem:struck'].map(p => p.id)).size >= 5);
  assert.ok(Math.hypot(landed.x - path.at(-2), landed.z - path.at(-1)) < 40, 'he comes down where the ring was');
  assert.ok(flew >= 4);
  assert.equal(pilot.hull, hull, 'nothing touched him');
  assert.equal(pilot.flags.invuln, false, 'and now it can');
  assert.ok(runLaunchDark(state.run, 'launch_east', state.simTime, LAUNCH_TOTEM.darkS) > 20);
  assert.equal(seen['voice:say'].filter(p => p.id === 'kiln:totem:first').length, 1);
});

test('he picks when: any moment works, it runs down by itself, and nobody is untouchable for long', async t => {
  const h = await round(t);
  const { state, seen, pilot } = h;
  const onto = () => { h.put(300 - 90, -400, 0, 120); h.step(2); rope(h, 'launch_east'); };
  onto();
  h.point(0, -700); h.step(3);
  h.tap('KeyF');
  assert.equal(seen['launchTotem:fired'].at(-1).tap, true);
  h.step(60);
  const hop = seen['launchTotem:landed'].at(-1);
  assert.ok(Math.hypot(hop.x - seen['launchTotem:fired'][0].x, hop.z - seen['launchTotem:fired'][0].z) > 200, 'a wrong grab is still a launch');
  h.step(LAUNCH_TOTEM.tapDarkS * 60);
  onto();
  assert.equal(seen['launchTotem:caught'].length, 2, 'and the light is back in three seconds');
  let safe = 0;
  for (let i = 0; i < 9 * 60; i++) { h.step(); if (pilot.flags.invuln) safe++; }
  assert.equal(seen['launchTotem:fired'].length, 1, 'it never fires by itself');
  assert.equal(seen['launchTotem:spent'].length, 1);
  assert.ok(safe / 60 < LAUNCH_TOTEM.holdS + 0.6, `untouchable for ${safe / 60} s`);
  h.tap('KeyF'); h.step(20);
  rope(h, 'launch_east'); h.step(10);
  assert.equal(seen['launchTotem:caught'].length, 2, 'a dark one is a post');
  // Put down and picked up again, it is still out.
  const kept = JSON.parse(JSON.stringify(state.run));
  assert.ok(runLaunchDark(kept, 'launch_east', state.simTime, LAUNCH_TOTEM.darkS) > 0);
  assert.equal(runLaunchDark(kept, 'launch_east', state.simTime + 31, LAUNCH_TOTEM.darkS), 0);
});

test('with nothing to point with, the arrow starts at the pack and the turn keys swing it; between rounds the post still works', async t => {
  const h = await round(t);
  const { state, pilot, seen } = h;
  const input = h.runtime.getSystem('input');
  for (let i = 0; i < 40 && !state.entityList.some(b => b.type === 'ship' && b.data?.runCohort === 'survival'); i++) h.step(30);
  h.put(300 - 90, -400, 0, 120); h.step(2);
  rope(h, 'launch_east');
  // His hand leaves the mouse for good.
  input._screen.active = false; input._aimSource = null;
  h.step(2);
  assert.equal(state.input.aimIntentActive, false);
  const way = () => Math.atan2(state.player.launchTotem.dz, state.player.launchTotem.dx);
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const held = way();
  // One of the round's own ships gets there while he is winding up.
  h.step(30);
  const near = state.entityList.find(b => b.type === 'ship' && b.data?.runCohort === 'survival' && b.alive !== false);
  assert.ok(near, 'somebody came');
  Object.assign(near.pos, { x: h.place.at.x + 300, z: h.place.at.z - 345 });
  const whole = pilot.hull;
  let thrown = 0;
  for (let i = 0; i < 20; i++) { h.step(); thrown = Math.max(thrown, Math.hypot(near.vel.x, near.vel.z)); }
  assert.ok(seen['launchTotem:swept'].some(p => p.id === near.id));
  assert.ok(thrown > 180, `knocked flying, ${thrown}`);
  assert.equal(pilot.hull, whole);
  assert.ok(Math.abs(wrap(way() - held)) < 1e-6, 'it does not go round with the ship');
  h.key('KeyD', true); h.step(20); h.key('KeyD', false); h.step(2);
  const swung = wrap(way() - held);
  assert.ok(swung > 0.6 && swung < 1.4, `the turn key swings it, ${swung}`);
  const go = way();
  h.tap('KeyF'); h.step(10);
  assert.ok(Math.abs(wrap(Math.atan2(pilot.vel.z, pilot.vel.x) - go)) < 0.2, 'and that is the way he goes');
  // The round ends under him: the shot is flown to its end.
  state.run = { ...state.run, phase: 'draft' };
  h.step(1);
  assert.equal(state.player.launchTotem?.phase, 'shot');
  h.step(80);
  assert.equal(seen['launchTotem:landed'].length, 1);
});

test('the page sees every turn of it, and from behind the ship the eye does not go round', () => {
  const state = { player: { launchTotem: null } }, differ = createDomainDiffer(), page = new Map();
  const pass = tick => { for (const u of differ.diff(state, tick).updates) applyDomainPathUpdate(page, u); };
  pass(1);
  const path = Array.from({ length: 90 }, (_, i) => i * 13.123456789 + 0.5);
  for (let tick = 2; tick < 40; tick++) {
    state.player.launchTotem = { phase: 'spin', angle: tick * 0.4, path };
    pass(tick);
    assert.equal(page.get('player').launchTotem.angle, tick * 0.4);
  }
  const memory = createRacingCameraBlend(), out = {}, overhead = { eyeX: 0, eyeY: 200, eyeZ: -80, lookX: 0, lookZ: 0 };
  let fastest = 0, last = null;
  for (let i = 0; i < 240; i++) {
    const nose = i * 0.42, r = Math.max(0, 60 - i), rig = { distance: 60, height: 28, lookAhead: 28 };
    const anchor = { x: Math.cos(nose) * r, z: Math.sin(nose) * r };
    const ride = i < 60 ? null : { phase: 'spin', x: 0, z: 0, dx: 0, dz: 1 };
    const heading = launchCameraHeading(memory, 1 / 60, ride, anchor, { x: 0, z: 0 }, rig) ?? 0.3;
    stepRacingCameraBlend(memory, 1 / 60, true, anchor, heading, 0, rig, overhead, false, out);
    if (i > 100 && last != null) fastest = Math.max(fastest, Math.abs(memory.yaw - last) * 60);
    last = memory.yaw;
  }
  assert.ok(fastest < 3, `it pans, ${fastest} a second`);
  assert.ok(Math.abs(memory.yaw - Math.PI / 2) < 0.05, 'and looks along the arrow');
  assert.ok(out.eyeZ < -100 && Math.abs(out.eyeX) < 5, 'from behind the post');
});

test('from behind, the eye stops going round with a fast swing on the Rope, sees both ends, and runs after him when he lets go', () => {
  const memory = createRacingCameraBlend(), out = {}, overhead = { eyeX: 0, eyeY: 180, eyeZ: -60, lookX: 0, lookZ: 0 };
  const pilot = { pos: { x: 90, z: 0 }, vel: { x: 0, z: 0 }, mass: 24 }, load = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 5000 };
  const state = { player: { tether: { active: true, phase: 'loaded', targetId: 2 } }, entities: new Map([[2, load]]) };
  const frame = (nose, vx, vz) => {
    Object.assign(pilot.vel, { x: vx, z: vz });
    const rig = { distance: 60, height: 28, lookAhead: 28 }, anchor = { ...pilot.pos };
    const heading = launchCameraHeading(memory, 1 / 60, swingRide(memory, state, pilot, 1, 1 / 60), anchor, { x: 0, z: 0 }, rig) ?? nose;
    const was = memory.yaw;
    stepRacingCameraBlend(memory, 1 / 60, true, anchor, heading, 340, rig, overhead, false, out);
    return Math.abs(memory.yaw - was) * 60;
  };
  let fastest = 0;
  for (let i = 0, a = 0; i < 360; i++, a += 3.6 / 60) {
    Object.assign(pilot.pos, { x: Math.cos(a) * 90, z: Math.sin(a) * 90 });
    const turned = frame(a + Math.PI / 2, -Math.sin(a) * 324, Math.cos(a) * 324);
    if (i < 180) continue;
    fastest = Math.max(fastest, turned);
    const ax = out.lookX - out.eyeX, az = out.lookZ - out.eyeZ, flat = Math.hypot(ax, az), pitch = Math.atan2(out.eyeY, flat);
    for (const { pos } of [pilot, load]) {
      const ex = pos.x - out.eyeX, ez = pos.z - out.eyeZ, along = (ex * ax + ez * az) / flat, side = Math.abs(ex * az - ez * ax) / flat;
      const depth = along * Math.cos(pitch) + out.eyeY * Math.sin(pitch), down = out.eyeY * Math.cos(pitch) - along * Math.sin(pitch);
      const half = depth * Math.tan(25 * Math.PI / 180);
      assert.ok(depth > 0 && Math.abs(down) < half && side < half * 1.6, `both ends in the picture on frame ${i}`);
    }
  }
  assert.ok(fastest < 0.05, `the room stands still, ${fastest} a second`);
  state.player.tether.active = false;
  for (let i = 0; i < 90; i++) { pilot.pos.x += 324 / 60; frame(0, 324, 0); }
  assert.ok(Math.abs(Math.sin(memory.yaw)) < 0.05 && Math.cos(memory.yaw) > 0, 'behind him again');
  assert.ok(Math.abs(pilot.pos.x - out.eyeX) < 110, 'and close');

  // A slingshot is let go before half a turn: the ordinary view flies it.
  const quick = createRacingCameraBlend();
  quick.yaw = 0;
  state.player.tether.active = true;
  Object.assign(pilot, { pos: { x: 90, z: 0 }, vel: { x: 0, z: 324 } });
  for (let i = 0; i < 40; i++) assert.equal(swingRide(quick, state, pilot, 1, 1 / 60), null);
});

test('a wall gives him back, and he never leaves the room', async t => {
  const h = await round(t);
  const { state, seen, pilot, place } = h;
  for (const [x, z] of [[-1100, -900], [200, -2600], [1400, -700]]) {
    h.put(-250, -340, 60, 0); h.step(2);
    rope(h, 'launch_west');
    h.point(x, z); h.step(95);
    const { path } = state.player.launchTotem;
    h.tap('KeyF');
    const from = seen['launchTotem:landed'].length;
    for (let i = 0; i < 140 && seen['launchTotem:landed'].length === from; i++) {
      h.step();
      const at = h.local(pilot);
      assert.ok(Math.abs(at.x) < place.halfX && Math.abs(at.z) < place.halfZ, `out at ${JSON.stringify(at)}`);
      const room = launchWalls(state, place, h.post('launch_west').id);
      for (const w of room.walls) if (w.hx) assert.ok(Math.abs(pilot.pos.x - w.x) > w.hx || Math.abs(pilot.pos.z - w.z) > w.hz, 'inside a wall');
    }
    const end = seen['launchTotem:landed'].at(-1);
    if (end.how === 'wall') assert.ok(seen['combat:wallBank'].some(p => p.entityId === pilot.id), 'a wall is heard');
    assert.ok(Math.hypot(end.x - path.at(-2), end.z - path.at(-1)) < 60, `the arrow told the truth, ${end.x - path.at(-2)} ${end.z - path.at(-1)}`);
    h.step(31 * 60);
    if (state.run.phase !== 'active') break;
  }
  const room = { walls: [{ x: 100, z: 0, hx: 10, hz: 200 }], at: { x: 0, z: 0 }, halfX: 1000, halfZ: 1000 };
  const back = launchPath(room, { x: 0, z: 0, dx: 1, dz: 0, left: 600, bounces: 3, r: 10 });
  assert.ok(back.at(-2) < -300, 'it comes straight back off a wall');
  assert.ok(launchPath(room, { x: 0, z: 0, dx: 1, dz: 0, left: 600, bounces: 0, r: 10 }).at(-2) < 81, 'or stops at it');
  assert.equal(castLaunch(room, 0, 500, 1, 0, 300, 10), null);
  assert.deepEqual([0, LAUNCH_TOTEM.chargeS, LAUNCH_TOTEM.holdS, LAUNCH_TOTEM.holdS + LAUNCH_TOTEM.fadeS].map(launchCharge), [0, 1, 1, 0]);
});

test('the space rooms have theirs, not before round seven, and Lagrange sends him round the core', async t => {
  const h = await round(t, 'lagrange_crucible');
  const { state, pilot, place } = h;
  h.put(-1050, 230, 40, 0); h.step(2);
  rope(h, 'launch_south');
  h.point(-1050, -400); h.step(95);
  const { path } = state.player.launchTotem;
  assert.ok(path.length > 6, 'the arrow bends');
  h.tap('KeyF');
  let nearest = Infinity;
  for (let i = 0; i < 70; i++) { h.step(); nearest = Math.min(nearest, Math.hypot(pilot.pos.x - place.vortex.x, pilot.pos.z - place.vortex.z)); }
  assert.ok(nearest > 70 && nearest < 300, `past the core at ${nearest}`);
  assert.ok(h.local(pilot).z < 0, 'and out the other side');
  const early = await round(t, 'cryo_drift', 1);
  assert.equal(early.state.entityList.filter(body => body.data?.launchPost).length, 0);
});
