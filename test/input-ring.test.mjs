import { test } from 'node:test';
import assert from 'node:assert/strict';
import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };
import { createInputRing } from '../src/core/inputRing.js';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createBus } from '../src/core/eventBus.js';
import { laneDomEvent } from '../src/core/simLaneCommands.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';

test('a level run reduces to the latest samples on each side of an edge, including target identity', () => {
  const input = createInputRing();
  const wire = createSimCommandRing();
  const dom = d => pushLaneCommand(wire, {kind: 'domEvent', d});
  const slide = n => {
    for (let i = 1; i <= n; i++) {
      dom({ type: 'mousemove', movementX: 1, movementY: -2, clientX: i });
      dom({ type: 'cursorProjection', x: i, z: -i });
      pushLaneCommand(wire, { kind: 'camera', p: { x: i } });
    }
  };
  slide(1025);
  const selected = { targetId: 7, occupantGeneration: 81 };
  dom({ type: 'keydown', code: 'KeyF', timeStamp: 31, tetherPreview: { selected } });
  slide(3);
  dom({ type: 'keyup', code: 'KeyF', timeStamp: 54 });
  dom({ type: 'touchFrame', edge: true, frame: { active: true, actions: { fire: true } } });
  dom({ type: 'touchFrame', edge: true, frame: { active: true, fireReleased: true } });
  dom({ type: 'blur' });
  assert.equal(wire.size, 11, 'a thousand device samples collapse before transport');
  assert.ok(wire.hasControls);
  for (const env of wire.drain()) input.push(env);
  assert.equal(wire.hasControls, false);
  const batch = input.drain();
  assert.equal(input.length, 0);
  assert.deepEqual(batch.map(env => env.p.d?.type ?? env.t), [
    'mousemove', 'cursorProjection', 'camera', 'keydown', 'mousemove', 'cursorProjection', 'camera',
    'keyup', 'touchFrame', 'touchFrame', 'blur',
  ]);
  assert.equal(batch[0].p.d.movementY, -2050);
  assert.equal(batch[1].p.d.x, 1025);
  assert.equal(batch[3].p.d.tetherPreview.selected, selected);
  assert.equal(batch[4].p.d.movementX, 3);
  assert.equal(batch[5].p.d.x, 3);
  assert.deepEqual([batch[3].p.d.timeStamp, batch[7].p.d.timeStamp], [31, 54]);
  for (let i = 1; i < batch.length; i++) assert.ok(batch[i].seq > batch[i-1].seq);
});

test('UI writes, pointer motion and rapid press/release pairs keep order through both queues', () => {
  const wire = createSimCommandRing(), worker = createInputRing();
  for (let i = 0; i < 2; i++) {
    wire.pushControl({type:'mousemove', movementX: 8});
    wire.pushControl({type:'mousedown', button:0, timeStamp:i*2});
    wire.pushControl({type:'mouseup', button:0, timeStamp:i*2+1});
    wire.pushInputWrite('fire',false);
    wire.sealWrites();
    wire.pushControl({type:'cursorProjection',x:i,z:2});
    for (const env of wire.drain()) worker.push(env);
  }
  const steps = worker.drain();
  assert.deepEqual(steps.map(x=>x.p.d?.type ?? x.t),
    Array(2).fill(['mousemove','mousedown','mouseup','input','cursorProjection']).flat());
  assert.deepEqual(steps.filter(x=>x.p.d?.button===0).map(x=>x.p.d.timeStamp),[0,1,2,3]);
});

test('a new flight discards pending controls, leaving ordered settings and RPCs intact', () => {
  const q = createInputRing();
  const wire = createSimCommandRing();
  pushLaneCommand(wire, {kind:'domEvent', d:{type:'keydown',code:'KeyW'}});
  wire.pushSettings('controls', { invertY: true });
  wire.pushRpc('save', 'save', {});
  pushLaneCommand(wire, {kind:'camera', p:{x:12}});
  for (const env of wire.drain()) q.push(env);
  assert.equal(q.discardFlightInput(), 2);
  assert.deepEqual(q.drain().map(env => env.t), ['settings', 'rpc']);
});

test('a held worker reply cannot eat quick analog trigger taps, touch edges or focus loss', t => {
  const posts = [];
  let receive;
  const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }));
  const pad = { connected: true, index: 0, id: 'pad', mapping: 'standard', axes: [0,0,0,0], buttons };
  const before = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad], configurable: true });
  t.after(() => { if (before) Object.defineProperty(navigator, 'getGamepads', before); else delete navigator.getGamepads; });
  const state = { mode: 'flight', timeScale: 1, tick: 0, simTime: 0, entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } }, meta: { seed: 1 }, ui: { screenStack: [] }, render: {}, input: {} };
  const lane = createSimLaneRuntime({ state, registry: {}, bus: createBus(), clockMode: 'worker-local',
    flags: { lane:'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({ post(msg) { posts.push(msg); }, onMessage(h) { receive = h; }, terminate() {} }),
  });
  t.after(() => lane.close());
  receive({ kind:'ready', seq:posts[0].seq, leanTransport:{ enabled:true, renderTable:false } });
  lane.runner.setClockActive(true);
  for (const value of [0, 0.65, 0.75, 0.19, 0.83, 0]) {
    buttons[7].value = value;
    lane.runner.prepareWithoutAdvance();
  }
  laneDomEvent({ type:'touchFrame', edge:true, frame:{active:true, actions:{fire:true}} });
  laneDomEvent({ type:'touchFrame', edge:true, frame:{active:true, fireReleased:true} });
  state.timeScale = 0;
  laneDomEvent({ type:'blur' });
  const q = createInputRing();
  for (const msg of posts) if (msg.kind === 'clockCommand') for (const env of msg.commands) q.push(env);
  const hand = q.drain().filter(env => env.t === 'dom').map(env => env.p.d);
  const samples = hand.filter(d => d.type === 'gamepadFrame' && d.edge);
  assert.deepEqual(samples.map(d => d.frame.pads[0].buttons[7].value), [0, 0.65, 0.19, 0.83, 0]);
  assert.deepEqual(hand.filter(d => d.edge && d.type === 'touchFrame').map(d => !!d.frame.fireReleased), [false,true]);
  assert.equal(hand.filter(d => d.type === 'blur').length, 1);
});

test('the worker accepts each flight edge once and only from the active run', () => {
  let run = 2;
  const page = createSimCommandRing(() => run);
  const worker = createInputRing(() => run);
  page.pushControl({ type: 'keydown', code: 'KeyW' });
  page.pushSettings('controls', { invertY: true });
  const [press, settings] = page.drain();
  worker.push(press);
  worker.push(settings);
  assert.equal(press.run, 2);
  assert.equal(worker.discardFlightInput(), 1);
  run++;
  page.pushControl({ type: 'keydown', code: 'KeyD' });
  const [newPress] = page.drain();
  worker.push(press);
  worker.push(newPress);
  worker.push(newPress);
  assert.deepEqual(worker.drain(), [settings, newPress]);
  worker.push(newPress);
  assert.deepEqual(worker.drain(), []);
});

function liveTransportLane(t) {
  const parts = buildSimInitParts();
  const posts = [];
  let receive = null;
  const state = {
    mode: 'flight', timeScale: 1, tick: 0, simTime: 0, entities: new Map(), entityList: [],
    settings: { controls: { mouse: {} } }, meta: { seed: 1 }, ui: { screenStack: [] }, render: {}, input: {},
  };
  const lane = createSimLaneRuntime({
    state, registry: {}, bus: createBus(), clockMode: 'worker-local', helpers: {},
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({
      simInitParts: parts, terminate() {},
      post(message) { posts.push(message); },
      onMessage(handler) { receive = handler; },
    }),
  });
  t.after(() => lane.close());
  const worker = createLeanWorkerHarness({ init: posts[0], host: null });
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: worker.ready });
  lane.runner.setClockActive(true);
  return {
    lane, state, posts, receive, worker,
    commands: () => posts.filter(message => message.kind === 'clockCommand'),
  };
}

test('a fresh flight key after a perk reaches the worker after the card closes, even between pictures', t => {
  const f = liveTransportLane(t);
  const pump = () => f.lane.runner.prepareWithoutAdvance();
  f.state.ui.screenStack.push('pilotCards');
  pump();
  const first = f.commands()[0];
  f.state.ui.screenStack.pop();
  // A UI press and a carried repeat must not wake flight controls.
  laneDomEvent({ type: 'keydown', code: 'Enter', blocked: true, repeat: false });
  laneDomEvent({ type: 'keydown', code: 'KeyF', blocked: false, repeat: true });
  laneDomEvent({ type: 'keydown', code: 'Tab', blocked: false, repeat: false });
  laneDomEvent({ type: 'keydown', code: 'KeyW', blocked: false, repeat: false });
  pump();
  f.worker.publish({
    commandSequence: first.commandSequence, stateTick: 0, simTime: 0, lifecycleGeneration: 0,
    clockDiagnostics: { appliedCommandSequence: first.commandSequence, steps: 0 },
  }, { deliver: f.receive });
  const wire = f.commands().flatMap(msg => msg.commands);
  const edges = wire.filter(env => env.t === 'ui' || env.p?.d?.type === 'keydown');
  assert.deepEqual(edges.map(env => env.t === 'ui' ? env.p.screenStackLen : env.p.d.code),
    [1, 'Enter', 'KeyF', 0, 'Tab', 'KeyW']);
});

test('the first combat stick displacement belongs to flight once the card is gone', t => {
  const f = liveTransportLane(t);
  f.state.input.autoFire = true;
  f.state.ui.screenStack.push('pilotCards');
  f.lane.runner.prepareWithoutAdvance();
  const first = f.commands()[0];
  f.state.ui.screenStack.pop();
  const slide = (movementX, neutralize) => laneDomEvent({
    type: 'mousemove', overFlightCanvas: !neutralize, neutralize,
    clientX: 800, clientY: 450, movementX, movementY: 0,
  });
  slide(13, true);
  slide(80, false);
  slide(10, false);
  f.lane.runner.prepareWithoutAdvance();
  f.worker.publish({
    commandSequence: first.commandSequence, stateTick: 0, simTime: 0, lifecycleGeneration: 0,
    clockDiagnostics: { appliedCommandSequence: first.commandSequence, steps: 0 },
  }, { deliver: f.receive });
  const wire = f.commands().flatMap(msg => msg.commands);
  const events = wire.filter(env => env.t === 'ui' || env.p?.d?.type === 'mousemove');
  assert.deepEqual(events.map(env => env.t === 'ui' ? env.p.screenStackLen : env.p.d.movementX),
    [1, 13, 0, 90]);
});

for (const press of [
  { type: 'mousedown', button: 2, overFlightCanvas: true },
  { type: 'touchThrow', select: true, x: 20, z: 30 },
  { type: 'touchThrow', box: { x: 20, z: 30, w: 40, h: 50 } },
]) {
  test(`the worker sees the closed card before a new ${press.box ? 'box' : press.select ? 'touch pick' : 'right click'}`, t => {
    const f = liveTransportLane(t);
    f.state.ui.screenStack.push('pilotCards');
    f.lane.runner.prepareWithoutAdvance();
    const first = f.commands()[0];
    f.worker.publish({
      commandSequence: first.commandSequence, stateTick: 0, simTime: 0, lifecycleGeneration: 0,
      clockDiagnostics: { appliedCommandSequence: first.commandSequence, steps: 0 },
    }, { deliver: f.receive });
    f.state.ui.screenStack.pop();
    laneDomEvent(press);
    const wire = f.commands().flatMap(msg => msg.commands);
    const events = wire.filter(env => env.t === 'ui' || env.p?.d?.type === press.type);
    assert.deepEqual(events.map(env => env.t === 'ui' ? env.p.screenStackLen : env.p.d.type),
      [1, 0, press.type]);
  });
}

test('a pad tap between two draws survives a pending worker reply', t => {
  const before = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
  const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }));
  const pad = { connected: true, index: 0, id: 'test', mapping: 'standard', axes: [0,0,0,0], buttons };
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
  t.after(() => { if (before) Object.defineProperty(navigator, 'getGamepads', before); else delete navigator.getGamepads; });
  const f = liveTransportLane(t);
  f.state.timeScale = 0;
  f.lane.runner.prepareWithoutAdvance();
  for (const value of [1, 0]) {
    buttons[7].value = value;
    buttons[7].pressed = !!value;
    f.lane.runner.prepareWithoutAdvance();
  }
  assert.equal(f.commands().length, 1);
  const { commandSequence } = f.commands()[0];
  f.worker.publish({ commandSequence, stateTick: 0, simTime: 0, lifecycleGeneration: 0,
    clockDiagnostics: { appliedCommandSequence: commandSequence, steps: 0 },
  }, { deliver: f.receive });
  f.lane.runner.prepareWithoutAdvance();
  const samples = f.commands().flatMap(x => x.commands).map(x => x.p?.d).filter(d => d?.type === 'gamepadFrame');
  assert.deepEqual(samples.map(d => d.frame.pads[0].buttons[7].value), [0, 1, 0]);
});

async function workerFlight(t) {
  const sim = createSimHost();
  t.after(() => sim.shutdown());
  const init = await sim.init({ profile: 'production', seed: 4242, bridgeAll: true, scenarioContract });
  const { state, runtime } = sim.host;
  state.mode = 'flight';
  state.playerId = runtime.spawn({
    type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 }, radius: 4, mass: 12, hull: 100, hullMax: 100,
  }).id;
  let tick = 0;
  const step = (steps, commands = []) => sim.tick({
    tick: ++tick, steps, ackJournalEnd: init.initRebuild?.end ?? 0, commands, generation: 0,
  });
  return { state, sim, step };
}

test('the measured flight envelope reports the first worker tick that can show thrust', async t => {
  const f = liveTransportLane(t);
  const { state, step } = await workerFlight(t);
  const probe = new Int32Array(new SharedArrayBuffer(12));
  const original = globalThis.__SF_WORLD_DRAW_WITNESS__;
  t.after(() => {
    if (original) globalThis.__SF_WORLD_DRAW_WITNESS__ = original;
    else delete globalThis.__SF_WORLD_DRAW_WITNESS__;
  });
  globalThis.__SF_WORLD_DRAW_WITNESS__ = {
    dispatch(commands) {
      for (const env of commands) if (env.p?.d?.code === 'KeyW') env.inputTiming = probe;
    },
  };
  laneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true, capturedAt: performance.timeOrigin + performance.now() });
  const commands = structuredClone(f.commands().flatMap(message => message.commands));
  assert.equal(Atomics.load(probe, 2), 0, 'dispatch alone cannot mark consumption');
  await step(0, commands);
  assert.equal(Atomics.load(probe, 2), state.tick + 1);
  assert.ok(Atomics.load(probe, 1) >= Atomics.load(probe, 0));
  await step(1);
  assert.equal(state.input.moveZ, 1);
  assert.equal(state.tick, Atomics.load(probe, 2));
});

test('down and up survive back pressure and a pose', async t => {
  const f = liveTransportLane(t);
  f.state.timeScale = 0;
  laneDomEvent({ type: 'mousedown', button: 0, timeStamp: 1 });
  assert.equal(f.commands().length, 1);
  laneDomEvent({ type: 'cursorProjection', x: 9, z: -4 });
  laneDomEvent({ type: 'mouseup', button: 0, timeStamp: 2 });
  assert.equal(f.commands().length, 1, 'the release waits under the in-flight command');
  assert.equal(f.lane.getDiagnostics().workerClockCommandInFlight, true);
  const first = f.commands()[0];
  f.worker.publish({
    commandSequence: first.commandSequence,
    stateTick: 0, simTime: 0, lifecycleGeneration: 0,
    clockDiagnostics: { appliedCommandSequence: first.commandSequence, steps: 0 },
  }, { deliver: f.receive });
  assert.equal(f.commands().length, 2, 'the reply releases the held pose and release together');
  assert.equal(f.lane.getDiagnostics().workerClockCommandInFlight, true, 'the released batch is now in flight');
  const wire = f.commands().flatMap(message => message.commands);
  assert.deepEqual(wire.map(env => env.p.d.type), ['mousedown', 'cursorProjection', 'mouseup']);
  for (const env of wire) {
    assert.equal(env.run, 0);
    assert.ok(env.seq > 0);
  }
  for (let i = 1; i < wire.length; i++) assert.ok(wire[i].seq > wire[i - 1].seq);

  const { sim, state, step } = await workerFlight(t);
  await step(1, [wire[0]]);
  assert.equal(state.input.fire, true, 'the down edge reached the simulation');
  await step(1, [wire[1]]);
  assert.equal(state.input.fire, true, 'the intervening pose kept the hold');
  await step(1, [wire[2]]);
  assert.equal(state.input.fire, false, 'the release arrived after the pose');
  const frames = sim.host.inputHistory.toFrames().slice(-3);
  assert.deepEqual(frames.map(frame => frame.input.fire), [true, true, false]);
  assert.ok(frames.every(frame => frame.tick > 0));
});

test('a lost UI keyup cannot swallow a new flight release while a worker reply is pending', async t => {
  const f = liveTransportLane(t);
  f.state.timeScale = 0;
  const key = (code, pressed, extra) => laneDomEvent({
    type: pressed ? 'keydown' : 'keyup', code, pressed, ...extra,
  });
  const keys = ['KeyJ', 'KeyF', 'KeyZ'];
  for (const code of keys) key(code, true, { blocked: true });
  const first = f.commands()[0];
  for (const code of keys) key(code, true, { repeat: true });
  // Both real presses arrive before the worker acknowledges the UI input.
  for (let i = 0; i < 2; i++) {
    for (const code of keys) {
      key(code, true);
      if (i === 0 || code !== 'KeyJ') key(code, false);
    }
  }
  key('KeyJ', true, { repeat: true });
  assert.equal(f.commands().length, 1);
  f.worker.publish({
    commandSequence: first.commandSequence, stateTick: 0, simTime: 0, lifecycleGeneration: 0,
    clockDiagnostics: { appliedCommandSequence: first.commandSequence, steps: 0 },
  }, { deliver: f.receive });
  const { state, step } = await workerFlight(t);
  state.settings.controls.bindings = { fire: ['KeyJ'], shove: ['KeyZ'] };
  await step(0, f.commands().flatMap(message => message.commands));
  const samples = [];
  for (let i = 0; i < 5; i++) {
    await step(1);
    const { fire, actions } = state.input;
    samples.push([fire, actions.massline.latch, actions.shove.pressed]);
  }
  assert.deepEqual(samples, [
    [true, true, true], [false, false, true], [true, true, false],
    [true, false, false], [true, false, false],
  ]);
});

test('a run boundary discards queued flight edges and stamps the new run', t => {
  const f = liveTransportLane(t);
  f.state.timeScale = 0;
  laneDomEvent({ type: 'mousedown', button: 0, timeStamp: 1 });
  laneDomEvent({ type: 'cursorProjection', x: 4, z: 2 });
  assert.equal(f.commands().length, 1);
  f.lane.runner.setLifecycleGeneration(1, { discardFlightInput: true });
  laneDomEvent({ type: 'keydown', code: 'KeyW', timeStamp: 3 });
  const first = f.commands()[0];
  f.worker.publish({
    commandSequence: first.commandSequence,
    stateTick: 0, simTime: 0, lifecycleGeneration: 0,
    clockDiagnostics: { appliedCommandSequence: first.commandSequence, steps: 0 },
  }, { deliver: f.receive });
  const all = f.commands().flatMap(message => message.commands);
  assert.deepEqual(all.map(env => env.p.d.type), ['mousedown', 'keydown']);
  assert.equal(all[0].run, 0);
  assert.equal(all[1].run, 1);
  assert.ok(all[1].seq > all[0].seq, 'one ordered command sequence spans runs');
});
