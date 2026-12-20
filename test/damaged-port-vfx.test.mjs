import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DamagedPortVfxPlanner,
  resolveDamagedPort,
} from '../src/render/vfx/damagedPortVfx.js';

function makeState(overrides = {}) {
  const ship = {
    id: 7,
    type: 'ship',
    alive: true,
    pos: { x: 100, y: 0, z: 40 },
    rot: 0,
    radius: 10,
    hp: 24,
    maxHp: 100,
    data: {},
  };
  const runtime = {
    subsystems: {
      subsystem_drive: {
        health: 0, maxHealth: 45, destroyed: true, effectiveDisabled: true,
      },
      subsystem_weapon: {
        health: 38, maxHealth: 38, destroyed: false, effectiveDisabled: true,
      },
      subsystem_power: {
        health: 52, maxHealth: 52, destroyed: false, effectiveDisabled: false,
      },
    },
  };
  return {
    tick: 60,
    simTime: 1,
    entities: new Map([[ship.id, ship]]),
    combat: { entities: { [ship.id]: runtime } },
    ...overrides,
  };
}

test('hull damage alone does not invent a port release', () => {
  const state = makeState();
  state.combat.entities[7].subsystems.subsystem_drive.destroyed = false;
  state.combat.entities[7].subsystems.subsystem_drive.effectiveDisabled = false;
  state.combat.entities[7].subsystems.subsystem_weapon.effectiveDisabled = false;
  const planner = new DamagedPortVfxPlanner();
  assert.deepEqual(planner.collect(state), [], 'a low hull is not a global damage flag');
});

test('destroyed subsystem resolves to an asymmetric measured combat port', () => {
  const state = makeState();
  const runtime = state.combat.entities[7];
  const record = resolveDamagedPort(state.entities.get(7), runtime, 'subsystem_drive', { ageTicks: 0 });
  // FX-39 contract change. Old rule: a destroyed seat resolved mode 'rupture' at once
  // with base severity ~0.78+. New rule: progression opens as a thin gas-only coolant
  // release (mode remapped off rupture until fed flame); true rupture presents once the
  // destroyed fuel-fed drive sustains flame at age >= 0.6 s.
  assert.equal(record.mode, 'coolant', 'FX-39 new rule: release-age rupture remaps to coolant (old rule: rupture)');
  assert.equal(record.subsystemId, 'subsystem_drive');
  assert.equal(record.destroyed, true);
  assert.ok(record.direction.x < -0.9, 'the drive release points from the aft port');
  assert.ok(record.contactPoint.x < state.entities.get(7).pos.x, 'the port is outside the hull centre');
  assert.ok(record.occluder.radius < state.entities.get(7).radius, 'the hull remains the soft occluder');
  assert.ok(Math.abs(record.severity - 0.23) < 1e-9, 'FX-39 new rule: thin-coolant severity 0.23 (old rule: base 0.78+, asserted > 0.7)');
  assert.equal(record.phase, 'release');
  const flame = resolveDamagedPort(state.entities.get(7), runtime, 'subsystem_drive',
    { ageTicks: 36, accessibility: { reducedFlash: true } });
  assert.equal(flame.mode, 'rupture', 'fed destroyed drive returns to rupture mode once flame sustains');
  assert.equal(flame.phase, 'flame');
  assert.ok(Math.abs(flame.severity - 0.48) < 1e-9, 'flame severity nominal with flicker suppressed');
  assert.ok(flame.severity > record.severity * 2, 'a true rupture/flame is stronger than the thin coolant release');
});

test('planner emits bounded lifecycle pulses and separates dependency cooling', () => {
  // FX-39 contract changes pinned here. Old rule: a fresh planner tracked a new disable
  // at age 0 and first-collect emitted drive release + weapon dependency cooling.
  // New rules: (1) a fresh planner (load) seeds a deterministic steady age 36-95 ticks,
  // never replaying the release burst; (2) vents never anchor at the nose seat — the
  // weapon seat (forward-most fitted port) is surface-only and never tracked, so
  // dependency separation is pinned on a non-nose dependent (power) at the resolver.
  const depState = makeState();
  depState.combat.entities[7].subsystems.subsystem_power.effectiveDisabled = true;
  const cooling = resolveDamagedPort(depState.entities.get(7), depState.combat.entities[7],
    'subsystem_power', { ageTicks: 10 });
  assert.equal(cooling.mode, 'dependencyCooling', 'non-nose dependent still resolves dependency cooling');
  assert.equal(cooling.phase, 'cooling');
  const hotDrive = resolveDamagedPort(depState.entities.get(7), depState.combat.entities[7],
    'subsystem_drive', { ageTicks: 36, accessibility: { reducedFlash: true } });
  assert.ok(hotDrive.severity > cooling.severity * 2, 'dependent cooling is visibly subordinate to a fed rupture');

  const state = makeState();
  const planner = new DamagedPortVfxPlanner();
  const first = planner.collect(state);
  assert.equal(first.length, 1, 'FX-39 new rule: fresh first-collect emits only the non-nose drive (old rule: drive + weapon, length 2)');
  const drive = first[0];
  assert.equal(drive.subsystemId, 'subsystem_drive');
  assert.equal(drive.phase, 'flame', 'FX-39 new rule: fresh seed lands at steady flame, no release replay (old rule: release)');
  assert.equal(drive.mode, 'rupture', 'seeded fed flame presents as rupture');
  assert.equal(planner._records.has('7:7:subsystem_weapon'), false,
    'FX-39 new rule: nose-seat weapon is never tracked (old rule: tracked as dependency cooling)');
  assert.equal(planner.collect({ ...state, tick: 64 }).length, 0, 'cadence does not replay every render frame');

  const later = planner.collect({ ...state, tick: 69, simTime: 1.15 });
  assert.equal(later.length, 1, 'FX-39 new rule: still drive-only at the next due pulse (old rule: length 2)');
  assert.equal(later[0].subsystemId, 'subsystem_drive');
  assert.equal(later[0].pulse, first[0].pulse + 1, 'successive pulses advance the seeded pulse counter (old rule: pulse 1)');
  assert.notEqual(later[0].seed, first[0].seed, 'successive parcels vary deterministically');

  const recovered = makeState({ tick: 80, simTime: 1.33 });
  recovered.combat.entities[7].subsystems.subsystem_drive.destroyed = false;
  recovered.combat.entities[7].subsystems.subsystem_drive.effectiveDisabled = false;
  recovered.combat.entities[7].subsystems.subsystem_weapon.effectiveDisabled = false;
  assert.deepEqual(planner.collect(recovered), []);
  recovered.tick = 100;
  recovered.combat.entities[7].subsystems.subsystem_drive.destroyed = true;
  recovered.combat.entities[7].subsystems.subsystem_drive.effectiveDisabled = true;
  assert.equal(planner.collect(recovered).length, 0,
    'FX-39 new rule: a newly tracked disable settles 6 ticks before its first emit (old rule: immediate release)');
  recovered.tick = 106;
  const rearmed = planner.collect(recovered);
  assert.equal(rearmed.length, 1);
  assert.equal(rearmed[0].phase, 'release', 'a new disable gets a fresh onset once settled');
  assert.equal(rearmed[0].mode, 'coolant', 'the fresh onset opens as the thin coolant release');
});

test('dead hulls stop port releases and the planner stays bounded', () => {
  const state = makeState();
  // A second trackable (non-nose) failed port, so the cap itself is what binds:
  // the weapon seat alone would be excluded before tracking under FX-39 nose rules.
  state.combat.entities[7].subsystems.subsystem_power.destroyed = true;
  state.combat.entities[7].subsystems.subsystem_power.effectiveDisabled = true;
  const planner = new DamagedPortVfxPlanner({ maxTracked: 1 });
  // FX-39 contract change. Old rule: maxTracked trimmed stale records after emitting,
  // so first-collect length was 2 despite maxTracked 1. New rule: the cap is a
  // pre-check — a new port is not tracked (or emitted) once the cap is full.
  const first = planner.collect(state);
  assert.equal(first.length, 1, 'FX-39 new rule: maxTracked pre-check blocks the second trackable port (old rule: emitted 2 then evicted)');
  assert.equal(first[0].subsystemId, 'subsystem_drive');
  assert.equal(planner._records.size, 1, 'tracking stays at the cap');
  assert.equal(planner._records.has('7:7:subsystem_power'), false, 'the over-cap port is never tracked');
  state.entities.get(7).alive = false;
  state.tick = 80;
  assert.deepEqual(planner.collect(state), []);
  assert.equal(planner._records.size, 0);
});
