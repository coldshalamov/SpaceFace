import assert from 'node:assert/strict';
import test from 'node:test';

import { audio, audioRecipeBasePeak } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createScheduledVitalProjection } from '../src/runtime/laneSimulationService.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { PRESENTATION_TIER } from '../src/world/activityClassification.js';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simReadModel.js';

function audioParam() {
  return {
    value: 0,
    cancelScheduledValues() {},
    setValueAtTime(value) { this.value = value; },
    linearRampToValueAtTime(value) { this.value = value; },
    exponentialRampToValueAtTime(value) { this.value = value; },
    setTargetAtTime(value) { this.value = value; },
  };
}

function audioNode(fields = {}) {
  return { connect() {}, disconnect() {}, ...fields };
}

test('an NPC engine swells and fades with flight throttle carried through worker vitals', () => {
  const npc = {
    id: 2, type: 'ship', alive: true, occupantGeneration: 1, mass: 30, radius: 6, rot: 0,
    pos: { x: 20, z: 0 }, vel: { x: 10, z: 0 },
    activity: { presentationTier: PRESENTATION_TIER.R0_GLASS },
    data: { intent: { moveZ: 0, assistMode: 'newtonian' } },
  };
  const state = {
    mode: 'flight', playerId: 1, tick: 0, simTime: 0,
    entities: new Map([[npc.id, npc]]), entityList: [npc],
    settings: { gameplay: { physicsBackend: 'rapier-dynamic' } },
  };
  const bus = createBus();
  const flight = Object.create(flightV3);
  flight.init({ state, bus });
  const vitals = createScheduledVitalProjection(state, bus, new Map());
  const readModel = createReadModel();
  applySpawnInfos(readModel, [
    { entityId: 1, type: 'ship', isPlayer: true },
    { entityId: npc.id, type: npc.type, occupantGeneration: 1, x: npc.pos.x, z: npc.pos.z },
  ]);

  const host = Object.create(audio);
  host.state = { mode: state.mode, playerId: state.playerId, entities: readModel.entities,
    entityList: Array.from(readModel.entities.values()) };
  const ctx = {
    state: 'running', currentTime: 0, sampleRate: 10,
    createGain: () => audioNode({ gain: audioParam() }),
    createBiquadFilter: () => audioNode({ frequency: audioParam(), Q: audioParam() }),
    createBufferSource: () => audioNode({ playbackRate: audioParam(), start() {}, stop() {} }),
    createBuffer: (_channels, length, sampleRate) => ({ sampleRate, getChannelData: () => new Float32Array(length) }),
  };
  host.rt = { ctx, engineBus: audioNode(), loops: {}, _caches: {}, _nextVoiceId: 1 };

  function advance(throttle, ticks) {
    npc.data.intent.moveZ = throttle;
    for (let i = 0; i < ticks; i++) {
      state.simTime = ++state.tick / 60;
      flight.update(1 / 60, state);
      applyEntityVitals(readModel, vitals.collect());
    }
    ctx.currentTime = state.simTime;
    host._syncRemoteEngines(ctx.currentTime);
    host._updateLoopPositions(ctx.currentTime);
  }

  advance(0.25, 8);
  const voice = host.rt.loops.eng_2;
  assert.ok(voice, 'working throttle must admit an engine from the worker facade');
  assert.equal(voice.stopAt, Infinity, 'the synthesized engine stays active through a sustained pass');
  assert.equal(voice.sources[0].loop, true);
  assert.equal(voice.subVoices[0].tail.peak, audioRecipeBasePeak(voice.recipe),
    'the inner layer keeps its authored level while the outer gain tracks throttle');
  const lowGain = voice.gain.gain.value;
  assert.ok(lowGain > 0.0001, 'a partial burn reaches the positional audio gain');

  advance(1, 24);
  assert.equal(host.rt.loops.eng_2, voice, 'rising throttle preserves the same loop');
  assert.ok(voice.gain.gain.value > lowGain * 2, 'full thrust is louder than a partial burn');

  advance(0, 24);
  assert.equal(voice.gain.gain.value, 0.0001, 'the main engine fades as the NPC returns to coast');

  advance(1, 24);
  assert.ok(voice.gain.gain.value > lowGain * 2, 'a fresh burn brings the loop back up');
  npc.physicsSleeping = true;
  advance(0, 8);
  assert.equal(voice.gain.gain.value, 0.0001, 'sleep silences the engine even when flight stops stepping the ship');
  vitals.dispose();
});
