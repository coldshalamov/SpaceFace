import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { audio, killVoiceAdmitted } from '../src/audio/audioSystem.js';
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
