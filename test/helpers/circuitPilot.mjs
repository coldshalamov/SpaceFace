import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { physics } from '../../src/core/physics.js';
import { writePhysicsControl } from '../../src/core/physicsAuthority.js';
import { ships, makeShipEntitySpec } from '../../src/systems/ships.js';
import { combat } from '../../src/systems/combat.js';
import { collisionConsequences } from '../../src/systems/collisionConsequences.js';
import { economy } from '../../src/systems/economy.js';
import { save } from '../../src/save/saveSystem.js';
import { scanner } from '../../src/systems/scanner.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { world } from '../../src/systems/world.js';
import { getCombatKernel } from '../../src/combat/kernel.js';
import { createCounterweightCircuitSystem } from '../../src/features/counterweightCircuit/runtime.js';
import { venueAnchorGlobal } from '../../src/features/counterweightCircuit/physical.js';
import { VENUE_SECTOR_ID } from '../../src/features/counterweightCircuit/definition.js';

export const DT = 1 / 60;
const okay = (r) => assert.equal(r?.ok, true, r?.reason || JSON.stringify(r));

export async function fixture({ seed = 8206, playerX = 40, withSave = false } = {}) {
  const circuit = createCounterweightCircuitSystem();
  const sim = createSimulation({
    seed,
    systems: [ships, economy, physics, combat, collisionConsequences, scanner, tetherGameplay, ...(withSave ? [save] : []), circuit],
  });
  const s = sim.state;
  s.mode = 'flight';
  s.world.currentSectorId = VENUE_SECTOR_ID;
  s.input.actions ||= {};
  s.settings.gameplay.physicsBackend = 'rapier-dynamic';
  s.ui.docked = false;
  const anchor = venueAnchorGlobal();
  sim.registry.get('ships').newGame();
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: s.player,
    pos: { x: anchor.x + playerX, z: anchor.z }, fittings: [],
  }));
  s.playerId = player.id;
  const owner = sim.registry.get('counterweightCircuit');
  const native = sim.registry.get('physics');
  const kernel = getCombatKernel(owner.ctx);
  const offers = [];
  sim.bus.on('counterweightCircuit:offer', (o) => offers.push(o));
  // The game keeps the solver's origin near the pilot. Without this the venue sits 20 km out,
  // where float32 poses round slow drift away and a load cannot settle.
  const rebase = () => world._tickFrameOrigin.call({ bus: sim.bus }, s);
  function tick(count = 1, control = null) {
    for (let i = 0; i < count; i++) {
      s.tick++; s.simTime = s.tick * DT;
      if (control) control();
      rebase();
      native.update(DT, s);
      sim.registry.get('combat').update(DT, s);
      sim.registry.get('collisionConsequences').update(DT, s);
      sim.registry.get('tetherGameplay').update(DT, s);
      owner.update(DT, s);
    }
  }
  rebase();
  await native.prepareBackend(s);
  native.update(DT, s);
  tick(3);
  const row = () => s.world.counterweightCircuit;
  const attach = (entity) => {
    const r = kernel.attachments.create({
      defId: 'tether_standard', ownerId: player.id, targetId: entity.id,
      sourceWorld: { ...player.pos }, targetWorld: { ...entity.pos },
    });
    okay(r);
    return r.attachment;
  };
  const near = (entity, dx = 30, dz = 0) => {
    player.pos.set(entity.pos.x + dx, 0, entity.pos.z + dz);
    player.vel.set(0, 0, 0);
    native.update(DT, s);
  };
  const acceptPresentation = () => {
    const attempt = owner._attempt(), admission = s.counterweightCircuitView.admission;
    tick(3);
    sim.bus.emit('counterweightCircuit:presentationReady', { attemptId: attempt.attemptId,
      generation: admission.generation, bodies: admission.bodies.map(({ id, generation }) => ({ id, generation })) });
    tick(1);
    assert.equal(attempt.admissionPending, false, 'fixture supplies a presentation receipt after native admission');
  };
  return { sim, s, owner, native, kernel, player, tick, row, attach, near, offers, anchor, acceptPresentation };
}

export function drivePilot(body, goal, { speed = 7, accel = 5 } = {}) {
  const dx = goal.x - body.pos.x, dz = goal.z - body.pos.z, distance = Math.hypot(dx, dz);
  const desired = Math.min(speed, distance * 1.2, Math.sqrt(2 * accel * distance));
  const ax = (dx / Math.max(distance, .001) * desired - body.vel.x) * 2;
  const az = (dz / Math.max(distance, .001) * desired - body.vel.z) * 2;
  const scale = Math.min(1, accel / Math.max(.001, Math.hypot(ax, az)));
  writePhysicsControl(body, { source: 'counterweight-integrated-test',
    force: { x: ax * scale * body.mass, y: 0, z: az * scale * body.mass },
    torque: { x: 0, y: -body.angVel * (body.physicsBody?.inertiaY || body.mass) * 4, z: 0 }, maxSpeed: speed });
}
