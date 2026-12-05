// R13-1 bowling kills: a hull thrown on the Line strikes another hull
// under the same terrain crumple law a thrown rock gives. One law, not a multiplier: the struck
// hull reads the pre-solve closing speed through TERRAIN_CRUMPLE_LAW, the club keeps only its
// bounded recoil packet (masslineImpactDamage) and flies on to the next packmate, and combat's
// 1/1600 whip packet stands aside for hull-on-hull so the verdict is not paid twice.
//
// Headless and event-level: the real collision owner, whip observer, recoil owner, combat kernel,
// run session and Swarm rewards are wired on one bus. The contacts are driven by hand — each
// carries the closing speed the solver would publish — because the club's post-contact speed is
// the solver's business, not this law's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import {
  applyFeatureConfigToMaps, COMBAT_FLAGS, MASSLINE2_FLAGS, PRODUCTION_FEATURES,
  restoreFeatureMaps, snapshotFeatureMaps,
} from '../src/data/featureFlags.js';
import { SHIPS } from '../src/data/ships.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards, swarmKillClass, killXpFor, SWARM_ROOM_KILL_PAY } from '../src/systems/survivalRewards.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

const WASP = SHIPS.find((s) => s.id === 'ship_wasp');
const PLAYER_ID = 1;
const CLUB_ID = 10;
const FIRST_ID = 11;
const SECOND_ID = 12;

function wasp(id, x) {
  return {
    id, type: 'ship', alive: true, team: 1, factionId: 'faction_swarm',
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 6, mass: WASP.mass,
    hull: WASP.hull, hullMax: WASP.hull, shield: WASP.shield, shieldMax: WASP.shield,
    armorHp: 0, armorMax: 0, armorFlat: 0, flags: {},
    data: {
      level: 1, runCohort: 'survival', rewardEligible: true, threatClass: 'fodder',
      shipClass: 'fighter', derived: { damageReductionMult: 1 },
    },
  };
}

// One Swarm room: player, a Wasp on the Line (the club) and two calm Wasps in its path.
function room() {
  const previousFlags = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  Object.assign(COMBAT_FLAGS, { weaponImpulseConsequences: true, whipDamage: true });
  Object.assign(MASSLINE2_FLAGS, { enabled: true, impactDamage: true });
  const state = createGameState(4242);
  const bus = createBus();
  state.mode = 'flight';
  state.playerId = PLAYER_ID;
  state.tick = 60;
  state.simTime = 1;
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true, team: 0, pos: { x: -200, z: 0 },
    vel: { x: 0, z: 0 }, radius: 8, mass: 20, hull: 100, hullMax: 100, flags: {}, data: {},
  };
  const club = wasp(CLUB_ID, -60);
  const first = wasp(FIRST_ID, 0);
  const second = wasp(SECOND_ID, 60);
  for (const e of [player, club, first, second]) {
    state.entities.set(e.id, e);
    state.entityList.push(e);
  }
  state.player = {
    ...(state.player || {}),
    tether: { active: true, targetId: club.id, phase: 'loaded' },
    masslineImpacts: { tracking: false, slung: false, massId: null, impacts: [], latest: null },
  };
  const combatSystem = Object.create(combat);
  const session = Object.create(runSession);
  const rewards = Object.create(survivalRewards);
  const consequences = Object.create(collisionConsequences);
  const observer = Object.create(masslineImpacts);
  const recoil = Object.create(masslineImpactDamage);
  const registry = { get: (name) => (name === 'combat' ? combatSystem : null) };
  session.init({ state, bus });
  rewards.init({ state, bus });
  combatSystem.init({ state, bus, helpers: {}, registry });
  combatSystem.ensureKernel();
  consequences.init({ state, bus, registry, helpers: {} });
  observer.init({ state, bus, registry });
  recoil.init({ state, bus, registry });
  const kills = [];
  const awards = [];
  bus.on('entity:killed', (k) => kills.push(k));
  bus.on('run:awarded', (a) => awards.push(a));
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core' });
  for (const nextPhase of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase });
  }
  noteSwarmPilotAction(state);
  assert.equal(state.run.phase, 'active');

  // Latch, then release the club at `speed` straight down the line: the observer arms its sling
  // and the throw leaves the rope's own record on the club (tumbleStates' release record).
  observer.update(1 / 60, state);
  const release = (speed) => {
    state.tick += 1;
    state.simTime = state.tick / 60;
    club.vel.x = speed;
    state.player.tether = { active: false, targetId: null, phase: 'idle' };
    recordImpulseProvenance(club, {
      actorId: PLAYER_ID, weaponId: 'massline', tag: 'massline_throw',
      appliedTick: state.tick, magnitude: speed * club.mass,
    });
    observer.update(1 / 60, state);
    bus.flush();
    assert.equal(state.player.masslineImpacts.slung, true, 'the released club is the player\'s sling');
  };

  // One contact: the club touches `victim` at `closingSpeed`. Physics publishes first; the whip
  // observer reads the same overlap on its own update and claims the contact.
  const strike = (victim, closingSpeed) => {
    state.tick += 20;
    state.simTime = state.tick / 60;
    club.pos.x = victim.pos.x - 11;
    club.vel.x = closingSpeed;
    victim.vel.x = 0;
    const exchanged = Math.min(club.mass, victim.mass) * Math.min(40, closingSpeed / 2);
    bus.emit('physics:impact', {
      consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
      aId: club.id, bId: victim.id, dp: exchanged, impulse: exchanged,
      preSolveClosingSpeed: closingSpeed,
      pos: { x: victim.pos.x - 5.5, z: 0 }, normal: { x: 1, z: 0 },
    });
    observer.update(1 / 60, state);
    bus.flush();
  };

  const dispose = () => {
    combatSystem.kernel?.dispose?.();
    recoil.destroy();
    consequences.destroy();
    rewards.destroy();
    session.destroy();
    restoreFeatureMaps(previousFlags);
  };
  return { state, bus, club, first, second, kills, awards, release, strike, dispose, combatSystem };
}

test('a Wasp thrown at 70 WU/s bowls two calm Wasps in line and both kills pay as room kills', () => {
  const r = room();
  try {
    r.release(70);
    r.strike(r.first, 70);
    assert.equal(r.state.player.masslineImpacts.latest?.rating, 'solid', 'the Line calls it a solid hit');
    assert.equal(r.first.alive, false, 'the first Wasp in line is crushed by the thrown hull');
    assert.notEqual(r.club.alive, false, 'the club survives the first hit');
    const clubLeft = r.club.hull + r.club.shield;
    assert.ok(clubLeft >= WASP.hull + WASP.shield - 10,
      `the club pays only its bounded recoil (${WASP.hull + WASP.shield - clubLeft} lost)`);

    r.strike(r.second, 64);
    assert.equal(r.second.alive, false, 'the club flies on and crushes the next packmate');

    const victims = r.kills.filter((k) => k.id === FIRST_ID || k.id === SECOND_ID);
    assert.equal(victims.length, 2);
    for (const k of victims) {
      assert.equal(k.killerId, PLAYER_ID, 'each kill is the player\'s');
      assert.equal(swarmKillClass(k, r.state.entities.get(k.id), r.state), 'room',
        'the harness classes a bowling kill the way the run pays it');
    }
    const pay = Math.round(killXpFor(1) * SWARM_ROOM_KILL_PAY);
    assert.equal(r.awards.length, 2, 'one award per bowled Wasp');
    for (const award of r.awards) {
      assert.equal(award.xp, pay, `a bowling kill pays the room rate (${pay} xp, 2.5x of ${killXpFor(1)})`);
    }
  } finally { r.dispose(); }
});

test('a 40 WU/s contact is a glance under the ordinary craft law and kills nothing', () => {
  const r = room();
  try {
    r.release(40);
    r.strike(r.first, 40);
    assert.equal(r.state.player.masslineImpacts.latest?.rating, 'glance');
    assert.notEqual(r.first.alive, false, 'a sub-solid glance does not kill');
    assert.notEqual(r.club.alive, false);
    assert.equal(r.kills.length, 0);
  } finally { r.dispose(); }
});

test('a heavy is moving terrain to the thrown light: the club crumples, the heavy takes one bounded crumple reading', () => {
  const r = room();
  try {
    // An Atlas-class hull sits in the line instead of a calm Wasp.
    Object.assign(r.first, { mass: 200, hull: 2000, hullMax: 2000, shield: 0, shieldMax: 0 });
    r.release(70);
    r.strike(r.first, 70);
    assert.equal(r.club.alive, false, 'the thrown light meets the heavy as terrain and crumples (PQ-140.01)');
    assert.equal(r.first.alive !== false, true, 'a thrown light does not crush a heavy');
    const heavyLoss = 2000 - (r.first.hull + r.first.shield);
    assert.ok(heavyLoss > 0, 'the heavy feels the slam — the one terrain crumple reading, not zero');
    assert.ok(heavyLoss < 200,
      `the heavy's reading stays mass-anchored and bounded (${heavyLoss.toFixed(1)} of 2000), no double packet`);
    const clubKill = r.kills.find((k) => k.id === CLUB_ID);
    assert.equal(clubKill?.killerId, PLAYER_ID, 'the thrown hull the player sent into the heavy is the player\'s kill');
  } finally { r.dispose(); }
});

test('a press kill with player provenance classes as a room kill; gun and unowned kills class their own way', () => {
  const r = room();
  try {
    const victim = r.first;
    // The player shoved it into the press: a gun record on the body, the jaws take the hull.
    recordImpulseProvenance(victim, {
      actorId: PLAYER_ID, weaponId: 'wpn_concussion_cannon_m', tag: 'concussion_blast',
      appliedTick: r.state.tick, magnitude: 900,
    });
    const packet = scalarHitToDamagePacket({
      damage: 10000, damageType: 'kinetic', pos: { x: victim.pos.x, z: 0 },
      source: { kind: 'crusher_jaws', hullId: 'crusher' },
    });
    packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
    r.combatSystem.kernel.routeDamage({
      attackerId: PLAYER_ID, targetId: victim.id, packet,
      origin: { kind: 'crusher_jaws', id: 'crusher' },
    });
    assert.equal(victim.alive, false, 'the press crushes the hull');
    const kill = r.kills.find((k) => k.id === victim.id);
    assert.equal(kill.cause, 'crusher', 'the kill names the press');
    assert.equal(swarmKillClass(kill, victim, r.state), 'room');

    // A gun kill stays a gun kill, and nobody's kill is nobody's.
    assert.equal(swarmKillClass({ id: 99, type: 'ship', killerId: PLAYER_ID }, null, r.state), 'gun');
    assert.equal(swarmKillClass({ id: 98, type: 'ship', killerId: 77 }, null, r.state), 'unowned');
  } finally { r.dispose(); }
});
