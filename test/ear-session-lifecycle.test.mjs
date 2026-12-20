import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { audio, killVoiceAdmitted, resolveCollisionCue } from '../src/audio/audioSystem.js';
import { createBandBedRuntime } from '../src/audio/bandBeds.js';
import { mountSectorBeds } from '../src/audio/sectorScoreBeds.js';
import { bandRadio } from '../src/systems/bandRadio.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { admitWeakPointVoice } from '../src/audio/combatVerbCues.js';
import { audioSessionGeneration } from '../src/audio/sessionVoices.js';
import { admitEarCue, admitAftermathHush } from '../src/audio/combatFeedbackEar.js';
import { TABLE_HEARING_FAR_WU } from '../src/render/tabletopPolicy.js';

function wire() {
  const state = createGameState(4242), bus = createBus(), host = { ...audio };
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 } });
  host.init({ state, bus, helpers: {} });
  const played = [], hushes = [];
  host.play = (id, options) => { played.push({ id, options }); return { id }; };
  host._triggerHush = options => hushes.push(options);
  return { state, bus, host, played, hushes };
}

test('new runs and loaded saves rearm feedback before their clocks catch up to the old run', () => {
  for (const boundary of ['game:new', 'game:newGame', 'save:loaded', 'game:exitToMenu']) {
    const { state, bus, played, hushes } = wire();
    state.tick = 36000; state.simTime = 600;
    bus.emit('danger:miningNoise', { level: 1, threshold: 0.5 });
    bus.emit('cloak:burned', { entityId: 1, x: 0, z: 0 });
    bus.emit('barkDirector:silence', { until: 610 });
    assert.equal(played.length, 2);
    assert.equal(hushes.length, 1);
    bus.emit(boundary, {});
    state.tick = 1; state.simTime = 1 / 60;
    const before = played.length;
    bus.emit('danger:miningNoise', { level: 1, threshold: 0.5 });
    bus.emit('cloak:burned', { entityId: 1, x: 0, z: 0 });
    bus.emit('barkDirector:silence', { until: 10 });
    assert.equal(played.length - before, 2, boundary);
    assert.equal(hushes.length, 2, boundary);
  }
});

// FX-22 (sessionVoices): one boundary cancels scheduled, active and looping
// voices, drops queued bark notices, rearms cooldowns and restarts transient
// music — while the unlocked device (rt.ctx) and settings preferences survive.
test('FX-22: a boundary cancels old voices/notices and rearms cooldowns, keeping device and prefs', () => {
  const { state, bus, host } = wire();
  const rt = host.rt;
  const ctxBefore = rt.ctx;
  const settingsBefore = state.settings;
  const genBefore = rt._sessionGen || 0;

  const stopped = [], faded = [], ended = [];
  host._stopVoiceNow = v => stopped.push(v);
  host._fadeOutVoice = v => { faded.push(v); v._stopped = true; };
  host._endLoopVoice = v => ended.push(v);

  const pending = { id: 'pending' }, active = { id: 'active' }, loop = { id: 'loop' };
  rt._pendingVoices.push(pending);
  rt.voices.push(active);
  rt.loops.beam_9 = loop;
  rt.loopVoices.push(loop);
  rt._pendingBarkVoices = new Map([[7, { payload: { voiceId: 7 } }]]);
  rt._pendingBarkCaptions = [{ at: 0, text: 'stale', opts: {} }];
  rt._signatureLastAt = { 'sfx.x': 9999 };
  // FX-22 R2: recycled-id admit books stamped on the outgoing sim clock.
  rt._killAdmit = { 7: 999999 };
  rt._weakPointAdmit = { 9: 999999 };
  rt.musicState = 'combat';
  rt._pendingState = 'combat';

  bus.emit('game:newGame', {});

  assert.equal(stopped.includes(pending), true, 'scheduled voice cancelled, never starts');
  assert.equal(rt._pendingVoices.length, 0);
  assert.equal(faded.includes(active), true, 'active voice faded out at the boundary');
  assert.equal(rt.voices.length, 0);
  assert.equal(rt._dyingVoices.includes(active), true, 'faded voice kept only for GC disposal');
  assert.equal(ended.includes(loop), true, 'sustained loop released');
  assert.equal(rt.loops.beam_9, undefined);
  assert.equal(rt._pendingBarkVoices.size, 0, 'queued bark dropped');
  assert.equal(rt._pendingBarkCaptions.length, 0, 'queued caption dropped');
  assert.equal(Object.keys(rt._signatureLastAt).length, 0, 'cooldowns rearmed');
  assert.equal(rt._killAdmit, null, 'kill admit book rearmed');
  assert.equal(rt._weakPointAdmit, null, 'weak-point admit book rearmed');
  // Recycled ids admit on the new session's near-zero clocks (lazy-create as callers do).
  assert.equal(killVoiceAdmitted(rt._killAdmit || (rt._killAdmit = Object.create(null)), 7, 0), true);
  assert.equal(admitWeakPointVoice(rt._weakPointAdmit || (rt._weakPointAdmit = Object.create(null)), 9, 0), true);
  assert.equal(rt.musicState, 'calm', 'transient music restarts fresh');
  assert.equal(rt._pendingState, null);
  assert.ok((rt._sessionGen || 0) > genBefore, 'session generation advanced');
  assert.equal(rt.ctx, ctxBefore, 'unlocked device reused, never rebuilt');
  assert.equal(state.settings, settingsBefore, 'preferences untouched');
});

// FX-22 R2: cruise desire after a save/sector boundary derives from the restored
// state — a docked load cannot resurrect the cruise loop, a mid-cruise restore
// keeps it, and the new-game path still clears it outright.
test('FX-22 R2: cruise desire derives from restored state at a save boundary', () => {
  let w = wire();
  w.host.rt._wantCruise = true;
  w.state.player.cruise = { phase: 'docked' };
  w.bus.emit('save:loaded', {});
  assert.equal(w.host.rt._wantCruise, false, 'docked restore drops stale cruise desire');

  w = wire();
  w.host.rt._wantCruise = true;
  w.state.player.cruise = { phase: 'cruising' };
  w.bus.emit('save:loaded', {});
  assert.equal(w.host.rt._wantCruise, true, 'mid-cruise restore keeps the hum desire');

  w = wire();
  w.host.rt._wantCruise = true;
  w.state.player.cruise = { phase: 'cruising' };
  w.bus.emit('game:newGame', {});
  assert.equal(w.host.rt._wantCruise, false, 'new game never inherits cruise desire');
});

// FX-22 R3 (N3): death bumps the session generation FIRST, so a cold-buffer
// bark/instructor continuation captured before the lethal tick drops instead of
// scheduling into the death cam. The death block mirrors the boundary's
// instructor 4 fields + 2 comms windows explicitly; the boundary's duck/squelch
// envelopes and _commsContext are deliberate same-run survivors (decaying
// envelopes), not mirrored. Driven through the live player:death route.
// Guard-drop end-to-end is pinned separately in R3b via the real closures.
test('FX-22 R3: death drops pre-death continuations and clears comms/instructor windows', async () => {
  const { bus, host, played } = wire();
  const rt = host.rt;
  const genBefore = audioSessionGeneration(rt);
  rt._commsChatterUntilS = 999;
  rt._commsImmediateUntilS = 999;
  host._instructorLastText = 'old line';
  host._instructorLastAtS = 42;
  host._instructorClearAt = 123;
  let continued = false;
  const staleChain = Promise.resolve().then(() => {
    if (audioSessionGeneration(rt) !== genBefore) return;
    continued = true;
    host.play('sfx_stale_bark', {});
  });
  host._instructorChain = staleChain;

  bus.emit('player:death', {});
  await staleChain;
  await Promise.resolve();

  assert.ok(audioSessionGeneration(rt) > genBefore, 'generation advanced at death');
  assert.equal(rt._commsChatterUntilS, 0);
  assert.equal(rt._commsImmediateUntilS, 0);
  assert.equal(host._instructorLastText, '');
  assert.equal(host._instructorLastAtS, -Infinity);
  assert.equal(host._instructorClearAt, -Infinity);
  assert.notEqual(host._instructorChain, staleChain, 'instructor chain replaced');
  assert.equal(continued, false, 'pre-death continuation dropped on stale generation');
  assert.equal(played.some(c => c.id === 'sfx_stale_bark'), false);
  assert.ok(played.some(c => c.id === 'sfx_death_sting'), 'death sting still plays after the bump');
});

// FX-22 R3b (N2): real closures, not a capture pattern. Instructor: a suspended
// stub ctx still chains the schedule microtask (bufferPromise resolves null);
// the synchronous death bump precedes it, so the REAL _onInstructorVoice
// continuation must drop at its generation guard before writing _instructorClearAt
// or playing. Bark: a running stub ctx with createBuffer takes the bounded
// cold-buffer wait (worker absent in Node → resolves null); the sync death bump
// likewise precedes the continuation inside _scheduleBarkVoice's guard.
test('FX-22 R3b: real instructor/bark continuations captured before death drop at their guards', async () => {
  // Instructor half.
  let w = wire();
  w.host.rt.ctx = { currentTime: 0, state: 'suspended' };
  w.bus.emit('tutorial:say', { text: 'Hold thrust to fly.' });
  const preDeathChain = w.host._instructorChain;
  w.bus.emit('player:death', {});
  await preDeathChain;
  await Promise.resolve();
  assert.equal(w.played.some(c => c.id === 'sfx_bark_radio'), false, 'instructor body dropped');
  assert.equal(w.played.some(c => c.id === 'sfx_comms_key_click'), false, 'instructor key click dropped');
  assert.equal(w.host._instructorClearAt, -Infinity, 'guard dropped before clearAt write');

  // Bark half.
  w = wire();
  w.host.rt.ctx = { currentTime: 0, state: 'running', createBuffer: () => ({}) };
  w.bus.emit('barkDirector:voice', { situation: 'patrol-greeting' });
  w.bus.emit('player:death', {});
  await new Promise(r => setTimeout(r, 300));
  assert.equal(w.played.some(c => c.id === 'sfx_bark_radio'), false, 'bark body dropped');
  assert.equal(w.played.some(c => c.id === 'sfx_comms_key_click'), false, 'bark key click dropped');
  assert.equal(w.host.rt._pendingVoices.length, 0, 'no pending voice created after death');
  assert.ok(w.played.some(c => c.id === 'sfx_death_sting'), 'death sting still plays');
});

// ---------------------------------------------------------------------------
// FX-22 — quit and restart through the live bus, with the real play(), loop and bark paths.
// Only Web Audio is a mock: every source logs when it was told to start and stop, so "never
// sounds" is read off the audio clock. What a speaker emits cannot be observed here.
// ---------------------------------------------------------------------------
function unlockedEar(audioSettings = {}) {
  const param = () => ({ value: 0, cancelScheduledValues() {}, setValueAtTime() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(),
    playbackRate: param(), connect() {}, disconnect() {} });
  const sources = [];
  const source = () => {
    const s = { ...node(), startedAt: null, lastStop: Infinity,
      start(t = 0) { s.startedAt = t; }, stop(t = 0) { s.lastStop = t; } };
    sources.push(s);
    return s;
  };
  const state = createGameState(4242), bus = createBus(), host = { ...audio };
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 }, rot: 0 });
  state.settings = { ...state.settings,
    audio: { ...(state.settings && state.settings.audio), muted: false, master: 0.41, ...audioSettings } };
  host.init({ state, bus, helpers: {} });
  const ctx = { currentTime: 1, state: 'running', sampleRate: 1000,
    createGain: node, createBiquadFilter: node, createStereoPanner: node, createWaveShaper: node,
    createOscillator: source, createBufferSource: source,
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, sampleRate, getChannelData(i) { return data[i]; } };
    },
    close() { this.state = 'closed'; return Promise.resolve(); } };
  Object.assign(host.rt, { ctx, sfxBus: node(), combatBus: node(), uiBus: node(),
    ambientBus: node(), engineBus: node(), commsBus: node(), _samples: null, _bakeDisabled: true });
  const heard = [];
  host.play = (id, options) => {
    const voice = audio.play.call(host, id, options);
    if (voice) heard.push(id);
    return voice;
  };
  const hum = () => {
    bus.emit('hazard:totemHum', { coilId: 7, on: true, recipeId: 'sfx_hazard_coil_hum',
      gain: 0.5, position: { x: 30, z: 0 } });
    return host.rt.loops.sustained_hazard_totem_7;
  };
  const barks = () => heard.filter((id) => id === 'sfx_bark_radio').length;
  return { state, bus, host, rt: host.rt, ctx, sources, heard, hum, barks };
}
const bufferWait = () => new Promise((resolve) => setTimeout(resolve, 300));

test('FX-22: quit mid-loop with a notice pending, restart with the same ids: the old run is silent and the new cue sounds once', async () => {
  const { state, bus, host, rt, ctx, sources, hum, barks } = unlockedEar();
  try {
    const oldHum = hum();
    assert.ok(oldHum, 'the old run has a loop sounding');
    bus.emit('barkDirector:voice', { voiceId: 5, situation: 'patrol-greeting' });
    bus.emit('voice:surface', { id: 5 });
    await bufferWait();
    assert.equal(barks(), 1, 'one notice is scheduled on the audio clock');
    assert.ok(rt._pendingVoices.length > 0, 'and its body has not started yet');
    bus.emit('barkDirector:voice', { voiceId: 7, situation: 'patrol-greeting' });
    assert.equal(rt._pendingBarkVoices.size, 1, 'a second notice waits for its turn');
    bus.emit('barkDirector:voice', { situation: 'warn' }); // a third is waiting on its voice buffer
    const oldSources = sources.slice();
    const settings = state.settings, before = structuredClone(state.settings.audio);

    bus.emit('game:exitToMenu', {});
    bus.emit('game:new', {});
    bus.emit('game:newGame', {});

    assert.equal(oldHum._stopped, true);
    assert.equal(rt.loops.sustained_hazard_totem_7, undefined, 'the loop key is free again');
    for (const s of oldSources) {
      assert.ok(s.lastStop <= ctx.currentTime + 1, 'every old source has a stop on the clock');
    }
    const scheduled = oldSources.filter((s) => s.startedAt > ctx.currentTime + 0.05);
    assert.ok(scheduled.length > 0, 'the old run had sources scheduled ahead');
    for (const s of scheduled) assert.ok(s.lastStop <= s.startedAt, 'stopped before it could start');

    const minted = sources.length;
    bus.emit('voice:surface', { id: 7 }); // the old notice's turn arrives in the new run
    await bufferWait();
    assert.equal(barks(), 1, 'neither the queued nor the buffering notice speaks in the new run');
    assert.equal(sources.length, minted, 'the old run builds no further sound');

    assert.equal(rt.ctx, ctx, 'the unlocked context is reused');
    assert.equal(ctx.state, 'running');
    assert.equal(state.settings, settings);
    assert.deepEqual(state.settings.audio, before, 'volume and mute are untouched');

    // Same coil id, same voice id: this is the new run's own sound.
    const newHum = hum();
    assert.ok(newHum && newHum !== oldHum, 'the recycled id starts a fresh loop');
    assert.notEqual(newHum._stopped, true);
    bus.emit('barkDirector:voice', { voiceId: 7, situation: 'patrol-greeting' });
    bus.emit('voice:surface', { id: 7 });
    await bufferWait();
    assert.equal(barks(), 2, 'the new notice speaks exactly once');
  } finally { host.destroy(); }
});

test('FX-22: a muted player stays muted across the boundary', () => {
  const { state, bus, host, sources, hum } = unlockedEar({ muted: true });
  try {
    for (const event of ['game:exitToMenu', 'game:new', 'game:newGame']) bus.emit(event, {});
    assert.equal(state.settings.audio.muted, true);
    assert.equal(host.play('sfx_ui_click', {}), null);
    assert.equal(sources.length, 0);
    state.settings.audio.muted = false;
    assert.ok(hum(), 'unmuting in the new run is heard on the same context');
  } finally { host.destroy(); }
});

test('FX-22: overlapping new-game and exit events replace the session once', () => {
  const { bus, host, rt, hum } = unlockedEar();
  try {
    const start = audioSessionGeneration(rt);
    bus.emit('game:new', {});
    assert.equal(audioSessionGeneration(rt), start + 1);
    const click = host.play('sfx_ui_click', {});
    assert.ok(click);
    bus.emit('game:newGame', {});
    assert.equal(audioSessionGeneration(rt), start + 1, 'the alias does not replace again');
    assert.ok(rt.voices.includes(click) && !click._stopped, 'and does not cut the launch click');

    bus.emit('game:exitToMenu', {});
    bus.emit('game:exitToMenu', {});
    assert.equal(audioSessionGeneration(rt), start + 2, 'a repeated exit is one boundary');

    // The duplicate is only free when the outgoing world stayed quiet in between.
    bus.emit('game:new', {});
    const straggler = hum();
    assert.ok(straggler);
    bus.emit('game:newGame', {});
    assert.equal(straggler._stopped, true, 'a straggler never rides the alias into the new run');
    assert.equal(rt.loops.sustained_hazard_totem_7, undefined);

    // A second New Game is a real boundary, not a duplicate of the first.
    const second = audioSessionGeneration(rt);
    bus.emit('game:new', {});
    assert.equal(audioSessionGeneration(rt), second + 1);
  } finally { host.destroy(); }
});

test('FX-22: the rope refusal speaks on the new run\'s first ticks', () => {
  const { state, bus, played } = wire();
  const denials = () => played.filter((c) => c.options && c.options.refusalSource === 'latchDenied').length;
  state.tick = 36000;
  bus.emit('tether:latchDenied', { reason: 'range' });
  bus.emit('tether:latchDenied', { reason: 'range' });
  assert.equal(denials(), 1, 'the cooldown holds inside one run');
  bus.emit('game:new', {});
  bus.emit('game:newGame', {});
  state.tick = 3;
  bus.emit('tether:latchDenied', { reason: 'range' });
  assert.equal(denials(), 2, 'the old run\'s tick stamp does not mute the new run');
});

test('FX-22: the arrival whoosh crosses the sector boundary but not a new run', () => {
  const { bus, host } = wire();
  bus.emit('jump:start', {});
  bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
  assert.equal(host.rt._jumpArrivalWhoosh, true, 'a jump lands through sector:enter');
  bus.emit('game:new', {});
  assert.equal(host.rt._jumpArrivalWhoosh, false);
});

// ---------------------------------------------------------------------------
// FX-25 — who owns each voice across dock, undock, pause, mute and a new run. The bed runtime, the
// loops and play() are the real ones; a bed is "still sounding" while a source has a later stop.
// ---------------------------------------------------------------------------
function bedEar() {
  const ear = unlockedEar();
  mountSectorBeds(ear.rt, createBandBedRuntime(ear.ctx, ear.rt.ambientBus));
  const bed = ear.rt.bandBed;
  const sounding = (graph) => !!graph && graph.sources.some((s) => s.lastStop > ear.ctx.currentTime);
  return { ...ear, bed, sounding };
}
const STATION = { active: true, strength: 0.8, channelId: 'test_station', bed: { kind: 'pirate_roast' } };

test('FX-25: dock then undock hands the ambient bed over with no stale bed sounding', () => {
  const { bus, host, rt, ctx, bed, sounding } = bedEar();
  try {
    bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
    const flight = bed.activeGraph;
    assert.equal(flight && flight.profileKey, 'bed_helios', 'the place bed owns the carrier in flight');

    bus.emit('dock:docked', { stationId: 'station_test' });
    bus.emit('sim:pause', {}); // every docked screen pauses the sim
    const berth = rt.loops.stationHum;
    assert.ok(berth && !berth._stopped, 'the station hum is the berth bed');
    assert.equal(bed.activeGraph, null, 'the flight bed gave up the carrier');
    for (const s of flight.sources) {
      assert.ok(s.lastStop <= ctx.currentTime + bed.crossfadeS, 'and every source of it has a stop time');
    }
    host._applyThemeMatrix();
    assert.equal(bed.activeGraph, null, 'a theme tick behind the dock screen does not restart it');

    ctx.currentTime += bed.crossfadeS + 1;
    assert.equal(sounding(flight), false, 'the flight bed is silent for the rest of the stay');

    bus.emit('dock:undocked', {});
    bus.emit('sim:resume', {});
    assert.equal(rt.loops.stationHum, undefined, 'the berth released its hum');
    assert.equal(berth._stopped, true);
    const back = bed.activeGraph;
    assert.ok(back && back !== flight, 'a fresh bed opens on the way out');
    assert.equal(back.profileKey, 'bed_helios');
    assert.equal(sounding(back), true);
    assert.equal(sounding(flight), false, 'the bed from before the dock never comes back');
  } finally { host.destroy(); }
});

test('FX-25: a sector door crossfades one bed into the next and never stacks three', () => {
  const { bus, host, bed } = bedEar();
  try {
    bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
    const helios = bed.activeGraph;
    bus.emit('sector:enter', { sectorId: 'sector_ceres_belt' });
    const ceres = bed.activeGraph;
    assert.equal(ceres.profileKey, 'bed_ceres');
    assert.equal(bed.fadingGraph, helios, 'the old sector is the one fading');
    assert.ok(helios.sources.every((s) => Number.isFinite(s.lastStop)));
    bus.emit('sector:enter', { sectorId: 'sector_tethys_junction' });
    assert.equal(bed.activeGraph.profileKey, 'bed_tethys');
    assert.equal(bed.fadingGraph, ceres);
    assert.equal(helios.stopped, true, 'a second door cuts the older fade instead of stacking it');
  } finally { host.destroy(); }
});

test('FX-25: a station tuned behind a pause is heard on resume and dies with the run', () => {
  const { bus, host, rt, bed } = bedEar();
  try {
    bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
    bus.emit('sim:pause', {});
    bus.emit('band:bed', STATION);
    assert.equal(bed.activeGraph, null, 'nothing opens under the pause');
    bus.emit('sim:resume', {});
    const station = bed.activeGraph;
    assert.equal(station && station.profileKey, 'pirate_roast', 'the station tuned meanwhile is on air');

    bus.emit('game:new', {});
    assert.equal(bed.activeGraph, null, 'the old run leaves no bed');
    assert.ok(station.sources.every((s) => Number.isFinite(s.lastStop)));
    bus.emit('sim:pause', {});
    bus.emit('sim:resume', {});
    assert.equal(bed.activeGraph, null, 'a pause in the new run cannot bring the old station back');
    assert.equal(rt._radioBedIntent, null);
    bus.emit('sector:enter', { sectorId: 'sector_ceres_belt' });
    assert.equal(bed.activeGraph.profileKey, 'bed_ceres', 'the new run opens its own place');
  } finally { host.destroy(); }
});

test('FX-25: opening a screen after a station was lost leaves the sounding place bed alone', () => {
  const { state, bus, host, rt, ctx, bed, sounding } = bedEar();
  const radio = Object.create(bandRadio);
  try {
    Object.assign(state, { mode: 'flight', simTime: 0 });
    state.world.currentSectorId = 'sector_helios_prime';
    radio.init({ state, bus, helpers: { voice: { say: () => true } }, registry: { get: () => null } });
    radio.newGame();
    bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });

    bus.emit('band:tune', { channelId: 'concord_bulletin' });
    radio.update(0, state);
    const station = bed.activeGraph;
    assert.equal(rt._radioBedIntent.active, true, 'the receiver put the station on air');
    assert.ok(station && station.profileKey !== 'bed_helios');

    bus.emit('band:tune', { channelId: null });
    assert.equal(rt._radioBedIntent.active, false, 'the receiver reported the station gone');
    host._applyThemeMatrix(); // the theme tick gives the carrier back to the place
    const place = bed.activeGraph;
    assert.equal(place && place.profileKey, 'bed_helios');
    assert.equal(bed.fadingGraph, station);

    assert.equal(!!rt._paused, false, 'live play: the screen change is not a pause edge');
    for (let i = 0; i < 2; i++) {
      ctx.currentTime += 0.5;
      bus.emit('ui:screenTop', {});
      assert.equal(bed.activeGraph, place, 'the same place bed keeps the carrier');
      assert.equal(bed.fadingGraph, station, 'no new fade was started');
    }
    assert.ok(place.sources.every((s) => s.lastStop === Infinity), 'the place bed was never told to stop');
    assert.equal(sounding(place), true);
  } finally { radio.destroy(); host.destroy(); }
});

test('FX-25: pause releases the drive and Line voices, and resume follows the current session', () => {
  const { state, bus, host, rt } = unlockedEar();
  try {
    state.player.tether = { active: true, targetId: 9, phase: 'loaded', load: 0.9, strain: 0.9 };
    bus.emit('cruise:engaged', {});
    bus.emit('tether:nearBreak', { targetId: 9 });
    const cruise = rt.loops.cruise, strain = rt._strainVoice;
    assert.ok(cruise, 'cruise is sounding');
    assert.ok(strain, 'the strained line is sounding');

    bus.emit('sim:pause', {});
    assert.equal(cruise._stopped, true);
    assert.equal(rt.loops.cruise, undefined);
    assert.equal(strain._stopped, true);
    assert.equal(rt._strainVoice, null);
    host._syncCruiseLoop();
    assert.equal(rt.loops.cruise, undefined, 'no loop starts behind the pause');

    bus.emit('sim:resume', {});
    host._syncCruiseLoop(); // the frame's own restart step
    const resumed = rt.loops.cruise;
    assert.ok(resumed && resumed !== cruise, 'a cruise still running comes back as a new voice');

    bus.emit('sim:pause', {});
    bus.emit('game:new', {});
    bus.emit('sim:resume', {});
    host._syncCruiseLoop();
    assert.equal(rt.loops.cruise, undefined, 'a run started from the pause does not inherit the cruise');
  } finally { host.destroy(); }
});

test('FX-25: muting ends the sounding one-shot, so unmuting does not replay its tail', () => {
  const { state, bus, host, rt, ctx, hum } = unlockedEar();
  try {
    Object.assign(rt, { masterGain: ctx.createGain(), musicBus: ctx.createGain() });
    const loop = hum();
    const shot = host.play('sfx_wpn_autocannon', { gain: 0.8 });
    assert.ok(loop && shot);
    state.settings.audio.muted = true;
    bus.emit('settings:changed', { section: 'audio', key: 'muted' });
    assert.equal(shot._stopped, true);
    assert.equal(rt.voices.length, 0);
    assert.notEqual(loop._stopped, true, 'a world loop stays, so the place is there on unmute');
    assert.equal(host.play('sfx_wpn_autocannon', { gain: 0.8 }), null);
    assert.equal(rt.ctx, ctx);
  } finally { host.destroy(); }
});

test('FX-25: a boost stop, a line break and a metal strike each yield one cue', () => {
  const { state, bus, played } = wire();
  const count = (...ids) => played.filter((c) => ids.includes(c.id)).length;

  // The flight owner's own stop path publishes ship:boostStop.
  const flight = Object.assign({}, flightV3, { bus, _prevBoost: true });
  const boosting = (id) => ({ id, boost: {}, flags: { boosting: true }, _wasBoosting: true });
  const player = boosting(1);
  flight._cancelPlayerBoost(player);
  assert.equal(count('sfx_boost_whoosh'), 1, 'the boost falls off once');
  assert.equal(played.find((c) => c.id === 'sfx_boost_whoosh').options.rate, 0.62);
  flight._cancelPlayerBoost(player);
  flight._cancelPlayerBoost(boosting(2));
  assert.equal(count('sfx_boost_whoosh'), 1, 'not again once stopped, and not for another ship');

  state.tick = 100;
  bus.emit('tether:broken', { targetId: 9, attachmentId: 'a1', reason: 'overload' });
  bus.emit('tether:broke', { targetId: 9, reason: 'overload' });
  bus.emit('tether:releaseRated', { targetId: 9, classification: 'messy', deliberate: false });
  assert.equal(count('sfx.tetherSnap', 'sfx_tether_crack', 'sfx_rope_release_snap'), 1, 'one snap per break');

  const strike = { aId: 1, bId: 9, typeA: 'ship', typeB: 'ship', massA: 16, massB: 40,
    materialA: 'metal', materialB: 'metal', dp: 900, impulse: 900, pos: { x: 5, z: 0 }, tick: 100 };
  const { recipeId } = resolveCollisionCue(strike);
  const before = count(recipeId);
  bus.emit('physics:impact', strike);
  bus.emit('physics:impact', { ...strike, aId: 9, bId: 1 });
  bus.emit('physics:impact', { ...strike, tick: 101 });
  assert.equal(count(recipeId) - before, 1, 'the solver reporting one strike again is still one clang');
});

test('routed mayday is heard on the receiver even beyond physical sound range', () => {
  const { state, bus, played } = wire();
  state.tick = 10;
  const pos = { x: Math.min(1799, TABLE_HEARING_FAR_WU + 100), z: 0 };
  assert.ok(pos.x > TABLE_HEARING_FAR_WU);
  bus.emit('distress:call', { callerId: 7, routedToPlayer: true, pos });
  assert.equal(played.length, 1);
  assert.equal(played[0].id, 'sfx_wanted_alert');
  assert.equal(played[0].options.position, null);
  bus.emit('distress:call', { callerId: 8, routedToPlayer: false, pos });
  assert.equal(played.length, 1);
});

test('admission expires old entity keys while retaining every live cooldown', () => {
  const book = {};
  for (let i = 0; i < 1000; i++) assert.equal(admitEarCue(book, `mine:${i}`, 0, 8), true);
  assert.equal(admitEarCue(book, 'miningNoise', 0, 180), true);
  assert.equal(admitEarCue(book, 'newMine', 60, 8), true);
  assert.equal(book.entries.size, 2);
  assert.equal(admitEarCue(book, 'miningNoise', 60, 180), false);
  assert.equal(admitEarCue(book, 'miningNoise', 180, 180), true);
});

test('a continuing silence window extends admission without replaying its hush', () => {
  const book = {};
  assert.equal(admitAftermathHush(book, 18, 10), true);
  assert.equal(admitAftermathHush(book, 25, 17), false);
  assert.equal(admitAftermathHush(book, 30, 20), false);
  assert.equal(admitAftermathHush(book, 40, 30), true);
  assert.equal(admitAftermathHush({}, 1, 2), false);
});

test('a quick menu restart drops interim voices and can wake an idle music stem', () => {
  const { bus, host } = wire();
  const rt = host.rt;
  let resumed = 0;
  rt.stems = { A: { resumeScheduler() { resumed++; } } };
  rt._stemIdle = { A: true };
  bus.emit('game:exitToMenu', {});
  const interim = audioSessionGeneration(rt);
  bus.emit('game:newGame', {});
  assert.notEqual(audioSessionGeneration(rt), interim);
  rt.ctx = { currentTime: 1 };
  rt.stemGains = { A: { gain: { value: 0 } } };
  host._applyStemTargets({ A: 1 }, 0.1, 0);
  assert.equal(resumed, 1);
});
