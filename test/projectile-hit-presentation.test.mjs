import assert from 'node:assert/strict';
import test from 'node:test';
import { audio } from '../src/audio/audioSystem.js';
import { vfx } from '../src/render/vfx.js';
import { WEAPONS } from '../src/data/weapons.js';
import { buildWeaponDamagePacket, weapons } from '../src/systems/weapons.js';
import { physics, projectileHitPayload } from '../src/core/physics.js';
import { bindBoltColumns, freeProjectileSlot, projectileStoreFor } from '../src/core/projectileFlight.js';
import { surfaceContactFromBodies } from '../src/core/surfaceContact.js';
import { snapshotCombatImpactCue } from '../src/runtime/requiredCombatOutcomes.js';
import { createSimulation } from '../src/core/sim.js';

test('two delayed bank contacts keep their own rock, sound and outgoing streak after slot reuse', t => {
  const sim = createSimulation({ seed: 13 });
  t.after(() => sim.dispose());
  const { state } = sim;
  const store = projectileStoreFor(state);
  state.mode = 'flight';
  const sound = Object.create(audio);
  sound.init(sim.registry.ctx);
  const played = [], sparks = [], streaks = [];
  sound.play = (id, opts) => played.push([id, opts.position.x]);
  const fx = Object.create(vfx);
  fx.state = state;
  fx._impactParticleCone = (x, z) => sparks.push([x, z]);
  fx._spawnProjectileTrailStreak = x => streaks.push(x);
  const hits = [];
  for (const [i, material] of ['metal', 'ice'].entries()) {
    const pos = { x: 10 + i * 180, z: 10 };
    const rock = { id: 10 + i, type: 'asteroid', pos: { x: pos.x + 1, z: 0 }, data: { material } };
    const bullet = { id: 5, type: 'projectile', ownerId: 1, team: 1, pos, vel: { x: 100, z: 0 },
      radius: 1, ttl: 2, data: { kind: 'bullet', weaponId: 'wpn_autocannon_s', damage: 12 } };
    bindBoltColumns(bullet, 0, store);
    const receipt = surfaceContactFromBodies(bullet, rock, { point: pos, normal: { x: -1, z: 10 } }, 22);
    const hit = projectileHitPayload(bullet, rock, pos, receipt);
    hits.push(snapshotCombatImpactCue(state, 'projectile:hit', hit));
    fx._noteProjectileBounce({ ...hit, x: pos.x, z: pos.z, rank: i + 1 });
    freeProjectileSlot(bullet, store);
    pos.x = -999;
    rock.data.material = 'rock';
  }
  assert.equal(hits[0].bolt.slot, hits[1].bolt.slot);
  assert.notEqual(hits[0].bolt.generation, hits[1].bolt.generation);
  state.entities.get = () => assert.fail('the previous projectile no longer exists');
  for (const [i, hit] of hits.entries()) {
    sound._onHit(hit);
    hit.bounced = fx._takeProjectileBounce(hit);
    assert.equal(hit.bounced?.rank, i + 1);
    assert.equal(fx._takeProjectileBounce(hit), null);
    assert.equal(fx._emitRicochetIfGrazing(hit.pos, hit, { variant: 'autocannon' }, 1, false, 2, 18), true);
  }
  assert.deepEqual(played.map(row => row[1]), [10, 190]);
  assert.notEqual(played[0][0], played[1][0], 'metal and ice keep their own voice');
  assert.equal(sparks.length, 2);
  assert.ok(streaks.some(x => x < 11) && streaks.some(x => x > 180));
});

test('a profiled sweep commits the signed kick, effective channels and segment before callbacks', t => {
  const sim = createSimulation({ seed: 13, systems: [physics, weapons] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const gun = WEAPONS.find(row => row.id === 'wpn_concussion_cannon_m');
  const shooter = sim.spawn({ type: 'ship', pos: { x: 60, z: 0 }, team: 0 });
  state.playerId = shooter.id;
  const target = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, team: 1, radius: 3, collides: true });
  const shot = sim.spawn({ type: 'projectile', ownerId: shooter.id, team: 0, collides: true,
    pos: { x: 20, z: 0 }, vel: { x: -3600, z: 0 }, radius: 1, ttl: 2,
    data: { kind: 'bullet', weaponId: gun.id, damage: gun.dmg, damageType: gun.damageType,
      damagePacket: buildWeaponDamagePacket({ defId: gun.id }, gun, gun.dmg, gun.damageType) },
  });
  const cues = [], deliveries = [];
  sim.helpers.combatPhysics = { applyImpulse(request) { deliveries.push(request); return true; } };
  bus.observe(({ payload }) => cues.push(snapshotCombatImpactCue(state, 'projectile:hit', payload)),
    { onlyType: 'projectile:hit' });
  bus.on('projectile:hit', hit => {
    freeProjectileSlot(shot, projectileStoreFor(state));
    hit.pos.x = hit.damage = hit.damagePacket.channels.kinetic = hit.impulse.x = 99;
  });
  const host = sim.registry.get('physics');
  const dt = 1 / 60;
  host._integrateProjectiles(state, { world: { integrationParameters: { numSolverIterations: 4 } },
    fixedDt: dt, _frameOrigin: { x: 0, z: 0 } }, 1);
  host.sweepProjectiles(dt, state, { record() {} });
  assert.equal(cues.length, 1);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].entityId, target.id);
  const [cue] = cues;
  assert.equal(cue.damage, gun.dmg);
  assert.equal(cue.damagePacket.channels.kinetic, gun.dmg);
  assert.equal(cue.damagePacket.impulse, null, 'the combat kernel must not pay a second impulse');
  assert.deepEqual(cue.impulse, { x: -gun.impulsePerHit, z: 0 });
  assert.deepEqual(cue.segment.from, { x: 20, z: 0 });
  assert.deepEqual(cue.segment.to, cue.pos);
  assert.ok(cue.pos.x > 0 && cue.pos.x < 20);
});
