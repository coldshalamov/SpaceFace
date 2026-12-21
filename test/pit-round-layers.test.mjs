import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { audio } from '../src/audio/audioSystem.js';
import { BOSS_STEM_WEIGHTS, STEM_BPM, pitRoundLayers, scoreChordForBar, semitoneHz } from '../src/audio/scoreDirector.js';
import { swarmRankTotal } from '../src/data/swarmRanks.js';

test('pit layers follow the crowd, held cards and three bars of chain release', () => {
  const sparse = { alive: 1, peakAlive: 10, cards: 1, chainLive: false, barsSinceChain: 4 };
  assert.deepEqual(pitRoundLayers(sparse), { pulse: 1, bass: 0, harmony: 0, lead: 0 });
  assert.equal(pitRoundLayers({ ...sparse, alive: 5 }).bass, 1);
  assert.equal(pitRoundLayers({ ...sparse, alive: 5, peakAlive: 11 }).bass, 0);
  assert.equal(pitRoundLayers({ alive: 2, peakAlive: 2 }).bass, 0);
  assert.equal(pitRoundLayers({ ...sparse, cards: 2 }).harmony, 1);
  assert.equal(pitRoundLayers({ ...sparse, chainLive: true }).lead, 1);
  assert.deepEqual([1, 2, 3, 4].map(barsSinceChain => pitRoundLayers({ ...sparse, barsSinceChain }).lead), [1, 1, 1, 0]);
});

const barS = 4 * 60 / STEM_BPM.C;
const line = bar => 0.2 + bar * barS;

// Run the actual bus handlers, sequencers and instrument envelopes. A scheduled
// attack which was withdrawn before it started must not appear in the mix.
function score(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const bus = createBus();
  const run = { kind: 'survival', ruleset: 'swarm', pilot: { nodes: [] } };
  const entities = new Map([
    [-1, { type: 'ship', team: 1 }], [-2, { type: 'rock', team: 2 }],
    [-3, { type: 'ship', team: 2, alive: false }],
  ]);
  const state = { run, entities, player: {}, ui: { screenStack: [] }, settings: { audio: { muted: false } } };
  const mix = Object.create(audio);
  mix.init({ state, bus, helpers: {} });
  t.after(() => mix.destroy());

  const param = () => ({
    value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    setTargetAtTime() {}, cancelScheduledValues() {},
  });
  const node = () => ({ connect() {}, disconnect() {} });
  const sources = [];
  const source = () => ({
    ...node(), frequency: param(), detune: param(), end: Infinity,
    start(at) { this.at = at; sources.push(this); },
    stop(at) { this.end = at; },
  });
  const ctx = {
    currentTime: 0, sampleRate: 32000,
    createGain: () => ({ ...node(), gain: param() }),
    createDelay: () => ({ ...node(), delayTime: param() }),
    createBiquadFilter: () => ({ ...node(), frequency: param(), Q: param() }),
    createBuffer: (_, length) => ({ getChannelData: () => new Float32Array(length) }),
    createOscillator: source, createBufferSource: source,
  };
  const attacks = [];
  for (const name of ['Kick', 'HiHat', 'Clap', 'Bass', 'Note']) {
    const method = '_play' + name;
    mix[method] = function (...args) {
      const first = sources.length;
      const result = audio[method].apply(this, args);
      if (sources.length > first) {
        const role = name !== 'Note' ? name : args[8]?.sustain ? 'Pad' : args[8]?.attack ? 'Harmony' : 'Lead';
        attacks.push({ role, source: sources[first], freq: args[1] });
      }
      return result;
    };
  }
  mix.rt.ctx = ctx;
  mix.rt.musicBus = ctx.createGain();
  mix._buildMusic();
  bus.emit('run:started', run);
  function crowd(count) {
    for (let i = 0; i < 10; i++) {
      if (i < count) entities.set(i, { type: 'ship', team: 2 });
      else entities.delete(i);
    }
  }
  function advance(to) {
    while (ctx.currentTime < to) {
      ctx.currentTime = Math.min(to, ctx.currentTime + 0.1);
      t.mock.timers.tick(100);
    }
  }
  const heard = bar => attacks.filter(({ source: s }) => s.end > s.at && s.at >= line(bar) && s.at < line(bar + 1));
  const roles = bar => [...new Set(heard(bar).map(a => a.role))].sort();
  return { bus, state, mix, crowd, advance, heard, roles };
}

test('one census per combat bar reaches all sounding parts, even for late card and chain events', t => {
  const { bus, state, crowd, advance, roles, heard } = score(t);
  const census = t.mock.method(state.entities, 'values');
  crowd(1);
  bus.emit('swarm:roundSlam', { wave: 1 });
  advance(line(0) + 0.5);
  crowd(10);
  advance(line(1) - 0.1);
  assert.deepEqual(roles(0), ['Clap', 'HiHat', 'Kick']);
  assert.deepEqual(roles(1), ['Bass', 'Clap', 'HiHat', 'Kick']);
  state.run.pilot.nodes.push('gunner_plus_shot', 'gunner_bounce');
  bus.emit('run:primitiveRanked', { total: swarmRankTotal(state.run) });
  bus.emit('swarm:chain', { chain: 1 });
  advance(line(1) + 0.4);
  assert.equal(census.mock.callCount(), 2);
  assert.deepEqual(roles(1), ['Bass', 'Clap', 'Harmony', 'HiHat', 'Kick', 'Lead']);
  assert.equal(heard(1).filter(a => a.role === 'Kick' && a.source.at === line(1)).length, 3);
  bus.emit('swarm:chainBroken');
  crowd(4);
  advance(line(2) + 0.3);
  assert.ok(!roles(2).includes('Bass'));
  crowd(5);
  advance(line(6) - 0.6);
  assert.ok(roles(3).includes('Bass'));
  for (const bar of [2, 3, 4]) assert.ok(roles(bar).includes('Lead'));
  assert.ok(!roles(5).includes('Lead'));
  assert.equal(census.mock.callCount(), 6);
});

test('clear replaces the queued bar once, sustains the combat chord under the hand and restarts on a slam', t => {
  const { bus, state, mix, crowd, advance, heard, roles } = score(t);
  crowd(10);
  bus.emit('swarm:roundSlam', { wave: 1 });
  advance(line(2) - 0.1);
  bus.emit('swarm:roundClear', { wave: 1 });
  state.ui.screenStack = ['crucibleDraft'];
  bus.emit('sim:pause');
  assert.equal(mix._refreshMineIntent().musicSilenced, false);
  state.ui.screenStack.push('settings');
  assert.equal(mix._refreshMineIntent().musicSilenced, true);
  state.ui.screenStack.pop();
  advance(line(4) + 0.2);
  const fill = heard(2);
  assert.deepEqual(roles(2), ['Clap', 'Kick']);
  assert.deepEqual(fill.filter(a => a.role === 'Kick').map(a => a.source.at),
    Array.from({ length: 8 }, (_, i) => line(2) + i * barS / 8));
  assert.deepEqual(fill.filter(a => a.role === 'Clap').map(a => a.source.at), [line(2) + 3 * barS / 4]);
  const pad = heard(3);
  assert.deepEqual(roles(3), ['Pad']);
  assert.deepEqual(pad.map(a => a.freq), scoreChordForBar(null, 'combat', 1).tones.map(n => semitoneHz(110, n)));
  assert.ok(pad.every(a => a.source.at === line(3) && a.source.end === Infinity));
  state.ui.screenStack = [];
  crowd(3);
  bus.emit('swarm:roundSlam', { wave: 2 });
  advance(line(5) + 0.3);
  assert.deepEqual(heard(4).map(a => a.role), []);
  assert.ok(pad.every(a => a.source.end > line(5) && a.source.end < line(5) + 0.3));
  assert.ok(heard(5).some(a => a.role === 'Kick' && a.source.at === line(5)));
  assert.ok(roles(5).includes('Bass'), 'fresh round forgets the old peak of ten');
  bus.emit('swarm:roundSlam', { wave: 5, boss: { name: 'Warden' } });
  assert.deepEqual(mix.rt._pitRow.weights, BOSS_STEM_WEIGHTS);
  advance(line(7));
  assert.ok(roles(6).includes('Lead'), 'boss motif is independent of the chain');
});

test('arena entry keeps held ranks audible on Continue and a run exit releases the pad', t => {
  const { bus, state, advance, heard, roles } = score(t);
  state.run.pilot.nodes.push('gunner_plus_shot', 'gunner_bounce');
  bus.emit('run:started', state.run);
  bus.emit('swarm:arenaEntered', { sectorId: 'sector_helios_prime' });
  bus.emit('swarm:roundSlam', { wave: 3 });
  advance(line(0) + 0.5);
  assert.ok(roles(0).includes('Harmony'));
  bus.emit('swarm:roundClear', { wave: 3 });
  advance(line(2) + 0.4);
  const pad = heard(2).filter(a => a.role === 'Pad');
  assert.equal(pad.length, 4);
  bus.emit('run:ended', { outcome: 'aborted' });
  assert.ok(pad.every(a => a.source.end < line(3)));
});

test('a paused loadout wakes an idle combat clock in time for the first round', t => {
  const { state, mix, bus, advance, heard } = score(t);
  mix.rt.ctx.state = 'running';
  state.ui.screenStack = ['mainMenu'];
  bus.emit('sim:pause');
  advance(5.1);
  mix._idleQuietStems();
  assert.equal(mix.rt.stems.C.schedulerActive, false);
  state.ui.screenStack = ['crucibleDraft'];
  bus.emit('ui:screenTop', { id: 'crucibleDraft' });
  bus.emit('swarm:roundSlam', { wave: 1 });
  advance(line(3) + 0.3);
  assert.ok(heard(3).some(a => a.role === 'Kick' && a.source.at === line(3)));
});
