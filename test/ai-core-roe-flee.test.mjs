// Critic fix 11 (fire/flee half): a core row under HOLD_FIRE never applies a firing intent
// even mid-strike, and a row ordered to flee breaks off and steers away from the player.
import assert from 'node:assert/strict';
import test from 'node:test';

import { AICoreBrain, PACK_PHASE } from '../src/ai/core/brain.js';
import { createBus } from '../src/core/eventBus.js';

const DT = 1 / 60;

function world() {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, rot: 0, data: {} };
  const wasp = { id: 2, type: 'ship', alive: true, team: 1, pos: { x: 250, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, rot: Math.PI,
    data: { runCohort: 'survival', lootTableId: 'wasp_swarmer', enemyTypeId: 'wasp_swarmer',
      ai: { wingId: 'w', activity: { kind: 'attack_run', startedTick: 0 },
        motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn',
        zoneId: 'foundry', approachTelegraph: 'engine_flare', noFireResponseWindowS: 1, huntPlayer: true } } };
  const entities = new Map([[1, player], [2, wasp]]);
  const state = {
    playerId: 1, tick: 0, simTime: 0, entities, entityList: [player, wasp],
    settings: { gameplay: { physicsBackend: 'rapier-dynamic' } },
    physicsRuntime: { diagnostics: { backend: 'rapier-dynamic', sg02Ready: true } },
    input: { actions: {} }, simCatchupIndex: 0,
    run: { kind: 'survival', phase: 'active' },
  };
  return { state, player, wasp, ships: [player, wasp] };
}

function drive(brain, state, ships, wasp, ticks) {
  const bus = brain.ctx && brain.ctx.bus ? brain.ctx.bus : createBus();
  for (let i = 0; i < ticks; i++) {
    state.tick += 1;
    state.simTime = state.tick * DT;
    brain.step(state, { bus }, ships, state.tick);
    brain.submitControls(state, (e, c) => {
      const cs = Math.cos(e.rot); const sn = Math.sin(e.rot);
      const fwd = (c.forceLocal ? c.forceLocal.forward : 0) * 96;
      const lat = (c.forceLocal ? c.forceLocal.right : 0) * 52;
      e.vel.x += (cs * fwd - sn * lat) * DT;
      e.vel.z += (sn * fwd + cs * lat) * DT;
      e.rot += (c.torqueYaw || 0) * 2.4 * DT;
    });
    wasp.pos.x += wasp.vel.x * DT;
    wasp.pos.z += wasp.vel.z * DT;
  }
}

test('HOLD_FIRE closes the gun even in the strike window', () => {
  const { state, wasp, ships } = world();
  wasp.data.ai.roe = 'hold_fire';
  const brain = new AICoreBrain({ seed: 5 });
  drive(brain, state, ships, wasp, 600);
  const rec = brain.records.get(2);
  assert.ok(rec, 'row adopted');
  assert.notEqual(rec.phase, PACK_PHASE.STRIKE, 'a hold-fire row never sits in the strike window');
});

test('a flee order breaks the strike and steers the row away from the player', () => {
  const { state, player, wasp, ships } = world();
  const brain = new AICoreBrain({ seed: 5 });
  // Let it close first.
  drive(brain, state, ships, wasp, 240);
  const d0 = Math.hypot(wasp.pos.x - player.pos.x, wasp.pos.z - player.pos.z);
  assert.ok(d0 < 330, `closed inside ingress (${d0.toFixed(0)})`);
  wasp.data.ai.forceFlee = true;
  wasp.data.ai.swarmHunt = true;
  let phaseChanges = 0;
  brain.ctx.bus.on('ai:doctrinePhase', () => { phaseChanges += 1; });
  drive(brain, state, ships, wasp, 360);
  assert.ok(phaseChanges <= 2, `flee and hunt do not repeatedly switch phases (${phaseChanges})`);
  const rec = brain.records.get(2);
  assert.notEqual(rec.phase, PACK_PHASE.STRIKE, 'fleeing row is not striking');
  assert.notEqual(rec.phase, PACK_PHASE.WINDUP, 'fleeing row is not winding up');
  const d1 = Math.hypot(wasp.pos.x - player.pos.x, wasp.pos.z - player.pos.z);
  assert.ok(d1 > d0 + 60, `fleeing row opens distance (${d0.toFixed(0)} -> ${d1.toFixed(0)})`);
});

test('a shut-down drive resolves before the motor computes and holds instead of burning', () => {
  const { state, wasp, ships } = world();
  const brain = new AICoreBrain({ seed: 5 });
  const bus = createBus();
  state.combat = { entities: { [String(wasp.id)]: { statuses: { status_shipjack_shutdown: { id: 'status_shipjack_shutdown' } } } } };
  brain.step(state, { bus }, ships, state.tick + 1);
  const rec = brain.records.get(wasp.id);
  assert.equal(rec.req.reason, 'drive_unavailable');
  assert.deepEqual([rec.req.forceLocal.forward, rec.req.forceLocal.right, rec.req.torqueYaw, rec.req.boost],
    [0, 0, 0, false], 'a shut-down hull keeps momentum with no computed burn');
  delete state.combat.entities[String(wasp.id)].statuses.status_shipjack_shutdown;
  state.tick += 2;
  state.simTime = state.tick * DT;
  brain.step(state, { bus }, ships, state.tick);
  assert.notEqual(brain.records.get(wasp.id).req.reason, 'drive_unavailable',
    'normal pilot control resumes once the drive answers');
});

test('a hunting Wasp keeps a single warning and completes its pass in the approach overlap', () => {
  const { state, ships, wasp } = world();
  const brain = new AICoreBrain({ seed: 7 }), bus = createBus();
  let warnings = 0, committed = false;
  bus.on('ai:telegraph', e => { if (e.entityId === wasp.id) warnings++; });
  // The pilot holds just outside the pursuit ring but inside attack reach.
  wasp.pos.x = 310;
  wasp.data.ai.swarmHunt = true;
  for (let tick = 120; tick < 250; tick++) {
    state.tick = tick; state.simTime = tick * DT;
    brain.step(state, { bus }, ships, tick);
    if (brain.records.get(wasp.id)?.phase === PACK_PHASE.STRIKE) committed = true;
  }
  assert.equal(warnings, 1);
  assert.ok(committed);
});
