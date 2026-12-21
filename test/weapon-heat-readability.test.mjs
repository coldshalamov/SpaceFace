// SUPERSEDES OVH-08b / W2-1 (player weapon heat readability): Wave B (fh2-refvid-01)
// deleted player gun heat entirely — player guns never accumulate heat, lock or vent —
// and the heat-display follow-up removed the HUD heat reading and src/ui/weaponHeat.js.
// These tests pin the new rule: no heat reaches the cluster model or the flight HUD.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { FEATHER_BAND } from '../src/data/combatDefs.js';
import { resolveDryFireReadiness } from '../src/audio/audioSystem.js';
import { createSimulation } from '../src/core/sim.js';
import { weapons } from '../src/systems/weapons.js';
import { readClusterModel } from '../src/ui/orrery/hudAdapter.js';

test('the live player bank carries no heat into the cluster model (Wave B + display removal)', () => {
  const sim = createSimulation({ seed: 4242, systems: [weapons] });
  try {
    const { state } = sim;
    const pair = [{ defId: 'wpn_pulse_laser_s', _heat: 60, heatMax: 100 },
      { defId: 'wpn_autocannon_m', _heat: 100, heatMax: 100, _lockUntil: 1.2 }];
    const pilot = sim.spawn({ type: 'ship', team: 0, data: { weapons: pair } });
    state.playerId = pilot.id;
    state.mode = 'flight';
    state.input.fire = false;
    const system = sim.registry.get('weapons');
    // The live producer: the weapons tick Wave B rewrote clears player heat/lock stamps.
    system._tickVent(pilot, 1 / 60, state);
    assert.deepEqual(pair.map((w) => w._heat), [0, 0], 'player mount heat is cleared, never accumulated');
    assert.equal(pair[1]._lockUntil, 0, 'a stale lock stamp from an old save cannot silence the gun');
    const model = readClusterModel(state, pilot, { ordnance: {} });
    assert.equal(model.heat, undefined, 'the cluster model carries no heat reading');
    assert.equal(model.heatLocked, undefined);
    assert.equal(model.heatSlots, undefined);
    assert.equal(model.heatWeaponName, undefined);
  } finally { sim.dispose(); }
});

test('FEATHER_BAND stays the NPC amber law in combatDefs (the display alias died with weaponHeat.js)', () => {
  assert.equal(FEATHER_BAND, 0.6);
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

test('flightCluster, visorInstruments and hud.js carry no player heat display or vent toast', () => {
  const clusterSrc = readFileSync(new URL('../src/ui/orrery/flightCluster.js', import.meta.url), 'utf8');
  const readoutSrc = readFileSync(new URL('../src/ui/orrery/visorInstruments.js', import.meta.url), 'utf8');
  assert.doesNotMatch(clusterSrc, /setHeat|HEAT_HOT_FRAC|'Heat'/, 'no heat label or setHeat feed in the cluster');
  assert.doesNotMatch(readoutSrc, /data-meter=.heat|setHeat/, 'no heat meter in the visor readouts');

  const hudSrc = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.doesNotMatch(hudSrc, /on\('weapons:vent'/, 'the dead player vent toast is gone (NPC vents keep their vfx/audio owners)');
  assert.doesNotMatch(hudSrc, /WEAPONS VENTING|wpn-vent|perGun/, 'no vent alert text remains in hud.js');
});
