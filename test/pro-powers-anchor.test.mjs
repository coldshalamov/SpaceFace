/**
 * POWERS-PHYSICS-1 item 3 — Pin is a four-second immovable anchor, behind `powersPhysicsV2`.
 *
 * Today's Pin is a 4.5 s critically damped spring on a light hull: a Wasp thrusting or taking a
 * hit strains several WU off the stake point, so it is not an anchor the Line can hang a swing on.
 * With the switch on, a staked body is ballasted (the seed's own containment mass and a stiff
 * spring) and flagged as a massline anchor for exactly four seconds, then everything is restored.
 *
 * Real path only: the live runtime, rapier-dynamic, the real tetherGameplay latch and the real
 * massSeed system. Nothing here integrates its own physics.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { massSeed } from '../src/systems/massSeed.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';

const WASP_MASS = 11;
const PUSH_ACCEL = 1500; // WU/s² — a hard, sustained ram, stronger than any hand-flown shove

async function boot(v2, seed = 4242) {
  const host = await bootRealPath({
    seed,
    systems: ['actions', 'flightV3', 'aiPorts', 'physics', massSeed, combat, tetherGameplay],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: 0, z: 0 }, isPlayer: true }],
  });
  const st = host.state;
  st.settings.gameplay.powersPhysicsV2 = v2;
  const target = host.spawnObstacle({ pos: { x: 260, z: 0 }, radius: 14, mass: WASP_MASS, dynamic: true });
  target.type = 'ship';
  target.data = { ...(target.data || {}), combatProfileId: 'combat_profile_standard_ship' };
  target.hull = 40; target.hullMax = 40;
  host.step(10);
  return { host, st, target };
}

function castPin(t) {
  const events = { staked: null, released: null };
  t.host.bus.on('massSeed:staked', (p) => { events.staked = p; });
  t.host.bus.on('massSeed:stakeReleased', (p) => { events.released = p; });
  t.st.input.aimWorld = { ...t.target.pos };
  t.st.input.actions.deployMassSeed = true;
  t.host.step(40); // bolt flight (0.3 s) + settle
  assert.ok(events.staked, 'the bolt staked the body');
  return events;
}

function push(t, seconds) {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    queuePhysicsImpulse(t.target,
      { x: PUSH_ACCEL * WASP_MASS / 60, z: 0 },
      { tick: t.st.tick, provenance: 'test_stress' });
    t.host.step(1);
  }
}

function driftFrom(anchor, t) {
  return Math.hypot(t.target.pos.x - anchor.x, t.target.pos.z - anchor.z);
}

test('flag OFF: today\'s Pin is a spring, so a ram strains the staked body well past 2 WU', async () => {
  const t = await boot(false);
  const events = castPin(t);
  assert.ok(events.staked.holdS > 4, `today's light-body hold is the 4.5 s spring (${events.staked.holdS.toFixed(1)} s)`);
  const anchor = { ...t.target.pos };
  push(t, 1.0);
  const drift = driftFrom(anchor, t);
  console.log(`POWERS-PHYSICS-V2 OFF pin: hold ${events.staked.holdS.toFixed(1)} s, drift under a 1 s ram ${drift.toFixed(1)} WU`);
  assert.ok(drift > 2, `today's spring lets the body strain ${drift.toFixed(1)} WU away`);
  t.host.dispose();
});

test('flag ON: a pinned body holds within 2 WU for 4 s and is a real Line anchor', async () => {
  const t = await boot(true);
  const events = castPin(t);
  assert.ok(Math.abs(events.staked.holdS - 4) < 1e-6, `the hold is four seconds (${events.staked.holdS})`);
  assert.equal(t.target.data.masslineAnchor, true, 'the pinned body is flagged as a massline anchor');
  const anchor = { ...t.target.pos };

  // A sustained ram: the stake must not give.
  push(t, 1.0);
  const rammed = driftFrom(anchor, t);
  assert.ok(rammed <= 2, `a 1 s, ${PUSH_ACCEL} WU/s² ram moves the pinned body ${rammed.toFixed(2)} WU (bar: 2)`);

  // The Line latches it and reels: the player swings, the anchor does not move.
  t.st.input.aimWorld = { ...t.target.pos };
  t.st.input.tetherMode = 'nearest';
  t.host.step(1, { before() { t.st.input.actions.tetherFire = true; } });
  t.host.step(30, { before() { t.st.input.actions.tetherFire = false; } });
  assert.equal(t.st.player.tether && t.st.player.tether.targetId, t.target.id, 'the pinned body carries a real Line');
  const playerStart = { ...t.st.entities.get(t.st.playerId).pos };
  t.host.step(90, {
    before() {
      t.st.input.actions.massline = {
        lineControl: true, lineLength: -1, reelIn: 1, payOut: 0, orbitDirection: 0, pump: false,
      };
    },
  });
  const playerEnd = t.st.entities.get(t.st.playerId).pos;
  const playerMoved = Math.hypot(playerEnd.x - playerStart.x, playerEnd.z - playerStart.z);
  const held = driftFrom(anchor, t);
  assert.ok(playerMoved >= 40, `reeling pulls the player in (${playerMoved.toFixed(0)} WU)`);
  assert.ok(held <= 2, `the Line anchor holds still while the player swings (${held.toFixed(2)} WU)`);

  // Release: exactly four seconds after the bolt landed, an ordinary dynamic ship again.
  t.host.step(90);
  assert.ok(events.released, 'the stake ended');
  assert.equal(events.released.reason, 'expired', 'the four-second hold ran out');
  const heldS = events.staked.endAt - (events.staked.endAt - events.staked.holdS);
  assert.ok(Math.abs(heldS - 4) < 1e-6, `measured hold ${heldS} s`);
  assert.equal(t.target.mass, WASP_MASS, 'the authored mass is restored');
  assert.equal(t.target.data.masslineAnchor, undefined, 'the anchor flag is cleared');
  const before = { ...t.target.pos };
  push(t, 0.5);
  const after = driftFrom(before, t);
  console.log(`POWERS-PHYSICS-V2 ON pin: hold ${heldS} s, ram drift ${rammed.toFixed(2)} WU, Line drift ${held.toFixed(2)} WU, player reeled ${playerMoved.toFixed(0)} WU, released drift ${after.toFixed(1)} WU`);
  assert.ok(after > 5, 'once released the hull is an ordinary dynamic ship and the same ram moves it');
  t.host.dispose();
});
