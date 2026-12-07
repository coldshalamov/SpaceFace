// CX-066 — Mass-aware sound verification suite (offline, headless, deterministic).
//
// Proves all four CX-066 pillars against the real audio modules:
// 1. Physics-driven impact audio: reduced-mass monotonic log pitch (-12 st / 1..100 t) across 6
//    scripted mass pairs, 4 material pairs (metal-metal, metal-rock, rock-rock, ice), impulse gain
//    scaling, and ±4% repeat pitch variance.
// 2. The Line audio: tension creak loop pitch/cadence/gain following tension, release twang gain
//    following release speed, and break snap distinct from release.
// 3. All 5 power signatures: distinct authored structure + real offline DSP PCM rendering and FFT
//    spectral centroids differing pairwise by >= 15%.
// 4. Voice pools: one-shots <= the preset one-shot pool, loops <= the loop pool, plus the
//    continuous beds, in a busy 30-Wasp
//    firefight with impacts, kills, ticking bombs, and all 5 powers active.

import assert from 'node:assert/strict';
import test, { after } from 'node:test';

class MockAudioParam {
  constructor(v = 1) { this.value = v; this.targets = []; }
  setValueAtTime(v) { this.value = v; return this; }
  linearRampToValueAtTime(v) { this.value = v; return this; }
  exponentialRampToValueAtTime(v) { this.value = v; return this; }
  setTargetAtTime(v, _now, tau) { this.value = v; this.targets.push({ value: v, tau }); return this; }
  cancelScheduledValues() { return this; }
}
class MockGainNode {
  constructor(g = 1) { this.gain = new MockAudioParam(g); }
  connect() {}
  disconnect() {}
}
class MockOscillatorNode {
  constructor(owner) {
    this.frequency = new MockAudioParam(440);
    this.detune = new MockAudioParam(0);
    this.type = 'sine';
    this.owner = owner;
  }
  connect() {}
  disconnect() {}
  start() { this.owner.oscillators.push(this); }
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
  constructor(owner) {
    this.buffer = null;
    this.loop = false;
    this.playbackRate = new MockAudioParam(1);
    this.detune = new MockAudioParam(0);
    this.owner = owner;
  }
  connect() {}
  disconnect() {}
  start() { this.owner.bufferSources.push(this); }
  stop() {}
}
class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this.state = 'running';
    this.sampleRate = 44100;
    this.oscillators = [];
    this.bufferSources = [];
  }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      length,
      sampleRate,
      numberOfChannels: channels,
      duration: length / sampleRate,
      getChannelData(c = 0) { return data[c]; },
    };
  }
  createGain() { return new MockGainNode(); }
  createOscillator() { return new MockOscillatorNode(this); }
  createBiquadFilter() { return new MockBiquadFilterNode(); }
  createBufferSource() { return new MockBufferSource(this); }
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

const { createBus } = await import('../src/core/eventBus.js');
const { RECIPES } = await import('../src/data/audioRecipes.js');
const {
  audio,
  AUDIO_RECIPE_BY_ID,
  COLLISION_CUE,
  resolveCollisionCue,
} = await import('../src/audio/audioSystem.js');
const {
  PITCH_SPREAD_CENTS,
  VOICE_CAPS,
  VOICE_POOLS,
} = await import('../src/audio/voiceBudget.js');
const {
  BOMB_BLINK_CADENCE,
  IMPACT_MATERIAL_PAIRS,
  LINE_CREAK_LOOP,
  POWER_AUDIO_SIGNATURES,
  collisionReducedMass,
  reducedMassPitchRate,
  renderRecipePcmOffline,
  resolveBombBlinkStep,
  resolveImpactMaterialPair,
  resolveLineCreakLoop,
  resolveLineReleaseTwang,
  spectralCentroidHz,
} = await import('../src/audio/massAwareSound.js');
const { resolveMasslineInstrument } = await import('../src/audio/masslineInstrument.js');
const { syncBombBlinkTicks } = await import('../src/audio/bombAudio.js');

const RECIPE_MAP = Object.fromEntries(RECIPES.map((r) => [r.id, r]));

after(() => { try { audio.destroy(); } catch (_) {} });

function makeState() {
  const player = {
    id: 1,
    isPlayer: true,
    alive: true,
    type: 'ship',
    team: 'player',
    mass: 24,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    hull: 100,
    hullMax: 100,
    shield: 100,
    shieldMax: 100,
    flags: {},
  };
  return {
    playerId: 1,
    tick: 1,
    simTime: 0,
    mode: 'flight',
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
    world: { currentSectorId: 'sector_helios_prime', sectors: {}, activeSector: { stations: [] } },
    settings: {
      audio: { muted: false, master: 0.55, sfx: 0.7, music: 0.32, engine: 0.7, ambient: 0.7, combat: 0.7, ui: 0.7, comms: 0.7, voice: 1 },
      video: { motionReduce: false },
      accessibility: { audioCues: true, captions: false },
    },
    ui: { docked: false, screenStack: [] },
  };
}

function bootAudio() {
  try { audio.destroy(); } catch (_) {}
  const state = makeState();
  const bus = createBus();
  audio.init({ state, bus, helpers: {} });
  const ctx = audio._ensureContext();
  assert.ok(ctx, 'mock AudioContext must initialize');
  audio.rt._bakeDisabled = true;
  return { state, bus, ctx, rt: audio.rt };
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// 1. Physics-driven impact audio: reduced mass, material pairs, impulse & ±4% spread
// ---------------------------------------------------------------------------

test('CX-066: impact pitch decreases monotonically with reduced mass across 6 scripted mass pairs (-12 st from 1t to 100t)', () => {
  const scriptedPairs = [
    { label: 'can-on-can (1t vs 1t)', massA: 1, massB: 1 },
    { label: 'wasp-on-can (2t vs 2t)', massA: 2, massB: 2 },
    { label: 'scout-on-drone (6t vs 6t)', massA: 6, massB: 6 },
    { label: 'fighter-on-rock (15t vs 30t)', massA: 15, massB: 30 },
    { label: 'corvette-on-boulder (60t vs 60t)', massA: 60, massB: 60 },
    { label: 'freighter-on-hulk (200t vs 200t)', massA: 200, massB: 200 },
  ];

  const rows = scriptedPairs.map((pair) => {
    const cue = resolveCollisionCue({
      massA: pair.massA,
      massB: pair.massB,
      typeA: 'ship',
      typeB: 'ship',
      dp: 200,
      impulse: 200,
    });
    const expectedMu = (pair.massA * pair.massB) / (pair.massA + pair.massB);
    assert.ok(Math.abs(cue.reducedMass - expectedMu) < 1e-6, `${pair.label}: reducedMass matches mA*mB/(mA+mB)`);
    return { ...pair, mu: cue.reducedMass, rate: cue.rate };
  });

  console.log('[CX-066 reduced-mass impact pitch]');
  for (const r of rows) {
    console.log(`  ${r.label.padEnd(36)} mu=${r.mu.toFixed(2).padStart(6)}t  rate=${r.rate.toFixed(4)}`);
  }

  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].mu > rows[i - 1].mu, 'scripted pairs must increase in reduced mass');
    assert.ok(
      rows[i].rate < rows[i - 1].rate,
      `pitch must strictly decrease with reduced mass (${rows[i - 1].label} ${rows[i - 1].rate} -> ${rows[i].label} ${rows[i].rate})`,
    );
  }

  // Exact log-scale calibration: -12 semitones (-1 octave) from 1 tonne to 100 tonnes.
  const rate1t = reducedMassPitchRate(1);
  const rate100t = reducedMassPitchRate(100);
  const semitones = 12 * Math.log2(rate100t / rate1t);
  assert.ok(
    Math.abs(semitones - (-12)) < 0.05,
    `1t -> 100t reduced-mass pitch drop must be ~-12 semitones, got ${semitones.toFixed(3)} st`,
  );

  // Pair 2 (mu=1t) vs Pair 6 (mu=100t) inside resolveCollisionCue must match the -12 st law.
  const cueSemitones = 12 * Math.log2(rows[5].rate / rows[1].rate);
  assert.ok(
    Math.abs(cueSemitones - (-12)) < 0.05,
    `resolveCollisionCue 1t -> 100t drop must be ~-12 semitones, got ${cueSemitones.toFixed(3)} st`,
  );

  // Asymmetric limit: 1t hitting an immovable (Infinity) wall has reduced mass 1t.
  assert.equal(collisionReducedMass(1, Infinity), 1);
  assert.equal(collisionReducedMass(Infinity, 40), 40);
});

test('CX-066: collision events pick sample/synth families for metal-metal, metal-rock, rock-rock, and ice', () => {
  const cases = [
    {
      expectedPair: 'metal-metal',
      input: { massA: 16, typeA: 'ship', massB: 16, typeB: 'ship', dp: 300 },
    },
    {
      expectedPair: 'metal-rock',
      input: { massA: 16, typeA: 'ship', massB: 80, typeB: 'asteroid', dp: 300 },
    },
    {
      expectedPair: 'rock-rock',
      input: { massA: 40, typeA: 'asteroid', massB: 60, typeB: 'asteroid', dp: 300 },
    },
    {
      expectedPair: 'ice',
      input: { massA: 16, typeA: 'ship', massB: 40, typeB: 'asteroid', substanceB: 'ice', dp: 300 },
    },
  ];

  const resolvedPairs = [];
  for (const row of cases) {
    const cue = resolveCollisionCue(row.input);
    assert.equal(cue.materialPair, row.expectedPair, `expected pair ${row.expectedPair}`);
    assert.equal(cue.sampleFamily, row.expectedPair, `sampleFamily matches ${row.expectedPair}`);
    assert.ok(AUDIO_RECIPE_BY_ID[cue.recipeId], `${row.expectedPair}: recipe ${cue.recipeId} must exist`);
    resolvedPairs.push(cue);
  }
  assert.deepEqual(resolvedPairs.map((c) => c.materialPair), [...IMPACT_MATERIAL_PAIRS]);
  assert.equal(resolvedPairs[0].ladderId, 'ladder_hull_light');
  assert.equal(resolvedPairs[1].ladderId, 'ladder_rock_light');
  assert.equal(resolvedPairs[2].recipeId, 'sfx_impact_rock_rock');
  assert.equal(resolvedPairs[3].recipeId, 'sfx_impact_ice');

  // Ice vs rock-rock spectral character: ice must ring markedly brighter than stone.
  const rockPcm = renderRecipePcmOffline('sfx_impact_rock_rock', RECIPE_MAP);
  const icePcm = renderRecipePcmOffline('sfx_impact_ice', RECIPE_MAP);
  const rockHz = spectralCentroidHz(rockPcm.pcm, rockPcm.sampleRate);
  const iceHz = spectralCentroidHz(icePcm.pcm, icePcm.sampleRate);
  assert.ok(iceHz > rockHz * 1.5, `ice (${iceHz.toFixed(0)} Hz) must be substantially brighter than rock-rock (${rockHz.toFixed(0)} Hz)`);

  // Verify _onCollision reads masses & materials directly from collision event payload too.
  const played = [];
  const host = Object.create(audio);
  host.play = (recipeId, opts) => { played.push({ recipeId, opts }); return { id: played.length }; };
  host._applyWeightDuck = () => {};
  host.state = { tick: 10, entities: new Map() };
  host._onCollision({
    tick: 10, aId: 101, bId: 102,
    massA: 10, massB: 90, typeA: 'ship', typeB: 'asteroid', substanceB: 'ice',
    dp: 600, impulse: 600, pos: { x: 10, z: 0 },
  });
  assert.equal(played.length, 1);
  assert.equal(played[0].recipeId, 'sfx_impact_ice');
  assert.equal(played[0].opts.forcePitchSpread, true);
  assert.ok(Math.abs(played[0].opts.rate - resolveCollisionCue({
    massA: 10, massB: 90, typeA: 'ship', typeB: 'asteroid', substanceB: 'ice', dp: 600,
  }).rate) < 1e-6);

  assert.equal(resolveImpactMaterialPair({ type: 'asteroid', substance: 'cryo' }, { type: 'asteroid' }), 'ice');
});

test('CX-066: repeated physics impacts carry real ±4% pitch variance and capped impulse gain', () => {
  const h = bootAudio();
  h.state.entities.set(2, { id: 2, type: 'ship', mass: 20, pos: { x: 20, z: 0 } });
  h.state.entities.set(3, { id: 3, type: 'asteroid', mass: 60, pos: { x: 25, z: 0 } });

  // Repeat both kiss (sfx_dock_clunk) and knock (sfx_mining_impact) across ticks past cooldown.
  for (let i = 0; i < 6; i++) {
    h.state.tick += 10;
    h.ctx.currentTime += 0.2;
    audio._gcVoices(h.ctx.currentTime);
    audio._onCollision({
      tick: h.state.tick, aId: 1, bId: 2, dp: 120, impulse: 120, pos: { x: 10, z: 0 },
    });
  }
  const detunes = h.ctx.oscillators.map((osc) => osc.detune.value);
  assert.ok(detunes.length >= 4, 'collision impacts must synthesize live oscillators');
  assert.ok(detunes.some((c) => Math.abs(c) > 0.5), 'repeated collision kisses must vary pitch');
  for (const cents of detunes) {
    assert.ok(
      Math.abs(cents) <= PITCH_SPREAD_CENTS + 0.001,
      `impact detune ${cents} must stay inside ±${PITCH_SPREAD_CENTS.toFixed(1)} cents (±4%)`,
    );
  }

  // Impulse gain stays monotonic and capped cleanly.
  const gains = [10, 400, 4000, 24000, 1e7].map((impulse) => resolveCollisionCue({
    massA: 20, massB: 20, typeA: 'ship', typeB: 'ship', dp: impulse, impulse,
  }).gain);
  for (let i = 1; i < gains.length; i++) {
    assert.ok(gains[i] >= gains[i - 1], 'gain must be non-decreasing with impulse');
    assert.ok(gains[i] <= COLLISION_CUE.GAIN_MAX, 'gain must stay cleanly capped');
  }
  assert.ok(gains[3] > gains[0], 'higher impulse must raise impact gain');
});

// ---------------------------------------------------------------------------
// 2. The Line audio: tension creak loop, release-speed twang, and break snap
// ---------------------------------------------------------------------------

test('CX-066: the Line tension creak loop scales pitch, cadence, and gain monotonically with tension', () => {
  const tensions = [0.05, 0.25, 0.55, 0.85, 1.15];
  const samples = tensions.map((t) => resolveLineCreakLoop({
    tether: { active: true, phase: 'loaded', load: t, strain: t },
  }));
  for (let i = 1; i < samples.length; i++) {
    assert.equal(samples[i].playing, true);
    assert.ok(samples[i].pitchHz > samples[i - 1].pitchHz, 'Line pitch must increase with tension');
    assert.ok(samples[i].creakFilterHz > samples[i - 1].creakFilterHz, 'creak filter pitch must increase with tension');
    assert.ok(samples[i].creakLfoHz > samples[i - 1].creakLfoHz, 'creak cadence must increase with tension');
    assert.ok(samples[i].creakGain >= samples[i - 1].creakGain, 'creak gain must rise with tension');
  }
  assert.ok(samples[3].creakGain > samples[0].creakGain, 'taut line must creak louder than low tension');

  const detached = resolveLineCreakLoop({ tether: { active: false, phase: 'slack', load: 0, strain: 0 } });
  assert.equal(detached.playing, false);
  assert.equal(detached.creakGain, LINE_CREAK_LOOP.SILENCE);

  // Live audioSystem._updateTetherHum wires the creak strand onto real nodes.
  const h = bootAudio();
  h.state.player.tether = { active: true, phase: 'loaded', load: 0.2, strain: 0.2, targetId: null };
  audio._updateTetherHum();
  assert.ok(h.rt._tetherCreakFilter, 'creak bandpass filter must be mounted');
  assert.ok(h.rt._tetherCreakGain, 'creak gain node must be mounted');
  const lowFreq = h.rt._tetherCreakFilter.frequency.value;
  const lowGain = h.rt._tetherCreakGain.gainValue;

  h.state.player.tether = { active: true, phase: 'overload', load: 0.95, strain: 0.95, targetId: null };
  audio._updateTetherHum();
  const highFreq = h.rt._tetherCreakFilter.frequency.value;
  const highGain = h.rt._tetherCreakGain.gainValue;
  assert.ok(highFreq > lowFreq, `live creak filter pitch must rise with tension (${lowFreq} -> ${highFreq})`);
  assert.ok(highGain > lowGain, `live creak gain must rise with tension (${lowGain} -> ${highGain})`);

  // Detaching silences the creak strand.
  h.state.player.tether = { active: false, phase: 'slack', load: 0, strain: 0, targetId: null };
  audio._updateTetherHum();
  assert.equal(h.rt._tetherCreakGain.gainValue, LINE_CREAK_LOOP.SILENCE);
});

test('CX-066: Line release twang gain follows release speed, and break plays a distinct snap', () => {
  const speeds = [10, 55, 115, 200];
  const twangs = speeds.map((speed) => resolveLineReleaseTwang({ speed }));
  for (let i = 1; i < twangs.length; i++) {
    assert.ok(twangs[i].gain > twangs[i - 1].gain, `twang gain must rise with release speed (${speeds[i - 1]} -> ${speeds[i]})`);
    assert.ok(twangs[i].rate > twangs[i - 1].rate, 'twang pitch brightens with release speed');
  }
  assert.ok(twangs.at(-1).gain <= 0.95, 'release twang gain stays cleanly capped');

  // Rated instrument release also scales gain with release speed when provided.
  const slowRated = resolveMasslineInstrument({ event: 'release', classification: 'clean', releaseSpeed: 20 });
  const fastRated = resolveMasslineInstrument({ event: 'release', classification: 'clean', releaseSpeed: 190 });
  assert.ok(fastRated.gain > slowRated.gain, 'rated release gain follows release speed');

  // Live bus wiring: tether:cut forwards speed-scaled gain; tether:broken plays break snap.
  const plays = [];
  const state = makeState();
  const bus = createBus();
  const host = Object.create(audio);
  host.init({ state, bus, helpers: {} });
  host.play = (recipeId, opts) => { plays.push({ recipeId, opts }); return { recipeId }; };
  try {
    bus.emit('tether:cut', { speed: 15 });
    bus.emit('tether:cut', { speed: 185 });
    bus.emit('tether:broken', { reason: 'physics_break' });
    bus.flush();

    const cuts = plays.filter((p) => p.recipeId === 'sfx_tether_twang');
    assert.equal(cuts.length, 2, 'both cuts play the release twang');
    assert.ok(cuts[1].opts.gain > cuts[0].opts.gain, 'faster cut plays louder twang');

    const snaps = plays.filter((p) => p.recipeId === 'sfx.tetherSnap');
    assert.equal(snaps.length, 1, 'cable break plays the distinct snap');
    assert.notEqual(snaps[0].recipeId, cuts[0].recipeId);
  } finally {
    host.destroy();
  }
});

// ---------------------------------------------------------------------------
// 3. All 5 power signatures: distinct character & >= 15% pairwise centroid separation
// ---------------------------------------------------------------------------

test('CX-066: all 5 power signatures are spectrally distinct (pairwise centroid difference >= 15%)', () => {
  const powers = [
    { key: 'pull', recipeId: POWER_AUDIO_SIGNATURES.pull.recipeId },
    { key: 'shove', recipeId: POWER_AUDIO_SIGNATURES.shove.recipeId },
    { key: 'pin', recipeId: POWER_AUDIO_SIGNATURES.pin.recipeId },
    { key: 'bomb', recipeId: POWER_AUDIO_SIGNATURES.bomb.recipeId },
    { key: 'plow', recipeId: POWER_AUDIO_SIGNATURES.plow.recipeId },
  ];

  const measured = powers.map((p) => {
    assert.ok(RECIPE_MAP[p.recipeId], `${p.key}: recipe ${p.recipeId} must exist in RECIPES`);
    const rendered = renderRecipePcmOffline(p.recipeId, RECIPE_MAP, { sampleRate: 24000, seed: 6601 });
    let peak = 0;
    for (let i = 0; i < rendered.pcm.length; i++) {
      const a = Math.abs(rendered.pcm[i]);
      if (a > peak) peak = a;
    }
    assert.ok(peak > 0.01, `${p.key}: rendered waveform must be audible (peak ${peak})`);
    const centroidHz = spectralCentroidHz(rendered.pcm, rendered.sampleRate);
    assert.ok(Number.isFinite(centroidHz) && centroidHz > 20, `${p.key}: valid centroid Hz (${centroidHz})`);
    return { ...p, centroidHz, durationS: rendered.durationS, pcm: rendered.pcm, sampleRate: rendered.sampleRate };
  });

  console.log('[CX-066 5 power spectral centroids]');
  for (const m of measured) {
    console.log(`  ${m.key.padEnd(6)} ${m.recipeId.padEnd(28)} centroid=${m.centroidHz.toFixed(1).padStart(7)} Hz  dur=${m.durationS.toFixed(2)}s`);
  }

  // Check all 10 unordered pairs (using the strict max-normalized ratio AND min-normalized ratio).
  let minDiffPct = Infinity;
  for (let i = 0; i < measured.length; i++) {
    for (let j = i + 1; j < measured.length; j++) {
      const a = measured[i];
      const b = measured[j];
      const relDiff = Math.abs(a.centroidHz - b.centroidHz) / Math.max(a.centroidHz, b.centroidHz);
      const minRefDiff = Math.abs(a.centroidHz - b.centroidHz) / Math.min(a.centroidHz, b.centroidHz);
      if (relDiff < minDiffPct) minDiffPct = relDiff;
      assert.ok(
        relDiff >= 0.15,
        `powers ${a.key} (${a.centroidHz.toFixed(1)} Hz) and ${b.key} (${b.centroidHz.toFixed(1)} Hz) differ by only ${(relDiff * 100).toFixed(1)}% (< 15%)`,
      );
      assert.ok(minRefDiff >= 0.15);
    }
  }
  console.log(`[CX-066 pairwise min centroid separation] ${(minDiffPct * 100).toFixed(1)}% (bar >= 15.0%)`);

  // Also verify the raw Bomb blast recipe (sfx_bomb_frag_burst) passes >= 15% against all 4 other powers.
  const blastRender = renderRecipePcmOffline(POWER_AUDIO_SIGNATURES.bomb.blastRecipeId, RECIPE_MAP, { sampleRate: 24000, seed: 6601 });
  const blastCentroid = spectralCentroidHz(blastRender.pcm, blastRender.sampleRate);
  for (const other of measured.filter((m) => m.key !== 'bomb')) {
    const relDiff = Math.abs(blastCentroid - other.centroidHz) / Math.max(blastCentroid, other.centroidHz);
    assert.ok(
      relDiff >= 0.15,
      `bomb blast (${blastCentroid.toFixed(1)} Hz) vs ${other.key} (${other.centroidHz.toFixed(1)} Hz): ${(relDiff * 100).toFixed(1)}% < 15%`,
    );
  }
});

test('CX-066: each of the 5 powers exhibits its authored temporal/acoustic signature', () => {
  // 1. Pull: inward suck rising in pitch.
  const pullTone = RECIPE_MAP.sfx_power_pull_suck_tone;
  assert.ok(pullTone && pullTone.freqSweep[1] > pullTone.freqSweep[0], 'Pull must sweep upward in pitch');

  // 2. Shove: three pressure-front thumps (repeatCount = 2 -> 3 thumps).
  const shove = RECIPE_MAP.sfx_field_deploy_repulsor;
  assert.equal(shove.repeatCount, 2, 'Shove must fire 3 pressure-front thumps (initial + 2 repeats)');
  assert.ok(shove.repeatIntervalS >= 0.05 && shove.repeatIntervalS <= 0.15, 'Shove thumps are distinct fronts');

  // 3. Pin: bolt whine followed by delayed stake clank.
  const pin = RECIPE_MAP.sfx_massseed_deploy;
  assert.equal(pin.type, 'layered');
  const pinBolt = RECIPE_MAP[pin.layers[0]];
  const pinClank = RECIPE_MAP[pin.layers[1]];
  assert.ok(pinBolt && pinClank, 'Pin has both bolt whine and stake clank layers');
  assert.ok((pinClank.delayS || 0) > (pinBolt.delayS || 0), 'Stake clank lands after the travelling bolt whine');

  // 4. Bomb: accelerating blink tick cadence -> blast (pure math + live bombAudio sync).
  const steps = [1.8, 1.2, 0.7, 0.3, 0.05].map((rem) => resolveBombBlinkStep(rem, 1.8));
  for (let i = 1; i < steps.length; i++) {
    assert.ok(steps[i].intervalS < steps[i - 1].intervalS, 'Bomb blink interval must accelerate as detonation nears');
    assert.ok(steps[i].rate > steps[i - 1].rate, 'Bomb blink pitch rises as detonation nears');
  }

  const ticks = [];
  const state = makeState();
  const bomb = {
    id: 77,
    type: 'bomb',
    alive: true,
    pos: { x: 20, z: 0 },
    data: {
      bombId: 'bomb_frag',
      phase: 'warning',
      armed: true,
      warningAt: 1.0,
      resolveAt: 2.5,
      detonateAt: 2.5,
    },
  };
  state.entities.set(bomb.id, bomb);
  state.entityList.push(bomb);
  const tickHost = {
    state,
    rt: { loops: {}, _paused: false },
    play(recipeId, opts) { ticks.push({ at: state.simTime, recipeId, ...opts }); return { recipeId }; },
  };
  for (let step = 0; step < 90; step++) {
    state.simTime = 1.0 + step / 60;
    state.tick = 60 + step;
    syncBombBlinkTicks(tickHost);
  }
  assert.ok(ticks.length >= 4, `warning bomb must emit accelerating ticks, got ${ticks.length}`);
  assert.ok(ticks.every((t) => t.recipeId === BOMB_BLINK_CADENCE.TICK_RECIPE_ID));
  const firstGap = ticks[1].at - ticks[0].at;
  const lastGap = ticks.at(-1).at - ticks.at(-2).at;
  assert.ok(lastGap < firstGap, `bomb blink ticks must accelerate in live sync (${firstGap.toFixed(3)}s -> ${lastGap.toFixed(3)}s)`);
  assert.ok(ticks.at(-1).rate > ticks[0].rate, 'bomb blink ticks rise in pitch toward detonation');

  // 5. Plow: electric grind under high-frequency arcs.
  const plow = RECIPE_MAP.sfx_field_deploy_cone;
  assert.equal(plow.type, 'layered');
  const plowGrind = RECIPE_MAP.sfx_power_plow_grind;
  const plowArc = RECIPE_MAP.sfx_power_plow_arc;
  assert.ok(plowGrind.distortionAmount > 0.5 && plowGrind.distortionCurve === 'tanh', 'Plow grind is saturated');
  assert.ok(plowArc.filterType === 'highpass' && plowArc.filterFreq >= 3000, 'Plow arcs crackle in the high band');
});

// ---------------------------------------------------------------------------
// 4. Voice caps: <= 24 simultaneous voices in a busy 30-Wasp fight
// ---------------------------------------------------------------------------

test('CX-066: busy 30-Wasp combat burst stays inside the two preset pools and protects player fire', () => {
  const h = bootAudio();
  const rand = lcg(20261202);

  // Spawn 30 Wasps + rocks around the player.
  for (let w = 0; w < 30; w++) {
    const id = 100 + w;
    const ent = {
      id,
      type: 'ship',
      alive: true,
      mass: 12,
      pos: { x: (rand() - 0.5) * 140, z: (rand() - 0.5) * 140 },
    };
    h.state.entities.set(id, ent);
    h.state.entityList.push(ent);
  }
  const rock = { id: 300, type: 'asteroid', alive: true, mass: 45, pos: { x: 25, z: -15 }, data: { material: 'rock' } };
  const ice = { id: 301, type: 'asteroid', alive: true, mass: 30, pos: { x: -20, z: 20 }, data: { substance: 'ice' } };
  h.state.entities.set(rock.id, rock);
  h.state.entities.set(ice.id, ice);

  // Engage the Line tension creak loop so continuous beds are also active.
  h.state.player.tether = { active: true, phase: 'loaded', load: 0.72, strain: 0.68, targetId: rock.id };
  audio._updateTetherHum();
  const CONTINUOUS_BEDS = 4; // engine hum/noise/sub + brake + tether hum/creak

  const powerRecipes = Object.values(POWER_AUDIO_SIGNATURES).map((p) => p.recipeId);
  let peakPoolVoices = 0;
  let peakLoopVoices = 0;
  let peakTotalVoices = 0;
  let peakFirePerRecipe = 0;
  let peakHitPerRecipe = 0;
  let peakTickPerRecipe = 0;
  let playerShotsAdmitted = 0;

  // Simulate 1 full busy second (60 ticks at 60 Hz): 30 Wasps firing, collisions, kills, ticks, and all 5 powers.
  for (let tick = 1; tick <= 60; tick++) {
    h.state.tick = tick;
    h.state.simTime = tick / 60;
    h.ctx.currentTime = tick / 60;
    audio._gcVoices(h.ctx.currentTime);

    // Every tick: ~3-4 Wasps fire autocannon/pulse rounds & land hull hits.
    for (let burst = 0; burst < 4; burst++) {
      const wasp = h.state.entities.get(100 + ((tick * 4 + burst) % 30));
      audio.play('sfx_wpn_autocannon', { position: wasp.pos, gain: 0.75 });
      if (burst % 2 === 0) {
        audio.play('sfx.hullHit', { position: wasp.pos, gain: 0.7 });
      }
    }

    // Player's own primary shot every 6 ticks must always be admitted.
    if (tick % 6 === 0) {
      const v = audio.play('sfx_wpn_pulse_laser', { position: { x: 0, z: 0 }, gain: 0.85, primary: true });
      if (v) playerShotsAdmitted++;
    }

    // Collisions across metal/rock/ice every 5 ticks.
    if (tick % 5 === 0) {
      audio._onCollision({
        tick,
        aId: 100 + (tick % 30),
        bId: tick % 10 === 0 ? ice.id : rock.id,
        dp: 800,
        impulse: 800,
        pos: { x: 20, z: 10 },
      });
    }

    // Kills + explosions + bomb blink ticks + all 5 powers firing during the second.
    if (tick % 12 === 0) {
      audio.play('sfx.killLight', { position: { x: 30, z: -10 }, gain: 0.85 });
      audio.play('sfx_explosion_small', { position: { x: 30, z: -10 }, gain: 0.8 });
    }
    if (tick % 4 === 0) {
      audio.play(BOMB_BLINK_CADENCE.TICK_RECIPE_ID, { position: { x: 15, z: 5 }, gain: 0.55 });
    }
    if (tick % 10 === 0) {
      const pIdx = Math.floor(tick / 10 - 1) % powerRecipes.length;
      audio.play(powerRecipes[pIdx], { position: { x: 10, z: 0 }, gain: 0.7 });
    }

    const poolCount = h.rt.voices.length;
    const loopCount = (h.rt.loopVoices || []).length;
    const totalCount = poolCount + loopCount + CONTINUOUS_BEDS;
    if (poolCount > peakPoolVoices) peakPoolVoices = poolCount;
    if (loopCount > peakLoopVoices) peakLoopVoices = loopCount;
    if (totalCount > peakTotalVoices) peakTotalVoices = totalCount;

    const fireCount = h.rt.voices.filter((v) => v.recipeId === 'sfx_wpn_autocannon' && !v.loop).length;
    const hitCount = h.rt.voices.filter((v) => v.recipeId === 'sfx.hullHit' && !v.loop).length;
    const tickCount = h.rt.voices.filter((v) => v.recipeId === BOMB_BLINK_CADENCE.TICK_RECIPE_ID && !v.loop).length;
    if (fireCount > peakFirePerRecipe) peakFirePerRecipe = fireCount;
    if (hitCount > peakHitPerRecipe) peakHitPerRecipe = hitCount;
    if (tickCount > peakTickPerRecipe) peakTickPerRecipe = tickCount;
  }

  const oneShotPool = VOICE_POOLS.medium.oneShot;
  const loopPool = VOICE_POOLS.medium.loop;
  console.log(
    `[CX-066 30-Wasp voice budget] oneShot=${peakPoolVoices}/${oneShotPool} `
    + `loops=${peakLoopVoices}/${loopPool} `
    + `peakTotal=${peakTotalVoices}/${oneShotPool + loopPool + CONTINUOUS_BEDS} `
    + `fire=${peakFirePerRecipe}/${VOICE_CAPS.fire} hit=${peakHitPerRecipe}/${VOICE_CAPS.hit} `
    + `tick=${peakTickPerRecipe}/${VOICE_CAPS.tick} playerShots=${playerShotsAdmitted}/10`,
  );

  assert.ok(peakPoolVoices <= oneShotPool, `one-shot voices ${peakPoolVoices} exceeded the ${oneShotPool}-slot pool`);
  assert.ok(peakLoopVoices <= loopPool, `loop voices ${peakLoopVoices} exceeded the ${loopPool}-slot pool`);
  assert.ok(peakTotalVoices <= oneShotPool + loopPool + CONTINUOUS_BEDS,
    `total simultaneous voices ${peakTotalVoices} exceeded ${oneShotPool + loopPool + CONTINUOUS_BEDS}`);
  assert.ok(peakFirePerRecipe <= VOICE_CAPS.fire, `autocannon fire voices ${peakFirePerRecipe} exceeded cap ${VOICE_CAPS.fire}`);
  assert.ok(peakHitPerRecipe <= VOICE_CAPS.hit, `hull hit voices ${peakHitPerRecipe} exceeded cap ${VOICE_CAPS.hit}`);
  assert.ok(peakTickPerRecipe <= VOICE_CAPS.tick, `bomb blink ticks ${peakTickPerRecipe} exceeded cap ${VOICE_CAPS.tick}`);
  assert.equal(playerShotsAdmitted, 10, 'player primary shots must never be dropped in a 30-Wasp burst');
});
