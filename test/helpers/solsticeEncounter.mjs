import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../../src/core/sim.js';
import { physics } from '../../src/core/physics.js';
import { actions } from '../../src/systems/actions.js';
import { combat } from '../../src/systems/combat.js';
import { cargo } from '../../src/systems/cargo.js';
import { isAttachable } from '../../src/systems/tetherGameplay.js';
import { solstice, SOLSTICE_GLOBAL_ANCHOR as home } from '../../src/systems/solstice.js';
import { SOLSTICE as C } from '../../src/data/solstice.js';
import { prismFocalGoal, playerOwnsPrismTether } from '../../src/characters/solsticeRules.js';

export async function lantern(t) {
  const sim = createSimulation({ seed: 4242, systems: [actions, solstice, physics, combat, cargo] });
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  state.run.kind = 'adventure';
  state.world.currentSectorId = C.sectorId;
  const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0,
    pos: { x: home.x + 250, z: home.z }, radius: 4, mass: 180, hull: 100, hullMax: 100,
    physicsBody: { shape: 'ball', radius: 4, mass: 180, dynamic: true, material: 'ship', useMeasuredSkin: false } });
  state.playerId = player.id;
  const system = registry.get('solstice'), world = registry.get('physics');
  const lines = registry.get('actions').kernel.attachments;
  t.after(() => { world._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.ok(await world.prepareBackend(state));
  sim.step();
  const core = system._core();
  assert.ok(core);
  let seq = 0;
  const hail = () => bus.emit('scan:pulse', { source: 'player-scanner', scannerId: player.id,
    seq: ++seq, pos: { x: player.pos.x, z: player.pos.z }, radius: 350 });
  const crystals = () => state.entityList.filter(e => e.alive && e.type === 'pickup' && e.name === 'Resonant Light Crystal');
  function seat(x, z) {
    player.pos.set(x, 0, z);
    player.vel.set(0, 0, 0);
    world._sg02.resyncEntityPose(player);
  }
  function tow(index) {
    const prism = system._prisms[index];
    // Start each pass beyond the beam's tracking range, leading the moving node.
    // The Massline and Rapier move the prism throughout the tow.
    const goal = prismFocalGoal(index, core.data.solsticePose.beamAngle + 0.25, core.pos);
    const dx = goal.x - prism.pos.x, dz = goal.z - prism.pos.z;
    const reach = 245 / Math.hypot(dx, dz);
    seat(prism.pos.x + dx * reach, prism.pos.z + dz * reach);
    assert.ok(isAttachable(prism, player.id, state));
    const result = lines.create({ defId: 'tether_standard', ownerId: player.id, targetId: prism.id,
      sourceWorld: { ...player.pos }, targetWorld: { ...prism.pos } });
    assert.ok(result.ok, result.reason);
    const id = result.attachment.id;
    assert.ok(playerOwnsPrismTether(state, prism));
    for (let i = 0; i < 180 && !prism.data.solsticePose.aligned; i++) {
      assert.ok(lines.reel(id, -45 * SIM_DT, 18).ok);
      sim.step();
    }
    assert.ok(prism.data.solsticePose.aligned, 'prism ' + index + ' reached its node on the line');
    assert.ok(lines.cut(id, player.id, 'tether_cut').ok);
    assert.equal(playerOwnsPrismTether(state, prism), false);
  }
  return { sim, state, bus, system, core, player, hail, seat, tow, crystals };
}
