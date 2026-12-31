// Madame Kiln, heard: the real survivalAnnounce on a bus, fed only the events the game emits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { KILN_LINES } from '../src/data/kilnLines.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';

function boot({ seed = 7, fresh = true } = {}) {
  const state = createGameState(seed);
  const bus = createBus();
  const said = [];
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(state.run, { phase: 'active', arenaId: 'helios_core', wave: 1 });
  state.simTime = 0;
  state.playerId = 1;
  state.entities = new Map();
  survivalAnnounce.init({ state, bus, helpers: {} });
  bus.on('voice:say', (p) => { if (p.id.startsWith('kiln:')) said.push(p); });
  const h = {
    state, bus, said,
    round(wave, after = 30) {
      state.run.wave = wave;
      bus.emit('run:waveStarted', { wave, tick: 0 });
      state.simTime += after;
    },
  };
  if (fresh) { bus.emit('run:started', {}); h.round(1, 70); }
  return h;
}
const carom = (h) => h.bus.emit('hero:beat', { cause: 'caromKill' });
const crush = (h) => h.bus.emit('combat:crushed', { lethal: true });

test('one deed a round, one a row a run, and the line is a written one', () => {
  const h = boot();
  h.round(2);
  carom(h);
  h.state.simTime += 10;
  crush(h);
  assert.equal(h.said.length, 1);
  assert.ok(KILN_LINES['throw:carom'].lines.includes(h.said[0].text));
  h.round(3);
  crush(h);
  assert.equal(h.said.length, 2);
  h.round(4);
  carom(h);
  assert.equal(h.said.length, 2, 'the carom row already spoke this run');
});

test('silent in the first minute, with a haul aboard, and on a failing boss', () => {
  const h = boot({ fresh: false });
  h.bus.emit('run:started', {});
  h.round(1, 40);
  carom(h);
  assert.equal(h.said.length, 0, 'first minute');
  h.round(2, 30);
  h.state.haul = { coreId: 5 };
  carom(h);
  assert.equal(h.said.length, 0, 'haul on the Rope');
  h.state.haul.coreId = null;
  h.bus.emit('swarm:bossHp', { hp: 20, maxHp: 100 });
  carom(h);
  assert.equal(h.said.length, 0, 'boss under a quarter');
  h.round(3);
  carom(h);
  assert.equal(h.said.length, 1);
});

test('the first load to come round Lagrange is worth breaking her quiet for', () => {
  const h = boot({ fresh: false });
  h.bus.emit('run:started', {});
  h.round(1, 20);
  h.bus.emit('lagrange:slingshot', { round: false });
  assert.equal(h.said.length, 0, 'only past the star');
  h.bus.emit('lagrange:slingshot', { round: true });
  assert.equal(h.said.length, 1);
});

test('a near miss early in a round is ignored and does not use the round up', () => {
  const h = boot();
  h.round(2, 10);
  h.bus.emit('projectile:nearMiss', {});
  assert.equal(h.said.length, 0);
  crush(h);
  assert.equal(h.said.length, 1);
});

test('the first Wasp the pilot throws into a kill gets its own line, once a run', () => {
  const h = boot();
  h.state.entities.set(5, { id: 5, type: 'ship', data: { lootTableId: 'wasp_swarmer' } });
  const kill = { id: 9, impactorId: 5, killerId: 1, cause: 'massline_whip' };
  h.round(2);
  h.bus.emit('entity:killed', kill);
  h.round(3);
  h.bus.emit('entity:killed', kill);
  assert.deepEqual(h.said.map((s) => s.text), ['That was his friend.']);
});

test('a shot sent home gets its line from the trick receipt the game publishes', () => {
  const h = boot();
  h.round(2);
  h.bus.emit('stunt:trickDetected', { trickId: 'near_miss' });
  assert.equal(h.said.length, 0);
  h.bus.emit('stunt:trickDetected', { trickId: 'return_to_sender' });
  assert.equal(h.said.length, 1);
  assert.ok(KILN_LINES['seeker:returned'].lines.includes(h.said[0].text));
});

test('a live turn can use the host’s one reaction, outside the opening and pilot warnings', () => {
  const h = boot();
  const plan = wave => {
    h.state.run.wave = wave;
    h.bus.emit('run:wavePlanned', { wave, plan: { swarm: { wave } } });
    h.round(wave, 5);
  };
  const turn = (wave, extra) => h.bus.emit('swarm:roundTurn',
    { wave, arenaId: 'helios_core', turnOn: 'half', ...extra });
  const turns = () => h.said.filter(p => p.id.startsWith('kiln:turn:'));
  plan(3);
  turn(2);
  turn(3, { arenaId: 'cryo_drift' });
  turn(3, { turnOn: 'twist' });
  assert.equal(turns().length, 0);
  turn(3);
  turn(3);
  assert.deepEqual(turns().map(p => p.text), ['Hear a horn? Cut it short.']);
  plan(4);
  carom(h);
  turn(4);
  assert.equal(turns().length, 1, 'a deed already spoke for the round');
  survivalAnnounce.destroy();
});

test('a turn never competes with the first minute, live haul, silenced host or staging', () => {
  for (const mode of ['quiet', 'haul', 'silent', 'stage', 'intro', 'cleared']) {
    const h = boot({ fresh: false });
    h.bus.emit('run:started', {});
    h.state.simTime = mode === 'quiet' ? 0 : 65;
    h.state.run.wave = 2;
    const swarm = mode === 'stage' ? { foundryStage: 'staged' } : {};
    h.bus.emit('run:wavePlanned', { wave: 2, plan: { swarm } });
    h.round(2, mode === 'intro' ? 1 : 5);
    if (mode === 'haul') h.state.haul = { coreId: 16 };
    if (mode === 'silent') (h.state.run.telemetry ||= {}).kilnSilentUntilWave = 2;
    if (mode === 'cleared') h.state.run.phase = 'cleanup';
    h.bus.emit('swarm:roundTurn', { wave: 2, arenaId: 'helios_core', turnOn: 'half' });
    assert.equal(h.said.some(p => p.id === 'kiln:turn:2'), false, mode);
    survivalAnnounce.destroy();
  }
});

test('the real boss bar holds the host quiet through the last quarter', () => {
  const h = boot();
  try {
    h.round(5);
    h.bus.emit('swarm:bossHp', { wave: 5, frac: 0.23, alive: 1, total: 1 });
    h.bus.emit('swarm:bossHp', { wave: 4, frac: 0.83, alive: 1, total: 1 });
    carom(h);
    assert.equal(h.said.length, 0);
    h.round(6);
    carom(h);
    assert.equal(h.said.length, 1, 'the next pack can earn a line');
  } finally { survivalAnnounce.destroy(); }
});

test('one seed, one script', () => {
  const run = () => { const h = boot(); h.round(2); carom(h); h.round(3); crush(h); return h.said.map((s) => s.text); };
  assert.deepEqual(run(), run());
});
