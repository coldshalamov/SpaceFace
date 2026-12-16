import assert from 'node:assert/strict';
import test from 'node:test';
import { audio } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { startLoop } from '../src/core/loop.js';
import { notePacedFrameSpend, pacedFrameSpend, paceEpochNow } from '../src/core/pacedSlice.js';
import { beginFrameRecord, sealFrameRecord } from '../src/render/presentedFrameRecord.js';
import { stationBroadcast } from '../src/systems/stationBroadcast.js';
import { onUiFrame, requestUiFrame, startBrowserFrameHost } from '../src/ui/uiFrameClock.js';

function page() {
  const frames = new Map(), listeners = new Set();
  let serial = 0, time = 0;
  const document = {
    visibilityState: 'visible',
    addEventListener(type, fn) { if (type === 'visibilitychange') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'visibilitychange') listeners.delete(fn); },
    show(visible) {
      this.visibilityState = visible ? 'visible' : 'hidden';
      for (const fn of [...listeners]) fn();
    },
  };
  return {
    document, frames, listeners,
    nowMs: () => time,
    requestAnimationFrame(fn) { frames.set(++serial, fn); return serial; },
    cancelAnimationFrame(id) { frames.delete(id); },
    deliver(ms = 17) {
      assert.equal(frames.size, 1);
      const [[id, fn]] = frames;
      frames.delete(id);
      fn(time += ms);
      assert.equal(frames.size, 1, 'only one successor');
    },
  };
}

test('one callback owns title, handoff, cover, displayed listener, idle and replacement', t => {
  const win = page();
  const bus = createBus();
  const ship = { id: 1, alive: true, pos: { x: 80, z: 0 }, prevPos: { x: 0, z: 0 } };
  const state = {
    mode: 'menu', tick: 0, simTime: 0, timeScale: 1, accumulator: 0,
    playerId: 1, entities: new Map([[1, ship]]), entityList: [ship],
    settings: { audio: { muted: true }, video: { frameCap: 30 } },
    input: { actions: {} }, ui: {}, render: {}, world: {},
  };
  const mix = Object.create(audio);
  const calls = [], shell = [];
  mix.update = function (dt, now) {
    audio.update.call(this, dt, now);
    calls.push({ dt, now, epoch: paceEpochNow(), spent: pacedFrameSpend(), x: this._playerPos().x });
  };
  let listenerAtSubmit;
  const registry = {
    ctx: { bus },
    get: id => id === 'audio' ? mix : null,
    renderUpdate(frame) {
      beginFrameRecord(state, 0.25, null);
      sealFrameRecord(state, null);
      frame.worldSubmitted = true;
      frame.recordPictureSubmitted();
      listenerAtSubmit = mix._playerPos().x;
    },
  };
  const simulationRunner = {
    prepareWithoutAdvance: () => ({ steps: 0, shedSteps: 0, shedBacklog: false }),
    consumeLatestCompletedTick: () => 0,
  };
  const frameHost = startBrowserFrameHost(win);
  let loop;
  function start() {
    loop = startLoop(state, registry, {
      frameHost, simulationRunner, nowMs: win.nowMs, visibilityTarget: win.document,
    });
  }
  const off = onUiFrame(() => {
    shell.push([paceEpochNow(), pacedFrameSpend()]);
    notePacedFrameSpend(5);
  });
  t.after(() => { off(); loop?.close(); frameHost.stop(); mix.destroy(); });
  win.deliver();
  const first = paceEpochNow();
  assert.ok(first > 0);
  assert.deepEqual(shell, [[first, 0]]);
  mix.init({ state, bus, helpers: {} });
  let epoch = first;
  function step(ms) {
    const count = calls.length;
    win.deliver(ms);
    assert.equal(calls.length, count + 1);
    assert.deepEqual(shell.at(-1), [++epoch, 0]);
    assert.equal(calls.at(-1).epoch, epoch);
    assert.equal(calls.at(-1).now, win.nowMs());
    assert.equal(calls.at(-1).spent, 5);
    assert.equal(win.listeners.size, 1);
    assert.equal(loop?.getDiagnostics().frameErrorCount || 0, 0);
    return calls.at(-1);
  }
  // The title keeps its one frame requested while hidden (a hidden page does not deliver it);
  // the flight loop cancels its own.
  function hide(pendingFrames = 0) {
    win.document.show(false);
    assert.equal(win.frames.size, pendingFrames);
    assert.equal(paceEpochNow(), -1);
    assert.equal(pacedFrameSpend(), 0);
    assert.equal(mix.rt._lifecycleSuspended, true);
    win.document.show(true);
  }
  step();
  hide(1);
  assert.equal(step(6000).dt, 0);
  requestUiFrame(start);
  step();
  state.mode = 'loading';
  let serviced = 0;
  state.render.loadSession = { veil: { opaque: true }, serviceFrame() { serviced++; } };
  step();
  assert.equal(serviced, 1);
  state.render.loadSession = null;
  state.mode = 'flight';
  assert.equal(step(34).x, 20, 'drawn interpolation, not the latest worker position');
  assert.equal(listenerAtSubmit, 20, 'synchronous impact cues get the same position');
  ship.pos.x = 240;
  assert.equal(step().x, 20, 'a skipped draw retains the displayed pose');
  assert.equal(loop.getDiagnostics().frameCapSkips, 1);
  assert.equal(step().x, 60);
  hide();
  assert.equal(step(10000).dt, 0);
  assert.equal(mix.rt._lifecycleSuspended, false);
  loop.stop();
  assert.equal(paceEpochNow(), -1);
  assert.equal(win.frames.size, 0);
  assert.equal(win.listeners.size, 0);
  assert.equal(mix.rt._lifecycleSuspended, true);
  start();
  step();
  assert.equal(mix.rt._lifecycleSuspended, false);
  loop.close();
  win.document.show(false);
  win.document.show(true);
  assert.equal(paceEpochNow(), -1);
  assert.equal(win.frames.size, 0);
  assert.equal(win.listeners.size, 0);
});

test('a station uses one economy receipt for its line and dish beat across recreation', () => {
  const bus = createBus();
  const ship = { id: 1, pos: { x: 0, z: 0 } };
  const station = { id: 2, type: 'station', pos: { x: 10, z: 0 }, data: { stationTypeId: 'refinery' } };
  const state = {
    mode: 'flight', simTime: 100, playerId: 1, entityList: [ship, station],
    entities: new Map([[1, ship], [2, station]]),
  };
  const beats = [];
  const ctx = { state, bus, helpers: { voice: { say(line) { beats.push(line.channel); } } } };
  bus.on('station:broadcastTic', () => beats.push('dish'));
  const desk = Object.create(stationBroadcast);
  desk.init(ctx);
  desk.init(ctx);
  bus.emit('economy:tick', { t: 100 });
  state.simTime = 105;
  bus.emit('economy:tick', { t: state.simTime });
  assert.deepEqual(beats, ['ambient', 'dish']);
  desk.destroy();
  state.simTime = 125;
  bus.emit('economy:tick', { t: state.simTime });
  assert.equal(beats.length, 2);
});

// Electron can report "hidden" for a window that is on screen (show:false, then show, with the
// visibility event omitted). The title must still get its frame or the loading veil never lifts.
test('a title that starts "hidden" still advances when the window delivers frames', () => {
  const win = page();
  win.document.visibilityState = 'hidden';
  const host = startBrowserFrameHost(win);
  let ran = 0;
  requestUiFrame(() => { ran++; });
  assert.equal(win.frames.size, 1);
  win.deliver();
  assert.equal(ran, 1);
  host.stop();
});
