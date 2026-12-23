import assert from 'node:assert/strict';
import test, { after } from 'node:test';

class MockAudioParam {
  constructor(v = 1) {
    this.value = v;
    this.scheduled = v;
    this.calls = [];
  }
  setValueAtTime(value, time) {
    this.value = value;
    this.scheduled = value;
    return this;
  }
  linearRampToValueAtTime(value, time) {
    this.value = value;
    this.scheduled = value;
    this.calls.push({ type: 'linearRampToValueAtTime', value, time });
    return this;
  }
  exponentialRampToValueAtTime(value, time) {
    this.value = value;
    this.scheduled = value;
    this.calls.push({ type: 'exponentialRampToValueAtTime', value, time });
    return this;
  }
  setTargetAtTime(value, time, timeConstant) {
    this.value = value;
    this.scheduled = value;
    this.calls.push({ type: 'setTargetAtTime', value, time, timeConstant });
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}

class MockGainNode {
  constructor(g = 1) { this.gain = new MockAudioParam(g); }
  connect() {}
  disconnect() {}
}
class MockOscillatorNode {
  constructor() {
    this.frequency = new MockAudioParam(440);
    this.detune = new MockAudioParam(0);
    this.type = 'sine';
  }
  connect() {}
  disconnect() {}
  start() {}
  stop() {}
}
class MockBiquadFilterNode {
  constructor() {
    this.frequency = new MockAudioParam(1000);
    this.Q = new MockAudioParam(1);
    this.type = 'lowpass';
  }
  connect() {}
  disconnect() {}
}
class MockBufferSource {
  constructor() {
    this.buffer = null;
    this.loop = false;
    this.playbackRate = new MockAudioParam(1);
    this.detune = new MockAudioParam(0);
  }
  connect() {}
  disconnect() {}
  start() {}
  stop() {}
}

class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this.state = 'running';
    this.sampleRate = 44100;
    this.destination = { connect() {}, disconnect() {} };
  }
  createGain() { return new MockGainNode(); }
  createOscillator() { return new MockOscillatorNode(); }
  createBiquadFilter() { return new MockBiquadFilterNode(); }
  createBufferSource() { return new MockBufferSource(); }
  createStereoPanner() { return { pan: new MockAudioParam(0), connect() {}, disconnect() {} }; }
  createDynamicsCompressor() {
    return {
      threshold: new MockAudioParam(-6),
      knee: new MockAudioParam(6),
      ratio: new MockAudioParam(12),
      attack: new MockAudioParam(0.003),
      release: new MockAudioParam(0.25),
      connect() {},
      disconnect() {},
    };
  }
  createWaveShaper() { return { curve: null, oversample: 'none', connect() {}, disconnect() {} }; }
  createDelay(max = 1) { return { delayTime: new MockAudioParam(Math.min(0.1, max)), connect() {}, disconnect() {} }; }
  createChannelMerger() { return { connect() {}, disconnect() {} }; }
  createChannelSplitter() { return { connect() {}, disconnect() {} }; }
  createConvolver() { return { buffer: null, normalize: true, connect() {}, disconnect() {} }; }
  createPanner() { return { connect() {}, disconnect() {} }; }
  createBuffer(channels, length, sampleRate) {
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData() { return new Float32Array(length); },
    };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}

let FAKE_NOW_MS = 0;
globalThis.performance = { now: () => FAKE_NOW_MS };
globalThis.window = {
  addEventListener() {},
  removeEventListener() {},
  AudioContext: MockAudioContext,
  webkitAudioContext: MockAudioContext,
};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

const {
  audio,
  applyBulletTimeAudioTreatment,
  BULLET_TIME_AUDIO,
  resolvePlayerDamageAudioSignature,
} = await import('../src/audio/audioSystem.js');
const { createBus } = await import('../src/core/eventBus.js');

after(() => { try { audio.destroy(); } catch (_) {} });

function boot({ preset = 'medium', playerPos = { x: 0, z: 0 }, playerRot = 0 } = {}) {
  try { audio.destroy(); } catch (_) {}
  FAKE_NOW_MS = 1000;
  const player = {
    id: 1,
    pos: { x: playerPos.x, z: playerPos.z },
    vel: { x: 0, z: 0 },
    rot: playerRot,
    hull: 100,
    hullMax: 100,
    shield: 100,
    shieldMax: 100,
    alive: true,
    isPlayer: true,
    type: 'ship',
    team: 0,
    flags: {},
  };
  const state = {
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    player: {
      credits: 0,
      fuel: 100,
      cruise: { phase: 'idle' },
      cargo: { items: {} },
      tether: { active: false, targetId: null, strain: 0, load: 0, phase: 'slack' },
    },
    input: { moveX: 0, moveZ: 0, brake: false, fire: false, actions: {} },
    settings: {
      audio: {
        muted: false,
        master: 0.55,
        sfx: 0.7,
        music: 0.32,
        engine: 0.7,
        ambient: 0.7,
        combat: 0.7,
        ui: 0.7,
        comms: 0.7,
        voice: 1,
      },
      video: { motionReduce: true, qualityPreset: preset },
      accessibility: { audioCues: true, captions: false },
    },
    world: { currentSectorId: 'sector_helios_prime', sectors: {}, activeSector: { stations: [] } },
    ui: { docked: false, screenStack: [] },
    mode: 'flight',
    tick: 1,
    simTime: 1,
    entityIndex: { gates: [], stations: [] },
  };
  const bus = createBus();
  audio.init({ state, bus, helpers: {} });
  const ctx = audio._ensureContext();
  assert.ok(ctx, 'mock AudioContext must come up');
  audio.rt._bakeDisabled = true;
  return { state, bus, ctx, rt: audio.rt, player };
}

function addEntity(state, entity) {
  state.entities.set(entity.id, entity);
  state.entityList.push(entity);
  return entity;
}

function spyOnPlay() {
  const original = audio.play;
  const bound = original.bind(audio);
  const calls = [];
  audio.play = (recipeId, opts) => {
    const voice = bound(recipeId, opts);
    calls.push({ recipeId, opts: opts || {}, voice });
    return voice;
  };
  return {
    calls,
    restore() { audio.play = original; },
  };
}

function applySettingsFrames(h, n) {
  for (let i = 0; i < n; i++) {
    h.ctx.currentTime += 1 / 60;
    FAKE_NOW_MS += 1000 / 60;
    audio._applySettings();
  }
}

function playerDamagePayload(attackerId) {
  return {
    targetId: 1,
    attackerId,
    isPlayer: true,
    dominantLayer: 'hull',
    shieldDamage: 0,
    armorDamage: 0,
    hullDamage: 18,
    shieldHit: false,
    armorHit: false,
    hullHit: true,
    brokeShield: false,
    shieldAbsorbed: false,
    pos: { x: 0, z: 0 },
    before: { shield: 0, armor: 0, hull: 100 },
    after: { shield: 0, armor: 0, hull: 82, hullMax: 100 },
    weaponId: 'wpn_railgun_m',
  };
}

test('fix 1: camera-frame stereo pan puts screen-right (-X) in right ear and removes Foundry hand flips', async () => {
  const { state, rt, ctx } = boot({ playerPos: { x: 0, z: 0 } });

  const vRight = audio.play('sfx_wpn_autocannon', { position: { x: -120, z: 0 }, gain: 0.8 });
  assert.ok(vRight && vRight._panner && vRight._panner.pan.value > 0.5,
    'screen-right (-X) must pan positive');
  const vLeft = audio.play('sfx_wpn_autocannon', { position: { x: 120, z: 0 }, gain: 0.8 });
  assert.ok(vLeft && vLeft._panner && vLeft._panner.pan.value < -0.5,
    'screen-left (+X) must pan negative');

  const entity = addEntity(state, {
    id: 9,
    alive: true,
    pos: { x: -120, z: 0 },
    vel: { x: 0, z: 0 },
    activity: { pinnedExact: true },
  });
  const loop = audio._startLoopVoice('sfx_mining_beam', entity.pos, 0.6, {
    entity,
    trackId: 9,
    follow: true,
    busName: 'combat',
  });
  assert.ok(loop, 'tracked loop starts');
  rt.loops.panTest = loop;
  assert.ok(loop._panner && loop._panner.pan.value > 0.5,
    'screen-right loop start must pan positive');
  entity.pos.x = 140;
  ctx.currentTime += 0.05;
  audio._updateLoopPositions(ctx.currentTime);
  assert.ok(loop._panner && loop._panner.pan.scheduled < -0.5,
    'loop updater pans screen-left negative');

  state.entityIndex.gates.push({
    id: 10,
    type: 'station',
    alive: true,
    pos: { x: -150, z: 0 },
    data: { isGate: true, isWormhole: false, factionId: 'faction_scn' },
  });
  audio._updateGateThroat();
  assert.ok(rt.loops.gateThroat && rt.loops.gateThroat._panner
    && rt.loops.gateThroat._panner.pan.scheduled > 0.5,
    'screen-right gate pans positive');

  addEntity(state, { id: 11, pos: { x: -400, z: 0 } });
  let spy = spyOnPlay();
  try {
    audio._onBarkVoice({ factionId: 'faction_dmc', situation: 'taunt', text: 'Move.', entityId: 11 });
    // A cold bark schedules after its bounded buffer wait; flush before reading the spy.
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
    const bark = spy.calls.find((call) => call.recipeId === 'sfx_bark_radio');
    assert.ok(bark && bark.opts.pan > 0.5, 'screen-right bark voice must pan positive');
  } finally {
    spy.restore();
  }

  spy = spyOnPlay();
  try {
    audio._onFoundryGate({ phase: 'lamp', x: -280, z: 0 });
    audio._onFoundryPress({ id: 'press_1', phase: 'warning', x: -280, z: 0 });
    const gate = spy.calls.find((call) => call.recipeId === 'sfx_foundry_gate_klaxon');
    const press = spy.calls.find((call) => call.recipeId === 'sfx_salvage_plate');
    assert.ok(gate && press, 'both Foundry cues must produce play calls');
    assert.ok(gate.opts.pan == null && press.opts.pan == null,
      'Foundry cues must not pass explicit hand-flipped opts.pan');
    assert.ok(gate.voice && gate.voice._panner && gate.voice._panner.pan.value > 0.99
      && press.voice && press.voice._panner && press.voice._panner.pan.value > 0.99,
      'Foundry cues must use camera-frame positional panning');
  } finally {
    spy.restore();
  }
});

test('fix 2: player-hit cues play at player position, pan from hit vector, and are never distance-culled', () => {
  const { state, bus, rt } = boot({ playerPos: { x: 0, z: 0 }, playerRot: 0 });
  addEntity(state, {
    id: 2,
    alive: true,
    type: 'ship',
    team: 1,
    pos: { x: 0, z: 900 },
    vel: { x: 0, z: 0 },
  });
  addEntity(state, {
    id: 3,
    alive: true,
    type: 'ship',
    team: 1,
    pos: { x: 0, z: -900 },
    vel: { x: 0, z: 0 },
  });

  const firstPayload = playerDamagePayload(2);
  bus.emit('combat:damage', firstPayload);
  assert.equal(rt.voices.length, 1,
    'player hit from 900 wu (> D_FAR) must not be distance-culled');
  assert.equal(rt.voices[0].dist, 0, 'must play at player position');
  assert.ok(rt.voices[0]._panner && rt.voices[0]._panner.pan.value > 0.8,
    'must pan toward starboard hit vector');
  assert.deepEqual(resolvePlayerDamageAudioSignature(firstPayload, state).position, { x: 0, z: 0 });

  FAKE_NOW_MS += 100;
  bus.emit('combat:damage', playerDamagePayload(3));
  assert.equal(rt.voices.length, 2, 'a second distant player hit must play');
  assert.equal(rt.voices[1].dist, 0, 'second hit must play at player position');
  assert.ok(rt.voices[1]._panner && rt.voices[1]._panner.pan.value < -0.8,
    'must pan toward port hit vector');

  const direct = audio.play('sfx.playerDamage', { position: { x: -900, z: 0 }, gain: 0.8, critical: true });
  assert.ok(direct, 'direct player-damage cue must not be distance-culled');
  assert.equal(direct.dist, 0, 'direct player-damage cue must play at player position');
  assert.ok(direct._panner && direct._panner.pan.value > 0.8,
    'direct player-damage cue must pan toward the hit vector');
});

test('fix 3: music duck holds its full window across _applySettings and slow-time transitions, and clears on session reset', () => {
  const h = boot();
  const { rt } = h;

  applySettingsFrames(h, 60);
  const full = rt.musicBus.gain.scheduled;
  assert.ok(full > 0, 'music bus must have a full-level target');

  audio._duckMusic(1.0, { source: 'mission' });
  applySettingsFrames(h, 20);
  assert.ok(rt.musicBus.gain.scheduled <= full * 0.55,
    'duck holds across _applySettings frames');

  applyBulletTimeAudioTreatment(rt, true, false);
  assert.ok(rt.musicBus.gain.scheduled <= full * BULLET_TIME_AUDIO.musicMult * 0.55,
    'slow-time enter must preserve active music duck, not stomp it');

  applySettingsFrames(h, 10);
  applyBulletTimeAudioTreatment(rt, false, false);
  assert.ok(rt.musicBus.gain.scheduled <= full * 0.55,
    'slow-time exit must not release duck early');

  applySettingsFrames(h, 90);
  assert.ok(Math.abs(rt.musicBus.gain.scheduled - full) < 1e-9,
    'recovers cleanly after window');

  audio._duckMusic(2.0, { source: 'death' });
  applySettingsFrames(h, 5);
  assert.ok(rt.musicBus.gain.scheduled <= full * 0.55,
    'death duck is active before session reset');
  h.bus.emit('game:newGame', {});
  applySettingsFrames(h, 5);
  assert.equal(rt._musicDuckReqs.length, 0, 'session reset clears stale duck requests');
  assert.ok(Math.abs(rt.musicBus.gain.scheduled - full) < 1e-9,
    'session reset clears stale duck');
});

test('FX-25: on the real graph a mission ducks the music once, and dock plus pause leave full music and one bed', () => {
  const h = boot();
  const { rt, bus } = h;
  bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
  assert.equal(rt.bandBed.activeGraph && rt.bandBed.activeGraph.profileKey, 'bed_helios');
  applySettingsFrames(h, 60);
  const full = rt.musicBus.gain.scheduled;

  bus.emit('mission:completed', {});
  assert.deepEqual(rt._musicDuckReqs.map((req) => req.source), ['mission'], 'one cause files one duck');
  applySettingsFrames(h, 10);
  const ducked = rt.musicBus.gain.scheduled / full;
  assert.ok(ducked > 0.45 && ducked < 0.55, `one duck deep, not two: ${ducked}`);

  bus.emit('dock:docked', { stationId: 'station_test' });
  bus.emit('sim:pause', {});
  bus.emit('ui:screenTop', {});
  assert.equal(rt._musicDuckReqs.length, 0, 'the duck does not wait behind the dock screen');
  assert.equal(rt.bandBed.activeGraph, null);
  bus.emit('dock:undocked', {});
  bus.emit('sim:resume', {});
  applySettingsFrames(h, 60);
  assert.ok(Math.abs(rt.musicBus.gain.scheduled - full) < 1e-9, 'music is back at full level');
  assert.equal(rt.bandBed.activeGraph && rt.bandBed.activeGraph.profileKey, 'bed_helios');
  assert.equal(rt.loops.stationHum, undefined);
});

test('fix 4: loop eviction picks by current listener distance and player-owned squelch drops to 60 ms', () => {
  const { state, bus, rt, player } = boot({ preset: 'medium', playerPos: { x: 0, z: 0 } });

  const nearAtStart = audio._startLoopVoice('sfx_mining_beam', { x: 50, z: 0 }, 0.6);
  const farAtStart = audio._startLoopVoice('sfx_mining_beam', { x: 450, z: 0 }, 0.6);
  assert.ok(nearAtStart && farAtStart, 'both initial loops start');
  for (let i = 0; i < 8; i++) {
    assert.ok(audio._startLoopVoice('sfx_mining_beam', { x: 100, z: 0 }, 0.6), `filler loop ${i} starts`);
  }
  assert.equal(rt.loopVoices.length, 10, 'medium preset loop cap is full');

  player.pos.x = 450;
  const newcomer = audio._startLoopVoice('sfx_mining_beam', { x: 450, z: 0 }, 0.6);
  assert.ok(newcomer, 'newcomer at the listener is admitted');
  assert.equal(rt.loopVoices.includes(farAtStart), true,
    'loop currently at listener survives');
  assert.equal(rt.loopVoices.includes(nearAtStart), false,
    'loop currently farthest from listener is evicted');

  const enemy = addEntity(state, {
    id: 2,
    alive: true,
    type: 'ship',
    team: 1,
    pos: { x: 40, z: 0 },
    vel: { x: 0, z: 0 },
  });

  FAKE_NOW_MS = 2000;
  audio._applyPriorityCue({ id: 'combat.player.kill', importance: 0.9, playerRelevance: 1 });

  FAKE_NOW_MS = 2030;
  assert.equal(audio.play('sfx_wpn_autocannon', { entity: player, gain: 0.8 }), null,
    'player-owned fire is still squelched inside 60 ms');
  assert.equal(audio.play('sfx_wpn_autocannon', { entity: enemy, gain: 0.8 }), null,
    'non-player fire is squelched inside 60 ms');

  FAKE_NOW_MS = 2065;
  assert.ok(audio.play('sfx_wpn_autocannon', { entity: player, gain: 0.8 }) != null,
    'player-owned fire is not swallowed past 60 ms');
  const before = rt.voices.length;
  bus.emit('combat:damage', {
    targetId: 2,
    attackerId: 1,
    isPlayer: false,
    dominantLayer: 'hull',
    shieldDamage: 0,
    armorDamage: 0,
    hullDamage: 12,
    shieldHit: false,
    armorHit: false,
    hullHit: true,
    brokeShield: false,
    shieldAbsorbed: false,
    pos: { x: 40, z: 0 },
    before: { shield: 0, armor: 0, hull: 100 },
    after: { shield: 0, armor: 0, hull: 88, hullMax: 100 },
    weaponId: 'wpn_railgun_m',
  });
  assert.equal(rt.voices.length, before + 1, 'player-caused hit voice is admitted past 60 ms');
  assert.equal(audio.play('sfx_wpn_autocannon', { entity: enemy, gain: 0.8 }), null,
    'non-player cue remains squelched until 250 ms');

  FAKE_NOW_MS = 2255;
  assert.ok(audio.play('sfx_wpn_autocannon', { entity: enemy, gain: 0.8 }) != null,
    'non-player cue is admitted after 250 ms');
});
