import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createBus } from '../src/core/eventBus.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { readRecentImpulseProvenance, resolveWeaponImpulseForHit } from '../src/combat/impulseKernel.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { WEAPONS } from '../src/data/weapons.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const hull = (id, team, hp = 30) => ({
  id, type: 'ship', alive: true, team, factionId: `faction_test_${team}`,
  pos: { x: id * 100, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 12, mass: 16,
  hull: hp, hullMax: hp, armorHp: 0, armorMax: 0, armorFlat: 0, shield: 0, shieldMax: 0,
  cap: 100, capMax: 100, capRegen: 5, flags: {}, lastDamageT: -1e9,
  data: { runCohort: SURVIVAL_COHORT_TAG, derived: { damageReductionMult: 1 },
    combatProfileId: 'combat_profile_standard_ship', intent: { fire: false, moveX: 0, moveZ: 0 } },
});

test('a Tumbler bank shot keeps player credit and joins the physics multi-kill', () => {
  const flags = { weaponImpulseConsequences: COMBAT_FLAGS.weaponImpulseConsequences, tumbleFling: COMBAT_FLAGS.tumbleFling };
  Object.assign(COMBAT_FLAGS, { weaponImpulseConsequences: true, tumbleFling: true });
  const state = createGameState(9);
  state.mode = 'flight'; state.tick = 100; state.simTime = 100 / 60;
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  state.run.phase = 'active'; state.run.wave = 3;
  const player = { ...hull(1, 0, 500), isPlayer: true };
  const flung = hull(2, 1, 5000);
  const wall = { id: 3, type: 'asteroid', alive: true, pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, radius: 40, mass: 5000, hull: 4000, hullMax: 4000, data: {}, flags: {} };
  const targets = [hull(4, 1, 1), hull(5, 1, 1), hull(6, 1, 1)];
  const entities = [player, flung, wall, ...targets];
  state.entities = new Map(entities.map(e => [e.id, e])); state.entityList = entities; state.playerId = player.id;
  const bus = createBus(); const helpers = { combatPhysics: { applyImpulse: () => true } };
  const combatSystem = Object.create(combat); const collisions = Object.create(collisionConsequences);
  const tumble = Object.create(tumbleStates); const juice = Object.create(swarmJuice);
  const registry = { get: name => name === 'combat' ? combatSystem : null };
  const ctx = { state, bus, helpers, registry };
  const kills = []; const words = []; const pops = [];
  bus.on('entity:killed', p => kills.push(p)); bus.on('swarm:word', p => words.push(p)); bus.on('swarm:killPopup', p => pops.push(p));
  try {
    combatSystem.init(ctx); tumble.init(ctx); collisions.init(ctx); juice.init(ctx);
    noteSwarmPilotAction(state); // The pilot pulled the trigger.
    const def = WEAPONS.find(w => w.id === 'wpn_tumbler_m');
    const impulse = resolveWeaponImpulseForHit(def, def.dmg);
    const packet = scalarHitToDamagePacket({ damage: def.dmg, damageType: def.damageType, pos: flung.pos,
      impulse: { magnitude: impulse.magnitude }, tumbleTorque: impulse.tumbleTorque,
      source: { kind: 'weapon', weaponId: def.id, impulseProvenance: impulse.provenance } });
    combatSystem.kernel.routeDamage({ attackerId: player.id, targetId: flung.id, packet, origin: { kind: 'weapon', id: def.id } });
    assert.equal(readRecentImpulseProvenance(flung, state.tick)?.tag, def.impulseProvenance);
    state.tick++; state.simTime += 1 / 60; combatSystem.kernel.prePhysics(1 / 60); tumble.update(1 / 60, state);
    const impact = (other, closing) => bus.emit('physics:impact', { consequenceKernelVersion: 1,
      aId: flung.id, bId: other.id, impulse: 16 * closing, dp: 16 * closing, tick: state.tick,
      pos: { x: other.pos.x, z: 0 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: closing });
    impact(wall, 40);
    for (const target of targets) { state.tick++; state.simTime += 1 / 60; combatSystem.kernel.prePhysics(1 / 60); impact(target, 150); }
    state.tick++; state.simTime += 1 / 60; combatSystem.kernel.prePhysics(1 / 60);
    assert.deepEqual(kills.filter(k => targets.some(t => t.id === k.id)).map(k => k.killerId), [player.id, player.id, player.id]);
    assert.deepEqual(pops.map(p => p.cause), ['collision', 'collision', 'collision']);
    state.tick++; state.simTime += 1 / 60; juice.update(1 / 60, state);
    assert.deepEqual(words.filter(w => w.kind === 'multi').map(w => w.word), ['Pile-up 3']);
  } finally {
    juice.destroy(); collisions.destroy(); tumble.destroy(); Object.assign(COMBAT_FLAGS, flags);
  }
});






