// With the Big swarm on, round 1 holds sixty, not ten: no round text may state the planned count.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmCourseFor, swarmCourseWords } from '../src/data/swarmCourse.js';
import { waveOpeningLine } from '../src/systems/survivalAnnounce.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { formatSwarmRoundName } from '../src/ui/swarmHudLayer.js';
import { swarmEpisodeTitle } from '../src/ui/swarmJuiceHud.js';

const ON = { gameplay: { lightSwarm: true } };
const ROOMS = [null, 'helios_core', 'lagrange_crucible', 'cryo_drift'];
const COUNT = /\b(ten|five|corsair|one gate|one hostile)\b/i;
const words = (row) => [row.name, row.twist, row.question, row.kiln?.turn, row.kiln?.clear].filter(Boolean).join(' | ');

test('the normal game keeps its words', () => {
  const one = swarmCourseFor(1);
  assert.equal(swarmCourseWords(one, { gameplay: {} }, {}), one);
  assert.equal(one.name, 'Ten Wasps');
  assert.equal(one.twist, 'Ten Wasps. One crate.');
  assert.deepEqual(one.kiln, { turn: 'Five left. Make it look easy.', clear: 'Ten. The house has seen worse.' });
  assert.equal(swarmCourseFor(2).twist, 'Go back for more. A Corsair is coming.');
});

test('in the big swarm, rounds 1 and 2 state no count in any room', () => {
  for (const room of ROOMS) {
    for (const round of [1, 2]) {
      const row = swarmCourseWords(swarmCourseFor(round, room), ON, {});
      assert.doesNotMatch(words(row), COUNT, `${room} ${round}`);
    }
  }
  assert.equal(swarmCourseWords(swarmCourseFor(1), ON, {}).twist, 'Wasps. One crate.');
  assert.equal(swarmCourseWords(swarmCourseFor(1, 'cryo_drift'), ON, {}).twist, 'Rope a rock.', 'no crate there');
});

test('rounds the crowd does not fill keep their words: a saucer flight, a Circuit stage', () => {
  const one = swarmCourseFor(1);
  assert.equal(swarmCourseWords(one, ON, { telemetry: { saucerFlight: true } }), one);
  assert.equal(swarmCourseWords(one, ON, { telemetry: { circuit: { status: 'running' } } }), one);
  assert.notEqual(swarmCourseWords(one, ON, { telemetry: { circuit: { status: 'overtime' } } }), one);
});

test('every reader on screen takes the crowd words', () => {
  assert.equal(formatSwarmRoundName({ wave: 1 }, 'x', null, ON), 'Wasps');
  assert.equal(formatSwarmRoundName({ wave: 1 }, 'x', null, { gameplay: {} }), 'Ten Wasps');
  assert.equal(swarmEpisodeTitle(1, null, 0, ON, {}).name, 'Wasps');
  const plan = { swarm: { killTarget: 10 }, openingLesson: true,
    packages: [{ enemyId: 'wasp_swarmer', count: 1, gateGroup: 'front' }] };
  assert.equal(waveOpeningLine(1, plan, null, null, { settings: ON, run: {} }),
    'ROUND 1 — Wasps. Swing the crate into them.');
  assert.match(waveOpeningLine(1, plan, null, null, { settings: { gameplay: {} }, run: {} }),
    /^ROUND 1 — Ten Wasps\. One hostile\. /);
});

// Check the line that ships, through the real plan and round title.
function tactic(wave, settings) {
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 }),
    { phase: 'wave_intro', wave, arenaId: 'helios_core' });
  const plan = planWave({ seed: run.seed, arenaId: run.arenaId, wave, mode: 'swarm', teachOpening: wave === 1 });
  const bus = createBus();
  const juice = Object.create(swarmJuice);
  const titles = [];
  bus.on('swarm:roundSlam', p => titles.push(p));
  juice.init({ state: { settings, run, entities: new Map() }, bus, helpers: {} });
  try {
    bus.emit('run:wavePlanned', { wave, plan });
    assert.equal(titles.length, 1);
    return titles[0].tactic;
  } finally { juice.destroy(); }
}

test('the title keeps the first lesson clear and names the arriving crowd on later rounds', () => {
  const lines = {
    1: [undefined, undefined],
    2: ['Go back for more. A Corsair is coming.', 'Go back for more.'],
    11: ['Kill the Warden. The rest go bare.', 'Kill the Wardens. The rest go bare.'],
    26: ['Two Wardens. Crack one wing first.', 'Wardens. Crack a wing first.'],
    29: ['Forty quiet seconds. Then every gate opens.', 'No quiet tonight. Here they all come.'],
  };
  for (const [wave, [normal, big]] of Object.entries(lines)) {
    assert.equal(tactic(Number(wave), { gameplay: {} }), normal, `normal ${wave}`);
    assert.equal(tactic(Number(wave), ON), big, `big swarm ${wave}`);
  }
});

test('Highway Robbery keeps the opening thief in Big and pays the crowd for only the replaced ships', t => {
  const wave = 18;
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 }),
    { phase: 'active', wave, arenaId: 'helios_core' });
  const bus = createBus();
  const plan = planWave({ seed: run.seed, arenaId: run.arenaId, wave, mode: 'swarm' });
  const reavers = plan.schedule.filter(entry => entry.enemyId === 'reaver_pirate');
  assert.ok(reavers.length > 1);
  let replaced;
  bus.on('light:planned', p => { replaced = p.replaced; });
  survivalWave.init({ bus, helpers: { pack: { spawn: () => true, count: () => 0 } },
    state: { mode: 'flight', playerId: 1, simTime: 0, tick: 0, settings: ON, run,
      entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, alive: true }]]) } });
  t.after(() => survivalWave.destroy());
  bus.emit('run:wavePlanned', { wave, plan });
  assert.deepEqual(survivalWave._pending.map(item => item.entry), [{ ...reavers[0], count: 1 }]);
  assert.equal(survivalWave._plannedBodies, 1);
  assert.equal(replaced, Math.max(plan.swarm.killTarget, plan.schedule.reduce((n, e) => n + e.count, 0)) - 1);
  assert.ok(survivalWave._light.total > 100);
  assert.ok(survivalWave._light.roster.some(e => e.enemyId === 'reaver_pirate'));
});

test('the Choir keeps one zealot as a ship, because only a ship can be the singer', () => {
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 }), { phase: 'active', wave: 23, arenaId: 'helios_core' });
  const bus = createBus();
  survivalWave.init({ bus, helpers: { pack: { spawn: () => true, count: () => 0 } },
    state: { mode: 'flight', playerId: 1, simTime: 0, tick: 0, settings: ON, run,
      entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, alive: true }]]) } });
  bus.emit('run:wavePlanned', { wave: 23, plan: planWave({ seed: 7, arenaId: 'helios_core', wave: 23, mode: 'swarm' }) });
  assert.deepEqual(survivalWave._pending.map((item) => [item.entry.enemyId, item.entry.count]), [['choir_zealot', 1]]);
  assert.ok(survivalWave._light.total > 100, 'and the crowd still comes');
  survivalWave.destroy();
});
