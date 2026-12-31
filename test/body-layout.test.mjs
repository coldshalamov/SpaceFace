// Every live body must share one fast V8 layout. The natives-syntax checks run in a child
// process so the very first body built there is the probe's, like the player's ship in game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TEN_NEW_FIELDS = [
  'quat', 'carry', '_nozzleControl', '_levelTick', '_bowTick',
  'combatSpeed', 'tetherable', 'immortal', 'stableEntityKey', '_flightFrameTravel',
];

function readFields(e) {
  // Touch the fields systems read each step so a deprecated layout migrates here, in view.
  return e.id + e.radius + e.mass + e.hull + e.hullMax + e.armorHp + e.armorMax + e.armorFlat
    + e.shield + e.shieldMax + e.shieldRegenRate + e.shieldRegenDelay + e.lastDamageT
    + e.cap + e.capMax + e.capRegen + e.thrust + e.turnRate + e.maxSpeed + e.drag
    + e.ttl + e.collisionMask + e.team + e.rot + e.prevRot + e.angVel
    + e.bank + e.prevBank + e.bankVel + e.pitch + e.prevPitch
    + (e.quat ? 1 : 0) + (e.carry ? 1 : 0) + (e.combatSpeed || 0) + (e.tetherable ? 1 : 0);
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

    // A spec occupantGeneration must not be stored then blanked over the same key.
    const occ = makeEntity({ type: 'drone', occupantGeneration: 12345 }, table);
    readFields(occ);
    readFields(first);
    assert.equal(occ.occupantGeneration, null);
    assert.equal(Object.getOwnPropertyDescriptor(occ, 'occupantGeneration')?.enumerable, false);
    assert.equal(Object.keys(occ).includes('occupantGeneration'), false);
    assert.equal(hasFast(occ), true);
    assert.equal(sameMap(first, occ), true);

    // Late fields in different orders (and subsets) keep the one layout.
    const lateValues = {
      carry: { flame: 1, knock: 0, pierce: 0, bounce: 0, expiresTick: 9999 },
      quat: { x: 0, y: 0, z: 0, w: 1 },
      _nozzleControl: { x: 1 },
      combatSpeed: 42.5,
      tetherable: true,
    };
    const assignInOrder = (body, keys) => { for (const k of keys) body[k] = lateValues[k]; };
    const a = makeEntity({ type: 'wreck' }, table);
    assignInOrder(a, ['carry', 'quat', '_nozzleControl', 'combatSpeed', 'tetherable']);
    const b = makeEntity({ type: 'wreck' }, table);
    assignInOrder(b, ['tetherable', 'combatSpeed', '_nozzleControl', 'quat', 'carry']);
    const c = makeEntity({ type: 'wreck' }, table);
    assignInOrder(c, ['tetherable', '_nozzleControl', 'carry']);
    readFields(a); readFields(b); readFields(c); readFields(first);
    for (const body of [a, b, c]) assert.equal(hasFast(body), true);
    assert.equal(sameMap(first, a), true);
    assert.equal(sameMap(first, b), true);
    assert.equal(sameMap(first, c), true);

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

  test('parent: ending a throw clears carry without delete', async () => {
    const { makeEntity } = await import(new URL('../src/core/entity.js', import.meta.url));
    const { collisionConsequences } = await import(new URL('../src/systems/collisionConsequences.js', import.meta.url));
    const body = makeEntity({ type: 'asteroid', radius: 3 });
    body.carry = { flame: 1, knock: 0, pierce: 0, bounce: 0, expiresTick: 10 };
    const state = {
      mode: 'menu',
      tick: 999,
      thrownCarryBodies: new Map([[body, body.occupantGeneration]]),
    };
    collisionConsequences.update(0, state);
    assert.equal(body.carry, undefined);
    assert.equal(state.thrownCarryBodies.has(body), false);
  });

  test('parent: fresh body JSON has none of the ten new names', async () => {
    const { makeEntity } = await import(new URL('../src/core/entity.js', import.meta.url));
    const body = makeEntity({ type: 'ship', radius: 2 });
    const raw = JSON.stringify(body);
    const parsed = JSON.parse(raw);
    for (const name of TEN_NEW_FIELDS) {
      assert.equal(name in parsed, false, name);
      assert.equal(raw.includes(`"${name}"`), false, name);
    }
  });
}
