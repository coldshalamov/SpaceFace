// CX-fh2-fix-weapon-impact-vfx: shielded heavy hits finish their effect (no throw before the
// shield skids + contact light), a bounce contact claims exactly one discharge slot (the bounce
// fan drawn once at the committed contact's presented surface), and intact shields throw no
// pooled hull-spark fan. Payloads come from the production projectile-contact builder
// (projectileHitPayload + surfaceContactFromBodies, the physics.js seam) and drive the live
// vfx impact handler / bus routes, never hand-set internals.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { projectileHitPayload } from '../src/core/physics.js';
import { surfaceContactFromBodies } from '../src/core/surfaceContact.js';
import { vfx } from '../src/render/vfx.js';
import { SURFACE_ROLE } from '../src/render/forceLanguage/weaponDischargePool.js';

const PLAYER_ID = 1;
const TARGET_ID = 9;
const PROJECTILE_ID = 42;

function makeCanvas() {
  return {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
  };
}

function makeHarness({ shield = 0 } = {}) {
  const scene = new THREE.Scene();
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 4, z: 1 }, rot: 0, radius: 6, shield: 0,
  };
  const target = {
    id: TARGET_ID, type: 'ship', alive: true,
    pos: { x: 30, z: 5 }, vel: { x: -2, z: 0 }, rot: 0, radius: 8, shield,
  };
  const state = {
    playerId: PLAYER_ID,
    player: { targetId: TARGET_ID },
    entities: new Map([[PLAYER_ID, player], [TARGET_ID, target]]),
    entityList: [player, target],
    simTime: 12,
    tick: 720,
    settings: {
      video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: false },
    },
    render: { scene, renderer: { domElement: makeCanvas() } },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  return { system, state, bus, player, target };
}

// The exact payload the physics seam publishes for one projectile contact.
function hitPayload(harness, weaponId, presentedPos) {
  const point = presentedPos || { x: 24, z: 3 };
  const projectile = {
    id: PROJECTILE_ID, type: 'projectile', ownerId: PLAYER_ID,
    pos: { x: point.x, z: point.z }, vel: { x: 60, z: 0 }, rot: 0,
    data: { weaponId, damage: 20, damageType: 'kinetic' },
  };
  const receipt = surfaceContactFromBodies(projectile, harness.target, {
    point, normal: { x: -1, z: 0 }, velocity: projectile.vel,
  }, harness.state.tick);
  return projectileHitPayload(projectile, harness.target, point, receipt);
}

const HEAVY_SHIELDED = [
  ['wpn_concussion_cannon_m', 'concussion'],
  ['wpn_flak_turret_s', 'flak'],
  ['wpn_railgun_m', 'railgun'],
  ['wpn_missile_rack_m', 'missile'],
];

test('shielded concussion/flak/rail/missile hits finish: shield skids and contact light, no throw', () => {
  for (const [weaponId, label] of HEAVY_SHIELDED) {
    const harness = makeHarness({ shield: 25 });
    const { system } = harness;
    const streaks = [];
    const origStreak = system._spawnProjectileTrailStreak;
    system._spawnProjectileTrailStreak = (...args) => {
      streaks.push(args);
      return origStreak.apply(system, args);
    };
    const lights = [];
    const origLight = system._eventLight;
    system._eventLight = (...args) => {
      lights.push(args);
      return origLight.apply(system, args);
    };

    const payload = hitPayload(harness, weaponId);
    assert.doesNotThrow(() => system._onProjectileHit(payload), `${label} shield hit must not throw`);

    // The shield skids: the opposed pair bent along the surface tangent (life .18, opacities
    // .48/.38 at the contact point) — the tail of the handler the throw used to cut off.
    const skids = streaks.filter((a) => a[3] === 0.18 && (a[6] === 0.48 || a[6] === 0.38));
    assert.ok(skids.length >= 2, `${label}: both shield skids spawn (got ${skids.length})`);
    assert.ok(
      lights.some((a) => a[1] === 'shield'),
      `${label}: the shield contact light lands after the skids`,
    );
    system.destroy();
  }
});

test('a shielded pulse hit asks for no pooled hot-spark fan; a bare-hull pulse still does', () => {
  const shielded = makeHarness({ shield: 25 });
  let shieldedCones = 0;
  const shieldedOrig = shielded.system._impactParticleCone;
  shielded.system._impactParticleCone = (...args) => {
    shieldedCones++;
    return shieldedOrig.apply(shielded.system, args);
  };
  shielded.system._onProjectileHit(hitPayload(shielded, 'wpn_pulse_laser_s'));
  assert.equal(shieldedCones, 0, 'intact shield throws no hull sparks');
  shielded.system.destroy();

  const bare = makeHarness({ shield: 0 });
  let bareCones = 0;
  const bareOrig = bare.system._impactParticleCone;
  bare.system._impactParticleCone = (...args) => {
    bareCones++;
    return bareOrig.apply(bare.system, args);
  };
  bare.system._onProjectileHit(hitPayload(bare, 'wpn_pulse_laser_s'));
  assert.ok(bareCones >= 1, 'bare hull keeps its hot-spark fan');
  bare.system.destroy();
});

test('a bounce contact claims exactly one discharge slot, at the presented contact surface', () => {
  const harness = makeHarness({ shield: 0 });
  const { system, bus } = harness;
  assert.ok(system._weaponPresenter, 'the shipping presenter must be mounted');
  const impactSlots = () => system._weaponPresenter.discharges.slots
    .filter((s) => s.alive && s.role === SURFACE_ROLE.IMPACT);
  const before = impactSlots().length;

  // Main-thread replay order (worker lane): the ordinary projectile:bounced lands while the
  // matching projectile:hit waits for its committed presentation. The weapons.js emit fields:
  // {x, z, nx, ny(=z normal), weaponId, rank, projectileId, ownerId, targetId}.
  bus.emit('projectile:bounced', {
    x: 24, z: 3, nx: -1, ny: 0,
    weaponId: 'wpn_pulse_laser_s', rank: 1,
    projectileId: PROJECTILE_ID, ownerId: PLAYER_ID, targetId: TARGET_ID,
  });
  // The committed contact presents at its presented surface, a step on from the sim point.
  bus.emit('projectile:hit', hitPayload(harness, 'wpn_pulse_laser_s', { x: 26, z: 4 }));

  const claimed = impactSlots().slice(before);
  assert.equal(claimed.length, 1, 'one bounce contact, one discharge flash');
  assert.ok(Math.abs(claimed[0].x - 26) < 1e-9 && Math.abs(claimed[0].z - 4) < 1e-9,
    'the flash sits at the presented contact, not the raw sim point');
  assert.ok(Math.abs(Math.cos(claimed[0].angle) + 1) < 1e-6
    && Math.abs(Math.sin(claimed[0].angle)) < 1e-6,
    'the flash is oriented by the bounce surface normal');
  system.destroy();
});
