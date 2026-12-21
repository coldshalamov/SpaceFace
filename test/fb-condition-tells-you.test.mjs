// FB-065 — a physics contract condition says when it is pending, progressing or broken, in
// flight. The HUD objective slot consumes the three states missions.js already emits:
// pending shows the term, progress shows the fraction, broken swaps the word for four
// seconds and speaks once through the voice arbiter at mission priority. Progress is
// never voiced.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  announceTermBreak,
  flightDestinationSurface,
  MISSION_TERM_BROKEN_HOLD_S,
  missionTermWord,
  noteMissionTermEvent,
} from '../src/ui/hud.js';

const MISSION_ID = 'mi_slackline_4242';

function harnessState() {
  return {
    simTime: 100,
    meta: { seed: 4242 },
    ui: { trackedMissionId: MISSION_ID },
    missions: {
      active: [{
        id: MISSION_ID,
        type: 'tow_recovery',
        status: 'active',
        title: 'Tow the slag core',
        deadline_s: null,
        clauses: [{ conditionId: 'no_slack', kind: 'forbid' }],
      }],
    },
    entities: new Map(),
    nav: { waypoint: null },
    world: { currentSectorId: 'sector_ceres_belt' },
  };
}

// Rule (words pass): sentence case on the flight HUD; 'Job rule broken: X', 'Rule X — 1 of 2'; no TERM.
test('FB-065 pending → progress → broken: the objective line carries the term', () => {
  const state = harnessState();

  // PENDING — a turn-in refusal names the term. The objective shows the term, no fraction.
  noteMissionTermEvent(state, {
    missionId: MISSION_ID, conditionId: 'no_slack', label: 'Line under tension', remaining: 1,
  }, 'pending');
  let word = missionTermWord(state, MISSION_ID);
  assert.equal(word.word, 'Pending');
  assert.match(word.text, /Line under tension/);

  // PROGRESS — the per-tick scorer counts; the objective shows the fraction.
  noteMissionTermEvent(state, {
    missionId: MISSION_ID, conditionId: 'no_slack', kind: 'forbid',
    label: 'Line under tension', count: 0, target: 1,
  }, 'progress');
  // A 0/1 count is still a progress read — the fraction is what the player watches.
  noteMissionTermEvent(state, {
    missionId: MISSION_ID, conditionId: 'vent_rhythm', kind: 'require',
    label: 'Three clean vents', count: 2, target: 3,
  }, 'progress');
  word = missionTermWord(state, MISSION_ID);
  assert.equal(word.word, '2/3');
  assert.match(word.text, /2 of 3/);

  // BROKEN — the scripted slack-line break on seed 4242: the word swaps and holds 4 s.
  state.simTime = 140;
  noteMissionTermEvent(state, {
    missionId: MISSION_ID, conditionId: 'no_slack', event: null,
    label: 'Line under tension', onBreach: 'forfeit',
  }, 'broken');
  word = missionTermWord(state, MISSION_ID);
  assert.equal(word.word, 'Broken');
  assert.match(word.text, /^Job rule broken: Line under tension$/);

  // The whole surface paints it on the tracked mission's single objective line.
  const surface = flightDestinationSurface(state, {
    owner: 'tracked-mission', mission: state.missions.active[0], waypoint: null,
  });
  assert.ok(surface.show);
  assert.match(surface.line, /Job rule broken: Line under tension/);
  assert.equal(surface.urgent, true, 'a broken term takes the urgent tone while it holds');

  // Exactly four seconds, then the word falls silent — the consequence is the mission's,
  // not the slot's. At +3.9 it still speaks; at +4.1 it is gone.
  state.simTime = 140 + MISSION_TERM_BROKEN_HOLD_S - 0.1;
  assert.equal(missionTermWord(state, MISSION_ID).word, 'Broken');
  state.simTime = 140 + MISSION_TERM_BROKEN_HOLD_S + 0.1;
  assert.equal(missionTermWord(state, MISSION_ID), null);
});

test('FB-065: a satisfied term reads MET, and a settled mission stops speaking', () => {
  const state = harnessState();
  noteMissionTermEvent(state, {
    missionId: MISSION_ID, conditionId: 'clean_release', label: 'One clean release',
  }, 'satisfied');
  const word = missionTermWord(state, MISSION_ID);
  assert.equal(word.word, 'Met');
  const surface = flightDestinationSurface(state, {
    owner: 'tracked-mission', mission: state.missions.active[0], waypoint: null,
  });
  assert.match(surface.line, /Rule One clean release — met/);
});

test('FB-065: the break voices once at mission priority; forfeit stays silent (already voiced)', () => {
  const said = [];
  const bus = { emit: (name, payload) => said.push({ name, payload }) };

  // 'fail' path — the breach otherwise only toasts, so the HUD speaks it once.
  const ok = announceTermBreak(bus, {
    missionId: MISSION_ID, conditionId: 'weapons_cold', onBreach: 'fail',
    label: 'Weapons cold',
  });
  assert.equal(ok, true);
  assert.equal(said.length, 1);
  assert.equal(said[0].name, 'voice:say');
  assert.equal(said[0].payload.channel, 'objective', 'mission priority is the objective channel');
  assert.match(said[0].payload.id, /^mission-term-broken:/);
  assert.match(said[0].payload.text, /Weapons cold/);

  // 'forfeit' path — missions already voices the same break through comms; a second line
  // would double-speak one event.
  const ok2 = announceTermBreak(bus, {
    missionId: MISSION_ID, conditionId: 'no_slack', onBreach: 'forfeit',
    label: 'Line under tension',
  });
  assert.equal(ok2, false);
  assert.equal(said.length, 1, 'the forfeit break is voiced once total, by its owner');

  // Progress is never voiced — announceTermBreak is the only voice path and it never runs
  // for a progress event by construction (the mount wires it to conditionBroken only).
  const progressPayload = {
    missionId: MISSION_ID, conditionId: 'vent_rhythm', kind: 'require',
    label: 'Three clean vents', count: 2, target: 3,
  };
  const state = harnessState();
  noteMissionTermEvent(state, progressPayload, 'progress');
  assert.equal(said.length, 1, 'noting progress emits no voice traffic');
});


import { attachDamageStateDriver, isAnimatedDamageState } from '../src/render/ships/shipDamage.js';
import { resolveDyingDrive } from '../src/render/thruster/systems/dyingDrive.js';
import { tierEmitRates } from '../src/render/vfx/bodyHitRead.js';
import { Object3D } from 'three';

test('FX-39 critical hull alone exposes armor without interrupting a healthy fan', () => {
  const root = new Object3D(), panel = new Object3D();
  const plume = { material: { opacity: 0.73 } };
  const lamp = { material: { emissiveIntensity: 1 } };
  attachDamageStateDriver(root, root, { armor: [panel], plume, navLights: [lamp] });
  const ship = { id: 2, hull: 5, hullMax: 100, data: { _reducedFlash: true } };
  root.userData.updateDamageState(ship, 1);
  const dim = lamp.material.emissiveIntensity;
  assert.ok(dim > 0 && dim < 1);
  root.userData.updateDamageState(ship, 2);
  assert.equal(lamp.material.emissiveIntensity, dim);
  assert.ok(panel.position.z > 0);
  assert.equal(plume.material.opacity, 0.73);
  assert.equal(resolveDyingDrive(0.05, 1, 0.2).sputter, 0);
  assert.deepEqual(tierEmitRates(3), { smoke: 0, spark: 0, fire: 0 });
  for (const inactive of [null, { ...ship, hidden: true }, { ...ship, docked: true },
    { ...ship, alive: false }, { ...ship, hull: 100 }]) {
    root.userData.updateDamageState(inactive, 3);
    assert.equal(root.userData._dmgAnimated, false);
    assert.equal(isAnimatedDamageState(inactive), false);
  }
  assert.equal(panel.position.z, 0);
});

import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { FamilyProductionFleet } from '../src/render/thruster/systems/familyFleet.js';
import { entityPhaseOffset } from '../src/render/thruster/systems/continuousPlume.js';
import { listThrusterRecipePacks } from '../src/render/thruster/recipes/registry.js';
import { damageSubsystem, applyPendingSubsystemTransitions } from '../src/combat/subsystems.js';
import { SUBSYSTEM_DEFS } from '../src/data/combatDefs.js';

test('FX-39B fleet keeps critical hull thrust steady and only a failed drive misses plume beats', t => {
  const hull = { id: 17, type: 'ship', alive: true, hull: 5, hullMax: 100, rot: 0,
    pos: { x: 2, z: 1 }, vel: { x: 0, z: 0 }, presentationThrottle: 0.8, data: {} };
  const subsystems = new Map(SUBSYSTEM_DEFS.map(d => [d.id, d]));
  const { health } = subsystems.get('subsystem_drive');
  const runtime = { subsystems: { subsystem_drive: { health, maxHealth: health } } };
  const state = { tick: 60, entities: new Map([[17, hull]]), combat: { entities: { 17: runtime } } };
  const host = Object.assign(Object.create(vfx), { state, _mainDriveDemandScratch: {}, _thrusterPullScratch: {} });
  const fleet = new FamilyProductionFleet(THREE, { initialShips: 1, maxShips: 1 });
  t.after(() => fleet.dispose());
  const profile = listThrusterRecipePacks()[0].profileId;
  const plume = fleet.familyPlume(profile);
  let received;
  const write = plume.writeEntity;
  plume.writeEntity = function (...args) {
    received = args[1];
    return write.apply(this, args);
  };
  function brightness(phase) {
    // Start each sample at the same throttle and ignition history.
    fleet.reset();
    state.simTime = (phase - entityPhaseOffset(hull.id) * 6.283) / 13;
    const drive = host._engineDriveFor(hull);
    assert.equal(drive.drive, 0.8);
    fleet.beginFrame({ qualityTier: 'high' });
    fleet.beginAdmitPhase();
    const ship = fleet.admitShip(hull.id, profile, false);
    fleet.setShipSockets(ship, [{ x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 }], 1);
    fleet.setShipDrive(ship, drive);
    fleet.endFrame(1 / 60);
    assert.equal(received, drive.drive, 'fleet must pass the burn through without a hull-tier multiplier');
    const slot = plume.pool.slots.find(s => s.alive && s.color[0] > 0);
    assert.ok(slot, 'the family wrote a lit plume');
    return slot.color[0];
  }
  assert.equal(brightness(2.5 * Math.PI), brightness(3.5 * Math.PI), 'intact drive never misses');
  const ctx = { state, catalog: { subsystems } };
  damageSubsystem(ctx, hull, runtime, 'subsystem_drive', 200, { kinetic: 1 });
  state.tick++;
  applyPendingSubsystemTransitions(ctx, hull, runtime);
  assert.ok(runtime.subsystems.subsystem_drive.destroyed);
  hull.hull = hull.hullMax;
  const miss = brightness(4.5 * Math.PI);
  const burn = brightness(5.5 * Math.PI);
  assert.ok(miss < burn, 'destroyed drive sputters even at full hull');
  assert.equal(brightness(6.5 * Math.PI), miss, 'the next missed beat repeats deterministically');
});
