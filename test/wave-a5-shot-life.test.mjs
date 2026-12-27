import test from 'node:test';
import assert from 'node:assert/strict';
import { npcWeaponDef, WEAPONS } from '../src/data/weapons.js';
import { projectileFlightPlan } from '../src/combat/projectileFlight.js';

test('Wave A5: small and medium shots live >= 0.7s on screen', () => {
  const smallAndMedium = WEAPONS.filter(
    (w) => (w.size === 'S' || w.size === 'M') && Number.isFinite(w.projSpeed) && w.projSpeed > 0 && w.range > 0
  );

  assert.ok(smallAndMedium.length >= 20, `expected at least 20 small/medium projectile weapons, got ${smallAndMedium.length}`);

  const results = [];
  for (const w of smallAndMedium) {
    // Real on-screen life is the flight plan, not range/speed: rounds live at
    // least PROJECTILE_FLIGHT_SECONDS so a bolt can exit and re-enter the frame.
    const lifetime = projectileFlightPlan(w.range, w.projSpeed).seconds;
    results.push({
      id: w.id,
      name: w.name,
      size: w.size,
      range: w.range,
      projSpeed: w.projSpeed,
      lifetimeSeconds: Number(lifetime.toFixed(3)),
    });

    assert.ok(
      lifetime >= 0.70 - 1e-4,
      `weapon ${w.id} (${w.name}, size ${w.size}) has projectile life ${lifetime.toFixed(3)}s < 0.7s (range=${w.range}, speed=${w.projSpeed})`
    );
  }

  // Print proof report with range and time-to-exit
  console.log('--- Wave A5 Small & Medium Weapon Lifetimes ---');
  for (const r of results) {
    console.log(`  ${r.id} (${r.size}): range=${r.range}wu, speed=${r.projSpeed}wu/s, time-to-exit=${r.lifetimeSeconds}s`);
  }
});

test('the minigun hoses light rounds and its enemy copy keeps the older stream', () => {
  const bank = WEAPONS.find((w) => w.id === 'wpn_bank_stream_m');
  assert.ok(bank, 'wpn_bank_stream_m must exist in weapons catalog');
  assert.deepEqual([bank.dmg, bank.rof, bank.spinUpS], [4.6, 26, 1]);
  assert.ok(Math.abs(bank.dps - bank.dmg * bank.rof) < 0.05);
  assert.ok(bank.impulsePerHit * bank.rof / 16 < 10, 'a full second of it barely moves a Wasp');
  assert.ok(projectileFlightPlan(bank.range, bank.projSpeed).seconds >= 0.45, 'its bolts can still be seen crossing');
  const theirs = npcWeaponDef(bank);
  assert.deepEqual([theirs.dmg, theirs.rof, theirs.dps, theirs.impulsePerHit, theirs.tumbleTorque], [5.14, 14, 71.96, 12, 1.2]);
});
