import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import {
  installSimCommandSink, laneCommandSink, uninstallSimCommandSink,
} from '../src/core/simLaneCommands.js';
import { createUiInput } from '../src/ui/input.js';
import { BINDINGS } from '../src/ui/bindings.js';
import {
  applyCrucibleLabControl, requestClearEnemies, requestLatch, requestThrow, requestResetRoom,
} from '../src/ui/screens/crucibleLabControls.js';
import { siteDrawerModel } from '../src/ui/asteroid/asteroidScreen.js';

const scenarioContract = JSON.parse(
  readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'),
);

// CPU integration fixture: a real in-process production worker host, the real main-lane
// forwarding/read model, and the real page input router. Stage only the flight entities.
async function bootWorkerLane(seed = 4242) {
  const stepHook = { fn: null };
  const host = createSimHost({ onStep: (state) => stepHook.fn?.(state) });
  const main = createGameState(seed);
  const bus = createBus();
  let deliver = null;
  let lane = null;
  let leanH = null;
  let pending = Promise.resolve();
  let lastCommandSequence = 0;
  const asWorker = async (fn) => {
    const sink = laneCommandSink();
    uninstallSimCommandSink();
    try { return await fn(); } finally { if (sink) installSimCommandSink(sink); }
  };
  const drain = async () => {
    for (;;) {
      const current = pending;
      await current;
      if (current === pending) break;
    }
    await Promise.resolve();
    if (lane) pumpLane(lane);
  };
  lane = createSimLaneRuntime({
    state: main, bus, registry: {}, helpers: {},
    flags: { lane: 'worker', sab: false, warnings: [] },
    clockMode: 'worker-local',
    channelFactory: () => ({
      onMessage(fn) { deliver = fn; },
      terminate() {},
      post(message) {
        if (message.kind === 'init') {
          pending = pending.then(async () => {
            leanH = createLeanWorkerHarness({ init: message, host: host.host });
            stepHook.fn = leanH.onStep;
            const reply = await asWorker(() => host.init({
              ...structuredClone(message), profile: 'production', seed, bridgeAll: true, scenarioContract,
            }));
            deliver(structuredClone({ kind: 'ready', seq: message.seq, ...reply, leanTransport: leanH.ready }));
          });
        }
        if (message.kind === 'clockCommand') {
          pending = pending.then(async () => {
            const reply = await asWorker(() => host.tick({ ...structuredClone(message), kind: 'tick' }));
            lastCommandSequence = Number.isSafeInteger(message.commandSequence) ? message.commandSequence : 0;
            reply.commandSequence = lastCommandSequence;
            leanH.publish(reply, { deliver: (m) => deliver(structuredClone(m)) });
            pumpLane(lane);
          });
        }
      },
    }),
  });
  await lane.readyPromise;
  let tick = 0;
  const sync = async () => {
    await drain();
    const reply = await asWorker(() => host.tick({ tick: ++tick, steps: 0, commands: [] }));
    reply.commandSequence = 0;
    leanH.publish(reply, { deliver: (m) => deliver(structuredClone(m)) });
    pumpLane(lane);
    return reply;
  };
  const close = () => {
    try { lane?.close(); } catch { /* best effort */ }
    host.shutdown();
  };
  return { host: host.host, main, bus, asWorker, sync, drain, close };
}

function installDomHarness() {
  const listeners = new Map();
  const body = { tagName: 'BODY', isContentEditable: false };
  globalThis.document = {
    activeElement: body,
    body,
    documentElement: { classList: { add() {}, remove() {} } },
    addEventListener(type, handler, options) {
      const capture = options === true || !!(options && options.capture);
      const list = listeners.get(type) || [];
      list.push({ handler, capture });
      listeners.set(type, list);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((entry) => entry.handler !== handler));
    },
    getElementById() { return null; },
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  return listeners;
}

function press(listeners, key, code) {
  const event = {
    key,
    code,
    target: globalThis.document.body,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
    stopImmediatePropagation() {},
  };
  for (const { handler } of listeners.get('keydown') || []) handler(event);
  return event;
}

test('worker lane publishes the mining soft-lock target and B opens the drill on that rock', async () => {
  const { host, main, bus, asWorker, sync, drain, close } = await bootWorkerLane();
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  let input = null;
  try {
    const { state, runtime, registry } = host;
    state.mode = 'flight';
    state.run = { kind: 'adventure', phase: 'active', seed: 4242, score: 0 };
    state.ui = state.ui || {};
    state.onboarding = { active: false, finished: true };
    state.settings.gameplay = { ...(state.settings.gameplay || {}) };
    const player = runtime.spawn({
      type: 'ship', team: 1, isPlayer: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      radius: 8, mass: 50, hull: 100, hullMax: 100,
      data: { miningBeam: { tierId: 'beam_mk1', dps: 18, range: 240, directToCargo: false } },
    });
    state.playerId = player.id;
    state.player.miningBeam = { tierId: 'beam_mk1', dps: 18, range: 240, directToCargo: false };
    const lockedRock = runtime.spawn({
      type: 'asteroid', alive: true, pos: { x: 150, z: 0 }, vel: { x: 0, z: 0 },
      radius: 10, mass: 400, hull: 140, hullMax: 140,
      data: { typeId: 'ast_common_rock', oreHP: 140, oreHPMax: 140, commodityId: 'cmdty_silicate' },
    });
    const nearerRock = runtime.spawn({
      type: 'asteroid', alive: true, pos: { x: 70, z: 80 }, vel: { x: 0, z: 0 },
      radius: 10, mass: 400, hull: 140, hullMax: 140,
      data: { typeId: 'ast_common_rock', oreHP: 140, oreHPMax: 140, commodityId: 'cmdty_silicate' },
    });
    state.input = state.input || {};
    state.input.actions = state.input.actions || {};
    state.input.fireGroup = 2;
    state.input.aimAngle = 0;
    state.input.aimWorld = { x: lockedRock.pos.x, z: lockedRock.pos.z };
    await asWorker(() => registry.get('mining').update(1 / 60, state));
    assert.equal(state.player.miningTargetId, lockedRock.id, 'the live mining owner locks the aimed rock');
    await sync();
    await sync();
    assert.equal(main.player.miningTargetId, lockedRock.id,
      'the read model publishes the mining soft-lock target to the page');
    assert.ok(main.entities.get(lockedRock.id) && main.entities.get(nearerRock.id));

    // The nearer rock is inside the 220-unit nearest-rock fallback, so B only picks the locked
    // rock when input.js reads the mirrored soft-lock target.
    const players = main.entities.get(main.playerId);
    const gapOf = (rock) => Math.hypot(rock.pos.x - players.pos.x, rock.pos.z - players.pos.z)
      - (rock.radius || 0) - (players.radius || 0);
    assert.ok(gapOf(main.entities.get(nearerRock.id)) < 220,
      'the fallback rock is in reach and closer than the lock');
    assert.ok(gapOf(main.entities.get(lockedRock.id)) > gapOf(main.entities.get(nearerRock.id)));

    const listeners = installDomHarness();
    const events = [];
    const pageBus = {
      on() { return () => {}; },
      emit(name, payload) { events.push({ name, payload }); bus.emit(name, payload); },
    };
    const manager = {
      isOpen: () => false, getActiveScreenDef: () => null,
      pushScreen() {}, popScreen() {},
    };
    // A worker presentation registry returns undefined for sim-owned names with no facade:
    // input.js must not need a `mining` facade to find the soft-locked rock.
    input = createUiInput({ state: main, bus: pageBus, registry: { get: () => undefined } }, manager);
    press(listeners, BINDINGS.drill.label, BINDINGS.drill.code);
    const requests = events.filter((event) => event.name === 'drill:approachRequested');
    assert.equal(requests.length, 1, JSON.stringify(events));
    assert.equal(requests[0].payload.asteroidId, lockedRock.id,
      'B opens the drill on the soft-locked rock, not the nearest fallback rock');
    await drain();
  } finally {
    input?.dispose();
    globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    await drain().catch(() => {});
    close();
  }
});

test('worker lane lab controls send sim-owned verbs through the labControl RPC', async () => {
  const main = createGameState(4242);
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  main.mode = 'flight';
  main.playerId = player.id;
  main.sandbox = true;
  main.run = { kind: 'lab', phase: 'active', seed: 7, score: 0 };
  main.entities = new Map([[player.id, player]]);
  main.entityList = [player];
  const queried = [];
  const registry = { get(name) { queried.push(name); return undefined; } };
  const timeCalls = [];
  const ctx = {
    state: main, bus, registry, helpers: {},
    timeEffects: {
      set(source, request) { timeCalls.push(['set', source, request]); },
      clear(source) { timeCalls.push(['clear', source]); return 1; },
      getEffectiveScale() { return 1; },
    },
  };
  const commands = [];
  const replies = {
    latch: { kind: 'latch', targetId: 2, attachmentId: 7 },
    throw: { kind: 'throw', released: true, payloadId: 2 },
    clearEnemies: { kind: 'clearEnemies', removed: 2, released: 2 },
    resetRoom: { kind: 'resetRoom', removed: 2, cut: 1, scale: 1 },
  };
  const uninstall = installSimCommandSink((command) => {
    commands.push(command);
    if (command.kind !== 'rpc' || command.op !== 'labControl') return true;
    return Promise.resolve({ ok: true, result: replies[command.args.request.kind] });
  });
  try {
    const latch = await applyCrucibleLabControl(ctx, requestLatch());
    assert.deepEqual(latch, replies.latch);
    const throwResult = await applyCrucibleLabControl(ctx, requestThrow());
    assert.deepEqual(throwResult, replies.throw);
    const clear = await applyCrucibleLabControl(ctx, requestClearEnemies());
    assert.deepEqual(clear, replies.clearEnemies);
    const reset = await applyCrucibleLabControl(ctx, requestResetRoom());
    assert.deepEqual(reset, replies.resetRoom);
    assert.deepEqual(commands.filter((c) => c.kind === 'rpc').map((c) => [c.op, c.args.request.kind]), [
      ['labControl', 'latch'], ['labControl', 'throw'],
      ['labControl', 'clearEnemies'], ['labControl', 'resetRoom'],
    ]);
    assert.ok(timeCalls.some(([op]) => op === 'clear'), 'reset restores 1x on the page side');
    assert.equal(queried.some((name) => ['actions', 'combat', 'tetherGameplay'].includes(name)), false,
      'page lab controls no longer query sim-owned registry names with no facade');
  } finally {
    uninstall();
  }
});

test('the Works robot assign emits the ui:fleetOrder intent without a page automation lookup', () => {
  const events = [];
  const site = {
    id: 'site-1', asteroidId: 10, exportOff: {},
    stats: { grossCr: 0, creditedCr: 0, exportedU: 0 },
  };
  const siteSys = {
    state: { entities: new Map() },
    getSite: (id) => (id === site.id ? site : null),
    projection: () => ({
      machines: [], lanes: [], fleet: null, courier: null,
      excavationRobots: [{ id: 'robot-1', callsign: 'R1', phase: 'seeking', targetAsteroidId: null }],
      robotTargets: [],
    }),
  };
  const bus = { emit(name, payload) { events.push({ name, payload }); } };
  const model = siteDrawerModel({ siteSys, siteId: site.id, bus });
  const result = model.verbs.robotAssign.apply('robot-1', 'auto');
  assert.equal(result.ok, true);
  assert.deepEqual(events, [{
    name: 'ui:fleetOrder',
    payload: { shipId: 'robot-1', order: 'assignProgram', targetRef: null, kind: 'robot' },
  }]);
});
