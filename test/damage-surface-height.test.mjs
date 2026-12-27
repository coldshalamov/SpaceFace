import test from 'node:test';
import assert from 'node:assert/strict';
import { Color } from 'three';
import { vfx } from '../src/render/vfx.js';

// The final pool calls take world-space points. Capture those calls, leaving
// event ordering, impact selection, spark budgets and direction reads intact.
function seat(type = 'asteroid') {
  const target = { id: 2, type, radius: 6, alive: true, occupantGeneration: 1,
    pos: { x: 13, y: 32, z: 10 }, prevPos: { x: 9, y: 24, z: 14 }, vel: { y: 3 } };
  const state = { tick: 12, simTime: 1, playerId: 1, mode: 'flight', entities: new Map([[2, target]]),
    settings: {}, render: { frameRecord: { fallbackAlpha: .25 } } };
  const fx = Object.assign(Object.create(vfx), {
    _scene: {}, _c0: new Color(), _c1: new Color(), state,
    _ent: id => state.entities.get(id), _emitJuiceCue() {}, _contactReceipt() {},
    _isReduced: () => false, _tableVfxCulled: () => false,
  });
  const calls = {};
  for (const key of ['spawnParticle', 'impactParticleCone', 'spawnSprite', 'spawnProjectileTrailStreak',
    'emitContactLight', 'composeImpact']) {
    const events = calls[key] = [];
    fx['_' + key] = (...args) => {
      if (key === 'composeImpact') args[10] = { ...args[10] };
      events.push(args);
      return false;
    };
  }
  const hit = { attackerId: 1, targetId: 2, tick: 12, weaponId: 'wpn_autocannon_s',
    pos: { x: 6, y: -12, z: 8 }, normal: { x: -1, z: 0 }, approach: { x: 8, y: 2, z: 0 },
    presentedTargetX: 10, presentedTargetY: -10, presentedTargetZ: 8 };
  return { fx, hit, ...calls };
}

test('shield discharge belongs to the displayed hub and the broken rim to the actual point', () => {
  const { fx, hit, spawnParticle: chips, spawnSprite, spawnProjectileTrailStreak: lines, emitContactLight } = seat();
  hit.pos.y = 0;
  fx._onDamage({ ...hit, shieldDamage: 4, shieldAbsorbed: true, brokeShield: true });
  assert.deepEqual(emitContactLight[0][1], { x: 10, y: -10, z: 8 });
  assert.deepEqual(spawnSprite[0].slice(1, 4), [10, -9.65, 8]);
  assert.equal(spawnSprite[0][15], 3);
  assert.ok(chips.some(p => p[10] === -9.65 && p[11] === 3));
  assert.ok(chips.some(p => p[10] === 0 && p[11] === 3));
  assert.ok(lines.length && lines.every(p => p[1] === .22 && p[13] === 3));
});

test('armor spall, hull breach, ion flash and shield remainder leave the contact face', () => {
  const { fx, hit, composeImpact: impacts, spawnSprite, spawnProjectileTrailStreak: trails } = seat();
  fx._onDamage({ ...hit, armorHit: true, armorDamage: 4, hullHit: true, hullDamage: 3 });
  assert.deepEqual(impacts.map(c => c[1]), [-11.82, -11.8]);
  assert.ok(impacts.every(c => c[10].vy === 2));
  assert.equal(trails[0][1], -11.84);
  assert.deepEqual(spawnSprite.map(p => p[2]), [-12, -11.86]);
  const ion = seat('ship');
  ion.fx._onDamage({ ...hit, weaponId: 'wpn_pulse_laser_s', hullHit: true, hullDamage: 2 });
  assert.equal(ion.impactParticleCone[0][8], -11.7);
  assert.equal(ion.spawnSprite[0][2], -11.7);
  fx._onProjectileHit({ ...hit, bolt: { slot: 1, generation: 3 }, projectileId: 8,
    shieldDamage: 2, hullDamage: 3, receipt: { relativeVelocity: hit.approach } });
  assert.equal(impacts[2][1], -11.8);
  assert.equal(impacts[2][10].vy, 2);
});

test('climbing through a hull and banking downward keeps two separate measured paths', () => {
  const { fx, hit, spawnProjectileTrailStreak: strokes } = seat();
  fx._onDamage({ ...hit, hullHit: true, hullDamage: 3,
    exitPoint: { x: 9, y: -8, z: 8 } });
  assert.equal(strokes.length, 4);
  assert.equal(strokes[0][14], .8);
  assert.equal(strokes[0][13], 24);
  assert.ok(Math.abs(strokes[3][1] - 1.34) < 1e-6);
  strokes.length = 0;
  const contact = { ...hit, ownerId: 1, projectileId: 8, projectileVelocity: { x: 300, y: 400, z: 0 } };
  fx._noteProjectileBounce({ ...contact, outX: 0, outY: -300, outZ: 400 });
  fx._showBoltTurn(contact, { ...hit.pos, nx: -1, nz: 0 }, fx._takeProjectileBounce(contact));
  assert.deepEqual(strokes.map(p => p[14]), [.8, -.6, -.6]);
  assert.equal(strokes[2][13], -.6 * 43);
  assert.equal(fx._takeProjectileBounce(contact), null);
});

test('throwables caught in a pressure wave shed a flash and wake at the interpolated pose', () => {
  const { fx, spawnSprite } = seat();
  fx._onShockwavePass({ targetId: 2, dirX: 1, level: 'tumble' });
  assert.deepEqual(spawnSprite.map(p => p.slice(1, 4)), [[10, 26.12, 13], [13, 26.1, 13]]);
  assert.ok(spawnSprite.every(p => p[15] === 3));
});
