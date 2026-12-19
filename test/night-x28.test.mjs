// X28: committed shots and point defense. Expectations are hand-derived from
// the base contracts, traced through their live callers: the staged firing
// adapter and its live flush recheck (src/systems/aiFireIntent.js
// applyAIFiringIntent / recheckStagedAIFiringIntent, flushed by
// src/systems/aiPorts.js clearIneligibleAIFiringSource), the PD target policy
// and recovery charges (src/ai/pdScreen.js applyPdScreenTargetPolicy targets
// via src/systems/aiFireIntent.js, charges via beginPdIntercept), and the
// friendly/optic lane gates (src/ai/fireDiscipline.js). Stands mirror
// pd-screen.test.mjs (live sim) and optic-shelved-lane.test.mjs (gallery).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ContactKind, ObjectiveKind } from '../src/ai/contracts.js';
import { normalizeActivity } from '../src/ai/doctrine.js';
import { OPTIC_SPLINTER_RETURN_REASON } from '../src/ai/fireDiscipline.js';
import { resolvePdCharge, scorePdThreat, selectPdInterceptTarget } from '../src/ai/pdScreen.js';
import { applyAIFiringIntent, recheckStagedAIFiringIntent } from '../src/systems/aiFireIntent.js';
import { compileCeresPrismGallery } from '../src/data/opticStructures.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimulation } from '../src/core/sim.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';

function spawnThreat(sim, x, z, team = 0) {
  return sim.spawn({
    type: 'ship', team, pos: { x, z }, radius: 12, hull: 80, hullMax: 80,
    data: { ai: { passive: team === 2 } },
  });
}

// Live PD stand from pd-screen.test.mjs: ward (0,120), PD escort at origin,
// threat at (120,0), tick 100. PD radius 320 covers the threat (dist 169.7).
function livePdFixture() {
  const sim = createSimulation({ seed: 77, systems: [] });
  const { state } = sim;
  state.mode = 'flight';
  state.tick = 100;
  state.simTime = 700;
  state.world.currentSectorId = 'sector_ceres_belt';
  const ward = sim.spawn({
    type: 'ship', team: 1, pos: { x: 0, z: 120 }, radius: 16, hull: 200, hullMax: 200,
    data: { ai: { squadId: 'sq', encounterRole: 'leader' } },
  });
  state.playerId = ward.id;
  const pd = sim.spawn({
    type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 18, hull: 200, hullMax: 200,
    data: {
      lootTableId: 'pd_screen_escort',
      ai: {
        passive: false,
        squadId: 'sq',
        escortTargetId: ward.id,
        activity: {
          kind: 'screen', reason: 'pd_fixture', anchor: { x: 0, z: 0 },
          leashRadius: 2600, startedTick: 0,
        },
        roe: 'weapons_free',
        motive: 'assigned_interdiction',
        engagementTrigger: 'authorized_hostile_spawn',
        zoneId: 'zone_pd_fixture',
        approachTelegraph: 'engine_flare',
        noFireResponseWindowS: 1,
        combatDoctrineId: 'interceptor_flyby',
      },
      weapons: [{ defId: 'wpn_flak_turret_s', projSpeed: 600 }],
      intent: {},
      combat: {},
    },
  });
  const threat = spawnThreat(sim, 120, 0);
  return { sim, state, ward, pd, threat };
}

function pdDecision(entityId, targetId) {
  return {
    entityId,
    directive: {
      tactic: 'pd_screen',
      objective: {
        kind: ObjectiveKind.SCREEN,
        targetId,
        reason: 'combat_doctrine:interceptor_flyby:strike',
      },
    },
    action: { actionId: 'action_burst' },
    combatDoctrine: { fireWindow: true, doctrineId: 'interceptor_flyby', phase: 'strike' },
  };
}

test('X28a staged commit happy path: one PD charge for the acquisition, flush recheck free', () => {
  const h = livePdFixture();
  const rt = () => h.pd.data.pdScreenRuntime;
  applyAIFiringIntent(pdDecision(h.pd.id, h.threat.id), h.state);
  assert.equal(h.pd.data.intent.fire, true, 'legal PD shot commits');
  assert.equal(h.pd.data.intent.fireBlockReason, null);
  assert.equal(h.pd.data.combat.targetId, h.threat.id);
  // Charge derivation: policy selects the threat (lastTargetId null -> threat),
  // beginPdIntercept spends charge 1 and stamps lastReleaseTick=100
  // (pdScreen.js ensurePdSaturation/beginPdIntercept; aiFireIntent.js policy).
  assert.equal(rt().activeIntercepts, 1);
  assert.equal(rt().lastReleaseTick, 100);
  assert.equal(rt().maxIntercepts, 2);
  assert.equal(rt().recoveryTicks, 45);
  assert.equal(rt().lastTargetId, h.threat.id);
  assert.equal(rt().chargeId, h.ward.id);
  assert.equal(rt().inside, true);
  assert.equal(rt().lastKind, ContactKind.SHIP);
  // Ship-inside score (pdScreen.js scorePdThreat): distCharge =
  // hypot(120,120)=169.7056... -> 500 - 169.7056*0.1 + 0.6*20 - 120*0.01.
  const expected = 500 - Math.hypot(120, 120) * 0.1 + 0.6 * 20 - 120 * 0.01;
  assert.ok(Math.abs(rt().lastScore - expected) < 1e-6, `score ${rt().lastScore} vs ${expected}`);

  // Flush recheck (aiPorts -> recheckStagedAIFiringIntent) re-runs the live
  // gate: same target still selected, so the charge guard
  // (lastTargetId === selected) spends nothing (aiFireIntent.js policy).
  assert.equal(recheckStagedAIFiringIntent(h.pd, h.state), true);
  assert.equal(h.pd.data.intent.fire, true);
  assert.equal(rt().activeIntercepts, 1, 'recheck must not double-charge the same intercept');

  // A fresh same-tick application of the same acquisition is also charge-free.
  applyAIFiringIntent(pdDecision(h.pd.id, h.threat.id), h.state);
  assert.equal(h.pd.data.intent.fire, true);
  assert.equal(rt().activeIntercepts, 1);
});

// --- Plain-ship stand (optic-shelved-lane.test.mjs shapes, kinetic option) ---
const ENERGY = [{ defId: 'wpn_pulse_laser_s', projSpeed: 320 }];
const KINETIC = [{ projSpeed: 320 }];

function ship(id, team, x, z, ai, weapons = ENERGY) {
  return {
    id,
    type: 'ship',
    alive: true,
    occupantGeneration: 1,
    team,
    factionId: team === 1 ? 'faction_reach' : 'faction_free',
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 12,
    mass: 32,
    maxSpeed: 140,
    turnRate: 2.4,
    hull: 100,
    hullMax: 100,
    collides: true,
    data: {
      ...(ai ? { ai } : {}),
      intent: { fire: false },
      combat: {},
      weapons,
    },
  };
}

function combatAI() {
  return {
    squadId: 'gallery_wing',
    doctrine: 'scavenger',
    preferredRole: 'striker',
    passive: false,
    motive: 'assigned_interdiction',
    engagementTrigger: 'authorized_hostile_spawn',
    zoneId: 'zone_ceres_ambush',
    approachTelegraph: 'engine_flare',
    noFireResponseWindowS: 1,
    combatDoctrineId: 'interceptor_flyby',
    roe: 'weapons_free',
    forcePlayerTarget: true,
    activity: normalizeActivity({
      kind: 'attack_run',
      reason: 'test_attack_run',
      anchor: { x: 0, z: 0 },
      leashRadius: 2600,
      startedTick: 0,
    }),
  };
}

function flightState() {
  const state = createGameState(4242);
  state.tick = 90;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  state.world.sectors.sector_ceres_belt = { id: 'sector_ceres_belt', tier: 2, security: 0.35 };
  return state;
}

function install(state, entities) {
  state.entities = new Map(entities.map((entity) => [entity.id, entity]));
  state.entityList = entities.slice();
}

function firingDecision(entityId, targetId) {
  return {
    entityId,
    directive: {
      objective: {
        kind: ObjectiveKind.FOCUS,
        targetId,
        reason: 'combat_doctrine:interceptor_flyby:strike',
      },
    },
    action: { actionId: 'action_burst' },
    combatDoctrine: { fireWindow: true },
  };
}

function opticRock(id, body) {
  return {
    id,
    type: 'asteroid',
    alive: true,
    pos: { x: body.x, z: body.z },
    vel: { x: 0, z: 0 },
    radius: body.radius,
    collides: true,
    data: {
      typeId: body.typeId,
      opticMaterial: body.material,
      opticStructureId: 'optic_ceres_prism_gallery',
      opticCell: `${body.ix},${body.iz}`,
    },
  };
}

function shelveOpticRock(state, entity) {
  insertAsteroidFieldRock(state, {
    id: entity.id,
    pos: { x: entity.pos.x, z: entity.pos.z },
    vel: { x: 0, z: 0 },
    radius: entity.radius,
    data: { ...entity.data },
  });
}

test('X28b1 shelved body on the lane: shelved prism is terrain, splinter return refuses', () => {
  const state = flightState();
  const bodies = compileCeresPrismGallery();
  const entities = bodies.map((body, index) => opticRock(900 + index, body));
  const at = (ix, iz) => entities[bodies.findIndex((b) => b.ix === ix && b.iz === iz)];
  const mouth = at(0, 0);
  // Mouth cell shelved into the compact field (not promoted): the optic lane
  // view still covers it (aiFireIntent.js opticLaneBodiesWithShelved), so a
  // bolt dead-on the pi heading prisms it and the ring returns to the shooter
  // (fireDiscipline.js opticReturnOnFirstContact -> OPTIC_SPLINTER_RETURN_REASON).
  shelveOpticRock(state, mouth);
  const live = entities.filter((e) => e !== mouth);
  const shooter = ship(10, 1, mouth.pos.x - 70, mouth.pos.z, combatAI());
  const target = ship(20, 0, mouth.pos.x + 400, mouth.pos.z, null);
  state.playerId = target.id;
  install(state, [shooter, target, ...live]);

  applyAIFiringIntent(firingDecision(shooter.id, target.id), state);
  assert.equal(shooter.data.intent.fire, false);
  assert.equal(shooter.data.intent.fireBlockReason, OPTIC_SPLINTER_RETURN_REASON);
  assert.equal(shooter.data.intent.fireBlockerId, mouth.id, 'blocker is the shelved mouth cell');
  // Nothing staged on a refused lane: the flush recheck finds no entry.
  assert.equal(recheckStagedAIFiringIntent(shooter, state), false);
  assert.equal(shooter.data.intent.fireBlockReason, OPTIC_SPLINTER_RETURN_REASON);
});

test('X28b2 target demoted from the live list mid-decision still commits at flush', () => {
  const state = flightState();
  const shooter = ship(10, 1, 0, 0, combatAI(), KINETIC);
  const target = ship(20, 0, 200, 0, null, KINETIC);
  state.playerId = target.id;
  install(state, [shooter, target]);

  applyAIFiringIntent(firingDecision(shooter.id, target.id), state);
  assert.equal(shooter.data.intent.fire, true);

  // Demote mid-decision: target leaves the entity list but stays in the Map
  // with the same identity generation. The flush gate keys on the Map +
  // generation (aiFireIntent.js recheckStagedAIFiringIntent), not the list
  // or the index lanes, so the staged shot re-runs and commits.
  state.entityList = state.entityList.filter((e) => e !== target);
  assert.equal(recheckStagedAIFiringIntent(shooter, state), true);
  assert.equal(shooter.data.intent.fire, true);
  assert.equal(shooter.data.combat.targetId, target.id);
});

test('X28c ally crossing the lane: ally_in_lane with exact blocker, then live recovery', () => {
  const h = livePdFixture();
  const ally = h.sim.spawn({
    type: 'ship', team: 1, pos: { x: 60, z: 0 }, radius: 16, hull: 200, hullMax: 200,
    data: { ai: { squadId: 'sq' } },
  });
  // Aim is +x (stationary threat at (120,0)); ally at along=60, lateral=0,
  // inside radius 16 + corridor 6 (fireDiscipline.js assessFriendlyFireLane).
  // Same squad, so the block holds under either crossfire discipline.
  applyAIFiringIntent(pdDecision(h.pd.id, h.threat.id), h.state);
  assert.equal(h.pd.data.intent.fire, false);
  assert.equal(h.pd.data.intent.fireBlockReason, 'ally_in_lane');
  assert.equal(h.pd.data.intent.fireBlockerId, ally.id);
  // PD policy charged the acquisition before the lane gate
  // (aiFireIntent.js policy precedes the lane assess); no refund seam fires.
  assert.equal(h.pd.data.pdScreenRuntime.activeIntercepts, 1);

  // Ally steps off the corridor: the next application recomputes the lane
  // live (no carried verdict) and commits, still on the one charge.
  ally.pos = { x: 60, z: 250 };
  applyAIFiringIntent(pdDecision(h.pd.id, h.threat.id), h.state);
  assert.equal(h.pd.data.intent.fire, true);
  assert.equal(h.pd.data.pdScreenRuntime.activeIntercepts, 1);

  // Ally crosses back between staging and flush: the recheck re-runs the
  // gate live and revokes. Recheck returns true ("entry processed",
  // aiFireIntent.js) even though the shot is now refused.
  ally.pos = { x: 60, z: 0 };
  assert.equal(recheckStagedAIFiringIntent(h.pd, h.state), true);
  assert.equal(h.pd.data.intent.fire, false);
  assert.equal(h.pd.data.intent.fireBlockReason, 'ally_in_lane');
  assert.equal(h.pd.data.intent.fireBlockerId, ally.id);
  assert.equal(h.pd.data.pdScreenRuntime.activeIntercepts, 1);
});

test('X28d1 retarget between prep and commit: fresh top threat honored at flush', () => {
  const h = livePdFixture();
  applyAIFiringIntent(pdDecision(h.pd.id, h.threat.id), h.state);
  assert.equal(h.pd.data.intent.fire, true);
  assert.equal(h.pd.data.combat.targetId, h.threat.id);
  assert.equal(h.pd.data.pdScreenRuntime.activeIntercepts, 1);

  // Closer hostile enters the screen before the flush. Scores (ship-inside
  // branch): staged threat 493.83 (X28a); newcomer at (40,0): distCharge
  // hypot(40,120)=126.49 -> 500 - 12.65 + 12 - 0.4 = 498.95, so policy
  // reselects it on the recheck rerun (aiFireIntent.js policy + recheck).
  const fresh = spawnThreat(h.sim, 40, 0);
  assert.equal(recheckStagedAIFiringIntent(h.pd, h.state), true);
  assert.equal(h.pd.data.intent.fire, true);
  assert.equal(h.pd.data.combat.targetId, fresh.id, 'fresh target honored, not the staged one');
  assert.equal(h.pd.data.pdScreenRuntime.lastTargetId, fresh.id);
  assert.equal(h.pd.data.pdScreenRuntime.activeIntercepts, 2, 'retarget spends the second charge');
});

test('X28d2 staged target destroyed before flush: target_lost, no shot at the alternative', () => {
  const h = livePdFixture();
  applyAIFiringIntent(pdDecision(h.pd.id, h.threat.id), h.state);
  assert.equal(h.pd.data.intent.fire, true);
  assert.equal(h.pd.data.pdScreenRuntime.activeIntercepts, 1);

  // Staged target dies before commit; a live alternative exists. The recheck
  // identity gate runs BEFORE any policy rerun (aiFireIntent.js
  // recheckStagedAIFiringIntent target check precedes applyAIFiringIntent),
  // so the alternative is never selected this flush.
  h.threat.alive = false;
  spawnThreat(h.sim, 80, 0);
  assert.equal(recheckStagedAIFiringIntent(h.pd, h.state), false);
  assert.equal(h.pd.data.intent.fire, false);
  assert.equal(h.pd.data.intent.fireBlockReason, 'target_lost');
  assert.equal(h.pd.data.combat.targetId, h.threat.id, 'combat target untouched: rerun never ran');
  assert.equal(h.pd.data.pdScreenRuntime.activeIntercepts, 1, 'spent charge stays spent');
  assert.equal(recheckStagedAIFiringIntent(h.pd, h.state), false, 'staged entry was deleted');
});

test('X28e saturation: two charges, third acquisition refused exactly, 44/45 recovery', () => {
  const h = livePdFixture();
  const rt = () => h.pd.data.pdScreenRuntime;
  applyAIFiringIntent(pdDecision(h.pd.id, h.threat.id), h.state);
  assert.equal(h.pd.data.intent.fire, true);
  assert.equal(rt().activeIntercepts, 1);
  assert.equal(rt().lastReleaseTick, 100, 'first spend stamps the recovery epoch');

  h.threat.alive = false;
  const second = spawnThreat(h.sim, 121, 0);
  h.state.tick = 101;
  applyAIFiringIntent(pdDecision(h.pd.id, second.id), h.state);
  assert.equal(h.pd.data.intent.fire, true);
  assert.equal(rt().activeIntercepts, 2);
  assert.equal(rt().lastReleaseTick, 100, 'second spend inside the window does not move the epoch');

  second.alive = false;
  const third = spawnThreat(h.sim, 119, 4);
  h.state.tick = 102;
  applyAIFiringIntent(pdDecision(h.pd.id, third.id), h.state);
  assert.equal(h.pd.data.intent.fire, false, 'saturated: no fallback to the directive target');
  assert.equal(h.pd.data.intent.fireBlockReason, 'pd_screen_unavailable');
  assert.equal(rt().activeIntercepts, 2);
  assert.equal(rt().lastTargetId, null, 'null selection clears lastTargetId (policy)');

  // Recovery is one charge per 45 ticks from the epoch (pdScreen.js
  // recoverPdSaturation): tick 144 is 44 elapsed, tick 145 recovers one.
  h.state.tick = 144;
  applyAIFiringIntent(pdDecision(h.pd.id, third.id), h.state);
  assert.equal(h.pd.data.intent.fire, false);
  assert.equal(h.pd.data.intent.fireBlockReason, 'pd_screen_unavailable');
  assert.equal(rt().activeIntercepts, 2);

  h.state.tick = 145;
  applyAIFiringIntent(pdDecision(h.pd.id, third.id), h.state);
  assert.equal(h.pd.data.intent.fire, true, 'one recovered charge reopens the screen at 45');
  assert.equal(h.pd.data.combat.targetId, third.id);
  assert.equal(rt().activeIntercepts, 2, 'recovered charge is immediately respent on acquisition');
  assert.equal(rt().lastReleaseTick, 145);
  assert.equal(rt().lastTargetId, third.id);
});

test('X28f destruction before commit: dead, recycled and generation-bumped shots never commit', () => {
  const state = flightState();
  const shooter = ship(10, 1, 0, 0, combatAI(), KINETIC);
  const target = ship(20, 0, 200, 0, null, KINETIC);
  state.playerId = target.id;
  install(state, [shooter, target]);
  const decision = () => firingDecision(shooter.id, target.id);

  applyAIFiringIntent(decision(), state);
  assert.equal(shooter.data.intent.fire, true);

  // Destruction between staging and flush: identity gate clears the trigger
  // with target_lost and deletes the staged entry (aiFireIntent.js recheck).
  target.alive = false;
  assert.equal(recheckStagedAIFiringIntent(shooter, state), false);
  assert.equal(shooter.data.intent.fire, false);
  assert.equal(shooter.data.intent.fireBlockReason, 'target_lost');
  assert.equal(shooter.data.intent.fireBlockerId, null);
  assert.equal(recheckStagedAIFiringIntent(shooter, state), false);

  // Recycled occupant under the same id: reference + generation mismatch is
  // the same target_lost outcome, even though the replacement is alive.
  target.alive = true;
  applyAIFiringIntent(decision(), state);
  assert.equal(shooter.data.intent.fire, true);
  const replacement = { ...target, occupantGeneration: 2, pos: { x: 200, z: 30 } };
  state.entities.set(target.id, replacement);
  state.entityList[1] = replacement;
  assert.equal(recheckStagedAIFiringIntent(shooter, state), false);
  assert.equal(shooter.data.intent.fire, false);
  assert.equal(shooter.data.intent.fireBlockReason, 'target_lost');

  // Shooter generation bump: base contract deletes the staged entry and
  // returns false WITHOUT clearing intent (aiFireIntent.js recheck shooter
  // check). Pinned as-is; the live flush sweep guards stale occupants
  // before recheck (aiPorts.js _sameLiveOccupant).
  state.entities.set(target.id, target);
  state.entityList[1] = target;
  applyAIFiringIntent(decision(), state);
  assert.equal(shooter.data.intent.fire, true);
  shooter.occupantGeneration = 2;
  assert.equal(recheckStagedAIFiringIntent(shooter, state), false);
  assert.equal(shooter.data.intent.fire, true, 'base quirk: shooter-gen path does not clear intent');
  assert.equal(recheckStagedAIFiringIntent(shooter, state), false, 'staged entry was deleted');
});

test('X28g candidate order pins: score order, exact tie by stableId, self/charge exclusion', () => {
  const charge = { id: 'ward', pos: { x: 0, z: 0 } };
  const self = { id: 'pd', pos: { x: -40, z: 0 } };
  const missile = {
    id: 'inside_missile', kind: ContactKind.PROJECTILE,
    pos: { x: 60, z: 10 }, alive: true, valid: true, hostile: true, threat: 0.9,
  };
  const insideShip = {
    id: 'inside_ship', kind: ContactKind.SHIP,
    pos: { x: 80, z: 0 }, alive: true, valid: true, hostile: true, threat: 0.4,
  };
  const outsideShip = {
    id: 'outside_ship', kind: ContactKind.SHIP,
    pos: { x: 360, z: 0 }, alive: true, valid: true, hostile: true, threat: 0.5,
  };
  // Hand scores (pdScreen.js scorePdThreat): missile inside =
  // 1000 - hypot(60,10)*0.1 - hypot(100,10)*0.01 = 992.9122...; ship inside =
  // 500 - 80*0.1 + 0.4*20 - 120*0.01 = 498.8. Missile > ship > outside.
  assert.ok(Math.abs(scorePdThreat(missile, charge.pos, 320, self.pos) - 992.9122499075897) < 1e-6);
  assert.ok(Math.abs(scorePdThreat(insideShip, charge.pos, 320, self.pos) - 498.8) < 1e-6);
  for (const contacts of [[outsideShip, insideShip, missile], [missile, insideShip, outsideShip]]) {
    const picked = selectPdInterceptTarget({ self, charge, contacts });
    assert.equal(picked.targetId, 'inside_missile', 'input order must not change the winner');
    assert.equal(picked.inside, true);
    assert.equal(picked.kind, ContactKind.PROJECTILE);
  }

  // Exact tie: mirrored ships, identical threat; scores bit-equal at
  // 500 - 100*0.1 + 0.6*20 - 100*0.01 = 501. StableId tie-break keeps the
  // lower id ('n:201' < 'n:202') from either input order (pdScreen.js select).
  const tieSelf = { id: 900, pos: { x: 0, z: 0 } };
  const tieCharge = { id: 901, pos: { x: 0, z: 0 } };
  const east = {
    id: 201, kind: ContactKind.SHIP, pos: { x: 100, z: 0 },
    alive: true, valid: true, hostile: true, threat: 0.6,
  };
  const west = {
    id: 202, kind: ContactKind.SHIP, pos: { x: -100, z: 0 },
    alive: true, valid: true, hostile: true, threat: 0.6,
  };
  assert.equal(
    scorePdThreat(east, tieCharge.pos, 320, tieSelf.pos),
    scorePdThreat(west, tieCharge.pos, 320, tieSelf.pos),
  );
  for (const contacts of [[east, west], [west, east]]) {
    assert.equal(selectPdInterceptTarget({ self: tieSelf, charge: tieCharge, contacts }).targetId, 201);
  }

  // Self and charge contacts are excluded before scoring (pdScreen.js select),
  // even as projectiles sitting on the charge.
  const onCharge = {
    id: 901, kind: ContactKind.PROJECTILE, pos: { x: 0, z: 0 },
    alive: true, valid: true, hostile: true, threat: 0.9,
  };
  const onSelf = {
    id: 900, kind: ContactKind.PROJECTILE, pos: { x: 0, z: 0 },
    alive: true, valid: true, hostile: true, threat: 0.9,
  };
  assert.equal(
    selectPdInterceptTarget({ self: tieSelf, charge: tieCharge, contacts: [onCharge, west, onSelf, east] }).targetId,
    201,
  );
});

test('X28h ward resolution walks the roster once per decision (counting, fails under two-walk shape)', () => {
  const ent = (id, team, squadId, mass, extraAi = {}) => ({
    id, team, alive: true, pos: { x: 0, z: 0 }, mass,
    data: { ai: { squadId, ...extraAi } },
  });
  const self = ent(1, 1, 'sq', 10);
  const countingList = (entities) => ({
    passes: 0,
    [Symbol.iterator]() {
      this.passes += 1;
      return entities[Symbol.iterator]();
    },
  });
  const stateFor = (list) => ({
    entities: new Map(), entityList: list, playerId: 999,
  });

  // Fallback (no explicit ward, no eligible squad member): best-ally by mass.
  // The former two-walk shape iterated the roster twice here; one pass total.
  const allyEarly = ent(2, 1, 'other', 10);
  const allyBest = ent(3, 1, 'other', 50);
  const enemy = ent(4, 0, 'other', 10);
  const list1 = countingList([self, allyEarly, enemy, allyBest]);
  assert.equal(resolvePdCharge(self, stateFor(list1)).id, 3);
  assert.equal(list1.passes, 1, 'single roster pass per resolvePdCharge decision');

  // Squad member outranks best-ally score (mass 1 beats mass 50 by precedence).
  const member = ent(5, 1, 'sq', 1);
  const list2 = countingList([self, member, allyBest]);
  assert.equal(resolvePdCharge(self, stateFor(list2)).id, 5);
  assert.equal(list2.passes, 1);

  // First squad leader outranks an earlier plain member.
  const leader = ent(6, 1, 'sq', 1, { encounterRole: 'leader' });
  const list3 = countingList([self, member, allyBest, leader]);
  assert.equal(resolvePdCharge(self, stateFor(list3)).id, 6);
  assert.equal(list3.passes, 1);
});
