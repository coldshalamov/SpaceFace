import { createGpuParticlePool } from '../../vfx/gpuParticlePool.js';
import { spawnImpactSparks } from '../../vfx/combatContactVfx.js';
import { WeaponDischargePool } from '../../forceLanguage/weaponDischargePool.js';
import { EnergyBoltPool } from '../../weapons/energyBoltPool.js';
import { resolveWeaponRecipe } from '../../weapons/recipes.js';
import { hash32 } from '../../../core/rng.js';
import { deckY } from './deck.js';

// A press of Fire can also be a throw or a pull. Only a projectile in
// the simulation can ask for a muzzle flash and a swept bolt.
function gunfire(scene) {
  const bolts = new EnergyBoltPool(scene, { capacity: 64 });
  const muzzle = new WeaponDischargePool(scene, { capacity: 12 });
  const seen = new WeakSet();
  return {
    shot(b) {
      const { x, z } = b.pos;
      const last = b.prevPos || b.pos;
      const recipe = resolveWeaponRecipe(b.data.weaponId, b.data);
      const angle = Math.atan2(b.vel.z, b.vel.x);
      const ax = Math.cos(angle), az = Math.sin(angle);
      if (!seen.has(b)) {
        seen.add(b);
        muzzle.spawn(recipe, { x: last.x, y: 2, z: last.z, ax, ay: 0, az }, b.data.ownerId,
          { life: .092, size0: 2, size1: 4, opacity0: 1.25 }, .5, null, null, false);
      }
      bolts.writeBolt({ entityId: b.id, occupantGeneration: b.occupantGeneration, x, y: 2, z,
        prevX: last.x, prevY: 2, prevZ: last.z, ax, ay: 0, az, variant: recipe.variant,
        width: 1.25, length: 9, intensity: 2.1, coreR: 1, coreG: .91, coreB: .67,
        sheathR: 1, sheathG: .38, sheathB: .07 });
    },
    begin(dt) { bolts.beginFrame(dt); },
    end(dt) { muzzle.update(dt); bolts.commit(); },
    dispose() { bolts.dispose(); muzzle.dispose(); },
  };
}

export function effects(scene, site, smokeSheet) {
  const pool = createGpuParticlePool(scene, { smokeSheet, puffCapacity: 96,
    shardCapacity: 128, streakCapacity: site.hall ? 512 : 128, fragments: true, fragmentCapacity: 64 });
  pool.setFloorPlane(deckY);
  const spent = new WeakSet();
  let guns, scorched, last = -1;
  function puff(x, y, z, seed, size) {
    pool.spawnPuff(x, y, z, Math.sin(seed) * 4, -3, 1.9, size * .25, size, .32, 0,
      .34, .26, .19, seed * .7, seed, 1.2, .4, 7);
  }
  return {
    draw(dt, now, spots) {
      pool.advance(dt);
      for (const e of site.bursts) {
        if (spent.has(e)) continue;
        spent.add(e);
        const seed = hash32(e.at, e.x, e.z);
        const y = e.y ?? (site.hall ? 0 : 3);
        if (site.hall && e.make) {
          spawnImpactSparks(pool, e.x, y, e.z, seed, Math.PI, 16, 53, 23, seed, 1.65, true);
          spawnImpactSparks(pool, e.x, y, e.z, seed + Math.PI, 1.8, 24, 72, 16, seed + 1, 1.1);
          pool.spawnPuff(e.x, y + 2, e.z, Math.sin(seed) * 7, 7, 3, 4, 22,
            .48, 0, .82, .49, .22, seed * .01, seed, 1.6, .8, 4);
        } else spawnImpactSparks(pool, e.x, y, e.z, seed, Math.PI, 22, 86, e.size, seed, 1.5);
        pool.fragments.spawnCollisionSpall(e.x, y, e.z, 0, 1, 0, 10);
        puff(e.x, y, e.z, seed, e.size * 1.8);
        if (e.steam && !scorched) scorched = e;
        if (e.steam) pool.spawnPuff(e.x, y, e.z, -e.x * .08, (-325 - e.z) * .08, 2.4,
          2, 26, .72, 0, 1.35, 1.31, 1.24, seed, seed, 1.8, .9, 8);
      }
      const tick = Math.floor(now * 12);
      if (site.hall?.open && tick !== last && tick % 2 === 0) {
        const x = 19 * Math.sin(tick * 1.72);
        pool.spawnPuff(x, 14, -1256, x * .12, -9, 3.1, 6, 23, .4, 0,
          .61, .22, .07, tick * .13, tick, 1.35, .45, 5);
      }
      if (site.hall && tick !== last && !site.hall.open) {
        for (const vent of site.hall.vents) {
          if (now - vent.at > 6) continue;
          const speed = 10 + 4 * Math.sin(tick * 2.3);
          pool.spawnPuff(vent.x, vent.y + 5, vent.z, speed * Math.sin(vent.angle), speed * Math.cos(vent.angle),
            1.45, .4, 6, .38, 0, .57, .46, .34, tick, tick, 1.8, .3, 1);
        }
      }
      if (tick !== last && !site.hall && scorched) {
        const age = now - scorched.at;
        if (age > 1.25 && age < 11) {
          const { x, y, z } = scorched;
          pool.spawnEmber(x, y + 2, z, 2 * Math.cos(tick), 6, 1, tick);
          if (tick % 2) pool.spawnPuff(x, y + 1, z, 1, 1, .85, 1.1, 4 + Math.sin(tick),
            .86, 0, 2.6, .47, .052, tick, tick, 1.8, .5, 5);
        }
      }
      if (tick !== last && site.craneDown && !site.pot.sunk && !site.out) {
        const { pos, vel } = site.pot;
        for (let i = 0; i < 5; i++) {
          pool.spawnSpark(pos.x - 5, pos.y, pos.z - 6, vel.x * .6 + i, -13 - i, vel.z * .64, tick + i, 1.6);
        }
        pool.spawnPuff(pos.x - 5, pos.y, pos.z - 6, vel.x * .45, vel.z * .45, .64,
          2, 6, .88, 0, 2.1, .35, .03, tick, tick, 1.4, .8, -12);
      }
      if (tick !== last && site.out && !site.hall && now-site.out < 1.4) {
        const a = tick * 2.4;
        const x = Math.cos(a), z = Math.sin(a);
        if (site.method === 'boil') {
          pool.spawnPuff(70+x*11, -9, -300+z*11, 7*x, 7*z, 2.2, 5, 34,
            .82, 0, 1.45, 1.31, 1.19, tick, tick, 1.7, .6, 31);
        } else if (site.method === 'drain') {
          for (let i=0; i<9; i++) pool.spawnSpark(70+22*x, -8+i, -300+22*z,
            -31*x-16*z, -18-i, -31*z+16*x, tick+i, 1.4);
        } else if (site.method === 'bury') {
          pool.spawnPuff(70+24*x, -6, -300+24*z, 18*x, 18*z, 1.7, 4, 19,
            .77, 0, .46, .31, .19, tick, tick, 1.6, .5, 7);
        }
      }
      if (tick !== last && !site.out) {
        const draft = Math.sin(now * .79) * 5;
        const x = 70 + Math.sin(tick * 2.4) * 17;
        pool.spawnSpark(x, -9, -300, draft, 31 + 11 * Math.sin(tick), Math.cos(tick) * 10, tick, 1.25);
        pool.spawnEmber(70 + draft, -8, -300 + 9 * Math.cos(tick), draft - 2, 24 + 8 * Math.cos(tick), -6, tick);
        // One draft through the roof. The lower roll catches the furnace
        // light, then the much slower soot spreads and shuts out the wall.
        if (!(tick % 3)) {
          const pulse = .5 + .5 * Math.cos(now * 1.22);
          pool.spawnPuff(70 + draft, -8, -300, draft - 3, -2, 2.25, 11, 34,
            .43, 0, 1.18, .31, .048, tick, tick, 1.3, .6, 13);
          pool.spawnPuff(69 + draft, 4, -302, draft - 5, -4, 7.7, 17, 43 + 33 * pulse,
            .21 + .37 * pulse, 0, .21, .125, .073, tick * .71, tick, 1.54, .5, 10);
        }
        if (!(tick % 2)) {
          const spot = spots[(tick >> 1) % spots.length];
          if (spot.intensity) {
            const point = spot.position.clone().lerp(spot.target.position, .55 + .32 * Math.sin(7 * tick));
            pool.spawnPuff(point.x, point.y, point.z, -2, 3, 1.6, 6, 17,
              .25, 0, .86, .72, .49, tick, tick, 1.2, .3, 2);
          }
        }
      }
      let started = false;
      for (const b of site.state.entities.values()) {
        if (b.type === 'projectile' && b.alive) {
          guns ??= gunfire(scene);
          if (!started) guns.begin(dt);
          started = true;
          guns.shot(b);
        } else if (last !== tick && !b.sunk && b.radius > 3 && Math.hypot(b.vel.x, b.vel.z) > 38) {
          puff(b.pos.x, deckY + 2, b.pos.z, tick + b.id, 3 * b.radius);
        }
      }
      if (guns && !started) guns.begin(dt);
      guns?.end(dt);
      last = tick;
      pool.commit();
      const stats = site.state.render.roomStats;
      if (stats && tick % 6 === 0) {
        stats.particleDraws = 0;
        for (const f of Object.values(pool.families)) if (f?.mesh?.visible && f.mesh.count) stats.particleDraws++;
      }
    },
    dispose() { guns?.dispose(); pool.dispose(); smokeSheet.dispose(); },
  };
}
