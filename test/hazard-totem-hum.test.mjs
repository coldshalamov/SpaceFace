// HAZARD-TOW-1 — the Arc Coil's low loop while it is on the pilot's line.
//
// The sim emits one 'hazard:totemHum' edge (on when the coil charges, off when it cools). The
// audio owner exposes one small API — setSustainedLoop(id, spec) starts, and null stops — so a
// hazard owns a named loop without a recipe/voice table of its own. This test uses the real
// audioSystem and its real recipe lookup; only the Web Audio context is a mock boundary.
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { ARC_COIL } from '../src/data/hazardTotems.js';
import { HAZARD_HUM_EVENT } from '../src/systems/hazardTotems.js';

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
  const bus = createBus();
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
  return { host, bus, state };
}

test('the hum recipe exists and is a sustained electrical loop', () => {
  assert.equal(ARC_COIL.audio.humRecipe, 'sfx_hazard_coil_hum');
  assert.ok(ARC_COIL.audio.humGain > 0);
});

test('one API starts a named loop and stops it by the same id', () => {
  const h = ear();
  try {
    const v = h.host.setSustainedLoop('hazard_totem_7', {
      recipeId: ARC_COIL.audio.humRecipe, position: { x: 30, z: 0 }, gain: ARC_COIL.audio.humGain, trackId: 7,
    });
    assert.ok(v, 'the loop started');
    assert.equal(v.recipeId, ARC_COIL.audio.humRecipe);
    assert.equal(v.loop, true);
    assert.equal(v.trackId, 7);
    assert.equal(h.host.rt.loops.sustained_hazard_totem_7, v);
    // Starting the same owner again with the same recipe is a no-op (one voice per coil).
    assert.equal(h.host.setSustainedLoop('hazard_totem_7', {
      recipeId: ARC_COIL.audio.humRecipe, position: { x: 30, z: 0 }, gain: ARC_COIL.audio.humGain, trackId: 7,
    }), v);
    assert.equal(h.host.setSustainedLoop('hazard_totem_7', null), null);
    assert.equal(h.host.rt.loops.sustained_hazard_totem_7, undefined, 'stopped by id');
    assert.equal(h.host.setSustainedLoop('hazard_totem_7', null), null, 'stopping twice is harmless');
  } finally { h.host.destroy(); }
});

test('the sim edge starts and stops the hum, and a session boundary cannot leave it droning', () => {
  const h = ear();
  try {
    h.bus.emit(HAZARD_HUM_EVENT, {
      coilId: 7, kind: 'arc', on: true, recipeId: ARC_COIL.audio.humRecipe,
      gain: ARC_COIL.audio.humGain, position: { x: 30, z: 0 },
    });
    assert.ok(h.host.rt.loops.sustained_hazard_totem_7, 'the latch edge started a voice');
    h.host._sessionBoundaryReset();
    assert.equal(h.host.rt.loops.sustained_hazard_totem_7, undefined, 'new run/restore stops it');
    h.bus.emit(HAZARD_HUM_EVENT, {
      coilId: 7, kind: 'arc', on: true, recipeId: ARC_COIL.audio.humRecipe,
      gain: ARC_COIL.audio.humGain, position: { x: 30, z: 0 },
    });
    h.bus.emit(HAZARD_HUM_EVENT, {
      coilId: 7, kind: 'arc', on: false, recipeId: ARC_COIL.audio.humRecipe,
      gain: ARC_COIL.audio.humGain, position: null,
    });
    assert.equal(h.host.rt.loops.sustained_hazard_totem_7, undefined, 'the cool edge stops it');
  } finally { h.host.destroy(); }
});
