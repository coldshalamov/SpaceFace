import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { runSession } from '../src/systems/runSession.js';
import { archiveRedaction, ensureArchiveState } from '../src/systems/faction_archive.js';
import { vergeCourt, ensureVergeState } from '../src/systems/faction_verge.js';
import { frontierHomesteads, ensureFrontierState } from '../src/systems/faction_frontier.js';
import { SYSTEM_IDLE, PRODUCTION_UPDATE_ORDER } from '../src/runtime/authoritativeSystemManifest.js';

const owners = [archiveRedaction, vergeCourt, frontierHomesteads];
const body = (sim, data = {}, x = 200, type = 'wreck', extra = {}) => sim.spawn({
  type, team: 0, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, mass: 24,
  hull: 100, hullMax: 100, collides: true, data, ...extra,
});
function boot(kind = 'survival') {
  const bus = createBus();
  const sim = createSimulation({ seed: 1729, bus, systems: [runSession, ...owners] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'dormant_three_test';
  state.playerId = body(sim, {}, 0, 'ship').id;
  bus.emit('run:beginRequested', { kind, ruleset: kind === 'survival' ? 'swarm' : null, seed: 1729 });
  assert.equal(state.run.kind, kind);
  return { sim, state, bus, sys: (name) => sim.registry.get(name) };
}
function countUpdates(sys) {
  const real = sys.update;
  const box = { n: 0 };
  sys.update = function counted(...args) { box.n++; return real.apply(this, args); };
  return box;
}

test('the manifest names the three owners and each exports its probe', () => {
  for (const o of owners) {
    assert.equal(SYSTEM_IDLE[o.name], 'hasWork');
    assert.ok(PRODUCTION_UPDATE_ORDER.includes(o.name), `${o.name} is a production owner`);
    assert.equal(typeof o.hasWork, 'function');
  }
});

test('Swarm sleeps all three on closed ticks and writes nothing', () => {
  const f = boot();
  try {
    const calls = owners.map((o) => countUpdates(f.sys(o.name)));
    for (let i = 0; i < 30; i++) {
      for (const o of owners) {
        const gate = f.sys(o.name).hasWork(f.state);
        if (o.name === 'archiveRedaction') assert.equal(gate, false, 'archive quiet');
        if (o.name === 'frontierHomesteads') assert.equal(gate, false, 'frontier quiet');
      }
      const snap = JSON.stringify([f.state.archive, f.state.frontier]);
      const before = calls.map((c) => c.n);
      f.sim.step();
      assert.equal(calls[0].n, before[0], 'archive skipped');
      assert.equal(calls[2].n, before[2], 'frontier skipped');
      assert.equal(JSON.stringify([f.state.archive, f.state.frontier]), snap);
    }
  } finally { f.sim.dispose(); }
});

test('Verge sleeps once its posture is at rest, and wakes when standing moves it', () => {
  const f = boot();
  try {
    const verge = f.sys('vergeCourt');
    f.sim.step(); f.sim.step();
    assert.equal(verge.hasWork(f.state), false, 'dormant and settled');
    const level = f.state.verge.treatment.level;
    // Standing changes the posture the dormant tick owes: the probe wakes, the tick applies it.
    f.state.factions = f.state.factions || {};
    f.state.factions.faction_verge_layers = { ...(f.state.factions.faction_verge_layers || {}), rep: 900 };
    assert.equal(verge.hasWork(f.state), true, 'a posture owed wakes the owner');
    f.sim.step();
    assert.notEqual(f.state.verge.treatment.level, level, 'the owed posture landed');
    assert.equal(verge.hasWork(f.state), false, 'settled again');
    // A pending patrol or live machine wakes it outright.
    f.state.verge.scans.pendingPatrol = 3;
    assert.equal(verge.hasWork(f.state), true);
    f.state.verge.scans.pendingPatrol = null;
    assert.equal(verge.hasWork(f.state), false);
  } finally { f.sim.dispose(); }
});

test('an open row, a deed or a live body wakes the owner; Adventure never sleeps', () => {
  const f = boot();
  try {
    const arch = f.sys('archiveRedaction'), fr = f.sys('frontierHomesteads'), verge = f.sys('vergeCourt');
    f.state.archive.marks.push({ id: 'm1' });
    assert.equal(arch.hasWork(f.state), true);
    f.state.archive.marks.length = 0;
    f.state.archive.expungedUntil = 5;
    assert.equal(arch.hasWork(f.state), true);
    f.state.archive.expungedUntil = 0;
    assert.equal(arch.hasWork(f.state), false);
    f.state.frontier.debts.push({ id: 'd1' });
    assert.equal(fr.hasWork(f.state), true);
    f.state.frontier.debts.length = 0;
    f.state.frontier.deeds = 1;
    assert.equal(fr.hasWork(f.state), true);
    f.state.frontier.deeds = 0;
    assert.equal(fr.hasWork(f.state), false);
    f.state.verge.violations.push({ id: 'v1' });
    assert.equal(verge.hasWork(f.state), true);
    f.state.verge.violations.length = 0;
    body(f.sim, { archiveCourier: true }, 300, 'ship');
    assert.equal(arch.hasWork(f.state), true, 'a live courier wakes the archive');
  } finally { f.sim.dispose(); }
  const a = boot('adventure');
  try {
    for (const o of owners) assert.equal(a.sys(o.name).hasWork(a.state), true, `${o.name} runs in Adventure`);
  } finally { a.sim.dispose(); }
});

test('malformed ledgers load to the same normalized record and never sleep unhealed', () => {
  const f = boot();
  try {
    // Hand-cut, unnormalized books answer "work": update() heals them as the old tick did.
    f.state.archive = { copiedLogs: 'nope' };
    f.state.frontier = { homesteads: 'x' };
    f.state.verge = { violations: 7 };
    for (const o of owners) assert.equal(f.sys(o.name).hasWork(f.state), true, `${o.name} wakes to heal`);
    f.sim.step();
    assert.ok(Array.isArray(f.state.archive.copiedLogs) && Array.isArray(f.state.archive.marks));
    assert.ok(Array.isArray(f.state.frontier.homesteads));
    assert.ok(Array.isArray(f.state.verge.violations));
    // Loading through the owners' own seams normalizes at load, so the sleeping tick finds it clean.
    f.sys('archiveRedaction').deserialize({ copiedLogs: [null, { id: 'c' }], marks: 4, seq: -3 });
    f.sys('frontierHomesteads').deserialize({ leads: 'no', sites: [] });
    f.sys('vergeCourt').deserialize({ violations: 'no', treatment: { level: 99 } });
    assert.equal(f.state.verge.treatment.level, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(ensureFrontierState(f.state))), JSON.parse(JSON.stringify(f.state.frontier)));
    assert.deepEqual(JSON.parse(JSON.stringify(ensureVergeState(f.state))), JSON.parse(JSON.stringify(f.state.verge)));
    assert.equal(f.sys('frontierHomesteads').hasWork(f.state), false, 'loaded clean frontier sleeps');
  } finally { f.sim.dispose(); }
});
