// One room-pay verdict: what survivalRewards pays is what the award carries and what the HUD shows.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { combat } from '../src/systems/combat.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards, swarmKillClass } from '../src/systems/survivalRewards.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { awardRoomPay } from '../src/ui/swarmHudLayer.js';
import { earnLine } from '../src/ui/survivalHud.js';
import { WEAPONS } from '../src/data/weapons.js';

function liveVictim(id) {
  return {
    id, type: 'ship', alive: true, team: 1, radius: 10, rot: 0,
    pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, hull: 20, hullMax: 20,
    shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0, flags: {},
    data: { level: 1, runCohort: 'survival', rewardEligible: true, threatClass: 'fodder' },
  };
}

function swarmRun({ withCombat = false } = {}) {
  const state = createGameState(4242), bus = createBus();
  const session = Object.create(runSession), rewards = Object.create(survivalRewards);
  const combatSystem = withCombat ? Object.create(combat) : null;
  state.playerId = 1;
  state.tick = 60;
  state.simTime = 1;
  const player = {
    id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, data: {},
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  session.init({ state, bus });
  rewards.init({ state, bus });
  combatSystem?.init({ state, bus, helpers: {} });
  const awards = [];
  bus.on('run:awarded', (award) => { if (award.reason === 'kill') awards.push(award); });
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core' });
  for (const nextPhase of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase });
  }
  noteSwarmPilotAction(state);
  const add = (victim) => {
    state.entities.set(victim.id, victim);
    state.entityList.push(victim);
    bus.emit('entity:spawned', { entity: victim });
    return victim;
  };
  const kill = (victim, payload) => {
    victim.alive = false;
    bus.emit('entity:killed', { id: victim.id, type: 'ship', pos: { ...victim.pos }, simTime: state.simTime, ...payload });
  };
  return {
    state, bus, awards, add, kill,
    destroy() { combatSystem?.kernel?.dispose(); rewards.destroy(); session.destroy(); },
  };
}

test('a lethal rope whip pays the room, says Rope whip, and the HUD shows the ×2.5 it paid', () => {
  const h = swarmRun({ withCombat: true });
  try {
    const victim = h.add(liveVictim(2));
    h.bus.emit('tether:whipImpact', {
      victimId: victim.id, targetId: 3, rating: 'crushing', momentum: 72000,
      pos: { x: 30, z: 0 }, approach: { x: 1, z: 0 }, normal: { x: -1, z: 0 },
    });
    assert.equal(victim.alive, false);
    assert.equal(h.awards.length, 1);
    const [award] = h.awards;
    assert.equal(award.xp, 8, 'room pay: 3 XP x2.5');
    assert.equal(award.causePhrase, 'Rope whip');
    assert.equal(award.roomPay, 2.5);
    assert.equal(awardRoomPay(award), 2.5);
    assert.match(earnLine(award), /Rope whip/);
  } finally {
    h.destroy();
  }
});

test('an accident nobody earned pays nothing and is nobody\'s room kill', () => {
  const h = swarmRun();
  try {
    const victim = h.add(liveVictim(4));
    const payload = {
      killerId: 9, cause: 'terrain_collision',
      presentation: { cause: 'terrain_collision', surface: 'terrain' },
    };
    victim.alive = false;
    assert.equal(swarmKillClass({ id: victim.id, ...payload }, victim, h.state), 'unowned');
    h.kill(victim, payload);
    assert.equal(h.awards.length, 0, 'an unearned accident never pays XP or score');
    assert.equal(h.state.run.xp, 0);
  } finally {
    h.destroy();
  }
});

test('a gun kill pays x1, names the gun, and never flashes the room badge', () => {
  const h = swarmRun();
  try {
    const victim = h.add(liveVictim(5));
    const gun = WEAPONS.find((w) => w.id === 'wpn_autocannon_s');
    recordImpulseProvenance(victim, {
      actorId: h.state.playerId, weaponId: gun.id, tag: 'small_autocannon_slug', appliedTick: h.state.tick, magnitude: 10,
    });
    const payload = { killerId: h.state.playerId, provenance: { actorId: h.state.playerId, weaponId: gun.id, tag: 'small_autocannon_slug' } };
    victim.alive = false;
    assert.equal(swarmKillClass({ id: victim.id, ...payload }, victim, h.state), 'gun');
    h.kill(victim, payload);
    assert.equal(h.awards.length, 1);
    const [award] = h.awards;
    assert.equal(award.xp, 3);
    assert.equal(award.causePhrase, gun.name);
    assert.equal(award.roomPay, 1);
    assert.equal(awardRoomPay(award), 1);
  } finally {
    h.destroy();
  }
});

test('a Hull Accretion kill paid x2.5 now shows x2.5 (the HUD word list used to miss it)', () => {
  const h = swarmRun();
  try {
    const victim = h.add(liveVictim(6));
    // gyreSnare's own stamp on a stuck core: the pilot's mass, credited as Hull Accretion.
    recordImpulseProvenance(victim, {
      actorId: h.state.playerId, weaponId: 'wpn_hull_accretion', tag: 'hull_accretion',
      appliedTick: h.state.tick, magnitude: 4000,
    });
    const payload = { killerId: h.state.playerId };
    victim.alive = false;
    assert.equal(swarmKillClass({ id: victim.id, ...payload }, victim, h.state), 'room');
    h.kill(victim, payload);
    assert.equal(h.awards.length, 1);
    const [award] = h.awards;
    assert.equal(award.xp, 8, 'paid as a room kill');
    assert.equal(award.causePhrase, 'Hull Accretion');
    assert.equal(award.roomPay, 2.5, 'the award carries the pay the run applied');
    assert.equal(awardRoomPay(award), 2.5, 'the badge reads the paid multiplier, not a word list');
  } finally {
    h.destroy();
  }
});
