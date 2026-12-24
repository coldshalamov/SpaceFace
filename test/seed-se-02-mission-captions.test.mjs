// Accept and expiry have one audio caption. Comms takes over complete and fail together
// so the stinger and text arrive on the same strip.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audio, missionMomentCaption } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';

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

// SEED-SE-02 (2026-12-12): the audio owner's moment captions name all four outcomes;
// completion and failure are no longer left silent to comms.
test('missionMomentCaption names every contract outcome', () => {
  assert.equal(missionMomentCaption('mission:accepted'), 'Mission accepted.');
  assert.equal(missionMomentCaption('mission:completed'), 'Contract complete.');
  assert.equal(missionMomentCaption('mission:failed'), 'Mission failed.');
  assert.equal(missionMomentCaption('mission:expired'), 'Mission expired.');
});

test('accept and expiry emit one caption and voice on the live bus', () => {
  const cases = [
    ['mission:accepted', 'Mission accepted.'],
    ['mission:expired', 'Mission expired.'],
  ];
  for (const [event, expected] of cases) {
    const h = ear();
    try {
      h.bus.emit(event, {});
      h.bus.flush();
      assert.deepEqual(h.captions.map((c) => c.text), [expected], event);
      assert.equal(h.host.rt.voices.length, 1, `${event} still plays its one voice`);
    } finally { h.host.destroy(); }
  }
});
