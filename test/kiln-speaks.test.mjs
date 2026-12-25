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

test('one seed, one script', () => {
  const run = () => { const h = boot(); h.round(2); carom(h); h.round(3); crush(h); return h.said.map((s) => s.text); };
  assert.deepEqual(run(), run());
});
