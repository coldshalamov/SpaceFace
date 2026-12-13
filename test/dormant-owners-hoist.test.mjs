import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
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

test('Swarm sleeps both owners on closed ticks and wakes vael while a Vael hull lives', () => {
  const f = boot();
  try {
    const vael = f.sys('vaelLiens'), under = f.sys('understoryGardens');
    const vaelCalls = countUpdates(vael), underCalls = countUpdates(under);
    let vaelOpen = 0, vaelClosed = 0;
    const tick = (n) => {
      for (let i = 0; i < n; i++) {
        const open = vael.hasWork(f.state);
        const before = vaelCalls.n;
        const rngProbe = JSON.stringify(f.state.vael);
        f.sim.step();
        // Oracle: a gate-open tick reaches update(); a gate-closed tick never does and
        // leaves the ledger byte-identical.
        if (open) { vaelOpen++; assert.equal(vaelCalls.n, before + 1, 'gate-open tick runs update'); }
        else {
          vaelClosed++;
          assert.equal(vaelCalls.n, before, 'gate-closed tick skips update');
          assert.equal(JSON.stringify(f.state.vael), rngProbe, 'closed tick wrote nothing');
        }
      }
    };
    tick(40);
    assert.equal(vaelOpen, 0);
    assert.equal(vaelClosed, 40);
    assert.equal(underCalls.n, 0, 'understory sleeps in a quiet arena');

    // A Warden escort carries faction_vael in Swarm: the gate opens while it lives.
    const warden = body(f.sim, {}, 300, 'ship', { factionId: 'faction_vael' });
    tick(10);
    assert.equal(vaelOpen, 10);
    assert.ok(vaelCalls.n >= 10);
    // The sector visit the open gate wrote is itself owed ledger, so vael stays awake after the
    // hull is gone (exactly what the old in-update gate did): an idle skip never strands it.
    warden.alive = false;
    assert.equal(vael.hasWork(f.state), true, 'a recorded visit keeps the ledger awake');

    // A reef or an owed favour wakes the Understory.
    body(f.sim, { understoryGarden: true }, 400, 'station');
    f.sim.step();
    assert.ok(underCalls.n >= 1, 'a live reef keeps the Understory awake');
  } finally { f.sim.dispose(); }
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
    assert.equal(u.notice, 0);
  } finally { f.sim.dispose(); }
});
