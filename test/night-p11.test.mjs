// P11 (NIGHT-2 20261219T000100Z): one hit resolves its target/attacker/subsystem once.
// Literal expectations are derived by hand from the pre-change arithmetic
// (DAMAGE_MODEL in src/data/combatDefs.js: shield kinetic x0.82, hull kinetic x1.0;
// subsystem_weapon health 38, armor flat 1, kinetic multiplier 1.0; veteran difficulty
// scales NPC-vs-NPC and player-outgoing fire by 1.0, as in PH03 above us in
// test/damage-pen-bypass-clamp.test.mjs), so every value here is a before/after oracle:
// the dedupes must not move a single ledger field, trace row, or RNG draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter, friendlyFireRefuses } from '../src/combat/damage.js';
import { createCombatCatalog, ensureCombatant } from '../src/combat/runtime.js';

class CountingMap extends Map {
  constructor() {
    super();
    this.getCounts = new Map();
  }
  get(key) {
    this.getCounts.set(key, (this.getCounts.get(key) || 0) + 1);
    return super.get(key);
  }
  resetCounts() {
    this.getCounts.clear();
  }
  count(key) {
    return this.getCounts.get(key) || 0;
  }
}

function boot({ onKill, entities } = {}) {
  const bus = createBus();
  const state = {
    tick: 1000, playerId: 1,
    combat: { traces: [] },
    entities: entities || new Map(),
    settings: { gameplay: { difficulty: 'veteran' } },
  };
  const ship = (id, team, x, over = {}) => ({
    id, type: 'ship', alive: true, team,
    hull: 400, hullMax: 400, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0,
    radius: 10, pos: { x, z: 0 }, ...over,
  });
  state.entities.set(1, ship(1, 0, 0));
  state.entities.set(2, ship(2, 1, 20));
  const catalog = createCombatCatalog();
  const router = createDamageRouter(
    { state, bus, catalog, helpers: {} },
    { schedule: () => {} },
    onKill ? { onKill } : {},
  );
  return { bus, state, catalog, router, ship };
}

const hit = (attackerId, targetId, packet, kind = 'weapon') => ({
  attackerId, targetId, packet, origin: { kind, id: 'wpn_pulse_laser_s' },
});
const traces = (state) => (state.combat.trace && state.combat.trace.events) || [];
const subHealth = (state, id, subId) => state.combat.entities[id].subsystems[subId].health;
const near = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} vs ${expected}`);

test('P11(i) penetrating hit: full ledger and trace order match the derived literals', () => {
  const { bus, state, router, ship } = boot();
  const payloads = [];
  bus.on('combat:damage', (p) => payloads.push({
    attackerId: p.attackerId, amount: p.amount, applied: p.applied,
    shieldDamage: p.shieldDamage, hullDamage: p.hullDamage, subsystemDamage: p.subsystemDamage,
    dominantLayer: p.dominantLayer, shieldHit: p.shieldHit, hullHit: p.hullHit,
  }));
  const target = ship(3, 2, 60, { hull: 200, hullMax: 200, shield: 10, shieldMax: 10 });
  state.entities.set(3, target);
  // kinetic 20, penetration 0.5: 10 bypasses to terminalRaw, 10 meets the shield at x0.82
  // (8.2 absorbed, consumed back to 10 raw) -> postShield 0. Hull takes the penetrating 10.
  const result = router(hit(2, 3, { channels: { kinetic: 20 }, penetration: 0.5 }));
  assert.equal(result.ok, true);
  assert.equal(result.rawTotal, 20);
  near(result.shieldDamage, 8.2, 'shieldDamage');
  near(result.hullDamage, 10, 'hullDamage');
  near(result.totalApplied, 18.2, 'totalApplied');
  assert.equal(result.armorDamage, 0);
  assert.equal(result.subsystemId, null);
  assert.equal(result.shieldBroke, false);
  near(target.shield, 1.8, 'shield after');
  assert.equal(target.hull, 190);
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].attackerId, 2);
  assert.equal(payloads[0].amount, 20);
  near(payloads[0].applied, 18.2, 'payload applied');
  near(payloads[0].shieldDamage, 8.2, 'payload shieldDamage');
  assert.equal(payloads[0].hullDamage, 10);
  assert.equal(payloads[0].subsystemDamage, 0);
  assert.equal(payloads[0].dominantLayer, 'hull');
  assert.equal(payloads[0].shieldHit, true);
  assert.equal(payloads[0].hullHit, true);
  const routed = traces(state).filter((e) => e.kind === 'damage.routed');
  assert.equal(traces(state).length, 1, 'no impulse packet: the routed row is the only ledger row');
  assert.equal(routed.length, 1);
  assert.equal(routed[0].targetId, 3);
  assert.equal(routed[0].actorId, 2);
  near(routed[0].applied, 18.2, 'routed applied');
  near(routed[0].shieldDamage, 8.2, 'routed shieldDamage');
  near(routed[0].hullDamage, 10, 'routed hullDamage');
  assert.equal(routed[0].penetration, 0.5);
});

test('P11(ii) one hit resolves target, attacker and the single subsystem exactly once', () => {
  const entities = new CountingMap();
  const { state, catalog, router, ship } = boot({ entities });
  const target = ship(3, 2, 60);
  state.entities.set(3, target);
  // Pre-warm the combatant so the counting seams below see only this hit's resolutions.
  const runtime = ensureCombatant(state, target, catalog);
  const bag = runtime.subsystems;
  const bagReads = new Map();
  runtime.subsystems = new Proxy(bag, {
    get(row, key, receiver) {
      if (typeof key === 'string') bagReads.set(key, (bagReads.get(key) || 0) + 1);
      return Reflect.get(row, key, receiver);
    },
  });
  const subMap = catalog.subsystems;
  const originalGet = subMap.get.bind(subMap);
  let defLookups = 0;
  subMap.get = (id) => { defLookups += 1; return originalGet(id); };
  entities.resetCounts();
  try {
    // Collision origin keeps the ward roster (a live-list reader) out of this hit, so the
    // entity-map counts below are the router's own resolutions and nothing else.
    // Share 1, kinetic 20: subsystem input 20, flat 1 at penetration 0, multiplier 1.0
    // -> applied 19, health 38 -> 19, zero overflow to hull.
    const result = router(hit(2, 3, {
      channels: { kinetic: 20 }, subsystemShare: 1, hit: { subsystemId: 'subsystem_weapon' },
    }, 'collision'));
    assert.equal(result.ok, true);
    assert.equal(result.subsystemId, 'subsystem_weapon');
    assert.equal(result.subsystemDamage, 19);
    assert.equal(result.hullDamage, 0);
    // Snapshot the bag seam before any test-helper read: subHealth() below reads the
    // weapon row through this same proxy (state.combat.entities[3].subsystems[...]),
    // which would count as a third weapon read the hit itself never made. Hit-path
    // derivation after the dedupes: selectHitSubsystem's explicit-id row check
    // (geometry.js) + damageSubsystem's row read = 2 weapon reads, 0 others, and the
    // single catalog.subsystems.get inside damageSubsystem.
    const weaponBagReads = bagReads.get('subsystem_weapon') || 0;
    let otherReads = 0;
    for (const [key, count] of bagReads) if (key !== 'subsystem_weapon') otherReads += count;
    assert.equal(subHealth(state, 3, 'subsystem_weapon'), 19);
    assert.equal(entities.count(3), 1, 'target id resolved once per hit (was three times)');
    assert.equal(entities.count(2), 1, 'attacker id resolved once per hit');
    assert.equal(defLookups, 1, 'subsystem def resolved once (inside damageSubsystem)');
    assert.equal(weaponBagReads, 2,
      'subsystem row read by hit selection and by damageSubsystem — no per-subsystem fan-out');
    assert.equal(otherReads, 0, 'no other subsystem row is touched by a single-subsystem hit');
    // A second hit naming a different subsystem damages only that row.
    defLookups = 0;
    const driveBefore = subHealth(state, 3, 'subsystem_drive');
    const driveHit = router(hit(2, 3, {
      channels: { kinetic: 10 }, subsystemShare: 1, hit: { subsystemId: 'subsystem_drive' },
    }, 'collision'));
    assert.equal(driveHit.subsystemId, 'subsystem_drive');
    assert.ok(driveHit.subsystemDamage > 0, 'drive row takes its hit');
    assert.ok(subHealth(state, 3, 'subsystem_drive') < driveBefore);
    assert.equal(subHealth(state, 3, 'subsystem_weapon'), 19, 'weapon row untouched by the drive hit');
    assert.equal(defLookups, 1);
  } finally {
    delete subMap.get;
    runtime.subsystems = bag;
  }
});

test('P11(iii) simultaneous fatal hits kill exactly once, sequentially and nested', () => {
  // Sequential: the second hit snapshots a hull already at zero, so the kill latch stays shut.
  const kills = [];
  const seq = boot({ onKill: (target, attackerId) => kills.push([target.id, attackerId]) });
  const doomed = seq.ship(3, 2, 60, { hull: 10, hullMax: 10 });
  seq.state.entities.set(3, doomed);
  const fatal = { channels: { kinetic: 50 } };
  const first = seq.router(hit(2, 3, fatal));
  const second = seq.router(hit(2, 3, fatal));
  assert.equal(first.hullDamage, 10);
  assert.equal(doomed.hull, 0);
  assert.equal(second.ok, true);
  assert.equal(second.hullDamage, 0);
  assert.equal(second.totalApplied, 0);
  assert.deepEqual(kills, [[3, 2]], 'exactly one kill ledger entry for two fatal hits');

  // Nested: the second fatal hit routes inside the first hit's combat:damage emit (the
  // volatile-rupture shape). The outer hull write already landed, so it still cannot re-kill.
  const nestedKills = [];
  const nest = boot({ onKill: (target, attackerId) => nestedKills.push([target.id, attackerId]) });
  const victim = nest.ship(3, 2, 60, { hull: 10, hullMax: 10 });
  nest.state.entities.set(3, victim);
  let nestedResult = null;
  let ruptured = false;
  nest.bus.on('combat:damage', (p) => {
    if (!ruptured && p.targetId === 3) {
      ruptured = true;
      nestedResult = nest.router(hit(2, 3, { channels: { kinetic: 50 } }));
    }
  });
  const outer = nest.router(hit(2, 3, { channels: { kinetic: 50 } }));
  assert.equal(outer.hullDamage, 10);
  assert.equal(nestedResult.hullDamage, 0);
  assert.deepEqual(nestedKills, [[3, 2]]);
  assert.deepEqual(
    traces(nest.state).filter((e) => e.kind === 'damage.routed').map((e) => e.applied),
    [10, 0],
    'outer routed row precedes the nested one; the nested hit applies nothing',
  );
});

test('P11(iv) recursive secondary damage gets a fresh context and preserves outer ledger order', () => {
  const { bus, state, router, ship } = boot();
  const outer = ship(3, 2, 60);
  const inner = ship(5, 2, 140);
  state.entities.set(3, outer);
  state.entities.set(5, inner);
  const afterRows = [];
  let nestedResult = null;
  let ruptured = false;
  bus.on('combat:damage', (p) => {
    if (!ruptured && p.targetId === 3) {
      ruptured = true;
      nestedResult = router(hit(2, 5, {
        channels: { kinetic: 12 }, subsystemShare: 0, hit: { subsystemId: 'subsystem_weapon' },
      }));
    }
  });
  bus.on('combat:damage', (p) => {
    afterRows.push([p.attackerId, p.targetId, p.rawTotal, p.hullDamage, p.subsystemDamage]);
  });
  // Outer: share 0.5 of kinetic 20 -> subsystem applied 9 (health 38 -> 29), hull 10.
  // Nested zero-share hit on ship 5: full 12 to hull, its subsystem untouched at 38.
  const outerResult = router(hit(2, 3, {
    channels: { kinetic: 20 }, subsystemShare: 0.5, hit: { subsystemId: 'subsystem_weapon' },
  }));
  assert.equal(outerResult.subsystemDamage, 9);
  assert.equal(outerResult.hullDamage, 10);
  assert.equal(subHealth(state, 3, 'subsystem_weapon'), 29);
  assert.equal(outer.hull, 390);
  assert.equal(nestedResult.hullDamage, 12);
  assert.equal(subHealth(state, 5, 'subsystem_weapon'), 38, 'inner hit resolves its own fresh context');
  assert.equal(inner.hull, 388);
  assert.deepEqual(afterRows, [[2, 5, 12, 12, 0], [2, 3, 20, 10, 9]]);
  assert.deepEqual(
    traces(state).map((e) => [e.kind, e.targetId]),
    [['subsystem.damage', 3], ['damage.routed', 3], ['damage.routed', 5]],
    'outer subsystem+routed rows land before the nested routed row, in hit order',
  );
});

test('P11(v) mutable results are fresh per hit: mutating one never touches the next', () => {
  const { state, router, ship } = boot();
  const target = ship(3, 2, 60);
  state.entities.set(3, target);
  const first = router(hit(2, 3, { channels: { kinetic: 10 } }));
  const second = router(hit(2, 3, { channels: { kinetic: 10 } }));
  assert.notEqual(first, second);
  assert.notEqual(first.hullByChannel, second.hullByChannel);
  assert.notEqual(first.before, second.before);
  assert.notEqual(first.after, second.after);
  assert.notEqual(first.packet, second.packet);
  assert.notEqual(first.packet.channels, second.packet.channels);
  first.hullDamage = 999;
  first.hullByChannel.kinetic = 999;
  first.before.hull = 0;
  first.packet.channels.kinetic = 999;
  assert.equal(second.hullDamage, 10);
  assert.equal(second.hullByChannel.kinetic, 10);
  assert.equal(second.before.hull, 390);
  assert.equal(second.packet.channels.kinetic, 10);
  assert.equal(target.hull, 380);

  const subPacket = () => ({
    channels: { kinetic: 20 }, subsystemShare: 0.5, hit: { subsystemId: 'subsystem_weapon' },
  });
  const subFirst = router(hit(2, 3, subPacket()));
  const subSecond = router(hit(2, 3, subPacket()));
  assert.notEqual(subFirst.subsystemResult, subSecond.subsystemResult);
  subFirst.subsystemResult.applied = 999;
  assert.equal(subSecond.subsystemResult.applied, 9);
  assert.equal(subHealth(state, 3, 'subsystem_weapon'), 20);
});

test('P11(vi) RNG parity: neither damage routing nor subsystem damage draws from state.rng', () => {
  const { state, router, ship } = boot();
  const sequence = [0.11, 0.22, 0.33];
  let draws = 0;
  state.rng = () => sequence[draws++];
  const target = ship(3, 2, 60, { hull: 200, hullMax: 200, shield: 10, shieldMax: 10 });
  state.entities.set(3, target);
  const penetrating = router(hit(2, 3, { channels: { kinetic: 20 }, penetration: 0.5 }));
  const subsystem = router(hit(2, 3, {
    channels: { kinetic: 20 }, subsystemShare: 0.5, hit: { subsystemId: 'subsystem_weapon' },
  }));
  // Penetrating hit is (i) verbatim, leaving shield 1.8 (10 - 8.2). The subsystem hit
  // then meets that shield first: 20 raw, kinetic shield x0.82 absorbs 1.8hp =
  // 1.8/0.82 = 90/41 raw consumed, so 20 - 90/41 = 730/41 reaches the subsystem
  // share 0.5 -> 365/41 in; flat armor 1 at penetration 0 -> 324/41 = 7.902439024390244
  // applied (kinetic multiplier 1.0, health 38). Not 9: that assumed a zero shield.
  // RNG: the stub returns sequence[draws++] and no reachable consumer calls state.rng
  // (damage.js/subsystems.js/geometry.js/runtime.js contain no rng reference; the cold
  // ensure on the first hit reaches orchardWorkDamage's pure hash32, never state.rng()),
  // so draws stays 0 and the test's own head read below still returns sequence[0].
  near(penetrating.hullDamage, 10, 'penetrating hullDamage');
  near(subsystem.subsystemDamage, 324 / 41, 'subsystemDamage');
  assert.equal(draws, 0, 'damage.js/subsystems.js draw no RNG during a hit');
  assert.equal(state.rng(), 0.11, 'the seeded sequence head is still first after both hits');
});

test('P11 gate preservation: undamageable bodies reject once; protected civilians keep their law', () => {
  const { state, router, ship } = boot();
  const fx = {
    id: 9, type: 'fx', alive: true, team: 2,
    hull: 50, hullMax: 50, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0,
    radius: 10, pos: { x: 80, z: 0 },
  };
  state.entities.set(9, fx);
  const rejectedHit = router(hit(2, 9, { channels: { kinetic: 10 } }));
  assert.equal(rejectedHit.ok, false);
  assert.equal(rejectedHit.reason, 'target_not_damageable');
  assert.equal(rejectedHit.impulseApplied, false);
  assert.deepEqual(traces(state).map((e) => e.kind), ['damage.rejected'],
    'exactly one rejection row — the single authoritative gate');
  assert.equal(fx.hull, 50);

  const protectedCivilian = ship(4, 2, 100, { data: { trafficRole: 'hauler' } });
  const npcAttacker = ship(2, 2, 20);
  const playerHull = ship(1, 0, 0);
  assert.equal(
    friendlyFireRefuses(state, npcAttacker, protectedCivilian, { kind: 'weapon' }, {}), true,
    'same-team NPC fire on a protected civilian is refused (decided once, same verdict)',
  );
  assert.equal(
    friendlyFireRefuses(state, playerHull, protectedCivilian, { kind: 'weapon' }, {}), false,
    'the player short-circuit still precedes the protected check: law, not IFF, adjudicates',
  );
  const plainTarget = ship(5, 2, 120);
  assert.equal(
    friendlyFireRefuses(state, npcAttacker, plainTarget, { kind: 'weapon' }, {}), true,
    'ordinary same-team refusal is unchanged',
  );

  // Route level: the player's shot on a protected team-0 civilian still lands.
  const civilian = ship(6, 0, 140, { hull: 100, hullMax: 100, data: { trafficRole: 'hauler' } });
  state.entities.set(6, civilian);
  const playerHit = router(hit(1, 6, { channels: { kinetic: 10 } }));
  assert.equal(playerHit.ok, true);
  assert.equal(civilian.hull, 90);
});
