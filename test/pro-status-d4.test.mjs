import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState } from '../src/combat/runtime.js';
import { createStatusService } from '../src/combat/statuses.js';

const BURN = 'status_burning', CRYO = 'status_cryo_lock';

function fixture() {
  const state = { tick: 0, simTime: 0, combat: {}, meta: { seed: 4242 } };
  ensureCombatState(state);
  const entity = { id: 2, type: 'ship', alive: true, team: 1,
    pos: { x: 0, z: 0 }, hull: 1000, hullMax: 1000 };
  const catalog = createCombatCatalog();
  const runtime = ensureCombatant(state, entity, catalog);
  const bus = createBus(), applied = [], packets = [];
  bus.on('combat:statusApplied', receipt => applied.push(receipt));
  const statuses = createStatusService({ state, catalog, bus });
  const at = tick => { state.tick = tick; state.simTime = tick / 60; };
  const schedule = (id, stacks = 1, patch = {}, source = {}) => statuses.schedule(entity, runtime,
    { id, stacks, applyTick: state.tick, ...patch }, { attackerId: 1, ...source });
  const advance = tick => {
    at(tick);
    return statuses.advance(entity, runtime, request => { packets.push(request); return { ok: true }; });
  };
  return { state, entity, runtime, catalog, statuses, applied, packets, schedule, at, advance };
}

test('D4: cryo removes every burning stack before a same-tick periodic packet', () => {
  const h = fixture();
  h.schedule(BURN, 3); h.advance(0);
  assert.equal(h.runtime.statuses[BURN].stacks, 3);
  h.at(30); h.schedule(CRYO); h.advance(30);
  assert.equal(h.runtime.statuses[BURN], undefined);
  assert.equal(h.runtime.statuses[CRYO].stacks, 1);
  assert.equal(h.packets.length, 0, 'the fire is out before its due thermal packet');
  const cleared = h.state.combat.trace.events.find(row => row.kind === 'status.cleared' && row.statusId === BURN);
  assert.equal(cleared?.reason, 'cryo');
});

test('D4: burning is refused with reason cryo while cryo is active, including sustained ignition', () => {
  const h = fixture();
  h.schedule(CRYO); h.advance(0);
  for (const source of [{}, { sustainedBurn: true }]) {
    assert.deepEqual(h.schedule(BURN, 1, {}, source), { ok: false, reason: 'cryo' });
  }
  assert.equal(h.runtime.pendingStatuses.length, 0);
  assert.deepEqual(h.applied.map(row => row.statusId), [CRYO]);
});

for (const order of [[BURN, CRYO], [CRYO, BURN]]) {
  test(`D4: cryo wins a same-tick queued pair in ${order.join(' then ')} order`, () => {
    const h = fixture();
    for (const id of order) assert.equal(h.schedule(id, 3, { applyTick: 1 }).ok, true);
    h.advance(1);
    assert.equal(h.runtime.statuses[BURN], undefined);
    assert.equal(h.runtime.statuses[CRYO].stacks, 3);
    assert.deepEqual(h.applied.map(row => row.statusId), [CRYO]);
    assert.equal(h.packets.length, 0);
  });
}

test('D4: extinguishing discards queued burning instead of resurrecting it later', () => {
  const h = fixture();
  h.schedule(BURN, 2); h.advance(0);
  h.schedule(BURN, 1, { applyTick: 20 });
  h.schedule(BURN, 1, { applyTick: 200 });
  h.at(1); h.schedule(CRYO); h.advance(1);
  assert.equal(h.runtime.pendingStatuses.length, 0);
  h.advance(20); h.advance(201);
  assert.equal(h.runtime.statuses[BURN], undefined);
  assert.equal(h.packets.length, 0);
});

test('D4: an expired cryo key does not refuse a new burn before the expiry sweep', () => {
  const h = fixture();
  h.schedule(CRYO); h.advance(0);
  const end = h.runtime.statuses[CRYO].expiresTick;
  h.at(end);
  assert.equal(h.schedule(BURN).ok, true);
  h.advance(end);
  assert.equal(h.runtime.statuses[CRYO], undefined);
  assert.equal(h.runtime.statuses[BURN].stacks, 1);
});

test('D4: scheduling future cryo extinguishes on its application tick, without changing the burning packet', () => {
  const h = fixture();
  h.schedule(BURN, 3); h.advance(0);
  h.schedule(CRYO, 1, { applyTick: 60 });
  h.advance(30);
  assert.equal(h.runtime.statuses[BURN].stacks, 3);
  assert.equal(h.packets.length, 1);
  assert.equal(h.packets[0].packet.channels.thermal, 12);
  h.advance(60);
  assert.equal(h.runtime.statuses[BURN], undefined);
  assert.equal(h.packets.length, 1, 'no second periodic hit after extinguishing');
});

test('D4: admitted cryo on a spread beat stops outgoing and incoming fire; refused cryo does not', () => {
  for (const immune of [false, true]) {
    const h = fixture();
    const neighbor = { ...h.entity, id: 3, pos: { x: 50, z: 0 }, radius: 10 };
    h.entity.radius = 10;
    h.state.entities = new Map([[h.entity.id, h.entity], [neighbor.id, neighbor]]);
    h.state.entityList = [h.entity, neighbor];
    const neighborRuntime = ensureCombatant(h.state, neighbor, h.catalog);
    const cryo = h.catalog.statuses.get(CRYO);
    h.catalog.statuses.set(CRYO, { ...cryo, immunityTags: ['cryo_immune'] });
    h.schedule(BURN); h.advance(0);
    h.schedule(CRYO, 1, { applyTick: 6 });
    if (immune) h.runtime.immunityTags.push('cryo_immune');
    h.at(6);
    assert.deepEqual(h.schedule(BURN), immune ? { ok: true } : { ok: false, reason: 'cryo' });
    // Advancing the neighbor first exercises the one global batch, before the cold body.
    h.statuses.advance(neighbor, neighborRuntime, () => ({ ok: true }));
    h.advance(6);
    assert.equal(neighborRuntime.pendingStatuses.some(row => row.id === BURN), immune);
    assert.equal(!!h.runtime.statuses[BURN], immune);
    assert.equal(!!h.runtime.statuses[CRYO], !immune);
  }
});
