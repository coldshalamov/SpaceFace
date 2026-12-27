// FH1-AUD-VOICE-POOLS — the room has two pools: loops and one-shots.
//
// The old mixer had one 12-voice ceiling. Ten sustained loops pinned it, so a busy fight could
// not start the mining beam, and a wall of protected one-shots could refuse the player's own gun.
// This file proves the replacement headless: fixed preset pools, class shares with a voice/UI
// reserve, a live audibility score refreshed at 20 Hz, pre-delayed cues that claim a slot only
// when they start, 10 ms steal fades, and a 500-cue burst where both old failures reach zero.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import {
  MAX_AUDIO_VOICES,
  audio,
} from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import {
  MAX_ONE_SHOT_VOICES,
  STEAL_FADE_S,
  VOICE_CAPS,
  MIX_VOICE_CAPS,
  VOICE_POOLS,
  admitOneShot,
  countClassVoices,
  oneShotWorldLimit,
  voicePoolsForPreset,
} from '../src/audio/voiceBudget.js';

// ---------------------------------------------------------------------------------------------
// Preset pools — fixed at boot, never adaptive.
// ---------------------------------------------------------------------------------------------

test('the preset pools are the authored 48/32/24 tables', () => {
  assert.deepEqual({ ...VOICE_POOLS.high }, { oneShot: 32, loop: 16 });
  assert.deepEqual({ ...VOICE_POOLS.medium }, { oneShot: 22, loop: 10 });
  assert.deepEqual({ ...VOICE_POOLS.low }, { oneShot: 16, loop: 8 });
  assert.deepEqual({ ...VOICE_POOLS.phone }, { oneShot: 16, loop: 8 });
  assert.equal(VOICE_POOLS.high.oneShot + VOICE_POOLS.high.loop, 48);
  assert.equal(VOICE_POOLS.medium.oneShot + VOICE_POOLS.medium.loop, 32);
  assert.equal(VOICE_POOLS.low.oneShot + VOICE_POOLS.low.loop, 24);
  assert.equal(VOICE_POOLS.phone.oneShot + VOICE_POOLS.phone.loop, 24);
  // Hardware bundles use the authored picture tier they resemble, not a new table.
  assert.deepEqual({ ...voicePoolsForPreset('igpu60') }, { ...VOICE_POOLS.medium });
  assert.deepEqual({ ...voicePoolsForPreset('integrated') }, { ...VOICE_POOLS.low });
  assert.deepEqual({ ...voicePoolsForPreset('nonsense') }, { ...VOICE_POOLS.medium });
  assert.equal(MAX_AUDIO_VOICES, MAX_ONE_SHOT_VOICES);
  assert.equal(MAX_AUDIO_VOICES, VOICE_POOLS.medium.oneShot);
});

test('class shares are the authored shots 5, hits 4, blasts 3', () => {
  assert.equal(VOICE_CAPS.fire, 5);
  assert.equal(VOICE_CAPS.hit, 4);
  assert.equal(VOICE_CAPS.explosion, 3);
  const fire = { category: 'weapon' };
  const voices = [];
  for (let i = 0; i < 5; i++) {
    voices.push({ dist: 300 + i, recipeId: i % 2 ? 'sfx_wpn_autocannon' : 'sfx_wpn_pulse_laser', recipe: fire, loop: false });
  }
  assert.equal(countClassVoices(voices, 'fire'), 5);
  assert.equal(admitOneShot(voices, 'sfx_wpn_flak', fire, { dist: 290 }).admit, false,
    'a sixth unprotected shot waits: the class share is full even across different guns');
  assert.deepEqual(admitOneShot(voices, 'sfx_wpn_flak', fire, { dist: 60 }),
    { admit: true, stealIndex: 4, cap: 5, klass: 'fire' }, 'a gun at your elbow takes the farthest seat');
  const protectedVerdict = admitOneShot(voices, 'sfx_wpn_flak', fire, { primary: true });
  assert.equal(protectedVerdict.admit, true, 'the player\'s own shot always finds a slot');
  assert.ok(protectedVerdict.stealIndex >= 0);
});

// ---------------------------------------------------------------------------------------------
// Mock Web Audio host
// ---------------------------------------------------------------------------------------------

class MockAudioParam {
  constructor(v = 1) { this.value = v; }
  setValueAtTime(v) { this.value = v; return this; }
  linearRampToValueAtTime(v) { this.value = v; return this; }
  exponentialRampToValueAtTime(v) { this.value = v; return this; }
  setTargetAtTime(v) { this.value = v; return this; }
  cancelScheduledValues() { return this; }
}
class MockGainNode {
  constructor(g = 1) { this.gain = new MockAudioParam(g); }
  connect() {} disconnect() {}
}
class MockOscillatorNode {
  constructor(owner) { this.frequency = new MockAudioParam(440); this.detune = new MockAudioParam(0); this.type = 'sine'; this.owner = owner; }
  connect() {} disconnect() {}
  start() { this.owner.oscillators.push(this); }
  stop() {}
}
class MockBiquadFilterNode {
  constructor() { this.frequency = new MockAudioParam(1000); this.Q = new MockAudioParam(1); this.type = 'lowpass'; }
  connect() {} disconnect() {}
}
class MockBufferSource {
  constructor() { this.buffer = null; this.loop = false; this.playbackRate = new MockAudioParam(1); }
  connect() {} disconnect() {}
  start() {} stop() {}
}
class MockAudioContext {
  constructor() {
    this.currentTime = 0; this.state = 'running'; this.sampleRate = 44100;
    this.oscillators = [];
  }
  createBuffer(channels, length, sampleRate) {
    return { length, sampleRate, numberOfChannels: channels, getChannelData() { return new Float32Array(length); } };
  }
  createGain() { return new MockGainNode(); }
  createOscillator() { return new MockOscillatorNode(this); }
  createBiquadFilter() { return new MockBiquadFilterNode(); }
  createBufferSource() { return new MockBufferSource(); }
  createDynamicsCompressor() {
    return {
      threshold: new MockAudioParam(-6), knee: new MockAudioParam(6), ratio: new MockAudioParam(12),
      attack: new MockAudioParam(0.003), release: new MockAudioParam(0.25),
      connect() {}, disconnect() {},
    };
  }
  createStereoPanner() { return { pan: new MockAudioParam(0), connect() {}, disconnect() {} }; }
  createWaveShaper() { return { curve: null, oversample: 'none', connect() {}, disconnect() {} }; }
  createDelay(max = 1) { return { delayTime: new MockAudioParam(Math.min(0.1, max)), connect() {}, disconnect() {} }; }
  createChannelMerger() { return { connect() {}, disconnect() {} }; }
  createChannelSplitter() { return { connect() {}, disconnect() {} }; }
  createConvolver() { return { buffer: null, normalize: true, connect() {}, disconnect() {} }; }
  createPanner() { return { connect() {}, disconnect() {} }; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}

globalThis.window = { addEventListener() {}, removeEventListener() {}, AudioContext: MockAudioContext };
globalThis.performance = { now: () => 0 };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

after(() => { try { audio.destroy(); } catch (_) { /* already down */ } });

import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { presentationAdapters } from '../src/systems/presentationAdapters.js';
import { announcePackWindup } from '../src/ai/core/effects.js';
import { PACK_ARCHETYPES } from '../src/data/aiBehaviours.js';

function makeState() {
  const player = {
    id: 1, isPlayer: true, alive: true, type: 'ship', team: 'player',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    hull: 100, hullMax: 100, shield: 100, shieldMax: 100, flags: {},
  };
  return {
    playerId: 1, tick: 0, simTime: 0, mode: 'flight',
    entities: new Map([[1, player]]), entityList: [player],
    player: {
      credits: 0, fuel: 100, cruise: { phase: 'idle' }, cargo: { items: {} },
      tether: { active: false, targetId: null, strain: 0, load: 0, phase: 'slack' },
    },
    input: { moveX: 0, moveZ: 0, brake: false, fire: false, actions: {} },
    world: { currentSectorId: 'sector_helios_prime', sectors: {}, activeSector: { stations: [] } },
    settings: {
      audio: { muted: false, master: 0.55, sfx: 0.7, music: 0.32, engine: 0.7, ambient: 0.7, combat: 0.7, ui: 0.7, comms: 0.7, voice: 1 },
      video: { motionReduce: true, qualityPreset: 'medium' },
      accessibility: { audioCues: true, captions: false },
    },
    ui: { docked: false, screenStack: [] },
  };
}

function boot(preset = 'medium') {
  try { audio.destroy(); } catch (_) {}
  const state = makeState();
  state.settings.video.qualityPreset = preset;
  const bus = createBus();
  audio.init({ state, bus, helpers: {} });
  const ctx = audio._ensureContext();
  assert.ok(ctx, 'mock AudioContext must come up');
  audio.rt._bakeDisabled = true;
  return { state, bus, ctx, rt: audio.rt };
}

test('High caps repeated UI cues at six, steals the oldest and keeps a separate loop pool', () => {
  const h = boot('high');
  assert.deepEqual({ ...h.rt._voicePool }, { oneShot: 32, loop: 16 });
  const first = audio.play('sfx_ui_click', { gain: 0.8 });
  for (let i = 0; i < 32; i++) {
    h.ctx.currentTime += 1 / 120;
    assert.ok(audio.play('sfx_ui_click', { gain: 0.8 }));
  }
  assert.equal(h.rt.voices.length, MIX_VOICE_CAPS.other);
  assert.ok(!h.rt.voices.includes(first));
  for (let i = 0; i < 16; i++) {
    assert.ok(audio._startLoopVoice(i < 8 ? 'sfx_mining_beam' : 'sfx_station_hum', null, 0.6), `loop ${i} admitted`);
  }
  assert.equal(h.rt.loopVoices.length, 16, 'High holds 16 loops');
  assert.equal(audio._startLoopVoice('sfx_station_hum', null, 0.6), null);
});

// ---------------------------------------------------------------------------------------------
// One-shot pool: class share + voice/UI reserve
// ---------------------------------------------------------------------------------------------

test('one-shots hold the preset pool; the classed world share leaves voice/UI slots clear', () => {
  const h = boot();
  const worldLimit = oneShotWorldLimit(VOICE_POOLS.medium);
  assert.equal(worldLimit, 18);

  // The world mix saturates before the hardware ceiling.
  for (let i = 0; i < VOICE_CAPS.fire; i++) {
    h.ctx.currentTime += 1 / 60;
    assert.ok(audio.play('sfx_wpn_autocannon', { position: { x: 5, z: 0 }, gain: 0.75 }), `shot ${i} admitted`);
  }
  for (let i = 0; i < VOICE_CAPS.hit; i++) {
    h.ctx.currentTime += 1 / 60;
    assert.ok(audio.play('sfx.hullHit', { position: { x: 5, z: 0 }, gain: 0.7 }), `hit ${i} admitted`);
  }
  const worldLive = h.rt.voices.filter((v) => !v.loop).length;
  assert.equal(worldLive, VOICE_CAPS.fire + VOICE_CAPS.hit);
  assert.ok(worldLive <= MIX_VOICE_CAPS.hits, 'mixed shots and hits stop at the shared cap');
  assert.ok(worldLive < worldLimit, 'the rest remain available to the pilot');
  h.ctx.currentTime += 1 / 60;
  assert.ok(audio.play('sfx_ui_click', { gain: 0.8 }), 'UI still answers while the world share is full');

  h.ctx.currentTime += 1 / 60;
  assert.ok(audio.play('sfx_wpn_pulse_laser', { position: { x: 0, z: 0 }, gain: 0.85, primary: true }),
    'the player\'s own shot still lands');
  assert.ok(h.rt.voices.length <= MAX_AUDIO_VOICES, 'the one-shot pool cap holds');
});

test('500 bolt and impact cues cannot steal the hands, warnings or player response', () => {
  const { bus, rt } = boot('high');
  assert.equal(Object.values(MIX_VOICE_CAPS).reduce((a, b) => a + b), 42);
  for (let i = 0; i < 8; ++i) bus.emit('run:pilotOffered', { cards: ['wide'] });
  for (let i = 0; i < 500; ++i) {
    audio.play(i % 2 ? 'sfx_wpn_autocannon' : 'sfx.hullHit', { position: { x: i + 5, z: 0 } });
  }
  assert.equal(rt.voices.filter(v => v.mixFamily === 'hero').length, 8);
  assert.equal(rt.voices.filter(v => v.mixFamily === 'hits').length, VOICE_CAPS.fire + VOICE_CAPS.hit);
  const alert = audio.play('sfx_ui_click', { warning: true });
  assert.ok(alert && rt.voices.includes(alert));
  for (let i = 0; i < 12; ++i) assert.ok(audio.play('sfx_wpn_pulse_laser', { primary: true }));
  assert.equal(rt.voices.filter(v => v.mixFamily === 'player').length, VOICE_CAPS.fire);
  assert.ok(rt.voices.includes(alert));
  for (let i = 0; i < 20; i++) audio.play('sfx_ui_click', { gain: 0.8 });
  assert.equal(rt.voices.filter(v => v.mixFamily === 'other').length, MIX_VOICE_CAPS.other);
  assert.ok(rt.voices.length <= 32);
  assert.ok(rt.voices.includes(alert));
});

// ---------------------------------------------------------------------------------------------
// Live audibility score in the 20 Hz loop-position pass
// ---------------------------------------------------------------------------------------------

function loopHost() {
  const h = boot();
  const target = { id: 2, alive: true, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, activity: { pinnedExact: true } };
  h.state.entities.set(target.id, target);
  h.state.entityList.push(target);
  return { h, target };
}

test('the 20 Hz pass refreshes a loop\'s live distance and audibility score', () => {
  const { h, target } = loopHost();
  const loop = audio._startLoopVoice('sfx_mining_beam', target.pos, 0.6, {
    entity: target, trackId: target.id, follow: true, busName: 'combat',
  });
  assert.ok(loop, 'the tracked loop starts');
  h.rt.loops.testLoop = loop;
  assert.ok(Math.abs(loop.dist - 100) < 1e-9, `initial distance ${loop.dist}`);
  const nearScore = loop._audibility;
  assert.ok(nearScore > 0);

  h.state.entities.get(1).pos.x = 500;
  h.ctx.currentTime += 0.05;
  audio._updateLoopPositions(h.ctx.currentTime);
  assert.ok(Math.abs(loop.dist - 400) < 1e-6, `distance moved live to ${loop.dist}`);
  assert.ok(loop._audibility < nearScore, `audibility fell from ${nearScore} to ${loop._audibility}`);

  h.state.entities.get(1).pos.x = 0;
  h.ctx.currentTime += 0.05;
  audio._updateLoopPositions(h.ctx.currentTime);
  assert.ok(Math.abs(loop.dist - 100) < 1e-6, `distance moved back to ${loop.dist}`);
  assert.ok(loop._audibility > 0 && loop._audibility > nearScore * 0.99, 'audibility recovered');
});

test('a fixed-position loop also tracks the listener, not a once-written distance', () => {
  const { h } = loopHost();
  const loop = audio._startLoopVoice('sfx_mining_beam', { x: 100, z: 0 }, 0.6);
  assert.ok(loop);
  h.rt.loops.testLoop = loop;
  h.state.entities.get(1).pos.x = 500;
  h.ctx.currentTime += 0.05;
  audio._updateLoopPositions(h.ctx.currentTime);
  assert.ok(Math.abs(loop.dist - 400) < 1e-6, `fixed loop distance refreshed to ${loop.dist}`);
});

// ---------------------------------------------------------------------------------------------
// Pre-delayed kill voice claims a slot only when it starts
// ---------------------------------------------------------------------------------------------

test('a kill voice scheduled 400 ms ahead holds no pool slot until it is due', () => {
  const h = boot();
  const boom = audio.play('sfx.killLight', {
    position: { x: 20, z: 0 }, gain: 0.9, startTime: h.ctx.currentTime + 0.4,
  });
  assert.ok(boom, 'the cue is accepted for the future');
  assert.equal(h.rt.voices.length, 0, 'it does not occupy the one-shot pool while silent');
  assert.equal(h.rt._pendingVoices.length, 1, 'it waits in the pending list');

  h.ctx.currentTime = 0.3;
  audio._claimPendingVoices(h.ctx.currentTime);
  assert.equal(h.rt.voices.length, 0, 'not claimed while it is still far in the future');

  h.ctx.currentTime = 0.4 - 0.02;
  audio._claimPendingVoices(h.ctx.currentTime);
  assert.equal(h.rt._pendingVoices.length, 0, 'claimed at the start edge');
  assert.equal(h.rt.voices.includes(boom), true, 'the voice is now in the pool');
});

test('a pre-delayed cue cannot evict a live voice while it waits', () => {
  const h = boot();
  for (let i = 0; i < 12; i++) {
    h.ctx.currentTime += 1 / 120;
    audio.play('sfx_ui_click', { gain: 0.8 });
  }
  const live = h.rt.voices.slice();
  const boom = audio.play('sfx.killLight', {
    position: { x: 20, z: 0 }, gain: 0.9, startTime: h.ctx.currentTime + 0.4,
  });
  assert.ok(boom);
  assert.deepEqual(h.rt.voices, live, 'the waiting boom evicted nothing');
  assert.equal(h.rt._pendingVoices.length, 1);
});

// ---------------------------------------------------------------------------------------------
// 500-cue burst: before vs after
// ---------------------------------------------------------------------------------------------

const BURST_CUES = (() => {
  const cues = [];
  let t = 0;
  const push = (cue) => { cues.push({ ...cue, t }); t += 1 / 120; };
  for (let i = 0; i < 6; i++) push({ kind: 'warning', recipeId: 'sfx_hull_stress_groan' });
  for (let i = 0; i < 6; i++) push({ kind: 'player', recipeId: 'sfx_wpn_pulse_laser', primary: true });
  for (let i = 0; i < 10; i++) push({ kind: 'loop', recipeId: 'sfx_mining_beam' });
  for (let i = 0; i < 478; i++) {
    if (i % 2 === 0) push({ kind: 'player', recipeId: 'sfx_wpn_pulse_laser', primary: true });
    else push({ kind: 'npc', recipeId: 'sfx_wpn_autocannon' });
  }
  return cues;
})();

/**
 * The old single-pool admission, modelled exactly where this job changes it: a 12-voice total,
 * per-recipe caps (fire 6, hit 5), loops refused when one-shots hold the slots, and protected
 * player shots still lost when their own recipe cap is full.
 */
function legacyBurst(cues) {
  const GLOBAL = 12;
  const CAP = { fire: 6, hit: 5 };
  const voices = [];
  let loopsRefusedWhileOneShotsHeld = 0;
  let playerShotsDropped = 0;
  for (const cue of cues) {
    for (let i = voices.length - 1; i >= 0; i--) {
      const v = voices[i];
      if (!v.loop && cue.t - v.at >= v.life) voices.splice(i, 1);
    }
    const oneShots = voices.filter((v) => !v.loop).length;
    if (cue.kind === 'loop') {
      if (voices.length >= GLOBAL) {
        const idx = voices.findIndex((v) => !v.loop && !v.primary && !v.critical && !v.warning && !v.refusal);
        if (idx >= 0) voices.splice(idx, 1);
        else {
          if (oneShots > 0) loopsRefusedWhileOneShotsHeld++;
          continue;
        }
      }
      voices.push({ loop: true, at: cue.t, life: Infinity });
      continue;
    }
    const klass = cue.recipeId.includes('hull') ? 'hit' : 'fire';
    const live = voices.filter((v) => !v.loop && v.recipeId === cue.recipeId).length;
    if (live >= CAP[klass]) {
      if (cue.primary) {
        const idx = voices.findIndex((v) => !v.loop && v.recipeId === cue.recipeId && !v.primary && !v.critical);
        if (idx >= 0) voices.splice(idx, 1);
        else { playerShotsDropped++; continue; }
      } else continue;
    }
    if (voices.length >= GLOBAL) {
      const idx = voices.findIndex((v) => !v.loop && !v.primary && !v.critical && !v.warning && !v.refusal);
      if (idx >= 0) voices.splice(idx, 1);
      else if (cue.primary) { playerShotsDropped++; continue; }
      else continue;
    }
    voices.push({
      recipeId: cue.recipeId, at: cue.t, life: klass === 'hit' ? 0.4 : 0.16,
      primary: cue.primary === true, warning: cue.kind === 'warning',
    });
  }
  return { loopsRefusedWhileOneShotsHeld, playerShotsDropped };
}

test('a 500-cue burst: old refused 9 loops and dropped player shots; now both are zero', () => {
  const before = legacyBurst(BURST_CUES);
  assert.ok(before.loopsRefusedWhileOneShotsHeld > 0,
    `the old mixer must show the refusal (got ${before.loopsRefusedWhileOneShotsHeld})`);
  assert.ok(before.playerShotsDropped > 0,
    `the old mixer must show the dropped player shot (got ${before.playerShotsDropped})`);

  const h = boot();
  let loopsRefusedWhileOneShotsHeld = 0;
  let playerShotsDropped = 0;
  let loopCount = 0;
  for (const cue of BURST_CUES) {
    h.ctx.currentTime = cue.t;
    audio._gcVoices(cue.t);
    if (cue.kind === 'loop') {
      const oneShots = h.rt.voices.filter((v) => !v.loop).length;
      const v = audio._startLoopVoice(cue.recipeId, null, 0.6);
      if (v) loopCount++;
      else if (oneShots > 0) loopsRefusedWhileOneShotsHeld++;
    } else if (cue.kind === 'warning') {
      audio.play(cue.recipeId, { position: { x: 10, z: 0 }, gain: 0.5, warning: true });
    } else if (cue.kind === 'player') {
      const v = audio.play(cue.recipeId, { position: { x: 0, z: 0 }, gain: 0.85, primary: true });
      if (!v) playerShotsDropped++;
    } else {
      audio.play(cue.recipeId, { position: { x: 10, z: 0 }, gain: 0.75 });
    }
  }

  console.log(`[FH1-AUD-VOICE-POOLS 500-cue] before: loopsRefused=${before.loopsRefusedWhileOneShotsHeld} `
    + `playerDropped=${before.playerShotsDropped} | after: loopsRefused=${loopsRefusedWhileOneShotsHeld} `
    + `playerDropped=${playerShotsDropped} | loops=${loopCount} oneShots=${h.rt.voices.length} pending=${h.rt._pendingVoices.length}`);

  assert.equal(loopsRefusedWhileOneShotsHeld, 0,
    'no loop may be refused because one-shots hold slots');
  assert.equal(playerShotsDropped, 0, 'the player\'s own shot is never dropped');
  assert.equal(loopCount, 10, 'every requested loop starts in its own pool');
  assert.ok(h.rt.voices.length <= VOICE_POOLS.medium.oneShot,
    `one-shot pool ${h.rt.voices.length} must stay inside ${VOICE_POOLS.medium.oneShot}`);
  assert.ok(h.rt.loopVoices.length <= VOICE_POOLS.medium.loop,
    `loop pool ${h.rt.loopVoices.length} must stay inside ${VOICE_POOLS.medium.loop}`);
});

test('forty ships fighting stay a handful of voices, and the ear keeps the nearest', () => {
  const h = boot();
  const ships = Array.from({ length: 40 }, (_, i) => ({ x: 30 + i * 22, next: (i % 11) / 24 }));
  let peak = 0, sum = 0, frames = 0, nearShots = 0, nearHeard = 0, mine = 0;
  for (let frame = 0; frame < 240; ++frame) {
    const now = h.ctx.currentTime = 1 + frame / 60;
    audio._gcVoices(now);
    for (const [i, ship] of ships.entries()) {
      if (frame / 60 < ship.next) continue;
      ship.next += 1 / 2.2;
      const position = { x: ship.x, z: 0 };
      const heard = audio.play(i % 3 ? 'sfx_wpn_autocannon' : 'sfx_wpn_pulse_laser', { position, gain: 0.7 });
      if (i < 3) { nearShots++; if (heard) nearHeard++; }
      if (i % 3 === 0) audio.play('sfx.hullHit', { position, gain: 0.7 });
    }
    if (frame % 15 === 0) audio.play('sfx.killSmall', { position: { x: 60 + frame, z: 0 }, gain: 0.8 });
    if (frame % 20 === 0) audio.play('sfx_explosion_small', { position: { x: 80 + frame, z: 0 }, gain: 0.8 });
    if (frame % 8 === 0) { assert.ok(audio.play('sfx_wpn_pulse_laser', { primary: true, gain: 0.8 })); mine++; }
    const live = h.rt.voices.filter(v => !v._stopped).length;
    peak = Math.max(peak, live); sum += live; frames++;
  }
  console.log(`[forty ships] peak=${peak} mean=${(sum / frames).toFixed(1)} near=${nearHeard}/${nearShots} mine=${mine}`);
  assert.ok(peak <= 12, `${peak} voices at once`);
  assert.ok(nearHeard >= nearShots * 0.75, `the three nearest guns are heard ${nearHeard}/${nearShots}`);
});

test('steal fades are the authored 10 ms', () => {
  assert.equal(STEAL_FADE_S, 0.01);
});

test('muted click and rejections still caption ammunition, target and default once per input gap', () => {
  const { state, bus } = boot();
  state.settings.audio.muted = true;
  state.settings.audio.ui = 0;
  const captions = [];
  bus.on('presentation:caption', p => { if (p.channel === 'refusal') captions.push(p.text); });
  bus.emit('bombs:denied', { ownerId: 1, reason: 'empty_rack' });
  bus.emit('bombs:denied', { ownerId: 1, reason: 'empty_rack' });
  bus.emit('tether:latchDenied', { reason: 'no-target' });
  bus.emit('beam:denied', { reason: 'heat' });
  bus.emit('tether:latched', { targetId: 2 });
  assert.deepEqual(captions, ['No bombs or impulse charges ready.', 'No valid target.', 'Action refused.']);
});

test('bomb refusals distinguish a dry socket from missing hangar stock', () => {
  const { bus } = boot();
  const captions = [];
  bus.on('presentation:caption', p => { if (p.channel === 'refusal') captions.push(p.text); });
  bus.emit('bombs:denied', { ownerId: 1, reason: 'not_loaded', payloadId: 'bomb_emp' });
  bus.emit('bombs:denied', { reason: 'no_stock', payloadId: 'bomb_emp' });
  assert.deepEqual(captions, ['That bomb is not loaded.', 'That bomb is out of stock in the hangar.']);
});

test('real shield restore briefly ducks only gun and engine loops once and next break cuts it', () => {
  const { bus, ctx, rt } = boot();
  const combatantId = 1;
  const captions = [];
  bus.on('presentation:caption', p => captions.push(p.text));
  bus.emit('shieldDown', { combatantId });
  ctx.currentTime = 1;
  bus.emit('shieldRestored', { combatantId });
  bus.emit('shieldRestored', { combatantId });
  const restored = rt.voices.filter(v => v.recipeId === 'sfx_shield_restore');
  assert.equal(restored.length, 1);
  assert.equal(captions.filter(s => s === 'Shield restored.').length, 1);
  const mix = rt._priorityBus.mixSnapshot(audio._wallClockMs());
  assert.ok(mix.weaponLoop < 1 && mix.engineLoop < 1);
  assert.equal(mix.criticalCue, 1);
  bus.emit('shieldDown', { combatantId });
  assert.equal(restored[0]._stopped, true);
});

test('one creak pans toward the load and the twin chord needs both loaded shares, with no relatch on cut', () => {
  const { h, target } = loopHost();
  const { state, rt, bus } = h;
  Object.assign(state.player.tether, { active: true, targetId: target.id, phase: 'loaded', load: 0.8 });
  bus.emit('tether:strain', { ratio: 0.8 });
  const creak = rt._strainVoice;
  assert.ok(creak?._panner.pan.value < 0);
  state.player.remoteMassline = { active: true, kind: 'twin_bridle', attachmentId: 'b', targetId: target.id,
    sourceShare: 1, targetShare: 0, phase: 'slack' };
  bus.emit('tether:attached', { attachmentDefId: 'attachment_twin_bridle', targetId: target.id });
  audio._updateTetherCues();
  assert.ok(!rt._bridleVoice);
  Object.assign(state.player.remoteMassline, { phase: 'loaded', sourceShare: 0.25, targetShare: 0.75 });
  audio._updateTetherCues();
  audio._updateTetherCues();
  assert.equal(rt.voices.filter(v => v.recipeId === 'sfx_massline_bridle_chord').length, 1);
  assert.equal(creak._stopped, true);
  const chord = rt._bridleVoice;
  ++state.tick;
  bus.emit('tether:broken', { reason: 'tether_cut', targetId: target.id });
  assert.equal(chord._stopped, true);
  const before = rt.voices.length;
  bus.emit('tether:attached', { targetId: target.id });
  bus.emit('tether:latched', { targetId: target.id });
  assert.equal(rt.voices.length, before);
});

test('a dozen Wasps share the nearest flare, keeping a second wing audible across the bow', () => {
  const { state, bus, rt } = boot('low');
  state.run = { kind: 'survival', phase: 'active' };
  Object.create(presentationOrchestrator).init({ state, bus });
  Object.create(presentationAdapters).init({ state, bus });
  const setup = [];
  bus.on('audio:cue', p => { if (p.cueId === 'combat.doctrine.setup') setup.push(p); });
  function sound(id, x, wing = 'port') {
    const entity = { id, pos: { x, z: 0 }, alive: true, occupantGeneration: 1,
      data: { ai: {}, lootTableId: 'wasp_swarmer', runCohort: 'survival' } };
    state.entities.set(id, entity);
    announcePackWindup(bus, { entity, id, wing, generation: 1, pass: {},
      arch: PACK_ARCHETYPES.wasp_swarmer }, state.tick, state.entities.get(1));
  }
  function step(tick) {
    bus.flush();
    audio._frame();
    state.tick = tick;
    state.simTime = tick / 60;
  }
  for (let i = 2; i <= 6; ++i) sound(i, i === 5 ? -160 : -300);
  sound(20, 160, 'starboard');
  step(24);
  for (let i = 7; i <= 11; ++i) sound(i, -125);
  step(48);
  sound(12, -90);
  sound(13, -95);
  sound(21, 80, 'lost');
  state.entities.get(21).occupantGeneration++;
  step(72);
  assert.equal(setup.length, 0, 'no generic voice plays over the wing');
  const voices = rt.voices.filter(v => v.recipeId === 'sfx_wasp_pass');
  assert.equal(voices.length, 2);
  assert.ok(voices[0]._panner.pan.value > 0);
  assert.equal(voices[0]._panner.pan.value, -voices[1]._panner.pan.value);
});

test('one pack horn per calling flank, opposite sides keep the same cap and opposite camera pan', () => {
  const { state, bus, rt } = boot('low');
  const sound = (entityId, x) => bus.emit('ai:telegraph', { entityId, kind: 'pack_call', x, z: 0, durationTicks: 180 });
  sound(2, 200);
  sound(3, 225);
  sound(4, -200);
  state.simTime = 2;
  sound(2, -200);
  sound(3, -220);
  const horns = rt.voices.filter(v => v.recipeId === 'sfx_pack_call_horn');
  assert.equal(horns.length, 2);
  assert.ok(horns[0]._panner.pan.value < 0);
  assert.equal(horns[0]._panner.pan.value, -horns[1]._panner.pan.value);
  assert.equal(audio._voicePools().oneShot, VOICE_POOLS.low.oneShot);
});

test('a close flak intercept can replace a distant thump, preserving the player and danger reserve', () => {
  const { bus, rt } = boot('low');
  for (let i = 0; i < VOICE_CAPS.fire; ++i) {
    assert.ok(audio.play('sfx_wpn_autocannon', { gain: 0.7, position: { x: 220 + i, z: 0 } }));
  }
  const intercept = (shipId, x) => bus.emit('pds:intercept', { shipId, weaponId: 'wpn_flak_turret_s', pos: { x, z: 0 } });
  const flak = () => rt.voices.filter(v => v.recipeId === 'sfx_wpn_flak');
  intercept(2, 250);
  assert.equal(flak().length, 0);
  intercept(2, 70);
  assert.equal(flak().length, 1);
  assert.equal(countClassVoices(rt.voices, 'fire'), VOICE_CAPS.fire);
  assert.ok(audio.play('sfx_ui_alert', { warning: true }));
});

test('two wells trade focus as the nearer changes, opposite kinds stay clear, and receding balls fall silent', () => {
  const { state, rt } = boot();
  const source = (id, x, kind) => ({ id, kind, center: { x, z: 0 }, strength: 1e6 });
  const well = source('a', 30, 'well');
  state.fields = { active: [well, source('b', 50, 'well'), source('c', -60, 'repulsor')] };
  state.gyreSnare = { phase: 'off', launchedId: 7, ballPos: { x: 100, z: 0 }, ballVx: -80, ballMass: 450 };
  audio._syncFieldAudio();
  const { fieldLoop_a: a, fieldLoop_b: b, fieldLoop_c: c, fieldLoop_gyreBall: ball } = rt.loops;
  assert.ok(a._fieldEnvelope > b._fieldEnvelope);
  assert.equal(c._fieldEnvelope, a._fieldEnvelope);
  const firstPitch = ball._fieldPitch;
  well.center.x += 70;
  state.gyreSnare.ballPos.x = 25;
  audio._syncFieldAudio();
  assert.ok(b._fieldEnvelope > a._fieldEnvelope);
  assert.ok(ball._fieldPitch > firstPitch);
  state.gyreSnare.ballVx = 80;
  audio._syncFieldAudio();
  assert.equal(rt.loops.fieldLoop_gyreBall, undefined);
});

test('one phrase per Swarm hand, quiet lesson tick, plate, stamp, horn and ledger on the live bus', () => {
  const { bus, rt } = boot();
  const play = (event, payload, recipe) => {
    const from = rt.voices.length;
    bus.emit(event, payload);
    assert.deepEqual(rt.voices.slice(from).map(v => v.recipeId), [recipe]);
  };
  play('run:pilotOffered', {cards: ['wide', 'long_reel']}, 'sfx_hand_deal');
  play('run:pilotOffered', {cards: ['wide', 'legendary_domino']}, 'sfx_rare_card');
  play('swarm:teachRetired', {verb: 'line'}, 'sfx_card_retire');
  play('audio:cue', {id: 'swarm.slamThud'}, 'sfx_swarm_slam_thud');
  play('audio:cue', {id: 'sfx_feat_stamp'}, 'sfx_feat_stamp');
  play('mission:accepted', {id: 'tow'}, 'sfx_mission_accept');
});

test('screen and run events conduct one band, with a fixed hero hold and release', () => {
  const { bus, state, rt, ctx } = boot('high');
  const { band } = rt;
  const scene = () => { band.tick(); return band.facts.mode; };
  const top = id => {
    state.ui.screenStack = id ? [id] : [];
    bus.emit('ui:screenTop', { id });
  };
  top('mainMenu');
  assert.equal(scene(), 'title');
  assert.match(band.place, /^helios_core:/, 'the Foundry is the game\'s tune');
  top('crucible');
  assert.equal(scene(), 'door');
  top(null);
  bus.emit('run:started', { kind: 'survival', ruleset: 'swarm' });
  bus.emit('swarm:roundSlam', { wave: 2 });
  assert.equal(scene(), 'round');
  assert.equal(band.target.bass, 0, 'an empty Rope is the clock and the room');
  bus.emit('haul:grew', { count: 1 });
  scene();
  assert.deepEqual([band.target.bass, band.target.drums], [1, 0], 'the first wreck is the bass');
  bus.emit('haul:grew', { count: 6 });
  scene();
  assert.ok(band.target.drums && band.target.harmony && band.target.weight > 0.5);
  bus.emit('haul:shed', { count: 4 });
  scene();
  assert.deepEqual([band.target.harmony, band.target.bassHeft], [0, 2], 'a knock that takes four off takes their players too');
  bus.emit('haul:grew', { count: 6 });
  const clear = { wave: 2, remaining: 3, total: 24 };
  bus.emit('run:waveProgress', clear);
  scene();
  assert.ok(band.target.wind > 0.5, 'the last few wind the works up');
  bus.emit('haul:burst', { count: 6, struck: 4 });
  assert.ok(band.stopping, 'the whole band stops for it');
  scene();
  assert.equal(band.facts.haul, 0);
  bus.emit('swarm:bossIntro', { name: 'THE ANVIL', wave: 5 });
  assert.equal(scene(), 'boss');
  bus.emit('swarm:bossDown', { name: 'THE ANVIL', wave: 5 });
  assert.equal(scene(), 'round');
  const at = ctx.currentTime;
  const gain = 10 ** (-9 / 20);
  assert.ok(Math.abs(audio._stepMusicDuck(at + 0.59, 590) - gain) < 1e-6);
  assert.ok(Math.abs(audio._stepMusicDuck(at + 1, 1000) - (1 + gain) / 2) < 1e-6);
  assert.equal(audio._stepMusicDuck(at + 1.41, 1410), 1);
  bus.emit('run:ended', { outcome: 'defeat' });
  top('crucibleResults');
  bus.emit('sim:pause');
  assert.equal(audio._refreshMineIntent().musicSilenced, false);
  assert.equal(scene(), 'over');
  top('settings');
  assert.equal(audio._refreshMineIntent().musicSilenced, true);
  assert.equal(scene(), 'silent');
  top(null);
  bus.emit('sim:resume');
  bus.emit('run:started', { kind: 'survival', ruleset: 'swarm' });
  audio._refreshMineIntent();
  assert.equal(scene(), 'round');
  bus.emit('run:transitioned', { phase: 'victory' });
  top('crucibleResults');
  assert.equal(scene(), 'encore', 'round thirty is won by a change of phase, and the song is finished');
  bus.emit('audio:cue', { id: 'swarm.clearResolve' });
  assert.equal(scene(), 'encore', 'a late sign-off does not cut it short');
  top('mainMenu');
  assert.equal(scene(), 'title');
});

test('a suspicious ship fades on repeat, but a hostile lock reaches the pilot without panning', () => {
  const { bus, rt } = boot();
  const source = { entityId: 5, from: 'unaware', to: 'suspicious', x: 160, z: 0, simTime: 0 };
  bus.emit('ai:senseTransition', source);
  bus.emit('ai:senseTransition', source);
  bus.emit('ai:senseTransition', { ...source, simTime: 1.5 });
  const checks = rt.voices.filter(v => v.recipeId === 'sfx_sense_suspicious');
  assert.equal(checks.length, 2);
  assert.ok(checks[0]._panner && checks[1].callGain < checks[0].callGain);
  bus.emit('ai:senseTransition', { ...source, x: 8000, simTime: 1.6, to: 'engaged' });
  const alert = rt.voices.find(v => v.recipeId === 'sfx_sense_alert');
  assert.ok(alert?.warning && !alert._panner);
});

test('a living champion changes voice once per act, a warning or death always takes precedence', () => {
  const { bus, state, rt } = boot();
  const boss = { id: 99, alive: true, hull: 90, pos: { x: 0, z: -100 } };
  state.entities.set(boss.id, boss);
  const fight = { bossId: boss.id, mode: 'swarm', actIndex: 0, encounterId: 'e' };
  state.capitalBossEncounters = { fights: { k: fight } };
  const call = () => bus.emit('capitalBoss:actChanged', { fightId: 'k', encounterId: 'e', index: fight.actIndex });
  const calls = () => rt.voices.filter(v => v.recipeId === 'sfx_champion_arrive');
  call();
  assert.equal(calls().length, 0);
  fight.actIndex = 1;
  call(); const voice = calls()[0];
  call();
  assert.ok(voice && voice === calls()[0]);
  assert.equal(calls().length, 1);
  fight.actIndex++;
  rt._priorityBus.applyCue({ importance: 1, playerRelevance: 1 }, audio._wallClockMs());
  call();
  assert.equal(calls()[0], voice);
  rt._priorityBus.clear();
  boss.alive = false;
  fight.actIndex++;
  call();
  assert.equal(calls()[0], voice);
  bus.emit('swarm:bossDown', { name: 'THE ANVIL', wave: 5 });
  assert.equal(calls().length, 0);
});

test('the boss fall finishes before the round is played out, and trading deaths cancels the tune', () => {
  for (const outcome of ['survive', 'trade', 'dieFirst']) {
    const { bus, ctx, rt } = boot('high');
    bus.emit('run:started', {kind: 'survival', ruleset: 'swarm'});
    let won = 0;
    const { sting } = rt.band;
    rt.band.sting = (name, ...rest) => { won += Number(name === 'won'); return sting(name, ...rest); };
    bus.emit('swarm:bossIntro', { name: 'THE ANVIL', wave: 5 });
    if (outcome === 'dieFirst') bus.emit('player:death', {});
    bus.emit('swarm:bossDown', { name: 'THE ANVIL', wave: 5 });
    bus.emit('audio:cue', {id: 'swarm.clearResolve'});
    const has = recipe => rt.voices.some(v => v.recipeId === recipe);
    assert.equal(has('sfx_boss_down'), outcome !== 'dieFirst');
    assert.equal(won, 0);
    if (outcome === 'trade') bus.emit('player:death', {});
    if (outcome !== 'survive') {
      assert.ok(has('sfx_death_sting') && !has('sfx_boss_down'));
    }
    ctx.currentTime = Math.max(1, rt._bossClearAt + 0.01);
    audio._frame();
    assert.equal(won, outcome === 'survive' ? 1 : 0);
  }
});

test('only the pilot gets one warning per active burn or goo even muted, and expiry releases it', () => {
  const { bus, rt, state } = boot();
  state.settings.accessibility.captions = true;
  const warnings = [];
  bus.on('presentation:caption', p => { if (p.assertive) warnings.push(p.text); });
  state.settings.audio.muted = true;
  const fire = { statusId: 'status_burning', targetId: state.playerId, expiresTick: 120 };
  bus.emit('combat:statusApplied', { ...fire, targetId: 9 });
  bus.emit('combat:statusApplied', fire);
  bus.emit('combat:statusApplied', { ...fire, stacks: 2, expiresTick: 160 });
  bus.emit('combat:statusApplied', { ...fire, statusId: 'status_goo' });
  assert.deepEqual(warnings, ['Your hull is burning.', 'Goo on your hull.']);
  state.settings.audio.muted = false;
  state.combat = { entities: { [state.playerId]: { statuses: { status_burning: fire } } } };
  audio._syncBombAudio();
  const loop = rt.loops['bombStatus_status_burning_' + state.playerId];
  assert.ok(loop);
  assert.equal(warnings.length, 2);
  bus.emit('combat:statusExpired', fire);
  assert.ok(loop._stopped);
  bus.emit('combat:statusApplied', fire);
  assert.equal(warnings.length, 3);
});

test('material reactions use the unlocked combat mixer, respect mute and share the voice limit', () => {
  const state = makeState();
  const bus = createBus();
  const cue = { id: 'sfx_emergent_slug', gain: 0.8, pan: 0.5 };
  audio.destroy();
  audio.init({ state, bus, helpers: {} });
  try {
    bus.emit('emergent:audio', cue);
    assert.equal(audio.rt.voices.length, 0);
    const ctx = audio._ensureContext();
    audio.rt._bakeDisabled = true;
    bus.emit('emergent:audio', cue);
    assert.equal(audio.rt.voices.filter(v => v.recipeId === cue.id).length, 1);
    state.settings.audio.muted = true;
    ctx.currentTime += 0.02;
    bus.emit('emergent:audio', cue);
    assert.equal(audio.rt.voices.filter(v => v.recipeId === cue.id).length, 1);
    state.settings.audio.muted = false;
    for (let i = 0; i < 64; i++) bus.emit('emergent:audio', cue);
    assert.ok(audio.rt.voices.length <= oneShotWorldLimit(VOICE_POOLS.medium));
  } finally {
    audio.destroy();
  }
});

test('the screen note belongs to a single guard life and breaks once, even with a second post held', () => {
  const { state, bus, rt } = boot('low');
  const cue = (entityId, phase, sourceGeneration = 1) => bus.emit('ai:doctrinePhase', {
    entityId, sourceGeneration, targetId: state.playerId, phase, tick: state.tick,
    doctrineId: 'escort_screen', screenPost: { x: 50, z: 0, nx: 0, nz: 1 },
  });
  cue(7, 'screen_hold');
  cue(8, 'screen_hold');
  cue(7, 'screen_broken', 2);
  assert.equal(rt.loopVoices.filter(v => v.recipeId === 'sfx_field_loop_well').length, 2);
  cue(7, 'screen_broken');
  cue(7, 'screen_broken');
  assert.equal(rt.loopVoices.filter(v => v.recipeId === 'sfx_field_loop_well').length, 1);
  assert.equal(rt.voices.filter(v => v.recipeId === 'sfx_field_deploy_well').length, 1);
  cue(8, 'screen_release');
  assert.equal(rt._screenNotes.size, 0);
  assert.ok(!Object.keys(rt.loops).some(key => key.startsWith('sustained_choir:')));
});
