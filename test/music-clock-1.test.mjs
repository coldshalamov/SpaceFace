import assert from 'node:assert/strict';
import test from 'node:test';

import { MUSIC_STEMS } from '../src/data/audioRecipes.js';
import { audio, SCHEDULE_AHEAD_S, SCHEDULE_TICK_MS } from '../src/audio/audioSystem.js';

const GRID_EPS = 1e-8;
const SEQUENCERS = {
  A: '_seqCalm',
  B: '_seqTense',
  C: '_seqCombat',
  D: '_seqDocked',
  E: '_seqBoss',
};
const BOSS_BPM = Math.max(40, Number((MUSIC_STEMS.find((row) => row && row.id === 'stem_e') || {}).bpm) || 100);
const SIXTEENTH = {
  A: 60 / 122 / 4,
  B: 60 / 124 / 4,
  C: 60 / 128 / 4,
  D: 60 / 116 / 4,
  E: 60 / BOSS_BPM / 4,
};

function installTimerHarness() {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  let nextTimerId = 1;
  const pending = new Map();
  const delays = [];
  globalThis.setTimeout = (callback, delay) => {
    const id = nextTimerId++;
    pending.set(id, { callback, delay });
    delays.push(delay);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    pending.delete(id);
  };
  return {
    pending,
    delays,
    fireOne() {
      const first = pending.entries().next().value;
      assert.ok(first, 'expected a pending music scheduler timer');
      const [id, entry] = first;
      pending.delete(id);
      entry.callback();
    },
    restore() {
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    },
  };
}

function withTimers(fn) {
  const timers = installTimerHarness();
  try {
    return fn(timers);
  } finally {
    timers.restore();
  }
}

function createRecordingContext() {
  let now = 0;
  const starts = [];
  const oscillators = [];
  const bufferSources = [];
  const gains = [];
  const filters = [];
  const delays = [];

  function makeParam(value) {
    const param = {
      value,
      calls: [],
      cancelScheduledValues(t) { param.calls.push({ name: 'cancelScheduledValues', args: [t] }); return param; },
      setValueAtTime(v, t) { param.calls.push({ name: 'setValueAtTime', args: [v, t] }); return param; },
      linearRampToValueAtTime(v, t) { param.calls.push({ name: 'linearRampToValueAtTime', args: [v, t] }); return param; },
      exponentialRampToValueAtTime(v, t) { param.calls.push({ name: 'exponentialRampToValueAtTime', args: [v, t] }); return param; },
      setTargetAtTime(v, t, tc) { param.calls.push({ name: 'setTargetAtTime', args: [v, t, tc] }); return param; },
    };
    return param;
  }

  function makeNode(kind) {
    return {
      kind,
      disconnectCount: 0,
      connect() {},
      disconnect() { this.disconnectCount += 1; },
    };
  }

  const ctx = {
    sampleRate: 44100,
    get currentTime() { return now; },
    advanceTo(t) {
      assert.ok(t > now, `fake audio time must advance by hand (${now} -> ${t})`);
      now = t;
    },
    starts,
    oscillators,
    bufferSources,
    gains,
    filters,
    delays,
    createGain() {
      const node = makeNode('gain');
      node.gain = makeParam(1);
      gains.push(node);
      return node;
    },
    createBiquadFilter() {
      const node = makeNode('biquad');
      node.type = 'lowpass';
      node.frequency = makeParam(1000);
      node.Q = makeParam(1);
      filters.push(node);
      return node;
    },
    createDelay() {
      const node = makeNode('delay');
      node.delayTime = makeParam(0.2);
      delays.push(node);
      return node;
    },
    createOscillator() {
      const node = makeNode('oscillator');
      node.type = 'sine';
      node.frequency = makeParam(440);
      node.detune = makeParam(0);
      node.startTimes = [];
      node.stopTimes = [];
      node.onended = null;
      node.start = (t = 0) => {
        const rec = { kind: 'oscillator', t, nowAtSchedule: now, node };
        node.startTimes.push(rec);
        starts.push(rec);
      };
      node.stop = (t = 0) => { node.stopTimes.push(t); };
      oscillators.push(node);
      return node;
    },
    createBufferSource() {
      const node = makeNode('bufferSource');
      node.buffer = null;
      node.loop = false;
      node.playbackRate = makeParam(1);
      node.startTimes = [];
      node.stopTimes = [];
      node.onended = null;
      node.start = (t = 0) => {
        const rec = { kind: 'bufferSource', t, nowAtSchedule: now, node };
        node.startTimes.push(rec);
        starts.push(rec);
      };
      node.stop = (t = 0) => { node.stopTimes.push(t); };
      bufferSources.push(node);
      return node;
    },
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        sampleRate,
        length,
        numberOfChannels: channels,
        getChannelData(channel) { return data[channel]; },
      };
    },
  };
  return ctx;
}

function buildStem(ctx, key) {
  const host = Object.create(audio);
  const captures = [];
  const method = SEQUENCERS[key];
  host[method] = function captureSequencer(...args) {
    captures.push({ t: args[1], step: args[2], macroBar: args[3].macroBar });
    return Reflect.apply(audio[method], host, args);
  };
  const parentGain = ctx.createGain();
  const stem = host._buildStemVoices(ctx, {}, parentGain, key);
  return { host, stem, parentGain, captures };
}

function runTicks(ctx, timers, target) {
  const ticks = Math.round(target * 10);
  for (let i = 1; i <= ticks; i++) {
    ctx.advanceTo(i / 10);
    timers.fireOne();
  }
}

function assertNoPastDueStarts(ctx) {
  for (const rec of ctx.starts) {
    assert.ok(rec.t + GRID_EPS >= rec.nowAtSchedule,
      `${rec.kind} started in the past: t=${rec.t}, scheduled at ${rec.nowAtSchedule}`);
  }
}

function assertClose(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) <= GRID_EPS, `${message}: expected ${expected}, got ${actual}`);
}

function assertUnbrokenGrid(captures, sixteenthS) {
  assert.ok(captures.length > 1, 'expected the sequencer to schedule steps');
  for (let i = 1; i < captures.length; i++) {
    assertClose(captures[i].t - captures[i - 1].t, sixteenthS,
      `captured step ${i} must be exactly one sixteenth after the previous step`);
    assert.equal((captures[i].step - captures[i - 1].step + 64) % 64, 1,
      `captured step ${i} must advance the musical grid by one step`);
  }
}

function assertPhase(noteTime, step, macroBar, sixteenthS, gridOrigin = 0.2) {
  const elapsedSixteenths = Math.round((noteTime - gridOrigin) / sixteenthS);
  assert.equal(step, elapsedSixteenths % 64,
    `step phase for ${elapsedSixteenths} elapsed sixteenths`);
  assert.equal(macroBar, Math.floor(elapsedSixteenths / 64),
    `macro-bar phase for ${elapsedSixteenths} elapsed sixteenths`);
}

function assertStemPhase(stem, sixteenthS, gridOrigin = 0.2) {
  assertPhase(stem.nextNoteTime, stem.step, stem.macroBar, sixteenthS, gridOrigin);
}

function exerciseShortStall({ runFirst, stallTo }) {
  withTimers((timers) => {
    const ctx = createRecordingContext();
    const sixteenthS = SIXTEENTH.C;
    const rig = buildStem(ctx, 'C');
    assert.ok(rig.stem.nextNoteTime >= ctx.currentTime + SCHEDULE_AHEAD_S - GRID_EPS,
      'startup scheduling already covers the whole lookahead');

    if (runFirst) {
      runTicks(ctx, timers, 1.0);
      assert.ok(rig.stem.nextNoteTime >= 1.0 + SCHEDULE_AHEAD_S - GRID_EPS,
        'notes are already scheduled through the 1.6 s lookahead horizon');
    }

    ctx.advanceTo(stallTo);
    timers.fireOne();

    assertNoPastDueStarts(ctx);
    assertUnbrokenGrid(rig.captures, sixteenthS);
    assertStemPhase(rig.stem, sixteenthS);
    rig.stem.stop();
    assert.equal(timers.pending.size, 0);
  });
}

function exerciseLongStall(key, jumpTo) {
  withTimers((timers) => {
    const ctx = createRecordingContext();
    const sixteenthS = SIXTEENTH[key];
    const rig = buildStem(ctx, key);
    runTicks(ctx, timers, 1.0);
    const beforeWake = rig.captures.length;

    ctx.advanceTo(jumpTo);
    timers.fireOne();

    assertNoPastDueStarts(ctx);
    const wakeCaptures = rig.captures.slice(beforeWake);
    assert.ok(wakeCaptures.length > 0, `stem ${key} scheduled no steps after waking`);
    const first = wakeCaptures[0];
    assert.ok(first.t >= jumpTo - GRID_EPS,
      `stem ${key} rescheduled a late sixteenth instead of dropping it`);
    assert.ok(first.t < jumpTo + sixteenthS + GRID_EPS,
      `stem ${key} skipped more than the late sixteenths`);
    assertPhase(first.t, first.step, first.macroBar, sixteenthS);
    assertStemPhase(rig.stem, sixteenthS);
    rig.stem.stop();
    assert.equal(timers.pending.size, 0);
  });
}

function assertGridBoundary(boundary, bars, now, sixteenthS, gridOrigin = 0.2) {
  const span = Math.max(1, Math.round(16 * bars));
  const spanS = span * sixteenthS;
  assert.ok(boundary >= now - GRID_EPS, `boundary ${boundary} must not precede now=${now}`);
  assert.ok(boundary <= now + spanS + GRID_EPS,
    `boundary ${boundary} must be within one ${bars}-bar span of now=${now}`);
  const units = Math.round((boundary - gridOrigin) / sixteenthS);
  assertClose(boundary, gridOrigin + units * sixteenthS, 'boundary must remain on the sixteenth grid');
  assert.equal(units % span, 0, `boundary must be a ${bars}-bar grid boundary`);
  assert.ok(boundary - spanS < now + GRID_EPS, 'boundary must be the earliest grid boundary at or after now');
}

test('music clock constants and cadence are the shared 0.6 s / 100 ms rule', () => {
  assert.equal(SCHEDULE_AHEAD_S, 0.6);
  assert.equal(SCHEDULE_TICK_MS, 100);
  withTimers((timers) => {
    const ctx = createRecordingContext();
    const rig = buildStem(ctx, 'C');
    assert.equal(timers.delays[0], 100);
    assert.ok(timers.delays.every((delay) => delay === 100));
    rig.stem.stop();
  });
});

test('400 ms stalls at startup and mid-playback cause no burst and no grid gap', () => {
  exerciseShortStall({ runFirst: false, stallTo: 0.4 });
  exerciseShortStall({ runFirst: false, stallTo: 0.5 });
  exerciseShortStall({ runFirst: true, stallTo: 1.4 });
  exerciseShortStall({ runFirst: true, stallTo: 1.5 });
});

test('2 s stall drops late sixteenths and keeps step and macro-bar phase', () => {
  exerciseLongStall('C', 3.0);
});

test('10 s stall crosses a macro-bar boundary without losing phase', () => {
  withTimers((timers) => {
    const ctx = createRecordingContext();
    const sixteenthS = SIXTEENTH.C;
    const rig = buildStem(ctx, 'C');
    runTicks(ctx, timers, 1.0);
    const beforeWake = rig.captures.length;

    ctx.advanceTo(11.0);
    timers.fireOne();

    assertNoPastDueStarts(ctx);
    const first = rig.captures[beforeWake];
    assert.ok(first, 'expected a resumed step after the 10 s stall');
    const elapsedSixteenths = Math.round((first.t - 0.2) / sixteenthS);
    assert.ok(elapsedSixteenths > 64, 'test stall must cross more than one 64-step macro cycle');
    assertPhase(first.t, first.step, first.macroBar, sixteenthS);
    assertStemPhase(rig.stem, sixteenthS);
    assert.ok(rig.stem.macroBar > 0, 'macroBar must advance across the long stall');
    rig.stem.stop();
    assert.equal(timers.pending.size, 0);
  });
});

test('landing exactly on a sixteenth has no off-by-one phase slip', () => {
  withTimers((timers) => {
    const ctx = createRecordingContext();
    const sixteenthS = SIXTEENTH.C;
    const rig = buildStem(ctx, 'C');
    const beforeWake = rig.captures.length;
    const exactGridTime = 0.2 + 20 * sixteenthS;

    ctx.advanceTo(exactGridTime);
    timers.fireOne();

    assertNoPastDueStarts(ctx);
    const first = rig.captures[beforeWake];
    assert.ok(first, 'expected scheduling to resume on the exact grid point');
    assertClose(first.t, exactGridTime, 'first resumed note lands exactly on the current grid point');
    assert.equal(first.step, 20);
    assert.equal(first.macroBar, 0);
    assertStemPhase(rig.stem, sixteenthS);
    rig.stem.stop();
    assert.equal(timers.pending.size, 0);
  });
});

test('all five stems share the lookahead, tick, late-drop rule, and phase grid', () => {
  for (const key of ['A', 'B', 'C', 'D', 'E']) {
    withTimers((timers) => {
      const ctx = createRecordingContext();
      const sixteenthS = SIXTEENTH[key];
      const rig = buildStem(ctx, key);
      assert.equal(timers.delays[0], 100, `stem ${key} timer cadence`);
      runTicks(ctx, timers, 1.0);
      assert.ok(rig.stem.nextNoteTime >= 1.0 + SCHEDULE_AHEAD_S - GRID_EPS,
        `stem ${key} keeps the full lookahead`);
      const beforeWake = rig.captures.length;

      ctx.advanceTo(3.0);
      timers.fireOne();

      assertNoPastDueStarts(ctx);
      const first = rig.captures[beforeWake];
      assert.ok(first, `stem ${key} resumes after the stall`);
      assert.ok(first.t >= 3.0 - GRID_EPS, `stem ${key} dropped every late note`);
      assert.ok(first.t < 3.0 + sixteenthS + GRID_EPS, `stem ${key} resumes on the first live grid step`);
      assertPhase(first.t, first.step, first.macroBar, sixteenthS);
      assertStemPhase(rig.stem, sixteenthS);
      rig.stem.stop();
      assert.equal(timers.pending.size, 0, `stem ${key} leaves no scheduler timer`);
    });
  }
});

test('stop ramps the stem silent in 80 ms and quantized boundaries never skip future downbeats', () => {
  withTimers((timers) => {
    const ctx = createRecordingContext();
    const sixteenthS = SIXTEENTH.A;
    const rig = buildStem(ctx, 'A');
    runTicks(ctx, timers, 1.7);
    const now = ctx.currentTime;

    const quarter = rig.stem.nextBoundary(0.25);
    const bar = rig.stem.nextBoundary(1);
    const twoBars = rig.stem.nextBoundary(2);
    assertGridBoundary(quarter, 0.25, now, sixteenthS);
    assertGridBoundary(bar, 1, now, sixteenthS);
    assertGridBoundary(twoBars, 2, now, sixteenthS);
    const expectedDownbeat = 0.2 + 16 * sixteenthS;
    assertClose(bar, expectedDownbeat, 'the in-lookahead downbeat remains the next bar boundary');
    assert.ok(bar < now + SCHEDULE_AHEAD_S, 'the downbeat is already inside the scheduling lookahead');
    assert.ok(twoBars <= now + 4 + GRID_EPS, 'two-bar aftermath remains prompt on stem A');

    rig.stem.stop();

    const gainCalls = rig.parentGain.gain.calls;
    const cancel = gainCalls.find((call) => call.name === 'cancelScheduledValues');
    const setValue = gainCalls.find((call) => call.name === 'setValueAtTime');
    const ramp = gainCalls.find((call) => call.name === 'linearRampToValueAtTime');
    assert.deepEqual(cancel.args, [now]);
    assert.equal(setValue.args[1], now);
    assert.deepEqual(ramp.args, [0, now + 0.08]);

    const filterLfo = ctx.oscillators[0];
    assert.deepEqual(filterLfo.stopTimes, [now + 0.08]);
    assert.equal(timers.pending.size, 0);
    assert.equal(rig.stem.lp.disconnectCount, 0, 'graph teardown waits for the 80 ms stop to end');

    filterLfo.onended();
    for (const node of [...rig.stem.nodes, rig.stem.lp, rig.stem.delay, rig.stem.delayFb, rig.stem.sidechainPump, ctx.filters[1]]) {
      assert.ok(node.disconnectCount > 0, `${node.kind} disconnected when the stop fade ended`);
    }

    const gainCallCount = gainCalls.length;
    const lfoStopCount = filterLfo.stopTimes.length;
    rig.stem.stop();
    assert.equal(gainCalls.length, gainCallCount, 'a second stop must not re-automate the stem gain');
    assert.equal(filterLfo.stopTimes.length, lfoStopCount, 'a second stop must not restop the filter LFO');
    assert.equal(timers.pending.size, 0);
  });
});
