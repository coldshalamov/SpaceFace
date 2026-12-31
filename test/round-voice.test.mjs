// One cue before the fight and one short line after the doors open.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';
import { swarmCourseFor, swarmCourseWords, swarmOpeningCourse } from '../src/data/swarmCourse.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { kilnOpenLine } from '../src/data/swarmJuice.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { swarmFloorForecast } from '../src/ui/pilotCards.js';
import { swarmEpisodeTitle } from '../src/ui/swarmJuiceHud.js';
import { formatSwarmRoundName } from '../src/ui/swarmHudLayer.js';

function court(t, wave, { arenaId = 'helios_core', settings, telemetry, mutators = [], circuitRound } = {}) {
  const state = createGameState(7);
  state.mode = 'flight';
  if (settings) state.settings = settings;
  const run = state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 });
  Object.assign(run, { wave, arenaId, phase: 'wave_intro', arenaMutators: mutators, retireToken: 44 });
  Object.assign(run.telemetry, telemetry);
  const plan = planWave({ seed: run.seed, arenaId, wave, ruleset: run.ruleset,
    mutators, circuitRound, foundryLevel: run.telemetry.foundryLevel });
  assert.ok(plan.swarm);
  const bus = createBus();
  const ctx = { state, bus, helpers: {} };
  const systems = [voiceArbiter, survivalAnnounce, swarmJuice].map(s => Object.create(s));
  for (const s of systems) s.init(ctx);
  t.after(() => { for (const s of systems.reverse()) s.destroy(); });
  const slams = [], said = [], shown = [];
  bus.on('swarm:roundSlam', p => slams.push(p));
  bus.on('voice:say', p => said.push(p));
  bus.on('voice:surface', p => shown.push(p));
  const payload = { wave, plan, runToken: run.retireToken };
  const place = (p = payload) => bus.emit('run:wavePlanned', p);
  const start = (token = run.retireToken) => {
    run.phase = 'active';
    state.simTime += 2;
    state.tick += 120;
    bus.emit('run:waveStarted', { wave, tick: state.tick, runToken: token });
    systems[0].update(1 / 60, state);
  };
  return { bus, run, state, plan, place, start, payload, slams, said, shown };
}

test('the tactic is on the title, then one four-second line reaches the real voice floor', t => {
  for (const [wave, arenaId] of [[2, 'helios_core'], [3, 'the_hive'], [7, 'cryo_drift'], [16, 'lagrange_crucible']]) {
    const h = court(t, wave, { arenaId });
    const course = swarmCourseFor(wave, arenaId);
    h.place();
    assert.deepEqual(h.said, []);
    assert.deepEqual(h.slams.map(p => p.tactic), [course.twist]);
    h.start();
    h.start();
    const text = kilnOpenLine(course.name);
    assert.ok(text);
    assert.deepEqual(h.said, [{ channel: 'bark', ttl: 4, id: 'kiln:open:' + wave, text }]);
    assert.deepEqual(h.shown.map(p => p.text), [text]);
  }
});

test('the first lesson, a champion, a quiet Kiln and the saucer flight have no host opening', t => {
  for (const [wave, telemetry] of [[1], [5], [12, { kilnSilentUntilWave: 12 }], [8, { saucerFlight: true }]]) {
    const h = court(t, wave, { telemetry });
    h.place();
    h.start();
    assert.deepEqual(h.said, []);
    if (wave === 12) assert.equal(h.slams[0].tactic, swarmCourseFor(wave).twist);
    if (wave === 5) assert.equal(h.slams[0].boss.name, 'Iron Maw');
  }
  assert.equal(kilnOpenLine('Unknown'), null);
  assert.equal(kilnOpenLine('constructor'), null);
});

test('the player who turned effects off gets one tactic instead of the hidden title', t => {
  for (const wave of [2, 5, 29]) {
    const settings = { video: { arcadeEffects: 'off' }, gameplay: { lightSwarm: true } };
    const h = court(t, wave, { settings });
    h.place();
    h.start();
    const tactic = swarmCourseWords(swarmCourseFor(wave, h.run.arenaId), settings, h.run).twist;
    assert.deepEqual(h.said.map(p => [p.channel, p.text]), [['objective', tactic]]);
    assert.deepEqual(h.shown.map(p => p.text), [tactic]);
  }
});

test('a larger crowd gets no single Corsair or forty-second wait it will never see', t => {
  for (const [wave, tactic] of [[2, 'Go back for more.'], [29, 'No quiet tonight. Here they all come.']]) {
    const h = court(t, wave, { settings: { gameplay: { bigSwarmLaunch: true } } });
    h.place();
    assert.deepEqual(h.slams.map(p => p.tactic), [tactic]);
  }
});

test('no reused plan can open a new run and a fresh run can replay the same round', t => {
  const h = court(t, 3);
  h.place({ ...h.payload, runToken: 43 });
  assert.deepEqual(h.slams, []);
  assert.deepEqual(h.said, []);
  h.place();
  h.start(43);
  assert.deepEqual(h.said, []);
  h.start();
  h.bus.emit('run:started', {});
  h.place();
  h.start();
  assert.deepEqual(h.said.map(p => p.id), ['kiln:open:3', 'kiln:open:3']);
  h.bus.emit('run:ended', {});
  h.start();
  assert.equal(h.said.length, 2);
  assert.equal(swarmOpeningCourse(h.run, { ...h.payload, wave: 4 }), null);
});

test('the Circuit, staged Foundry, open ladder and rewritten roster keep their own briefings', t => {
  for (const [wave, options, expected] of [
    [2, { circuitRound: { stage: 1, localRound: 2, kind: 'survive', durationS: 30 },
      telemetry: { circuit: { status: 'running' } } }, /Stage 1, round 2/],
    [2, { telemetry: { foundryLevel: { through: 4 } } }, /ROUND 2/],
    [31, {}, /Wave 31/],
    [3, { mutators: ['heavies_only'] }, /Wave 3/],
  ]) {
    const h = court(t, wave, options);
    h.place();
    h.start();
    assert.match(h.said[0].text, expected);
    assert.equal(h.slams[0].tactic, undefined);
    assert.equal(h.said.some(p => p.id.startsWith('kiln:open:')), false);
    if (options.mutators) {
      assert.doesNotMatch(h.said.map(p => p.text).join(' '), /Hot Potato|Darts/);
      assert.equal(swarmEpisodeTitle(wave, h.run.arenaId, 7, {}, h.run).name, 'Heavies Only');
      assert.equal(formatSwarmRoundName(h.run), 'Heavies Only');
    }
    assert.equal(swarmFloorForecast(h.run).detail, '');
  }
});
