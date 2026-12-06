// W2-AUDIO-DUCK-CEILING — one admission path for voices.
//
// A sustained loop (mining beam, beam weapon, field hum, drill grind, fuel alarm) that starts while
// the mixer is full evicts the lowest-ranked throwaway one-shot through `_reserveVoiceSlot`,
// exactly as a one-shot does. Before, `_startLoopVoice` returned null whenever the pool was full.
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio, MAX_AUDIO_VOICES } from '../src/audio/audioSystem.js';

function param(v = 0) {
  return {
    value: v,
    setValueAtTime(x) { this.value = x; },
    linearRampToValueAtTime(x) { this.value = x; },
    exponentialRampToValueAtTime(x) { this.value = x; },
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
    ctx, voices: [], loops: {},
    sfxBus: bus(), combatBus: bus(), engineBus: bus(), ambientBus: bus(), uiBus: bus(), commsBus: bus(), musicBus: bus(),
    _caches: {}, _nextVoiceId: 1, _bakeCache: new Map(), _bakeQueue: [], _bakeInflight: 0, _bakeBytes: 0,
    _shellPool: new Map(), _samples: null,
  };
  return host;
}

function fill(host, flag) {
  while (host.rt.voices.length < MAX_AUDIO_VOICES) {
    const v = host.play('sfx_ui_click', { gain: 0.8 });
    assert.ok(v, 'filler admitted under the cap');
    if (flag) v[flag] = true;
  }
  return host.rt.voices.slice();
}

test('a loop starting in a full mixer evicts exactly one throwaway one-shot', () => {
  const host = makeHost();
  const before = fill(host);
  const loop = host._startLoopVoice('sfx_mining_beam', null, 0.6);
  assert.ok(loop, 'the loop is admitted');
  assert.ok(host.rt.voices.length <= MAX_AUDIO_VOICES, 'ceiling holds');
  assert.equal(host.rt.voices.includes(loop), true);
  assert.equal(before.filter((v) => !host.rt.voices.includes(v)).length, 1, 'exactly one one-shot dropped');
});

test('a full mixer of primary or critical voices refuses the loop and drops nothing', () => {
  for (const flag of ['primary', 'critical']) {
    const host = makeHost();
    const before = fill(host, flag);
    assert.equal(host._startLoopVoice('sfx_mining_beam', null, 0.6), null, `${flag}: refused`);
    assert.deepEqual(host.rt.voices, before, `${flag}: nothing dropped`);
  }
});

test('a loop that would be culled or has no recipe evicts nothing and leaves no loop key', () => {
  const host = makeHost();
  const before = fill(host);
  assert.equal(host._startLoopVoice('sfx_mining_beam', { x: 1e9, z: 1e9 }, 0.6), null, 'past the distance cull');
  assert.equal(host._startLoopVoice('sfx_no_such_recipe', null, 0.6), null, 'no recipe');
  assert.deepEqual(host.rt.voices, before, 'nothing evicted');
  assert.deepEqual(Object.keys(host.rt.loops), [], 'no dangling loop key');
});

test('running loops are never the victim of a later loop', () => {
  const host = makeHost();
  fill(host);
  const first = host._startLoopVoice('sfx_mining_beam', null, 0.6);
  assert.ok(first);
  for (let i = 0; i < 20; i++) host._startLoopVoice('sfx_mining_beam', null, 0.6);
  assert.equal(host.rt.voices.includes(first), true, 'the first loop is still running');
  assert.ok(host.rt.voices.length <= MAX_AUDIO_VOICES);
});
