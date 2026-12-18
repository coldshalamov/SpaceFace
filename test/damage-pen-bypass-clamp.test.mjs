import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter, normalizeDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog, ensureCombatant } from '../src/combat/runtime.js';
import { validateDamagePacket } from '../src/combat/validate.js';

// penetration + shieldBypass > 1 would drive the shield-routed share negative: the shield
// gains hull out of nothing and the packet delivers more than its raw total.

test('normalizeDamagePacket caps penetration so penetration + shieldBypass stays <= 1', () => {
  const p = normalizeDamagePacket({ channels: { kinetic: 100 }, penetration: 0.5, shieldBypass: 1 });
  assert.equal(p.shieldBypass, 1);
  assert.equal(p.penetration, 0, 'penetration yields to bypass so the routed share cannot go negative');
  const q = normalizeDamagePacket({ channels: { kinetic: 100 }, penetration: 0.3, shieldBypass: 0.5 });
  assert.equal(q.penetration, 0.3, 'a packet already under the cap is untouched');
});

test('validateDamagePacket rejects a packet whose pen + bypass exceeds 1', () => {
  const bad = validateDamagePacket({ channels: { kinetic: 10 }, penetration: 0.5, shieldBypass: 1 });
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(' '), /shieldBypass/);
  const good = validateDamagePacket({ channels: { kinetic: 10 }, penetration: 0.4, shieldBypass: 0.6 });
  assert.equal(good.ok, true);
});

test('routeDamage never heals the shield or over-delivers on an over-capped packet', () => {
  const bus = createBus();
  const state = {
    tick: 1, playerId: 1,
    combat: { traces: [] },
    entities: new Map(),
    settings: { gameplay: { difficulty: 'veteran' } },
  };
  const target = {
    id: 2, type: 'ship', alive: true, team: 1,
    hull: 200, hullMax: 200, shield: 50, shieldMax: 50, armorHp: 40, armorMax: 40,
    radius: 8, pos: { x: 20, z: 0 },
  };
  const attacker = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, radius: 10 };
  state.entities.set(1, attacker);
  state.entities.set(2, target);
  const router = createDamageRouter({ state, bus, catalog: createCombatCatalog(), helpers: {} });
  const shieldBefore = target.shield;
  const hpBefore = target.hull + target.armorHp + target.shield;
  router({
    attackerId: 1, targetId: 2,
    packet: {
      channels: { kinetic: 100 },
      penetration: 0.5, shieldBypass: 1,   // would produce a negative routed share unclamped
    },
  });
  assert.ok(target.shield <= shieldBefore, 'shield cannot be healed by a damage packet');
  assert.ok(target.hull + target.armorHp + target.shield <= hpBefore, 'applied damage cannot exceed the packet raw total');
});

// ─── PH03: duplicate channel totals removed from routeDamage ──────────────────
// Expected values below are derived by hand from the pre-change arithmetic
// (DAMAGE_MODEL in src/data/combatDefs.js: shield k.82/t1.0/i1.35, armor
// k.92/t.78/i.28, hull k1.0/t1.0/i.55; subsystem_weapon health 38, flat 1,
// multipliers k1.0/t0.9) and veteran difficulty (1.0/1.0, NPC-vs-NPC 1.0), so
// incomingScale is 1 and packet channels reach the layers unscaled.

function ph03Boot() {
  const bus = createBus();
  const state = {
    tick: 1000, playerId: 1,
    combat: { traces: [] },
    entities: new Map(),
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
  const router = createDamageRouter({ state, bus, catalog, helpers: {} }, { schedule: () => {} });
  return { bus, state, catalog, router, ship };
}

const ph03Near = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} vs ${expected}`);
const ph03SubHealth = (state, id) => state.combat.entities[id].subsystems.subsystem_weapon.health;
const ph03Hit = (attackerId, targetId, packet, kind = 'weapon') => ({
  attackerId, targetId, packet, origin: { kind, id: 'wpn_pulse_laser_s' },
});

test('PH03 mixed fractional channels, no subsystem selected: exact shield/armor/hull split', () => {
  const { state, router, ship } = ph03Boot();
  const target = ship(3, 2, 60, { hull: 200, hullMax: 200, shield: 10, shieldMax: 10 });
  state.entities.set(3, target);
  // kinetic 10.5: shield potential 10.5*.82=8.61 absorbed, consumed back 8.61/.82=10.5 -> 0 onward.
  // thermal 3.25: shield has 1.39 left, absorbs 1.39 (mult 1.0) -> 1.86 onward.
  // ion 2.5: shield empty -> 2.5 onward. Armor pool/flat 0, so terminalRaw = {0, 1.86, 2.5}.
  // Hull mults 1.0/1.0/0.55 -> hullDamage 1.86 + 1.375 = 3.235. rawTotal 10.5+3.25+2.5 = 16.25.
  const result = router(ph03Hit(2, 3, { channels: { kinetic: 10.5, thermal: 3.25, ion: 2.5 } }));
  assert.equal(result.ok, true);
  assert.equal(result.rawTotal, 16.25);
  assert.equal(result.subsystemId, null, 'no hit position selects no subsystem');
  ph03Near(result.shieldDamage, 10, 'shieldDamage');
  assert.equal(target.shield, 0);
  assert.equal(result.armorDamage, 0);
  ph03Near(result.hullByChannel.kinetic, 0, 'hull kinetic');
  ph03Near(result.hullByChannel.thermal, 1.86, 'hull thermal');
  ph03Near(result.hullByChannel.ion, 1.375, 'hull ion');
  ph03Near(result.hullDamage, 3.235, 'hullDamage');
  ph03Near(target.hull, 196.765, 'hull after');
});

test('PH03 positive then zero subsystem share in one router: zero hit never reads stale scratch', () => {
  const { state, router, ship } = ph03Boot();
  const target = ship(3, 2, 60);
  state.entities.set(3, target);
  const packet = (subsystemShare) => ({
    channels: { kinetic: 20 }, subsystemShare, hit: { subsystemId: 'subsystem_weapon' },
  });
  // Positive 0.5: subsystemInput 10, flat 1 (pen 0), mult 1.0 -> applied 9, overflow 0,
  // health 38->29, hullInput 10 -> hullDamage 10. This leaves ROUTE_SCRATCH[4]={kinetic:10}.
  const positive = router(ph03Hit(2, 3, packet(0.5)));
  assert.equal(positive.rawTotal, 20);
  assert.equal(positive.subsystemDamage, 9);
  assert.equal(positive.subsystemResult.overflow, 0);
  assert.equal(ph03SubHealth(state, 3), 29);
  assert.equal(positive.hullDamage, 10);
  assert.equal(target.hull, 390);
  // Zero share right after: subsystem untouched (38-9 stays 29), full 20 reaches hull.
  // A leaked stale subsystemInput total of 10 would instead chip health to 20 and hull by 10.
  const zero = router(ph03Hit(2, 3, packet(0)));
  assert.equal(zero.subsystemId, 'subsystem_weapon');
  assert.equal(zero.subsystemDamage, 0);
  assert.equal(zero.subsystemResult, null);
  assert.equal(ph03SubHealth(state, 3), 29, 'zero-share hit must not damage the subsystem');
  assert.equal(zero.hullDamage, 20);
  assert.equal(zero.hullByChannel.kinetic, 20);
  assert.equal(target.hull, 370);
  // Positive again: scratch refills cleanly, applied 9 more (29->20), hull -10.
  const positiveAgain = router(ph03Hit(2, 3, packet(0.5)));
  assert.equal(positiveAgain.subsystemDamage, 9);
  assert.equal(ph03SubHealth(state, 3), 20);
  assert.equal(positiveAgain.hullDamage, 10);
  assert.equal(target.hull, 360);
});

test('PH03 near-depleted subsystem overflow splits proportionally into the hull copy', () => {
  const { state, catalog, router, ship } = ph03Boot();
  const target = ship(3, 2, 60);
  state.entities.set(3, target);
  ensureCombatant(state, target, catalog);
  state.combat.entities[3].subsystems.subsystem_weapon.health = 9.5;
  // terminalRaw {k10,t10}, share 1 -> subsystemInputTotal 20. damageSubsystem: flat 1,
  // weighted mult (10*1.0 + 10*0.9)/20 = 0.95, effective 19*.95 = 18.05, applied min(9.5,.)=9.5,
  // rawConsumed 9.5/.95 + 1 = 11, overflow 20-11 = 9. addProportional (passed total 20):
  // k += 9*(10/20) = 4.5, t += 4.5 -> hullDamage 4.5+4.5 = 9 at hull mults 1.0/1.0.
  const result = router(ph03Hit(2, 3, {
    channels: { kinetic: 10, thermal: 10 }, subsystemShare: 1, hit: { subsystemId: 'subsystem_weapon' },
  }));
  assert.equal(result.rawTotal, 20);
  assert.equal(result.subsystemDamage, 9.5);
  ph03Near(result.subsystemResult.overflow, 9, 'overflow');
  assert.equal(ph03SubHealth(state, 3), 0);
  ph03Near(result.hullByChannel.kinetic, 4.5, 'overflow kinetic');
  ph03Near(result.hullByChannel.thermal, 4.5, 'overflow thermal');
  ph03Near(result.hullDamage, 9, 'hullDamage');
  ph03Near(target.hull, 391, 'hull after');
});

test('PH03 held-body grip below 1 re-sums the scaled channels; grip 1 reuses the pre-grip total', () => {
  const { state, router, ship } = ph03Boot();
  const target = ship(3, 2, 60, { hull: 1000, hullMax: 1000 });
  state.entities.set(3, target);
  state.player = { tether: { active: true, targetId: 3, latchedTick: 0 } }; // tick 1000: grace over
  // Incidental origin on the held body: allowed = min(raw*.15, left*.20), left = 1000.
  // rawPre fold (channelOrder, zeros skipped) = 7.3+2.9+3.5; grip = allowed/rawPre < 1.
  // Expected rawTotal is the fresh fold of the SCALED channels in the same order.
  const rawPre = 7.3 + 2.9 + 3.5;
  const grip = Math.max(0, Math.min(1, Math.min(rawPre * 0.15, 1000 * 0.2) / rawPre));
  assert.ok(grip < 1);
  const incidental = router(ph03Hit(2, 3, { channels: { kinetic: 7.3, thermal: 2.9, ion: 3.5 } }, 'light_cookoff'));
  assert.equal(incidental.rawTotal, 7.3 * grip + 2.9 * grip + 3.5 * grip,
    'rawTotal is re-summed from scaled channels, never rawPre * grip');
  ph03Near(incidental.hullByChannel.kinetic, 7.3 * grip, 'grip kinetic');
  ph03Near(incidental.hullByChannel.thermal, 2.9 * grip, 'grip thermal');
  ph03Near(incidental.hullByChannel.ion, 3.5 * grip * 0.55, 'grip ion');
  ph03Near(incidental.hullDamage, (7.3 * grip + 2.9 * grip) + 3.5 * grip * 0.55, 'grip hullDamage');
  // Aimed weapon fire on the same held body: gripFactor == 1, channels and total untouched.
  const aimed = router(ph03Hit(2, 3, { channels: { kinetic: 7.3, thermal: 2.9 } }));
  assert.equal(aimed.rawTotal, 7.3 + 2.9);
  assert.equal(aimed.hullByChannel.kinetic, 7.3);
  assert.equal(aimed.hullByChannel.thermal, 2.9);
  assert.equal(aimed.hullDamage, 7.3 + 2.9);
});

test('PH03 nested emit: a zero-share rupture inside a positive-share outer hit keeps both exact', () => {
  const { bus, state, router, ship } = ph03Boot();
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
      nestedResult = router(ph03Hit(2, 5, {
        channels: { kinetic: 12 }, subsystemShare: 0, hit: { subsystemId: 'subsystem_weapon' },
      }));
    }
  });
  bus.on('combat:damage', (p) => {
    afterRows.push([p.attackerId, p.targetId, p.rawTotal, p.hullDamage, p.subsystemDamage]);
  });
  // Outer (positive 0.5, kinetic 20): subsystem applied 9 (health 38->29), hull 10 — as above.
  // Nested (zero share, kinetic 12) runs inside the outer emit: full 12 to hull, subsystem
  // untouched at 38. The outer second listener must still read the outer record afterwards.
  const outerResult = router(ph03Hit(2, 3, {
    channels: { kinetic: 20 }, subsystemShare: 0.5, hit: { subsystemId: 'subsystem_weapon' },
  }));
  assert.equal(outerResult.subsystemDamage, 9);
  assert.equal(outerResult.hullDamage, 10);
  assert.equal(ph03SubHealth(state, 3), 29);
  assert.equal(outer.hull, 390);
  assert.equal(nestedResult.rawTotal, 12);
  assert.equal(nestedResult.subsystemDamage, 0);
  assert.equal(nestedResult.hullDamage, 12);
  assert.equal(ph03SubHealth(state, 5), 38, 'nested zero-share hit leaves its subsystem intact');
  assert.equal(inner.hull, 388);
  assert.deepEqual(afterRows, [[2, 5, 12, 12, 0], [2, 3, 20, 10, 9]],
    'nested record reaches its listeners first; outer record survives for its remaining listener');
  // Direct zero-share hit on the outer target afterwards: stale positive scratch must not leak.
  const again = router(ph03Hit(2, 3, {
    channels: { kinetic: 20 }, subsystemShare: 0, hit: { subsystemId: 'subsystem_weapon' },
  }));
  assert.equal(again.subsystemDamage, 0);
  assert.equal(again.hullDamage, 20);
  assert.equal(ph03SubHealth(state, 3), 29);
  assert.equal(outer.hull, 370);
});
