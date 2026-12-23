// The Pit loudspeaker, heard: the real survivalAnnounce, with the real draft owner opening the break.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';

function boot(arenaId = 'helios_core', ruleset = 'swarm') {
  const state = createGameState(7);
  const bus = createBus();
  state.run = createRunState({ kind: 'survival', ruleset, seed: 7 });
  Object.assign(state.run, { phase: 'draft', arenaId });
  survivalAnnounce.init({ state, bus, helpers: {} });
  survivalDraft.init({ state, bus, helpers: {}, registry: { get: () => null } });
  const said = [];
  const cues = [];
  bus.on('voice:say', (p) => said.push(p));
  bus.on('audio:cue', (p) => cues.push(p.id));
  const rest = (wave) => {
    state.run.wave = wave;
    bus.emit('run:transitioned', { phase: 'draft', previousPhase: 'cleanup' });
  };
  return { said, cues, rest };
}

test('every fourth break, once, with the bell', () => {
  const h = boot();
  for (const w of [1, 2, 3, 5]) h.rest(w);
  assert.equal(h.said.length, 0);
  h.rest(4);
  h.rest(4);
  assert.equal(h.said.length, 1);
  assert.equal(h.said[0].channel, 'news');
  assert.ok(h.said[0].text.startsWith('PA · '));
  assert.deepEqual(h.cues, ['ambient_station_shift_bell']);
  h.rest(8);
  assert.notEqual(h.said[1].text, h.said[0].text);
});

test('each room has its own voice and other modes have none', () => {
  const cryo = boot('cryo_drift');
  cryo.rest(4);
  assert.ok(cryo.said[0].text.startsWith('Loop · '));
  assert.deepEqual(cryo.cues, []);
  const other = boot('helios_core', 'scored');
  other.rest(4);
  assert.equal(other.said.length, 0);
});
