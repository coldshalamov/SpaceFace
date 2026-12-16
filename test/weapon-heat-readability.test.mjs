// OVH-08b / W2-1 — heat you can read: 0.6 amber threshold, per-gun lock detection,
// per-gun lock audio clack.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { HEAT_AMBER_BAND, weaponHeatSummary } from '../src/ui/weaponHeat.js';
import { resolveDryFireReadiness } from '../src/audio/audioSystem.js';
import { createSimulation } from '../src/core/sim.js';
import { weapons, PLAYER_GUN_LOCK_S } from '../src/systems/weapons.js';
import { readClusterModel } from '../src/ui/orrery/hudAdapter.js';

test('flight reads one venting gun and a feathered partner from the live player bank', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons] });
  try {
    const { state } = sim;
    const pair = [{ defId: 'wpn_pulse_laser_s', _heat: 60, heatMax: 100 },
      { defId: 'wpn_autocannon_m', _heat: 100, heatMax: 100 }];
    const pilot = sim.spawn({ type: 'ship', team: 0, data: { weapons: pair } });
    state.playerId = pilot.id;
    state.mode = 'flight';
    state.input.fire = false;
    const system = sim.registry.get('weapons');
    const scratch = { weaponHeatSlotsScratch: [], weaponHeatScratch: {} };
    const model = () => readClusterModel(state, pilot, scratch);
    system._tickVent(pilot, 1 / 60, state);
    const warm = model();
    assert.equal(warm.heatPartialLock, true);
    assert.equal(warm.heatSlots[0].locked, false);
    assert.ok(warm.heatSlots[0].frac < HEAT_AMBER_BAND);
    assert.equal(warm.heatSlots[1].locked, true);
    assert.equal(warm.heatLockRemainingS, PLAYER_GUN_LOCK_S);
    for (let i = 1; i <= 73; i++) {
      state.simTime = i / 60;
      system._tickVent(pilot, 1 / 60, state);
    }
    const ready = model();
    assert.equal(ready.heatLocked, false);
    assert.equal(ready.heatPartialLock, false);
    assert.equal(ready.heatSlots[0].frac, 0);
    assert.equal(ready.heatSlots, warm.heatSlots);
    assert.equal(ready.heatWeaponName, null);
  } finally { sim.dispose(); }
});


test('OVH-08b: weaponHeatSummary exposes the 0.6 amber band and per-mount _lockUntil state', () => {
  assert.equal(HEAT_AMBER_BAND, 0.6);

  const cool = weaponHeatSummary([{ defId: 'wpn_pulse_laser_s', _heat: 40, heatMax: 100 }], null, 10);
  assert.equal(cool.amber, false);
  assert.equal(cool.locked, false);

  const amber = weaponHeatSummary([{ defId: 'wpn_pulse_laser_s', _heat: 60, heatMax: 100 }], null, 10);
  assert.equal(amber.amber, true, '0.6 matches FEATHER_BAND in weapons.js');
  assert.equal(amber.locked, false);

  const locked = weaponHeatSummary([
    { defId: 'wpn_pulse_laser_s', _heat: 20, heatMax: 100, _lockUntil: 0 },
    { defId: 'wpn_autocannon_m', _heat: 72, heatMax: 100, _lockUntil: 11.2 },
  ], null, 10.4);
  assert.equal(locked.locked, true);
  assert.equal(locked.overheated, true);
  assert.equal(locked.lockedWeaponId, 'wpn_autocannon_m');
  assert.ok(Math.abs(locked.lockRemainingS - 0.8) < 1e-6);
});

test('OVH-08b: resolveDryFireReadiness clacks during per-gun _lockUntil', () => {
  const player = {
    cap: 100,
    data: {
      weapons: [{ defId: 'wpn_pulse_laser_s', energyCost: 1, _cooldown: 0, _heat: 50, heatMax: 100, _lockUntil: 12.2 }],
      combat: {},
    },
  };
  assert.equal(resolveDryFireReadiness(player, { simTime: 11.5 }).clack, true);
  assert.equal(resolveDryFireReadiness(player, { simTime: 12.5 }).clack, false);
});

test('OVH-08b: flightCluster amber threshold is 0.6 and hud.js names per-gun lock alerts', () => {
  const clusterSrc = readFileSync(new URL('../src/ui/orrery/flightCluster.js', import.meta.url), 'utf8');
  const readoutSrc = readFileSync(new URL('../src/ui/orrery/visorInstruments.js', import.meta.url), 'utf8');
  // The visor heat bar turns hot, and the cluster starts naming the gun, on the one amber band.
  assert.match(readoutSrc, /hot = locked \|\| fraction >= HEAT_AMBER_BAND/);
  assert.match(clusterSrc, /HEAT_AMBER_BAND as HEAT_HOT_FRAC/);
  assert.match(clusterSrc, /heatLocked \|\| heatF < HEAT_HOT_FRAC/);
  assert.doesNotMatch(clusterSrc, /heatF > 0\.75/);

  const hudSrc = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.match(hudSrc, /p\.perGun && p\.weaponId/);
  assert.match(hudSrc, /LOCKED/);
});
