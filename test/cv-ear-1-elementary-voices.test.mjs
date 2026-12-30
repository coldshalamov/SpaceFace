import test from 'node:test';
import assert from 'node:assert/strict';

import { audio } from '../src/audio/audioSystem.js';
import {
  ELEMENTARY_VOICE_KEYS,
  ENGINE_SILENCE_CEILING,
  ENGINE_TIER_HZ,
  ENGINE_VOICE_THRESHOLD,
  buildElementaryVoiceGraph,
  collectElementaryConsts,
  engineTierHz,
  readPublishedThrottle,
  readTetherLoad,
  ropePitchHz,
  stepElementaryVoices,
} from '../src/audio/elementaryVoices.js';
import {
  MASSLINE_HUM_BASE_HZ,
  MASSLINE_HUM_STRAIN_HZ,
  TETHER_TONE_ATTACK_S,
  TETHER_TONE_SILENCE,
} from '../src/audio/masslineInstrument.js';
import { THROTTLE_WINDOWS } from '../src/presentation/throttleAnswer.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { localFaults, resetFaults } from '../src/core/faultLog.js';
import { createBus } from '../src/core/eventBus.js';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

// CV-EAR-1 / AQ-VOICE. Drives the shipped stepper, graph, and audio frame.
// Windows and pitches come from the published constants, not a second copy of the envelope.

const STEP = 1 / 60;

function drive(state, input, seconds) {
  let cursor = state;
  let left = seconds;
  while (left > 1e-9) {
    const dt = Math.min(STEP, left);
    cursor = stepElementaryVoices(cursor, { paused: false, flight: true, ...input, dt });
    left -= dt;
  }
  return cursor;
}

function fresh() {
  return { engineGain: 0, ropeGain: 0 };
}

function keyedConsts(graph) {
  return [
    ...collectElementaryConsts(graph.left),
    ...collectElementaryConsts(graph.right),
  ].filter((row) => ELEMENTARY_VOICE_KEYS.includes(row.key));
}

test('CV-EAR-1 three tether loads publish three rising pitches', () => {
  const low = ropePitchHz(0);
  const mid = ropePitchHz(0.5);
  const high = ropePitchHz(1);
  assert.equal(low, MASSLINE_HUM_BASE_HZ);
  assert.ok(mid > low && high > mid, 'loads 0, 0.5, 1 rise');
  assert.ok(Math.abs((high - low) - MASSLINE_HUM_STRAIN_HZ) < 0.02);

  const ducked = stepElementaryVoices(fresh(), {
    playing: true, load: 1, sidechainDuck: 0.25, priorityDuck: 0.5,
    motionReduce: true, throttle: 0, dt: STEP, flight: true, paused: false,
  });
  assert.equal(ducked.ropeHz, high, 'duck, motion, and throttle do not retune the rope');
});

test('CV-EAR-1 reduced motion quiets a live rope and never silences it', () => {
  const seconds = TETHER_TONE_ATTACK_S * 30;
  const open = drive(fresh(), { playing: true, load: 0, motionReduce: false }, seconds);
  const quiet = drive(fresh(), { playing: true, load: 0, motionReduce: true }, seconds);
  assert.ok(quiet.ropeGain > TETHER_TONE_SILENCE);
  assert.ok(quiet.ropeGain < open.ropeGain);
  assert.equal(quiet.ropeHz, open.ropeHz);
  assert.equal(quiet.ropeHz, ropePitchHz(0));
});

test('CV-EAR-1 full throttle is the engine voice inside the grown window', () => {
  assert.ok(ENGINE_VOICE_THRESHOLD >= THROTTLE_WINDOWS.loudGain * 0.5);
  assert.ok(ENGINE_VOICE_THRESHOLD < THROTTLE_WINDOWS.loudGain);
  const heard = drive(fresh(), { throttle: 1, tier: 'thrust', playing: true, load: 1 }, THROTTLE_WINDOWS.grownS);
  assert.ok(heard.engineGain >= ENGINE_VOICE_THRESHOLD);
  assert.equal(heard.engineHz, ENGINE_TIER_HZ.thrust);
  assert.equal(heard.engineHz, engineTierHz('thrust'));
  assert.equal(heard.ropeHz, ropePitchHz(1));
});

test('CV-EAR-1 zero throttle is silent inside the dark window and the first step is still a voice', () => {
  assert.ok(ENGINE_SILENCE_CEILING > 0);
  assert.ok(ENGINE_SILENCE_CEILING <= THROTTLE_WINDOWS.loudGain * 0.05);
  assert.ok(ENGINE_SILENCE_CEILING < ENGINE_VOICE_THRESHOLD);
  let voice = drive(fresh(), { throttle: 1, tier: 'thrust' }, THROTTLE_WINDOWS.cueRiseTau * 40);
  assert.ok(voice.engineGain > THROTTLE_WINDOWS.loudGain * 0.9);
  const held = voice.engineGain;
  voice = stepElementaryVoices(voice, {
    throttle: 0, tier: 'thrust', dt: STEP, flight: true, paused: false,
  });
  assert.ok(voice.engineGain > ENGINE_SILENCE_CEILING);
  assert.ok(voice.engineGain < held);
  voice = drive(voice, { throttle: 0, tier: 'thrust' }, THROTTLE_WINDOWS.darkS);
  assert.ok(voice.engineGain <= ENGINE_SILENCE_CEILING);
});

test('CV-EAR-1 half stick is between silence and full, and cruise stays a voice at zero stick', () => {
  const seconds = THROTTLE_WINDOWS.cueRiseTau * 40;
  const full = drive(fresh(), { throttle: 1, tier: 'thrust' }, seconds);
  const half = drive(fresh(), { throttle: 0.5, tier: 'thrust' }, seconds);
  assert.ok(half.engineGain > full.engineGain * 0.25);
  assert.ok(half.engineGain < full.engineGain * 0.75);
  const cruise = drive(fresh(), { throttle: 0, tier: 'cruise' }, seconds);
  assert.ok(cruise.engineGain >= ENGINE_VOICE_THRESHOLD);
  assert.equal(cruise.engineHz, ENGINE_TIER_HZ.cruise);
  const idle = drive(full, { throttle: 0, tier: 'idle' }, THROTTLE_WINDOWS.darkS);
  assert.ok(idle.engineGain <= ENGINE_SILENCE_CEILING);
  assert.equal(idle.engineHz, ENGINE_TIER_HZ.idle);
});

test('CV-EAR-1 weapons duck both voices and leave both pitches alone', () => {
  const seconds = Math.max(THROTTLE_WINDOWS.cueRiseTau, TETHER_TONE_ATTACK_S) * 40;
  const body = { throttle: 1, tier: 'thrust', playing: true, load: 0.5 };
  const open = drive(fresh(), { ...body, sidechainDuck: 1, priorityDuck: 1 }, seconds);
  const ducked = drive(fresh(), { ...body, sidechainDuck: 0.4, priorityDuck: 0.7 }, seconds);
  const swapped = drive(fresh(), { ...body, sidechainDuck: 0.7, priorityDuck: 0.4 }, seconds);
  assert.equal(ducked.duck, swapped.duck, 'the quieter weapon duck wins');
  assert.ok(ducked.duck < open.duck);
  assert.ok(ducked.heardEngine < open.heardEngine);
  assert.ok(ducked.heardRope < open.heardRope);
  assert.equal(ducked.engineHz, open.engineHz);
  assert.equal(ducked.ropeHz, open.ropeHz);
  assert.ok(Math.abs(ducked.engineGain - open.engineGain) <= open.engineGain * 0.001);
});

test('CV-EAR-1 pause and the menu hold the envelope', () => {
  const grown = drive(fresh(), { throttle: 1, tier: 'thrust' }, THROTTLE_WINDOWS.grownS);
  const paused = stepElementaryVoices(grown, {
    throttle: 1, tier: 'thrust', dt: THROTTLE_WINDOWS.grownS, paused: true, flight: true,
  });
  assert.equal(paused.engineGain, grown.engineGain);
  const menu = stepElementaryVoices(grown, {
    throttle: 1, tier: 'thrust', dt: THROTTLE_WINDOWS.grownS, paused: false, flight: false,
  });
  assert.equal(menu.engineGain, grown.engineGain);
});

test('CV-EAR-1 published throttle follows the plume sources', () => {
  const physics = 0.2;
  const stick = 0.45;
  const strafe = 0.33;
  assert.equal(readPublishedThrottle({ frame: { throttle: physics }, moveZ: 0, moveX: 0 }), physics);
  const heldStick = readPublishedThrottle({ frame: { throttle: 0 }, moveZ: stick, moveX: 0 });
  assert.ok(heldStick >= stick);
  const heldStrafe = readPublishedThrottle({ frame: { throttle: 0 }, moveZ: 0, moveX: -strafe });
  assert.ok(heldStrafe >= strafe);
  assert.equal(readPublishedThrottle({ frame: { commandedThrottle: stick }, moveZ: 0, moveX: 0 }), stick);
  assert.equal(readPublishedThrottle({ frame: { throttle: 0 }, moveZ: -1, moveX: 0 }), 0);
  assert.ok(readPublishedThrottle({ frame: { throttle: 8 }, moveZ: 4, moveX: 3 }) <= 1);
  assert.equal(readPublishedThrottle({ frame: {}, moveZ: Number.NaN, moveX: Number.NaN }), 0);
  const slack = readTetherLoad({ phase: 'slack', active: false, load: 1 });
  const loaded = readTetherLoad({ phase: 'loaded', load: 0.5 });
  assert.equal(slack.playing, false);
  assert.equal(slack.load, 0);
  assert.equal(loaded.playing, true);
  assert.ok(loaded.load > slack.load);
  assert.equal(readTetherLoad(null).playing, false);
});

test('CV-EAR-1 the elementary graph keeps one key set for both beds', () => {
  const voice = stepElementaryVoices(fresh(), {
    throttle: 1, tier: 'boost', playing: true, load: 1, sidechainDuck: 0.5, priorityDuck: 1,
    dt: THROTTLE_WINDOWS.grownS, flight: true, paused: false,
  });
  const first = buildElementaryVoiceGraph(voice);
  const second = buildElementaryVoiceGraph(voice);
  const a = keyedConsts(first).map((row) => row.key).sort();
  const b = keyedConsts(second).map((row) => row.key).sort();
  assert.deepEqual(a, [...ELEMENTARY_VOICE_KEYS].sort());
  assert.deepEqual(a, b);
  const byKey = Object.fromEntries(keyedConsts(first).map((row) => [row.key, row.value]));
  assert.equal(byKey.engHz, voice.engineHz);
  assert.equal(byKey.engGain, voice.engineGain);
  assert.equal(byKey.engDuck, voice.duck);
  assert.equal(byKey.ropeHz, voice.ropeHz);
  assert.equal(byKey.ropeGain, voice.ropeGain);
  assert.equal(byKey.ropeDuck, voice.duck);
  assert.equal(byKey.engHz, ENGINE_TIER_HZ.boost);
});

function voiceHost() {
  const host = Object.create(audio);
  host.state = {
    mode: 'menu', playerId: 3, entities: new Map([[3, { id: 3, flags: {} }]]),
    input: {}, player: {}, settings: { audio: { muted: false }, video: {} },
  };
  host.rt = {
    ctx: {
      currentTime: 1, state: 'running',
      createChannelSplitter: () => ({ connect() {}, disconnect() {} }),
      suspend() { this.state = 'suspended'; },
      resume() { this.state = 'running'; },
    },
    _contextEverRan: true,
    sidechainDuck: 1,
    _priorityDuckEngine: 1,
  };
  return host;
}

const settled = () => new Promise(resolve => setImmediate(resolve));

test('chase power reaches both engine envelopes with a centred forward axis', () => {
  const host = voiceHost();
  host.state.mode = 'flight';
  host.state.input = { moveZ: 0, moveX: 0, pitchIntent: 1 };
  host.play = () => null;
  host._setParam = () => {};
  host.rt.loops = { cruise: { gain: { gain: {} } } };
  const player = host.state.entities.get(host.state.playerId);
  const sample = () => {
    host._pushElementaryVoices(STEP);
    host._updateCruiseLoop(STEP);
    return [host.rt._elemVoice.engineGain, host.rt._cruiseGain];
  };
  player.presentationThrottle = 0.68;
  const worker = sample();
  assert.equal(host.rt._engineTier, 'thrust');
  assert.ok(worker.every(gain => gain > 0));
  host.rt._elemVoice = null;
  host.rt._cruiseGain = 0;
  player._flightFrame = { commandedThrottle: 0.68 };
  delete player.presentationThrottle;
  assert.deepEqual(sample(), worker);
  delete player._flightFrame;
  player.presentationThrottle = 0;
  const coast = sample();
  assert.equal(host.rt._engineTier, 'idle');
  assert.ok(coast.every((gain, i) => gain < worker[i]));

  host.state.input.moveZ = -1;
  assert.equal(host._resolveEngineTier(player), 'thrust');
  assert.equal(readPublishedThrottle(host.state.input, player), 0);
  player.flags.boosting = true;
  assert.equal(host._resolveEngineTier(player), 'boost');
  host.state.player.cruise = { phase: 'cruising' };
  assert.equal(host._resolveEngineTier(player), 'cruise');
  host.state.ui = { docked: true };
  player.presentationThrottle = 1;
  const docked = sample();
  assert.equal(host.rt._engineTier, 'idle');
  assert.ok(docked.every((gain, i) => gain < coast[i]));
});

test('CV-EAR-1 unlock prepares one silent graph, flight ducks both voices and pause holds them', async t => {
  const host = voiceHost();
  const renders = [];
  const load = t.mock.method(host, '_loadElementaryRenderer', async () => class {
    initialize() { return { connect() {}, disconnect() {} }; }
    render(left, right) { renders.push({ left, right }); }
  });
  host._pushElementaryVoices(STEP);
  assert.equal(load.mock.callCount(), 0, 'frames never unlock audio');
  host._onUnlockGesture();
  host._onUnlockGesture();
  await settled();
  assert.equal(load.mock.callCount(), 1);
  assert.equal(renders.length, 1);
  const gains = graph => keyedConsts(graph).filter(row => row.key.endsWith('Gain')).map(row => row.value);
  assert.deepEqual(gains(renders[0]), [0, 0, 0]);

  host.state.mode = 'flight';
  host._pushElementaryVoices(STEP);
  assert.deepEqual(gains(renders.at(-1)), [0, 0, 0], 'idle flight has not asked for either bed');
  host.state.entities.get(3)._flightFrame = { throttle: 1 };
  host.state.input.moveZ = 1;
  host.state.player.tether = { active: true, phase: 'loaded', load: 1 };
  host.rt.sidechainDuck = 0.5;
  t.mock.method(host, 'play', () => null); // separate acceleration one-shot
  host._pushElementaryVoices(THROTTLE_WINDOWS.grownS);
  const voice = host.rt._elemVoice;
  assert.ok(voice.engineGain >= ENGINE_VOICE_THRESHOLD);
  assert.ok(voice.heardEngine < voice.engineGain);
  assert.equal(voice.ropeHz, ropePitchHz(1));
  assert.equal(voice.engineHz, ENGINE_TIER_HZ.thrust);
  const pushed = Object.fromEntries(keyedConsts(renders.at(-1)).map(row => [row.key, row.value]));
  assert.equal(pushed.engGain, voice.engineGain);
  assert.equal(pushed.ropeHz, voice.ropeHz);
  assert.equal(pushed.engDuck, voice.duck);
  assert.equal(pushed.ropeDuck, voice.duck);
  assert.ok(pushed.engDuck < 1);
  assert.ok(!host.rt.engineOsc1 && !host.rt.tetherOsc);

  const count = renders.length;
  host._pushElementaryVoices(0);
  assert.equal(renders.length, count, 'unchanged voices are not resubmitted');
  const remembered = voice.engineGain;
  host.rt._paused = true;
  host._pushElementaryVoices(THROTTLE_WINDOWS.grownS);
  assert.equal(host.rt._elemVoice.engineGain, remembered, 'pause holds the envelope');
  assert.equal(renders.length, count + 1);
  assert.deepEqual(gains(renders.at(-1)), [0, 0, 0]);
  assert.equal(load.mock.callCount(), 1);
});

test('a rejected import is retried after a rest, by lifecycle recovery or by a new context, and is always reported', async t => {
  resetFaults();
  const host = voiceHost();
  let wall = 1000;
  t.mock.method(host, '_wallClockMs', () => wall);
  t.mock.method(console, 'warn', () => {});
  const load = t.mock.method(host, '_loadElementaryRenderer', async () => { throw new Error('no worklet'); });
  host.state.mode = 'flight';
  host._pushElementaryVoices(STEP);
  assert.equal(load.mock.callCount(), 0, 'even unpaused flight cannot start a worklet');
  host._onUnlockGesture();
  await settled();
  host._onUnlockGesture();
  host._resumeAudioContext(true);
  host._onOutputDeviceChange();
  host._pushElementaryVoices(STEP);
  await settled();
  assert.equal(load.mock.callCount(), 1, 'a tap, running notification, sink rebind or frame cannot hurry the retry');
  assert.equal(host.rt._elemFailed, true);
  assert.deepEqual(localFaults().map(row => [row.message, row.count]), [['no worklet', 1]]);

  host.suspendForLifecycle();
  host.resumeFromLifecycle();
  await settled();
  assert.equal(load.mock.callCount(), 2, 'foreground return retries a failed mount');
  host.rt.ctx = voiceHost().rt.ctx;
  host._onUnlockGesture();
  await settled();
  assert.equal(load.mock.callCount(), 3, 'fresh context gets its own attempt');

  for (let i = 0; i < 10; i++) {
    wall += 60000;
    host._pushElementaryVoices(STEP);
    host._pushElementaryVoices(STEP);
    await settled();
  }
  assert.equal(load.mock.callCount(), 6, 'three more tries, then this context is left alone');
  assert.equal(localFaults()[0].count, 6);
});

test('while the renderer is down the throttle and the Rope are heard on plain oscillators, and it takes over when it mounts', async t => {
  resetFaults();
  const host = voiceHost();
  let wall = 1000;
  t.mock.method(host, '_wallClockMs', () => wall);
  t.mock.method(console, 'warn', () => {});
  t.mock.method(host, 'play', () => null);
  const heard = { osc: [], gain: [] };
  const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; } });
  const node = (kind, extra) => { const n = { connect(to) { this.to = to; }, disconnect() {}, ...extra }; heard[kind]?.push(n); return n; };
  Object.assign(host.rt.ctx, {
    createGain: () => node('gain', { gain: param() }),
    createBiquadFilter: () => node('filter', { frequency: param() }),
    createOscillator: () => node('osc', { frequency: param(), start() { this.on = true; }, stop() { this.on = false; } }),
  });
  host.rt.engineBus = 'engine'; host.rt.combatBus = 'combat';
  let broken = true;
  t.mock.method(host, '_loadElementaryRenderer', async () => {
    if (broken) throw new Error('no worklet');
    return class { initialize() { return { connect() {}, disconnect() {} }; } render() {} };
  });
  host._onUnlockGesture();
  await settled();
  host.state.mode = 'flight';
  host._pushElementaryVoices(STEP);
  assert.equal(heard.osc.length, 0, 'a still ship has nothing to play');

  host.state.input.moveZ = 1;
  host.state.player.tether = { active: true, phase: 'loaded', load: 0.4 };
  for (let i = 0; i < 20; i++) host._pushElementaryVoices(STEP);
  const [engine, rope] = heard.gain;
  assert.deepEqual([engine.to, rope.to], ['engine', 'combat'], 'on their own buses, under their own sliders');
  assert.ok(engine.gain.value > 0 && rope.gain.value > 0);
  assert.equal(heard.osc[0].frequency.value, host.rt._elemVoice.engineHz);
  const slack = heard.osc[2].frequency.value;
  host.state.player.tether.load = 1;
  host._pushElementaryVoices(STEP);
  assert.ok(heard.osc[2].frequency.value > slack, 'a heavier load still sings higher');

  host.rt._paused = true;
  host._pushElementaryVoices(STEP);
  assert.equal(engine.gain.value + rope.gain.value, 0, 'a pause is quiet');
  host.rt._paused = false;
  host._pushElementaryVoices(STEP);
  assert.ok(engine.gain.value > 0);

  broken = false;
  wall += 5000;
  host._pushElementaryVoices(STEP);
  await settled();
  assert.ok(host.rt._elemNode, 'the second try mounted');
  assert.ok(heard.osc.every(o => o.on === false), 'and the stand-ins stopped');
  host._pushElementaryVoices(STEP);
  assert.equal(heard.osc.length, 4, 'nothing doubled');
});

// The real rope system, attachment authority and audio host on one bus, initialized in game order.
function towHost() {
  const ship = { id: 'p1', type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, radius: 8, mass: 16, maxSpeed: 218, flags: {} };
  const rock = { id: 'rock', type: 'asteroid', team: null, alive: true, pos: { x: 180, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, radius: 14, mass: 640, collides: true, data: { typeId: 'ast_common_rock' } };
  const state = {
    mode: 'flight', tick: 200, simTime: 200 / 60, playerId: ship.id,
    player: { heat: 0, targetId: null, tether: { active: false, targetId: null, strain: 0, load: 0,
      attachmentId: null, restLength: 0, phase: 'slack' } },
    entities: new Map([[ship.id, ship], [rock.id, rock]]), entityList: [ship, rock],
    input: { aimWorld: { x: 180, z: 0 }, aimAngle: 0, tetherMode: null,
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0 } },
    combat: null,
  };
  ensureCombatState(state);
  const bus = createBus(), catalog = createCombatCatalog();
  const helpers = { combatPhysics: {
    createAttachment: (input) => ({ id: input.attachmentId, attachmentId: input.attachmentId,
      ownerId: input.ownerId, targetId: input.targetId }),
    cutAttachment: () => true, setAttachmentReel: () => true, getAttachmentTelemetry: () => null,
  } };
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const system = Object.assign({}, tetherGameplay);
  system.init({ state, bus, helpers,
    registry: { get: (name) => (name === 'actions' || name === 'combat' ? { kernel } : null) } });
  const host = Object.create(audio), plays = [];
  host.init({ state, bus, helpers: {} });
  host.play = (id) => { plays.push(id); return { id }; };
  host.rt.ctx = { currentTime: 1, state: 'running' };
  const step = () => { buildStepSpatialQuery(state); system.update(STEP, state); host._pushElementaryVoices(STEP); };
  return { host, state, rock, attachments, plays, step };
}

test('FX-25: engaging a tow drives the Line voice through the live rope system', () => {
  const { host, state, rock, attachments, plays, step } = towHost();
  const count = (id) => plays.filter((played) => played === id).length;
  step();
  assert.equal(host.rt._elemVoice.ropeGain, 0, 'no line, no voice');

  state.input.actions.tetherFire = true;
  step();
  state.input.actions.tetherFire = false;
  const { tether } = state.player;
  assert.equal(tether.active, true, 'the rope system latched the rock');
  // Rest length runs hook to hook and the phase reads centres, so set the slack explicitly.
  rock.pos.x = tether.restLength - 5;
  step();
  assert.equal(tether.phase, 'slack');
  assert.equal(count('sfx.tetherLatch'), 1, 'one latch');
  const { ropeHz: slackHz, ropeGain: slackGain } = host.rt._elemVoice;
  assert.ok(slackGain > 0, 'the line is present as soon as it is attached');

  rock.pos.x = tether.restLength + 12; // the tow comes taut
  for (let i = 0; i < 6; i++) step();
  assert.notEqual(tether.phase, 'slack');
  assert.ok(host.rt._elemVoice.ropeHz > slackHz, 'a taut tow sings higher');
  assert.ok(host.rt._elemVoice.ropeGain > slackGain, 'and louder');

  attachments.breakAttachment(tether.attachmentId, 'entity_destroyed', rock.id);
  step();
  assert.equal(host.rt._elemVoice.ropeGain, TETHER_TONE_SILENCE, 'the voice falls within a tick of the break');
  assert.equal(count('sfx.tetherSnap') + count('sfx_tether_crack'), 1, 'one break, one snap');
});

test('FX-25: engine gain and pitch follow the current session after a replacement', () => {
  const ship = (over) => ({ id: 3, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, mass: 16, flags: {}, data: {}, _flightFrame: { throttle: 1 }, ...over });
  const host = (player) => {
    const h = Object.create(audio), bus = createBus();
    const state = { mode: 'flight', tick: 1, simTime: 1, playerId: 3, entities: new Map([[3, player]]),
      input: { moveZ: 1 }, player: {}, settings: { audio: { muted: false }, video: {} } };
    h.init({ state, bus, helpers: {} });
    h.play = () => null;
    h.rt.ctx = { currentTime: 1, state: 'running' };
    return { h, bus, state };
  };
  const { h, bus, state } = host(ship({ flags: { boosting: true } }));
  h._pushElementaryVoices(THROTTLE_WINDOWS.grownS);
  const old = { ...h.rt._elemVoice };
  assert.ok(old.engineGain > 0, 'the old run was boosting');
  const { ctx } = h.rt;

  bus.emit('game:new', {});
  assert.equal(h.rt._elemVoice, null, 'the old envelope is gone');
  assert.equal(h.rt._engineTier, 'idle');
  assert.equal(h.rt._engineIdentity, null);
  assert.equal(h.rt.ctx, ctx, 'on the same unlocked context');

  // The new run reuses the player id for a heavier ship at half stick.
  const next = () => ship({ mass: 120, _flightFrame: { throttle: 0.5 } });
  const current = next();
  state.entities = new Map([[3, current]]);
  state.input.moveZ = 0.5;
  h._pushElementaryVoices(STEP);

  const control = host(next()); // a host that never heard the old run
  control.state.input.moveZ = 0.5;
  control.h._pushElementaryVoices(STEP);
  assert.equal(h.rt._engineIdentityEntity, current, 'the voice reads the new hull');
  assert.ok(h.rt._elemVoice.engineGain > 0);
  assert.equal(h.rt._elemVoice.engineGain, control.h.rt._elemVoice.engineGain);
  assert.equal(h.rt._elemVoice.engineHz, control.h.rt._elemVoice.engineHz);
  assert.notEqual(h.rt._elemVoice.engineHz, old.engineHz);
});

test('a rejected first graph is retired without another import on the next frame', async t => {
  const host = voiceHost();
  const disconnect = t.mock.fn();
  const warn = t.mock.method(console, 'warn', () => {});
  const load = t.mock.method(host, '_loadElementaryRenderer', async () => class {
    initialize() { return { connect() {}, disconnect }; }
    async render() { throw new Error('render failed'); }
  });
  host._onUnlockGesture();
  await settled();
  host.state.mode = 'flight';
  host._pushElementaryVoices(STEP);
  assert.equal(disconnect.mock.callCount(), 1);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(load.mock.callCount(), 1);
});
