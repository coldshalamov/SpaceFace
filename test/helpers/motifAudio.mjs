import { audio } from '../../src/audio/audioSystem.js';
import { createBus } from '../../src/core/eventBus.js';

function fakeParam() {
  return {
    value: 0,
    setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}, cancelScheduledValues() {},
  };
}

function fakeNode() {
  return {
    gain: fakeParam(), frequency: fakeParam(), Q: fakeParam(), detune: fakeParam(),
    playbackRate: fakeParam(), type: '', loop: false, buffer: null,
    connect() {}, disconnect() {}, start() {}, stop() {},
  };
}

function fakeCtx(now = 1) {
  return {
    currentTime: now,
    state: 'running',
    sampleRate: 48000,
    destination: {},
    createGain: fakeNode,
    createOscillator: fakeNode,
    createBiquadFilter: fakeNode,
    createBufferSource: fakeNode,
    createDynamicsCompressor: fakeNode,
    createBuffer: (channels, len, rate) => ({
      getChannelData: () => new Float32Array(len),
      sampleRate: rate,
    }),
    addEventListener() {},
    removeEventListener() {},
  };
}

export function makeHost(world = {}) {
  const bus = createBus();
  const player = {
    id: 'player', alive: true, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100,
    cap: 50, flags: {}, data: { weapons: [], combat: {} },
  };
  const state = {
    playerId: 'player',
    simTime: 10,
    tick: 5,
    entities: new Map([['player', player]]),
    input: { fire: false },
    settings: { audio: { muted: false, master: 1, sfx: 1, music: 0.5 } },
    ui: {},
    world: { currentSectorId: 'sector_helios', discovery: {}, ...world },
    audioRuntime: {},
  };
  const plays = [];
  const host = Object.create(audio);
  host.play = function playSpy(recipeId, opts) {
    plays.push({ recipeId, opts: opts || {} });
    return { recipeId };
  };
  host.init({ state, bus, helpers: {} });
  host.rt.ctx = fakeCtx(10);
  return { host, bus, state, plays };
}
