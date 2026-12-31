// CX-181 §6 — the gatehouse door reveal is audible. The sim's own hold clock emits one
// `foundry:gate` receipt per phase at the shipped timing (FOUNDRY_GATE_LAMP_S then
// FOUNDRY_GATE_GRIND_S), and the audio owner turns each phase into its authored voice,
// positioned at the door. Routing uses a stubbed play; bearing uses a minimal fake AudioContext.
import assert from 'node:assert/strict';
import test from 'node:test';

import { RECIPES } from '../src/data/audioRecipes.js';
import { audio } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { foundryGatehouseBay } from '../src/data/foundryHall.js';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import {
  FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S, FOUNDRY_GATE_OPEN_S, behindShutGate, foundryGateHold,
} from '../src/systems/foundryGate.js';

const DT = 1 / 60;
const OPEN_PHASE_AT = FOUNDRY_GATE_LAMP_S + FOUNDRY_GATE_GRIND_S;

class FakeAudioParam {
  constructor(value = 0) { this.value = value; }
  setValueAtTime(value) { this.value = value; return this; }
  linearRampToValueAtTime(value) { this.value = value; return this; }
  exponentialRampToValueAtTime(value) { this.value = value; return this; }
  setTargetAtTime(value) { this.value = value; return this; }
  cancelScheduledValues() { return this; }
}

function fakeAudioContext() {
  const ctx = {
    currentTime: 0,
    state: 'running',
    sampleRate: 44100,
    createGain: () => ({ gain: new FakeAudioParam(1), connect() {}, disconnect() {} }),
    createOscillator: () => ({
      frequency: new FakeAudioParam(440), detune: new FakeAudioParam(0), type: 'sine',
      connect() {}, disconnect() {}, start() {}, stop() {},
    }),
    createBiquadFilter: () => ({
      frequency: new FakeAudioParam(1000), Q: new FakeAudioParam(1), type: 'lowpass',
      connect() {}, disconnect() {},
    }),
    createBufferSource: () => ({
      buffer: null, loop: false, playbackRate: new FakeAudioParam(1),
      connect() {}, disconnect() {}, start() {}, stop() {},
    }),
    createStereoPanner: () => ({ pan: new FakeAudioParam(0), connect() {}, disconnect() {} }),
    createWaveShaper: () => ({ curve: null, oversample: 'none', connect() {}, disconnect() {} }),
    createBuffer: (channels, length, sampleRate) => ({
      length, sampleRate, numberOfChannels: channels,
      getChannelData: () => new Float32Array(length),
    }),
  };
  return ctx;
}

function playableHost(s) {
  const ctx = fakeAudioContext();
  const host = Object.create(audio);
  const bus = { gain: new FakeAudioParam(1), connect() {}, disconnect() {} };
  host.state = s;
  host.state.settings = {
    audio: { muted: false },
    video: { motionReduce: true },
    accessibility: { captions: false },
  };
  host.rt = {
    ctx,
    voices: [],
    sfxBus: bus,
    engineBus: bus,
    ambientBus: bus,
    combatBus: bus,
    uiBus: bus,
    commsBus: bus,
    _nextVoiceId: 1,
    _bakeDisabled: true,
    _caches: {},
  };
  return host;
}

function state() {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 260 }, radius: 20, data: {} };
  return {
    run: {
      kind: 'survival', phase: 'active', wave: 1, arenaId: FOUNDRY_ARENA_ID,
      ruleset: SWARM_RULESET, retireToken: 1, seed: 7,
    },
    entities: new Map([[1, player]]),
    entityList: [player],
    playerId: 1,
    simTime: 0,
    input: {},
  };
}

function packEntity(door, id) {
  return {
    id, type: 'ship', alive: true, radius: 18,
    pos: { x: door.pos.x - door.normal.x * 90, z: door.pos.z - door.normal.z * 90 },
    data: { runCohort: 'survival' },
  };
}

test('a pilot rushing the lift clears the door and the Rope lock together, once for the pack', () => {
  const s = state(), bus = createBus(), events = [];
  const door = ensureFoundryHall(s).gateDoor;
  const pilot = s.entities.get(s.playerId);
  const enemies = [packEntity(door, 11), packEntity(door, 12)];
  s.entityList.push(...enemies);
  bus.on('foundry:gate', p => events.push(p.phase));
  const hold = () => enemies.map(e => foundryGateHold(s, e, {}, bus));
  assert.deepEqual(hold(), [true, true]);
  pilot.pos.x = door.pos.x + 95;
  pilot.pos.z = door.pos.z + 135;
  s.simTime = 0.33;
  hold();
  assert.deepEqual(events, ['lamp'], 'a pass behind the jamb cannot open the loaded gate');
  pilot.pos.z = door.pos.z + 24;
  s.simTime = 0.5;
  assert.deepEqual(hold(), [true, true]);
  assert.deepEqual(events, ['lamp', 'grind']);
  assert.ok(enemies.every(e => behindShutGate(s, e)));
  pilot.pos.x = door.pos.x + pilot.radius + 10;
  s.simTime = 0.67;
  assert.deepEqual(hold(), [false, false]);
  assert.ok(enemies.every(e => !behindShutGate(s, e)));
  s.simTime = FOUNDRY_GATE_OPEN_S + 0.1;
  hold();
  assert.deepEqual(events, ['lamp', 'grind', 'open']);
});

test('braking at the lift cannot rewind its motor or give a later arrival an invisible barrier', () => {
  const s = state(), bus = createBus(), events = [];
  const door = ensureFoundryHall(s).gateDoor;
  const pilot = s.entities.get(s.playerId);
  const first = packEntity(door, 11), second = packEntity(door, 12);
  s.entityList.push(first);
  bus.on('foundry:gate', p => events.push(p.phase));
  foundryGateHold(s, first, {}, bus);
  pilot.pos.x = door.pos.x + 90;
  pilot.pos.z = door.pos.z;
  s.simTime = 0.2;
  foundryGateHold(s, first, {}, bus);
  assert.equal(behindShutGate(s, first), true);
  assert.deepEqual(events, ['lamp', 'grind']);
  pilot.pos.x += 160;
  s.entityList.push(second);
  s.simTime = 0.35;
  foundryGateHold(s, second, {}, bus);
  assert.equal(behindShutGate(s, second), true);
  s.simTime = 0.86;
  for (const enemy of [first, second]) {
    foundryGateHold(s, enemy, {}, bus);
    assert.equal(behindShutGate(s, enemy), false);
  }
  assert.deepEqual(events, ['lamp', 'grind', 'open']);
});

test('the gate emits lamp, grind and open once each at the shipped door timing', () => {
  const s = state();
  const hall = ensureFoundryHall(s);
  assert.ok(hall && activeFoundryHall(s) === hall, 'the live Foundry run owns a hall');
  const door = hall.gateDoor;
  const bus = createBus();
  const events = [];
  bus.on('foundry:gate', (p) => events.push({ ...p, at: s.simTime }));
  const first = packEntity(door, 11);
  const second = packEntity(door, 12);
  assert.ok(foundryGatehouseBay(hall, first.pos.x, first.pos.z, 0));

  const out = { x: 0, z: 0 };
  for (let tick = 0; tick <= 60 * 2.5; tick++) {
    s.simTime = tick * DT;
    // Two hulls of the same pack share one door: the receipt is per door per phase, not per hull.
    foundryGateHold(s, first, out, bus);
    foundryGateHold(s, second, out, bus);
    // Every spawn and every kill hands the round a new run object; the door must not ring again for it.
    if (tick % 20 === 0) s.run = { ...s.run };
  }

  assert.deepEqual(events.map((event) => event.phase), ['lamp', 'grind', 'open']);
  const wanted = [0, FOUNDRY_GATE_LAMP_S, OPEN_PHASE_AT];
  for (let i = 0; i < events.length; i++) {
    assert.ok(Math.abs(events[i].at - wanted[i]) <= DT + 1e-9,
      `${events[i].phase} fires at the shipped timing (${events[i].at.toFixed(3)} vs ${wanted[i]})`);
    assert.equal(events[i].x, door.pos.x);
    assert.equal(events[i].z, door.pos.z);
  }
  assert.ok(OPEN_PHASE_AT < FOUNDRY_GATE_OPEN_S, 'the leaves seat before the pack may move');

  // The same round's next pack is rung in once the door has shut behind the last one.
  events.length = 0;
  s.simTime = 12;
  const later = packEntity(door, 14);
  for (let tick = 0; tick <= 60 * 2.5; tick++) {
    s.simTime = 12 + tick * DT;
    foundryGateHold(s, later, out, bus);
  }
  assert.deepEqual(events.map((event) => event.phase), ['lamp', 'grind', 'open']);

  // The next round's first pack is heard coming too.
  events.length = 0;
  s.run.wave = 2;
  const from = s.simTime;
  const third = packEntity(door, 13);
  for (let tick = 1; tick <= 60 * 2.5; tick++) {
    s.simTime = from + tick * DT;
    foundryGateHold(s, third, out, bus);
  }
  assert.deepEqual(events.map((event) => event.phase), ['lamp', 'grind', 'open']);

  // A bus-less caller (a headless sim harness) keeps the hold behaviour and emits nothing.
  const quiet = state();
  ensureFoundryHall(quiet);
  const quietDoor = activeFoundryHall(quiet).gateDoor;
  const quietEntity = packEntity(quietDoor, 21);
  assert.doesNotThrow(() => foundryGateHold(quiet, quietEntity, out));
});

test('Again rings the first gate in, even when the last run ended behind that same gate', () => {
  const s = state(), bus = createBus(), events = [];
  const door = ensureFoundryHall(s).gateDoor;
  bus.on('foundry:gate', p => events.push(p.phase));
  for (const id of [11, 12]) {
    // Again resets the same state object: a new run and new ships, on a clock that starts over.
    events.length = 0;
    s.run = { ...s.run };
    const wasp = packEntity(door, id);
    for (let tick = 1; tick <= 60 * 3; tick++) {
      s.simTime = tick * DT;
      foundryGateHold(s, wasp, {}, bus);
    }
    assert.deepEqual(events, ['lamp', 'grind', 'open'], `run with wasp ${id}`);
  }
});

test('the three receipts request the authored door voices at the door, panned screen-right', () => {
  const s = state();
  const hall = ensureFoundryHall(s);
  const door = hall.gateDoor;
  const played = [];
  const host = Object.create(audio);
  host.state = s;
  host.play = (recipeId, opts) => { played.push({ recipeId, opts }); return null; };

  for (const phase of ['lamp', 'grind', 'open', 'nonsense']) {
    host._onFoundryGate({ phase, x: door.pos.x, z: door.pos.z });
  }

  assert.deepEqual(played.map((entry) => entry.recipeId), [
    'sfx_foundry_gate_klaxon', 'sfx_foundry_gate_grind', 'sfx_foundry_gate_seat',
  ]);
  for (const entry of played) {
    assert.deepEqual(entry.opts.position, { x: door.pos.x, z: door.pos.z },
      'the cue is positioned at the door, not on the pilot');
    assert.equal(entry.opts.pan == null, true,
      `${entry.recipeId} delegates camera-frame pan to play(), no hand flip`);
    assert.equal(entry.opts.warning, true, `${entry.recipeId} stays readable under a comms squelch`);
  }

  const audibleHost = playableHost(s);
  const voice = audibleHost.play('sfx_foundry_gate_klaxon', {
    position: { x: door.pos.x, z: door.pos.z }, warning: true, gain: 0.95,
  });
  assert.ok(voice && voice._panner && voice._panner.pan.value > 0.99,
    `camera frame: the screen-right door pans positive (${voice && voice._panner && voice._panner.pan.value})`);

  const byId = new Map(RECIPES.map((recipe) => [recipe.id, recipe]));
  for (const id of ['sfx_foundry_gate_klaxon', 'sfx_foundry_gate_grind', 'sfx_foundry_gate_seat']) {
    assert.ok(byId.has(id), `${id} is an authored recipe`);
  }
  const klaxon = byId.get('sfx_foundry_gate_klaxon');
  assert.equal(klaxon.type, 'layered');
  assert.equal(klaxon.layers.length, 2, 'a two-note klaxon');
  const grind = byId.get('sfx_foundry_gate_grind');
  const env = grind.gainEnvelope;
  const seconds = env.attack + env.decay + env.release;
  assert.ok(Math.abs(seconds - FOUNDRY_GATE_GRIND_S) < 1e-9,
    `the grind is authored for the leaves' 0.9 s (${seconds})`);
});
