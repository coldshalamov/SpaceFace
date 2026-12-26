import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { getSimStepProfiler } from '../src/core/simStepProfiler.js';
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

test('scheduled dispatch decides all three once per turn and runs them in Adventure', () => {
  // 6ad57096a9 narrowed the faction five to Adventure and cf7738d32c loads these owners
  // only there; in Swarm the schedule never turns them at all (probed: zero decisions).
  const f = boot('adventure');
  try {
    const calls = owners.map((o) => countUpdates(f.sys(o.name)));
    const rawProbes = owners.map((o) => f.sys(o.name).hasWork);
    const probes = owners.map(() => 0);
    owners.forEach((o, i) => {
      const sys = f.sys(o.name);
      sys.hasWork = function (state) { probes[i]++; return rawProbes[i].call(this, state); };
    });
    for (let i = 0; i < 30; i++) {
      const gates = owners.map((o, n) => rawProbes[n].call(f.sys(o.name), f.state));
      // Adventure never sleeps: every owner is admitted on every scheduled turn.
      assert.ok(gates.every(Boolean), 'all three gates open in adventure');
      const before = calls.map((c) => c.n);
      const beforeProbes = probes.slice();
      f.sim.step();
      for (let n = 0; n < owners.length; n++) {
        assert.equal(probes[n] - beforeProbes[n], 1, owners[n].name + ' decides once per scheduled update');
        assert.equal(calls[n].n - before[n], 1, owners[n].name + ' runs once when admitted');
      }
    }
  } finally { f.sim.dispose(); }
});

test('Verge applies the posture standing moves it to, on the next tick', () => {
  const f = boot('adventure');
  try {
    const verge = f.sys('vergeCourt');
    f.sim.step(); f.sim.step();
    assert.equal(verge.hasWork(f.state), true, 'adventure always has work');
    const level = f.state.verge.treatment.level;
    // Standing changes the posture the tick owes: the next tick applies it.
    f.state.factions = f.state.factions || {};
    f.state.factions.faction_verge_layers = { ...(f.state.factions.faction_verge_layers || {}), rep: 900 };
    assert.equal(verge.hasWork(f.state), true, 'a posture owed keeps the owner admitted');
    f.sim.step();
    assert.notEqual(f.state.verge.treatment.level, level, 'the owed posture landed');
    assert.equal(verge.hasWork(f.state), true, 'still admitted in adventure');
    f.state.verge.scans.pendingPatrol = 3;
    assert.equal(verge.hasWork(f.state), true);
    f.state.verge.scans.pendingPatrol = null;
    assert.equal(verge.hasWork(f.state), true);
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

test('a new obligation or live courier wakes its owner on the first scheduled tick', () => {
  const checkWake = (woken, spawn, verify = null) => {
    const f = boot('adventure');
    try {
      f.sim.step(); // Let Verge settle its initial border posture.
      const boxes = {};
      for (const definition of owners) {
        const name = definition.name;
        const owner = f.sys(name);
        const realProbe = owner.hasWork;
        const realUpdate = owner.update;
        boxes[name] = { probes: 0, updates: 0, admissions: [] };
        owner.hasWork = function (state) { boxes[name].probes++; return realProbe.call(this, state); };
        owner.update = function (...args) {
          boxes[name].updates++;
          boxes[name].admissions.push(args.length > 3 ? args[3] : undefined);
          return realUpdate.apply(this, args);
        };
      }
      const expectTick = (expectedWoken) => {
        const before = Object.fromEntries(Object.entries(boxes).map(([n, b]) => [n, [b.probes, b.updates]]));
        f.sim.step();
        for (const name of Object.keys(boxes)) {
          assert.equal(boxes[name].probes - before[name][0], 1, name + ' decides once per scheduled update');
          // Adventure admits every owner every turn; the woken owner is the one whose
          // work the verify step observes, not the only one that ran.
          assert.equal(boxes[name].updates - before[name][1], 1, name + ' runs on the scheduled tick');
          assert.equal(boxes[name].admissions.at(-1), true, name + ' receives its admission');
        }
      };
      expectTick(null); // Quiet turn: one probe and one admitted update each.
      spawn(f);
      expectTick(woken);
      if (verify) verify(f);
    } finally { f.sim.dispose(); }
  };
  checkWake('archiveRedaction',
    (f) => body(f.sim, { archiveCourier: true }, 300, 'ship'),
    (f) => assert.equal(f.state.archive.traffic.sectorId, 'dormant_three_test',
      'archive processed the live courier on its wake tick'));
  checkWake('frontierHomesteads',
    (f) => body(f.sim, { frontierRaider: true }, 300, 'ship'));
  checkWake('vergeCourt',
    (f) => body(f.sim, { machineKind: 'auditor' }, 5000, 'wreck'));
});

test('measured and ordinary scheduled turns agree for the three owners', (t) => {
  const profiler = getSimStepProfiler();
  t.after(() => { profiler.setEnabled(false); profiler.reset(); });
  const trace = (measured) => {
    profiler.setEnabled(measured);
    if (measured) profiler.reset();
    const f = boot('adventure');
    try {
      const log = [];
      for (const definition of owners) {
        const id = definition.name;
        const owner = f.sys(id);
        const realProbe = owner.hasWork;
        const realUpdate = owner.update;
        owner.hasWork = function (state) { log.push(id + '.probe'); return realProbe.call(this, state); };
        owner.update = function (...args) {
          log.push(id + '.update:' + (args.length > 3 ? args[3] : 'direct'));
          return realUpdate.apply(this, args);
        };
      }
      f.sim.step();
      f.sim.step();
      body(f.sim, { archiveCourier: true }, 300, 'ship');
      body(f.sim, { frontierRaider: true }, 320, 'ship');
      body(f.sim, { machineKind: 'auditor' }, 5000, 'wreck');
      f.sim.step(); f.sim.step();
      return {
        log,
        archive: JSON.stringify(f.state.archive),
        frontier: JSON.stringify(f.state.frontier),
        verge: JSON.stringify(f.state.verge),
      };
    } finally { f.sim.dispose(); }
  };
  const ordinary = trace(false);
  const measured = trace(true);
  assert.deepEqual(measured, ordinary);
  for (const id of ['archiveRedaction', 'frontierHomesteads', 'vergeCourt']) {
    assert.ok(ordinary.log.includes(id + '.update:true'), id + ' was admitted by scheduled dispatch');
    assert.ok(profiler.lastTick().systems.some((row) => row.id === id), id + ' has a profiling row');
  }
});

test('unversioned empty ledger slices wake the three owners to normalize', () => {
  const f = boot('adventure');
  try {
    const arch = f.sys('archiveRedaction'), fr = f.sys('frontierHomesteads'), verge = f.sys('vergeCourt');
    f.state.archive = {};
    f.state.frontier = {};
    f.state.verge = {};
    assert.equal(arch.hasWork(f.state), true, 'unnormalized archive wakes to heal');
    assert.equal(fr.hasWork(f.state), true, 'unnormalized frontier wakes to heal');
    assert.equal(verge.hasWork(f.state), true, 'unnormalized verge wakes to heal');
    f.sim.step();
    assert.ok(Array.isArray(f.state.archive.accessions) && !Array.isArray(f.state.archive.circulated));
    assert.ok(Array.isArray(f.state.frontier.justice) && Array.isArray(f.state.frontier.vendettas));
    assert.ok(Array.isArray(f.state.verge.violations) && Array.isArray(f.state.verge.incidents));
  } finally { f.sim.dispose(); }
});

test('malformed ledgers load to the same normalized record and never sleep unhealed', () => {
  // Healing ticks only run where the schedule turns the owners (Adventure, per
  // 6ad57096a9/cf7738d32c); the deserialize half below keeps the Swarm probe check.
  const heal = boot('adventure');
  try {
    // Hand-cut, unnormalized books answer "work": update() heals them as the old tick did.
    heal.state.archive = { copiedLogs: 'nope' };
    heal.state.frontier = { homesteads: 'x' };
    heal.state.verge = { violations: 7 };
    for (const o of owners) assert.equal(heal.sys(o.name).hasWork(heal.state), true, `${o.name} wakes to heal`);
    heal.sim.step();
    assert.ok(Array.isArray(heal.state.archive.copiedLogs) && Array.isArray(heal.state.archive.marks));
    assert.ok(Array.isArray(heal.state.frontier.homesteads));
    assert.ok(Array.isArray(heal.state.verge.violations));
  } finally { heal.sim.dispose(); }
  const f = boot();
  try {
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
