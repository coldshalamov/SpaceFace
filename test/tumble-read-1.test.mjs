import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveTumbleBodyLanguage } from '../src/render/masslinePresentation.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { readTumbleStatus } from '../src/combat/tumbleStatus.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { resolveHitstunLaw } from '../src/combat/impulseKernel.js';
import { WEAPONS } from '../src/data/weapons.js';

const TUMBLE_STATUS_ID = 'status_tumbling';

function tumbleInput(overrides = {}) {
  return {
    mode: 'tumbling',
    cause: 'weapon',
    angVel: 5.2,
    spin: 5.2,
    simTime: 1.2,
    elapsedS: 1.2,
    remainS: 1.6,
    motionReduce: false,
    phaseBias: 0,
    flightBank: 0,
    flightPitch: 0,
    rot: 0,
    dirX: 1,
    dirZ: 0,
    hitSide: 1,
    ...overrides,
  };
}

test('a tumble is a deterministic end-over-end flip around the horizontal axis of travel', () => {
  const forward = resolveTumbleBodyLanguage(tumbleInput());
  assert.ok(Math.abs(forward.pitch) > Math.PI,
    `a forward knock must pitch the hull through at least one inverted pose, got ${forward.pitch}`);
  assert.ok(Math.abs(forward.pitch) > Math.abs(forward.bank) * 4,
    'forward inertia reads as pitch-over-nose, not an even Euler wobble');
  assert.equal(forward.flipAxis, 'pitch');
  assert.ok(forward.visualSpinRate > 1, 'the flip carries angular speed from the hit');

  const same = resolveTumbleBodyLanguage(tumbleInput());
  assert.equal(forward.pitch, same.pitch, 'same sim-time state gives the same pose');
  assert.equal(forward.bank, same.bank, 'same sim-time state gives the same roll');

  const later = resolveTumbleBodyLanguage(tumbleInput({
    simTime: 2.4, elapsedS: 2.4, remainS: 0.4,
  }));
  assert.ok(later.visualSpinRate < forward.visualSpinRate,
    'the presented spin rate bleeds down as the tumble runs out');

  const stillFast = resolveTumbleBodyLanguage(tumbleInput({
    simTime: 2.4, elapsedS: 2.4, remainS: 0.4, startSpeed: 100, velX: 95, velZ: 0,
  }));
  const slowed = resolveTumbleBodyLanguage(tumbleInput({
    simTime: 2.4, elapsedS: 2.4, remainS: 0.4, startSpeed: 100, velX: 25, velZ: 0,
  }));
  assert.ok(slowed.visualSpinRate < stillFast.visualSpinRate,
    'the presented spin also bleeds with measured inertia speed, not time alone');

  const sideways = resolveTumbleBodyLanguage(tumbleInput({ dirX: 0, dirZ: 1 }));
  assert.equal(sideways.flipAxis, 'roll');
  assert.ok(Math.abs(sideways.bank) > Math.PI,
    'a sideways knock rolls the hull through inverted poses');
});

test('the ship pitch pose path reuses the tumble presentation record across frames', () => {
  const ship = {
    id: 7,
    alive: true,
    type: 'ship',
    flags: { docked: false },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 5,
    maxSpeed: 100,
    pitch: 0,
    bank: 0,
  };
  const state = {
    playerId: 1,
    simTime: 5,
    entityList: [ship],
    combat: {
      entities: {
        7: {
          statuses: {
            [TUMBLE_STATUS_ID]: {
              id: TUMBLE_STATUS_ID,
              data: {
                kind: 'weapon_tumble', cause: 'weapon', startedAt: 4, until: 8,
                spin: 5, dirX: 1, dirZ: 0, hitSide: 1,
              },
            },
          },
        },
      },
    },
  };
  updateShipPitchPresentation(state, 1 / 60, 5);
  const first = ship.presentation.tumble;
  assert.ok(first);
  state.simTime = 5 + 1 / 60;
  updateShipPitchPresentation(state, 1 / 60, state.simTime);
  assert.equal(ship.presentation.tumble, first,
    'the per-frame pose write must reuse the resident record, not allocate a fresh one');
});

test('heavy-autocannon burst thresholds separate Wasp, Bruiser, and boss mass classes', () => {
  const heavyAutocannon = WEAPONS.find((weapon) => weapon.id === 'wpn_autocannon_m');
  assert.equal(heavyAutocannon.impulsePerHit, 96, 'the heavy autocannon carries burst-tunable momentum');
  // Heavy Autocannon M now carries 96 momentum per landed slug. Four close slugs
  // are the committed burst: 24 WU/s of accumulated DeltaV on a 16-ton Wasp,
  // but only 5.5 WU/s on a 70-ton Bruiser and 0.2 WU/s on a 2000-ton boss.
  const wasp = resolveHitstunLaw({
    deltaV: 24, victimCruise: 105, attackerMass: 18, victimMass: 16, shove: true,
  });
  assert.ok(wasp.durationS >= 0.5, `the committed burst reliably takes a Wasp's helm (${wasp.durationS}s)`);
  assert.ok(wasp.entrySpin > 1, 'the Wasp carries enough entry spin to read as a flip');

  const bruiserBurst = resolveHitstunLaw({
    deltaV: (96 / 70) * 4, victimCruise: 112, attackerMass: 18, victimMass: 70, shove: true,
  });
  assert.equal(bruiserBurst.durationS, 0, 'the same ordinary burst is only knockback on a Bruiser');

  const bruiserCommitted = resolveHitstunLaw({
    deltaV: 42, victimCruise: 112, attackerMass: 18, victimMass: 70, shove: true,
  });
  assert.ok(bruiserCommitted.durationS > 0, 'a Bruiser still tumbles to a materially heavier committed hit');
  assert.ok(bruiserCommitted.durationS < wasp.durationS,
    'but it needs and gets less control loss than the Wasp-sized burst case');

  const bossBurst = resolveHitstunLaw({
    deltaV: (96 / 2000) * 4, victimCruise: 49, attackerMass: 18, victimMass: 2000, shove: true,
  });
  assert.equal(bossBurst.durationS, 0, 'ordinary autocannon fire never takes a boss helm');
});

test('recovery settles to the nearest level pose without unwinding completed turns', async () => {
  const { resolveTumbleRecoverPose } = await import('../src/render/masslinePresentation.js');
  const done = resolveTumbleRecoverPose({
    ageS: 0.35,
    windowS: 0.35,
    fromBank: 0,
    fromPitch: Math.PI * 2 * 1.94,
    flightBank: 0,
    flightPitch: 0,
  });
  assert.ok(Math.abs(done.pitch - Math.PI * 4) < 0.2,
    `a two-turn flip settles near the equivalent upright angle, got ${done.pitch}`);
  assert.ok(Math.abs(done.pitch) > Math.PI,
    'the numeric pose never snaps backward through the turns it already made');
});

function makeBurstFixture() {
  const victim = {
    id: 2,
    type: 'ship',
    alive: true,
    team: 1,
    pos: { x: 0, z: 0 },
    prevPos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    radius: 12,
    mass: 16,
    combatSpeed: 105,
    hull: 100,
    hullMax: 100,
    flags: {},
    data: { intent: { fire: false, moveX: 0, moveZ: 0 } },
  };
  const state = {
    mode: 'flight',
    tick: 30,
    simTime: 0.5,
    playerId: 1,
    entities: new Map([[2, victim]]),
    entityList: [victim],
    combat: { entities: { 2: { statuses: {}, pendingStatuses: [] } } },
  };
  const handlers = new Map();
  const bus = {
    on(event, fn) {
      const list = handlers.get(event) || [];
      list.push(fn);
      handlers.set(event, list);
      return () => {};
    },
    emit(event, payload) {
      for (const fn of handlers.get(event) || []) fn(payload);
    },
  };
  const kernel = {
    catalog: createCombatCatalog(),
    statuses: {
      schedule(target, runtime, def) {
        runtime.statuses = runtime.statuses || {};
        runtime.statuses[def.id] = { id: def.id, data: def.data };
        return { ok: true };
      },
      clear(target, runtime, id) {
        if (runtime && runtime.statuses) delete runtime.statuses[id];
        return true;
      },
    },
  };
  tumbleStates.init({
    state,
    bus,
    helpers: {},
    registry: { get(name) { return name === 'combat' ? { kernel } : null; } },
  });
  return { victim, state, bus };
}

test('a committed heavy-autocannon burst accumulates into a Wasp tumble while one slug only knocks back', () => {
  const { victim, state, bus } = makeBurstFixture();
  const hit = (tick) => {
    state.tick = tick;
    state.simTime = tick / 60;
    bus.emit('combat:hitstunImpulse', {
      source: 'gun',
      victimId: victim.id,
      attackerId: 1,
      attackerMass: 18,
      victimMass: 16,
      deltaV: 6,
      dirX: 1,
      dirZ: 0,
      hitSide: 1,
      provenance: { weaponId: 'wpn_autocannon_m', tag: 'heavy_autocannon_slug', appliedTick: tick },
      tick,
    });
  };
  const previousImpulse = COMBAT_FLAGS.weaponImpulseConsequences;
  COMBAT_FLAGS.weaponImpulseConsequences = true;
  try {
    hit(30);
    assert.equal(readTumbleStatus(state, victim), null, 'the first heavy slug is a knockback, not a stunt');
    hit(45);
    hit(60);
    hit(75);
    const status = readTumbleStatus(state, victim);
    assert.ok(status, 'four close heavy slugs are a committed burst and take the Wasp off its line');
    assert.equal(status.data.dirX, 1, 'the tumble status carries the inertia direction for presentation');
    assert.equal(status.data.hitSide, 1);
  } finally {
    COMBAT_FLAGS.weaponImpulseConsequences = previousImpulse;
    tumbleStates.destroy();
  }
});
