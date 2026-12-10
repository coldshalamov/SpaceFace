// fh2-feel-swarm-curve-32 — a combination of two ranked primitives gets its stencil name
// the first time it happens in a run (run:comboSeen, once per combo per run).
//
// The producers under test are the real sim receipts, emitted with exactly the fields
// their owners send: projectile:bounced (weapons.js), projectile:hit via
// projectileHitPayload (physics.js), projectile:pierced (weapons.js),
// combat:statusApplied (statuses.js) and physics:impact (physics.js). runSession's
// listeners are the only consumer-side code under test; ranks are taken through the real
// pilot pick (choosePilotCard), never by writing the rank record directly.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { projectileHitPayload } from '../src/core/physics.js';
import {
  SWARM_COMBOS,
  SWARM_RANK_BOUNCE_ID,
  SWARM_RANK_FLAME_ID,
  SWARM_RANK_KNOCK_ID,
  SWARM_RANK_PIERCE_ID,
  SWARM_RANK_SHOT_ID,
  swarmComboById,
  swarmComboNeedsMet,
  swarmRankCapFor,
} from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';

const runWith = (nodes) => ({ pilot: { points: {}, nodes, banked: 0, offer: null } });

test('the combo table names four pairs, each attainable under its landed rank cap', () => {
  assert.deepEqual(
    SWARM_COMBOS.map((c) => [c.id, c.name, c.event]),
    [
      ['firestorm', 'FIRESTORM', 'combat:statusApplied'],
      ['ricochet_wall', 'RICOCHET WALL', 'projectile:bounced'],
      ['lance_wall', 'LANCE WALL', 'projectile:pierced'],
      ['burn_through', 'BURN THROUGH', 'projectile:pierced'],
    ],
  );
  for (const combo of SWARM_COMBOS) {
    assert.equal(combo.needs.length, 2, `${combo.id} needs exactly two primitives`);
    for (const [id, minRank] of combo.needs) {
      assert.ok(minRank >= 1 && minRank <= swarmRankCapFor(id), `${combo.id}: ${id} rank ${minRank} is attainable`);
    }
  }
  const F = SWARM_RANK_FLAME_ID, K = SWARM_RANK_KNOCK_ID, S = SWARM_RANK_SHOT_ID;
  const B = SWARM_RANK_BOUNCE_ID, P = SWARM_RANK_PIERCE_ID;
  assert.equal(swarmComboNeedsMet(runWith([F, K]), swarmComboById('firestorm')), false, 'firestorm needs flame 2');
  assert.equal(swarmComboNeedsMet(runWith([F, F, K]), swarmComboById('firestorm')), true);
  assert.equal(swarmComboNeedsMet(runWith([S, B]), swarmComboById('ricochet_wall')), false, 'ricochet wall needs shot 2');
  assert.equal(swarmComboNeedsMet(runWith([S, S, B]), swarmComboById('ricochet_wall')), true);
  assert.equal(swarmComboNeedsMet(runWith([F, P]), swarmComboById('burn_through')), false, 'burn through needs pierce 2');
  assert.equal(swarmComboNeedsMet(runWith([F, P, P]), swarmComboById('burn_through')), true);
  assert.equal(swarmComboNeedsMet(null, swarmComboById('lance_wall')), false);
  assert.equal(swarmComboById('no_such_combo'), null);
});

function boot() {
  const state = createGameState(5);
  const raw = createBus();
  const emitted = [];
  runSession.init({
    state,
    bus: {
      on: raw.on.bind(raw),
      emit(e, p) { emitted.push({ e, p }); raw.emit(e, p); },
    },
  });
  raw.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 5 });
  for (const [from, to] of [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']]) {
    raw.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 'test', tick: 0 });
  }
  assert.equal(state.run.phase, 'active');
  const player = state.playerId;
  const pick = (id) => {
    state.run.pilot = { ...state.run.pilot, banked: 1, offer: { cards: [id], rerolls: 0 } };
    assert.equal(runSession.choosePilotCard(state, 0), true, `pick ${id}`);
  };
  const at = (tick) => { state.tick = tick; };
  // projectile:bounced — weapons.js fields: {x,z,nx,ny,weaponId,rank,projectileId,ownerId,targetId}
  const bounced = (projectileId, ownerId, targetId = 900) => raw.emit('projectile:bounced', {
    x: 10, z: 20, nx: 1, ny: 0, weaponId: 'wpn_mg_m', rank: 1, projectileId, ownerId, targetId,
  });
  // projectile:hit — physics.js projectileHitPayload over a minimal projectile record
  const hit = (projectileId, targetId, ownerId) => {
    const proj = {
      id: projectileId, ownerId, vel: { x: 100, z: 0 }, rot: 0,
      data: { damage: 4, damageType: 'kinetic', weaponId: 'wpn_mg_m' },
    };
    raw.emit('projectile:hit', projectileHitPayload(proj, targetId, { x: 30, z: 0 }));
  };
  // projectile:pierced — weapons.js fields: {ownerId,targetId,x,z}
  const pierced = (targetId, ownerId = player) => raw.emit('projectile:pierced', {
    ownerId, targetId, x: 40, z: 0,
  });
  // combat:statusApplied — statuses.js fields for a burning application
  const burned = (targetId, attackerId = player) => raw.emit('combat:statusApplied', {
    attackerId, targetId, statusId: 'status_burning', stacks: 1,
    expiresTick: state.tick + 120, cueId: 'combat.status.burning',
  });
  // physics:impact — physics.js emitPhysicsImpact fields (consequence kernel v1)
  const impact = (aId, bId) => raw.emit('physics:impact', {
    backend: 'custom', consequenceKernelVersion: 1, tick: state.tick,
    aId, bId, pairKey: `${aId} ${bId}`, dp: 12, trauma: 0, impulse: 12,
    playerInvolved: false, playerCaused: false, playerDeltaV: 0, causalActorId: player,
    pos: { x: 50, z: 0 }, normal: { x: 1, z: 0 },
  });
  const combos = () => emitted.filter((x) => x.e === 'run:comboSeen').map((x) => x.p);
  return { state, player, pick, at, bounced, hit, pierced, burned, impact, combos };
}

test('ricochet wall and lance wall fire once, only with their ranks, in bounced-then-hit order', () => {
  const h = boot();
  const F = SWARM_RANK_FLAME_ID, S = SWARM_RANK_SHOT_ID;

  // No ranks held: every combo's live occurrence passes unnamed.
  h.at(100);
  h.bounced(7001, h.player); h.hit(7001, 201, h.player);
  h.pierced(101); h.pierced(102); h.pierced(103);
  h.pierced(201); h.burned(201); h.pierced(202); h.burned(202);
  h.hit(7002, 301, h.player); h.burned(301); h.impact(301, 302); h.burned(302);
  assert.deepEqual(h.combos(), [], 'nothing fires without the ranks');

  // Shot 2 + Bounce 1: an enemy bolt bouncing into a body does not count…
  h.pick(S); h.pick(S); h.pick(SWARM_RANK_BOUNCE_ID);
  h.at(2100);
  h.bounced(7101, 999); h.hit(7101, 201, 999);
  // …and neither does a hit that lands before its bounce.
  h.hit(7102, 202, h.player);
  assert.deepEqual(h.combos(), []);
  h.bounced(7102, h.player);
  h.hit(7102, 203, h.player);
  assert.deepEqual(h.combos(), [{ id: 'ricochet_wall', name: 'RICOCHET WALL' }]);
  h.at(2200);
  h.bounced(7103, h.player); h.hit(7103, 204, h.player);
  assert.equal(h.combos().length, 1, 'ricochet wall fires once per run');

  // Shot 2 + Pierce 1: three distinct bodies pierced inside one volley window.
  h.pick(SWARM_RANK_PIERCE_ID);
  h.at(4200);
  h.pierced(101); h.pierced(102);
  assert.equal(h.combos().length, 1, 'two pierces are not a wall yet');
  h.pierced(103);
  assert.deepEqual(h.combos().at(-1), { id: 'lance_wall', name: 'LANCE WALL' });
  h.pierced(104); h.pierced(105); h.pierced(106);
  assert.equal(h.combos().length, 2, 'lance wall fires once per run');
});

test('burn through and firestorm fire on their live sequences, once each, deterministically', () => {
  const h = boot();
  h.pick(SWARM_RANK_FLAME_ID); h.pick(SWARM_RANK_PIERCE_ID); h.pick(SWARM_RANK_PIERCE_ID);

  // BURN THROUGH: a flame bolt burns two bodies it pierces (pierce receipt, then the
  // burn application lands a tick later, per body's own hit).
  h.at(100); h.pierced(201);
  h.at(101); h.burned(201);
  h.at(102); h.pierced(202);
  assert.deepEqual(h.combos(), [], 'one burned-through body is not the combo');
  h.at(103); h.burned(202);
  assert.deepEqual(h.combos(), [{ id: 'burn_through', name: 'BURN THROUGH' }]);
  h.at(110); h.pierced(203); h.burned(203); h.pierced(204); h.burned(204);
  assert.equal(h.combos().length, 1, 'burn through fires once per run');

  // FIRESTORM needs Flame 2 + Knockback 1. A second ignition that follows the player's
  // own bolt-hit on that body is the bolt's burn, not a knocked neighbour's spread.
  h.pick(SWARM_RANK_FLAME_ID); h.pick(SWARM_RANK_KNOCK_ID);
  h.at(5000); h.hit(8001, 301, h.player);
  h.at(5001); h.burned(301);
  h.at(5010); h.impact(301, 302);
  h.at(5020); h.hit(8002, 302, h.player);
  h.at(5021); h.burned(302);
  assert.equal(h.combos().length, 1, 'a bolt-lit body is not a firestorm');
  // The same body catching again with no fresh bolt-hit, from the burning body that was
  // knocked into its neighbourhood, is the firestorm.
  h.at(5200); h.burned(302);
  assert.deepEqual(h.combos().at(-1), { id: 'firestorm', name: 'FIRESTORM' });
  h.at(5300); h.burned(302); h.impact(301, 303); h.burned(303);
  assert.equal(h.combos().length, 2, 'firestorm fires once per run');

  // Determinism: a fresh run driven through the same live fire reads the same name.
  const again = boot();
  again.pick(SWARM_RANK_FLAME_ID); again.pick(SWARM_RANK_FLAME_ID); again.pick(SWARM_RANK_KNOCK_ID);
  again.at(100); again.hit(9001, 401, again.player);
  again.at(101); again.burned(401);
  again.at(110); again.impact(401, 402);
  again.at(111); again.burned(402);
  assert.deepEqual(again.combos(), [{ id: 'firestorm', name: 'FIRESTORM' }]);
});
