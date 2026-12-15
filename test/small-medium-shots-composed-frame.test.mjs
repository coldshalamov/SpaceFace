// test/small-medium-shots-composed-frame.test.mjs
// Row A5 fixture: a visible attacker fires into the live frame and small/medium rounds have time to read.

import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { EMERGENT_WEAPON_DEFS } from '../src/data/emergentPrimitives.js';
import { SAUCER_WEAPONS } from '../src/data/saucer.js';
import test from 'node:test';

import { WEAPONS } from '../src/data/weapons.js';
import { projectileFlightPlan } from '../src/combat/projectileFlight.js';
import { createChaseCamera } from '../src/render/camera.js';
import { projectGroundPointNdc } from '../src/render/cameraFraming.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { weapons } from '../src/systems/weapons.js';

test('A5: print range and time-to-exit table for all canonical weapons', () => {
  console.log('\n================================================================================================');
  console.log('ROW A5 WEAPON RANGE & TIME-TO-EXIT TABLE');
  console.log('================================================================================================');
  console.log(
    String('ID').padEnd(30),
    String('SIZE').padEnd(6),
    String('RANGE').padEnd(8),
    String('PROJ_SPD').padEnd(10),
    String('TIME_TO_EXIT').padEnd(14),
    String('TRACKING').padEnd(12),
    'NAME'
  );
  console.log('-'.repeat(96));

  for (const w of WEAPONS) {
    let timeToExit;
    if (w.projSpeed === Infinity) {
      timeToExit = 'hitscan';
    } else if (w.deployKind) {
      timeToExit = `${(w.range / w.projSpeed).toFixed(3)}s (mine:${w.mineLifeS}s)`;
    } else {
      timeToExit = `${(w.range / w.projSpeed).toFixed(3)}s`;
    }
    console.log(
      w.id.padEnd(30),
      w.size.padEnd(6),
      String(w.range).padEnd(8),
      String(w.projSpeed).padEnd(10),
      timeToExit.padEnd(14),
      w.tracking.padEnd(12),
      w.name
    );
  }
  console.log('================================================================================================\n');
});

test('A5: small and medium projectile shots stay visible for at least 0.7 seconds', () => {
  const smWeapons = WEAPONS.filter((w) => (w.size === 'S' || w.size === 'M'));

  for (const w of smWeapons) {
    if (w.projSpeed === Infinity) {
      // Hitscan beam
      assert.ok(w.range <= 300, `Beam ${w.id} range (${w.range}) must be within combat frame`);
      continue;
    }
    const flight = projectileFlightPlan(w.range, w.projSpeed);
    assert.ok(
      flight.seconds >= 0.700 - 1e-6,
      `Weapon ${w.id} (${w.size}) flight (${flight.seconds.toFixed(3)}s) must be >= 0.7s (range: ${w.range}, speed: ${w.projSpeed})`
    );

    if (w.deployKind) {
      assert.ok(
        w.mineLifeS >= 0.7,
        `Deployed weapon ${w.id} mineLifeS (${w.mineLifeS}s) must be >= 0.7s`
      );
    }
  }
});

test('A5: capital, torpedo, and railgun are untouched', () => {
  const headRaw = execSync('git show HEAD:src/data/weapons.js', { encoding: 'utf8' });
  const matchHead = headRaw.match(/const SHIPPED_WEAPONS = (\[[\s\S]*?\]);\s*\/\//);
  assert.ok(matchHead, 'Must parse HEAD SHIPPED_WEAPONS');
  const headWeapons = new Function('EMERGENT_WEAPON_DEFS', 'SAUCER_WEAPONS', `return ${matchHead[1]}`)(EMERGENT_WEAPON_DEFS, SAUCER_WEAPONS);

  const preservedIds = [
    'wpn_railgun_m',
    'wpn_heavy_beam_l',
    'unique_lighthouse_heavy_beam',
    'wpn_torpedo_l',
    'wpn_siege_lance_l',
  ];

  for (const id of preservedIds) {
    const headW = headWeapons.find((w) => w.id === id);
    const liveW = WEAPONS.find((w) => w.id === id);
    assert.ok(headW && liveW, `Weapon ${id} must exist in both HEAD and live`);
    assert.equal(liveW.range, headW.range, `${id} range must match HEAD exactly`);
    assert.equal(liveW.projSpeed, headW.projSpeed, `${id} projSpeed must match HEAD exactly`);
  }
});

test('A5: damage, rate of fire, impulse, and other invariants byte-compare equal', () => {
  const headRaw = execSync('git show HEAD:src/data/weapons.js', { encoding: 'utf8' });
  const matchHead = headRaw.match(/const SHIPPED_WEAPONS = (\[[\s\S]*?\]);\s*\/\//);
  const headWeapons = new Function('EMERGENT_WEAPON_DEFS', 'SAUCER_WEAPONS', `return ${matchHead[1]}`)(EMERGENT_WEAPON_DEFS, SAUCER_WEAPONS);

  const invariantFields = [
    'id', 'baseId', 'name', 'slotType', 'size', 'tier', 'mass', 'price', 'requiresTech',
    'dmg', 'rof', 'dps', 'damageType', 'energyCost', 'tracking', 'mount',
    'heatPerShot', 'heatPerSec', 'heatMax', 'heatDissip', 'continuous',
    'impulsePerHit', 'tumbleTorque', 'impulseProvenance',
    'armorPierce', 'shieldBypass', 'subsystemShare', 'rcsDisruptS',
    'splashDmg', 'splashRadius', 'splitCount', 'submunitions',
    'purchasable', 'unique', 'salvageOnly', 'variantBonuses',
    'deployKind', 'mineArmS', 'mineTriggerRadius', 'mineBlastRadius', 'mineLifeS', 'mineMaxActive', 'mineWellPull',
  ];

  for (const headW of headWeapons) {
    const liveW = WEAPONS.find((w) => w.id === headW.id);
    assert.ok(liveW, `Live weapons must contain ${headW.id}`);

    for (const field of invariantFields) {
      if (headW[field] !== undefined) {
        assert.deepEqual(
          liveW[field],
          headW[field],
          `Invariant field "${field}" on weapon "${headW.id}" must byte-compare equal to HEAD`
        );
      }
    }
  }
});

test('A5: starter tools stay on: no heat lockout, no ammo, no cooldown added', () => {
  const pulseS = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
  assert.ok(pulseS, 'Starter pulse laser must exist');
  assert.equal(pulseS.ammo, undefined, 'Starter pulse laser must not require ammo');
  assert.equal(pulseS.cooldown, undefined, 'Starter pulse laser must not have a cooldown');
  assert.equal(pulseS.heatMax, 100, 'heatMax must be 100');
  // R5 (design/overhaul/00_RULINGS.md, 2026-11-18): the starter heats half as fast (~6 s of steady fire).
  assert.equal(pulseS.heatPerShot, 6, 'heatPerShot must be 6');
  assert.equal(pulseS.heatDissip, 16, 'heatDissip must be 16');
});

test('A5: a real projectile from a visible attacker is born inside the safe frame', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons] });
  const { state } = sim;
  state.mode = 'flight';

  const player = sim.spawn({
    type: 'ship', team: 0, hull: 500, hullMax: 500, radius: 7,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
  });
  state.playerId = player.id;
  const enemy = sim.spawn({
    type: 'ship', team: 1, hull: 200, hullMax: 200, radius: 6,
    pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, rot: Math.PI,
    cap: 100, capMax: 100,
    data: {
      intent: { fire: true, aimAngle: Math.PI },
      combat: { targetId: player.id, lockProgress: 1, lockTarget: player.id },
      weapons: [{ defId: 'wpn_snarl_s', coolingRemaining: 0 }],
    },
  });

  const camera = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
  camera.snapToPlayer();
  for (let i = 0; i < 180; i++) camera.follow({ gameDt: SIM_DT, wallDt: SIM_DT, steerDt: SIM_DT });
  sim.step(SIM_DT);
  camera.follow({ gameDt: SIM_DT, wallDt: SIM_DT, steerDt: SIM_DT });

  const projectile = [...state.entities.values()].find(
    (entity) => entity.type === 'projectile' && entity.ownerId === enemy.id,
  );
  assert.ok(projectile, 'the weapon system fires a round');
  assert.ok(projectile.ttl >= 0.700 - 1e-4, 'the round has at least 0.7 seconds of flight');

  const { focus, displayedZoom, tilt } = state.camera;
  const assertInFrame = (entity, limit, label) => {
    const { ndcX, ndcY, onScreen } = projectGroundPointNdc(
      entity.pos.x, entity.pos.z, focus.x, focus.z, displayedZoom, camera.obj.fov, camera.obj.aspect, tilt,
    );
    assert.ok(onScreen && Math.max(Math.abs(ndcX), Math.abs(ndcY)) <= limit,
      `${label} stays within ${limit} NDC (got ${ndcX.toFixed(2)}, ${ndcY.toFixed(2)})`);
  };
  assertInFrame(player, 0.70, 'the pilot');
  assertInFrame(enemy, 0.85, 'the attacker');
  assertInFrame(projectile, 0.85, 'the new round');
});
