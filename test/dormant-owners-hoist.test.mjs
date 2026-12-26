import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { getSimStepProfiler } from '../src/core/simStepProfiler.js';
import { runSession } from '../src/systems/runSession.js';
import { vaelLiens, ensureVaelState } from '../src/systems/faction_vael.js';
import { understoryGardens, ensureUnderstoryState } from '../src/systems/faction_understory.js';
import { SYSTEM_IDLE, PRODUCTION_UPDATE_ORDER } from '../src/runtime/authoritativeSystemManifest.js';

const owners = [vaelLiens, understoryGardens];
const body = (sim, data = {}, x = 200, type = 'wreck', extra = {}) => sim.spawn({
  type, team: 0, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, mass: 24,
  hull: 100, hullMax: 100, collides: true, data, ...extra,
});
function boot(kind = 'survival') {
  const bus = createBus();
  const sim = createSimulation({ seed: 1729, bus, systems: [runSession, ...owners] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'dormant_owner_test';
  state.playerId = body(sim, {}, 0, 'ship').id;
  bus.emit('run:beginRequested', { kind, ruleset: kind === 'survival' ? 'swarm' : null, seed: 1729 });
  assert.equal(state.run.kind, kind);
  return { sim, state, bus, sys: (name) => sim.registry.get(name) };
}
// Count real update() entries without changing what they do.
function countUpdates(sys) {
  const real = sys.update;
  const box = { n: 0 };
  sys.update = function counted(...args) { box.n++; return real.apply(this, args); };
  return box;
}

test('the manifest names exactly the owners that export an O(1) probe', () => {
  for (const [id, probe] of Object.entries(SYSTEM_IDLE)) {
    if (!owners.some((o) => o.name === id)) continue; // the other owners are pinned in dormant-owners-three
    assert.ok(PRODUCTION_UPDATE_ORDER.includes(id), `${id} is a production owner`);
    const owner = owners.find((o) => o.name === id);
    assert.equal(typeof owner?.[probe], 'function', `${id} exports ${probe}`);
  }
});

test('scheduled dispatch decides both owners once per turn and runs them in Adventure', () => {
  // 6ad57096a9 narrowed the faction five to Adventure and cf7738d32c loads these owners
  // only there; in Swarm the schedule never turns them at all (probed: zero decisions).
  const f = boot('adventure');
  try {
    const vael = f.sys('vaelLiens'), under = f.sys('understoryGardens');
    const vaelCalls = countUpdates(vael), underCalls = countUpdates(under);
    const realVaelProbe = vael.hasWork, realUnderProbe = under.hasWork;
    let vaelProbes = 0, underProbes = 0;
    vael.hasWork = function (state) { vaelProbes++; return realVaelProbe.call(this, state); };
    under.hasWork = function (state) { underProbes++; return realUnderProbe.call(this, state); };
    let vaelOpen = 0, vaelClosed = 0;
    const tick = (n) => {
      for (let i = 0; i < n; i++) {
        const open = realVaelProbe.call(vael, f.state);
        const before = vaelCalls.n;
        const beforeVaelProbes = vaelProbes;
        const beforeUnderProbes = underProbes;
        const rngProbe = JSON.stringify(f.state.vael);
        f.sim.step();
        // Dispatch decides each owner exactly once per scheduled turn, and the
        // admission travels into update(), so an admitted update never probes again.
        // In Adventure hasWork is always true: every turn is admitted and runs.
        assert.equal(vaelProbes - beforeVaelProbes, 1, 'one vael idle decision per scheduled update');
        assert.equal(underProbes - beforeUnderProbes, 1, 'one understory idle decision per scheduled update');
        assert.equal(open, true, 'adventure gate is always open');
        vaelOpen++; assert.equal(vaelCalls.n, before + 1, 'admitted tick runs update');
      }
    };
    tick(40);
    assert.equal(vaelOpen, 40);
    assert.equal(vaelClosed, 0);
    assert.equal(underCalls.n, 40, 'understory runs every adventure turn');

    // A Warden escort carries faction_vael in Swarm: the gate opens while it lives.
    const warden = body(f.sim, {}, 300, 'ship', { factionId: 'faction_vael' });
    tick(10);
    assert.equal(vaelOpen, 50);
    assert.equal(vaelCalls.n, 50);
    // The sector visit the open gate wrote is itself owed ledger, so vael stays awake after the
    // hull is gone (exactly what the old in-update gate did): an idle skip never strands it.
    warden.alive = false;
    assert.equal(vael.hasWork(f.state), true, 'a recorded visit keeps the ledger awake');

    // A reef or an owed favour keeps the Understory running on the next eligible tick.
    body(f.sim, { understoryGarden: true }, 400, 'station');
    const underBefore = underCalls.n;
    f.sim.step();
    assert.equal(underCalls.n, underBefore + 1, 'a live reef runs the Understory update');
  } finally { f.sim.dispose(); }
});

test('scheduled dispatch decides each idle owner once, passes admission, and direct calls still probe', () => {
  const f = boot('adventure');
  try {
    const owners = [f.sys('vaelLiens'), f.sys('understoryGardens')];
    const boxes = owners.map((owner) => {
      const realProbe = owner.hasWork;
      const realUpdate = owner.update;
      const box = { owner, probes: 0, updates: 0, admissions: [], argumentsLength: [] };
      owner.hasWork = function (state) { box.probes++; return realProbe.call(this, state); };
      owner.update = function (...args) {
        box.updates++;
        box.admissions.push(args.length > 3 ? args[3] : undefined);
        box.argumentsLength.push(args.length);
        return realUpdate.apply(this, args);
      };
      return box;
    });
    const snapshotCounts = () => boxes.map((b) => [b.probes, b.updates]);
    let before = snapshotCounts();
    f.sim.step();
    boxes.forEach((box, i) => {
      assert.equal(box.probes - before[i][0], 1, box.owner.name + ' decides once on a quiet scheduled turn');
      // Adventure never sleeps: a quiet turn is still admitted and runs once.
      assert.equal(box.updates - before[i][1], 1, box.owner.name + ' runs on a quiet adventure turn');
    });

    // New work wakes each owner on the same eligible scheduled turn, carrying its admission.
    body(f.sim, {}, 300, 'ship', { factionId: 'faction_vael' });
    body(f.sim, { understoryGarden: true }, 400, 'station');
    before = snapshotCounts();
    f.sim.step();
    boxes.forEach((box, i) => {
      assert.equal(box.probes - before[i][0], 1, box.owner.name + ' decides once on an open scheduled turn');
      assert.equal(box.updates - before[i][1], 1, box.owner.name + ' runs once on an open scheduled turn');
      assert.equal(box.argumentsLength.at(-1), 4, box.owner.name + ' receives the schedule admission');
      assert.equal(box.admissions.at(-1), true, box.owner.name + ' admission is the probe result');
    });
    assert.ok(f.state.vael.visits.dormant_owner_test, 'vael processed the Warden on its wake tick');

    // Direct owner calls still make their own check and pass no admission.
    const vaelBox = boxes[0];
    let probes = vaelBox.probes, updates = vaelBox.updates;
    f.sys('vaelLiens').update(SIM_DT, f.state);
    assert.equal(vaelBox.probes - probes, 1, 'direct update probes itself');
    assert.equal(vaelBox.updates - updates, 1, 'direct update still runs');
    assert.equal(vaelBox.admissions.at(-1), undefined, 'direct call has no scheduled admission');
  } finally { f.sim.dispose(); }

  const quiet = boot();
  try {
    const owner = quiet.sys('understoryGardens');
    const realProbe = owner.hasWork;
    const realUpdate = owner.update;
    const box = { probes: 0, admission: undefined };
    owner.hasWork = function (state) { box.probes++; return realProbe.call(this, state); };
    owner.update = function (...args) {
      box.admission = args.length > 3 ? args[3] : undefined;
      return realUpdate.apply(this, args);
    };
    owner.update(SIM_DT, quiet.state);
    assert.equal(box.probes, 1, 'a direct call on a quiet owner probes once');
    assert.equal(box.admission, undefined);
    const probes = box.probes;
    owner.update(SIM_DT, quiet.state, undefined, false);
    assert.equal(box.probes, probes, 'an explicit closed admission skips the probe');
    assert.equal(box.admission, false);
  } finally { quiet.sim.dispose(); }
});

test('measured and ordinary scheduled turns make the same idle decisions', (t) => {
  const profiler = getSimStepProfiler();
  t.after(() => { profiler.setEnabled(false); profiler.reset(); });
  const trace = (measured) => {
    profiler.setEnabled(measured);
    if (measured) profiler.reset();
    const f = boot('adventure');
    try {
      const log = [];
      for (const [id, owner] of [['vael', f.sys('vaelLiens')], ['under', f.sys('understoryGardens')]]) {
        const realProbe = owner.hasWork;
        const realUpdate = owner.update;
        owner.hasWork = function (state) { log.push(id + '.probe'); return realProbe.call(this, state); };
        owner.update = function (...args) {
          log.push(id + '.update:' + (args.length > 3 ? args[3] : 'direct'));
          return realUpdate.apply(this, args);
        };
      }
      f.sim.step();
      body(f.sim, {}, 300, 'ship', { factionId: 'faction_vael' });
      f.sim.step(); f.sim.step();
      body(f.sim, { understoryGarden: true }, 400, 'station');
      f.sim.step(); f.sim.step();
      return { log, vael: JSON.stringify(f.state.vael), under: JSON.stringify(f.state.understory) };
    } finally { f.sim.dispose(); }
  };
  const ordinary = trace(false);
  const measured = trace(true);
  assert.deepEqual(measured, ordinary);
  assert.ok(ordinary.log.includes('vael.update:true'), 'admitted scheduled update ran');
  assert.ok(ordinary.log.includes('under.update:true'), 'admitted scheduled update ran');
  const rows = profiler.lastTick().systems.map((row) => row.id);
  assert.ok(rows.includes('vaelLiens'), 'measured tick profiles vaelLiens');
  assert.ok(rows.includes('understoryGardens'), 'measured tick profiles understoryGardens');
});

test('Swarm notices live changes of flag, marked cargo and outstanding mass after death', () => {
  const f = boot();
  try {
    const vael = f.sys('vaelLiens');
    const ready = () => vael.hasWork(f.state);
    const ship = body(f.sim, {}, 300, 'ship', { factionId: 'faction_free' });
    assert.equal(ready(), false);
    ship.factionId = 'faction_vael';
    assert.equal(ready(), true);
    ship.factionId = 'faction_free';
    assert.equal(ready(), false);
    const crate = body(f.sim, { vaelDebtor: true });
    assert.equal(ready(), true);
    crate.alive = false;
    assert.equal(ready(), false);
    const corpse = body(f.sim, { lienMass: 12 });
    corpse.alive = false;
    assert.equal(ready(), true);
  } finally { f.sim.dispose(); }
});

test('an open obligation keeps an owner awake, and Adventure never sleeps', () => {
  const f = boot();
  try {
    const vael = f.sys('vaelLiens'), under = f.sys('understoryGardens');
    assert.equal(vael.hasWork(f.state), false);
    assert.equal(under.hasWork(f.state), false);
    f.state.vael.invoices.push({ id: 'inv_1' });
    assert.equal(vael.hasWork(f.state), true);
    f.state.vael.invoices.length = 0;
    f.state.vael.book.stains = 1;
    assert.equal(vael.hasWork(f.state), true);
    f.state.vael.book.stains = 0;
    f.state.understory.debtCr = 5;
    assert.equal(under.hasWork(f.state), true);
    f.state.understory.debtCr = 0;
    f.state.understory.drops.push({ id: 'cache1' });
    assert.equal(under.hasWork(f.state), true);
    f.state.understory.drops.length = 0;
    assert.equal(under.hasWork(f.state), false);
  } finally { f.sim.dispose(); }
  const a = boot('adventure');
  try {
    assert.equal(a.sys('vaelLiens').hasWork(a.state), true);
    assert.equal(a.sys('understoryGardens').hasWork(a.state), true);
  } finally { a.sim.dispose(); }
});

test('an unversioned empty ledger slice wakes the owner to normalize it', () => {
  const f = boot('adventure');
  try {
    const vael = f.sys('vaelLiens'), under = f.sys('understoryGardens');
    f.state.vael = {};
    f.state.understory = {};
    assert.equal(vael.hasWork(f.state), true, 'an unnormalized Vael book wakes to heal');
    assert.equal(under.hasWork(f.state), true, 'an unnormalized Understory ledger wakes to heal');
    f.sim.step();
    assert.ok(Array.isArray(f.state.vael.invoices) && Array.isArray(f.state.vael.writs));
    assert.ok(Array.isArray(f.state.understory.drops) && Array.isArray(f.state.understory.whispers)
      && Array.isArray(f.state.understory.covers));
  } finally { f.sim.dispose(); }
});

test('loading a malformed ledger normalizes exactly as the old tick pass did', () => {
  const malformed = () => ({
    liens: { a: 5 },
    telegraphs: { t1: { fireAt: 'nope' } },
    invoices: [{ junk: true }, null],
    writs: 'nope',
    book: { clauses: -4, stains: 'x', tier: 99 },
    seq: -7,
  });
  const f = boot();
  try {
    const vael = f.sys('vaelLiens');
    vael.deserialize(malformed());
    f.bus.emit('save:loaded', {});
    const expected = JSON.parse(JSON.stringify(ensureVaelState({ vael: malformed() })));
    assert.deepEqual(JSON.parse(JSON.stringify(f.state.vael)), expected);
    f.state.run.kind = 'survival'; // a bare save:loaded reads as an Adventure load
    // Already normalized: the sleeping tick has nothing left to repair.
    const snap = JSON.stringify(f.state.vael);
    f.sim.step();
    assert.equal(JSON.stringify(f.state.vael), snap);

    f.state.understory = { gardens: [], drops: [{ id: 'x', kind: 'nope' }], favors: 'many', notice: 9 };
    f.bus.emit('save:loaded', {});
    // save:loaded keeps only the receiver/cache fields; whatever remains is fully normalized.
    const u = f.state.understory;
    assert.deepEqual(JSON.parse(JSON.stringify(ensureUnderstoryState({ understory: JSON.parse(JSON.stringify(u)) }))),
      JSON.parse(JSON.stringify(u)), 'a second normalization changes nothing');
    assert.equal(u.drops.length, 0);
    // 253a61e0fc rewrote the faction normalizers: an out-of-range notice clamps to [0,1].
    assert.equal(u.notice, 1);
  } finally { f.sim.dispose(); }
});
