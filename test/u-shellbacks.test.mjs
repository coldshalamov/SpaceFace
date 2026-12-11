import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { combat } from '../src/systems/combat.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ALIEN_SITES } from '../src/data/alienEcology.js';
import { handleAlienEcologyEvent, materializeAlienEcology, tickAlienEcology } from '../src/systems/alienEcology.js';
import { buildFaunaMesh } from '../src/render/faunaVisuals.js';
import { buildWeaponDamagePacket } from '../src/systems/weapons.js';
import { WEAPONS } from '../src/data/weapons.js';
import { readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';

const dt = 1 / 60;
test('the site casts a grazer which curls on combat damage, moves as a body, and uncurls', async () => {
  const previousImpulse = COMBAT_FLAGS.weaponImpulseConsequences;
  COMBAT_FLAGS.weaponImpulseConsequences = true; // production runtime profile
  const sim = createSimulation({ seed: 47, systems: [combat], updateOrder: [] });
  const state = sim.state;
  state.mode = 'flight'; state.simTime = 100;
  const site = ALIEN_SITES.empty_skin;
  state.world.currentSectorId = site.sectorId;
  const player = sim.helpers.spawnEntity({ type: 'ship', isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, hull: 100, collides: true, data: {} });
  state.playerId = player.id;
  const native = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: dt });
  sim.helpers.combatPhysics = native;
  const world = { state, bus: sim.bus, helpers: sim.helpers, registry: sim.registry,
    _toGlobal: p => ({ ...p }), _toLocal: p => ({ ...p }), active: { dressing: [], pois: [] } };
  sim.bus.on('combat:damage', p => handleAlienEcologyEvent(world, 'combat:damage', p));
  try {
    materializeAlienEcology(world, { id: site.sectorId }, world.active, [site]);
    const animal = state.entityList.find(e => e.data?.ecology?.speciesId === 'shellback');
    assert.ok(animal);
    assert.equal(animal.data.ecology.shellbackUntil, undefined);
    const mesh = buildFaunaMesh(animal);
    assert.ok(mesh && mesh.name === 'SF_Fauna_shellback');
    native.syncFromEntities(state.entityList);
    for (let i = 0; i < 4; i++) { state.tick++; state.simTime += dt; native.step(dt, state.tick); native.syncFromEntities(state.entityList); }
    const kernel = getCombatKernel(sim.registry.ctx);
    const gun = WEAPONS.find(w => w.id === 'wpn_railgun_m');
    const packet = buildWeaponDamagePacket({ defId: gun.id }, gun, 4, gun.damageType);
    packet.flags = { ...packet.flags, allowAnyTarget: true };
    packet.hit = { pos: { ...animal.pos }, approach: { x: 1, z: 0 }, normal: { x: -1, z: 0 } };
    const before = { ...animal.pos };
    const hit = kernel.routeDamage({ attackerId: player.id, targetId: animal.id, packet,
      origin: { kind: 'weapon', id: gun.id, weaponId: gun.id } });
    assert.ok(hit.ok);
    assert.equal(hit.impulseApplied, true, JSON.stringify({ packet: hit.packet, flags: state.settings?.gameplay }));
    assert.equal(animal.alive, true, `hull after hit: ${animal.hull}`);
    assert.ok(animal.data.ecology.shellbackUntil > state.simTime);
    mesh.userData.updateAuthoredMotion(animal);
    assert.equal(mesh.userData.shellbackParts.curled.visible, true);
    native.syncFromEntities(state.entityList);
    assert.ok(native.records.has(animal.id), `native body missing: ${JSON.stringify(animal.physicsBody)}`);
    assert.equal(readRecentImpulseProvenance(animal, state.tick)?.actorId, player.id);
    const victim = sim.helpers.spawnEntity({ type: 'ship', team: 1, pos: { x: animal.pos.x + 25, z: animal.pos.z },
      vel: { x: 0, z: 0 }, radius: 8, mass: 20, hull: 100, hullMax: 100, collides: true, data: {} });
    const consequences = Object.create(collisionConsequences);
    consequences.init(sim.registry.ctx);
    let credit = null;
    const off = sim.bus.on('combat:damage', p => { if (p.targetId === victim.id) credit = p.attackerId; });
    sim.bus.emit('physics:impact', { consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
      aId: animal.id, bId: victim.id, dp: 800, impulse: 800,
      pos: { ...victim.pos }, normal: { x: 1, z: 0 } });
    assert.equal(credit, player.id, 'collision damage follows the gun owner');
    off(); consequences.destroy();
    sim.helpers.removeEntity(victim.id, { immediate: true });
    for (let i = 0; i < 30; i++) { state.tick++; state.simTime += dt; native.step(dt, state.tick); }
    assert.ok(Math.hypot(animal.pos.x - before.x, animal.pos.z - before.z) > 1);
    const tether = Object.create(tetherGameplay);
    tether.init(sim.registry.ctx);
    player.pos.x = animal.pos.x - 40; player.pos.z = animal.pos.z;
    Object.assign(state.input, { aimWorld: { x: animal.pos.x, z: animal.pos.z }, aimIntentActive: true,
      autoAim: null, pointerScreen: { x: 0, y: 0, active: true }, moveX: 0, moveZ: 0 });
    for (let i = 0; i < 8; i++) { state.tick++; state.simTime += dt; native.syncFromEntities(state.entityList);
      state.spatialHash.rebuild(state.entityList); tether.update(dt, state); native.step(dt, state.tick); }
    state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
    state.tick++; state.simTime += dt; tether.update(dt, state); native.step(dt, state.tick);
    state.input.actions.tetherFire = false;
    for (let i = 0; i < 2; i++) { state.tick++; state.simTime += dt; tether.update(dt, state); native.step(dt, state.tick); }
    assert.equal(state.player.tether.targetId, animal.id);
    const roped = { ...animal.pos };
    for (let i = 0; i < 90; i++) {
      state.tick++; state.simTime += dt;
      native.syncFromEntities(state.entityList);
      native.applyImpulse({ entityId: player.id, impulse: { x: -80, y: 0, z: 0 } });
      state.spatialHash.rebuild(state.entityList); tether.update(dt, state);
      native.step(dt, state.tick); kernel.attachments.updateTelemetryAndBreak();
    }
    assert.ok(Math.hypot(animal.pos.x - roped.x, animal.pos.z - roped.z) > 1, 'the Line pulls the body');
    state.simTime = animal.data.ecology.shellbackUntil + dt;
    tickAlienEcology(world, dt);
    assert.equal(animal.data.ecology.shellbackUntil, 0);
  } finally { sim.dispose(); COMBAT_FLAGS.weaponImpulseConsequences = previousImpulse; }
});
