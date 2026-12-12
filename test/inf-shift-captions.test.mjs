// inf-shift-captions — SHIFT-13 (jump spool), SEED-SE-02 (mission outcomes) and
// SEED-SE-05 (WANTED heat bands) caption through the live bus events.
//
// Harness shape copied from test/audio-recipe-caption-admission.test.mjs: the Web Audio
// boundary is faked, but audio.play, recipe lookup, admission and caption dispatch are the
// production methods. Every case emits the real bus event a player route emits and asserts
// the presentation:caption lines that come back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audio, missionMomentCaption } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { captionForGameplayRecipe, JUMP_SPOOL_CAPTION_TEXT } from '../src/ui/captions.js';

function param() {
  return { value: 0, cancelScheduledValues() {}, setValueAtTime() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} };
}
function node() {
  return { gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(),
    playbackRate: param(), connect() {}, disconnect() {}, start() {}, stop() {} };
}
function ear() {
  const state = { tick: 1, simTime: 1, playerId: 1, player: { heat: 0 },
    settings: { accessibility: { captions: true }, audio: { muted: false } },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, rot: 0 }]]), entityList: [] };
  const bus = createBus(), captions = [];
  bus.on('presentation:caption', p => captions.push(p));
  const host = Object.create(audio);
  host.init({ state, bus });
  const ctx = { currentTime: 1, state: 'running', sampleRate: 1000,
    createGain: node, createOscillator: node, createBiquadFilter: node,
    createStereoPanner: node, createWaveShaper: node, createBufferSource: node,
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { sampleRate, getChannelData(i) { return data[i]; } };
    }, close() { this.state = 'closed'; return Promise.resolve(); } };
  Object.assign(host.rt, { ctx, sfxBus: node(), combatBus: node(), uiBus: node(),
    ambientBus: node(), engineBus: node(), commsBus: node(), _samples: null });
  return { host, bus, captions, state };
}

// --- SHIFT-13 · Jump: one "Drive winding up" per actual spool ---------------------------

test('SHIFT-13: jump:chargeStart captions the spool once, charge ticks never caption', () => {
  const h = ear();
  try {
    h.bus.emit('jump:chargeStart', { targetSectorId: 'ceres', via: 'gate', chargeNeeded: 30, playerId: 1 });
    h.bus.flush();
    assert.deepEqual(h.captions.map(p => p.text), ['Drive winding up.']);
    // Ticks are progress, not a new spool: no countdown prediction, no extra captions.
    h.bus.emit('jump:chargeTick', { progress: 0.5 });
    h.bus.emit('jump:chargeTick', { progress: 0.9 });
    h.bus.flush();
    assert.deepEqual(h.captions.map(p => p.text), ['Drive winding up.']);
    // A second actual spool captions again, exactly once.
    h.bus.emit('jump:chargeStart', { targetSectorId: 'helios', via: 'drive', chargeNeeded: 12, playerId: 1 });
    h.bus.flush();
    assert.deepEqual(h.captions.map(p => p.text), ['Drive winding up.', 'Drive winding up.']);
  } finally { h.host.destroy(); }
});

test('SHIFT-13: the spool voice itself stays caption-silent so the named line never doubles', () => {
  const h = ear();
  try {
    // The live presentation lane plays sfx_travel_gate_align for the spool; its generic
    // recipe caption is owned by the jump:chargeStart handler line above.
    h.bus.emit('audio:cue', { id: 'presentation.travel.gate_align' });
    h.bus.flush();
    assert.equal(h.host.rt.voices.length, 1, 'the spool voice still plays');
    assert.equal(h.captions.length, 0, 'no generic spool caption stacks on the named one');
    assert.equal(JUMP_SPOOL_CAPTION_TEXT, 'Drive winding up.');
    assert.equal(captionForGameplayRecipe('sfx_jump_charge', { category: 'cue' }).text, 'Drive winding up.');
    assert.equal(captionForGameplayRecipe('sfx_travel_gate_align', { category: 'cue' }).text, 'Drive winding up.');
  } finally { h.host.destroy(); }
});

// --- SEED-SE-02 · contract outcomes say so ----------------------------------------------

test('SEED-SE-02: accepted and completed say so in one handler-named caption each', () => {
  const cases = [
    ['mission:accepted', 'Mission accepted.'],
    ['mission:completed', 'Mission complete.'],
  ];
  for (const [event, expected] of cases) {
    const h = ear();
    try {
      h.bus.emit(event, {});
      h.bus.flush();
      assert.deepEqual(h.captions.map(p => p.text), [expected], event);
      assert.equal(h.host.rt.voices.length, 1, `${event} still plays its one voice`);
    } finally { h.host.destroy(); }
  }
});

test('SEED-SE-02: failed and expired each emit one refusal-register caption', () => {
  const cases = [
    ['mission:failed', 'Mission failed.'],
    ['mission:expired', 'Mission expired.'],
  ];
  for (const [event, expected] of cases) {
    const h = ear();
    try {
      h.bus.emit(event, {});
      h.bus.flush();
      assert.deepEqual(h.captions.map(p => p.text), [expected], event);
      assert.equal(h.captions[0].channel, 'refusal', event);
      assert.equal(h.captions[0].assertive, true, event);
      assert.equal(h.host.rt.voices.length, 1, `${event} still plays its one voice`);
    } finally { h.host.destroy(); }
  }
});

test('SEED-SE-02: missionMomentCaption names all four outcomes', () => {
  assert.equal(missionMomentCaption('mission:accepted'), 'Mission accepted.');
  assert.equal(missionMomentCaption('mission:completed'), 'Mission complete.');
  assert.equal(missionMomentCaption('mission:failed'), 'Mission failed.');
  assert.equal(missionMomentCaption('mission:expired'), 'Mission expired.');
});

test('SEED-SE-02: handler-named captions survive rejected audio and never stack generic lines', () => {
  for (const [event, expected] of [
    ['mission:accepted', 'Mission accepted.'],
    ['mission:completed', 'Mission complete.'],
    ['mission:failed', 'Mission failed.'],
    ['mission:expired', 'Mission expired.'],
  ]) {
    const h = ear();
    try {
      h.host.rt.ctx.state = 'suspended';
      h.bus.emit(event, {});
      h.bus.flush();
      assert.equal(h.host.rt.voices.length, 0, event);
      assert.deepEqual(h.captions.map(p => p.text), [expected], event);
    } finally { h.host.destroy(); }
  }
});

test('SEED-SE-02: the comms outcome stinger does not double the handler voice', () => {
  const h = ear();
  try {
    h.bus.emit('mission:completed', {});
    h.bus.flush();
    assert.equal(h.host.rt.voices.length, 1);
    // The comms line's stinger arrives as audio:cue with the same recipe right after.
    h.bus.emit('audio:cue', { id: 'sfx_mission_complete', hero: true, duck: true, importance: 0.9, captionOwned: true });
    h.bus.flush();
    assert.equal(h.host.rt.voices.length, 1, 'one completion ding, not two');
    assert.deepEqual(h.captions.map(p => p.text), ['Mission complete.']);
  } finally { h.host.destroy(); }
});

// --- SEED-SE-05 · WANTED bands say their band, crossings only -----------------------------

function heatPacket(over) {
  return {
    value: 0, previousValue: 0, level: 0, previousLevel: 0,
    wanted: false, wantedCrossed: false, reason: 'test', ...over,
  };
}

test('SEED-SE-05: crossings and climbs caption their band, clears caption once, inside-band packets stay silent', () => {
  const h = ear();
  try {
    const emit = (packet) => { h.bus.emit('heat:changed', packet); h.bus.flush(); };

    // Below the gate, moving inside the clean band: silent.
    emit(heatPacket({ value: 10, previousValue: 5 }));
    assert.deepEqual(h.captions.map(p => p.text), [], 'inside clean band');

    // The WANTED crossing: one caption naming band 1.
    emit(heatPacket({ value: 40, previousValue: 10, level: 1, previousLevel: 0, wanted: true, wantedCrossed: true }));
    assert.deepEqual(h.captions.map(p => p.text), ['Wanted.']);
    assert.equal(h.captions[0].assertive, true);
    const voicesAfterCrossing = h.host.rt.voices.length;
    assert.ok(voicesAfterCrossing >= 1, 'the crossing alarm still plays');

    // Inside band 1: zero new captions on inside-band heat packets.
    emit(heatPacket({ value: 42, previousValue: 40, level: 1, previousLevel: 1, wanted: true }));
    emit(heatPacket({ value: 45, previousValue: 42, level: 1, previousLevel: 1, wanted: true }));
    assert.deepEqual(h.captions.map(p => p.text), ['Wanted.'], 'inside-band packets caption nothing');

    // A band climb captions the new band.
    emit(heatPacket({ value: 60, previousValue: 45, level: 2, previousLevel: 1, wanted: true }));
    assert.deepEqual(h.captions.map(p => p.text), ['Wanted.', 'Wanted — level 2.']);

    // Decay inside the band captions nothing either.
    emit(heatPacket({ value: 55, previousValue: 60, level: 2, previousLevel: 2, wanted: true }));
    assert.deepEqual(h.captions.map(p => p.text), ['Wanted.', 'Wanted — level 2.'], 'decay inside a band is silent');

    // The clear captions once and drops the assertive register.
    emit(heatPacket({ value: 10, previousValue: 55, level: 0, previousLevel: 2, wanted: false, wantedCrossed: true }));
    assert.deepEqual(h.captions.map(p => p.text), ['Wanted.', 'Wanted — level 2.', 'Heat cleared.']);
    assert.equal(h.captions[2].assertive, false);

    // Clean-band packets after the clear stay silent.
    emit(heatPacket({ value: 8, previousValue: 10 }));
    assert.deepEqual(h.captions.map(p => p.text), ['Wanted.', 'Wanted — level 2.', 'Heat cleared.'], 'post-clear packets caption nothing');
  } finally { h.host.destroy(); }
});
