import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/core/clock.js';
import { createBus } from '../src/core/eventBus.js';
import { createPresentationRunner } from '../src/core/loop.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { getActivePoseFeed } from '../src/core/simPoseTable.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import {
  beginWorldFrame, frameClock, getWorldFrame, resetWorldFrame,
} from '../src/render/worldFrame.js';
import {
  createRenderTable, createRenderTableReader, createRenderTableWriter, sampleRenderPose,
} from '../src/core/renderTable.js';

const interval = SIM_DT * 1000;
const origin = performance.timeOrigin;

function fakeReader() {
  const ticks = [];
  let frame = 0, last = 0;
  return {
    publish(tick, rate, deadlineMs) {
      ticks.unshift({ tick, simTime: tick * SIM_DT, rate, deadlineMs, epoch: 1 });
      ticks.length = Math.min(4, ticks.length);
    },
    sample(now) {
      const wallDt = (now - last) / 1000;
      last = now;
      return beginWorldFrame({ frame: ++frame, wallNowMs: origin + now, wallDt,
        history: { ticks, count: ticks.length } });
    },
  };
}

// Real worker channel boundary, table writer, lane reader and presentation host. Only
// the source of worker steps and the display callback queue are controlled by the test.
function liveRunner(t, hz, cap = 0, renderPhase = null) {
  const parts = buildSimInitParts({ renderTableCapacity: 1 });
  const writer = createRenderTableWriter(parts.renderTableDescriptor);
  const ship = { id: 7, type: 'ship', alive: true, occupantGeneration: 3, pos: { x: 0, y: 0, z: 0 } };
  const source = { entities: new Map([[ship.id, ship]]) };
  const state = {
    mode: 'flight', timeScale: 1, simTime: 0, tick: 0, world: {},
    settings: { video: { frameCap: cap, vsync: false }, controls: { mouse: {} } },
    render: { displayHz: hz }, meta: { seed: 1 }, ui: { screenStack: [] },
    entities: new Map(), entityList: [], input: {},
  };
  const bus = createBus();
  let receive, init, callback, selected, presented, duringInput;
  const registry = {
    ctx: { bus },
    get(name) {
      if (name === 'ui') return { sampleInput() { selected = getWorldFrame(); duringInput?.(); } };
    },
    renderUpdate(alpha, frameDt, presentationFrame) {
      presented = presentationFrame.worldFrame;
      if (renderPhase) return runRenderUpdatePhase({ state, bus, alpha, frameDt, presentationFrame, ...renderPhase });
    },
  };
  const lane = createSimLaneRuntime({
    state, registry, bus, flags: { lane: 'worker', warnings: [], sab: true, sabEnvelope: true },
    clockMode: 'worker-local',
    channelFactory: () => ({
      simInitParts: parts, terminate() {},
      post(msg) { init ??= msg; },
      onMessage(handler) { receive = handler; },
    }),
  });
  receive({ kind: 'ready', seq: init.seq,
    leanTransport: { enabled: true, ringMode: 'ring', renderTable: true, renderRoster: true, transferRoster: false } });
  const visibility = new EventTarget();
  visibility.visibilityState = 'visible';
  const runner = createPresentationRunner(state, registry, lane.runner, {
    requestFrame(fn) { callback = fn; return 1; },
    cancelFrame() { callback = null; },
    nowMs: () => 0, visibilityTarget: visibility, lifecyclePort: null, inputResumeTarget: null,
  });
  t.after(() => runner.close());
  return {
    state, writer, visibility,
    publish(tick, rate, deadlineMs, lifecycleGeneration = lane.runner.getLifecycleGeneration()) {
      ship.pos.x = tick;
      writer.writeTick(source, tick, tick * SIM_DT, deadlineMs, null, { lifecycleGeneration, rate, stepCount: tick });
      writer.completeSteps(tick);
    },
    sample(now, onInput) {
      presented = selected = null;
      duringInput = onInput;
      callback(now);
      const record = getWorldFrame();
      assert.equal(runner.getDiagnostics().lastFrameError, null);
      assert.equal(selected, record, 'record selected before input and reply drain');
      assert.equal(record.wallNowMs, origin + now);
      if (!cap) assert.equal(presented, record, 'same record at draw');
      return record;
    },
    presented: () => presented,
  };
}

function checkSegment(reader, hz, { rate = 1, speed = 1, batch = 1, jitter = 0 }) {
  let tick = 60;
  for (let i = tick - 3; i <= tick; i++) reader.publish(i, rate, origin + (i - tick) * interval / rate);
  let prev = reader.sample(0);
  const start = prev.gameT;
  let holds = 0, total = 0;
  const spacing = interval * batch / (rate * speed);
  let deadline = spacing;
  for (let i = 1; i <= 3 * hz; i++) {
    const now = i * 1000 / hz;
    while (deadline + (tick % 2 ? -jitter : jitter) <= now + 1e-7) {
      for (let j = batch - 1; j >= 0; j--) reader.publish(++tick, rate, origin + deadline - j * interval / rate);
      deadline += spacing;
    }
    const f = reader.sample(now);
    assert.equal(f.rate, rate);
    assert.ok(f.gameT >= prev.gameT && f.gameT <= tick * SIM_DT, 'no rewind or extrapolation');
    assert.equal(f.gameDt, f.gameT - prev.gameT);
    assert.equal(f.cut, null);
    const { a, b, alpha } = f.bracket;
    assert.ok(a >= tick - 3 && b === a + 1 && b <= tick && alpha >= 0 && alpha <= 1);
    assert.ok(Math.abs((a + alpha) * SIM_DT - f.gameT) < 1e-9);
    holds = f.gameDt < 1e-12 ? holds + 1 : 0;
    assert.ok(holds <= 1, 'no consecutive dry frames at callback ' + i);
    total += f.wallDt * rate * f.arrival;
    prev = f;
  }
  const distance = prev.gameT - start;
  assert.ok(Math.abs(distance / total - 1) <= 0.1, 'track the smoothed arrival clock');
  assert.ok(Math.abs(distance / (3 * rate * speed) - 1) <= 0.1, 'track actual worker throughput');
}

for (const hz of [20, 30, 60, 144]) {
  test('steady 60 Hz commits at ' + hz + ' Hz stay in the retained history without drift', () => {
    resetWorldFrame();
    checkSegment(fakeReader(), hz, {});
  });
}

for (const hz of [30, 60, 120]) {
  for (const live of [false, true]) {
    const route = live ? 'worker table through runner' : 'fake reader';
    for (const [name, options] of Object.entries({
      '8 ms early/late': { jitter: 8 }, 'paired ticks': { batch: 2 }, '85% delivery': { speed: 0.85 },
    })) {
      test(route + ' at ' + hz + ' Hz, ' + name, t => {
        resetWorldFrame();
        checkSegment(live ? liveRunner(t, hz) : fakeReader(), hz, options);
      });
    }

    test(route + ' at ' + hz + ' Hz follows stamped rate changes without a rewind', t => {
      resetWorldFrame();
      const reader = live ? liveRunner(t, hz) : fakeReader();
      let tick = 60, elapsed = 0;
      for (let i = 57; i <= tick; i++) reader.publish(i, 1, origin + (i - tick) * interval);
      let prev = reader.sample(0);
      for (const rate of [1, 0.03, 0.88, 1]) {
        const start = prev.gameT;
        let deadline = elapsed + 1000 / hz;
        let expected = 0;
        for (let i = 1; i <= 2 * hz; i++) {
          const now = elapsed + i * 1000 / hz;
          while (deadline <= now + 1e-7) {
            reader.publish(++tick, rate, origin + deadline);
            deadline += interval / rate;
          }
          const f = reader.sample(now);
          assert.equal(frameClock().rate, rate);
          assert.ok(f.gameT > prev.gameT && f.gameT <= tick * SIM_DT);
          expected += f.wallDt * rate * f.arrival;
          prev = f;
        }
        const distance = prev.gameT - start;
        assert.ok(Math.abs(distance / expected - 1) <= 0.100001);
        assert.ok(Math.abs(distance / (2 * rate) - 1) <= 0.1, 'rate ' + rate + ' drew ' + distance + ' in 2 s');
        elapsed += 2000;
      }
    });
  }
}

test('a later publication during input cannot advance the ship beyond the frame chosen by the runner', t => {
  resetWorldFrame();
  const h = liveRunner(t, 60);
  const world = createPresentationWorld({ capacity: 1 });
  const fence = createDisplaySample();
  t.after(() => fence.dispose());
  for (let tick = 57; tick <= 60; tick++) h.publish(tick, 1, origin);
  const frame = h.sample(0, () => {
    for (let tick = 61; tick <= 72; tick++) h.publish(tick, 1, origin + (tick - 60) * interval);
  });
  const feed = getActivePoseFeed();
  assert.equal(feed.snapshot.tick, 72);
  world.applySharedPoseTable(feed.snapshot, true, feed.tableReader);
  fence.publish(world, feed.snapshot.simTime, 1, feed);
  fence.sample(frame.gameT, frame.bracket);
  assert.equal(fence.pair.slotA.tick, 58);
  assert.equal(fence.pair.slotB.tick, 59);
  assert.ok(Math.abs(fence.presentedPose(7, {}, -1, undefined, undefined, 3).x - 58.5) < 1e-8);
  assert.equal(fence.presentedTimeS, frame.gameT);
});

test('runner samples once before a new publish, carries cap skips and tolerates a repeated timestamp', t => {
  let vfxDt, feelDt, uiDt;
  const h = liveRunner(t, 120, 30, {
    render: { prepareFrame: () => true, drawPreparedFrame: () => true },
    vfx: { update(dt) { vfxDt = dt; } },
    feel: { frame(dt) { feelDt = dt; } },
    ui: { frame(dt) { uiDt = dt; } },
  });
  for (let i = 57; i <= 60; i++) h.publish(i, 1, origin);
  const first = h.sample(0, () => h.publish(61, 0.88, origin + interval));
  assert.equal(first.newestTick, 60);
  assert.equal(h.sample(0).gameDt, 0);
  for (let i = 1; i <= 4; i++) h.sample(i * 1000 / 120);
  const next = h.presented();
  assert.equal(next.newestTick, 61);
  assert.equal(next.rate, 0.88);
  assert.ok(Math.abs(next.wallDt - 1 / 30) < 1e-9);
  assert.ok(Math.abs(next.gameDt - (next.gameT - first.gameT)) < 1e-9);
  assert.equal(vfxDt, next.gameDt);
  assert.equal(feelDt, next.gameDt);
  assert.equal(uiDt, next.wallDt);
});

test('runner holds an empty ring, pauses, cuts at a jump and discards old ticks on restore and New Game', t => {
  const h = liveRunner(t, 60);
  const empty = h.sample(0);
  assert.equal(empty.gameDt, 0);
  assert.equal(empty.bracket.a, null);
  for (let i = 57; i <= 60; i++) h.publish(i, 1, origin);
  const first = h.sample(interval);
  h.state.mode = 'paused';
  h.state.ui.screenStack.push('pause');
  const paused = h.sample(2 * interval);
  assert.equal(paused.worldState, 'paused');
  assert.equal(paused.gameT, first.gameT);
  assert.ok(paused.uiDt > 0);
  h.state.mode = 'flight';
  h.state.ui.screenStack.pop();
  h.state.world.frameOriginSeq = 1;
  const jump = h.sample(3 * interval);
  assert.equal(jump.cut, 'origin');
  assert.equal(jump.gameDt, 0);
  h.visibility.visibilityState = 'hidden';
  h.visibility.dispatchEvent(new Event('visibilitychange'));
  h.visibility.visibilityState = 'visible';
  h.visibility.dispatchEvent(new Event('visibilitychange'));
  const restored = h.sample(500);
  assert.equal(restored.lifecycleGeneration, 1);
  assert.equal(restored.cut, 'lifecycle');
  assert.equal(restored.bracket.b, null);
  assert.equal(restored.gameDt, 0);
  h.publish(90, 0.88, origin + 501);
  assert.equal(h.sample(501).gameT, 90 * SIM_DT);
  h.writer.reset();
  h.state.render.admissionRunGeneration = 1;
  h.publish(1, 1, origin + 520);
  const fresh = h.sample(520);
  assert.equal(fresh.gameT, SIM_DT);
  assert.equal(fresh.gameDt, 0);
  assert.equal(fresh.arrival, 1);
  assert.equal(fresh.bracket.a, 1);
  assert.equal(fresh.bracket.b, 1);
});

test('boarding blackout keeps time while a screen hold preserves its picture and cuts on a lapped ring', t => {
  const h = liveRunner(t, 60);
  for (let i = 57; i <= 60; i++) h.publish(i, 1, origin);
  const first = h.sample(0);
  h.state.ui.fulfillmentBlackoutActive = true;
  h.publish(61, 1, origin + interval);
  const hidden = h.sample(interval);
  assert.equal(hidden.worldState, 'running');
  assert.ok(hidden.gameT > first.gameT);
  h.state.ui.fulfillmentBlackoutActive = false;
  h.state.ui.screenStack.push('map');
  for (let i = 2; i <= 12; i++) {
    h.publish(60 + i, 1, origin + i * interval);
    const held = h.sample(i * interval);
    assert.equal(held.worldState, 'held');
    assert.equal(held.bracket, hidden.bracket);
    assert.equal(held.gameT, hidden.gameT);
    assert.equal(held.gameDt, 0);
  }
  h.state.ui.screenStack.pop();
  const resumed = h.sample(13 * interval);
  assert.equal(resumed.cut, 'resume');
  assert.equal(resumed.gameDt, 0);
  assert.ok(resumed.gameT >= 69 * SIM_DT && resumed.gameT <= 72 * SIM_DT);
});

for (const transfer of [false, true]) {
  test(`${transfer ? 'transfer' : 'shared'}: slow display gets adjacent ticks even after a full ring lap`, () => {
    const table = createRenderTable({ capacity: 1, transfer, shared: !transfer });
    const reader = createRenderTableReader(transfer ? null : table, { transfer });
    const writer = createRenderTableWriter(table);
    const history = {};
    const ship = { id: 7, alive: true, occupantGeneration: 3, pos: { x: 0, y: 0, z: 0 } };
    const state = { entities: new Map([[7, ship]]) };
    let recycled;
    function step(tick, send) {
      ship.pos.x = tick * tick / 10;
      writer.writeTick(state, tick, tick * SIM_DT, origin + tick * interval, null, { stepCount: tick });
      writer.completeSteps(tick);
      if (transfer && send) {
        recycled = writer.takeTransfer(recycled);
        assert.equal(reader.acceptTransfer(recycled), true);
      }
    }
    function sample(tick) {
      const now = origin + (tick + 0.5) * interval;
      reader.readFrameTicks(history);
      assert.equal(history.count, Math.min(tick, 4));
      for (let i = 0; i < history.count; i++) {
        assert.equal(history.ticks[i].tick, tick - i);
        assert.equal(history.ticks[i].deadlineMs, origin + (tick - i) * interval);
      }
      reader.latest(); // an intervening journal read must not consume display progress
      const { snapshot, advanced } = reader.read(now);
      assert.ok(advanced);
      assert.equal(reader.completedSteps(), tick);
      const pair = reader.bracket((tick - 0.5) * SIM_DT);
      assert.equal(pair.slotA.tick, tick - 1);
      assert.equal(pair.slotB.tick, tick);
      assert.ok(Math.abs(pair.alpha - 0.5) < 1e-9);
      const pose = sampleRenderPose(reader, pair, 7, 3, {});
      assert.ok(Math.abs(pose.x - ((tick - 1) ** 2 + tick ** 2) / 20) < 1e-8);
      return pair;
    }
    step(1, true);
    step(2, true);
    const held = sample(2);
    for (let i = 3; i <= 16; i++) step(i, i === 16);
    reader.latest();
    assert.equal(held.slotA.tick, 1);
    assert.equal(held.slotB.tick, 2);
    sample(16);
    step(17, true);
    step(18, true);
    sample(18);
    writer.reset();
    step(19, true);
    const { snapshot } = reader.read(1000);
    assert.equal(reader.bracket(0).slotA, snapshot, 'no cross-epoch interpolation');
  });
}
