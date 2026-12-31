// AUDIO-AUDIT-1 — the voice budget wired into the real play() path, not just the pure helper.
//
// Boots the audio host against a headless Web Audio mock (the same shape the mine's voice test
// uses), fires more identical shots than a Swarm second ever will, and reads the live voice pool.
// This is the proof that the per-recipe cap and the ±4% detune are connected to production, not
// sitting in a module nothing calls.

import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { emitJuiceCue } from '../src/render/vfx/handlers/shipDeathHandlers.js';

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

const { audio } = await import('../src/audio/audioSystem.js');
const { createBus } = await import('../src/core/eventBus.js');
const { VOICE_CAPS } = await import('../src/audio/voiceBudget.js');
const { PITCH_SPREAD_CENTS } = await import('../src/audio/voiceBudget.js');

// The host owns schedulers and a frame loop; a headless test must stop them or node --test waits.
after(() => { try { audio.destroy(); } catch (_) { /* already down */ } });

function makeState() {
  const player = {
    id: 1, isPlayer: true, alive: true, type: 'ship', team: 'player',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    hull: 100, hullMax: 100, shield: 100, shieldMax: 100, flags: {},
  };
  return {
    playerId: 1, tick: 0, simTime: 0,
    entities: new Map([[1, player]]), entityList: [player],
    player: {
      credits: 0, fuel: 100, cruise: { phase: 'idle' }, cargo: { items: {} },
      tether: { active: false, targetId: null, strain: 0, load: 0, phase: 'slack' },
    },
    input: { moveX: 0, moveZ: 0, brake: false, fire: false, actions: {} },
    world: { currentSectorId: 'sector_helios_prime', sectors: {}, activeSector: { stations: [] } },
    settings: {
      audio: { muted: false, master: 0.55, sfx: 0.7, music: 0.32, engine: 0.7, ambient: 0.7, combat: 0.7, ui: 0.7, comms: 0.7, voice: 1 },
      video: { motionReduce: true },
      accessibility: { audioCues: true, captions: false },
    },
    ui: { docked: false, screenStack: [] },
  };
}

function boot() {
  try { audio.destroy(); } catch (_) {}
  const state = makeState();
  const bus = createBus();
  audio.init({ state, bus, helpers: {} });
  const ctx = audio._ensureContext();
  assert.ok(ctx, 'mock AudioContext must come up');
  audio.rt._bakeDisabled = true; // force the synth path so the detune is observable
  return { state, bus, ctx, rt: audio.rt };
}

test('ten identical shots settle on the fire class share; the player\'s own shot still wins a slot', () => {
  const h = boot();
  for (let i = 0; i < 10; i++) {
    h.ctx.currentTime += 1 / 60;
    audio.play('sfx_wpn_autocannon', { position: { x: 0, z: 0 }, gain: 0.85 });
  }
  const fire = () => h.rt.voices.filter((v) => v.recipeId === 'sfx_wpn_autocannon' && !v.loop);
  assert.equal(fire().length, VOICE_CAPS.fire, `ten shots must settle on ${VOICE_CAPS.fire} voices`);

  h.ctx.currentTime += 1 / 60;
  audio.play('sfx_wpn_autocannon', { position: { x: 0, z: 0 }, gain: 0.85, primary: true });
  assert.equal(fire().length, VOICE_CAPS.fire, 'a protected shot displaces one, never stacks past the cap');
  assert.equal(fire().filter((v) => v.primary).length, 1, 'the player\'s shot is the one that stays');
});

test('eight hull hits settle on the hit class share; UI cues are not capped by the combat rule', () => {
  const h = boot();
  for (let i = 0; i < 8; i++) {
    h.ctx.currentTime += 1 / 60;
    audio.play('sfx.hullHit', { position: { x: 10, z: 0 }, gain: 0.9 });
  }
  assert.equal(h.rt.voices.filter((v) => v.recipeId === 'sfx.hullHit').length, VOICE_CAPS.hit,
    `hull hits must cap at ${VOICE_CAPS.hit}`);

  for (let i = 0; i < 8; i++) {
    h.ctx.currentTime += 1 / 60;
    assert.ok(audio.play('sfx_ui_click', { gain: 0.8 }), `click ${i} answers`);
  }
  assert.ok(h.rt.voices.filter((v) => v.recipeId === 'sfx_ui_click').length > VOICE_CAPS.hit,
    'UI clicks answer every press; the combat cap must not thin the menu');
});

test('the played one-shot carries a real ±4% detune, not a fixed waveform', () => {
  const h = boot();
  for (let i = 0; i < 4; i++) {
    h.ctx.currentTime += 1 / 60;
    audio.play('sfx.hullHit', { position: { x: 10, z: 0 }, gain: 0.9 });
  }
  const detunes = h.ctx.oscillators.map((osc) => osc.detune.value);
  assert.ok(detunes.length > 0, 'the synth path must have minted oscillators');
  assert.ok(detunes.some((cents) => Math.abs(cents) > 0.5), 'repeated hits must not all be the same pitch');
  for (const cents of detunes) {
    assert.ok(Math.abs(cents) <= PITCH_SPREAD_CENTS + 0.001,
      `detune ${cents} must stay inside ±${PITCH_SPREAD_CENTS.toFixed(1)} cents`);
  }
});

test('the incoming-mass tell plays a warning, once per window', () => {
  const h = boot();
  const heard = () => h.rt.voices.filter((v) => v.recipeId === 'sfx_ui_alert' && !v.loop);
  // The real payload tacticalAI.emitIncomingMassCue sends: no targetId, kind engine_flare,
  // phase incoming_mass, 24 ticks. It used to reach the ear as nothing at all.
  const tell = { entityId: 9, kind: 'engine_flare', phase: 'incoming_mass', durationTicks: 24, tick: 1 };
  const pictures = [], cues = [];
  h.bus.on('presentation:vfxCue', p => pictures.push(p.id));
  h.bus.on('audio:cue', p => cues.push(p.id));
  h.bus.emit('ai:telegraph', tell);
  emitJuiceCue({ bus: h.bus, _posFrom: () => null, _isReduced: () => false }, 'ai.telegraph', tell);
  assert.deepEqual(pictures, ['ai.telegraph']);
  assert.ok(!cues.includes('ai.telegraph'), 'the picture does not ask for a second, nameless warning');
  assert.equal(heard().length, 1, 'an inbound body must speak');
  h.bus.emit('ai:telegraph', { entityId: 9, kind: 'engine_flare', phase: 'incoming_mass', durationTicks: 24, tick: 1 });
  assert.equal(heard().length, 1, 'a second receipt inside the 0.8 s window must not stack');
  h.state.simTime += 0.9;
  h.state.tick += 54;
  h.bus.emit('ai:telegraph', { entityId: 9, kind: 'engine_flare', phase: 'incoming_mass', durationTicks: 24, tick: 55 });
  assert.equal(heard().length, 2, 'the next window warns again');
});

test('a picture whose sound is owned elsewhere never asks for a sound that does not exist', () => {
  const pictures = [], cues = [];
  const bus = { emit: (name, p) => (name === 'audio:cue' ? cues : pictures).push(p.id) };
  const vfx = { bus, _posFrom: () => null, _isReduced: () => false };
  for (const id of ['ai.flee', 'cruise.charging', 'cruise.engaged', 'cruise.dropped', 'presentation.tether.break']) {
    emitJuiceCue(vfx, id, {});
  }
  assert.equal(pictures.length, 5, 'every one is still drawn');
  assert.deepEqual(cues, ['presentation.tether.break'], 'only the cue with a sound of its own is played');
});
