// FH1-AUD-VOICE-POOLS — loops have their own pool.
//
// A loop no longer competes with one-shots: a crowded firefight cannot refuse the mining beam,
// and a new loop cannot evict a one-shot the player is hearing. Inside the loop pool the quietest
// loop yields first, ranked by the live audibility score the 20 Hz position pass refreshes. A
// steal ramps out over 10 ms and is disposed at its stopAt.
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio, MAX_AUDIO_VOICES } from '../src/audio/audioSystem.js';
import { MIX_VOICE_CAPS, VOICE_POOLS } from '../src/audio/voiceBudget.js';

function param(v = 0) {
  return {
    value: v,
    lastRampAt: null,
    setValueAtTime(x) { this.value = x; },
    linearRampToValueAtTime(x, t) { this.value = x; this.lastRampAt = t; },
    exponentialRampToValueAtTime(x, t) { this.value = x; this.lastRampAt = t; },
    setTargetAtTime(x) { this.value = x; },
    cancelScheduledValues() {},
  };
}
const node = (extra) => ({ connect() {}, disconnect() {}, ...extra });
function makeCtx() {
  return {
    currentTime: 0, state: 'running', sampleRate: 44100,
    destination: node({}),
    createGain: () => node({ gain: param(1) }),
    createOscillator: () => node({ type: 'sine', frequency: param(440), detune: param(0), start() {}, stop() {} }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: param(1000), Q: param(1), gain: param(0) }),
    createWaveShaper: () => node({ curve: null, oversample: 'none' }),
    createBufferSource: () => node({ buffer: null, loop: false, playbackRate: param(1), detune: param(0), start() {}, stop() {} }),
    createStereoPanner: () => node({ pan: param(0) }),
    createDynamicsCompressor: () => node({ threshold: param(0), knee: param(0), ratio: param(0), attack: param(0), release: param(0) }),
    createBuffer: (ch, len, rate) => ({ numberOfChannels: ch, length: len, sampleRate: rate, duration: len / rate, getChannelData: () => new Float32Array(len) }),
  };
}

function makeHost() {
  const ctx = makeCtx();
  const host = Object.create(audio);
  host.state = {
    playerId: 'p1', tick: 1, simTime: 0,
    entities: new Map([['p1', { id: 'p1', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } }]]),
    settings: { audio: { muted: false }, video: {}, accessibility: { captions: false } },
  };
  const bus = () => node({ gain: param(1) });
  host.rt = {
    ctx, voices: [], loopVoices: [], loops: {}, _dyingVoices: [], _pendingVoices: [],
    sfxBus: bus(), combatBus: bus(), engineBus: bus(), ambientBus: bus(), uiBus: bus(), commsBus: bus(), musicBus: bus(),
    _caches: {}, _nextVoiceId: 1, _bakeCache: new Map(), _bakeQueue: [], _bakeInflight: 0, _bakeBytes: 0,
    _shellPool: new Map(), _samples: null,
  };
  return host;
}

// The mix caps each sound family below the pool size, so a full pool takes three of them.
// Counted, never "until full": a new cap must fail the assert, not steal and spin forever.
function fillOneShots(host) {
  for (const [family, opts] of [['other', {}], ['player', { playerOwned: true }], ['hero', { warning: true }]]) {
    const take = Math.min(MIX_VOICE_CAPS[family], MAX_AUDIO_VOICES - host.rt.voices.length);
    for (let i = 0; i < take; i++) {
      assert.ok(host.play('sfx_ui_click', { gain: 0.8, ...opts }), `${family} filler admitted`);
    }
  }
  assert.equal(host.rt.voices.length, MAX_AUDIO_VOICES, 'the one-shot pool is full');
  return host.rt.voices.slice();
}

function startLoops(host, count, gainFor) {
  const started = [];
  for (let i = 0; i < count; i++) {
    const v = host._startLoopVoice('sfx_mining_beam', null, gainFor(i));
    assert.ok(v, `loop ${i} starts in the loop pool`);
    started.push(v);
  }
  return started;
}

const LOOP_CAP = VOICE_POOLS.medium.loop;

test('a loop starts in a full one-shot pool without evicting a single one-shot', () => {
  const host = makeHost();
  const before = fillOneShots(host);
  const loop = host._startLoopVoice('sfx_mining_beam', null, 0.6);
  assert.ok(loop, 'the loop is admitted although every one-shot slot is used');
  assert.deepEqual(host.rt.voices, before, 'no one-shot was dropped or reordered');
  assert.equal(host.rt.loopVoices.includes(loop), true, 'the loop lives in the loop pool');
  assert.equal(host.rt.voices.length, MAX_AUDIO_VOICES);
  assert.equal(host.rt.loopVoices.length, 1);
});

test('the loop pool holds its preset cap and the quietest loop yields to a louder one', () => {
  const host = makeHost();
  const loops = startLoops(host, LOOP_CAP, (i) => 0.2 + i * 0.02);
  assert.equal(host.rt.loopVoices.length, LOOP_CAP);
  const quietest = loops[0];
  const louder = host._startLoopVoice('sfx_mining_beam', null, 0.9);
  assert.ok(louder, 'a louder loop takes the last slot');
  assert.equal(host.rt.loopVoices.length, LOOP_CAP, 'the cap holds');
  assert.equal(host.rt.loopVoices.includes(louder), true);
  assert.equal(host.rt.loopVoices.includes(quietest), false, 'the quietest loop was the victim');
  assert.equal(host.rt._dyingVoices.includes(quietest), true, 'the victim fades instead of cutting');

  const quieter = host._startLoopVoice('sfx_mining_beam', null, 0.05);
  assert.equal(quieter, null, 'a loop quieter than every live loop is refused');
  assert.equal(host.rt.loopVoices.length, LOOP_CAP, 'a refusal drops nothing');
});

test('a loop pool of protected loops refuses a new loop and drops nothing', () => {
  const host = makeHost();
  const loops = startLoops(host, LOOP_CAP, (i) => 0.2 + i * 0.02);
  for (const v of loops) v.primary = true;
  const before = host.rt.loopVoices.slice();
  assert.equal(host._startLoopVoice('sfx_mining_beam', null, 1), null, 'no unprotected loop can yield');
  assert.deepEqual(host.rt.loopVoices, before, 'nothing dropped');
  assert.deepEqual(host.rt._dyingVoices, [], 'nothing fading');
});

test('a loop that would be culled or has no recipe starts nothing and leaves no key', () => {
  const host = makeHost();
  const before = fillOneShots(host);
  assert.equal(host._startLoopVoice('sfx_mining_beam', { x: 1e9, z: 1e9 }, 0.6), null, 'past the distance cull');
  assert.equal(host._startLoopVoice('sfx_no_such_recipe', null, 0.6), null, 'no recipe');
  assert.deepEqual(host.rt.voices, before, 'nothing evicted');
  assert.deepEqual(host.rt.loopVoices, [], 'no dangling loop voice');
  assert.deepEqual(Object.keys(host.rt.loops), [], 'no dangling loop key');
});

test('a steal fades over 10 ms and disposes at stopAt', () => {
  const host = makeHost();
  startLoops(host, LOOP_CAP, () => 0.6);
  const louder = host._startLoopVoice('sfx_mining_beam', null, 0.9);
  assert.ok(louder);
  const victim = host.rt._dyingVoices[0];
  assert.ok(victim, 'the stolen loop is in the fade list');
  assert.equal(victim._stopped, true);
  assert.ok(Math.abs(victim.stopAt - (host.rt.ctx.currentTime + 0.015)) < 1e-9,
    `dispose time ${victim.stopAt} must be 10 ms fade + teardown margin`);
  assert.equal(victim.gain.gain.value, 0.0001, 'the gain graph reached the floor');
  assert.ok(Math.abs(victim.gain.gain.lastRampAt - 0.01) < 1e-9,
    `the fade must take 10 ms, got ${victim.gain.gain.lastRampAt}s`);

  host.rt.ctx.currentTime = victim.stopAt + 0.001;
  host._gcVoices(host.rt.ctx.currentTime);
  assert.equal(host.rt._dyingVoices.length, 0, 'the faded voice is disposed at stopAt');
  assert.equal(host.rt.loopVoices.includes(louder), true, 'the new loop was never the victim');
});

test('the first of many identical loops stays; equal audibility never steals', () => {
  const host = makeHost();
  const first = startLoops(host, LOOP_CAP, () => 0.6)[0];
  for (let i = 0; i < 20; i++) host._startLoopVoice('sfx_mining_beam', null, 0.6);
  assert.equal(host.rt.loopVoices.includes(first), true, 'the first loop is still running');
  assert.equal(host.rt.loopVoices.length, LOOP_CAP);
  assert.deepEqual(host.rt._dyingVoices, [], 'a tie never steals');
});
