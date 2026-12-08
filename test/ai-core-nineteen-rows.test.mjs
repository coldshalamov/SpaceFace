// Critic fix 3 acceptance: 19 core rows, no row stationary over 3 s, every row within 400 WU
// of the player inside 10 s, every kind strikes. Rows are integrated as point masses driven by
// the core's own normalized control outputs, so the test measures the brain's steering, not the
// physics backend.
import assert from 'node:assert/strict';
import test from 'node:test';

import { AICoreBrain, PACK_PHASE } from '../src/ai/core/brain.js';
import { PACK_ARCHETYPES } from '../src/data/aiBehaviours.js';
import { createBus } from '../src/core/eventBus.js';

const DT = 1 / 60;
const TICKS = 600; // 10 s
const KINDS = ['wasp_swarmer', 'detonator_dart', 'choir_zealot'];
const COUNTS = { wasp_swarmer: 8, detonator_dart: 6, choir_zealot: 5 };

function buildWorld() {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, rot: 0, data: {} };
  const entities = new Map([[1, player]]);
  const entityList = [player];
  const rows = [];
  let id = 2;
  let slot = 0;
  for (const kind of KINDS) {
    for (let k = 0; k < COUNTS[kind]; k++) {
      const angle = (slot / 19) * Math.PI * 2;
      const range = 700 + (slot % 5) * 50;
      const e = { id: id++, type: 'ship', alive: true, team: 1,
        pos: { x: Math.cos(angle) * range, z: Math.sin(angle) * range },
        vel: { x: 0, z: 0 }, radius: 12, rot: angle + Math.PI,
        data: { runCohort: 'survival', lootTableId: kind, enemyTypeId: kind,
          ai: { wingId: `${kind}-${k % 2}`, activity: { kind: 'attack_run', startedTick: 0 },
            motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn',
            zoneId: 'foundry', approachTelegraph: 'engine_flare', noFireResponseWindowS: 1, huntPlayer: true } },
        kind };
      entities.set(e.id, e);
      entityList.push(e);
      rows.push(e);
      slot++;
    }
  }
  const state = {
    playerId: 1, tick: 0, simTime: 0, entities, entityList,
    settings: { gameplay: { physicsBackend: 'rapier-dynamic' } },
    physicsRuntime: { diagnostics: { backend: 'rapier-dynamic', sg02Ready: true } },
    input: { actions: {} }, simCatchupIndex: 0,
    run: { kind: 'survival', phase: 'active' },
  };
  return { state, player, rows, ships: entityList.slice() };
}

test('19 core rows close on the player, keep moving, and every kind strikes', () => {
  const { state, player, rows, ships } = buildWorld();
  const bus = createBus();
  const brain = new AICoreBrain({ seed: 11 });
  const ctx = { bus };
  const track = new Map(rows.map((e) => [e.id, { positions: [], minDist: Infinity, struck: false }]));

  for (let tick = 1; tick <= TICKS; tick++) {
    state.tick = tick;
    state.simTime = tick * DT;
    brain.step(state, ctx, ships, tick);
    brain.writeControls(state, DT,
      (entity, request) => request,
      (entity, control) => {
        // Point-mass integration of the core's normalized control in the hull's local frame.
        const c = Math.cos(entity.rot); const s = Math.sin(entity.rot);
        const fwd = (control.forceLocal ? control.forceLocal.forward : 0) * 96;
        const lat = (control.forceLocal ? control.forceLocal.right : 0) * 52;
        entity.vel.x += (c * fwd - s * lat) * DT;
        entity.vel.z += (s * fwd + c * lat) * DT;
        entity.rot += (control.torqueYaw || 0) * 2.4 * DT;
      });
    for (const e of rows) {
      e.pos.x += e.vel.x * DT;
      e.pos.z += e.vel.z * DT;
      const t = track.get(e.id);
      t.positions.push({ x: e.pos.x, z: e.pos.z });
      const dx = e.pos.x - player.pos.x; const dz = e.pos.z - player.pos.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < t.minDist) t.minDist = d;
      const rec = brain.records.get(e.id);
      if (rec && rec.phase === PACK_PHASE.STRIKE) t.struck = true;
    }
  }

  for (const e of rows) {
    const t = track.get(e.id);
    assert.ok(t.minDist < 400, `${e.kind}#${e.id} closes within 400 WU (min ${t.minDist.toFixed(0)})`);
    // No stationary 3 s window after the first second of spool-up.
    for (let start = 60; start + 180 < t.positions.length; start += 60) {
      const a = t.positions[start]; const b = t.positions[start + 180];
      const moved = Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2);
      assert.ok(moved > 2, `${e.kind}#${e.id} never stationary over the 3 s window at tick ${start} (moved ${moved.toFixed(2)})`);
    }
  }
  for (const kind of KINDS) {
    const struck = rows.filter((e) => e.kind === kind).some((e) => track.get(e.id).struck);
    assert.ok(struck, `${kind} reaches its strike phase (${PACK_ARCHETYPES[kind].strikePhase})`);
  }
});
