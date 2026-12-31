import assert from 'node:assert/strict';
import test from 'node:test';

import {
  readControlLossPresentation,
  resolveForceNeonScale,
  resolveMasslineFeelPunch,
  resolveThrownBodyTrailPlan,
  resolveTumbleBodyLanguage,
  resolveTumbleContinuousVfxPlan,
  resolveTumbleRecoverPose,
  TUMBLE_STATUS_ID,
} from '../src/render/masslinePresentation.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { vfx } from '../src/render/vfx.js';

test('tumble body language is end-over-end, dead drive while tumbling, opposing RCS bursts in recovery, and no cartoon spin lines', () => {
  const early = resolveTumbleBodyLanguage({
    mode: 'tumbling',
    angVel: 4.2,
    spin: 4.2,
    simTime: 1.0,
    elapsedS: 0.25,
    remainS: 3.5,
    velX: 110,
    velZ: 0,
  });
  const late = resolveTumbleBodyLanguage({
    mode: 'tumbling',
    angVel: 1.2,
    spin: 4.2,
    simTime: 4.0,
    elapsedS: 3.2,
    remainS: 0.3,
    velX: 60,
    velZ: 0,
  });
  assert.equal(early.mode, 'tumbling');
  assert.ok(Math.abs(early.bank) > 0.02 || Math.abs(early.pitch) > 0.02,
    'tumbling ships must leave the flat plane on bank/pitch');
  assert.equal(early.rcsThrash, 0, 'uncontrolled tumble carries no pilot RCS thrash');
  assert.equal(early.deadThruster, 1, 'drive reads dead while tumbling out of control');
  assert.ok(late.visualSpinRate < early.visualSpinRate,
    'angular momentum carried by the body slows naturally over the tumble');
  assert.equal(early.spinRibbon, 0, 'no cartoon spin lines during tumble');
  assert.equal(early.hullBlur, 0, 'no cartoon blur puffs during tumble');
  assert.ok(early.motionTrail > 0.2, 'fast tumbling hull earns a faint translational motion trail');
  assert.ok(early.muzzleScatter > 0.3, 'muzzle scatter while tumbling');

  const recoverPulse = resolveTumbleRecoverPose({
    ageS: 0.08,
    windowS: 0.9,
    fromBank: 0,
    fromPitch: 3.4,
    flightBank: 0,
    flightPitch: 0,
    visualSpinRate: 3.5,
  });
  assert.ok(recoverPulse.rcsThrash > 0.3,
    'opposing RCS thruster bursts fire during recovery pulse');
  const recoverGap = resolveTumbleRecoverPose({
    ageS: 0.17,
    windowS: 0.9,
    fromBank: 0,
    fromPitch: 3.4,
    flightBank: 0,
    flightPitch: 0,
    visualSpinRate: 3.5,
  });
  assert.equal(recoverGap.rcsThrash, 0,
    'brief coast gap between opposing RCS bursts goes silent so pulses read distinctly');

  const drift = resolveTumbleBodyLanguage({
    mode: 'drifting',
    angVel: 0.4,
    simTime: 2,
    elapsedS: 1,
    remainS: 0,
  });
  assert.equal(drift.deadThruster, 1, 'drive-disabled drift kills thruster look');
  assert.equal(drift.rcsThrash, 0, 'drift carries no RCS thrash');

  const idle = resolveTumbleBodyLanguage({ mode: 'idle', flightBank: 0.1, flightPitch: -0.05 });
  assert.equal(idle.poseIntensity, 0);
  assert.equal(idle.rcsThrash, 0);
  assert.equal(idle.bank, 0.1);
  assert.equal(idle.pitch, -0.05);

  const reduced = resolveTumbleBodyLanguage({
    mode: 'tumbling', angVel: 5, simTime: 1, elapsedS: 0, remainS: 3, motionReduce: true,
  });
  assert.equal(reduced.poseIntensity, 0, 'motionReduce suppresses thrash pose');
});

test('recover pose eases thrash toward flight lean', () => {
  const mid = resolveTumbleRecoverPose({
    ageS: 0.175,
    windowS: 0.35,
    fromBank: 0.4,
    fromPitch: -0.3,
    flightBank: 0,
    flightPitch: -0.05,
  });
  assert.equal(mid.mode, 'recovering');
  assert.ok(mid.recovering);
  assert.ok(mid.bank < 0.4 && mid.bank > 0, 'bank settles toward flight');
  const done = resolveTumbleRecoverPose({
    ageS: 0.4,
    windowS: 0.35,
    fromBank: 0.4,
    fromPitch: -0.3,
    flightBank: 0,
    flightPitch: -0.05,
  });
  assert.equal(done.mode, 'idle');
  assert.equal(done.recovering, false);
  assert.ok(Math.abs(done.pitch - (-0.05)) < 1e-9);
});

test('force neon scales force cues above hull-neutral baseline', () => {
  const hull = 1.0;
  const tautLow = resolveForceNeonScale('taut', { load: 0.1 });
  const tautHigh = resolveForceNeonScale('taut', { load: 0.95 });
  assert.ok(tautHigh.energy > tautLow.energy, 'taut neon tracks load');
  assert.ok(tautHigh.brighterThanHull && tautHigh.energy > hull);

  for (const kind of ['throw', 'whip', 'tumble', 'impulse', 'tumble.continuous']) {
    const neon = resolveForceNeonScale(kind, {
      severity: 0.9,
      rating: kind === 'whip' ? 'crushing' : undefined,
      rcsThrash: 0.8,
    });
    assert.ok(neon.energy > hull + 0.05, `${kind} must read brighter than grey hulls`);
    assert.equal(neon.brighterThanHull, true);
    assert.ok(neon.lightPeak > 1, `${kind} light peak elevated`);
  }

  const whipCrush = resolveForceNeonScale('whip', { rating: 'crushing' });
  const whipGlance = resolveForceNeonScale('whip', { rating: 'glance' });
  assert.ok(whipCrush.energy > whipGlance.energy, 'whip severity tiers scale neon');

  const reduced = resolveForceNeonScale('throw', { motionReduce: true });
  const full = resolveForceNeonScale('throw', {});
  assert.ok(reduced.energy < full.energy, 'reduced motion damps neon amplitude');
});

test('feel punches select clean/razor, important tumble, and whip tiers; motionReduce nulls', () => {
  assert.equal(resolveMasslineFeelPunch({ type: 'tether.release.razor' }, { motionReduce: true }), null);
  assert.equal(resolveMasslineFeelPunch({ type: 'tether.release.messy' }), null);

  const razor = resolveMasslineFeelPunch({ type: 'tether.release.razor' }, { mode: 'flight' });
  const clean = resolveMasslineFeelPunch({ type: 'tether.release.clean' }, { mode: 'flight' });
  assert.ok(razor && clean);
  assert.equal(razor.id, 'release.razor');
  assert.ok(razor.trauma > clean.trauma, 'razor punches harder than clean');
  assert.ok(razor.fov > clean.fov);

  const named = resolveMasslineFeelPunch({ type: 'massline.tumbled', important: true }, { mode: 'flight' });
  const ordinary = resolveMasslineFeelPunch({ type: 'massline.tumbled' }, { mode: 'flight' });
  assert.equal(named.hsDur, undefined,
    'fh2-feel-verbs-time-beats-presentation: punches carry no hitstop duration — hero beats are held by timeBeats.js');
  assert.ok(named.fov > ordinary.fov && named.trauma > ordinary.trauma,
    'important tumble punches harder than ordinary');

  const crush = resolveMasslineFeelPunch({ type: 'tether.whip_impact', rating: 'crushing' }, { mode: 'flight' });
  const solid = resolveMasslineFeelPunch({ type: 'tether.whip_impact', rating: 'solid' }, { mode: 'flight' });
  const glance = resolveMasslineFeelPunch({ type: 'tether.whip_impact', rating: 'glance' }, { mode: 'flight' });
  assert.ok(crush.trauma > solid.trauma && solid.trauma > glance.trauma);
  assert.ok(crush.fov > solid.fov);
  assert.equal(crush.hsDur, undefined, 'no hitstop duration on a punch any more');

  const recover = resolveMasslineFeelPunch({ type: 'massline.tumbleEnd' }, { mode: 'flight' });
  assert.ok(recover && recover.fov > 0,
    'a settle is not a snap');
  assert.equal(
    resolveMasslineFeelPunch({ type: 'tether.release.razor' }, { motionReduce: true }),
    null,
    'motionReduce still returns null for the razor release',
  );
});

test('readControlLossPresentation never tumbles the player; ships get status/drifting', () => {
  const player = { id: 1, type: 'ship', angVel: 3 };
  const foe = { id: 2, type: 'ship', angVel: 3 };
  const state = {
    playerId: 1,
    simTime: 10,
    combat: {
      entities: {
        1: { statuses: { [TUMBLE_STATUS_ID]: { id: TUMBLE_STATUS_ID, data: { kind: 'massline_tumble', startedAt: 9, until: 14, spin: 3 } } } },
        2: {
          statuses: { [TUMBLE_STATUS_ID]: { id: TUMBLE_STATUS_ID, data: { kind: 'massline_tumble', startedAt: 9, until: 14, spin: 3 } } },
          capabilities: { drive: false },
        },
      },
    },
  };
  const p = readControlLossPresentation(state, player);
  const f = readControlLossPresentation(state, foe);
  assert.equal(p.mode, 'idle', 'player immunity in presentation');
  assert.equal(f.mode, 'tumbling');
  assert.equal(f.drifting, true);
});

test('control-loss presentation exposes only active strict player-caused throw truth', () => {
  const foe = { id: 2, type: 'ship', angVel: 2 };
  const active = {
    id: TUMBLE_STATUS_ID,
    attackerId: 1,
    data: { cause: 'thrown', startedAt: 2, until: 6, spin: 2 },
  };
  const runtime = {
    statuses: { [TUMBLE_STATUS_ID]: active },
    pendingStatuses: [],
  };
  const state = {
    playerId: 1,
    simTime: 3,
    combat: { entities: { 2: runtime } },
  };

  const truth = readControlLossPresentation(state, foe);
  assert.equal(truth.mode, 'tumbling');
  assert.equal(truth.cause, 'thrown');
  assert.equal(truth.attackerId, 1);
  assert.equal(truth.playerCaused, true);

  active.attackerId = '1';
  assert.equal(readControlLossPresentation(state, foe).playerCaused, false,
    'player causality must not coerce id types');

  active.attackerId = 1;
  active.id = 'status_not_active';
  const malformed = readControlLossPresentation(state, foe);
  assert.equal(malformed.mode, 'idle');
  assert.equal(malformed.cause, null, 'only the active status_tumbling record exposes cause');
  assert.equal(malformed.playerCaused, false);
  active.id = TUMBLE_STATUS_ID;

  delete runtime.statuses[TUMBLE_STATUS_ID];
  runtime.pendingStatuses.push({ ...active, attackerId: 1 });
  const pending = readControlLossPresentation(state, foe);
  assert.equal(pending.mode, 'idle', 'scheduled status is not active presentation truth');
  assert.equal(pending.cause, null);
  assert.equal(pending.playerCaused, false);

  const collision = resolveThrownBodyTrailPlan({
    mode: 'tumbling', cause: 'collision', playerCaused: true, isPlayer: false,
    alive: true, velocityX: 120, velocityZ: 0,
  });
  assert.equal(collision.active, false, 'collision body language cannot masquerade as a throw');
});

test('continuous VFX plan gates faint motion trail during tumble and opposing RCS bursts during recovery (no cartoon spin lines)', () => {
  const body = resolveTumbleBodyLanguage({
    mode: 'tumbling',
    angVel: 4.0,
    spin: 4.0,
    simTime: 1,
    elapsedS: 0.25,
    remainS: 3,
    velX: 120,
    velZ: 0,
  });
  assert.equal(body.hullBlur, 0, 'no cartoon blur puffs during tumble');
  assert.equal(body.spinRibbon, 0, 'no cartoon spin lines during tumble');
  const plan = resolveTumbleContinuousVfxPlan(body);
  assert.equal(plan.spawnHullBlur, false, 'hullBlur cartoon smear is retired');
  assert.equal(plan.spawnRibbon, false, 'cartoon spin ribbons are retired');
  assert.equal(plan.spawnMotionTrail, true, 'fast tumbling hull emits a faint translational motion trail');
  assert.equal(plan.spawnThrash, false, 'opposing RCS bursts belong to recovery, not free tumble');

  const recoverPose = resolveTumbleRecoverPose({
    ageS: 0.08,
    windowS: 0.9,
    fromBank: 0,
    fromPitch: 3.6,
    flightBank: 0,
    flightPitch: 0,
    visualSpinRate: 3.5,
  });
  const recoverPlan = resolveTumbleContinuousVfxPlan(recoverPose);
  assert.equal(recoverPlan.spawnThrash, true, 'opposing RCS burst fires during recovery pulse');
  const idlePlan = resolveTumbleContinuousVfxPlan({ mode: 'idle', hullBlur: 0.9 });
  assert.equal(idlePlan.spawnHullBlur, false, 'idle mode never spawns hull blur');
  assert.equal(idlePlan.spawnThrash, false);
});

test('_engineDriveFor applies deadThruster kill without throwing and near-zeros drive', () => {
  // Drive the shipped vfx._engineDriveFor path with a realistic boosting craft.
  const host = {
    state: { playerId: 1, input: null },
    _driveScratch: {
      drive: 0, throttle: 0, speed: 0, speedDrive: 0, boost: 0,
      cruise: 0, reverse: 0, retroOnly: false, brake: 0,
    },
    _mainDriveDemandScratch: { main: 0, reverse: 0, retroOnly: false },
    _actuatorsFor() { return null; },
    _rcsScaleFor() { return 1; },
    _isReduced: vfx._isReduced,
  };
  const entity = {
    id: 42,
    vel: { x: 80, z: 0 },
    rot: 0,
    maxSpeed: 100,
    flags: { boosting: true },
    _flightFrame: { throttle: 1, maxSpeed: 100, forwardSpeed: 80 },
    presentation: { tumble: { deadThruster: 1, mode: 'drifting' } },
  };
  let threw = false;
  let out;
  try {
    out = vfx._engineDriveFor.call(host, entity);
  } catch (err) {
    threw = true;
    out = { error: String(err && err.message || err) };
  }
  assert.equal(threw, false, `deadThruster path must not throw: ${out && out.error}`);
  assert.ok(out.drive < 0.12, `drive must near-zero under full deadThruster, got ${out.drive}`);
  assert.equal(out.boost, 0, 'boost presentation flag must be killed with deadThruster=1');

  // Control: without dead thruster, boosting craft still shows drive/boost.
  entity.presentation = { tumble: { deadThruster: 0, mode: 'idle' } };
  const live = vfx._engineDriveFor.call(host, entity);
  assert.ok(live.drive > 0.5, `live drive should remain high without kill, got ${live.drive}`);
  assert.equal(live.boost, 1);
});

test('_engineDriveFor keeps nozzle lit when pilot holds W but physics main is zero', () => {
  // After boost / at speed ceiling the governor often publishes main=0 while moveZ is still held.
  // That used to zero throttle, enter brake continuum, and blank thrusters until the player turned.
  const host = {
    state: { playerId: 1, input: { moveZ: 1, turnIntent: 0 } },
    _driveScratch: {
      drive: 0, throttle: 0, speed: 0, speedDrive: 0, boost: 0,
      cruise: 0, reverse: 0, retroOnly: false, brake: 0,
    },
    _mainDriveDemandScratch: { main: 0, reverse: 0, retroOnly: false },
    _actuatorsFor() { return { main: 0, reverse: 0, lateral: 0, yaw: 0 }; },
    _rcsScaleFor() { return { main: 40, reverse: 10, lateral: 10, yaw: 5 }; },
    _isReduced: vfx._isReduced,
  };
  const entity = {
    id: 1,
    vel: { x: 280, z: 0 },
    rot: 0,
    maxSpeed: 120,
    flags: { boosting: false },
    _flightFrame: { throttle: 0, maxSpeed: 120, forwardSpeed: 280 },
  };
  const out = vfx._engineDriveFor.call(host, entity);
  assert.ok(out.throttle > 0.5, `pilot-held forward must keep throttle, got ${out.throttle}`);
  assert.ok(out.drive > 0.5, `pilot-held forward must keep drive, got ${out.drive}`);
  assert.ok(out.brake < 0.2, `must not enter brake continuum while holding W, got ${out.brake}`);

  host.state.input = { moveZ: 0, turnIntent: 0 };
  const coast = vfx._engineDriveFor.call(host, entity);
  assert.ok(coast.throttle < 0.08, `coasting without input keeps throttle cold, got ${coast.throttle}`);
});

test('tether.whip_impact presentation style uses whip force-neon (not generic tether catch-all)', () => {
  // Drive the shipped vfx._presentationStyle path with a minimal this-binding.
  const host = {
    _forceNeonMetrics(extra = {}) {
      return { ...extra };
    },
  };
  const style = vfx._presentationStyle.call(host, {
    id: 'tether.whip_impact',
    lane: 'massline',
    magnitude: 90,
    rating: 'crushing',
    tags: ['whip', 'crushing'],
  });
  const neon = resolveForceNeonScale('whip', { severity: 0.9, rating: 'crushing' });
  assert.equal(style.forceNeonKind, 'whip', 'whip force-neon branch must win over tether.* catch-all');
  assert.ok(style.forceNeonEnergy > 1.05, 'whip energy must exceed hull-neutral');
  assert.ok(Math.abs(style.forceNeonEnergy - neon.energy) < 1e-9,
    'style must use resolveForceNeonScale whip energy');
  assert.ok(Math.abs(style.forceNeonLightPeak - neon.lightPeak) < 1e-9,
    'style must use resolveForceNeonScale whip lightPeak');
  assert.ok(style.lightPeak > 3.0,
    `whip lightPeak (${style.lightPeak}) must beat generic tether lightPeak 3.0`);
  // Generic tether latch cue must still use the mild cyan path (no forceNeonKind).
  const latch = vfx._presentationStyle.call(host, { id: 'tether.attach', lane: 'tether' });
  assert.equal(latch.forceNeonKind, null);
  assert.equal(latch.lightPeak, 3.0);
});

test('updateShipPitchPresentation owns bank/pitch while tumbling and clears thrash on idle', () => {
  const tumbling = {
    id: 7,
    alive: true,
    type: 'ship',
    flags: { docked: false },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 3.5,
    maxSpeed: 100,
    pitch: 0,
    bank: 0,
  };
  const state = {
    playerId: 1,
    simTime: 5,
    entityList: [tumbling],
    combat: {
      entities: {
        7: {
          statuses: {
            [TUMBLE_STATUS_ID]: {
              id: TUMBLE_STATUS_ID,
              data: { kind: 'massline_tumble', startedAt: 4, until: 9, spin: 3.5 },
            },
          },
        },
      },
    },
  };
  assert.equal(updateShipPitchPresentation(state, 1 / 60), 1);
  assert.ok(Math.abs(tumbling.bank) > 0.01 || Math.abs(tumbling.pitch) > 0.01,
    'sustained thrash pose applied');
  assert.ok(tumbling.presentation && tumbling.presentation.tumble);
  assert.equal(tumbling.presentation.tumble.mode, 'tumbling');
  assert.equal(tumbling.presentation.tumble.deadThruster, 1, 'drive reads dead while tumbling');
  assert.equal(tumbling.presentation.tumble.rcsThrash, 0, 'opposing RCS thrusters wait for recovery');

  // Clear status → recover settle starts with opposing RCS burst
  delete state.combat.entities[7].statuses[TUMBLE_STATUS_ID];
  state.simTime = 5.14;
  updateShipPitchPresentation(state, 1 / 60);
  assert.ok(tumbling.presentation.tumbleRecover || tumbling.presentation.tumble.mode === 'recovering'
    || tumbling.presentation.tumble.mode === 'idle');
});
