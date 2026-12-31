import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { updateAdventureArenaSites } from '../src/systems/adventureArenaSites.js';
import { ARC_COIL, HAZARD_TOTEM_TAG } from '../src/data/hazardTotems.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';

const forge = (x, z) => sectorLocalToGlobalForSector({ x, z }, 'sector_vesta_forge');

function fixture(t) {
  const sim = createSimulation({ seed: 11, systems: [survivalArena] });
  t.after(() => sim.dispose());
  const { state, bus, helpers } = sim;
  helpers.combatPhysics = { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true };
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_vesta_forge';
  const player = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: forge(-1300, 720),
    vel: { x: 0, z: 0 }, radius: 14, mass: 36, hull: 300, hullMax: 300 });
  state.playerId = player.id;
  const arena = sim.registry.get('survivalArena');
  const tick = () => { state.tick++; state.simTime += SIM_DT; updateAdventureArenaSites(state, bus, SIM_DT, helpers); arena.update(SIM_DT, state); };
  const coils = () => state.entityList.filter((e) => e.alive !== false && e.data?.[HAZARD_TOTEM_TAG] === 'arc');
  return { sim, state, bus, player, tick, coils };
}

test('the Forge site creates one persistent coil only on entry, never in Helios', (t) => {
  const h = fixture(t);
  h.tick();
  assert.equal(h.coils().length, 0);
  h.state.world.currentSectorId = 'sector_helios_prime';
  h.player.pos = { x: -480, z: 720 };
  h.tick();
  assert.equal(h.coils().length, 0);
  h.state.world.currentSectorId = 'sector_vesta_forge';
  h.tick();
  assert.equal(h.coils().length, 0, 'a local chart coordinate cannot create a coil in open space');
  h.player.pos = forge(-480, 720);
  h.tick();
  const [coil] = h.coils();
  assert.ok(coil);
  assert.equal(coil.data.hazardTotemSpot, 'arc_yard');
  assert.deepEqual({ x: coil.pos.x, z: coil.pos.z }, { x: -260, z: 17204 });
  h.player.pos.x += 800;
  h.tick();
  h.player.pos.x -= 800;
  h.tick();
  assert.deepEqual(h.coils(), [coil]);
  h.bus.emit('save:loaded', {});
  h.tick();
  assert.deepEqual(h.coils(), [coil], 'loading at the site reuses its existing coil');
});

test('the Adventure coil accepts the real Line and charges in open space', (t) => {
  const h = fixture(t);
  h.player.pos = forge(-480, 720);
  h.tick();
  const [coil] = h.coils();
  const modes = [];
  h.bus.on('hazard:totemMode', (event) => modes.push(event));
  const kernel = getCombatKernel(h.sim.registry.ctx);
  const line = kernel.attachments.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: coil.id });
  assert.equal(line.ok, true, line.reason);
  h.tick();
  assert.ok(modes.some((event) => event.coilId === coil.id && event.mode === 'charged' && event.latched));
  assert.equal(coil.physicsBody.dynamic, true);
  assert.equal(coil.physicsBody.mass, ARC_COIL.mass, 'the yard has the same tow as the Foundry');
});

test('the yard coil moves on the Line under Adventure Rapier physics', async (t) => {
  const { createAuthoritativeRuntime } = await import('../src/runtime/createAuthoritativeRuntime.js');
  const { makeShipEntitySpec } = await import('../src/systems/ships.js');
  const { steer, DT } = await import('./helpers/foundryHallRuntime.mjs');
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 11 });
  t.after(() => runtime.dispose());
  const { state, bus } = runtime;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const input = runtime.getSystem('input');
  if (input) input.update = () => {};
  state.input.actions = { brake: false, boost: false, fire: false, tetherFire: false, tetherCut: false };
  state.input.axes = { moveX: 0, moveY: 0, strafe: 0, thrust: 0, turn: 0 };
  const player = runtime.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, player: state.player,
    pos: forge(-330, 820), factionId: 'faction_free' }));
  state.playerId = player.id;
  const world = runtime.getSystem('world');
  world.newGame();
  world.enterSector('sector_vesta_forge', {});
  world.relocatePlayerInSector(forge(-330, 820), { reason: 'yard-coil-test' });
  assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
  updateAdventureArenaSites(state, bus, DT, runtime.ctx?.helpers);
  const coil = state.entityList.find((e) => e.data?.hazardTotemSpot === 'arc_yard');
  assert.ok(coil);
  let latched = false;
  for (let i = 0; i < 300 && !latched; i++) {
    state.input.aimWorld = { ...coil.pos };
    state.input.actions.tetherFire = i % 30 === 0;
    runtime.step(DT);
    state.input.actions.tetherFire = false;
    latched = !!(state.player.tether?.active && state.player.tether.targetId === coil.id);
  }
  assert.ok(latched, 'the actual Line latches the yard coil');
  const from = { ...coil.pos };
  for (let i = 0; i < 180; i++) { steer(state, player, -1, 0); runtime.step(DT); }
  assert.ok(Math.hypot(coil.pos.x - from.x, coil.pos.z - from.z) > 50, 'the coil follows through open space');
});
