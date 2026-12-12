import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputRing } from '../src/core/inputRing.js';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createBus } from '../src/core/eventBus.js';
import { laneDomEvent } from '../src/core/simLaneCommands.js';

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
  receive({ kind:'ready', seq:posts[0].seq, leanTransport:{ enabled:true, ringMode:'spill', renderTable:false } });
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
