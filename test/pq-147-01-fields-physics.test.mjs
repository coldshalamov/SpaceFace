// PQ-147.01 — Fields participate in physics for everyone.
// A well bends ≥ 5 bodies. One ordinary-traffic role (scrap sweeper) deploys a cone.
// Fields bend motion; they are never HP auras. Volumes stay cone/ring/sheet.
import assert from 'node:assert/strict';
import test from 'node:test';

import { activeFieldSnapshot } from '../src/systems/fields.js';
import { FIELD_VOLUMES, fieldVolumeOf, fittingSentence, POWER_ROSTER } from '../src/data/fields.js';
import {
  NPC_FIELD_ROLES,
  npcFieldRole,
  planNpcFieldDeploy,
} from '../src/ai/npcFieldDeploy.js';
import { SEED, BEND_SPEED, BEND_TICKS, boot, bootPhysics, speed, cargoPod, debris, wreckHull, npcHull } from './helpers/fieldBendPhysics.mjs';

function trafficSweeper(sim, x, z) {
  return sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 12, collides: true,
    hull: 70, hullMax: 70, flightModel: { inertia: 36 },
    physicsBody: { schemaVersion: 1, radius: 12, mass: 18, inertiaY: 36, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: {
      trafficRole: 'sweeper',
      role: 'sweeper',
      trafficLabel: 'Scrap Sweeper',
      ai: { archetype: 'fleeing_trader', passive: true },
    },
  });
}

test('fitting-screen sentences for the five powers stay authored data', () => {
  for (const row of POWER_ROSTER) {
    const sentence = fittingSentence(row.id);
    assert.ok(sentence && sentence.length >= 24, `${row.id} needs a fitting sentence`);
    assert.notEqual(fieldVolumeOf(row), 'sphere');
    assert.ok(
      row.volume === FIELD_VOLUMES.RING
      || row.volume === FIELD_VOLUMES.CONE
      || row.volume === FIELD_VOLUMES.SHEET,
      `${row.id} volume must be ring/cone/sheet`,
    );
  }
});

test('ordinary-traffic sweeper and salvor plan a cone; anchors do not double-deploy', () => {
  const wreck = { id: 9, type: 'wreck', alive: true, pos: { x: 40, z: 0 }, data: { majorDebris: true } };
  const sweeper = {
    id: 8, type: 'ship', alive: true, pos: { x: 0, z: 0 },
    data: { trafficRole: 'sweeper', role: 'sweeper', ai: { archetype: 'fleeing_trader' } },
  };
  const salvor = {
    id: 11, type: 'ship', alive: true, pos: { x: 0, z: 0 },
    data: { trafficRole: 'salvor', role: 'salvor' },
  };
  const state = { entities: new Map([[8, sweeper], [9, wreck], [11, salvor]]), entityList: [sweeper, salvor, wreck] };
  assert.equal(npcFieldRole(sweeper), NPC_FIELD_ROLES.SCAVENGER_CONE);
  const plan = planNpcFieldDeploy(sweeper, state);
  assert.equal(plan.action, 'on');
  assert.equal(plan.kind, 'cone');
  assert.equal(npcFieldRole(salvor), NPC_FIELD_ROLES.SCAVENGER_CONE);
  assert.equal(planNpcFieldDeploy(salvor, state).action, 'on');
  const anchor = {
    id: 3, type: 'ship', alive: true, pos: { x: 0, z: 0 },
    data: { lootTableId: 'field_anchor_controller', fieldAnchor: { defKey: 'anchorSnare' } },
  };
  assert.equal(npcFieldRole(anchor), NPC_FIELD_ROLES.ANCHOR_WELL);
  assert.equal(planNpcFieldDeploy(anchor, state), null, 'spawn-time fieldAnchor already owns the well');
});

test('a well on seed 14701 bends ≥ 5 bodies without cutting hull', async () => {
  await (async () => {
    const t = await bootPhysics(SEED);
    const well = { x: 200, z: 0 };
    const labeled = [
      { name: 'cargo-a', body: cargoPod(t.sim, 200, 45) },
      { name: 'cargo-b', body: cargoPod(t.sim, 200, -45) },
      { name: 'debris', body: debris(t.sim, 155, 0) },
      { name: 'wreck', body: wreckHull(t.sim, 245, 10) },
      { name: 'npc-hull', body: npcHull(t.sim, 210, 70) },
    ];
    const start = labeled.map(({ body }) => ({
      x: body.pos.x,
      z: body.pos.z,
      hull: body.hull,
    }));
    t.state.input.aimWorld = well;
    t.state.input.actions.deployWell = true;
    t.sim.step();
    for (let i = 0; i < BEND_TICKS; i++) t.sim.step();
    const rows = labeled.map((row, i) => {
      const moved = Math.hypot(row.body.pos.x - start[i].x, row.body.pos.z - start[i].z);
      const spd = speed(row.body);
      return {
        name: row.name,
        speed: spd,
        travel: moved,
        bent: spd >= BEND_SPEED || moved >= 6,
        hull: row.body.hull,
      };
    });
    const bent = rows.filter((row) => row.bent);
    const line = rows.map((row) => (
      `${row.name}: ${row.speed.toFixed(1)} WU/s, ${row.travel.toFixed(1)} WU`
    )).join(' | ');
    console.log(`PQ-147.01 well seed ${SEED} / ${BEND_TICKS} ticks: bent ${bent.length}/5 — ${line}`);
    console.log(`PQ-147.01 telemetry.affected=${t.state.fields.telemetry.affected}`);
    assert.ok(
      bent.length >= 5,
      `Drop a ring that pulls loose mass into one pile; expected ≥5 bodies to drift, got ${bent.length} (${line})`,
    );
    assert.equal(labeled[0].body.collides, false, 'jettisoned cargo stays non-colliding and still obeys the well');
    assert.ok(t.state.fields.telemetry.affected >= 5, `telemetry.affected ${t.state.fields.telemetry.affected} ≥ 5`);
    for (let i = 0; i < labeled.length; i++) {
      if (start[i].hull != null) {
        assert.equal(labeled[i].body.hull, start[i].hull, `${labeled[i].name} hull must not drop — fields are not HP auras`);
      }
    }
    t.cleanup();
  })();
});

test('a scrap sweeper in ordinary traffic deploys a cone, not a sphere', () => {
  const t = boot(14711);
  const sweeper = trafficSweeper(t.sim, 80, 0);
  debris(t.sim, 140, 0);
  cargoPod(t.sim, 160, 8);
  for (let i = 0; i < 8; i++) t.sim.step();
  const snap = activeFieldSnapshot(t.state);
  const cone = snap.find((f) => f.sourceId === sweeper.id && f.kind === 'cone');
  assert.ok(cone, 'scrap sweeper near wrecks/cargo deploys a clearing cone');
  assert.equal(cone.tag, 'npc');
  assert.equal(fieldVolumeOf(cone), FIELD_VOLUMES.CONE);
  assert.notEqual(cone.volume, 'sphere');
  const deployed = t.events.find((e) => e.name === 'fields:deployed' && e.p.npc === true && e.p.kind === 'cone'
    && e.p.sourceId === sweeper.id);
  assert.ok(deployed, 'ordinary-traffic deploy is a real fields:deployed event');
  assert.equal(deployed.p.role, 'sweeper');
  assert.ok(t.state.fields.npcFields[sweeper.id], 'runtime tracks the NPC cone');
  console.log(`PQ-147.01 NPC deploy role=${deployed.p.role} volume=${fieldVolumeOf(cone)} tag=${cone.tag}`);
});
