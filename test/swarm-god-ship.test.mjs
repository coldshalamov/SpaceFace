// fh2-feel-swarm-curve-25: at god rank the ship itself shows it — engine trail x1->x2.5
// (via driveInfo.trailScale into the plasma cap), barrel-fin heat none->white-orange, and
// running lights x1->x2, all scaled by totalRanks / GOD_RANK_TOTAL from the live run record.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyGodRankShipLook,
  createShipMicroMotionTracker,
  godRankShipParams,
} from '../src/render/shipMicroMotion.js';
import { plumeAchievedPicture } from '../src/render/vfx/effectsCause.js';
import { GOD_RANK_TOTAL } from '../src/data/swarmRanks.js';

const runWithTotal = (total) => {
  const groups = [['gunner_bounce', 3], ['gunner_pierce', 3], ['gunner_flame', 3], ['bruiser_knockback', 3]];
  const nodes = [];
  let remaining = total;
  for (const [id, cap] of groups) {
    const n = Math.min(cap, remaining);
    for (let i = 0; i < n; i++) nodes.push(id);
    remaining -= n;
    if (!remaining) break;
  }
  return { pilot: { nodes } };
};

function mockShip() {
  const finMat = {
    emissive: { r: 0, g: 0, b: 0, setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; } },
    emissiveIntensity: 0,
  };
  const navMat = { emissiveIntensity: 2 };
  const wProp = {
    rotation: { y: 0 },
    userData: {
      barrel: { position: { x: 0.5, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
      barrelBaseX: 0.5,
      barrelRecoilX: 0,
      coolingFins: [{ material: finMat }],
    },
  };
  const mesh = {
    rotation: { y: 0 },
    userData: {
      hull: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
      weapons: [wProp],
      damageParts: { navLights: [{ material: navMat }], navLightBase: [2] },
    },
  };
  return { mesh, wProp, finMat, navMat };
}

test('god rank params: 0 / 6 / 12 sit at authored, halfway, and max', () => {
  assert.deepEqual(godRankShipParams(0), { fraction: 0, trailScale: 1, lightScale: 1, heatFloor: 0 });
  const half = godRankShipParams(6);
  assert.equal(half.fraction, 0.5);
  assert.equal(half.trailScale, 1.75);
  assert.equal(half.lightScale, 1.5);
  assert.equal(half.heatFloor, 0.45);
  const god = godRankShipParams(GOD_RANK_TOTAL);
  assert.equal(god.fraction, 1);
  assert.equal(god.trailScale, 2.5);
  assert.equal(god.lightScale, 2);
  assert.equal(god.heatFloor, 0.9);
  assert.equal(godRankShipParams(99).fraction, 1, 'past god stays at max');
  assert.deepEqual(godRankShipParams(NaN), godRankShipParams(0), 'no run record reads authored');
});

test('live ship presentation: god-rank player fins glow white-orange and lights double, without compounding', () => {
  const tracker = createShipMicroMotionTracker();
  const { mesh, finMat, navMat } = mockShip();
  const player = { id: 7, pos: { x: 0, z: 0 }, rot: 0, vel: { x: 0, z: 0 } };
  const options = { playerId: 7, run: runWithTotal(GOD_RANK_TOTAL) };

  tracker.updateCraftMicroMotion(player, mesh, 1.0, 0.016, options);
  assert.ok(finMat.emissiveIntensity > 3, `barrel fins white-hot at god rank (${finMat.emissiveIntensity})`);
  assert.ok(finMat.emissive.g > 0.5 && finMat.emissive.r >= 1, 'fin glow is white-orange, not cherry');
  assert.equal(navMat.emissiveIntensity, 4, 'running lights double at god rank');

  // Steady frames: the damage driver leaves operational lights alone, so our own write
  // stands — the scale must not compound frame over frame.
  tracker.updateCraftMicroMotion(player, mesh, 1.016, 0.016, options);
  assert.equal(navMat.emissiveIntensity, 4, 'lights stay doubled, never compound');

  // Damaged frame: the damage driver rewrites the light at base*flicker before us; the
  // rank scale multiplies that fresh write, so the flicker survives at x2.
  navMat.emissiveIntensity = 1; // driver wrote base 2 * flicker 0.5
  tracker.updateCraftMicroMotion(player, mesh, 1.032, 0.016, options);
  assert.equal(navMat.emissiveIntensity, 2, 'rank scale multiplies the damage flicker, preserving it');
});

test('live ship presentation: rank 0 and NPC hulls stay authored', () => {
  const tracker = createShipMicroMotionTracker();
  const { mesh, finMat, navMat } = mockShip();
  const player = { id: 7, pos: { x: 0, z: 0 }, rot: 0, vel: { x: 0, z: 0 } };
  tracker.updateCraftMicroMotion(player, mesh, 1.0, 0.016, { playerId: 7, run: runWithTotal(0) });
  assert.equal(finMat.emissiveIntensity, 0, 'cold barrels at rank 0');
  assert.equal(navMat.emissiveIntensity, 2, 'authored lights at rank 0');

  const npc = mockShip();
  const enemy = { id: 8, pos: { x: 0, z: 0 }, rot: 0, vel: { x: 0, z: 0 } };
  tracker.updateCraftMicroMotion(enemy, npc.mesh, 1.0, 0.016, { playerId: 7, run: runWithTotal(GOD_RANK_TOTAL) });
  assert.equal(npc.finMat.emissiveIntensity, 0, 'god rank never paints an NPC hull');
  assert.equal(npc.navMat.emissiveIntensity, 2, 'NPC running lights stay authored');
});

test('applyGodRankShipLook (shipShot stills): stamps the god look and restores authored at 0', () => {
  const { mesh, finMat, navMat } = mockShip();
  applyGodRankShipLook(mesh, GOD_RANK_TOTAL);
  assert.equal(navMat.emissiveIntensity, 4);
  assert.ok(finMat.emissiveIntensity > 3 && finMat.emissive.g > 0.5);
  applyGodRankShipLook(mesh, 0);
  assert.equal(navMat.emissiveIntensity, 2, 'rank 0 restores the authored base');
  assert.equal(finMat.emissiveIntensity, 0, 'rank 0 cools the fins');
});

test('trail channel: the achieved picture carries the player trail scale, defaulting to authored', () => {
  const god = plumeAchievedPicture({ drive: 1, throttle: 1, trailScale: 2.5 }, { main: 1 });
  assert.equal(god.trailScale, 2.5);
  const plain = plumeAchievedPicture({ drive: 1, throttle: 1 }, { main: 1 });
  assert.equal(plain.trailScale, 1, 'no scale on the drive record means authored trail');
});
