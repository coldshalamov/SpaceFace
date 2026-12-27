// TUMBLE-ANIM-1 — three-phase physical tumble (in -> over -> out) and bowling-ball chains.
//
// Proves the real sim + presentation + VFX routes:
//   1. In:   glancing vs centred hits read real impulse direction & lever arm about CoM;
//            spin ramps over ~110-200 ms with HIT-FEEL-1 hull flash, sparks, and thruster puff;
//            weak hits wobble without tumbling.
//   2. Over: sim integrates end-over-end pitch around the ship's lateral axis with natural
//            angular-momentum decay; tumbling hulls bowl pins into tumbles; faint motion trail
//            only (no cartoon spin lines).
//   3. Out:  recovery duration scales with residual spin & mass/braking authority (heavies slower);
//            2-3 distinct opposing cold-gas RCS pulses arrest spin; nose snaps back toward heading
//            with a small damped overshoot and settle before AI resumes.
//   4. Determinism: identical sim ticks produce bit-identical trajectories with zero RNG.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  HITSTUN_IMPULSE_EVENT,
  measureHitLeverArm,
  publishHitstunImpulse,
  tumbleYawKick,
  recordImpulseProvenance,
  resolveHitstunLaw,
} from '../src/combat/impulseKernel.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand, ensurePhysicsBodySpec, pendingYawImpulse } from '../src/core/physicsAuthority.js';
import { isRecovering, readTumbleStatus } from '../src/combat/tumbleStatus.js';
import {
  overshootSettleCurve,
  resolveRecoveryPulseState,
  resolveTumbleKinematicsConfig,
  resolveTumbleRecoveryDurationS,
  tumbleStates,
} from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import {
  resolveTumbleBodyLanguage,
  resolveTumbleContinuousVfxPlan,
} from '../src/render/masslinePresentation.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import {
  readControlLossPresentation,
  readTumbleRecoveryPresentation,
} from '../src/render/masslinePresentation.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { hullHitFlashBook } from '../src/render/hullHitFlash.js';
import { vfx } from '../src/render/vfx.js';

const DT = 1 / 60;

function makeShip(id, overrides = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    team: id === 1 ? 0 : 1,
    factionId: id === 1 ? 'faction_player' : 'faction_reach',
    pos: { x: 0, z: 0 },
    prevPos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    radius: 14,
    mass: 16,
    maxSpeed: 105,
    combatSpeed: 105,
    driveId: 'drive_reaction_s',
    hull: 400,
    hullMax: 400,
    armorHp: 0,
    armorMax: 0,
    armorFlat: 0,
    shield: 0,
    shieldMax: 0,
    cap: 100,
    capMax: 100,
    capRegen: 5,
    lastDamageT: -1e9,
    bank: 0,
    pitch: 0,
    flags: {},
    data: {
      derived: { damageReductionMult: 1 },
      combatProfileId: 'combat_profile_standard_ship',
      intent: { fire: true, moveX: 1, moveZ: 0, boost: false, brake: false },
    },
    ...overrides,
  };
}

function createSimHarness(ships) {
  const player = makeShip(1, { isPlayer: true, mass: 33, driveId: 'drive_reaction_l', pos: { x: -200, z: 0 } });
  const all = [player, ...ships];
  const entities = new Map(all.map((e) => [e.id, e]));
  const bus = createBus();
  const helpers = { combatPhysics: { applyImpulse: () => true } };
  const state = {
    tick: 60,
    simTime: 1.0,
    mode: 'flight',
    playerId: 1,
    entities,
    entityList: all,
    combat: { beams: [], threatTables: new Map() },
    meta: { seed: 47 },
    settings: {
      video: { motionReduce: false, flashReduce: false, quality: 'high' },
      accessibility: { flashReduce: false },
    },
    content: {},
  };
  const kernel = createCombatKernel({ state, bus, helpers, registry: { get: () => null } });
  const registry = { get: (name) => (name === 'combat' ? { kernel } : null) };
  const tumble = Object.create(tumbleStates);
  tumble.init({ state, bus, helpers, registry });
  const collisions = Object.create(collisionConsequences);
  collisions.init({ state, bus, helpers, registry });

  function step(ticks = 1, integrateYaw = true) {
    for (let i = 0; i < ticks; i++) {
      state.tick += 1;
      state.simTime = state.tick / 60;
      kernel.prePhysics(DT);
      tumble.update(DT, state);
      if (integrateYaw) {
        for (const e of ships) {
          if (!e.alive) continue;
          const cmd = consumePhysicsCommand(e);
          const inertia = ensurePhysicsBodySpec(e).inertiaY;
          if (cmd && Array.isArray(cmd.torqueImpulses)) {
            for (const imp of cmd.torqueImpulses) e.angVel += (imp.y || 0) / inertia;
          }
          if (cmd && cmd.control && cmd.control.torque) {
            e.angVel += ((cmd.control.torque.y || 0) / inertia) * DT;
          }
          // Token natural angular drag when free-tumbling.
          e.angVel *= Math.exp(-0.05 * DT);
          e.rot += e.angVel * DT;
        }
      }
    }
  }

  return {
    player,
    ships,
    state,
    bus,
    kernel,
    tumble,
    collisions,
    step,
    destroy() {
      tumble.destroy();
      collisions.destroy();
    },
  };
}

test('Phase 1 (In): lever arm separates glancing spin from centred shove', () => {
  const hull = makeShip(2, { pos: { x: 0, z: 0 }, radius: 14 });
  const impulse = { x: 1, z: 0 };

  const centred = measureHitLeverArm(hull, impulse, { pos: { x: -14, z: 0 } });
  const portGlance = measureHitLeverArm(hull, impulse, { pos: { x: -4, z: 12 } });
  const starboardGlance = measureHitLeverArm(hull, impulse, { pos: { x: -4, z: -12 } });
  const unmeasured = measureHitLeverArm(hull, impulse, null);

  assert.equal(centred, 0, 'hit along the centreline has zero lever arm');
  assert.ok(portGlance > 0.75, `glancing port hit yields high positive lever arm (${portGlance})`);
  assert.ok(starboardGlance < -0.75, `glancing starboard hit yields opposite lever arm (${starboardGlance})`);
  assert.equal(unmeasured, null, 'missing hit geometry stays distinguishable from centred 0');

  const centredLaw = resolveHitstunLaw({
    deltaV: 55, victimCruise: 105, attackerMass: 33, victimMass: 16, leverArm: centred,
  });
  const glancingLaw = resolveHitstunLaw({
    deltaV: 55, victimCruise: 105, attackerMass: 33, victimMass: 16, leverArm: portGlance,
  });

  assert.ok(glancingLaw.entrySpin > centredLaw.entrySpin * 4,
    `glancing hit spins hard (${glancingLaw.entrySpin}) while centred hit shoves (${centredLaw.entrySpin})`);
  assert.ok(glancingLaw.flipSpin > centredLaw.flipSpin * 1.5,
    `glancing hit also flips brisker (${glancingLaw.flipSpin} vs ${centredLaw.flipSpin})`);
});

test('the same strike rotates a higher inertia hull less, up to the hitstun and total spin limits', () => {
  assert.equal(tumbleYawKick(0.5, 10, 30, 150, 0, 4), -1);
  assert.equal(tumbleYawKick(0.5, 10, 30, 300, 0, 4), -0.5);
  assert.equal(tumbleYawKick(-1, 10, 300, 150, 0, 4), 4);
  assert.equal(tumbleYawKick(-1, 10, 300, 150, 5.75, 4), 0.25);
});

test('wing strikes bank in opposite directions on the presented clock, even between worker samples', () => {
  const poses = [];
  for (const z of [-12, 12]) {
    const victim = makeShip(7);
    const sim = createSimHarness([victim]);
    try {
      const leverArm = measureHitLeverArm(victim, { x: 1, z: 0 }, { pos: { x: 0, z } });
      publishHitstunImpulse(sim.bus, { source: 'weapon', victimId: victim.id, attackerId: 1,
        attackerMass: 33, victimMass: victim.mass, deltaV: 82, dirX: 1, dirZ: 0, leverArm });
      sim.step(24);
      const { state } = sim;
      const sample = state.combat.tumble[victim.id];
      assert.equal(sample.phase, 'over');
      const present = (dt, offset) => {
        updateShipPitchPresentation(state, dt, sample.updatedAt + offset);
        return [victim.pitch, victim.bank];
      };
      const previous = present(1 / 60, -DT);
      const current = present(1 / 60, 0);
      const coast = present(1 / 60, DT);
      assert.ok(previous[0] > current[0] && current[0] > coast[0], 'phase advances on both sides of the sample');
      assert.deepEqual(present(1 / 30, DT), coast);
      assert.deepEqual(present(0, DT), coast);
      assert.ok(Math.abs(current[1]) > 0.2 && Math.sign(current[1]) === Math.sign(leverArm));
      poses.push(current);
      const pos = { ...victim.pos };
      state.settings.video.motionReduce = true;
      const quiet = present(DT, 0);
      assert.ok(Math.abs(quiet[1]) <= 0.16 && Math.sign(quiet[1]) === Math.sign(leverArm));
      assert.deepEqual(present(DT, 0.08), quiet);
      assert.deepEqual(victim.pos, pos);
    } finally { sim.destroy(); }
  }
  assert.ok(Math.abs(poses[0][1] + poses[1][1]) < 1e-6);
});

test('port, centre and starboard hits compose through the real torque queue before physics consumes it', () => {
  const victim = makeShip(2);
  const h = createSimHarness([victim]);
  const kick = (z, deltaV = 75) => {
    const leverArm = measureHitLeverArm(victim, { x: 1, z: 0 }, { pos: { x: 0, z } });
    publishHitstunImpulse(h.bus, { source: 'weapon', victimId: 2, attackerId: 1,
      attackerMass: 33, victimMass: victim.mass, deltaV, dirX: 1, dirZ: 0, leverArm });
  };
  try {
    kick(12, 0.01);
    assert.equal(pendingYawImpulse(victim), 0, 'a graze leaves the pilot in control');
    kick(12);
    const first = pendingYawImpulse(victim);
    assert.ok(first < 0, 'positive z times positive x gives negative game yaw');
    kick(0);
    assert.equal(pendingYawImpulse(victim), first, 'a centre hit adds no artificial braking torque');
    kick(-12);
    assert.ok(Math.abs(pendingYawImpulse(victim)) < 1e-6, 'equal opposite wing strikes cancel');
    consumePhysicsCommand(victim);
    kick(-12);
    assert.ok(pendingYawImpulse(victim) > 0);
    consumePhysicsCommand(victim);
    assert.equal(pendingYawImpulse(victim), 0, 'no double-count next tick');
    for (const hit of [{ source: 'gun' }, { source: 'weapon', provenance: { tag: 'inertial_shunt' } }]) {
      publishHitstunImpulse(h.bus, { ...hit, victimId: 2, attackerId: 1,
        attackerMass: 33, victimMass: victim.mass, deltaV: 75, dirX: 1, dirZ: 0, leverArm: 1 });
      assert.equal(pendingYawImpulse(victim), 0, 'point and shunt torque have an existing owner');
    }
  } finally { h.destroy(); }
});

test('Phase 1 (In): spin-up ramps over ~110-200 ms scaling by class, and entry triggers HIT-FEEL-1 flash + sparks + thruster puff', () => {
  const waspCfg = resolveTumbleKinematicsConfig(makeShip(2, { mass: 16, driveId: 'drive_reaction_s' }));
  const bruiserCfg = resolveTumbleKinematicsConfig(makeShip(3, { mass: 70, driveId: 'drive_gravimetric_m' }));
  const atlasCfg = resolveTumbleKinematicsConfig(makeShip(4, { mass: 200, driveId: 'drive_reaction_l' }));

  assert.ok(waspCfg.inDurationS >= 0.10 && waspCfg.inDurationS <= 0.14,
    `Wasp spin-up sits around 110-135 ms (${waspCfg.inDurationS})`);
  assert.ok(bruiserCfg.inDurationS > waspCfg.inDurationS && bruiserCfg.inDurationS <= 0.20,
    `Bruiser ramps slower than Wasp (${bruiserCfg.inDurationS} vs ${waspCfg.inDurationS})`);
  assert.ok(atlasCfg.inDurationS >= bruiserCfg.inDurationS && atlasCfg.inDurationS <= 0.21,
    `Atlas ramps slowest within 200 ms (${atlasCfg.inDurationS})`);

  (() => {
    const victim = makeShip(2, { mass: 16, radius: 12, pos: { x: 0, y: 23, z: 0 }, vel: { x: 75, y: 8, z: 0 } });
    const h = createSimHarness([victim]);
    hullHitFlashBook.clear();

    const vfxSystem = Object.create(vfx);
    h.state.render = { scene: new THREE.Scene() };
    vfxSystem.init({ state: h.state, bus: h.bus, helpers: {} });
    const sparks = [], shards = [], puffs = [];
    const pool = vfxSystem._leanEffects;
    for (const [owner, method, calls] of [
      [pool, 'spawnSpark', sparks], [pool, 'spawnShard', shards], [vfxSystem, '_spawnSprite', puffs],
    ]) {
      const spawn = owner[method];
      owner[method] = function (...args) {
        calls.push(args);
        return spawn.apply(this, args);
      };
    }

    try {
      // The impulse starts the tumble. Only settled damage knows which plate to flash.
      const hit = h.kernel.routeDamage({
        attackerId: 1, targetId: victim.id,
        packet: {
          channels: { kinetic: 32 }, impulse: { x: -58 * victim.mass, z: 0 },
          hit: { pos: { x: 8, y: 23, z: 9 }, normal: { x: 1, z: 0 }, approach: { x: -1, z: 0 } },
          source: { kind: 'weapon', weaponId: 'wpn_autocannon_s' },
        },
      });
      assert.ok(hit.impulseApplied);
      const level = hullHitFlashBook.level(victim.id, h.state.simTime, false);
      const spot = {};
      assert.ok(hullHitFlashBook.strike(victim.id, level, false, spot));
      assert.deepEqual([spot.x, spot.z], [8, 9]);
      assert.ok(spot.power > 0.4 && spot.power > level, 'the struck plate flashes brighter than the rest of the hull');
      assert.equal(sparks.length, 7, 'one directional spark fan for the settled hit');
      assert.ok(sparks.every(([x, y, z, vx]) => x === 8 && y === 23.3 && z === 9 && vx > 0));
      assert.ok(puffs.some(p => p[1] < 0 && p[2] === 23.12 && p[15] === 2), 'aft puff inherits altitude and drift');
      assert.ok(shards.some(([x, y, , , vy]) => x < 0 && y === 23.12 && vy === 2.1), 'aft sputter follows the same ship');

      h.step(1);
      const statusStart = readTumbleStatus(h.state, victim);
      assert.equal(statusStart.data.phase, 'in', 'first ticks are inside the spin-up ramp');
      const spinAtTick1 = Math.abs(statusStart.data.pitchVel);

      h.step(3);
      const spinAtTick4 = Math.abs(readTumbleStatus(h.state, victim).data.pitchVel);
      assert.ok(spinAtTick4 > spinAtTick1,
        `spin ramps up across the first ~100-200 ms (${spinAtTick1.toFixed(2)} -> ${spinAtTick4.toFixed(2)})`);

      h.step(8);
      const statusOver = readTumbleStatus(h.state, victim);
      assert.equal(statusOver.data.phase, 'over', 'after ramp duration, tumble coasts in phase "over"');
    } finally {
      vfxSystem.destroy?.();
      hullHitFlashBook.clear();
      h.destroy();
    }
  })();
});

test('a failing drive spits from its presented bell through origin shifts and ignores a recycled socket', () => {
  const hull = makeShip(12, { radius: 10, pos: { x: 1000, y: 29, z: -71 }, vel: { x: 0, y: 0, z: 0 } });
  hull.occupantGeneration = 14;
  const row = { life: 14, alive: true, plume: { count: 2, poses: [
    { x: 3, y: 18, z: 6, ax: .8, ay: .6, az: 0 },
    { x: 4, y: 19, z: 2, ax: .8, ay: .6, az: 0 },
  ] } };
  const puffs = [], shards = [];
  const host = {
    state: { simTime: 0, entities: new Map([[hull.id, hull]]) },
    _scene: {}, _c0: new THREE.Color(), _c1: new THREE.Color(),
    _presentedSockets: { rowFor: id => id === hull.id ? row : null },
    _frameMembrane: { toGlobal(p, out) { out.x = p.x + 993; out.z = p.z - 75; } },
    _isReduced: () => false,
    _spawnSprite(...args) { puffs.push(args); },
    _spawnParticle(...args) { shards.push(args); },
  };
  const tumble = hitSide => vfx._onCombatTumbled.call(host, { victimId: hull.id, hitSide });
  tumble(-1);
  assert.deepEqual(puffs[0].slice(1, 4), [996, 18, -69]);
  assert.ok(Math.abs(puffs[0][15] + 10.8) < 1e-6);
  assert.equal(shards.length, 4);
  assert.ok(shards.every(args => args[0] === 996 && args[1] === -69 && args[10] === 18 && args[11] < 0));
  tumble(1);
  assert.deepEqual(puffs[1].slice(1, 4), [997, 19, -73]);
  assert.equal(row.plume.poses[0].x, 3, 'origin conversion leaves the shared pose untouched');
  row.life--;
  hull.pitch = Math.PI / 6;
  tumble(1);
  assert.ok(Math.abs(puffs[2][2] - (29 - 4.25 + .12)) < 1e-6);
});

test('Phase 2 (Over): end-over-end angular momentum decays naturally and bowling-ball Bruiser tumbles a pin Wasp', () => {
  const bruiser = makeShip(2, {
    mass: 70, radius: 20, combatSpeed: 112, maxSpeed: 112, driveId: 'drive_gravimetric_m',
    pos: { x: 0, z: 0 }, vel: { x: 95, z: 0 }, hull: 400, hullMax: 400,
  });
  const waspPin = makeShip(3, {
    mass: 16, radius: 12, combatSpeed: 105, maxSpeed: 105, driveId: 'drive_reaction_s',
    pos: { x: 32, z: 6 }, vel: { x: 0, z: 0 }, hull: 1200, hullMax: 1200,
  });
  const h = createSimHarness([bruiser, waspPin]);
  try {
    // Player Mule rams/launches the Bruiser loose.
    recordImpulseProvenance(bruiser, {
      actorId: 1, weaponId: 'mod_ram_plate', tag: 'boost_ram', appliedTick: h.state.tick, magnitude: 4200,
    });
    h.bus.emit(HITSTUN_IMPULSE_EVENT, {
      source: 'collision', victimId: bruiser.id, attackerId: 1, attackerMass: 33, victimMass: 70,
      deltaV: 78, dirX: 1, dirZ: 0, hitSide: 1, leverArm: 0.65, tick: h.state.tick,
    });
    h.step(14); // Past spin-up ramp into 'over'
    const earlyStatus = readTumbleStatus(h.state, bruiser);
    assert.equal(earlyStatus.data.phase, 'over');
    const earlyPitchVel = Math.abs(earlyStatus.data.pitchVel);
    const earlyAngle = Math.abs(earlyStatus.data.pitchAngle);

    h.step(30); // Half a second later: angular momentum carried & naturally slowing
    const midStatus = readTumbleStatus(h.state, bruiser);
    assert.ok(Math.abs(midStatus.data.pitchVel) < earlyPitchVel,
      `angular momentum decays naturally (${earlyPitchVel.toFixed(2)} -> ${Math.abs(midStatus.data.pitchVel).toFixed(2)})`);
    assert.ok(Math.abs(midStatus.data.pitchAngle) > earlyAngle + 1.0,
      'end-over-end angle integrates forward monotonically around the lateral axis');

    // Tumbling Bruiser strikes the stationary Wasp pin off-center (aId=2, bId=3, normal a->b = +x).
    const consequences = [];
    h.bus.on('combat:collisionConsequence', (p) => consequences.push(p));
    h.bus.emit('physics:impact', {
      consequenceKernelVersion: 1,
      aId: bruiser.id,
      bId: waspPin.id,
      impulse: 16 * 15,
      dp: 16 * 15,
      tick: h.state.tick,
      pos: { x: 20, z: 14 }, // glancing contact on Wasp's flank
      normal: { x: 1, z: 0 },
      preSolveClosingSpeed: 95,
    });
    h.step(2);

    const pinConsequence = consequences.find((c) => c.targetId === waspPin.id);
    assert.ok(pinConsequence, 'bowling-ball strike resolves consequence on the pin');
    assert.equal(pinConsequence.projectileKnock, true, 'tumbling Bruiser hits with full projectile-hull transfer');
    assert.ok(pinConsequence.impactDamage > 20, `pin takes real kinetic collision damage (${pinConsequence.impactDamage})`);
    const pinTumble = readTumbleStatus(h.state, waspPin);
    assert.ok(pinTumble, 'pin Wasp starts tumbling itself from the bowling-ball strike');
    assert.ok(pinTumble.data.dirX > 0.9, 'pin knock direction matches the physical throw vector');
    assert.ok(Number.isFinite(pinTumble.data.leverArm) && Math.abs(pinTumble.data.leverArm) > 0.4,
      `glancing pin impact passes real lever arm (${pinTumble.data.leverArm})`);
  } finally {
    h.destroy();
  }
});

test('Phase 3 (Out): recovery scales with spin & mass (heavies slower), damps in 2-3 opposing RCS pulses, overshoots and settles, then AI resumes', () => {
  // Recovery duration ladder across ship classes & spin levels.
  const wasp = makeShip(2, { mass: 16, driveId: 'drive_reaction_s' });
  const corsair = makeShip(3, { mass: 32, driveId: 'drive_gravimetric_s' });
  const bruiser = makeShip(4, { mass: 70, driveId: 'drive_gravimetric_m' });
  const atlas = makeShip(5, { mass: 200, driveId: 'drive_reaction_l' });

  const waspLow = resolveTumbleRecoveryDurationS(wasp, 1.0);
  const waspHigh = resolveTumbleRecoveryDurationS(wasp, 4.5);
  const corsairHigh = resolveTumbleRecoveryDurationS(corsair, 4.5);
  const bruiserHigh = resolveTumbleRecoveryDurationS(bruiser, 4.5);
  const atlasHigh = resolveTumbleRecoveryDurationS(atlas, 4.5);

  assert.ok(waspHigh > waspLow, `higher spin takes longer to recover (${waspLow}s vs ${waspHigh}s)`);
  assert.ok(corsairHigh > waspHigh, `Corsair recovers slower than Wasp (${corsairHigh}s vs ${waspHigh}s)`);
  assert.ok(bruiserHigh > corsairHigh, `Bruiser recovers slower than Corsair (${bruiserHigh}s vs ${corsairHigh}s)`);
  assert.ok(atlasHigh > bruiserHigh, `Atlas recovers slowest (${atlasHigh}s vs ${bruiserHigh}s)`);

  // Verify overshoot settle curve shape: 0 -> crosses 1 -> overshoots (~1.11) -> settles to exact 1.0.
  assert.equal(overshootSettleCurve(0), 0);
  assert.ok(overshootSettleCurve(0.60) > 1.08 && overshootSettleCurve(0.60) < 1.18,
    `nose/pitch snap overshoots gently (~1.11, got ${overshootSettleCurve(0.60)})`);
  assert.equal(overshootSettleCurve(1), 1);

  // Verify 3 distinct burn-coast pulses for high spin.
  let pulseWindows = 0;
  let inBurn = false;
  for (let i = 0; i <= 100; i++) {
    const p = resolveRecoveryPulseState((i / 100) * 0.68, 3);
    if (p.pulseIntensity > 0.25 && !inBurn) {
      inBurn = true;
      pulseWindows++;
    } else if (p.pulseIntensity <= 0.05) {
      inBurn = false;
    }
  }
  assert.equal(pulseWindows, 3, 'high-spin recovery fires 3 distinct opposing RCS pulses with gaps');

  // Drive full in -> over -> out -> recovered lifecycle through sim + presentation + VFX!
  (() => {
    const ship = makeShip(2, { mass: 16, radius: 12, driveId: 'drive_reaction_s', vel: { x: 90, z: 0 } });
    const h = createSimHarness([ship]);
    const vfxSystem = Object.create(vfx);
    h.state.render = { scene: new THREE.Scene() };
    vfxSystem.init({ state: h.state, bus: h.bus, helpers: {} });
    const micro = createShipMicroMotionTracker();
    micro.bindEvents(h.bus);

    let rcsFlashesDuringRecovery = 0;
    let recoveredCount = 0;
    h.bus.on('massline:recovered', () => { recoveredCount++; });
    const origSprite = vfxSystem._spawnSprite;
    vfxSystem._spawnSprite = function (...args) {
      if (isRecovering(h.state, ship)) rcsFlashesDuringRecovery++;
      return origSprite.apply(this, args);
    };

    try {
      h.bus.emit(HITSTUN_IMPULSE_EVENT, {
        source: 'collision', victimId: ship.id, attackerId: 1, attackerMass: 18, victimMass: 16,
        deltaV: 42, dirX: -1, dirZ: 0.2, hitSide: 1, leverArm: 0.85, tick: h.state.tick,
      });
      // Advance through 'in' + 'over' into 'out' recovery.
      let sawIn = false;
      let sawOver = false;
      let sawRecoverPulse = false;
      let sawRecoverGap = false;
      let sawOvershootTrim = false;
      let maxAbsPitch = 0;

      for (let t = 0; t < 260; t++) {
        ship.data.intent = { fire: true, moveX: 1, moveZ: 0, boost: false, brake: false };
        h.step(1);
        updateShipPitchPresentation(h.state, DT, h.state.simTime);
        vfxSystem._updateTumbleBodyLanguageVfx(DT);
        const pres = ship.presentation && ship.presentation.tumble;
        if (pres && pres.mode === 'tumbling') {
          if (pres.tumblePhase === 'in') sawIn = true;
          if (pres.tumblePhase === 'over') sawOver = true;
          maxAbsPitch = Math.max(maxAbsPitch, Math.abs(ship.pitch));
          assert.equal(pres.spinRibbon, 0, 'no cartoon spin lines in any frame');
          assert.equal(pres.hullBlur, 0, 'no cartoon blur in any frame');
        }
        if (pres && pres.recovering) {
          if (pres.pulseIntensity > 0.4) sawRecoverPulse = true;
          if (pres.settlePhase === 0 && pres.pulseIntensity === 0) sawRecoverGap = true;
          if (Math.abs(pres.recoverYawTrim) > 0.02) sawOvershootTrim = true;
        }
        if (recoveredCount > 0) break;
      }

      assert.equal(sawIn, true, 'observed phase 1 ("in") spin-up');
      assert.equal(sawOver, true, 'observed phase 2 ("over") ballistic tumble');
      assert.ok(maxAbsPitch > Math.PI, `completed an inverted end-over-end pose (${maxAbsPitch.toFixed(2)} rad)`);
      assert.equal(sawRecoverPulse, true, 'observed opposing RCS burn pulses in phase 3 ("out")');
      assert.equal(sawRecoverGap, true, 'observed distinct coast gaps between RCS pulses');
      assert.equal(sawOvershootTrim, true, 'observed nose snap-back overshoot and settle');
      assert.ok(rcsFlashesDuringRecovery >= 4, `opposing cold-gas RCS bursts rendered (${rcsFlashesDuringRecovery})`);
      assert.equal(recoveredCount, 1, 'recovery completed and emitted massline:recovered');

      // AI resumes full authority on next tick.
      ship.data.intent = { fire: true, moveX: 1, moveZ: 0, boost: false, brake: false };
      h.step(1);
      assert.equal(ship.data.intent.fire, true, 'AI guns resume after recovery');
      assert.equal(ship.data.intent.moveX, 1, 'AI thrust resumes at full authority after recovery');
    } finally {
      micro.unbindEvents();
      vfxSystem.destroy?.();
      h.destroy();
    }
  })();
});

test('Determinism: repeated runs from identical inputs produce bit-identical tumble and recovery trajectories', () => {
  function runTrace() {
    return (() => {
      const ship = makeShip(2, { mass: 70, radius: 20, combatSpeed: 112, driveId: 'drive_gravimetric_m' });
      const h = createSimHarness([ship]);
      const trace = [];
      try {
        h.bus.emit(HITSTUN_IMPULSE_EVENT, {
          source: 'collision', victimId: 2, attackerId: 1, attackerMass: 33, victimMass: 70,
          deltaV: 82, dirX: -0.8, dirZ: 0.6, hitSide: -1, leverArm: -0.7, tick: h.state.tick,
        });
        for (let i = 0; i < 200; i++) {
          h.step(1);
          updateShipPitchPresentation(h.state, DT, h.state.simTime);
          if (i % 10 === 0) {
            trace.push([
              ship.pitch,
              ship.bank,
              ship.rot,
              ship.angVel,
              ship.presentation?.tumble?.tumblePhase,
              ship.presentation?.tumble?.pulseIntensity,
              ship.presentation?.tumble?.recoverYawTrim,
            ]);
          }
        }
      } finally {
        h.destroy();
      }
      return trace;
    })();
  }

  const runA = runTrace();
  const runB = runTrace();
  assert.deepEqual(runA, runB, 'sim-owned tumble kinematics and presentation pose are strictly deterministic');
});

test('Worker-lane parity: sim owns entity.pitch/bank and hot state.combat.tumble mirror survives stale combat.entities', () => {
  const ship = makeShip(7, { mass: 70, radius: 20, combatSpeed: 112, driveId: 'drive_gravimetric_m' });
  const h = createSimHarness([ship]);
  try {
    h.bus.emit(HITSTUN_IMPULSE_EVENT, {
      source: 'collision', victimId: 7, attackerId: 1, attackerMass: 33, victimMass: 70,
      deltaV: 90, dirX: -0.9, dirZ: 0.43, hitSide: 1, leverArm: 0.6, tick: h.state.tick,
    });

    // Step into active tumble WITHOUT calling updateShipPitchPresentation — sim itself writes pitch/bank & mirror.
    h.step(20);
    assert.ok(Math.abs(ship.pitch) > 0.35, `sim writes authoritative entity.pitch directly (${ship.pitch.toFixed(3)})`);
    assert.ok(h.state.combat.tumble && h.state.combat.tumble['7']?.mode === 'tumbling', 'hot mirror publishes active tumble');

    // Simulate worker-lane main mirror where cold combat.entities hasn't arrived yet and entity.data has no tumbleRecover.
    const mainFacadeState = {
      simTime: h.state.simTime,
      tick: h.state.tick,
      playerId: h.state.playerId,
      combat: { entities: {}, tumble: { 7: { ...h.state.combat.tumble['7'] } } },
    };
    const mainFacadeEntity = { id: 7, rot: ship.rot, angVel: ship.angVel, vel: ship.vel, data: {} };
    const loss = readControlLossPresentation(mainFacadeState, mainFacadeEntity);
    assert.equal(loss.mode, 'tumbling', 'main thread reads active tumble from hot combat.tumble mirror');
    assert.ok(Math.abs(loss.pitchAngle - ship.pitch) < 1e-6, 'hot mirror carries exact sim pitchAngle');

    // Advance until recovery begins and verify hot mirror transitions to recover mode.
    let sawRecover = false;
    for (let i = 0; i < 240; i++) {
      h.step(1);
      if (h.state.combat.tumble?.['7']?.mode === 'recover') {
        sawRecover = true;
        break;
      }
    }
    assert.equal(sawRecover, true, 'hot mirror transitions to recover mode');
    const recFacadeState = {
      simTime: h.state.simTime,
      tick: h.state.tick,
      playerId: h.state.playerId,
      combat: {
        // Stale cold status_tumbling still present in combat.entities while hot mirror moved to recover:
        entities: { 7: { statuses: { status_tumbling: { id: 'status_tumbling', data: { startedAt: 0, until: h.state.simTime + 2 } } } } },
        tumble: { 7: { ...h.state.combat.tumble['7'] } },
      },
    };
    const lossDuringRec = readControlLossPresentation(recFacadeState, mainFacadeEntity);
    assert.equal(lossDuringRec.mode, 'idle', 'hot recover mirror overrides stale cold status_tumbling');
    const rec = readTumbleRecoveryPresentation(recFacadeState, mainFacadeEntity, h.state.simTime);
    assert.ok(rec && rec.mode === 'recover' && rec.pulseCount >= 2, 'main thread reads recovery pulses without entity.data.tumbleRecover');

    // Advance until recovery completes: hot mirror clears and entity.pitch/bank normalize to 0.
    for (let i = 0; i < 240; i++) {
      h.step(1);
      if (!h.state.combat.tumble?.['7']) break;
    }
    assert.equal(h.state.combat.tumble?.['7'], undefined, 'hot mirror entry cleared once recovered');
    assert.ok(Math.abs(ship.pitch) < 1e-3, `entity.pitch settles cleanly to 0 (${ship.pitch})`);
    assert.ok(Math.abs(ship.bank) < 1e-3, `entity.bank settles cleanly to 0 (${ship.bank})`);
  } finally {
    h.destroy();
  }
});

test('a counterhit during stabilization spends residual spin first and cannot reset the chain window', () => {
  const victim = makeShip(2);
  const h = createSimHarness([victim, makeShip(3)]);
  const hits = [];
  h.bus.on('combat:tumbled', hit => hits.push(hit));
  const shove = (attackerId, hitSide, deltaV) => publishHitstunImpulse(h.bus, {
    source: 'weapon', victimId: 2, attackerId, attackerMass: 33,
    victimMass: victim.mass, deltaV, dirX: 1, dirZ: 0, hitSide,
  });
  try {
    const start = h.state.simTime;
    shove(1, 1, 45);
    for (let i = 0; i < 300 && !isRecovering(h.state, victim); i++) h.step();
    assert.ok(isRecovering(h.state, victim));
    const before = victim.angVel;
    assert.ok(before > 0);
    shove(3, -1, 100);
    assert.deepEqual(hits.map(hit => hit.attackerId), [1, 3]);
    assert.equal(isRecovering(h.state, victim), false);
    const inertia = ensurePhysicsBodySpec(victim).inertiaY;
    const delta = pendingYawImpulse(victim) / inertia;
    assert.ok(delta >= -6 && before + delta < 0, `opposing shove reverses yaw without a free brake (${before} + ${delta})`);
    assert.ok(Math.abs(hits[1].spin - Math.abs(before + delta)) < 1e-6);
    assert.equal(hits[1].startedAt, start);
    while (h.state.simTime < start + 5) {
      h.step(5);
      shove(3, -1, 100);
      assert.ok(hits.at(-1).until <= start + 5);
    }
    h.step(120);
    assert.ok(!readTumbleStatus(h.state, victim) && !isRecovering(h.state, victim));
  } finally { h.destroy(); }
});
