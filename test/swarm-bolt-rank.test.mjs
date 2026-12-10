// fh2-feel-swarm-curve-08: the player's volley fattens with total held ranks (+10% a rank,
// cap +60%) through the bolt pool's one width uniform, the player's muzzle flare scales the
// same way, and a sim projectile:bounced draws one flash oriented by its surface normal.
// Driven through the live presenter routes (handleFire / handleBounce / _syncBolts) with the
// exact payload shapes their real emitters send (combat:fire via vfx._onFire's presenter call,
// and weapons.js's projectile:bounced emit), never by writing presenter internals by hand.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponVfxPresenter } from '../src/render/weapons/index.js';
import { EnergyBoltPool, boltRankWidthScale } from '../src/render/weapons/energyBoltPool.js';
import { SURFACE_ROLE } from '../src/render/forceLanguage/weaponDischargePool.js';
import { SWARM_RANK_BOUNCE_ID, SWARM_RANK_FLAME_ID, SWARM_RANK_KNOCK_ID, SWARM_RANK_PIERCE_ID } from '../src/data/swarmRanks.js';

const nodesFor = (total) => {
  const groups = [[SWARM_RANK_BOUNCE_ID, 3], [SWARM_RANK_PIERCE_ID, 3], [SWARM_RANK_FLAME_ID, 3], [SWARM_RANK_KNOCK_ID, 3]];
  const out = [];
  let left = total;
  for (const [id, cap] of groups) {
    const n = Math.min(cap, left);
    for (let i = 0; i < n; i++) out.push(id);
    left -= n;
  }
  return out;
};

function makePresenter(run) {
  const scene = new THREE.Scene();
  const state = {
    playerId: 'ship',
    run,
    entities: new Map([['ship', { id: 'ship', type: 'ship', alive: true, pos: { x: 0, z: 0 }, team: 2 }]]),
    settings: { video: {}, accessibility: {} },
  };
  const presenter = new WeaponVfxPresenter({
    scene,
    state,
    helpers: { socketWorldPose: (ownerId) => (ownerId === 'ship' ? { x: 12, y: 0.4, z: 0, forwardX: 1, forwardY: 0, forwardZ: 0 } : null) },
    toLocalXZ: (x, z, out) => { const t = out || { x: 0, z: 0 }; t.x = x; t.z = z; return t; },
  });
  return { presenter, state };
}

const muzzleWidthFor = (presenter, ownerId) => {
  presenter.handleFire(
    { weaponId: 'wpn_pulse_laser_s', ownerId, origin: { x: 0, z: 0 } },
    { x: 0, z: 0 }, 0, null, ownerId === 'ship',
  );
  const slot = presenter.discharges.slots.find((s) => s.alive && s.role === SURFACE_ROLE.SOURCE && s.ownerId === ownerId);
  assert.ok(slot, `muzzle slot for ${ownerId}`);
  return slot.width;
};

test('boltRankWidthScale grows +10% a rank to the +60% cap, and 0 ranks is exactly the authored picture', () => {
  assert.equal(boltRankWidthScale(0), 1);
  assert.ok(Math.abs(boltRankWidthScale(3) - 1.3) < 1e-9);
  assert.ok(Math.abs(boltRankWidthScale(12) - 1.6) < 1e-9);
  assert.equal(boltRankWidthScale(99), boltRankWidthScale(12), 'cap holds past 12');
  assert.equal(boltRankWidthScale(-5), 1);
  assert.equal(boltRankWidthScale(undefined), 1);

  const pool = new EnergyBoltPool(null, { capacity: 2 });
  assert.equal(pool.setTotalRanks(3), boltRankWidthScale(3));
  assert.ok(Math.abs(pool.material.uniforms.uRankWidthScale.value - 1.3) < 1e-9);
  assert.equal(pool.setTotalRanks(0), 1, 'dropping back to no ranks restores authored width');
  pool.dispose({ disposeGpu: false });
});

test('at 12 total ranks the player muzzle flare is 60% wider and the enemy muzzle is untouched', () => {
  const { presenter } = makePresenter({ pilot: { nodes: nodesFor(12) } });
  const playerWidth = muzzleWidthFor(presenter, 'ship');
  const enemyWidth = muzzleWidthFor(presenter, 'foe');
  assert.ok(playerWidth > enemyWidth, 'player flare grew');
  assert.ok(Math.abs(playerWidth / enemyWidth - 1.6) < 1e-6,
    `player/enemy muzzle width ratio is the rank cap (got ${playerWidth / enemyWidth})`);
  presenter.dispose();
});

test('syncing bolts at 12 ranks flags only player bolts for the rank uniform, and a bounce flashes along its normal', () => {
  const { presenter, state } = makePresenter({ pilot: { nodes: nodesFor(12) } });
  const bolt = (id, ownerId, team, z) => ({
    id, occupantGeneration: 1, type: 'projectile', alive: true, ownerId, team, radius: 0.5,
    pos: { x: 0, y: 0, z }, vel: { x: 60, y: 0, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_s' },
  });
  state.weaponVfxProjectiles = [bolt(11, 'ship', 2, 8), bolt(12, 'foe', 1, -8)];
  const seen = new Map();
  const write = presenter.bolts.writeBolt.bind(presenter.bolts);
  presenter.bolts.writeBolt = (spec) => { seen.set(spec.entityId, { playerOwned: spec.playerOwned }); return write(spec); };
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 80, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 0, viewportHeight: 720 });

  assert.equal(seen.get(11)?.playerOwned, true, 'player bolt carries the rank flag');
  assert.equal(seen.get(12)?.playerOwned, false, 'hostile bolt does not');
  assert.ok(Math.abs(presenter.bolts.material.uniforms.uRankWidthScale.value - 1.6) < 1e-9,
    'the one width uniform holds the +60% cap at 12 ranks');

  // The exact weapons.js projectile:bounced fields: {x, z, nx, ny(=z normal), weaponId, rank, ...}.
  const bounced = presenter.handleBounce({
    x: 40, z: -20, nx: -0.8, ny: -0.6,
    weaponId: 'wpn_pulse_laser_s', rank: 1, projectileId: 11, ownerId: 'ship', targetId: null,
  });
  assert.equal(bounced, true);
  const impact = presenter.discharges.slots.find((s) => s.alive && s.role === SURFACE_ROLE.IMPACT);
  assert.ok(impact, 'bounce drew one impact flash through the discharge pool');
  assert.ok(Math.abs(impact.x - 40) < 1e-9 && Math.abs(impact.z + 20) < 1e-9, 'flash sits at the event point');
  assert.ok(Math.abs(Math.cos(impact.angle) + 0.8) < 1e-6 && Math.abs(Math.sin(impact.angle) + 0.6) < 1e-6,
    'flash is oriented by the event normal');
  presenter.dispose();
});
