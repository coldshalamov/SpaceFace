// fh2-mix-beam-loop-priority — a held beam cut keeps its loop voice in a busy fight.
//
// Sustained beam loops (the weapon beam voices and the mining cutter, declared with
// `loopPriority: 'beam'` on their recipes) rank above ambient and field loops in the loop
// pool, so louder background machinery cannot steal a quiet held cut. The boost applies only
// to an AUDIBLE beam: past hearing (score 0) an enemy beam still yields and releases, the
// normal stop/mute paths are untouched, and burst weapons never inherit the rank.
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio, AUDIO_RECIPE_BY_ID } from '../src/audio/audioSystem.js';
import {
  BEAM_LOOP_RANK_BOOST,
  VOICE_POOLS,
  MIX_VOICE_CAPS,
  isBeamLoopVoice,
  loopRankScore,
} from '../src/audio/voiceBudget.js';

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
    playerId: 'p1', tick: 1, simTime: 0, mode: 'flight',
    entities: new Map([['p1', { id: 'p1', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } }]]),
    settings: { audio: { muted: false }, video: {}, accessibility: { captions: false } },
  };
  const bus = () => node({ gain: param(1) });
  host.rt = {
    ctx, voices: [], loopVoices: [], loops: {}, _dyingVoices: [], _pendingVoices: [],
    _wantBeam: {}, _wantBeamLife: {},
    sfxBus: bus(), combatBus: bus(), engineBus: bus(), ambientBus: bus(), uiBus: bus(), commsBus: bus(), musicBus: bus(),
    _caches: {}, _nextVoiceId: 1, _bakeCache: new Map(), _bakeQueue: [], _bakeInflight: 0, _bakeBytes: 0,
    _shellPool: new Map(), _samples: null,
  };
  return host;
}

const LOOP_CAP = VOICE_POOLS.medium.loop;
// A loud non-beam bed: the ambient machinery a held cut must outrank.
const AMBIENT = 'sfx_station_hum';

function fillAmbient(host, count) {
  const voices = [];
  for (let i = 0; i < count; i++) {
    // Ambience has fewer seats than the pool, so a plain weapon loop makes up the rest of the bed.
    const v = host._startLoopVoice(i < MIX_VOICE_CAPS.ambience - 1 ? AMBIENT : 'sfx_wpn_missile', null, 1);
    assert.ok(v, `ambient filler ${i} starts`);
    voices.push(v);
  }
  return voices;
}

test('only the sustained beam recipes declare beam-loop priority', () => {
  for (const id of ['sfx_wpn_beam_laser', 'sfx_wpn_heavy_beam', 'sfx_mining_beam']) {
    assert.equal(AUDIO_RECIPE_BY_ID[id]?.loopPriority, 'beam', `${id} declares beam priority`);
  }
  // Burst weapons carry no declaration, so they can never inherit the rank.
  for (const id of ['sfx_wpn_missile', AMBIENT]) {
    assert.notEqual(AUDIO_RECIPE_BY_ID[id]?.loopPriority, 'beam', `${id} is not a beam loop`);
  }
});

test('the rank boost lifts an audible beam above every bed, and silence earns nothing', () => {
  assert.equal(loopRankScore(0, true), 0, 'past hearing / muted: no boost, yields first');
  assert.equal(loopRankScore(0.02, true), 0.02 + BEAM_LOOP_RANK_BOOST);
  assert.ok(loopRankScore(0.02, true) > loopRankScore(1, false), 'quietest audible beam outranks the loudest bed');
  assert.equal(loopRankScore(0.4, false), 0.4, 'non-beam loops rank by audibility alone');
  assert.equal(isBeamLoopVoice({ loop: true, _beamLoopPriority: true }), true);
  assert.equal(isBeamLoopVoice({ loop: true, recipe: { category: 'weapon' } }), false, 'a burst weapon voice is not a beam');
  assert.equal(isBeamLoopVoice({ loop: false, _beamLoopPriority: true }), false, 'a one-shot never carries beam rank');
});

test('a quiet held beam is not stolen by a louder ambient newcomer', () => {
  const host = makeHost();
  const beam = host._startLoopVoice('sfx_wpn_beam_laser', null, 0.01);
  assert.ok(beam, 'the beam loop starts');
  assert.equal(beam._beamLoopPriority, true, 'the live beam voice is stamped with its rank');
  const beds = fillAmbient(host, LOOP_CAP - 1);
  assert.equal(host.rt.loopVoices.length, LOOP_CAP);

  const newcomer = host._startLoopVoice(AMBIENT, null, 2);
  assert.ok(newcomer, 'the louder ambient loop is admitted');
  assert.equal(host.rt.loopVoices.length, LOOP_CAP, 'the pool cap holds');
  assert.equal(host.rt.loopVoices.includes(beam), true, 'the held cut keeps its voice');
  assert.equal(host.rt._dyingVoices.includes(beam), false, 'the beam was not the victim');
  assert.equal(beds.some((v) => host.rt._dyingVoices.includes(v)), true, 'a background bed yielded instead');
});

test('a beam newcomer takes a slot from the ambient pool rather than being refused', () => {
  const host = makeHost();
  fillAmbient(host, LOOP_CAP);
  const beam = host._startLoopVoice('sfx_wpn_heavy_beam', null, 0.05);
  assert.ok(beam, 'even a quiet beam is admitted over loud beds');
  assert.equal(host.rt.loopVoices.includes(beam), true);
  assert.equal(host.rt.loopVoices.length, LOOP_CAP, 'the pool cap holds');
});

test('a beam carried past hearing yields and releases like any inaudible loop', () => {
  const host = makeHost();
  const beam = host._startLoopVoice('sfx_wpn_beam_laser', { x: 10, z: 0 }, 0.5);
  assert.ok(beam, 'the beam starts inside hearing');
  fillAmbient(host, LOOP_CAP - 1);
  beam._loopPos.x = 1e6; // the emitter flies out of hearing: live score falls to 0
  const newcomer = host._startLoopVoice(AMBIENT, null, 1);
  assert.ok(newcomer, 'the ambient loop is admitted');
  assert.equal(host.rt.loopVoices.includes(beam), false, 'the inaudible beam yielded its slot');
  assert.equal(host.rt._dyingVoices.includes(beam), true, 'the beam faded out instead of droning on');
});

test('a burst weapon loop gains no beam rank and yields by audibility', () => {
  const host = makeHost();
  const burst = host._startLoopVoice('sfx_wpn_missile', null, 0.01);
  assert.ok(burst, 'the burst loop starts (as a plain loop)');
  assert.notEqual(burst._beamLoopPriority, true, 'no beam stamp on a burst weapon');
  fillAmbient(host, LOOP_CAP - 1);
  const newcomer = host._startLoopVoice(AMBIENT, null, 2);
  assert.ok(newcomer);
  assert.equal(host.rt.loopVoices.includes(burst), false, 'the quiet burst loop is the victim, as before');
  assert.equal(host.rt._dyingVoices.includes(burst), true);
});

test('the beam still stops the instant its emitter dies', () => {
  const host = makeHost();
  host._startBeam(7, { x: 5, z: 0 }, null, 'sfx_wpn_beam_laser');
  const beam = host.rt.loops.beam_7;
  assert.ok(beam, 'the live beam loop is keyed by owner');
  assert.equal(beam._beamLoopPriority, true);
  host._stopBeam(7);
  assert.equal(host.rt.loops.beam_7, undefined, 'the owner key is dropped on stop');
  assert.equal(host.rt._wantBeam[7], undefined, 'no desire flag survives to resurrect it');
});
