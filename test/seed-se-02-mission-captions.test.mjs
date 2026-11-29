// SEED-SE-02 — every mission moment (accept/complete/fail/expire) speaks exactly one caption:
// the named moment line, with no generated recipe caption stacked on top.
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

test('missionMomentCaption names all four moments', () => {
  assert.equal(missionMomentCaption('mission:accepted'), 'The job is yours.');
  assert.equal(missionMomentCaption('mission:completed'), 'Mission complete.');
  assert.equal(missionMomentCaption('mission:failed'), 'Mission failed.');
  assert.equal(missionMomentCaption('mission:expired'), 'Mission expired.');
});

test('each mission event emits exactly one caption on the live bus', () => {
  const cases = [
    ['mission:accepted', 'The job is yours.'],
    ['mission:completed', 'Mission complete.'],
    ['mission:failed', 'Mission failed.'],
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
