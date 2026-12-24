import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { pickRate, bakedVoiceRate } from '../src/audio/synth.js';
import { nextCueVariant } from '../src/audio/cueVariants.js';
import { audio } from '../src/audio/audioSystem.js';

function withRandom(value, fn) {
  const old = Math.random;
  Math.random = () => value;
  try { return fn(); } finally { Math.random = old; }
}

test('cue-container shuffle never repeats a take back-to-back and carries pitch/volume variation', () => {
  const bag = {};
  let seed = 4242;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const takes = Array.from({ length: 12 }, () => nextCueVariant(bag, 'sfx_wpn_pulse_laser', random));
  for (let i = 1; i < takes.length; i++) assert.notEqual(takes[i].index, takes[i - 1].index);
  for (let start = 0; start < 12; start += 3) {
    assert.equal(new Set(takes.slice(start, start + 3).map((take) => take.index)).size, 3);
  }
  assert.ok(new Set(takes.map((take) => take.rate)).size > 1, 'pitch varies per play');
  assert.ok(new Set(takes.map((take) => take.gain)).size > 1, 'volume varies per play');
});

test('pickRate does not mistake a shuffled take rate for authored rate', () => {
  const recipe = { pitchRange: [0.9, 1.1] };
  const takeRate = 1.018;
  assert.equal(pickRate(recipe, { rate: takeRate }), takeRate,
    'an explicit authored rate still locks out pitchRange');
  const varied = withRandom(0, () => pickRate(recipe, { rate: takeRate, rateIsVariation: true }));
  assert.ok(Math.abs(varied - takeRate * 0.9) < 1e-12,
    'a container take multiplies the recipe pitchRange instead of suppressing it');
  const baked = withRandom(0, () => bakedVoiceRate(recipe, { rate: takeRate, rateIsVariation: true }, {}));
  assert.ok(Math.abs(baked - takeRate * 0.9) < 1e-12, 'the baked path follows the same owner');
  assert.equal(pickRate(recipe, { rate: 1.2, lockRate: true }), 1.2,
    'Doppler and other locked rates stay exact');
});

test('remote engine sync owns only baseRate while loop positioning writes Doppler playback rate', () => {
  const source = readFileSync(new URL('../src/audio/audioSystem.js', import.meta.url), 'utf8');
  assert.equal(source.includes('voice._remoteRate'), false, 'the old second remote rate owner is gone');
  assert.ok(source.includes('voice.baseRate = rate;'), 'sync writes the authored base rate');
  const updates = readFileSync(new URL('../src/audio/fieldVoiceUpdates.js', import.meta.url), 'utf8');
  assert.ok(updates.includes('this._setVoiceRate(v, baseRate * factor);'), 'loop positioning owns final Doppler rate');

  const writes = [];
  const remote = { id: 'e', type: 'ship', alive: true, pos: { x: 100, z: 0 }, vel: { x: -30, z: 0 }, activity: { pinnedExact: true } };
  const player = { id: 'p', type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const voice = {
    trackId: 'e', _remoteEngine: true, baseRate: 1.25, busName: 'engine', loop: true,
    gain: { gain: { setTargetAtTime() {} } }, _panner: null,
  };
  const rt = { loops: { eng_e: voice }, ctx: { currentTime: 0 }, _priorityDuckWeapon: 1 };
  const host = Object.create(audio);
  host.state = { playerId: 'p', entities: new Map([['p', player], ['e', remote]]), world: {} };
  host._playerPos = () => ({ x: 0, z: 0 });
  host._setVoiceRate = (v, rate) => writes.push(rate);
  host._endLoopVoice = () => {};
  host._applyLoopPosition(voice, rt, host.state.entities, { x: 0, z: 0 }, 0);
  assert.equal(writes.length, 1, 'the position pass writes the final rate once');
  assert.notEqual(writes[0], 1.25, 'the written rate includes closing-speed Doppler');
});
