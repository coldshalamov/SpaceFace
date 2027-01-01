import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createInputCommandHistory } from '../src/core/inputCommandSnapshot.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { applyRenderTableRow } from '../src/sim/runtime/simFacade.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { applyLaneCameraFrame, laneCameraFramePayload } from '../src/core/simLaneCommands.js';
import { chaseBounds, isChaseFlight, levelChaseFlight, stepChaseFlight } from '../src/core/flight/chaseFlight.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { TARE } from '../src/data/tare.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { enhanceMobileTouch } from '../src/systems/mobile/bridge.js';
import { createInputTapeDriver } from '../src/testing/lab/inputTape.js';
import { createChaseTrackpad } from '../src/ui/chaseTrackpad.js';

const dt = 1 / 60;

function rig() {
  const state = createGameState(173);
  const ship = { id: 1, type: 'ship', isPlayer: true, alive: true, flags: {}, mass: 24, radius: 6,
    hull: 100, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
    boost: { max: 100, energy: 100 },
    data: { defId: 'ship_kestrel' }, physicsBody: { schemaVersion: 1, radius: 6, mass: 24,
      inertiaY: 48, dynamic: true, ccd: true, revision: 0 } };
  Object.assign(state, { mode: 'flight', playerId: 1, entities: new Map([[1, ship]]), entityList: [ship],
    player: { alive: true, tether: { active: false } }, ui: { screenStack: [] } });
  Object.assign(state.settings.gameplay, { steeringView: 'racing', physicsBackend: 'rapier-dynamic' });
  const bus = createBus();
  const host = Object.assign(Object.create(input), { state, bus, _keys: {}, _ndc: { x: 0, y: 0 },
    _screen: { x: 0, y: 0, active: false }, gamepad: null, touch: null,
    helpers: { raycastToPlane: () => ({ x: 125, z: 73 }) } });
  const flight = Object.create(flightV3);
  flight.init({ state, bus });
  function fly(...codes) {
    host._keys = Object.fromEntries(codes.map(code => [code, true]));
    state.tick++;
    state.simTime += dt;
    host.update(dt, state);
    flight._stepCraft(ship, state.input, dt, state, true);
    return consumePhysicsCommand(ship).control;
  }
  return { state, ship, host, fly };
}

test('the worker carries actual chase cruise, paid boosts and braking on the same row as the pilot pose', () => {
  const { state, ship, fly } = rig();
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const pilot = { id: ship.id, type: 'ship', pos: {}, prevPos: {}, vel: {}, flags: {} };
  function readDrive(...keys) {
    fly(...keys);
    writer.writeTick(state, state.tick, state.simTime, 0);
    applyRenderTableRow(pilot, reader.latest({}).slot.rows, 0);
    assert.equal(state.input.moveZ, 0, 'raw forward is unused in chase');
    assert.equal(pilot.flags.boosting === true, ship.flags.boosting === true);
    return pilot.presentationThrottle;
  }
  assert.equal(readDrive(), 0);
  const launch = readDrive('KeyS');
  assert.ok(launch > 0 && launch < 0.1, 'the first climb eases into thrust');
  for (let i = 0; i < 45; i++) readDrive('KeyD');
  const bank = readDrive();
  assert.ok(bank > 0.6 && bank < 0.69, 'the released stick leaves the engine in cruise');
  assert.equal(readDrive('ShiftLeft'), 1);
  assert.equal(pilot.flags.boosting, true);
  assert.ok(Math.abs(readDrive() - 0.68) < 0.01);
  assert.equal(readDrive('KeyX'), 0);
  assert.equal(readDrive(), 0);
});

test('undocking clears the pilot tracer veto on the same accepted row as coasting speed', () => {
  const { state, ship } = rig();
  ship.occupantGeneration = 7;
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const flags = { docked: true, forceRender: true };
  const pilot = { id: ship.id, type: 'ship', occupantGeneration: 7, pos: {}, prevPos: {}, vel: {}, flags };
  ship.flags.docked = false;
  ship.vel.x = 616;
  writer.writeTick(state, 1, dt, 0);
  const undocked = reader.latest({}).slot.rows;
  assert.equal(applyRenderTableRow(pilot, undocked, 0), true);
  assert.equal(pilot.vel.x, 616);
  assert.equal(pilot.flags.docked, false);
  assert.equal(pilot.flags, flags);
  assert.equal(flags.forceRender, true);

  ship.flags.docked = true;
  ship.vel.x = 0;
  writer.writeTick(state, 2, 2 * dt, 0);
  const docked = reader.latest({}).slot.rows;
  assert.equal(applyRenderTableRow(pilot, docked, 0), true);
  assert.equal(flags.docked, true);
  pilot.occupantGeneration++;
  assert.equal(applyRenderTableRow(pilot, undocked, 0), false);
  assert.equal(flags.docked, true, 'an older occupant cannot unpark its replacement');
  assert.equal(pilot.vel.x, 0);
});

test('trackpad steers the production Chase ship without claiming aim, holds at rest and lifts cleanly', () => {
  const { state, host, fly, ship } = rig();
  state.settings.gameplay.chaseTrackpad = 'precision';
  let read, stops = 0;
  const pad = createChaseTrackpad(d => host.ingestLaneDomEvent(d), {
    subscribe(fn) { read = fn; return () => stops++; },
  });
  host._screen.active = true;
  host._aimSource = 'pointer';
  pad.tick('precision', 0);
  const pair = (x, y) => [{ id: 2, x, y }, { id: 5, x: x + 26, y }];
  read(pair(20, 40));
  read(pair(20.5, 40.25));
  pad.tick('precision', 10);
  assert.equal(fly().force.x, 0);
  read(pair(32, 28).reverse());
  pad.tick('precision', 20);
  assert.ok(fly().force.x > 0);
  assert.ok(ship.bank > 0 && ship.pitch < 0);
  assert.equal(host._aimSource, 'pointer');
  assert.equal(state.input.fire, false);
  assert.equal(state.input.manualFlightInput, true);
  const turn = state.input.turnIntent;
  assert.ok(Math.abs(turn - Math.SQRT1_2) < 1e-6);
  fly();
  assert.equal(state.input.turnIntent, turn, 'stationary fingers keep the chosen control position');
  read([]);
  fly();
  assert.equal(state.input.turnIntent, 0);
  assert.equal(state.input.pitchIntent, 0);
  const stale = read;
  pad.stop();
  pad.tick('precision', 40);
  stale(pair(5, 5)); stale(pair(20, 20));
  pad.tick('precision', 50);
  fly();
  assert.equal(state.input.turnIntent, 0);
  assert.equal(stops, 1);
  pad.stop();
});

test('a twist rolls once in the chosen direction, including twist and lift in a single batch', () => {
  for (const sign of [-1, 1]) {
    const { state, host, fly } = rig();
    state.settings.gameplay.chaseTrackpad = 'precision';
    let read;
    const messages = [];
    const pad = createChaseTrackpad(d => {
      messages.push([d.turn, d.pitch, d.roll, d.cancel]);
      host.ingestLaneDomEvent(d);
    }, { subscribe(fn) { read = fn; } });
    pad.tick('precision', 0);
    const pair = (x,y) => [{ id: 1, x: -x, y: -y }, { id: 2, x, y }];
    read(pair(20, 0));
    read(pair(10, 0));
    fly();
    assert.ok(!state.input.breakRight && !state.input.breakLeft, 'pinch does not roll');
    read(pair(10, sign * 10).reverse());
    read(pair(2, sign * 16));
    read([]);
    read([]);
    assert.deepEqual(messages, [[0, 0, sign, false], [0, 0, 0, false]],
      'the first lift centres once without cancelling the queued roll');
    fly();
    assert.equal(state.input[sign > 0 ? 'breakRight' : 'breakLeft'], true);
    assert.equal(state.input[sign < 0 ? 'breakRight' : 'breakLeft'], undefined);
    assert.equal(state.input.turnIntent, 0);
    fly();
    assert.ok(!state.input.breakRight && !state.input.breakLeft);
    read(pair(20, 0)); read(pair(8, sign * 10));
    host.ingestLaneDomEvent({ type: 'blur' });
    fly();
    assert.ok(!state.input.breakRight && !state.input.breakLeft, 'blur clears queued twist');
  }
});

test('Chase hands both axes to the pilot together and slides on a held roll', () => {
  const { state, host, fly } = rig();
  const pad = createChaseTrackpad(d => host.ingestLaneDomEvent(d));
  state.settings.gameplay.chaseTrackpad = 'scroll';
  const swipe = { deltaMode: 0, deltaX: -20, deltaY: -10 };
  pad.tick('scroll', 0);
  pad.wheel(swipe, 10);
  pad.tick('scroll', 11);
  fly('KeyW');
  assert.equal(state.input.turnIntent, 0);
  fly('KeyA');
  assert.equal(state.input.pitchIntent, 0);
  fly('ShiftLeft');
  const turn = state.input.turnIntent;
  assert.ok(turn > 0 && state.input.pitchIntent > 0);
  fly('Space');
  state.simTime += 0.2;
  fly('Space', 'KeyA');
  assert.equal(state.input.moveX, -1);
  assert.equal(state.input.turnIntent, 0);
  assert.equal(state.input.pitchIntent, 0);
  fly('Space');
  assert.equal(state.input.moveX, turn);
  assert.equal(state.input.turnIntent, 0);
  fly();
  assert.equal(state.input.turnIntent, turn);
});

test('opt-in scroll steering centres on silence and cannot take a mouse notch, pinch or overhead helm', () => {
  const { state, host, fly } = rig();
  const pad = createChaseTrackpad(d => host.ingestLaneDomEvent(d));
  const swipe = { deltaMode: 0, deltaX: -20, deltaY: 7 };
  assert.equal(pad.wheel(swipe, 0), false);
  state.settings.gameplay.chaseTrackpad = 'scroll';
  pad.tick('scroll', 10);
  for (const patch of [{ deltaMode: 1 }, { deltaY: 100 }, { ctrlKey: true }, { shiftKey: true }]) {
    assert.equal(pad.wheel({ ...swipe, ...patch }, 10), false);
  }
  assert.equal(pad.wheel(swipe, 20), true);
  assert.equal(pad.wheel({ ...swipe, shiftKey: true }, 21), true, 'boost during a swipe keeps steering');
  assert.equal(pad.wheel({ ...swipe, deltaX: -95 }, 21), true, 'a fast swipe must not reel the Rope');
  pad.tick('scroll', 21);
  fly();
  assert.ok(state.input.turnIntent > 0 && state.input.pitchIntent < 0);
  pad.tick('scroll', 120);
  assert.equal(pad.wheel({ ...swipe, shiftKey: true }, 120), false, 'a new Shift-wheel stays available');
  fly();
  assert.equal(state.input.turnIntent, 0);
  pad.wheel(swipe, 130);
  pad.tick('scroll', 131);
  state.settings.gameplay.steeringView = 'overhead';
  state.settings.gameplay.steeringViewChosen = true;
  fly();
  assert.equal(state.input.turnIntent, 0);
  assert.equal(state.input.pitchIntent, undefined);
  state.settings.gameplay.steeringView = 'racing';
  fly();
  assert.equal(state.input.turnIntent, 0, 'no old steering after switching back');
});

test('a missing Precision API reports the fallback once and still permits two-finger steering', () => {
  const messages = [];
  let warned = 0;
  const pad = createChaseTrackpad(d => messages.push(d), { subscribe(cb) { cb(null); } }, () => warned++);
  for (let i = 0; i < 2; i++) {
    pad.tick('precision', 1);
    assert.equal(pad.wheel({ deltaMode: 0, deltaX: -20, deltaY: 0 }, 5), true);
    pad.tick('precision', 10);
    assert.ok(messages.at(-1).turn > 0);
    pad.stop();
    assert.equal(messages.at(-1).cancel, true);
  }
  assert.equal(warned, 1);
});

test('a desktop bridge failure still releases the helm and leaves scroll usable', () => {
  const messages = [];
  let stale;
  const fail = () => { throw new Error('desktop disconnected'); };
  const pad = createChaseTrackpad(d => messages.push(d), {
    subscribe(fn) { if (stale) { stale = fn; fail(); } stale = fn; return fail; },
  });
  pad.tick('precision', 0);
  pad.stop();
  assert.equal(messages.at(-1).cancel, true);
  pad.tick('precision', 1);
  stale([{ id: 1, x: 0, y: 0 }, { id: 2, x: 10, y: 0 }]);
  pad.wheel({ deltaMode: 0, deltaX: 20, deltaY: 0 }, 5);
  pad.tick('precision', 10);
  assert.ok(messages.at(-1).turn < 0);
});

test('a recovered Precision pair takes over from scroll and hands aim back without interrupting fire', () => {
  const { state, host, fly } = rig();
  state.settings.gameplay.chaseTrackpad = 'precision';
  let read;
  const pad = createChaseTrackpad(d => host.ingestLaneDomEvent(d), { subscribe(fn) { read = fn; } });
  const mouse = (type, x) => host.ingestLaneDomEvent({ type, button: 0, clientX: x, clientY: 34 });
  const pair = x => [{ id: 1, x, y: 0 }, { id: 2, x: x + 20, y: 0 }];
  const swipe = { deltaMode: 0, deltaX: 20, deltaY: 0 };
  pad.tick('precision', 0);
  read(null);
  assert.equal(pad.wheel(swipe, 5), true);
  pad.tick('precision', 10);
  mouse('mousedown', 30);
  mouse('mousemove', 37);
  fly();
  assert.ok(state.input.turnIntent < 0 && state.input.fire);
  assert.equal(host._screen.x, 37);
  read(pair(0));
  read(pair(14));
  pad.tick('precision', 150);
  fly();
  assert.equal(state.input.turnIntent, 1, 'the scroll timeout cannot centre a recovered physical stick');
  read([]);
  mouse('mousemove', 53);
  fly();
  assert.equal(state.input.turnIntent, 0);
  assert.equal(host._screen.x, 53);
  assert.equal(state.input.fire, true);
  assert.equal(pad.wheel(swipe, 160), false, 'ordinary scrolling returns after lift');
  mouse('mouseup', 53);
  fly();
  assert.equal(state.input.fire, false);
});

test('manual chase converts W/S to dive/climb and A/D to bank plus physical steering', () => {
  for (const sign of [-1, 1]) {
    const { state, ship, fly } = rig();
    assert.equal(fly().force.x, 0, 'changing views at rest never starts the engine');
    const command = sign < 0 ? fly('KeyW', 'KeyA') : fly('KeyS', 'KeyD');
    assert.equal(state.input.pitchIntent, sign);
    assert.equal(state.input.moveZ, 0);
    assert.equal(state.input.brake, false);
    assert.ok(ship.pitch * sign > 0 && ship.vel.y * sign > 0);
    assert.ok(ship.bank * sign > 0 && command.torque.y * sign > 0);
    assert.ok(command.force.x > 0);
    assert.ok(fly().force.x > 0, 'cruise continues after release');
    fly('KeyX');
    assert.equal(fly().force.x, 0, 'a stop disarms cruise');
    assert.ok(fly('ShiftLeft').force.x > 0);
    assert.equal(ship.flags.boosting, true);
    state.ui.screenStack.push('pause');
    fly();
    assert.equal(state.input.pitchIntent, undefined);
    assert.equal(ship._chaseThrottle, 0);
  }
});

test('zoom override reaches the worker immediately, clears explicitly and respects race controls', () => {
  const { state, fly, ship } = rig();
  const camera = { zoomView: 'overhead', viewMix: 1 };
  applyLaneCameraFrame(state, laneCameraFramePayload(camera));
  fly('KeyW');
  assert.equal(state.input.moveZ, 1);
  assert.equal(state.input.pitchIntent, undefined);
  camera.zoomView = null;
  camera.viewMix = 0;
  applyLaneCameraFrame(state, laneCameraFramePayload(camera));
  state.settings.controls.bindings = { forward: ['KeyI'] };
  fly('KeyI');
  assert.equal(state.input.pitchIntent, -1);
  ship.vel.x = 120;
  fly('KeyS');
  assert.equal(state.input.brake, false);
  state.missions = { active: [{ type: 'race', status: 'active' }] };
  assert.equal(isChaseFlight(state), false);
  fly('KeyS');
  assert.equal(state.input.brake, true);
});

test('chase bounds, level release and overhead return work across simulation rates', () => {
  const heights = [];
  for (const hz of [30, 60, 120]) {
    const { ship, state } = rig();
    ship.vel.x = 100;
    const step = pitch => {
      stepChaseFlight(ship, state, { turn: pitch, throttle: 0 }, pitch, 1 / hz, 1);
      ship.pos.y += ship.vel.y / hz;
    };
    for (let i = 0; i < hz / 2; i++) step(1);
    heights.push(ship.pos.y);
    assert.ok(ship.pos.y > 15 && ship.bank > 0.85);
    for (let i = 0; i < 4 * hz; i++) step(1);
    assert.ok(ship.pos.y > 140 && ship.pos.y < 144 && ship.pitch < 0.01);
    for (let i = 0; i < hz; i++) step(0);
    assert.ok(ship.pos.y > 138 && ship.pos.y < 144, 'letting go keeps the chosen altitude');
    assert.ok(Math.abs(ship.vel.y) < 0.1 && ship.bank === 0 && ship.pitch === 0);
    for (let i = 0; i < 3 * hz; i++) {
      levelChaseFlight(ship, 1 / hz);
      ship.pos.y += ship.vel.y / hz;
    }
    assert.equal(ship._chaseFlight, false);
    assert.ok(Math.abs(ship.pos.y) < 0.025 && ship.vel.y === 0);
    state.run = { arenaId: FOUNDRY_ARENA_ID };
    for (let i = 0; i < 2 * hz; i++) step(-1);
    assert.equal(chaseBounds(state, ship).floorY, -17);
    assert.ok(ship.pos.y >= -17 && ship.pos.y < -16);
  }
  assert.ok(Math.max(...heights) - Math.min(...heights) < 2);
});

test('Adventure keeps the altitude a pilot levels at while Swarm still returns to its deck', () => {
  for (const kind of ['adventure', 'survival']) for (const y of [-50, 60, 2]) {
    const { ship, state } = rig();
    state.run = { ...state.run, kind };
    ship.pos.y = y;
    ship.vel.x = 100;
    ship.vel.y = y === 2 ? 0 : 20;
    for (let i = 0; i < 420; i++) {
      stepChaseFlight(ship, state, { turn: 0, throttle: 0 }, 0, dt, 1);
      ship.pos.y += ship.vel.y * dt;
    }
    assert.ok(Math.abs(ship.vel.y) < 0.1);
    assert.equal(ship.vel.x, 100);
    if (kind === 'adventure' && y !== 2) assert.ok(Math.abs(ship.pos.y - y) < 4, kind + ' ' + y);
    else assert.ok(Math.abs(ship.pos.y) < 0.5, kind + ' ' + y);
  }
});

test('opening a screen keeps the altitude, but autopilot, a berth and overhead return to the plane', () => {
  const cases = {
    screen: state => state.ui.screenStack.push('pause'),
    autopilot: state => { state.nav = { ...state.nav, autopilot: { active: true } }; },
    docked: state => { state.ui.docked = true; },
    overhead: state => Object.assign(state.settings.gameplay, { steeringView: 'overhead', steeringViewChosen: true }),
  };
  for (const [name, apply] of Object.entries(cases)) {
    const { ship, state } = rig();
    ship.pos.y = 60;
    stepChaseFlight(ship, state, { turn: 0 }, 0, dt, 1);
    apply(state);
    for (let i = 0; i < 180; i++) {
      levelChaseFlight(ship, dt, state);
      ship.pos.y += ship.vel.y * dt;
    }
    if (name === 'screen') assert.equal(ship.pos.y, 60);
    else assert.ok(Math.abs(ship.pos.y) < 0.03, name + ' ' + ship.pos.y);
  }
});

test('a sustained dive crosses the old limit and eases into an inward cushion on both edges', () => {
  for (const hz of [15, 30, 60, 120]) for (const sign of [-1, 1]) {
    const { ship, state } = rig();
    const limit = sign < 0 ? 72 : 144;
    ship.vel.x = 100;
    const step = () => {
      stepChaseFlight(ship, state, { turn: 0, throttle: 0 }, sign, 1 / hz, 1);
      ship.pos.y += ship.vel.y / hz;
      assert.ok(ship.pos.y * sign < limit, 'no hard collision required to stop');
    };
    for (let i = 0; i < hz; i++) step();
    assert.ok(ship.pos.y * sign > 45 && ship.vel.y * sign > 45);
    for (let i = 0; i < 4 * hz; i++) step();
    assert.ok(ship.pos.y * sign > limit - 4 && Math.abs(ship.vel.y) < 0.1);
    ship.pos.y = sign * limit;
    step();
    assert.ok(ship.vel.y * sign < 0, 'holding outward at the wall gently returns the hull');
    const y = ship.pos.y;
    levelChaseFlight(ship, 1 / hz);
    assert.equal(ship.pos.y, y, 'only physics moves the hull on a camera switch');
    assert.ok(ship.vel.y * sign < 0 && Math.abs(ship.vel.y) < 90);
  }
});

test('authored depth boxes still narrow the chase lane on each side independently', () => {
  const { ship, state } = rig();
  state.depthBoxes = [{ at: { x: 0, z: 0 }, halfX: 10, halfZ: 10, floorY: -18, ceilingY: 0 }];
  assert.deepEqual(chaseBounds(state, ship), { floorY: -18, ceilingY: 0 });
  stepChaseFlight(ship, state, { turn: 0 }, 1, dt, 1);
  assert.equal(ship.pitch, 0);
  assert.equal(ship.vel.y, 0);
});

test('holding climb across the Dione scale pit never pitches the ship down into it', () => {
  const { ship, state } = rig();
  const pit = TARE.counterweight.box;
  state.depthBoxes = [pit];
  Object.assign(ship.pos, pit.at, { y: 40 });
  stepChaseFlight(ship, state, { turn: 0 }, 1, dt, 1);
  assert.ok(ship.pitch > 0 && ship.vel.y > 0);
  ship.pos.y = -20;
  assert.equal(chaseBounds(state, ship).ceilingY, pit.ceilingY);
});

test('an empty capacitor cannot start chase cruise', () => {
  const { ship, fly } = rig();
  ship.boost.energy = 0;
  for (let i = 0; i < 30; i++) assert.equal(fly('ShiftLeft').force.x, 0);
  assert.equal(fly().force.x, 0);
});

test('pitch and pointer height survive worker input, fixed-tick command record and sticky lab tape', () => {
  const { state, host, fly } = rig();
  host.helpers = {};
  host._screen.active = true;
  host.ingestLaneDomEvent({ type: 'cursorProjection', x: 15, y: -23, z: 72 });
  fly('KeyS');
  assert.deepEqual(state.input.aimWorld, { x: 15, y: -23, z: 72 });
  const history = createInputCommandHistory({ capacity: 2 });
  history.record(1, state.input);
  const driver = createInputTapeDriver(history.toTape());
  state.input.pitchIntent = 0;
  driver.apply(state, 1, dt);
  assert.equal(state.input.pitchIntent, 1);
  assert.equal(state.input.aimWorld.y, -23);
  state.input.pitchIntent = 0;
  driver.resetFromTape(1, 1, state);
  assert.equal(state.input.pitchIntent, 1);
  host.ingestLaneDomEvent({ type: 'cursorProjection', x: null, z: null });
  fly();
  assert.equal('y' in state.input.aimWorld, false);
  host.ingestLaneDomEvent({ type: 'cursorProjection', x: 51, z: 94 });
  fly();
  assert.deepEqual(state.input.aimWorld, { x: 51, z: 94 });
});

test('linked controller sticks separate steering from aim while chasing', () => {
  const { state, host, fly } = rig();
  state.settings.controls.gamepad.scheme = 'twinstick';
  host.gamepad = { isConnected: () => true, tick() {}, actions: {}, helmGestureEdge: true,
    axes: { leftX: -0.6, leftY: 0.7, rightX: 1, rightY: 0 } };
  fly();
  assert.ok(state.input.turnIntent < 0 && state.input.pitchIntent > 0);
  assert.equal(state.input.turnIntentFromAim, false);
  assert.equal(state.input.aimFromStick, true);
  assert.equal(state.input.brake, false);
  host.gamepad.actions.brake = { pressed: true, held: true };
  fly();
  assert.equal(state.input.brake, true);
});

test('touch stick pull climbs during the camera blend and the Back button stops', () => {
  const { state, host, fly } = rig();
  state.camera = { viewMix: 0.1 };
  const touch = host.touch = {};
  enhanceMobileTouch(touch, { state }, {
    doc: { body: { classList: { contains: () => false } }, documentElement: { dataset: {} } },
    win: { innerWidth: 390, innerHeight: 844, navigator: { maxTouchPoints: 5 }, matchMedia: () => ({ matches: true }) },
    mountView: () => ({ root: {}, render() {}, destroy() {}, cancelAll() {}, applyConfig() {} }),
  });
  touch.autoDetect();
  const model = touch.mobile.model;
  model.begin(1, 'stick', 100, 200, 0, 70);
  model.move(1, 100, 270, 100);
  fly();
  assert.equal(state.input.pitchIntent, 1);
  assert.equal(state.input.brake, false);
  model.begin(2, 'reverse', 200, 300, 120);
  fly();
  assert.equal(state.input.brake, true);
  touch.destroy();
});

test('cancelled opposing keys keep Chase helm and deadzoned scroll tails do not capture Shift-wheel', () => {
  const { state, host, fly } = rig();
  const pad = createChaseTrackpad(d => host.ingestLaneDomEvent(d));
  state.settings.gameplay.chaseTrackpad = 'scroll';
  pad.tick('scroll', 0);
  // Deadzoned scroll (2.2 * 0.55 = 1.21 <= DEAD_MM 1.25) must not arm Shift-wheel capture.
  assert.equal(pad.wheel({ deltaMode: 0, deltaX: -2.2, deltaY: 0 }, 10), true);
  assert.equal(pad.wheel({ deltaMode: 0, deltaX: 0, deltaY: 100, shiftKey: true }, 50), false);
  // Active swipe + deadzoned tail must still release Shift-wheel after 90 ms from the real swipe.
  pad.wheel({ deltaMode: 0, deltaX: -20, deltaY: -10 }, 100);
  pad.tick('scroll', 101);
  pad.wheel({ deltaMode: 0, deltaX: -2.2, deltaY: 0 }, 170);
  assert.equal(pad.wheel({ deltaMode: 0, deltaX: 0, deltaY: 100, shiftKey: true }, 240), false);
  // Opposing keyboard directional inputs that cancel to 0 must still block trackpad steering/slide.
  pad.wheel({ deltaMode: 0, deltaX: -20, deltaY: -10 }, 300);
  pad.tick('scroll', 301);
  host.applyWheelVerb({ action: 'strafeLeft', phase: 'toggle' });
  fly('Period');
  assert.equal(state.input.turnIntent, 0);
  assert.equal(state.input.pitchIntent, 0);
  fly('Space', 'Period');
  state.simTime += 0.2;
  fly('Space', 'Period');
  assert.equal(state.input.moveX, 0);
  assert.equal(state.input.pitchIntent, 0);
});
