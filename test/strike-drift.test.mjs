// fh2-strike-drift: a hard throw coasts past the throwing ship.
//
// A rope launch earns the same ballistic interval a shove-class hit earns (one visible
// screen of uncontrolled coast at the launch speed, SHOVE_BEAT_LAW), but only the shove
// family got it: a moderate throw's base-law stun ended after ~95 WU, handing the helm
// (and the flight servo's brake) back before the hull had crossed the screen it was
// thrown across. The launch beat keeps the hull uncontrolled through that coast — and
// when steering disruption ends, velocity is NOT cancelled with it: the tumble/recovery
// controls carry zero force and no speed cap, the controller never writes velocity, and
// the fighter eventually steers again.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COMBAT_FLAGS, MASSLINE2_FLAGS } from '../src/data/featureFlags.js';
import { resolveHitstunLaw, SHOVE_BEAT_LAW } from '../src/combat/impulseKernel.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { createBus } from '../src/core/eventBus.js';
import { resolveGovernedCombatSpeed } from '../src/core/flight/propulsionCatalog.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { isRecovering, readTumbleStatus } from '../src/combat/tumbleStatus.js';

const HULL = (id, team, x, mass = 16) => ({
  id, type: 'ship', alive: true, team, factionId: `faction_test_${team}`,
  pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 12, mass,
  hull: 30, hullMax: 30, armorHp: 0, armorMax: 0, armorFlat: 0, shield: 0, shieldMax: 0,
  cap: 100, capMax: 100, capRegen: 5, lastDamageT: -1e9, flags: {},
  data: { derived: { damageReductionMult: 1 }, combatProfileId: 'combat_profile_standard_ship', intent: { fire: false, moveX: 0, moveZ: 0 } },
});

function harness() {
  const player = { ...HULL(1, 0, -600, 18), isPlayer: true, hull: 500, hullMax: 500 };
  const thrown = HULL(2, 1, -400);
  const bus = createBus();
  const helpers = { combatPhysics: { applyImpulse: () => true } };
  const state = {
    tick: 100, simTime: 100 / 60, mode: 'flight', playerId: 1,
    entities: new Map([[player.id, player], [thrown.id, thrown]]),
    entityList: [player, thrown],
    combat: { beams: [], threatTables: new Map() },
    meta: { seed: 47 },
  };
  const kernel = createCombatKernel({ state, bus, helpers, registry: { get: () => null } });
  const registry = { get: (name) => (name === 'combat' ? { kernel } : null) };
  const tumble = Object.create(tumbleStates);
  tumble.init({ state, bus, helpers, registry });
  return { player, thrown, bus, state, kernel, tumble };
}

function withFlags(fn) {
  const previousCombat = { weaponImpulseConsequences: COMBAT_FLAGS.weaponImpulseConsequences, tumbleFling: COMBAT_FLAGS.tumbleFling };
  const previousMassline = { enabled: MASSLINE2_FLAGS.enabled, tumble: MASSLINE2_FLAGS.tumble };
  Object.assign(COMBAT_FLAGS, { weaponImpulseConsequences: true, tumbleFling: true });
  Object.assign(MASSLINE2_FLAGS, { enabled: true, tumble: true });
  try { return fn(); } finally {
    Object.assign(COMBAT_FLAGS, previousCombat);
    Object.assign(MASSLINE2_FLAGS, previousMassline);
  }
}

function step(h, dt = 1 / 60) {
  h.state.tick += 1;
  h.state.simTime += dt;
  h.kernel.prePhysics(dt);
  h.tumble.update(dt, h.state);
}

/** What masslineThrow emits the moment the pilot's release cuts the line. */
function throwHull(h, payloadSpeed) {
  h.bus.emit('massline:throw', {
    releaseId: `massline:throw:${h.state.tick}:${h.thrown.id}`, payloadId: h.thrown.id,
    aimTargetId: null, aimSynthetic: false, payloadSpeed, mode: 'snap',
    tick: h.state.tick, time: h.state.simTime, exitAngle: 0,
  });
}

test('a live projectile bends the launched ship without buying fresh helm loss', async () => {
  const { createSg02DynamicBodyOwner, createSg02CombatPhysicsPort } = await import('../src/core/sg02DynamicBodyOwner.js');
  const { applyProjectilePhysicalContact, buildWeaponDamagePacket } = await import('../src/systems/weapons.js');
  const { WEAPONS } = await import('../src/data/weapons.js');
  for (const id of ['wpn_autocannon_s', 'wpn_concussion_cannon_m']) {
    const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
    try {
      withFlags(() => {
        const h = harness();
        const { state, thrown, bus, player } = h;
        thrown.vel.x = 70;
        thrown.vel.z = -2;
        thrown.collides = true;
        thrown.physicsBody = { dynamic: true, mass: 16, radius: 12, material: 'ship', shape: 'ball' };
        throwHull(h, 70);
        step(h);
        const until = readTumbleStatus(state, thrown).data.until;
        while (state.simTime < until - 0.1) step(h);
        owner.syncFromEntities([thrown]);
        const def = WEAPONS.find(w => w.id === id);
        const packet = buildWeaponDamagePacket({ defId: id }, def, def.dmg, def.damageType, thrown.pos);
        packet.hit.approach = { x: 0, z: 1 };
        state.entities.set(3, { id: 3, type: 'projectile', ownerId: player.id, team: 0, alive: true,
          data: { weaponId: id, damagePacket: packet }, vel: { x: 0, z: def.projSpeed } });
        applyProjectilePhysicalContact({ state, bus, helpers: { combatPhysics: createSg02CombatPhysicsPort(owner) } },
          { projectileId: 3, ownerId: player.id, targetId: thrown.id, pos: thrown.pos, damagePacket: packet });
        step(h);
        owner.step(1 / 60, state.tick);
        assert.ok(Math.abs(thrown.vel.x - 70) < 0.1, 'the throw survives');
        assert.ok(Math.abs(thrown.vel.z - (-2 + def.impulsePerHit / 16)) < 0.1,
          id + ' adds exactly its own sideways kick, got ' + thrown.vel.z);
        assert.equal(readTumbleStatus(state, thrown).data.until, until);
      });
    } finally { owner.dispose(); }
  }
});

test('law: a launch keeps helm loss through the earned ballistic interval (one screen at launch speed)', () => {
  const input = { deltaV: 70, victimCruise: 210, attackerMass: 18, victimMass: 16 };
  const base = resolveHitstunLaw(input);
  const launch = resolveHitstunLaw({ ...input, launch: true });
  const beatS = Math.ceil((SHOVE_BEAT_LAW.screenWu / 70) * 60 - 1e-12) / 60;
  assert.ok(launch.durationS > base.durationS,
    `the launch beat must extend past the base law for a moderate throw (${launch.durationS} vs ${base.durationS})`);
  assert.equal(launch.durationS, beatS, 'the disruption lasts exactly the earned one-screen coast');
  assert.equal(launch.shoveBeatS, beatS, 'and the beat is what set it');
  assert.ok(Math.abs(70 * launch.durationS - SHOVE_BEAT_LAW.screenWu) < 1e-6,
    'the hull crosses the earned screen still uncontrolled');
  // A hard enough launch is already past the beat on the base law: the beat never shortens
  // a stun, and never starts one the base law refused.
  const hard = resolveHitstunLaw({ deltaV: 400, victimCruise: 210, attackerMass: 18, victimMass: 16, launch: true });
  assert.ok(hard.durationS >= SHOVE_BEAT_LAW.screenWu / 400, 'a hard throw keeps at least its earned interval');
  const graze = resolveHitstunLaw({ deltaV: 10, victimCruise: 210, attackerMass: 18, victimMass: 16, launch: true });
  assert.equal(graze.durationS, 0, 'the beat never starts a stun on its own');
});

test('producer: a rope throw stays uncontrolled through the beat, velocity is never cancelled, then it steers', () => {
  withFlags(() => {
    const h = harness();
    const cruise = resolveGovernedCombatSpeed(h.thrown, h.state, 0);
    assert.ok(cruise > 0, 'fixture sanity: the hull resolves a cruise speed');
    const law = resolveHitstunLaw({ deltaV: 70, victimCruise: cruise, attackerMass: 18, victimMass: 16, launch: true });
    const baseOnly = resolveHitstunLaw({ deltaV: 70, victimCruise: cruise, attackerMass: 18, victimMass: 16 });
    assert.ok(law.durationS > baseOnly.durationS, 'fixture sanity: at this cruise the beat must beat the base law');

    // The hull leaves the line at 70 WU/s along +x.
    h.thrown.vel = { x: 70, z: 0 };
    const recovered = [];
    h.bus.on('massline:recovered', (p) => recovered.push(p));
    throwHull(h, 70);

    const status = readTumbleStatus(h.state, h.thrown);
    assert.ok(status, 'the throw takes the helm');
    const disruptionS = status.data.until - status.data.startedAt;
    assert.ok(Math.abs(disruptionS - law.durationS) < 1e-6,
      `active disruption is the earned interval (${disruptionS} vs law ${law.durationS})`);
    assert.ok(status.data.shoveBeatS > 0, 'the beat is recorded on the tumble');

    // Fly the whole loose interval (tumble + recovery) through the live controller.
    let controlsSeen = 0;
    for (let i = 0; i < 900 && recovered.length === 0; i++) {
      step(h);
      // No automatic stop at timeout: every command the controller writes while the hull
      // is loose carries no force and no speed cap, so momentum survives the transition.
      const cmd = consumePhysicsCommand(h.thrown);
      if (cmd && cmd.control) {
        controlsSeen++;
        assert.equal(cmd.control.mode, 'tumbling', 'the loose hull keeps the ballistic command mode');
        assert.equal(cmd.control.force.x, 0, 'no linear force while loose');
        assert.equal(cmd.control.force.z, 0, 'no linear force while loose');
        assert.equal(cmd.control.maxSpeed, Infinity, 'no speed cap while loose');
      }
      assert.deepEqual({ x: h.thrown.vel.x, z: h.thrown.vel.z }, { x: 70, z: 0 },
        'the controller never writes velocity: the drift is the launch velocity throughout');
    }
    assert.ok(controlsSeen > 60, `the loose interval was actually commanded (${controlsSeen} ticks)`);
    assert.equal(recovered.length, 1, 'the fighter eventually steers again');
    assert.equal(recovered[0].victimId, h.thrown.id);
    assert.equal(readTumbleStatus(h.state, h.thrown), null, 'tumble status is gone once steering returns');
    assert.equal(isRecovering(h.state, h.thrown), false, 'recovery window has closed');
    assert.equal(h.thrown.data.recoveringUntil, undefined, 'no stale recovery marker remains');
    assert.deepEqual({ x: h.thrown.vel.x, z: h.thrown.vel.z }, { x: 70, z: 0 },
      'velocity survives the end of steering disruption: no automatic stop at timeout');
  });
});

test('the player is never launch-tumbled and quiet traffic is never commanded', () => {
  withFlags(() => {
    const h = harness();
    h.player.vel = { x: 70, z: 0 };
    h.bus.emit('massline:throw', {
      releaseId: 'massline:throw:player', payloadId: h.player.id,
      aimTargetId: null, aimSynthetic: false, payloadSpeed: 70, mode: 'snap',
      tick: h.state.tick, time: h.state.simTime, exitAngle: 0,
    });
    assert.equal(readTumbleStatus(h.state, h.player), null, 'no new control lock on the player');
    for (let i = 0; i < 30; i++) {
      step(h);
      assert.equal(consumePhysicsCommand(h.thrown), null, 'quiet traffic gets no physics command');
      assert.equal(readTumbleStatus(h.state, h.thrown), null, 'quiet traffic never tumbles');
    }
    assert.deepEqual({ x: h.player.vel.x, z: h.player.vel.z }, { x: 70, z: 0 }, 'player velocity untouched');
  });
});
