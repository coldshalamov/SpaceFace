import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDomainPathUpdate, canonicalSignature, configureDomainMirroring,
  createDomainDiffer, createDomainProbeChecker, DOMAIN_COLD_TICKS,
} from '../src/sim/runtime/simReadModel.js';

test('production signature comparison preserves complete probe wire values through mutation and reset', () => {
  configureDomainMirroring({});
  const state = {
    fuel: { current: 20 },
    player: { credits: 100, cargo: { ore: 2 } },
    run: { kind: 'survival', phase: 'active', wave: 1 },
    economy: { markets: { station: { history: Array.from({ length: 64 }, (_, tick) => ({ tick, price: 100 + tick })) } } },
    combat: { attachments: { byId: { line: { restLength: 80, state: 'active' } } } },
  };
  const production = createDomainDiffer();
  const probed = createDomainDiffer({ probe: true });
  const mirror = new Map();
  const checker = createDomainProbeChecker(mirror);
  for (let tick = 0; tick <= DOMAIN_COLD_TICKS * 2; tick++) {
    state.fuel.current = tick;
    if (tick === 3) state.player.cargo.ore = 0;
    if (tick === 5) state.economy.markets.station.history[0].price = 777;
    if (tick === 7) state.combat.attachments.byId.line.restLength = 18;
    if (tick === 11) state.run = null;
    if (tick === 12) state.run = { kind: 'survival', phase: 'draft', wave: 2 };
    if (tick === 13) state.run = null;
    if (tick === 15) delete state.player.cargo.ore;
    if (tick === 21) delete state.economy.markets.station;
    if (tick === 35) state.economy.markets.station = { history: [{ tick, price: 12 }] };
    const live = production.diff(state, tick);
    const diagnostic = probed.diff(state, tick);
    assert.deepEqual(live.updates, diagnostic.updates, `wire at reply ${tick}`);
    assert.equal(live.shipBytes, diagnostic.shipBytes);
    assert.equal(live.signedBytes, diagnostic.signedBytes);
    assert.equal(live.probe, null);
    for (const update of live.updates) applyDomainPathUpdate(mirror, update, new WeakSet());
    assert.deepEqual(checker.consume(diagnostic.probe).events, [], `probe at reply ${tick}`);
  }
  assert.equal(canonicalSignature(mirror.get('economy')), canonicalSignature(state.economy));
  assert.deepEqual(mirror.get('player'), state.player);
  assert.equal(mirror.get('run'), null);
});

test('repeated cable shapes keep canonical field order, cycles and per-reply aliases', () => {
  configureDomainMirroring({});
  const differ = createDomainDiffer();
  const motor = { phase: -0, 'gear"': 1 };
  motor.link = motor;
  const byId = { a: { tension: 1, motor }, b: { tension: 2, motor } };
  const state = { combat: { attachments: { byId } } };
  const read = tick => differ.diff(state, tick).updates.filter(u => u.segs.length === 4 && u.segs[2] === 'byId');
  const first = read(0);
  assert.equal(first.length, 2);
  assert.equal(first[0].v.motor, first[1].v.motor);
  assert.equal(first[0].v.motor.link, first[0].v.motor);
  assert.equal(first[0].bytes, canonicalSignature(byId.a).length);
  byId.b = { motor, tension: 2 };
  assert.deepEqual(read(1), []);
  motor.phase = 0;
  const changed = read(2);
  assert.equal(changed.length, 2);
  assert.equal(changed[0].v.motor, changed[1].v.motor);
  assert.notEqual(changed[0].v.motor, first[0].v.motor);
  assert.ok(Object.is(first[0].v.motor.phase, -0));
  delete motor['gear"'];
  motor.stage = 1;
  const renamed = read(3);
  assert.equal(renamed.length, 2);
  assert.equal(renamed[0].bytes, canonicalSignature(byId.a).length);
});

test('a live differ refreshes cached path rules when the mirror profile changes', t => {
  configureDomainMirroring({});
  t.after(() => configureDomainMirroring({}));
  const differ = createDomainDiffer();
  const state = { player: { cargo: { ore: 9, fuel: 2 } } };
  const cargo = tick => differ.diff(state, tick).updates.find(u => u.segs.join('.') === 'player.cargo');
  assert.deepEqual(cargo(0).v, state.player.cargo);
  configureDomainMirroring({ leafViews: [{ segs: ['player', 'cargo'], leafSegs: 2, drop: ['fuel'] }] });
  assert.deepEqual(cargo(1).v, { ore: 9 });
  state.player.cargo.fuel = 8;
  assert.equal(cargo(2), undefined);
  configureDomainMirroring({});
  assert.deepEqual(cargo(3).v, { ore: 9, fuel: 8 });
});

test('a due scalar leaf retains exact signature bytes and publishes signed zero and kind changes', () => {
  configureDomainMirroring({});
  const differ = createDomainDiffer({ probe: true });
  const state = { run: { phase: 'active', wave: 1, spawnedThreat: 0 } };
  const segs = ['run', 'spawnedThreat'];
  const path = segs.join('.');
  const find = result => result.updates.find(update => update.segs.join('.') === path);
  const due = tick => {
    assert.equal(differ.invalidateLeaf(path), true);
    return differ.diff(state, tick);
  };
  const first = differ.diff(state, 0);
  const slot = differ.paths.get(path);
  assert.deepEqual(find(first), { segs, v: 0, bytes: 3 });
  const initialDigest = slot.digest;
  const unchanged = due(1);
  assert.equal(find(unchanged), undefined);
  assert.equal(slot.lastSign, 1, 'an unchanged due scalar still counts as signed');
  assert.equal(slot.bytes, 3);
  assert.equal(slot.digest, initialDigest);

  state.run.spawnedThreat = -0;
  const negativeZero = due(2);
  assert.deepEqual(find(negativeZero), { segs, v: -0, bytes: 4 });
  assert.notEqual(slot.digest, initialDigest);
  state.run.spawnedThreat = NaN;
  assert.deepEqual(find(due(3)), { segs, v: NaN, bytes: 5 });
  assert.equal(find(due(4)), undefined, 'a second NaN has the same wire signature');

  const mutable = { count: 0 };
  state.run.spawnedThreat = mutable;
  const objectBytes = canonicalSignature(mutable).length;
  assert.deepEqual(find(due(5)), { segs, v: { count: 0 }, bytes: objectBytes });
  mutable.count = 1;
  assert.deepEqual(find(due(6)), { segs, v: { count: 1 }, bytes: objectBytes });
  state.run.spawnedThreat = 0;
  assert.deepEqual(find(due(7)), { segs, v: 0, bytes: 3 });
  assert.equal(slot.digest, initialDigest);
});

test('combat table sends one roster, then preserves retained rows across corrections, recycling and full replay', () => {
  configureDomainMirroring({});
  const state = { combat: { entities: {} } };
  const rows = state.combat.entities;
  for (let id = 1; id <= 48; id++) rows[id] = { entityId: id, heat: 2, statuses: {}, occupantGeneration: 1 };
  const diff = createDomainDiffer({ probe: true });
  const mirror = new Map();
  const checker = createDomainProbeChecker(mirror);
  let tick = 0;
  function publish(republish = false) {
    diff.invalidateSubtree('combat.entities', { republish });
    const { updates, probe } = diff.diff(state, tick++);
    for (const update of structuredClone(updates)) applyDomainPathUpdate(mirror, update, new Set());
    assert.deepEqual(checker.consume(probe).events, []);
    assert.deepEqual(mirror.get('combat').entities, state.combat.entities);
    return updates.find(u => u.segs.join('.') === 'combat.entities');
  }

  const initial = publish();
  const roster = mirror.get('combat').entities;
  const retained = roster[3];
  assert.equal(publish(), undefined);
  rows[3].statuses.ion = { until: 8 };
  delete rows[1];
  rows[51] = { heat: 8, occupantGeneration: 2 };
  const delta = publish();
  assert.deepEqual(delta.removed, ['1']);
  assert.deepEqual(Object.keys(delta.v), ['3', '51']);
  assert.ok(delta.bytes < initial.bytes / 4);
  assert.equal(roster[3], retained);
  assert.equal(publish(), undefined);
  assert.equal(publish(), undefined);
  rows[3].statuses.ion.until = 11;
  assert.deepEqual(Object.keys(publish().v), ['3']);
  rows[3].heat = -0;
  rows[3].statuses.ion = { sequence: [1, 2] };
  publish();
  assert.equal(publish(), undefined);
  rows[3].heat = 0;
  rows[3].statuses.ion.sequence[0] = 4;
  assert.deepEqual(Object.keys(publish().v), ['3']);
  rows[3] = { heat: 9, occupantGeneration: 3 };
  publish();
  assert.equal(publish(true).removed, undefined);
  state.combat.entities = null;
  publish();
  state.combat.entities = {};
  publish();
  state.combat.entities = null;
  publish();
});
