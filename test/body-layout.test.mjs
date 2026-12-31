// Every live body must share one fast V8 layout. The natives-syntax checks run in a child
// process so the very first body built there is the probe's, like the player's ship in game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function readFields(e) {
  // Touch the fields systems read each step so a deprecated layout migrates here, in view.
  return e.id + e.radius + e.mass + e.hull + e.hullMax + e.armorHp + e.armorMax + e.armorFlat
    + e.shield + e.shieldMax + e.shieldRegenRate + e.shieldRegenDelay + e.lastDamageT
    + e.cap + e.capMax + e.capRegen + e.thrust + e.turnRate + e.maxSpeed + e.drag
    + e.ttl + e.collisionMask + e.team + e.rot + e.prevRot + e.angVel
    + e.bank + e.prevBank + e.bankVel + e.pitch + e.prevPitch;
}

if (process.env.BODY_LAYOUT_CHILD === 'layout-child-v1') {
  const hasFast = new Function('a', 'return %HasFastProperties(a)');
  const sameMap = new Function('a', 'b', 'return %HaveSameMap(a, b)');
  const { makeEntity } = await import(new URL('../src/core/entity.js', import.meta.url));
  const { TransformTable } = await import(new URL('../src/core/transformTable.js', import.meta.url));
  try {
    const table = new TransformTable({ capacity: 64 });

    // First body whole-number radius/mass, then fractional ones.
    const first = makeEntity({ type: 'ship', radius: 4, mass: 2 }, table);
    readFields(first);
    const fracA = makeEntity({ type: 'asteroid', radius: 2.5, mass: 3.25 }, table);
    const fracB = makeEntity({ type: 'drone', radius: 1.75, mass: 0.125 }, table);
    readFields(fracA);
    readFields(fracB);
    readFields(first);
    for (const body of [first, fracA, fracB]) assert.equal(hasFast(body), true);
    assert.equal(sameMap(first, fracA), true);
    assert.equal(sameMap(first, fracB), true);

    console.log('body-layout child: all layout checks passed');
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
} else {
  test('child process: bodies stay fast on one layout', () => {
    const args = ['--allow-natives-syntax', fileURLToPath(import.meta.url)];
    execFileSync(process.execPath, args, {
      env: { ...process.env, BODY_LAYOUT_CHILD: 'layout-child-v1' },
      stdio: 'inherit',
      timeout: 120000,
    });
  });
}
