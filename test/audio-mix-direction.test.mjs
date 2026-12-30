// Audio mix direction — the four seams of the PQ-158 mix pass, proven headless:
//
//   1. combat choreography — a scripted escalation produces measurably rising pressure
//      (pressure-bed gain + combat/music fader movement recorded in the bus-meter ledger);
//   2. critical comms duck the world mix for their phrase and release it;
//   3. the tether strain/spool layer reads the REAL physics mirror (tetherGameplay._mirror
//      writes state.player.tether — the same fields production writes) and attach/strain/
//      release cues fire from the real bus events;
//   4. hull occlusion + authored reverb sends ride the existing bus graph (interiors wet and
//      muffled, the void open and dry);
//   5. sector beds crossfade on retune instead of hard-replacing, and the PQ-158.03 blind
//      cue-naming bench still names every composed bed — twice;
//   6. the whole stack stays inside the limiter's loudness bound and the frame-sleep budget:
//      zero node creation on idle frames, ledger bounded.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import { renderRecipePcmOffline } from './helpers/audioOffline.mjs';

// ---------------------------------------------------------------------------
// Mock Web Audio (same shape as test/asteroid-sound-routing.test.mjs)
// ---------------------------------------------------------------------------
class MockAudioParam {
  constructor(v = 1) { this.value = v; this.timeline = []; }
  setValueAtTime(val, t) { this.timeline.push({ type: 'set', val, t }); this.value = val; return this; }
  linearRampToValueAtTime(val, t) { this.timeline.push({ type: 'linear', val, t }); this.value = val; return this; }
  exponentialRampToValueAtTime(val, t) { this.timeline.push({ type: 'exp', val, t }); this.value = val; return this; }
  setTargetAtTime(val, t, tc) { this.timeline.push({ type: 'target', val, t, tc }); this.value = val; return this; }
  cancelScheduledValues(t) { this.timeline = this.timeline.filter((e) => e.t < t); return this; }
}
class MockGainNode {
  constructor(g = 1) { this.gain = new MockAudioParam(g); this._out = []; }
  connect(d) { this._out.push(d); }
  disconnect() { this._out.length = 0; }
}
class MockOscillatorNode {
  constructor() { this.frequency = new MockAudioParam(440); this.detune = new MockAudioParam(0); this.type = 'sine'; this._started = false; this._stopped = false; }
  connect() {} disconnect() {}
  start() { this._started = true; }
  stop() { this._stopped = true; }
}
class MockBiquadFilterNode {
  constructor() { this.frequency = new MockAudioParam(1000); this.Q = new MockAudioParam(1); this.type = 'lowpass'; }
  connect() {} disconnect() {}
}
class MockBufferSource {
  constructor() { this.buffer = null; this.loop = false; this.playbackRate = new MockAudioParam(1); this._started = false; this._stopped = false; }
  connect() {} disconnect() {}
  start() { this._started = true; }
  stop() { this._stopped = true; }
}
class MockAudioContext {
  constructor() {
    this.currentTime = 0; this.state = 'running'; this.sampleRate = 44100;
    this.created = { gain: 0, osc: 0, filter: 0, source: 0, panner: 0 };
  }
  createBuffer(channels, length, sampleRate) {
    return { length, sampleRate, numberOfChannels: channels, getChannelData() { return new Float32Array(length); } };
  }
  createGain() { this.created.gain++; return new MockGainNode(); }
  createOscillator() { this.created.osc++; return new MockOscillatorNode(); }
  createBiquadFilter() { this.created.filter++; return new MockBiquadFilterNode(); }
  createBufferSource() { this.created.source++; return new MockBufferSource(); }
  createDynamicsCompressor() {
    return {
      threshold: new MockAudioParam(-6), knee: new MockAudioParam(6), ratio: new MockAudioParam(12),
      attack: new MockAudioParam(0.003), release: new MockAudioParam(0.25),
      connect() {}, disconnect() {},
    };
  }
  createStereoPanner() { this.created.panner++; return { pan: new MockAudioParam(0), connect() {}, disconnect() {} }; }
  createWaveShaper() { return { curve: null, oversample: 'none', connect() {}, disconnect() {} }; }
  createDelay(max = 1) { return { delayTime: new MockAudioParam(Math.min(0.1, max)), connect() {}, disconnect() {} }; }
  createChannelMerger() { return { connect() {}, disconnect() {} }; }
  createChannelSplitter() { return { connect() {}, disconnect() {} }; }
  createConvolver() { return { buffer: null, normalize: true, connect() {}, disconnect() {} }; }
  createPanner() { return { connect() {}, disconnect() {} }; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}

let FAKE_NOW_MS = 0;
globalThis.window = { addEventListener() {}, removeEventListener() {}, AudioContext: MockAudioContext, webkitAudioContext: MockAudioContext };
globalThis.performance = { now: () => FAKE_NOW_MS };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

const {
  audio,
  PRESSURE_MIX,
  HULL_BREACH_MIX,
  AUDIO_RECIPE_BY_ID,
  audioRecipeBasePeak,
  getBusForRecipe,
} = await import('../src/audio/audioSystem.js');
const { D_FAR } = await import('../src/audio/handlers/combat.js');
const { MIX_BUS_LEVELS, VOICE_CEILING } = await import('../src/audio/outputMix.js');
const { playRecipe } = await import('../src/audio/synth.js');
const { resolveLadderBinding } = await import('../src/audio/sampleLibrary.js');
const { defaultSettings } = await import('../src/core/defaultSettings.js');
const { createBus } = await import('../src/core/eventBus.js');
const { tetherGameplay } = await import('../src/systems/tetherGameplay.js');
const { masslineHumHz } = await import('../src/audio/masslineInstrument.js');
const { createBandBedRuntime } = await import('../src/audio/bandBeds.js');
const {
  SECTOR_BEDS,
  resolveSectorBed,
  sectorBedToBandIntent,
} = await import('../src/audio/themeMatrix.js');
const {
  renderSectorBedPcm,
  identifySectorBedFromPcm,
  THEME_SAMPLE_RATE,
} = await import('../src/audio/themeCompose.js');
const { environmentOcclusion, ENVIRONMENT_IR } = await import('../src/audio/environmentMix.js');

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------
function hostile(id, x, z) {
  return { id, alive: true, type: 'ship', team: 'raider', pos: { x, z }, data: { ai: { combatant: true } } };
}

function makeState() {
  const player = {
    id: 1, isPlayer: true, alive: true, type: 'ship', team: 'player',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    hull: 100, hullMax: 100, shield: 100, shieldMax: 100, flags: {},
  };
  return {
    playerId: 1, tick: 0, simTime: 0,
    entities: new Map([[1, player]]),
    entityList: [player],
    player: {
      credits: 0, fuel: 100, cruise: { phase: 'idle' }, cargo: { items: {} },
      tether: { active: false, targetId: null, strain: 0, load: 0, phase: 'slack' },
    },
    input: { moveX: 0, moveZ: 0, brake: false, fire: false, actions: {} },
    world: { currentSectorId: 'sector_helios_prime', sectors: {}, activeSector: { stations: [] } },
    settings: {
      audio: { muted: false, master: 0.55, sfx: 0.7, music: 0.32, engine: 0.7, ambient: 0.7, combat: 0.7, ui: 0.7, comms: 0.7 },
      video: { motionReduce: true },
      accessibility: { audioCues: true, captions: false },
    },
    ui: { docked: false, screenStack: [] },
  };
}

function boot() {
  try { audio.destroy(); } catch (_) {}
  FAKE_NOW_MS = 0;
  const state = makeState();
  const bus = createBus();
  audio.init({ state, bus, helpers: {} });
  const ctx = audio._ensureContext();
  assert.ok(ctx, 'mock AudioContext must come up');
  return { state, bus, ctx, rt: audio.rt };
}

// 60 Hz frames on both clocks the audio lane uses (ctx.currentTime + performance.now) and the
// sim clock, so threat windows and the ledger cadence see a real timeline.
function frame(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.ctx.currentTime += 1 / 60;
    FAKE_NOW_MS += 1000 / 60;
    h.state.simTime += 1 / 60;
    h.state.tick += 1;
    audio._frame();
  }
}

// ===========================================================================
// 1 — combat choreography: scripted escalation rises in the ledger
// ===========================================================================
test('combat escalation produces measurably rising mix pressure in the bus-meter ledger', () => {
  const h = boot();
  frame(h, 30); // 0.5 s idle — ledger warms at 0.25 s cadence
  const led = () => audio.mixLedger();
  const calm = led().at(-1);
  assert.ok(calm, 'the ledger must be writing bus meters');
  assert.ok(calm.pressure <= 0.001, `no pressure without threat, got ${calm.pressure}`);
  assert.ok(calm.combat <= calm.combatFader * 0.01, 'the combat meter must sit near silence');

  // Escalation: one hostile closing + a hit taken.
  const h2 = hostile(2, 400, 0);
  h.state.entityList.push(h2);
  h.state.entities.set(2, h2);
  h.state.entities.get(1).shield = 40;
  h.bus.emit('combat:damage', { isPlayer: true, shieldDamage: 12, pos: { x: 20, z: 0 } });
  frame(h, 30);
  const mid = led().at(-1);

  // More hostiles + another hit — a real escalation, not a single spike.
  for (const e of [hostile(3, 300, 50), hostile(4, 500, -80)]) {
    h.state.entityList.push(e);
    h.state.entities.set(e.id, e);
  }
  h.bus.emit('combat:damage', { isPlayer: true, shieldDamage: 20, pos: { x: -15, z: 10 } });
  frame(h, 30);
  const hot = led().at(-1);

  assert.ok(mid.threat > calm.threat, `threat must rise ${calm.threat} -> ${mid.threat}`);
  assert.ok(hot.threat > mid.threat, `threat must keep rising ${mid.threat} -> ${hot.threat}`);
  assert.ok(mid.pressure > calm.pressure, `pressure bed must rise ${calm.pressure} -> ${mid.pressure}`);
  assert.ok(hot.pressure > mid.pressure, `pressure must keep rising ${mid.pressure} -> ${hot.pressure}`);
  assert.ok(hot.pressure <= PRESSURE_MIX.bedBaseGain + PRESSURE_MIX.bedGain + 1e-9,
    `pressure bed stays inside its bounded peak, got ${hot.pressure}`);

  // The meter itself: combat bus feed rises, the combat fader leans in, the music fader bows.
  assert.ok(hot.combat > calm.combat, `combat meter ${calm.combat} -> ${hot.combat}`);
  assert.ok(hot.combat > mid.combat, `combat meter must keep rising ${mid.combat} -> ${hot.combat}`);
  assert.ok(hot.combatFader > calm.combatFader, `combat fader leans in with threat ${calm.combatFader} -> ${hot.combatFader}`);
  assert.ok(hot.musicFader < calm.musicFader, `music fader bows under threat ${calm.musicFader} -> ${hot.musicFader}`);

  // Ledger contract: bounded, ordered, carries the meters the receipts need.
  const entries = led();
  assert.ok(entries.length <= PRESSURE_MIX.ledgerCap, 'ledger is bounded');
  for (let i = 1; i < entries.length; i++) assert.ok(entries[i].t >= entries[i - 1].t, 'ledger is time-ordered');
  for (const k of ['threat', 'pressure', 'combat', 'music', 'ambient', 'engine', 'master']) {
    assert.ok(Number.isFinite(entries.at(-1)[k]), `ledger entry must carry ${k}`);
  }
});

// ===========================================================================
// 2 — critical comms duck the mix
// ===========================================================================
test('a critical comms phrase bows the world mix and releases it', async () => {
  const h = boot();
  frame(h, 24);
  const base = { ...h.rt._busLevels };
  assert.ok(base.music > 0 && base.combat > 0 && base.ambient > 0, 'world buses must be live');

  h.bus.emit('barkDirector:voice', { factionId: 'faction_scn', situation: 'warn', text: 'Hold position, freighter.' });
  // A cold bark now waits (bounded) for its worker buffer and schedules key/body/tail
  // together; headless there is no worker, so the fallback resolves promptly — flush
  // the microtasks/timers before framing on (CX-fh2-fix-bark-cold-and-room-punch).
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  frame(h, 3);
  const rt = h.rt;
  assert.ok(rt._commsDuckUntilS > h.ctx.currentTime, 'the comms duck window must be open');
  const ducked = { ...rt._busLevels };
  assert.ok(ducked.music < base.music * 0.75, `music bows ${base.music} -> ${ducked.music}`);
  assert.ok(ducked.combat < base.combat * 0.75, `combat bows ${base.combat} -> ${ducked.combat}`);
  assert.ok(ducked.ambient < base.ambient * 0.75, `ambient bows ${base.ambient} -> ${ducked.ambient}`);
  assert.ok(ducked.engine < base.engine * 0.75, `engine bows ${base.engine} -> ${ducked.engine}`);
  // The comms bus itself never bows — the voice must sit on top of the bow.
  assert.equal(ducked.comms, base.comms, 'comms bus must not duck itself');
  assert.equal(ducked.master, base.master, 'the master fader is the user\'s knob — untouched');

  // Release: after the phrase window the world returns to its faders.
  const wait = Math.ceil((rt._commsDuckUntilS - h.ctx.currentTime) * 60) + 12;
  frame(h, wait);
  assert.ok(h.ctx.currentTime >= rt._commsDuckUntilS, 'phrase window must close');
  assert.ok(Math.abs(rt._busLevels.music - base.music) < base.music * 0.02,
    `music returns ${rt._busLevels.music} ≈ ${base.music}`);
  assert.ok(Math.abs(rt._busLevels.combat - base.combat) < base.combat * 0.02,
    `combat returns ${rt._busLevels.combat} ≈ ${base.combat}`);
});

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
const voicesOn = (h) => [...h.rt.voices, ...(h.rt._pendingVoices || [])].map((v) => v.recipeId);

test('a line that waits its turn bows the world only once it is heard', async () => {
  const h = boot();
  frame(h, 24);
  const t0 = h.ctx.currentTime;
  h.rt._commsChatterUntilS = t0 + 3;
  h.bus.emit('barkDirector:voice', { factionId: 'faction_scn', situation: 'taunt', text: 'You fly like cargo.' });
  await flush();
  assert.ok(voicesOn(h).includes('sfx_bark_radio'), 'the line is queued');
  assert.equal(audio._activeCommsDuck(t0 + 0.1), 1, 'nobody is speaking yet');
  assert.ok(audio._activeCommsDuck(t0 + 3.1) < 1, 'the world bows while the line is heard');
  frame(h, Math.ceil((h.rt._commsDuckUntilS - t0) * 60) + 2);
  assert.equal(h.rt._commsDuckLive, 1, 'and comes back after it');
});

test('the instructor speaks on the voice bus', async () => {
  const h = boot();
  frame(h, 24);
  h.bus.emit('tutorial:say', { text: 'Point at the wreck and hold.' });
  await new Promise((r) => setTimeout(r, 200)); // the bounded wait for a rendered line
  const line = [...h.rt.voices, ...h.rt._pendingVoices].filter((v) => v.busName === 'voice').map((v) => v.recipeId);
  assert.deepEqual(line.sort(), ['sfx_bark_radio', 'sfx_comms_key_click', 'sfx_comms_squelch_tail']);
});

test('Voice at zero silences bark, instructor and radio clicks, leaves the mix alone and keeps the caption', async () => {
  const h = boot();
  h.state.settings.accessibility.captions = true;
  h.state.settings.audio.voice = 0;
  const captions = [];
  h.bus.on('presentation:caption', (c) => captions.push(c));
  frame(h, 24);
  const nodes = voicesOn(h).length;
  h.bus.emit('barkDirector:voice', { factionId: 'faction_scn', situation: 'warn', text: 'Hold position, freighter.' });
  h.bus.emit('tutorial:say', { text: 'Point at the wreck and hold.' });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(voicesOn(h).length, nodes, 'no line, no key click, no squelch');
  frame(h, 6);
  assert.equal(h.rt._commsDuckLive, 1, 'a silent line does not duck the world');
  assert.ok(captions.some((c) => /Hold position/.test(c.text)), 'the bark is still captioned');
});

test('the ambience bows to a gun by how loud it reaches the ear', () => {
  const settle = (id, x) => {
    const h = boot();
    frame(h, 6);
    assert.ok(audio.play(id, { position: { x, z: 0 } }), 'the shot is admitted');
    h.rt.voices.at(-1).stopAt = Infinity;
    frame(h, 60);
    return h.rt.sidechainDuck;
  };
  assert.ok(settle('sfx_wpn_pulse_laser', 0) < 0.52, 'a gun beside you takes the full 6 dB');
  assert.ok(settle('sfx_explosion_large', D_FAR * 0.95) > 0.95, 'a blast at the edge of hearing takes nothing');

  const h = boot();
  frame(h, 6);
  h.rt.loopVoices.push({ busName: 'combat', loop: true, _audibility: 0, stopAt: Infinity });
  frame(h, 6);
  assert.equal(h.rt.sidechainDuck, 1, 'an unheard loop takes nothing');
});

test('a horn or a bell follows Ambient at its old loudness and never bows the ambience', () => {
  const h = boot();
  frame(h, 6);
  assert.ok(audio.play('sfx_hauler_foghorn', { gain: 0.95 }));
  assert.equal(h.rt.voices.at(-1).busName, 'world');
  h.rt.threat = 1;
  frame(h, 6);
  assert.equal(h.rt.sidechainDuck, 1);
  assert.equal(h.rt._busLevels.world, MIX_BUS_LEVELS.combat, 'as loud as on the calm combat bus, whatever the threat');
  // Of the world's own sounds only an attack, or a place that has begun to hurt, is combat.
  const combat = Object.values(AUDIO_RECIPE_BY_ID)
    .filter((r) => r.bus === 'combat' && ['ambient', 'world', 'cue'].includes(r.category)).map((r) => r.id);
  assert.deepEqual(combat.sort(), ['bolus_acid', 'sfx_ravel_cast', 'sfx_ravel_load']);
});

// ===========================================================================
// 3 — tether strain/spool layer driven by the real physics mirror
// ===========================================================================
test('tether layer reads the real physics mirror: strain hum, winch spool, attach/strain/release', () => {
  const h = boot();
  h.state.mode = 'flight';
  frame(h, 12); // beds built
  const plays = [];
  const origPlay = audio.play.bind(audio);
  const origTetherBus = tetherGameplay.bus;
  audio.play = (id, opts) => { plays.push(id); return origPlay(id, opts); };

  // The production mirror writer, not a test double: tetherGameplay._mirror is the function
  // that copies attachment authority into state.player.tether every tick. It publishes
  // massline:cadenceChanged on the system bus — init() always supplies one, so this direct
  // call must wire the harness bus first.
  tetherGameplay._reelStrength = 0.7;
  tetherGameplay.bus = h.bus;
  tetherGameplay._mirror(h.state, 'rock-9', 0.8, 220, 'loaded',
    { lineControl: true, lineLength: -1, orbitDirection: 0 }, -1, false, 'massline_hook');
  const t = h.state.player.tether;
  assert.equal(t.active, true);
  assert.equal(t.phase, 'loaded');
  assert.equal(t.reeling, true);
  assert.ok(Math.abs(t.load) > 0, 'the mirror computes real load');

  audio._pushElementaryVoices(0.25);
  const live = h.rt._elemVoice;
  // The hum law follows the PUBLISHED load (computeTetherLoad folds strain through the phase
  // floors/gain — strain 0.8 pins 'loaded' at load 1.0), not the raw strain argument.
  const wantHz = masslineHumHz(t.load);
  assert.ok(Math.abs(live.ropeHz - wantHz) < 0.5);
  assert.ok(live.heardRope > 0.05, 'strain hum must be audible under load');
  assert.ok(live.winchGain > 0.005 && live.winchHz > 300, 'the winch sings while reeling');

  h.bus.emit('tether:attached', { headId: 'massline_hook', targetId: 'rock-9', pos: { x: 30, z: 0 } });
  assert.ok(plays.includes('sfx.tetherLatch'), 'attach cue fires from the physics event');

  h.bus.emit('tether:strain', { load: t.load, strain: t.strain, pos: { x: 30, z: 0 } });
  assert.ok(plays.includes('sfx_tether_strain_creak'), 'strain creak fires while the line is loaded');

  // Release and break are different sounds — a rated release is not a snap. (A 'messy'
  // release is owned by the 158.06 snap cue on purpose; a rated one is the release chord.)
  h.bus.emit('tether:releaseRated', { classification: 'clean', deliberate: true, pos: { x: 30, z: 0 } });
  assert.ok(plays.includes('sfx_massline_release'), 'release cue fires for a rated release');
  assert.ok(!plays.includes('sfx.tetherSnap'), 'a rated release must not play the break snap');
  plays.length = 0;
  h.bus.emit('tether:broken', { reason: 'tether_overload', pos: { x: 30, z: 0 } });
  assert.ok(plays.includes('sfx.tetherSnap'), 'an overload break is the snap');

  // The layer follows STATE, not payload: slacken the mirror and the bed obeys with no event.
  tetherGameplay._mirror(h.state, 'rock-9', 0.05, 220, 'loaded', { lineControl: false }, 0, false, 'massline_hook');
  audio._pushElementaryVoices(0.25);
  assert.ok(Math.abs(live.ropeHz - masslineHumHz(t.load)) < 0.5);
  assert.equal(live.winchGain, 0, 'the winch stops without silencing the loaded line');

  // Line gone entirely: the hum closes.
  tetherGameplay._mirror(h.state, null);
  audio._pushElementaryVoices(1 / 60);
  assert.equal(live.ropeGain, 0.0001, 'detached line must be silent');
  audio.play = origPlay;
  tetherGameplay.bus = origTetherBus;
});

// ===========================================================================
// 4 — occlusion + authored reverb sends through the existing bus graph
// ===========================================================================
test('interior occlusion lowpasses positional world voices; the void stays open; reverb sends honor recipes', () => {
  const h = boot();
  frame(h, 6);

  // Open void: no occlusion — positional voices reach their bus directly.
  audio._syncEnvironmentMix(false);
  assert.equal(h.rt._environmentClass, 'void');
  assert.equal(environmentOcclusion('void').gain, 1);
  const dryVoice = audio.play('sfx_wpn_pulse_laser', { position: { x: 0, z: 60 }, gain: 0.6 });
  assert.ok(dryVoice, 'a positional weapon voice must play');
  assert.equal(dryVoice.gain._out[0], h.rt.combatBus, 'open void routes straight to the bus');

  // Docked inside a station: the same world outside is heard through the hull.
  h.state.ui.docked = true;
  audio._syncEnvironmentMix(true);
  assert.equal(h.rt._environmentClass, 'station');
  const stationOccl = environmentOcclusion('station');
  assert.ok(stationOccl.gain < 1, 'station occlusion must attenuate');
  assert.equal(h.rt._occlusionFilters.combat.frequency.value, stationOccl.cutoffHz,
    'occlusion filter takes the station cutoff');
  const wetVoice = audio.play('sfx_wpn_pulse_laser', { position: { x: 0, z: 60 }, gain: 0.6 });
  assert.ok(wetVoice, 'the occluded voice still plays');
  assert.equal(wetVoice.gain._out[0], h.rt._occlusionFilters.combat,
    'interior routing goes through the hull lowpass before the bus');
  assert.ok(wetVoice.callGain < dryVoice.callGain * 0.9,
    `occlusion attenuates: ${dryVoice.callGain} -> ${wetVoice.callGain}`);

  // Interior voices (non-positional) never touch the occlusion path.
  const uiVoice = audio.play('sfx_ui_click', { gain: 0.5 });
  assert.ok(uiVoice && uiVoice.gain._out[0] === h.rt.uiBus, 'UI stays crisp inside');

  // Authored reverb sends: recipe.reverbMix was dead data — now it taps the shared room send.
  const recipe = AUDIO_RECIPE_BY_ID.sfx_explosion_large;
  assert.ok(recipe && recipe.reverbMix > 0, 'fixture recipe must carry reverbMix');
  const boom = audio.play('sfx_explosion_large', { gain: 0.5 });
  assert.ok(boom && boom._reverbSend, 'a reverb-authored recipe must get a wet send');
  assert.ok(boom._reverbSend._out.includes(h.rt._environmentMix.send),
    'the wet send taps the shared environment send, not a private graph');

  // Environment classes keep their wet/dry identities.
  assert.ok(ENVIRONMENT_IR.hangar.mix > ENVIRONMENT_IR.station.mix, 'hangar is the wettest room');
  assert.ok(ENVIRONMENT_IR.station.mix > ENVIRONMENT_IR.void.mix, 'station is wetter than void');
  assert.ok(ENVIRONMENT_IR.station.decayS > ENVIRONMENT_IR.hangar.decayS, 'station is the longest tail');
});

// ===========================================================================
// 5 — sector beds crossfade, follow the player, and stay blind-nameable
// ===========================================================================
test('sector retune crossfades the band bed instead of hard-replacing it', () => {
  const h = boot();
  frame(h, 6);
  const rt = h.rt;
  const heliosIntent = sectorBedToBandIntent(resolveSectorBed('sector_helios_prime'));
  const skerIntent = sectorBedToBandIntent(resolveSectorBed('sector_sker_haven'));

  rt.bandBed.setIntent(heliosIntent);
  const heliosGraph = rt.bandBed.activeGraph;
  assert.ok(heliosGraph, 'a live bed must build a graph');
  assert.ok(heliosGraph.bedSig.includes('bed_helios'), 'Helios bed signature');

  rt.bandBed.setIntent(skerIntent);
  assert.equal(rt.bandBed.fadingGraph, heliosGraph, 'the outgoing bed fades, it does not cut');
  assert.ok(rt.bandBed.activeGraph !== heliosGraph, 'a new graph carries the incoming bed');
  assert.ok(rt.bandBed.activeGraph.bedSig.includes('bed_sker'), 'Sker bed signature');
  const fadeTarget = rt.bandBed.fadingGraph.output.gain.value;
  assert.ok(fadeTarget <= 0.0001 + 1e-9, `fading bed must be gliding to silence, got ${fadeTarget}`);
  assert.ok(rt.bandBed.fadingGraph.sources.every((s) => s._stopped || s._started),
    'fading sources are scheduled to stop');
  assert.ok(rt.bandBed.fadingGraph.stopAt > h.ctx.currentTime, 'the fade has a bounded stop');
  assert.ok(rt.bandBed.activeGraph.output.gain.value > 0.0001, 'incoming bed is ramping in');

  // Bounded: rapid double-retune never leaves more than one graph fading.
  rt.bandBed.setIntent(heliosIntent);
  const midFade = rt.bandBed.fadingGraph;
  rt.bandBed.setIntent(skerIntent);
  assert.ok(rt.bandBed.fadingGraph, 'the newest outgoing graph is the one fading');
  assert.ok(midFade.stopped === true || rt.bandBed.fadingGraph === midFade,
    'an older fading graph is hard-stopped — at most one graph fades at a time');

  // Following the player: sector:enter on the real bus drives the same retune.
  h.state.world.currentSectorId = 'sector_helios_prime';
  h.bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
  frame(h, 4);
  assert.equal(rt._bandBedIntent.bed.kind, 'bed_helios');
  h.state.world.currentSectorId = 'sector_sker_haven';
  h.bus.emit('sector:enter', { sectorId: 'sector_sker_haven' });
  frame(h, 4);
  assert.equal(rt._bandBedIntent.bed.kind, 'bed_sker', 'the bed follows the player\'s sector');
  assert.ok(rt.bandBed.fadingGraph, 'the sector change crossfades, not cuts');
});

test('PQ-158.03 blind bench: every composed sector bed names itself — twice', () => {
  const sectorIds = Object.keys(SECTOR_BEDS);
  assert.ok(sectorIds.length >= 10, `expected >=10 sector beds, got ${sectorIds.length}`);
  for (let pass = 1; pass <= 2; pass++) {
    let named = 0;
    for (const sectorId of sectorIds) {
      const pcm = renderSectorBedPcm(resolveSectorBed(sectorId));
      if (identifySectorBedFromPcm(pcm, THEME_SAMPLE_RATE) === sectorId) named += 1;
    }
    assert.equal(named, sectorIds.length, `blind bed names pass ${pass}: ${named}/${sectorIds.length}`);
  }
});

// ===========================================================================
// 6 — loudness bound + frame budget
// ===========================================================================
test('the mix stays inside the pinned loudness bound at worst-case combat stacking', () => {
  const h = boot();
  frame(h, 6);
  // Modeled master-referred peak before the limiter: the loudest pinned combat stack — three heavy
  // voices plus every continuous combat-bed strand at its cap — through the lifted combat fader and
  // master, at the default sliders.
  const combatFaderMax = MIX_BUS_LEVELS.combat * (1 + PRESSURE_MIX.combatLift);
  const masterTarget = MIX_BUS_LEVELS.master;
  const voicePeak = Math.max(
    audioRecipeBasePeak(AUDIO_RECIPE_BY_ID.sfx_explosion_large),
    audioRecipeBasePeak(AUDIO_RECIPE_BY_ID['sfx.hullHit']),
    audioRecipeBasePeak(AUDIO_RECIPE_BY_ID.sfx_wpn_pulse_laser),
  );
  const bedStack = PRESSURE_MIX.bedBaseGain + PRESSURE_MIX.bedGain + PRESSURE_MIX.subGain
    + 0.136 /* tether hum cap */ + 0.055 /* overload */ + 0.075 /* spool */;
  const worstFeed = 3 * voicePeak + bedStack;
  const masterReferred = worstFeed * combatFaderMax * masterTarget;
  assert.ok(masterReferred > 0.4,
    `worst-case combat stack ${masterReferred.toFixed(4)} must be loud enough to be heard`);
  assert.ok(masterReferred < 1.4,
    `worst-case combat stack ${masterReferred.toFixed(4)} must not ask more of the limiter than it was set for`);
  // The pressure bed alone can never swamp the mix even at full threat.
  const bedAlone = (PRESSURE_MIX.bedBaseGain + PRESSURE_MIX.bedGain + PRESSURE_MIX.subGain) * combatFaderMax * masterTarget;
  assert.ok(bedAlone < 0.12 * masterReferred,
    `pressure bed's own ceiling ${bedAlone.toFixed(5)} stays a layer, not a wall`);
});

test('default sliders are unity', () => {
  const h = boot();
  frame(h, 6);
  const NODE = {
    master: 'masterGain', engine: 'engineBus', ambient: 'ambientBus', combat: 'combatBus',
    ui: 'uiBus', comms: 'commsBus', music: 'musicBus', alarm: 'alarmBus', voice: 'voiceBus', world: 'worldBus',
  };
  const EFFECTS = ['engine', 'ambient', 'world', 'combat', 'ui', 'comms', 'alarm'];
  const level = (bus) => h.rt[NODE[bus]].gain.value;
  // The sliders a fresh profile really has, with one moved, through the live writer.
  const apply = (moved = {}) => {
    h.state.settings.audio = { ...defaultSettings().audio, ...moved };
    audio._applySettings();
  };
  const decibelsOverDefault = (bus) => 20 * Math.log10(level(bus) / MIX_BUS_LEVELS[bus]);

  assert.deepEqual(Object.keys(NODE).sort(), Object.keys(MIX_BUS_LEVELS).sort(), 'every bus is read');
  apply();
  for (const bus of Object.keys(NODE)) assert.equal(level(bus), MIX_BUS_LEVELS[bus], `${bus} at the default sliders`);
  // A profile saved without the channel keys reads each one as its default.
  h.state.settings.audio = { muted: false };
  audio._applySettings();
  for (const bus of Object.keys(NODE)) assert.equal(level(bus), MIX_BUS_LEVELS[bus], `${bus} with no saved slider`);

  // The warnings have no slider of their own: they follow Effects, checked below.
  // Near world sounds share the Ambient slider; Voice is full at its default, which is 1.
  for (const bus of Object.keys(NODE).filter((name) => name !== 'alarm')) {
    const slider = bus === 'world' ? 'ambient' : bus;
    apply({ [slider]: 0 });
    assert.equal(level(bus), 0, `${bus} slider at 0`);
    apply({ [slider]: 1 });
    const lift = bus === 'master' || bus === 'music' ? 6.02 : bus === 'voice' ? 0 : 3.01;
    assert.ok(Math.abs(decibelsOverDefault(bus) - lift) < 0.01,
      `${bus} slider at 1 is ${decibelsOverDefault(bus).toFixed(2)} dB over its default, want ${lift}`);
  }

  apply({ sfx: 0 });
  for (const bus of EFFECTS) assert.equal(level(bus), 0, `${bus} with the effects slider at 0`);
  assert.equal(level('voice'), MIX_BUS_LEVELS.voice, 'speech stays clear with the effects slider at 0');
  apply({ comms: 0 });
  assert.equal(level('voice'), 0, 'Comms at 0 closes the radio, speech included');
  apply({ sfx: 1 });
  for (const bus of EFFECTS) {
    assert.ok(Math.abs(decibelsOverDefault(bus) - 3.01) < 0.01, `${bus} with the effects slider at 1`);
  }

  // Every other bus feeds the master, so these two zeros are silence.
  apply({ muted: true });
  assert.equal(level('master'), 0, 'mute closes the master');
  assert.equal(level('music'), 0, 'mute closes the music');
});

// The loudest level a voice's gain graph asks of its bus: each envelope times the gains it feeds,
// up to the voice's own unity master.
function voicePeakAtBus(voice) {
  const peakOf = (node) => Math.max(0, ...node.gain.timeline.map((event) => event.val));
  const level = (node) => {
    const next = node._out && node._out[0];
    if (next === voice.gain) return peakOf(node);
    return next && next.gain ? peakOf(node) * level(next) : 0;
  };
  return Math.max(0, ...voice.nodes.filter((node) => node.gain && node !== voice.gain).map(level));
}

// The level each gain path of a voice reaches, in build order.
function pathLevels(voice) {
  const level = (node) => (node === voice.gain ? 1
    : Math.max(0, ...node.gain.timeline.map((event) => event.val)) * level(node._out[0]));
  return voice.nodes.filter((node) => node !== voice.gain && node.gain && node._out[0]?.gain).map(level);
}
const atLimiter = (voice, busName) => voicePeakAtBus(voice) * MIX_BUS_LEVELS[busName] * MIX_BUS_LEVELS.master;
const synthVoice = (h, recipe, peakGain, caches = {}) => playRecipe(h.ctx, recipe, h.ctx.createGain(), { peakGain }, caches);

test('no recipe asks more of the limiter than the voice ceiling, through the live synth at full call gain', () => {
  const h = boot();
  const over = [];
  for (const [id, recipe] of Object.entries(AUDIO_RECIPE_BY_ID)) {
    const voice = synthVoice(h, recipe, 1);
    assert.ok(voicePeakAtBus(voice) > 0, `${id} builds no audible voice`);
    const peak = atLimiter(voice, getBusForRecipe(recipe, id));
    if (peak > VOICE_CEILING + 1e-6) over.push(`${id} ${peak.toFixed(2)}`);
  }
  assert.deepEqual(over, []);
});

test('each gain applies once, and a voice keeps its shape at any level, so a baked replay is the live voice', () => {
  const h = boot();
  const recipeById = {
    root: { id: 'root', type: 'layered', layers: ['mid'], gainMult: 2 },
    mid: { id: 'mid', type: 'layered', layers: ['leaf'], gainMult: 3 },
    leaf: { id: 'leaf', type: 'noise_burst', gainMult: 0.5, subBass: { gain: 0.8 }, transientClick: { gain: 0.25 } },
  };
  // body = call 0.5 x 2 x 3 x 0.5; sub-bass and click sit that far under it.
  assert.deepEqual(pathLevels(synthVoice(h, recipeById.root, 0.5, { recipeById })).map((v) => +v.toFixed(6)),
    [1.5, 1.2, 0.375]);
  // A bake is the unit render scaled by one gain, so every path must be linear in the call's peak.
  for (const id of ['sfx_explosion_large', 'sfx_player_death', 'sfx_wpn_railgun', 'sfx.tetherLatch', 'sfx_power_bomb_signature']) {
    const unit = pathLevels(synthVoice(h, AUDIO_RECIPE_BY_ID[id], 1));
    const quiet = pathLevels(synthVoice(h, AUDIO_RECIPE_BY_ID[id], 0.3));
    assert.equal(quiet.length, unit.length, id);
    quiet.forEach((level, i) => assert.ok(Math.abs(level - 0.3 * unit[i]) < 1e-6, `${id} path ${i}`));
  }
});

// Loudest 400 ms, K-weighted (BS.1770: a 4 dB shelf over 1.5 kHz, then a 38 Hz high-pass).
function loudestDb(pcm, rate) {
  const run = (x, b0, b1, b2, a0, a1, a2) => {
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) {
      y[i] = (b0 * x[i] + b1 * (x[i - 1] || 0) + b2 * (x[i - 2] || 0) - a1 * (y[i - 1] || 0) - a2 * (y[i - 2] || 0)) / a0;
    }
    return y;
  };
  const A = 10 ** (4 / 40);
  const ws = 2 * Math.PI * 1500 / rate, cs = Math.cos(ws), k = Math.sqrt(2 * A) * Math.sin(ws);
  const shelved = run(pcm,
    A * ((A + 1) + (A - 1) * cs + k), -2 * A * ((A - 1) + (A + 1) * cs), A * ((A + 1) + (A - 1) * cs - k),
    (A + 1) - (A - 1) * cs + k, 2 * ((A - 1) - (A + 1) * cs), (A + 1) - (A - 1) * cs - k);
  const wh = 2 * Math.PI * 38 / rate, ch = Math.cos(wh), al = Math.sin(wh);
  const weighted = run(shelved, (1 + ch) / 2, -(1 + ch), (1 + ch) / 2, 1 + al, -2 * ch, 1 - al);
  const window = Math.round(rate * 0.4);
  let sum = 0, best = 0;
  for (let i = 0; i < weighted.length; i++) {
    sum += weighted[i] ** 2 - (i >= window ? weighted[i - window] ** 2 : 0);
    best = Math.max(best, sum / window);
  }
  return 10 * Math.log10(best);
}

test('a large explosion is as loud before its sample has loaded as after', () => {
  const h = boot();
  frame(h, 6);
  const recipe = AUDIO_RECIPE_BY_ID.sfx_explosion_large;
  const wav = readFileSync(new URL('../assets/audio/explosion/exp_large.wav', import.meta.url));
  const rate = wav.readUInt32LE(24);
  const sample = Float32Array.from({ length: (wav.length - 44) / 2 }, (_, i) => wav.readInt16LE(44 + i * 2) / 32768);
  const store = { acquire: () => ({ duration: sample.length / rate }), setContext() {}, prefetchTier() {}, dispose() {} };
  // synth.js plays white noise whatever colour a recipe names, so the render does too.
  const white = Object.fromEntries(Object.entries(AUDIO_RECIPE_BY_ID).map(([id, r]) => [id, { ...r, noiseColor: 'white' }]));
  // The live play() picks the synth peak and the sample gain; render what it picked.
  const heard = (samples) => {
    frame(h, 240);
    h.rt._samples = samples;
    const voice = audio.play('sfx_explosion_large');
    assert.ok(voice, 'the live path admits the blast');
    const pcm = renderRecipePcmOffline(white.sfx_explosion_large, white,
      { sampleRate: rate, peakGain: voice.callGain / recipe.gainMult }).pcm;
    const gain = voice.subVoices.find((sub) => sub.sampleLayer)?.gain.gain.value || 0;
    assert.equal(gain > 0, !!samples, 'the sample layer rides only a loaded sample');
    for (let i = 0; i < sample.length && i < pcm.length; i++) pcm[i] += sample[i] * gain;
    return loudestDb(pcm, rate);
  };
  const before = heard(null);
  const loaded = heard(store);
  // A ram swaps in a material sample: that one keeps its own level.
  frame(h, 240);
  const ram = audio.play('sfx_explosion_large', { ladderId: 'ladder_station_heavy' });
  const binding = resolveLadderBinding('ladder_station_heavy');
  const call = ram.callGain / recipe.gainMult / (1 - binding.share) / recipe.materialSynthMult;
  const clang = ram.subVoices.find((sub) => sub.sampleLayer).gain.gain.value;
  assert.ok(Math.abs(clang - call * binding.share * binding.gain) < 1e-6, `the clang asks ${clang.toFixed(3)}`);
  // And the synth under it did not thin out when the blast's own body was levelled.
  const under = recipe.gainMult * recipe.materialSynthMult;
  assert.ok(under > 4.5, `the synth under a ram weighs ${under.toFixed(2)}`);
  assert.ok(Math.abs(loaded - before) <= 1.5, `before ${before.toFixed(1)} dB, after ${loaded.toFixed(1)} dB`);
});

test('the death blast stays the biggest voice there is, under the ceiling on every death', () => {
  const h = boot();
  frame(h, 6);
  const die = () => {
    h.bus.emit('player:death', {});
    return h.rt.voices.filter((voice) => voice.recipeId === 'sfx_player_death').at(-1);
  };
  const first = die();
  assert.ok(first, 'the live death event plays the blast');
  assert.ok(atLimiter(first, 'combat') <= VOICE_CEILING + 1e-6, `first death asks ${atLimiter(first, 'combat').toFixed(2)}`);
  const large = synthVoice(h, AUDIO_RECIPE_BY_ID.sfx_explosion_large, audioRecipeBasePeak(AUDIO_RECIPE_BY_ID.sfx_explosion_large));
  assert.ok(atLimiter(first, 'combat') > atLimiter(large, 'combat'), 'bigger than a large explosion');
  // A later death may replay its bake: one gain over the unit render, so it lands where the live one did.
  h.rt._bakeDisabled = false;
  h.rt._bakeCache = new Map([['sfx_player_death', { status: 'ready', buffer: { duration: 2, length: 88200 }, bytes: 0, lastUse: 0 }]]);
  const second = die();
  assert.ok(second._bakedShell, 'the second death replays its bake');
  assert.ok(Math.abs(second.subVoices[0].gain.gain.value - first.callGain / AUDIO_RECIPE_BY_ID.sfx_player_death.gainMult) < 1e-6,
    'at the live peak');
});

test('low-shield and low-hull warnings ride the Effects slider and sit over the fight', () => {
  const h = boot();
  h.state.mode = 'flight';
  const player = h.state.entities.get(1);
  player.shield = 10;
  player.hull = 15;
  const made = [];
  const createGain = h.ctx.createGain.bind(h.ctx);
  h.ctx.createGain = () => { const node = createGain(); made.push(node); return node; };
  frame(h, 30);
  const beeps = made.filter((node) => node._out[0] === h.rt.alarmBus);
  assert.ok(beeps.length >= 2, 'both live warnings beep into the warning bus');
  const loudest = beeps.map((node) => Math.max(...node.gain.timeline.map((event) => event.val)));
  const together = (Math.max(...loudest) + Math.min(...loudest)) * h.rt.alarmBus.gain.value * MIX_BUS_LEVELS.master;
  assert.ok(together > 0.3 && together < VOICE_CEILING, `both warnings at once ask ${together.toFixed(2)}`);
  h.state.settings.audio.sfx = 0;
  frame(h, 6);
  assert.equal(h.rt.alarmBus.gain.value, 0, 'Effects at 0 silences the warnings');
});

test('room echoes follow the Effects and Combat sliders', () => {
  const blast = (moved) => {
    const h = boot();
    Object.assign(h.state.settings.audio, moved);
    audio._applySettings();
    frame(h, 6);
    h.bus.emit('player:death', {});
    return h.rt.voices.find((voice) => voice.recipeId === 'sfx_player_death')._reverbSend;
  };
  const atDefault = blast({}).gain.value;
  assert.ok(atDefault > 0, 'the blast has its echo at the default sliders');
  assert.ok(Math.abs(blast({ combat: 1 }).gain.value / atDefault - 1.414) < 0.001);
  assert.equal(blast({ sfx: 0 }), undefined, 'no echo with Effects at 0');
  assert.equal(blast({ combat: 0 }), undefined, 'no echo with Combat at 0');
});

test('the hull-breach rumble follows the sliders and sits over the combat bed', () => {
  const h = boot();
  h.state.mode = 'flight';
  h.state.entities.get(1).hull = 15;
  h.state.entityList.push(hostile(2, 200, 0));
  h.state.entities.set(2, h.state.entityList.at(-1));
  h.bus.emit('combat:damage', { isPlayer: true, hullDamage: 10, pos: { x: 20, z: 0 } });
  frame(h, 90);
  const bed = h.rt._breachBed;
  assert.ok(bed, 'the live hull poller opened the rumble');
  assert.equal(bed.noiseGain._out[0], h.rt.breachBus);
  assert.equal(bed.subGain._out[0], h.rt.breachBus);
  const heard = () => bed.noiseGain.gain.value * h.rt.breachBus.gain.value * h.rt.masterGain.gain.value;
  const combatBed = (PRESSURE_MIX.bedBaseGain + PRESSURE_MIX.bedGain) * h.rt.combatBus.gain.value * h.rt.masterGain.gain.value;
  assert.ok(heard() > combatBed, `rumble ${heard().toFixed(3)} over the full-threat bed ${combatBed.toFixed(3)}`);
  assert.ok(Math.abs(h.rt.breachBus.gain.value - HULL_BREACH_MIX.busLevel) < 1e-6, 'default sliders are the bus level');
  for (const slider of ['master', 'sfx', 'ambient']) {
    const was = h.state.settings.audio[slider];
    h.state.settings.audio[slider] = was / 2;
    const full = heard();
    frame(h, 6);
    assert.ok(heard() < full * 0.6, `${slider} at half lowers the rumble`);
    h.state.settings.audio[slider] = 0;
    frame(h, 6);
    assert.equal(heard(), 0, `${slider} at 0 silences the rumble`);
    h.state.settings.audio[slider] = was;
    frame(h, 6);
  }
});

test('dragging a slider while paused does not let the music back in', () => {
  const h = boot();
  frame(h, 6);
  h.bus.emit('sim:pause', {});
  frame(h, 6);
  h.state.settings.audio.engine = 0.5;
  h.bus.emit('settings:changed', { section: 'audio' });
  assert.equal(h.rt.musicBus.gain.value, 0);
});

test('idle frames do no allocation-class work: zero node creation, bounded ledger', () => {
  const h = boot();
  frame(h, 180); // warm: beds, band graph, ledger ring all allocate once
  const created = { ...h.ctx.created };
  const ledgerBefore = h.rt._mixLedger.n;

  frame(h, 60); // one quiet second
  const delta = {
    gain: h.ctx.created.gain - created.gain,
    osc: h.ctx.created.osc - created.osc,
    filter: h.ctx.created.filter - created.filter,
    source: h.ctx.created.source - created.source,
    panner: h.ctx.created.panner - created.panner,
  };
  for (const [kind, n] of Object.entries(delta)) {
    assert.equal(n, 0, `idle frame created ${n} ${kind} node(s) — the frame path must not allocate`);
  }
  // Ledger cadence is real but bounded: ~4 entries per second, never unbounded growth.
  const ledgerDelta = h.rt._mixLedger.n - ledgerBefore;
  assert.ok(ledgerDelta >= 3 && ledgerDelta <= 6, `ledger cadence ~4 Hz, got ${ledgerDelta}/s`);
  assert.ok(h.rt._mixLedger.n <= PRESSURE_MIX.ledgerCap, 'ledger ring is bounded');
});

// The music sequencer re-arms a lookahead setTimeout; release it so the process can exit.
after(() => { try { audio.destroy(); } catch (_) {} });

test('mining beam keeps its authored level as its target moves and releases on stop', () => {
  const h = boot();
  h.state.mode = 'flight';
  const rock = { id: 2, type: 'asteroid', alive: true, pos: { x: 15, z: 0 }, activity: { pinnedExact: true } };
  h.state.entities.set(2, rock);
  h.bus.emit('mining:start', { minerId: 1, targetId: 2, position: rock.pos });
  const voice = h.rt.loops.mining;
  assert.ok(voice, 'the live mining event starts a loop');
  audio._applyLoopPosition(voice, h.rt, h.state.entities, { x: 0, z: 0 }, h.ctx.currentTime);
  assert.equal(voice.gain.gain.value, 1, 'nearby target must not apply the recipe gain twice');
  rock.pos.x = 300;
  audio._applyLoopPosition(voice, h.rt, h.state.entities, { x: 0, z: 0 }, h.ctx.currentTime);
  assert.ok(voice.gain.gain.value > 0 && voice.gain.gain.value < 1, 'distance attenuates the same voice');
  h.bus.emit('mining:stop', { minerId: 1, targetId: 2 });
  assert.equal(h.rt.loops.mining, undefined);
  assert.equal(voice._stopped, true);
});
