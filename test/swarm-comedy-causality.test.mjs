// SWARM-TRUTH-1 review: the owner's comedy survives the Swarm causality gate.
// With the Swarm ruleset live, a fighter the player's gun kicked into another fighter, and a rock
// the player threw on the Line, still land with consequence; the same contact with nobody behind
// it stays a bump. A second throw taking the single sling slot must not strand the first rock.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
import { snapshotFeatureMaps, applyFeatureConfigToMaps, restoreFeatureMaps } from '../src/data/featureFlags.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { readPlayerAssistChain, recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';

const DT = 1 / 60;

function withSwarmSim(fn) {
  const prior = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  const sim = createSimulation({ seed: 4242, systems: [combat, collisionConsequences], updateOrder: [] });
  try {
    const state = sim.state;
    state.mode = 'flight';
    state.tick = 120;
    state.simTime = state.tick * DT;
    state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, arenaId: 'helios_core', seed: 4242 });
    state.run.phase = 'active';
    const receipts = [];
    sim.bus.on('combat:collisionConsequence', (r) => receipts.push(r));
    const player = sim.spawn({
      type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      rot: 0, angVel: 0, radius: 14, mass: 120, hull: 200, hullMax: 200, flags: {}, collides: true,
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 120, radius: 14, inertiaY: 600, revision: 0 },
      data: {},
    });
    state.playerId = player.id;
    const spawnWasp = (x, z) => sim.spawn({
      type: 'ship', alive: true, team: 1, pos: { x, z }, vel: { x: 0, z: 0 },
      rot: 0, angVel: 0, radius: 12, mass: 16, hull: 25, hullMax: 25, flags: {}, collides: true,
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 200, revision: 0 },
      data: { combatProfileId: 'combat_profile_standard_ship', lootTableId: 'wasp_swarmer' },
    });
    const spawnRock = (x, z, vx) => sim.spawn({
      type: 'asteroid', alive: true, pos: { x, z }, vel: { x: vx, z: 0 },
      radius: 16, mass: 60, hull: 120, hullMax: 120, collides: true,
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 60, radius: 16, material: 'rock', revision: 0 },
      data: { material: 'rock' },
    });
    const slam = (a, b, closing = 120) => {
      state.tick += 20;
      state.simTime = state.tick * DT;
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: a.id, bId: b.id, aGeneration: a.occupantGeneration, bGeneration: b.occupantGeneration,
        impulse: 2400, preSolveClosingSpeed: closing,
        pos: { x: (a.pos.x + b.pos.x) / 2, z: 0 }, normal: { x: -1, z: 0 },
      });
      return receipts.at(-1);
    };
    return fn({ sim, state, player, spawnWasp, spawnRock, slam });
  } finally {
    sim.dispose();
    restoreFeatureMaps(prior);
  }
}

test('Swarm: a fighter the player\'s cannon kicked is a projectile; an unkicked one only bumps', () => {
  withSwarmSim(({ state, player, spawnWasp, slam }) => {
    const control = spawnWasp(300, 0);
    const controlVictim = spawnWasp(330, 0);
    control.vel = { x: 120, z: 0 };
    const bump = slam(controlVictim, control);
    assert.equal(bump?.uncaused, true, 'nobody moved the striking fighter: a bump, not a kill');
    assert.equal(controlVictim.alive, true);

    const kicked = spawnWasp(500, 0);
    const pin = spawnWasp(530, 0);
    recordImpulseProvenance(kicked, {
      actorId: player.id, weaponId: 'wpn_mass_driver_m', tag: 'wpn_mass_driver_m',
      appliedTick: state.tick, at: state.simTime, magnitude: 5000,
    });
    kicked.vel = { x: 140, z: 0 };
    const hit = slam(pin, kicked, 140);
    assert.notEqual(hit?.uncaused, true, 'the player\'s kick makes the fighter a caused projectile');
    assert.ok(readPlayerAssistChain(pin, state, { observeOnly: true }),
      'the struck fighter inherits the player-rooted chain, so its kill pays');
  });
});

test('Swarm: a Line throw stays the player\'s after a second throw takes the sling slot', () => {
  withSwarmSim(({ state, spawnWasp, spawnRock, slam }) => {
    const impacts = Object.create(masslineImpacts);
    impacts._latch = null;
    impacts._sling = null;
    const first = spawnRock(700, 0, 110);
    const second = spawnRock(-700, 0, -110);
    impacts._armSling(state, state.simTime, { massId: first.id, massGeneration: first.occupantGeneration,
      warned: new Set(), sweepWarned: new Set() });
    state.tick += 30;
    state.simTime = state.tick * DT;
    impacts._armSling(state, state.simTime, { massId: second.id, massGeneration: second.occupantGeneration,
      warned: new Set(), sweepWarned: new Set() });
    assert.equal(impacts._sling.massId, second.id, 'the second throw owns the single sling slot');
    // The live tracker the contact law reads only names the second rock now.
    state.player = { tether: null, masslineImpacts: { tracking: true, massId: second.id } };
    const wasp = spawnWasp(720, 0);
    const receipt = slam(wasp, first, 110);
    assert.notEqual(receipt?.uncaused, true, 'the first thrown rock still hits as the player\'s throw');
  });
});
