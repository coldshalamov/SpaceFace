// The whole ball stays in the picture: on the Rope from three aboard, and after you let go until it
// has burst. The real camera is driven by the haul's own events, as they come off the worker's wire.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { HAUL, haulLeavesGlass, haulOffGlass, haulSeat } from '../src/data/haul.js';
import { CAMERA_FRAMING_CONFIG } from '../src/data/cameraFraming.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { createChaseCamera } from '../src/render/camera.js';
import { projectGroundPointNdc } from '../src/render/cameraFraming.js';
import { SWARM_ZOOM } from '../src/render/tabletopPolicy.js';

const DT = 1 / 60;
const FOV = 50;
const CORE = 60;
const ROPE = 90;
const { durationS, hitHoldS } = CAMERA_FRAMING_CONFIG.throwFraming;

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
  const latch = (restLength = ROPE) => { state.player.tether = { active: true, targetId: CORE, restLength }; };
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

/** Put the ball at an angle on a Rope of this length, moving round it at `speed`. */
function ballAt(h, rope, angle, speed) {
  h.place(h.core, Math.cos(angle) * rope, Math.sin(angle) * rope);
  Object.assign(h.core.vel, { x: -Math.sin(angle) * speed, z: Math.cos(angle) * speed });
}

/** `count` aboard and a ball of `radius`, swung without a stop: what the second lap shows. A fast swing pulls the Rope out by `stretch`. */
function swungLap({ rope, count, radius, stretch = 0, speed = 150, turn = 1, reduced = false, wheel = null, ...screen }) {
  const h = flight(screen);
  h.state.settings.video.motionReduce = reduced;
  if (wheel) h.camera.setZoom(wheel);
  h.latch(rope);
  h.grow(count, radius);
  const frames = Math.ceil(Math.PI * 2 * (rope + stretch) / speed / DT);
  const seen = { cut: 0, lost: 0, ball: 1, pilot: 1, low: Infinity, high: 0, step: 0 };
  let look = null;
  for (let i = 0; i < frames * 2; i++) {
    ballAt(h, rope + stretch, turn * i / frames * Math.PI * 2, turn * speed);
    h.follow();
    const { focus } = h.state.camera;
    if (i >= frames) {
      const ball = h.room(h.core.pos.x, h.core.pos.z, radius);
      seen.ball = Math.min(seen.ball, ball);
      seen.pilot = Math.min(seen.pilot, h.room(0, 0, h.player.radius));
      if (ball < -1e-3) seen.cut += 1 / frames;
      if (h.room(h.core.pos.x, h.core.pos.z, 0) < 0) seen.lost += 1 / frames;
      seen.low = Math.min(seen.low, h.zoom());
      seen.high = Math.max(seen.high, h.zoom());
      seen.step = Math.max(seen.step, Math.hypot(focus.x - look.x, focus.z - look.z));
    }
    look = { x: focus.x, z: focus.z };
  }
  return seen;
}
const told = seen => `cut off for ${(seen.cut * 100).toFixed(0)}% of the lap, its middle for ${(seen.lost * 100).toFixed(0)}%, room ${seen.ball.toFixed(3)}, pilot ${seen.pilot.toFixed(3)}, zoom ${seen.low.toFixed(1)} to ${seen.high.toFixed(1)}, look ${seen.step.toFixed(2)} a frame`;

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

test('on a short Rope the ball is whole above you too, and on a long one the third ship never shows less of it', t => {
  for (const reduced of [false, true]) for (const [rope, stretch] of [[40, 0], [60, 0], [70, 0], [80, 0], [90, 0], [90, 17]]) {
    const seen = swungLap({ rope, stretch, count: 3, radius: 28, reduced });
    t.diagnostic(`${rope} pulled out by ${stretch}${reduced ? ' reduced' : ''}: ${told(seen)}`);
    assert.ok(seen.ball >= 0 && seen.pilot >= 0 && seen.high / seen.low < 1.001 && seen.step < 0.01);
  }
  for (const reduced of [false, true]) for (const [rope, radius] of [[98, 53], [110, 48], [130, 28], [130, 48], [150, 28], [180, 28], [250, 28]]) {
    const two = swungLap({ rope, count: 2, radius, reduced });
    const three = swungLap({ rope, count: 3, radius, reduced });
    t.diagnostic(`${rope}, lump ${radius}${reduced ? ' reduced' : ''}: three ${told(three)}`);
    t.diagnostic(`${rope}, lump ${radius}${reduced ? ' reduced' : ''}: two ${told(two)}`);
    assert.ok(three.cut <= two.cut && three.lost <= two.lost);
    if (rope <= 180) assert.ok(three.cut === 0 && three.pilot >= 0, `a Rope of ${rope} still shows the whole ball`);
    assert.ok(three.high <= SWARM_ZOOM.open + 1e-6 && three.high / three.low < 1.001, 'and the zoom stands still');
  }
});

test('an upright phone or tablet leans to the ball instead of losing it at the sides', t => {
  for (const [width, height] of [[390, 844], [768, 1024]]) for (const wheel of [null, 282]) {
    for (const rope of [60, 90, 130]) {
      const [two, three] = [2, 3].map(count => swungLap({ rope, count, radius: 28, width, height, wheel }));
      t.diagnostic(`${width}x${height} on ${rope}, wheel ${wheel}: three ${told(three)}`);
      t.diagnostic(`${width}x${height} on ${rope}, wheel ${wheel}: two ${told(two)}`);
      assert.ok(three.cut <= two.cut && three.lost <= two.lost && three.pilot >= 0);
      assert.ok(three.high <= SWARM_ZOOM.open + 1e-6);
      if (rope === 90) assert.equal(three.lost, 0, 'the middle of the ball is always on the glass');
    }
  }
});

test('winding the Rope in and out glides, and the third ship never shows less of the ball than two', t => {
  const wind = (from, to, count) => {
    const h = flight();
    h.latch(from);
    h.grow(count, 48);
    const seen = { step: 0, ball: 1, cut: 0 };
    let look = null, angle = 0;
    const frames = Math.abs(to - from) / 69 / DT; // the winch's own rate
    for (let i = -240; i < frames + 120; i++) {
      const rope = from + (to - from) * Math.min(1, Math.max(0, i / frames));
      h.state.player.tether.restLength = rope;
      angle += 150 / rope * DT;
      ballAt(h, rope, angle, 150);
      h.follow();
      const { focus } = h.state.camera;
      if (i >= 0) {
        seen.step = Math.max(seen.step, Math.hypot(focus.x - look.x, focus.z - look.z));
        const ball = h.room(h.core.pos.x, h.core.pos.z, 48);
        seen.ball = Math.min(seen.ball, ball);
        if (ball < 0) seen.cut += DT;
      }
      look = { x: focus.x, z: focus.z };
    }
    t.diagnostic(`${from} to ${to} with ${count}: the look point moves ${seen.step.toFixed(2)} a frame at most, room ${seen.ball.toFixed(3)}, cut off for ${seen.cut.toFixed(2)} s`);
    return seen;
  };
  for (const [from, to] of [[180, 60], [60, 180]]) {
    const two = wind(from, to, 2), three = wind(from, to, 3);
    assert.ok(three.step < 4 && three.cut <= two.cut && three.ball >= two.ball);
    // Paid out at the full rate the Rope runs ahead of the view, which opens over 0.8 s.
    if (to < from) assert.ok(three.ball >= 0, 'wound in, the ball stays whole');
  }
});

test('the wheel turned under a haul asks for a distance and never kicks the view', t => {
  const notch = (h, factor) => h.camera.applyZoomCommand({ delta: h.state.camera.zoom * (factor - 1) });
  for (const [out, notches] of [[true, 1], [true, 4], [true, 6], [false, 1], [false, 3]]) {
    const h = flight();
    h.latch();
    h.grow(8, 48);
    settle(h);
    const before = h.zoom();
    const seen = { low: before, high: before };
    for (let i = 0; i < notches; i++) {
      notch(h, out ? 1.15 : 1 / 1.15);
      for (let k = 0; k < 6; k++) { h.follow(); seen.low = Math.min(seen.low, h.zoom()); seen.high = Math.max(seen.high, h.zoom()); }
    }
    settle(h);
    const asked = h.state.camera.zoom, rests = h.zoom();
    t.diagnostic(`${notches} ${out ? 'out' : 'in'}: ${before.toFixed(1)}, between ${seen.low.toFixed(1)} and ${seen.high.toFixed(1)}, rests at ${rests.toFixed(1)}, asked for ${asked.toFixed(1)}`);
    assert.ok(Math.abs(rests - Math.max(before, asked)) < 0.1, 'the wider of the two');
    assert.ok(seen.low >= before - 0.1 && seen.high <= Math.max(before, asked) + 0.1, 'and nothing past it on the way');
    // The distance he asked for is his once the haul has gone.
    h.send('haul:dropped', { count: 8, coreId: CORE });
    h.state.player.tether = { active: false, targetId: null, restLength: 0 };
    settle(h, 400);
    assert.ok(Math.abs(h.zoom() - asked) < 1, `${h.zoom()} for ${asked}`);
  }
  // In the air it is the same: the view stays with the lump.
  const flown = flight();
  flown.latch();
  flown.grow(8, 48);
  settle(flown);
  Object.assign(flown.core.vel, { x: 150, z: 0 });
  flown.letGo();
  flown.send('haul:launched', { count: 8, coreId: CORE, coreGeneration: null, speed: 150, x: 0, z: -ROPE, radius: 48 });
  for (let i = 0; i < 40; i++) {
    flown.place(flown.core, flown.core.pos.x + 150 * DT, -ROPE);
    if (i > 20 && i < 25) notch(flown, 1.15);
    flown.follow();
    assert.ok(flown.zoom() <= SWARM_ZOOM.open + 1e-6, `${flown.zoom()} in the air`);
  }
  // Past what the haul needs the view is his hand's again, at once.
  const wide = flight();
  wide.camera.setZoom(320);
  wide.latch();
  wide.grow(8, 48);
  settle(wide);
  notch(wide, 1.1);
  wide.follow();
  assert.ok(Math.abs(wide.zoom() - 352) < 0.1);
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
  for (let i = 0; i < Math.round(hitHoldS / DT) - 1; i++) look(at.x, at.z);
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

test('let go off a long Rope, at any point of the swing, the lump is whole from the first frame', t => {
  const radius = 30;
  for (const reduced of [false, true]) for (const rope of [130, 180]) {
    const seen = { ball: 1, pilot: 1 };
    for (const turn of [1, -1]) for (let k = 0; k < 24; k++) {
      const h = flight();
      h.state.settings.video.motionReduce = reduced;
      h.latch(rope);
      h.grow(4, radius);
      for (let i = -200; i <= 0; i++) {
        ballAt(h, rope, k / 24 * Math.PI * 2 + turn * i * 150 / rope * DT, turn * 150);
        h.follow();
      }
      const { pos, vel } = h.core;
      h.letGo();
      h.send('haul:launched', { count: 4, coreId: CORE, coreGeneration: null, speed: 150, x: pos.x, z: pos.z, radius });
      for (let tick = 0; tick < HAUL.flightTicks; tick++) {
        h.place(h.core, pos.x + vel.x * DT, pos.z + vel.z * DT);
        if (haulLeavesGlass(pos.x, pos.z, vel.x, vel.z)) break;
        h.follow();
        seen.ball = Math.min(seen.ball, h.room(pos.x, pos.z, radius));
        seen.pilot = Math.min(seen.pilot, h.room(0, 0, h.player.radius));
      }
    }
    t.diagnostic(`${rope}${reduced ? ' reduced' : ''}: room for the lump ${seen.ball.toFixed(3)}, the pilot ${seen.pilot.toFixed(3)}`);
    assert.ok(seen.ball >= 0 && seen.pilot >= 0);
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
  assert.ok(Math.abs(frames * DT - durationS) < 3 * DT, `with no word of an end it stops by itself after ${(frames * DT).toFixed(2)} s`);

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
  for (let i = 0; i < Math.round(hitHoldS / DT) - 2; i++) assert.equal(tail(next), true, 'its first hit is held in view');
  next.follow();
  next.follow();
  assert.equal(tail(next), false, 'and then it ends');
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
