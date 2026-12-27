// SFQ-B013 — a gravity-well fling, a concussion shove, an aft-dropped charge, and a hard
// bounce are earned speed. Neutral assist eases off, a paid Shift drives forward, and
// explicit braking remains authoritative. Seed 4242. Fixed step 1/60, measured at 1 s.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { mulberry32 } from '../src/core/rng.js';
import { PROPULSION_PROFILES } from '../src/core/flight/propulsionCatalog.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { COLLISION_CONSEQUENCE_LIMITS, recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { flightV3 } from '../src/systems/flightV3.js';

const DT = 1 / 60;
const TICKS = 60;
const SEED = 4242;
// Reaction-S assist fades over the first 15 wu/s above cruise. At 220 it
// still settles an ordinary coast. At 270 it has let go of every launch.
const LAUNCH_SPEED = PROPULSION_PROFILES.drive_reaction_s.combatSpeed + 10;
const FREE_COAST_SPEED = 270;
const PLAYER_ID = 1;

const bus = createBus();
const state = {
  seed: SEED,
  rng: mulberry32(SEED),
  mode: 'flight',
  tick: 0,
  simTime: 0,
  playerId: PLAYER_ID,
  player: {},
  entities: new Map(),
  entityList: [],
  input: { moveX: 0, moveZ: 0, boost: false, brake: false, turnIntent: 0 },
  settings: {
    controls: { flightMode: 'assisted' },
    gameplay: { physicsBackend: 'rapier-dynamic' },
  },
};

flightV3.init({ state, bus });

function makePlayer(speed) {
  return {
    id: PLAYER_ID,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: speed, z: 0 },
    rot: 0,
    angVel: 0,
    mass: 18,
    radius: 8,
    flags: {},
    data: {},
    physicsBody: { mass: 18 },
    propulsion: PROPULSION_PROFILES.drive_reaction_s,
    boost: {
      energy: 800,
      max: 800,
      drainRate: 40,
      regenRate: 0,
      dashImpulse: 0,
      dashCost: 0,
      dashCd: 3,
      dashCdT: 0,
    },
  };
}

function speedOf(player) {
  return Math.hypot(player.vel.x, player.vel.z);
}

// Integrate one second of the actual flight owner's control force. A zero
// dash impulse isolates sustained thrust from the keydown impulse.
function flyOneSecond(signal, { speed = LAUNCH_SPEED, boost = false, brake = false } = {}) {
  state.tick += 10 * TICKS;
  state.simTime = state.tick * DT;
  state.input.boost = boost;
  state.input.brake = brake;
  const player = makePlayer(speed);
  state.entities.set(PLAYER_ID, player);
  state.entityList[0] = player;
  if (signal) signal(player);
  for (let i = 0; i < TICKS; i += 1) {
    flightV3.update(DT, state);
    const command = consumePhysicsCommand(player);
    const force = command && command.control && command.control.force;
    assert.ok(force, 'flight must command the hull');
    const mass = player.physicsBody.mass;
    player.vel.x += (force.x / mass) * DT;
    player.vel.z += (force.z / mass) * DT;
    if (boost) {
      const limit = command.control.maxSpeed;
      assert.ok(Number.isFinite(limit) && speedOf(player) <= limit + 1e-6,
        `boost must stay within the commanded speed limit on tick ${i}`);
    }
    player.pos.x += player.vel.x * DT;
    player.pos.z += player.vel.z * DT;
    state.simTime += DT;
    state.tick += 1;
  }
  if (boost) {
    assert.ok(Math.abs(player.boost.energy - (player.boost.max - player.boost.drainRate)) < 1e-6,
      'one second of sustained thrust must spend one second of charge');
    assert.ok(player.vel.x > speed && Math.abs(player.vel.z) < 1e-6, 'Shift alone drives along the nose');
  }
  return speedOf(player);
}

const fling = targetId => () => bus.emit('well:fling', {
  schemaVersion: 1,
  actorId: 4,
  wellId: 'field_well_1',
  sourceId: 'field_well_1',
  targetId,
  victimId: targetId,
  primed: true,
  tick: state.tick,
});

const impulse = (tag, weaponId, magnitude, actorId) => player => recordImpulseProvenance(player, {
  tag, actorId, weaponId, appliedTick: state.tick, magnitude,
});

const charge = hitId => () => bus.emit('charge:detonated', {
  pos: { x: -12, z: 0 },
  hits: [hitId],
  radius: 40,
  shoves: [],
  ownerId: PLAYER_ID,
  trigger: 'manual',
  hostId: null,
});

const impact = preSolveClosingSpeed => () => bus.emit('physics:impact', {
  playerInvolved: true,
  preSolveClosingSpeed,
  aId: PLAYER_ID,
  bId: 3,
  tick: state.tick,
});

const launches = [
  ['a gravity-well fling', fling(PLAYER_ID), fling(44)],
  ['a concussion shove', impulse('concussion_slug', 'wpn_concussion_cannon_m', 920, 9),
    impulse('starter_pulse_plink', 'wpn_pulse_s', 84, 9)],
  ['an aft-dropped charge', charge(PLAYER_ID), charge(99)],
  ['a gravity well pull', impulse('field_well', 'field_well_1', 400, 4)],
  ['a hard bounce', impact(COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV + 14),
    impact(COLLISION_CONSEQUENCE_LIMITS.damageDeltaV + 1)],
];

test('ordinary coast settles just above cruise and stays free beyond the assist transition', () => {
  assert.ok(flyOneSecond() < LAUNCH_SPEED - 12);
  assert.ok(Math.abs(flyOneSecond(null, { speed: FREE_COAST_SPEED }) - FREE_COAST_SPEED) < 0.05);
});

for (const [name, launch, control] of launches) {
  test(`${name} retains momentum under neutral assist without granting free speed`, () => {
    const ordinary = flyOneSecond();
    const quiet = control ? flyOneSecond(control) : ordinary;
    assert.ok(Math.abs(quiet - ordinary) < 0.05,
      `an unrelated hit or lesser event must leave coast alone (${quiet} vs ${ordinary})`);
    const kept = flyOneSecond(launch);
    assert.ok(kept > quiet + 10 && kept < LAUNCH_SPEED,
      `earned speed should decay more slowly (start ${LAUNCH_SPEED}, kept ${kept}, ordinary ${quiet})`);
  });
}

test('Shift alone adds paid thrust to both ordinary and earned overspeed', () => {
  const speed = FREE_COAST_SPEED;
  const ordinary = flyOneSecond(null, { speed, boost: true });
  assert.ok(ordinary > speed + 100, `Shift must accelerate a moving ship (${speed} to ${ordinary})`);
  for (const [name, launch] of launches) {
    const coast = flyOneSecond(launch, { speed });
    assert.ok(Math.abs(coast - speed) < 0.05, `${name} must coast freely above assist`);
    const powered = flyOneSecond(launch, { speed, boost: true });
    assert.ok(powered > coast + 100 && powered >= ordinary - 0.05,
      `${name} must still take thrust (coast ${coast}, powered ${powered}, ordinary boost ${ordinary})`);
  }
});

test('an explicit brake can spend earned speed as quickly as ordinary overspeed', () => {
  const input = { speed: FREE_COAST_SPEED, brake: true };
  const ordinary = flyOneSecond(null, input);
  assert.ok(ordinary < input.speed / 2);
  for (const [name, launch] of launches) {
    const braked = flyOneSecond(launch, input);
    assert.ok(Math.abs(braked - ordinary) < 0.05,
      `${name} must leave the brake in charge (braked ${braked}, ordinary ${ordinary})`);
  }
});
