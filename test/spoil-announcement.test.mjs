import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { KILN_LINES } from '../src/data/kilnLines.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';

function boot(t, { seed = 7, fresh = true, ruleset = 'swarm' } = {}) {
  const state = createGameState(seed);
  const bus = createBus();
  const said = [];
  state.run = createRunState({ kind: 'survival', ruleset, seed });
  Object.assign(state.run, { phase: 'active', arenaId: 'helios_core', wave: 1 });
  state.simTime = 0;
  state.playerId = 1;
  state.entities = new Map();
  survivalAnnounce.init({ state, bus, helpers: {} });
  t.after(() => survivalAnnounce.destroy());
  bus.on('voice:say', (p) => { if (p.id.startsWith('kiln:')) said.push(p); });
  const h = {
    state, bus, said,
    round(wave, after = 30) {
      state.run.wave = wave;
      bus.emit('run:waveStarted', { wave, tick: 0 });
      state.simTime += after;
    },
    spoil() {
      bus.emit('swarm:announce', { kind: 'spoil', text: "Maw's jaw. Still warm.", count: 1 });
    },
  };
  if (fresh) { bus.emit('run:started', {}); h.round(1, 70); }
  return h;
}

const spoilLines = (h) => h.said.filter((p) => p.id === 'kiln:boss:spoil');

test('the spoil announce earns Kiln her boss:spoil line, exactly once a run', (t) => {
  const h = boot(t);
  h.round(5);
  h.spoil();
  assert.equal(spoilLines(h).length, 1);
  assert.equal(spoilLines(h)[0].channel, 'bark');
  assert.ok(KILN_LINES['boss:spoil'].lines.includes(spoilLines(h)[0].text),
    'the written row line, seeded — no new copy');
  // A repeated catch does not double the line.
  h.spoil();

  assert.equal(spoilLines(h).length, 1);
  h.round(6);
  h.spoil();
  assert.equal(spoilLines(h).length, 1, 'perRun: 1');
});

test('other announce kinds, empty payloads and non-Swarm runs stay silent', (t) => {
  const h = boot(t);
  h.round(5);
  h.bus.emit('swarm:announce', { kind: 'bossdown', text: 'BOSS DOWN', count: 1 });
  h.bus.emit('swarm:announce', null);
  h.bus.emit('swarm:announce');
  assert.equal(h.said.length, 0);

  const arc = boot(t, { ruleset: null });
  arc.round(5);
  arc.spoil();
  assert.equal(arc.said.length, 0, 'Swarm only, like the producer and the deed gate');
});

test('the first-minute quiet holds the line without spending the row', (t) => {
  const h = boot(t, { fresh: false });
  h.bus.emit('run:started', {});
  h.round(5, 10);
  h.spoil();
  assert.equal(spoilLines(h).length, 0, 'inside KILN_QUIET_S');
  h.state.simTime += 60;
  h.spoil();
  assert.equal(spoilLines(h).length, 1, 'a gated deed is gone, not consumed');
});

test('haul aboard or a boss in its last quarter holds the line', (t) => {
  const h = boot(t);
  h.round(5);
  h.state.haul = { coreId: 5 };
  h.spoil();
  assert.equal(spoilLines(h).length, 0, 'haul on the Rope');
  h.state.haul.coreId = null;
  h.bus.emit('swarm:bossHp', { hp: 20, maxHp: 100 });
  h.spoil();
  assert.equal(spoilLines(h).length, 0, 'boss under a quarter');
  h.round(6);
  h.spoil();
  assert.equal(spoilLines(h).length, 1);
});

test('a silenced round and an already-spent deed hold the line', (t) => {
  const h = boot(t);
  h.round(5);
  (h.state.run.telemetry ||= {}).kilnSilentUntilWave = 5;
  h.spoil();
  assert.equal(spoilLines(h).length, 0, 'Kiln quiet through this round');
  h.state.run.telemetry.kilnSilentUntilWave = 0;
  h.bus.emit('hero:beat', { cause: 'caromKill' });
  h.spoil();
  assert.equal(spoilLines(h).length, 0, 'one deed a round — the carom spoke first');
  h.round(6);
  h.spoil();
  assert.equal(spoilLines(h).length, 1);
});
