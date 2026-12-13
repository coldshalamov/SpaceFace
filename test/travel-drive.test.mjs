// Travel Burn — the travel-drive axis and governor shaping (atlas W1-A, ADR D5).
//
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveTravelCeiling,
  stepPropulsion,
  createPropulsionRuntime,
  TRAVEL_DRIVE_STATES,
} from '../src/core/flight/propulsionKernel.js';
import { PROPULSION_PROFILES } from '../src/core/flight/propulsionCatalog.js';
import { SWEEP, runCase, normalizeResult } from './travel-drive.sweep.mjs';

const DT = 1 / 60;
function body(overrides = {}) {
  return { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, mass: 20, inertia: 40, ...overrides };
}

function step(driveId, input, bodyOverrides = {}, runtimeOverrides = null) {
  const profile = PROPULSION_PROFILES[driveId];
  return stepPropulsion({
    dt: DT,
    body: body(bodyOverrides),
    input: { assistMode: 'assisted', ...input },
    profile,
    runtime: { ...createPropulsionRuntime(profile), ...(runtimeOverrides || {}) },
    environment: {},
  });
}

test('an absent travel drive coasts and steers exactly like an idle drive across hulls', () => {
  for (const sample of SWEEP) {
    const plain = normalizeResult(runCase(sample));
    const input = { ...sample.input, travelDrive: { state: 'off', cap: 0 } };
    assert.deepEqual(normalizeResult(runCase({ ...sample, input })), plain, sample.name);
  }
});

// --- 2. RC-4: boost must never brake -------------------------------------------------------

test('RC-4: boost above the cap coasts without commanding reverse thrust', () => {
  // combatSpeed 95 x boostSpeedMult 1.55 = 147.25 WU/s; 420 is well above it.
  const result = step('drive_reaction_m', { throttle: 1, boost: true }, { vel: { x: 420, z: 0 } });
  const forward = result.telemetry.manualLocal.forward;
  assert.ok(
    forward === 0,
    `held boost above the cap still commanded reverse thrust (forward = ${forward})`
  );
});

test('the UNBOOSTED overspeed also coasts — the governor bounds thrust, never spends earned speed', () => {
  // Below the cap the assisted regime is unchanged (test/flightV3.spec.mjs §12 still settles at
  // combatSpeed); above it, the ship keeps what it earned until the pilot brakes.
  const result = step('drive_reaction_m', { throttle: 1 }, { vel: { x: 420, z: 0 } });
  assert.equal(result.telemetry.manualLocal.forward, 0,
    'unboosted overspeed must coast, not converge on the cap with reverse authority');
  assert.equal(result.telemetry.governor.engaged, true, 'the governor is still the one holding thrust at zero');
});

// --- 3. The drive axis ----------------------------------------------------------------------

test('travel drive states are the four D5 states and nothing else', () => {
  assert.deepEqual([...TRAVEL_DRIVE_STATES], ['off', 'spooling', 'engaged', 'cooldown']);
});

test('Engaged ramps the cap monotonically toward the ceiling and never exceeds it', () => {
  const profile = PROPULSION_PROFILES.drive_torch_l;
  const ceiling = resolveTravelCeiling(profile);
  let drive = { state: 'engaged', cap: 0 };
  let previous = -Infinity;
  let runtime = createPropulsionRuntime(profile);

  // 30 simulated seconds: long enough to saturate the ramp for any sane rate.
  for (let i = 0; i < 1800; i += 1) {
    const result = stepPropulsion({
      dt: DT,
      // Hold the ship at a fixed speed: the cap ramp must be driven by the drive, not by the
      // ship happening to accelerate.
      body: body({ vel: { x: 300, z: 0 } }),
      input: { assistMode: 'assisted', throttle: 1, travelDrive: drive },
      profile,
      runtime,
      environment: {},
    });
    runtime = result.runtime;
    const cap = result.telemetry.travelCap;

    assert.ok(Number.isFinite(cap), `tick ${i}: travelCap must be published as a finite number`);
    assert.ok(cap >= previous - 1e-9, `tick ${i}: cap went backwards while Engaged (${previous} -> ${cap})`);
    assert.ok(cap <= ceiling + 1e-9, `tick ${i}: cap ${cap} exceeded the ceiling ${ceiling}`);
    assert.equal(result.telemetry.travelDrive, 'engaged', 'drive state must be published on the result');
    assert.equal(result.telemetry.travelCeiling, ceiling, 'resolved ceiling must be published on the result');

    previous = cap;
    drive = { ...drive, cap };
  }

  assert.ok(
    previous > ceiling * 0.9,
    `a sustained burn should approach the ceiling (reached ${previous} of ${ceiling})`
  );
  assert.ok(previous <= ceiling, 'the ceiling is a ceiling');
});

test('the ramp approaches the ceiling asymptotically rather than hitting a wall', () => {
  // D5: "approached asymptotically through the ramp so it never reads as a wall." Concretely, the
  // last stretch of the climb must be slower than the first — a linear ramp would fail this.
  const profile = PROPULSION_PROFILES.drive_torch_l;
  const ceiling = resolveTravelCeiling(profile);
  const advance = (startCap) => {
    const result = stepPropulsion({
      dt: DT,
      body: body({ vel: { x: 300, z: 0 } }),
      input: { assistMode: 'assisted', throttle: 1, travelDrive: { state: 'engaged', cap: startCap } },
      profile,
      runtime: createPropulsionRuntime(profile),
      environment: {},
    });
    return result.telemetry.travelCap - startCap;
  };
  const early = advance(ceiling * 0.2);
  const late = advance(ceiling * 0.97);
  assert.ok(early > 0 && late >= 0, 'the ramp must always move forward while engaged');
  assert.ok(late < early, `ramp did not taper (early ${early} vs late ${late})`);
});

// --- 4. Disengage keeps momentum -------------------------------------------------------------

test('disengaging sets physicsEarnedMomentum instead of snapping the velocity down', () => {
  // A ship that earned 700 WU/s under burn, the tick the pilot drops the latch.
  const result = step(
    'drive_torch_l',
    { throttle: 1, travelDrive: { state: 'cooldown', cap: 700 } },
    { vel: { x: 700, z: 0 } }
  );
  assert.equal(
    result.telemetry.governor.physicsEarned,
    true,
    'a disengaging burn must tag its overspeed as earned momentum'
  );

  // The confiscation check: without the tag the governor would command the full overspeed brake.
  const confiscated = step('drive_torch_l', { throttle: 1 }, { vel: { x: 700, z: 0 } });
  assert.ok(
    result.telemetry.governor.cap > confiscated.telemetry.governor.cap,
    'the disengage cap should decay from the earned speed, not snap to the ordinary governed cap'
  );
});

test('disengaging leaves travel speed intact while the thrust cap fades', () => {
  const profile = PROPULSION_PROFILES.drive_reaction_m;
  const mass = 20;
  let drive = { state: 'cooldown', cap: 700 };
  let vel = { x: 700, z: 0 };
  let runtime = createPropulsionRuntime(profile);
  const samples = [];
  for (let i = 0; i < 600; i += 1) {
    const result = stepPropulsion({
      dt: DT,
      body: body({ vel: { ...vel } }),
      input: { assistMode: 'assisted', throttle: 1, travelDrive: drive },
      profile,
      runtime,
      environment: {},
    });
    runtime = result.runtime;
    assert.ok(
      result.telemetry.manualLocal.forward >= 0,
      `tick ${i}: held throttle commanded reverse (forward = ${result.telemetry.manualLocal.forward})`
    );
    vel.x += (result.force.x / mass) * DT;
    vel.z += (result.force.z / mass) * DT;
    if (Number.isFinite(result.telemetry.travelCap)) {
      drive = { ...drive, cap: result.telemetry.travelCap };
    }
    if (i % 60 === 0) samples.push(Math.hypot(vel.x, vel.z));
  }
  const finalSpeed = Math.hypot(vel.x, vel.z);
  assert.ok(finalSpeed >= 700 * 0.99, `vacuum velocity should be retained (700 -> ${finalSpeed.toFixed(1)})`);
  for (let i = 1; i < samples.length; i += 1) {
    assert.ok(
      samples[i] >= samples[i - 1] * 0.995,
      `speed fell without a brake or environmental force at sample ${i}`
    );
  }
});

// --- 5. The ceiling is ship identity --------------------------------------------------------

test('a TORCH ship reaches a higher travel ceiling than a REACTION ship', () => {
  const torch = resolveTravelCeiling(PROPULSION_PROFILES.drive_torch_l);
  const reaction = resolveTravelCeiling(PROPULSION_PROFILES.drive_reaction_m);
  assert.ok(torch > reaction, `TORCH ${torch} should out-travel REACTION ${reaction}`);
  for (const id of ['drive_reaction_s', 'drive_reaction_m', 'drive_reaction_l']) {
    assert.ok(
      torch > resolveTravelCeiling(PROPULSION_PROFILES[id]),
      `TORCH should out-travel ${id}`
    );
  }
});

test('authored travelCeiling keeps cross-map travel unchanged after the nimble-regime combat rescale', () => {
  // Combat got tighter; travel is UNCHANGED. "If I swing well, slingshot well, fly well, I EARN
  // speed and I KEEP it. Thrusters have a cap; physics-earned speed does not get eaten by the brakes."
  const beforeRescale = {
    drive_reaction_s: 472.5,
    drive_reaction_m: 438.75,
    drive_reaction_l: 382.5,
    drive_gravimetric_s: 252,
    drive_gravimetric_m: 225,
    drive_pulse_plate_m: 715,
    drive_torch_l: 1120,
    // TUNE-3 — the sail's fixture entry is the ONE deliberate move: 190 was the pre-TUNE-REDS-1
    // number and it sat barely above the drive's own 165 combat cruise, which reads as "no travel
    // drive at all" on the one hull (the Ranger surveyor) built for long-range cruise. 300 is
    // authored (1.82x its own cruise, 1.43x the fastest fight speed in the catalogue) while every
    // other drive keeps its cross-map number untouched.
    drive_field_sail_m: 300,
  };
  for (const [id, ceiling] of Object.entries(beforeRescale)) {
    assert.equal(
      resolveTravelCeiling(PROPULSION_PROFILES[id]),
      ceiling,
      `${id}: travelCeiling must stay ${ceiling} so cross-map travel is unchanged`,
    );
  }
});

test('TUNE-3: the sail out-travels every drive\'s combat cruise, and the ladder above it is intact', () => {
  // The sail's "long-range cruise" identity in one assertion: its travel ceiling clears the FASTEST
  // fight speed in the catalogue, so a sail hull crossing a map is never overtaken by any ship at
  // full fight throttle — while still sitting where a sail belongs on the ladder: above the
  // gravimetric pair, below the plate and the torches.
  const sail = resolveTravelCeiling(PROPULSION_PROFILES.drive_field_sail_m);
  const fastestCombat = Math.max(...Object.values(PROPULSION_PROFILES)
    .filter((p) => p.id !== PROPULSION_PROFILES.drive_field_sail_m.id)
    .map((p) => p.combatSpeed || p.maxSpeed || 0));
  assert.ok(sail >= 300, `the sail travel ceiling ${sail} restores the ~300 long-range number`);
  assert.ok(sail > fastestCombat,
    `sail travel ${sail} must clear the fastest fight speed in the catalogue (${fastestCombat}) — long-range identity`);
  assert.ok(sail > resolveTravelCeiling(PROPULSION_PROFILES.drive_gravimetric_s),
    'the sail out-travels the short-leg gravimetric field drive');
  assert.ok(sail < resolveTravelCeiling(PROPULSION_PROFILES.drive_pulse_plate_m),
    'the pulse plate still out-travels the sail (D5 ladder: plate > sail > gravimetric)');
  assert.ok(sail < resolveTravelCeiling(PROPULSION_PROFILES.drive_torch_l),
    'the torch still out-travels everything, sail included');
  // And it stays a TRAVEL axis, not a fight axis: combat cruise is untouched by this change.
  assert.equal(PROPULSION_PROFILES.drive_field_sail_m.combatSpeed, 165,
    'the sail still fights at 165 — travel and combat are separate axes (D5)');
});

test('every resolved ceiling stays inside the engineering bound', () => {
  // The bound is why a ceiling exists at all: per-tick displacement must stay well under
  // collision-geometry scale, and FRAME_REBASE_THRESHOLD_WU (8192) must stay sane.
  for (const [id, profile] of Object.entries(PROPULSION_PROFILES)) {
    const ceiling = resolveTravelCeiling(profile);
    assert.ok(Number.isFinite(ceiling) && ceiling > 0, `${id}: ceiling must be a positive finite number`);
    assert.ok(ceiling / 60 < 8192, `${id}: per-tick displacement ${ceiling / 60} WU must stay far under the rebase threshold`);
    if (Number.isFinite(profile.solverSpeedLimit)) {
      assert.ok(ceiling <= profile.solverSpeedLimit, `${id}: ceiling must respect the drive's own solver speed limit`);
    }
  }
});
