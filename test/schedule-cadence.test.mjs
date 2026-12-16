import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { SYSTEM_SCHEDULE } from '../src/sim/schedule.js';
import { factionMeridian } from '../src/systems/faction_meridian.js';

function run(ticksPerFrame) {
  const elapsed = new Map();
  const turns = [];
  function note(id, dt) {
    elapsed.set(id, (elapsed.get(id) || 0) + dt);
  }
  const systems = SYSTEM_SCHEDULE.filter(r => r.scans || (r.clock === 'near' && r.period > 1))
    .map(row => ({
      name: row.id,
      update(dt, state, scans) {
        note(row.id, dt);
        if (row.period > 1) turns.push([state.tick, row.id]);
        for (const { key } of row.scans || []) {
          if (scans[key] > 0) note(row.id + '.' + key, scans[key]);
        }
      },
    }));
  const sim = createSimulation({ systems, seed: 18, runtimeConfig: { profileId: 'production' } });
  try {
    sim.state.mode = 'flight';
    for (let i = 0; i < 1800; i++) {
      sim.state.simCatchupIndex = i % ticksPerFrame;
      // Drain the partial intervals for phases other than 0 at the same boundary.
      if (i === 1799) sim.state.clockWake = { calendar: true };
      sim.step();
    }
    for (const [id, seconds] of elapsed) assert.ok(Math.abs(seconds - 30) < 1e-8, id + ' got ' + seconds);
    return turns;
  } finally {
    sim.dispose();
  }
}

test('Adventure crews get the same scheduled turns over 30 s at 30 and 60 fps', () => {
  const turns = run(2);
  assert.ok(turns.some(([tick, id]) => tick === 8 && id === 'traffic'));
  assert.ok(turns.some(([tick, id]) => tick === 6 && id === 'npcJobsRuntime'));
  assert.deepEqual(turns, run(1));
});

test('the Meridian ledger receives elapsed time while the hull couplers keep every tick', t => {
  const sim = createSimulation({ systems: [factionMeridian], runtimeConfig: { profileId: 'production' } });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  const owner = sim.registry.get('faction_meridian');
  const updates = [];
  const account = owner._tickAccount;
  owner._tickAccount = function (state, ledger, dt, now) {
    updates.push([state.tick, Math.round(dt / SIM_DT)]);
    return account.call(this, state, ledger, dt, now);
  };
  sim.runTicks(8);
  assert.deepEqual(updates, [[1, 1], [4, 3], [8, 4]]);
  owner.update(SIM_DT, sim.state);
  assert.deepEqual(updates.at(-1), [8, 1], 'standalone updates have no hidden stride accumulator');
});

test('an idle near owner is decided and admitted only on its scheduled production ticks', () => {
  const probes = [];
  const turns = [];
  const systems = [{
    name: 'understoryGardens',
    hasWork(state) { probes.push(state.tick); return true; },
    update(dt, state, scans, admitted) { turns.push([state.tick, admitted]); },
  }];
  const sim = createSimulation({ systems, runtimeConfig: { profileId: 'production' } });
  try {
    sim.state.mode = 'flight';
    sim.runTicks(14);
  } finally { sim.dispose(); }
  assert.deepEqual(probes, [1, 2, 8, 14]);
  assert.deepEqual(turns, [[1, true], [2, true], [8, true], [14, true]]);
});
