// SEED-SE-05 — WANTED crossings, band climbs and the clear each speak exactly one named
// caption; inside-band heat packets speak none.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audio, wantedHeatCaption } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { heatLevelFor, THRESHOLD } from '../src/systems/heat.js';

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

function heatPacket(overrides = {}) {
  const value = overrides.value != null ? overrides.value : 0.3;
  const previousValue = overrides.previousValue != null ? overrides.previousValue : 0.2;
  return {
    value,
    previousValue,
    level: heatLevelFor(value),
    wanted: value >= THRESHOLD,
    wantedCrossed: (value >= THRESHOLD) !== (previousValue >= THRESHOLD),
    ...overrides,
  };
}

test('wantedHeatCaption pure routing', () => {
  assert.deepEqual(wantedHeatCaption(heatPacket({ value: 0.16, previousValue: 0, wantedCrossed: true })),
    { text: 'Wanted.', assertive: true });
  assert.deepEqual(wantedHeatCaption(heatPacket({ value: 0.45, previousValue: 0.2 })),
    { text: `Wanted — level ${heatLevelFor(0.45)}.`, assertive: true });
  assert.deepEqual(wantedHeatCaption(heatPacket({ value: 0, previousValue: 0.3, wantedCrossed: true })),
    { text: 'Heat cleared.', assertive: false });
  assert.equal(wantedHeatCaption(heatPacket({ value: 0.2, previousValue: 0.18 })), null, 'in-band chip');
  assert.equal(wantedHeatCaption(heatPacket({ value: 0.35, previousValue: 0.45 })), null, 'decay without clear');
  assert.equal(wantedHeatCaption(null), null);
});

test('the flip, a band climb and the clear each emit exactly one caption on the live bus', () => {
  const h = ear();
  try {
    h.bus.emit('heat:changed', heatPacket({ value: 0.16, previousValue: 0, wantedCrossed: true }));
    h.bus.flush();
    assert.deepEqual(h.captions.map((c) => c.text), ['Wanted.'], 'initial crossing');
    assert.equal(h.captions[0].assertive, true);

    h.captions.length = 0;
    h.bus.emit('heat:changed', heatPacket({ value: 0.45, previousValue: 0.16 }));
    h.bus.flush();
    assert.equal(h.captions.length, 1, 'band climb speaks once');
    assert.match(h.captions[0].text, /^Wanted — level \d\.$/);

    h.captions.length = 0;
    h.bus.emit('heat:changed', heatPacket({ value: 0, previousValue: 0.3, wantedCrossed: true }));
    h.bus.flush();
    assert.deepEqual(h.captions.map((c) => c.text), ['Heat cleared.'], 'clear');
    assert.equal(h.captions[0].assertive, false);
  } finally { h.host.destroy(); }
});

test('inside-band packets emit zero captions on the live bus', () => {
  const h = ear();
  try {
    h.bus.emit('heat:changed', heatPacket({ value: 0.2, previousValue: 0.18 }));
    h.bus.emit('heat:changed', heatPacket({ value: 0.45, previousValue: 0.5 }));
    h.bus.emit('heat:changed', heatPacket({ value: 0.05, previousValue: 0.1 }));
    h.bus.flush();
    assert.equal(h.captions.length, 0);
  } finally { h.host.destroy(); }
});
