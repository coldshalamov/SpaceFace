import assert from 'node:assert/strict';

import { physics } from '../src/core/physics.js';
import { makeShipEntitySpec } from '../src/systems/shipSpec.js';
import { makeHarness } from './lib/saveReloadHarness.mjs';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';

const DT = 1 / 60;

const source = makeHarness(0x470a);
source.state.settings.gameplay.physicsBackend = 'rapier-dynamic';
source.state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: ['wpn_pulse_laser_s'] }];
source.state.player.activeShipIndex = 0;

const player = source.helpers.spawnEntity({
  type: 'ship',
  alive: true,
  collides: true,
  radius: 9,
  mass: 64,
  pos: { x: 47, z: -12 },
  vel: { x: 12, z: -3 },
  rot: 0.4,
  angVel: 0.73,
  hull: 91,
  shield: 23,
  cap: 41,
  flags: { persistent: true },
  data: { defId: 'ship_kestrel', combat: { targetId: 999, lockProgress: 0.4 } },
  physicsBody: {
    schemaVersion: 1,
    mass: 64,
    inertiaY: 128,
    radius: 9,
    dynamic: true,
    ccd: true,
    material: 'ship',
    revision: 5,
    thrusters: [
      { id: 'drive-port', health: 0.625, forward: 1, reverse: 0.8, strafe: 0.45, yaw: 0.8 },
      { id: 'drive-starboard', health: 1, forward: 1, reverse: 0.8, strafe: 0.45, yaw: 0.8 },
    ],
  },
});
source.state.playerId = player.id;

const saved = source.save.serialize('sg02-dynamic');
assert.equal(saved.version, CURRENT_VERSION, 'SG-02 dynamic saves should use the current save schema');
assert.equal(saved.data.settings.gameplay.physicsBackend, 'rapier-dynamic', 'save should preserve SG-02 dynamic backend selection');
assert.equal(saved.data.entities.player.angVel, 0.73, 'save should persist dynamic body yaw-rate');
assert.equal(saved.data.entities.player.physicsBody.revision, 5, 'save should persist dynamic body schema revision');
assert.equal(saved.data.entities.player.physicsBody.thrusters[0].health, 0.625, 'save should persist thruster damage state');

const restored = makeHarness(0x9999);
const ok = restored.save.loadEnvelope(saved, 'sg02-dynamic');
assert.equal(ok, true, 'SG-02 dynamic save envelope should load');
assert.equal(restored.state.settings.gameplay.physicsBackend, 'rapier-dynamic', 'load should not downgrade SG-02 dynamic backend');

const restoredPlayer = restored.state.entities.get(restored.state.playerId);
assert(restoredPlayer, 'load should restore a player entity');
assert.equal(restoredPlayer.pos.x, 47, 'load should restore player x after sector re-entry');
assert.equal(restoredPlayer.pos.z, -12, 'load should restore player z after sector re-entry');
assert.equal(restoredPlayer.vel.x, 12, 'load should restore player velocity after sector re-entry');
assert.equal(restoredPlayer.rot, 0.4, 'load should restore player heading after sector re-entry');
assert.equal(restoredPlayer.angVel, 0.73, 'load should restore player yaw-rate after sector re-entry');
// Retain the old 64 t record as the control. Reload takes both mass and yaw
// inertia from today's fitted hull, while keeping motion and thruster damage.
const fitted = makeShipEntitySpec('ship_kestrel', {
  isPlayer: true, player: source.state.player, fittings: source.state.player.ownedShips[0].fittings,
});
assert.equal(saved.data.entities.player.physicsBody.mass, 64, 'the stale mass should be present in the save');
assert.notEqual(fitted.mass, saved.data.entities.player.physicsBody.mass, 'the test needs a stale record');
assert.equal(restoredPlayer.mass, fitted.mass, 'restore the mass of the fitted Kestrel');
assert.equal(restoredPlayer.physicsBody.mass, fitted.mass, 'the solver and ship should carry the same load');
assert.equal(restoredPlayer.physicsBody.inertiaY, fitted.flightModel.inertia, 'restore yaw inertia from the same fit');
assert.equal(restoredPlayer.physicsBody.thrusters[0].health, 0.625, 'load should restore dynamic thruster health');

const physicsRuntime = Object.create(physics);
const physicsHelpers = {};
physicsRuntime.init({ state: restored.state, bus: restored.bus, helpers: physicsHelpers, registry: restored.registry });
physicsRuntime.update(DT, restored.state);
await physicsRuntime._sg02Init;
assert(physicsRuntime._sg02, 'loaded rapier-dynamic state should initialize the SG-02 body owner');
physicsRuntime.update(0, restored.state);
const restoredBodyRecord = physicsRuntime._sg02.records.get(restoredPlayer.id);
assert(restoredBodyRecord, 'SG-02 body owner should create a body for the restored player');
assert(Math.abs(restoredBodyRecord.body.mass() - fitted.mass) < 1e-4, 'Rapier must see the fitted mass before the next impulse');
assert(Math.abs(restoredBodyRecord.body.angvel().y + 0.73) < 1e-6, 'SG-02 body owner should seed from saved yaw-rate');

const rotBeforeStep = restoredPlayer.rot;
physicsRuntime.update(DT, restored.state);
assert.equal(restored.state.physicsRuntime.diagnostics.backend, 'rapier-dynamic', 'physics diagnostics should stay on SG-02 dynamic backend');
assert.equal(restored.state.physicsRuntime.diagnostics.sg02Ready, true, 'physics diagnostics should report SG-02 ready after reload');
assert(restoredPlayer.angVel > 0 && restoredPlayer.angVel <= 0.73 + 1e-6, 'SG-02 body owner should preserve yaw-rate direction after damping');
assert(restoredPlayer.rot > rotBeforeStep, 'SG-02 body owner should advance heading from saved yaw-rate');

physicsRuntime._disableSg02DynamicAuthority();
source.dispose();
restored.dispose();

console.log('SG-02 save/reload checks OK');
