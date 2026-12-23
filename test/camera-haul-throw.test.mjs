// The whole ball stays in the picture: on the Rope from three aboard, and after you let go until it
// has burst. The real camera is driven by the haul's own events, as they come off the worker's wire.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { HAUL, haulOffGlass, haulSeat } from '../src/data/haul.js';
import { CAMERA_FRAMING_CONFIG } from '../src/data/cameraFraming.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { createChaseCamera } from '../src/render/camera.js';
import { projectGroundPointNdc } from '../src/render/cameraFraming.js';
import { SWARM_ZOOM } from '../src/render/tabletopPolicy.js';

const DT = 1 / 60;
const FOV = 50;
const CORE = 60;
const ROPE = 90;
const { haulDurationS, haulHoldS } = CAMERA_FRAMING_CONFIG.throwFraming;

/** The lump that `count` whole Wasps make round a wreck, met from all sides and seated by the game's own rule. */
function lumpOf(count) {
  const { collisionRadius: radius } = ENEMY_TYPES.find(def => def.id === 'wasp_swarmer');
  const seats = [];
  while (seats.length < count) {
    seats.push({ ...haulSeat({ angle: seats.length * 160 * Math.PI / 180, radius, coreRadius: 12, seats }), radius });
  }
  return Math.max(...seats.map(seat => Math.hypot(seat.x, seat.z) + radius));
}

function flight({ width = 1280, height = 720 } = {}) {
  const state = createGameState(4242);
  const add = (id, x, z, more = {}) => {
    const ent = { id, type: 'ship', alive: true, team: 1, hull: 50, hullMax: 50, radius: 12, mass: 16, rot: 0,
      pos: { x, z }, prevPos: { x, z }, vel: { x: 0, z: 0 }, data: {}, flags: {}, ...more };
    state.entities.set(id, ent);
    state.entityList.push(ent);
    return ent;
  };
  const player = add(1, 0, 0, { team: 0, radius: 10 });
  const core = add(CORE, 0, -ROPE, { type: 'wreck', radius: 7, hull: 1 });
  Object.assign(state, { mode: 'flight', playerId: 1, render: {}, input: { moveX: 0, moveZ: 0, actions: {} },
    run: { kind: 'survival', ruleset: 'swarm', wave: 2, phase: 'active', retireToken: 1 } });
  state.settings.video.fov = FOV;
  const bus = createBus();
  const camera = createChaseCamera(state, { innerWidth: width, innerHeight: height }, null, bus);
  const place = (ent, x, z) => { Object.assign(ent.pos, { x, z }); Object.assign(ent.prevPos, { x, z }); };
  const follow = () => {
    state.tick++;
    state.simTime += DT;
    camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT }, 1);
    return camera.zoomDiagnostics().framing;
  };
  /** What the page hears: the event after it has been through the wire. */
  const send = (type, payload) => {
    const wire = projectBridgeEvent(type, payload);
    assert.equal(wire.dropped, false, `${type} crosses to the page`);
    assert.deepEqual(wire.flat, payload, 'with everything it carries');
    bus.emit(type, wire.flat);
  };
  /** How much of the half-glass is left outside a disc. Below 0 part of it is cut off. */
  const room = (x, z, radius) => {
    const { focus, displayedZoom, tilt } = state.camera;
    let edge = 0;
    for (const [dx, dz] of [[-radius, 0], [radius, 0], [0, -radius], [0, radius]]) {
      const p = projectGroundPointNdc(x + dx, z + dz, focus.x, focus.z, displayedZoom, FOV, width / height, tilt);
      edge = Math.max(edge, Math.abs(p.ndcX), Math.abs(p.ndcY));
    }
    return 1 - edge;
  };
  const latch = () => { state.player.tether = { active: true, targetId: CORE, restLength: ROPE }; };
  const letGo = () => {
    state.player.tether = { active: false, targetId: null, restLength: 0 };
    send('tether:released', { targetId: CORE, targetGeneration: null });
  };
  const grow = (count, lumpRadius) => send('haul:grew', { count, coreId: CORE, memberId: 70 + count, x: 0, z: 0,
    dirX: 1, dirZ: 0, radius: 12, lumpRadius, word: '', victimId: null });
  const zoom = () => state.camera.displayedZoom;
  follow(); // the first picture of a run is a cut to the pilot
  return { state, bus, camera, player, core, add, place, follow, send, room, latch, letGo, grow, zoom };
}

/** Swing the ball round in steps of 10 degrees, at rest in each: what every step of a lap shows. */
function lap(h, radius) {
  const seen = { pilot: 1, ball: 1, low: Infinity, high: -Infinity, lookX: 0, lookZ: [Infinity, -Infinity] };
  for (let degrees = 0; degrees < 360; degrees += 10) {
    const a = degrees * Math.PI / 180;
    h.place(h.core, Math.cos(a) * ROPE, Math.sin(a) * ROPE);
    for (let i = 0; i < 3; i++) h.follow();
    seen.pilot = Math.min(seen.pilot, h.room(0, 0, h.player.radius));
    seen.ball = Math.min(seen.ball, h.room(h.core.pos.x, h.core.pos.z, radius));
    seen.low = Math.min(seen.low, h.zoom());
    seen.high = Math.max(seen.high, h.zoom());
    seen.lookX = Math.max(seen.lookX, Math.abs(h.state.camera.focus.x));
    seen.lookZ = [Math.min(seen.lookZ[0], h.state.camera.focus.z), Math.max(seen.lookZ[1], h.state.camera.focus.z)];
  }
  return seen;
}

const settle = (h, frames = 240) => { for (let i = 0; i < frames; i++) h.follow(); };

test('eight ships swung round you are on the glass the whole way round, and the picture stands still', t => {
  const radius = lumpOf(8);
  assert.ok(Math.abs(radius - 48) < 1, `eight Wasps make a lump of ${radius.toFixed(1)}`);
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    const h = flight({ width, height });
    h.latch();
    h.grow(8, radius);
    settle(h);
    const seen = lap(h, radius);
    t.diagnostic(`${width}x${height}: zoom ${seen.low.toFixed(1)} to ${seen.high.toFixed(1)}, room left for the ball ${seen.ball.toFixed(3)} and the pilot ${seen.pilot.toFixed(3)}`);
    assert.ok(seen.ball >= 0 && seen.pilot >= 0);
    assert.ok(seen.high <= SWARM_ZOOM.open + 1e-6);
    assert.ok(seen.high / seen.low < 1.02);
    assert.ok(seen.lookX < 0.5 && Math.abs(seen.lookZ[0] + 20) < 0.5 && Math.abs(seen.lookZ[1] + 20) < 0.5,
      'the look point rests 20 down the glass and never follows the lap');
  }
});

test('the view opens with every ship from the third, and closes again when a knock leaves two', () => {
  const h = flight();
  h.latch();
  h.grow(2, 24);
  settle(h, 60);
  assert.ok(lap(h, 24).high <= SWARM_ZOOM.rope + 1e-6, 'two aboard keep the ordinary Rope view');
  h.place(h.core, 0, -ROPE);
  h.grow(3, 28);
  settle(h);
  const three = h.zoom();
  assert.ok(three > 235 && three < 260, `three aboard rest at ${three.toFixed(1)}`);
  for (const count of [5, 8]) {
    const before = h.zoom();
    h.grow(count, lumpOf(count));
    settle(h);
    assert.ok(h.zoom() > before + 5, `${count} aboard: ${before.toFixed(1)} to ${h.zoom().toFixed(1)}`);
  }
  h.send('haul:shed', { count: 3, cause: 'wall', x: 0, z: 0, lumpRadius: 36 });
  settle(h);
  assert.ok(Math.abs(h.state.camera.focus.z + 20) < 0.5, 'five left: still the whole lap');
  h.send('haul:shed', { count: 3, cause: 'wall', x: 0, z: 0, lumpRadius: 24 });
  settle(h);
  assert.ok(lap(h, 24).high <= SWARM_ZOOM.rope + 1e-6, 'two left');
  h.grow(3, 28);
  settle(h);
  h.send('haul:dropped', { count: 3, coreId: CORE });
  settle(h);
  assert.ok(lap(h, 7).high <= SWARM_ZOOM.rope + 1e-6, 'and none, when it was put down');
});

test('the look point glides to its place and back over 0.6 s', () => {
  const h = flight();
  h.latch();
  h.place(h.core, ROPE, 0);
  settle(h);
  const from = h.state.camera.focus.x;
  assert.ok(from > 30, `an ordinary Rope pulls the view to the ball (${from.toFixed(1)})`);
  h.grow(3, 28);
  for (const [to, change] of [[0, null], [from, () => h.send('haul:shed', { count: 2, cause: 'wall', x: 0, z: 0, lumpRadius: 12 })]]) {
    change?.();
    const start = h.state.camera.focus.x;
    let last = start;
    for (let i = 0; i < 36; i++) {
      h.follow();
      assert.ok(Math.abs(h.state.camera.focus.x - last) < 3, 'no cut');
      last = h.state.camera.focus.x;
      if (i === 11) assert.ok(Math.abs(last - to) > 0.4 * Math.abs(start - to), 'not there after 0.2 s');
    }
    assert.ok(Math.abs(last - to) < 0.2 * Math.abs(start - to), `${last.toFixed(1)} on the way to ${to.toFixed(1)}`);
  }
});

test("the pilot's own wheel wins, and Adventure keeps its view", () => {
  const h = flight();
  h.camera.setZoom(370);
  h.latch();
  h.grow(8, 48);
  settle(h);
  const seen = lap(h, 48);
  assert.ok(Math.abs(seen.low - 370) < 1e-6 && Math.abs(seen.high - 370) < 1e-6, `${seen.low} to ${seen.high}`);

  const [plain, hauling] = [false, true].map(loaded => {
    const a = flight();
    a.state.run = { kind: 'adventure', phase: 'active' };
    a.latch();
    if (loaded) a.grow(8, 48);
    settle(a);
    return [a.zoom(), a.state.camera.focus.x, a.state.camera.focus.z];
  });
  assert.deepEqual(hauling, plain);
});

/** Let a lump of 30 go in a direction, break one ship on the way, and burst it by the game's own rule. */
function letGoFrom(h, { from, dir, speed, locked = true }) {
  const radius = 30;
  if (locked) {
    h.add(80, -120, 110);
    Object.assign(h.state.player, { targetId: 80, targetKind: 'ship' });
  }
  h.latch();
  h.place(h.core, from[0] * ROPE, from[1] * ROPE);
  h.grow(4, radius);
  settle(h);
  const v = { x: dir[0] * speed, z: dir[1] * speed };
  Object.assign(h.core.vel, v);
  h.letGo();
  h.send('haul:launched', { count: 4, coreId: CORE, coreGeneration: null, speed, x: h.core.pos.x, z: h.core.pos.z, radius });
  const seen = { pilot: 1, ball: 1, high: 0, ticks: 0, last: null, still: 0 };
  const look = (x, z) => {
    const framing = h.follow();
    assert.equal(framing.throwTailActive, true, 'the haul has the picture');
    assert.equal(framing.lockFit, false);
    seen.pilot = Math.min(seen.pilot, h.room(h.player.pos.x, h.player.pos.z, h.player.radius));
    seen.ball = Math.min(seen.ball, h.room(x, z, radius));
    seen.high = Math.max(seen.high, h.zoom());
  };
  let burst = false;
  while (!burst) {
    h.place(h.core, h.core.pos.x + v.x * DT, h.core.pos.z + v.z * DT);
    seen.ticks++;
    if (seen.ticks === 20) {
      h.send('combat:damage', { impactorId: CORE, targetId: 81, hullHit: true });
      v.x *= HAUL.carrySpeed; v.z *= HAUL.carrySpeed;
      Object.assign(h.core.vel, v);
    }
    burst = haulOffGlass(h.core.pos.x, h.core.pos.z) || seen.ticks >= HAUL.flightTicks;
    if (!burst) look(h.core.pos.x, h.core.pos.z);
  }
  const at = { x: h.core.pos.x, z: h.core.pos.z };
  h.send('haul:burst', { count: 4, coreId: CORE, ...at, radius, speed, word: '', onBoss: false, reason: 'glass', struck: 1 });
  h.state.entities.delete(CORE); // the core can be gone the moment it has burst
  for (let i = 0; i < Math.round(haulHoldS / DT) - 1; i++) look(at.x, at.z);
  return seen;
}

const WAYS = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] };

test('let go any way you like, the lump and your ship are both in the picture until the burst is over', t => {
  for (const [way, dir] of Object.entries(WAYS)) {
    // Off the end of a swing, either way round, is how a haul really goes. Straight out along the Rope
    // gives the view the least time: that holds up to 200 with full motion.
    const swings = [[-dir[1], dir[0]], [dir[1], -dir[0]]]
      .flatMap(from => [120, 200, 300].flatMap(speed => [[from, speed, false], [from, speed, true]]));
    for (const [from, speed, reduced] of [...swings, [dir, 120, false], [dir, 200, false]]) {
      const h = flight();
      h.state.settings.video.motionReduce = reduced;
      const seen = letGoFrom(h, { from, dir, speed });
      t.diagnostic(`${way} at ${speed} from ${from}${reduced ? ', reduced motion' : ''}: ${seen.ticks} ticks, zoom to ${seen.high.toFixed(1)}, room for the lump ${seen.ball.toFixed(3)}, the pilot ${seen.pilot.toFixed(3)}`);
      assert.ok(seen.ball >= 0, `${way} at ${speed}: the lump left the glass by ${(-seen.ball).toFixed(3)}`);
      assert.ok(seen.pilot >= 0, `${way} at ${speed}: the pilot left the glass`);
      assert.ok(seen.high <= SWARM_ZOOM.open + 1e-6);
    }
  }
});

test('when it is over the view goes home without a cut, and the lock has it back', () => {
  for (const locked of [false, true]) for (const dir of Object.values(WAYS)) {
    const h = flight();
    letGoFrom(h, { from: dir, dir, speed: 180, locked });
    let last = { ...h.state.camera.focus }, zoom = h.zoom();
    let framing;
    for (let i = 0; i < 180; i++) {
      framing = h.follow();
      const { focus } = h.state.camera;
      assert.ok(Math.hypot(focus.x - last.x, focus.z - last.z) < 12, `frame ${i}: the look point jumped ${Math.hypot(focus.x - last.x, focus.z - last.z).toFixed(1)}`);
      assert.ok(Math.abs(h.zoom() - zoom) < 5.6);
      last = { ...focus };
      zoom = h.zoom();
    }
    assert.equal(framing.throwTailActive, false);
    assert.equal(framing.lockFit, locked);
    if (!locked) assert.ok(Math.hypot(last.x, last.z) < 5 && zoom < SWARM_ZOOM.rope);
  }
});

/** A haul in the air, a moment after it was let go. */
function flying() {
  const h = flight();
  h.latch();
  h.grow(4, 30);
  settle(h, 60);
  Object.assign(h.core.vel, { x: 150, z: 0 });
  h.letGo();
  h.send('haul:launched', { count: 4, coreId: CORE, coreGeneration: null, speed: 150, x: h.core.pos.x, z: h.core.pos.z, radius: 30 });
  h.follow();
  return h;
}

test('only its own burst, a catch or a drop ends the shot: no hit, no slow flight, no other haul', () => {
  const tail = h => h.follow().throwTailActive;
  const h = flying();
  h.send('combat:damage', { impactorId: CORE, targetId: 81, hullHit: true });
  Object.assign(h.core.vel, { x: 5, z: 0 });
  h.send('haul:burst', { count: 2, coreId: 999, x: 9, z: 9, radius: 20, speed: 1, word: '', onBoss: false, reason: 'again', struck: 0 });
  let frames = 0;
  while (tail(h)) frames++;
  assert.ok(Math.abs(frames * DT - haulDurationS) < 3 * DT, `with no word of an end it stops by itself after ${(frames * DT).toFixed(2)} s`);

  const dropped = flying();
  dropped.send('haul:dropped', { count: 4, coreId: CORE });
  assert.equal(tail(dropped), false);

  // One on the Rope as well: its own end leaves the one in the air alone.
  const both = flying();
  both.add(61, 60, 0, { type: 'wreck', radius: 7 });
  both.send('haul:grew', { count: 3, coreId: 61, memberId: 90, x: 0, z: 0, dirX: 1, dirZ: 0, radius: 12, lumpRadius: 28, word: '', victimId: null });
  both.send('haul:dropped', { count: 3, coreId: 61 });
  assert.equal(tail(both), true);

  // Caught again it is the ball on the Rope, at the size it had.
  const caught = flying();
  caught.latch();
  caught.send('haul:caught', { count: 4, coreId: CORE, x: 0, z: 0 });
  assert.equal(tail(caught), false);
  settle(caught);
  const held = flight();
  held.latch();
  held.grow(4, 30);
  settle(held);
  assert.ok(Math.abs(caught.zoom() - held.zoom()) < 0.5 && Math.abs(caught.state.camera.focus.z + 20) < 0.5);

  // A second haul let go bursts the first, and the picture goes to the second.
  const again = flying();
  again.add(63, 60, 0, { type: 'wreck', vel: { x: 200, z: 0 } });
  again.send('tether:released', { targetId: 63, targetGeneration: null });
  again.send('haul:burst', { count: 4, coreId: CORE, x: 9, z: 9, radius: 30, speed: 150, word: '', onBoss: false, reason: 'again', struck: 0 });
  again.send('haul:launched', { count: 3, coreId: 63, coreGeneration: null, speed: 200, x: 60, z: 0, radius: 28 });
  settle(again, 120);
  assert.equal(again.follow().throwTargetId, 63, 'two seconds on it is still followed');

  // The next throw of one plain body is an ordinary throw.
  const next = flying();
  next.add(62, 60, 0, { type: 'wreck', vel: { x: 200, z: 0 } });
  next.send('tether:released', { targetId: 62, targetGeneration: null });
  assert.equal(next.follow().throwTargetId, 62);
  next.send('combat:damage', { impactorId: 62, targetId: 81, hullHit: true });
  assert.equal(tail(next), false, 'and ends on its first hit');
});

test('a haul slowed by the world is followed for the whole of its flight', () => {
  const h = flying();
  // A tenth of the pace: the flight takes ten times as long on the wall.
  for (let i = 0; i < 600; i++) h.camera.follow({ gameDt: DT / 10, wallDt: DT, steerDt: DT }, 1);
  assert.equal(h.camera.zoomDiagnostics().framing.throwTailActive, true);
});

test('reduced motion gets the same shot, and a new run starts with nothing aboard', () => {
  const h = flight();
  h.state.settings.video.motionReduce = true;
  h.latch();
  h.grow(8, 48);
  settle(h);
  const seen = lap(h, 48);
  assert.ok(seen.ball >= 0 && seen.high / seen.low < 1.02);
  h.bus.emit('game:started', {});
  settle(h);
  assert.ok(h.zoom() <= SWARM_ZOOM.rope + 1e-6);
});
