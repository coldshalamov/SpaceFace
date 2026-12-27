import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderTable, createRenderTableReader, createRenderTableWriter, RENDER_EFFECT_CAPACITY } from '../src/core/renderTable.js';
import { createCombatEffectView, writeCombatEffects } from '../src/runtime/combatEffectFrames.js';
import { createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { reserveProjectileCapacity, PROJECTILE_LIVE_CAP } from '../src/combat/projectileFlight.js';
import { EMERGENT_HOST_FIELDS, EMERGENT_POOL } from '../src/data/emergentPrimitives.js';

function setup() {
  const state = { entityList: [], entities: new Map(), mode: 'flight', playerId: 0 }, page = {};
  const descriptor = createRenderTable({ capacity: 4, projectileCapacity: 2, beamCapacity: 2 });
  const actors = { begin() {}, writeActor() { return false; }, playerRecipe() { return null; }, confirmPublication() {} };
  const writer = createRenderTableWriter(descriptor, { actors, effects: writeCombatEffects });
  const reader = createRenderTableReader(descriptor), view = createCombatEffectView();
  let tick = 0;
  function publish(epoch = 1) {
    state.tick = ++tick;
    state.simTime = tick / 60;
    const combat = { epoch, sequence: tick, admissionGeneration: 1, gameplayCommit: tick, physicsCommit: tick,
      resolvedInputSequence: tick, outcomeSequence: 0, timeOrigin: 1000, monotonicMs: tick * 1000 / 60, stepCount: tick };
    writer.writeTick(state, tick, state.simTime, combat.monotonicMs, null, { lifecycleGeneration: 1 }, null, combat);
    const frame = reader.read().snapshot.combat;
    assert.equal(frame.coverageTick, tick);
    view.accept(frame);
    return frame;
  }
  const shot = { kind: 'arc_caster', alive: true, x: 25, y: 10, z: 0, vx: 240, vy: 0, vz: 0 };
  state.emergent = { hot: true, projectileLive: 1, projectiles: [shot], owners: {}, presentation: [], presentationCount: 0 };
  state.swarmBrood = { cap: 2, wave: 3, aliveCount: 1, alive: [0, 1], px: [0, 23], pz: [0, 10], heading: [0, 0.6],
    phase: [0, 1], timer: [0, 0.5], teleX: [0, 18], teleZ: [0, 50], family: [0, 3], seedPhase: [0, 3.3], affix: [0, 1] };
  state.hullBurst = { phase: 'active', kind: 'lance', hits: 1 };
  return { state, page, shot, view, publish, draw: tick => view.present(page, tick / 60) };
}

test('the actor clock carries active ordnance and warning rows between the slower domain updates', () => {
  const { state, page, shot, publish, draw } = setup();
  const d = createDomainDiffer({ combatDrawTransport: true });
  const update = d.diff(state, 1);
  assert.equal(update.updates.some(u => ['emergent', 'hullBurst', 'swarmBrood'].includes(u.segs[0])), false);
  assert.equal(publish().effectCount, 49);
  draw(1);
  const bodies = page.swarmBrood, shots = page.emergent.picture.projectiles;
  assert.equal(shots[0].x, 25);
  assert.equal(page.hullBurst.kind, 'lance');
  shot.x += 4;
  state.swarmBrood.px[1] -= 3;
  const second = publish();
  second.effects.fill(0); // the accepted picture must not alias the table reader's recyclable buffer
  draw(1.5);
  assert.equal(shots[0].x, 27);
  assert.equal(bodies.px[1], 21.5);
  draw(2);
  assert.equal(shots[0].x, 29);
  assert.equal(bodies.px[1], 20);
  assert.equal(bodies.alive[0], 0);
  assert.equal(bodies.teleX[1], 18);
  assert.equal(bodies.phase[1], 1);
  state.swarmBrood = { beams: [{ state: 1, x: 22, z: 17, t: 0.3, total: 1, width: 3, range: 20, a0: 0.1, a1: 0.4 }] };
  state.emergent.hot = false;
  state.hullBurst.phase = 'ready';
  publish();
  draw(3);
  assert.equal(page.hullBurst, null);
  assert.equal(page.emergent, null);
  assert.equal(page.swarmBrood.aliveCount, 0);
  assert.equal(page.swarmBrood.beams.length, 1);
  state.swarmBrood = null;
  assert.equal(publish().effectCount, 0);
  draw(4);
  assert.equal(page.swarmBrood, null);
});

test('hostile cap retirements follow the presented tick and expire without adding idle rows', () => {
  const { state, page, publish, draw } = setup();
  state.swarmBrood = state.emergent = state.hullBurst = null;
  assert.equal(publish().effectCount, 0);
  const shot = { id: 15, type: 'projectile', alive: true, team: 1, occupantGeneration: 9001 };
  state.entityList.push(shot);
  assert.equal(reserveProjectileCapacity(state, PROJECTILE_LIVE_CAP), 1);
  const packet = publish();
  assert.equal(packet.effectCount, 5);
  packet.effects.fill(0);
  draw(1.5);
  assert.ok(!page.boltRetirements);
  draw(2);
  const { rows, start, end } = page.boltRetirements;
  assert.deepEqual(Array.from(rows.slice(start, end)), [15, 9001, 1 / 60]);
  for (let i = 3; i <= 10; i++) publish();
  assert.equal(publish().effectCount, 0);
  draw(11);
  assert.equal(page.boltRetirements, null);
});

test('slot reuse and new admissions cannot stretch the previous battle into this one', () => {
  const { state, page, shot, publish, draw, view } = setup();
  publish();
  shot.x = 55_000;
  state.swarmBrood.px[1] = 124;
  state.swarmBrood.seedPhase[1] = 0.4;
  publish();
  draw(1.5);
  assert.equal(page.emergent.picture.projectiles[0].x, 25);
  assert.equal(page.swarmBrood.px[1], 23);
  shot.x = 300;
  publish(2);
  draw(2.5);
  assert.equal(page.emergent.picture.projectiles[0].x, 300);
  view.clear(page);
  assert.equal(page.swarmBrood, null);
  assert.equal(page.emergent, null);
  assert.equal(page.hullBurst, null);
});

test('simultaneous full ordnance, hardware, beam flash and ram fit alongside a full Brood picture', () => {
  const { state, shot, publish, draw, page } = setup();
  const w = state.emergent;
  state.swarmBrood = null;
  w.presentationCount = EMERGENT_POOL.presentation;
  w.projectileLive = EMERGENT_POOL.projectiles;
  w.projectiles = Array(w.projectileLive).fill(shot);
  w.presentation = Array(w.presentationCount).fill({ kind: 'arc', x: 12, y: 82, z: 10, x2: 60, y2: 0, z2: 6, scale: 1, ttl: 0.12 });
  for (const [name, fields] of Object.entries(EMERGENT_HOST_FIELDS)) {
    w[name] = Array(EMERGENT_POOL[name]).fill(Object.fromEntries(fields.map(key => [key, 4])));
  }
  for (let i = 1; i <= EMERGENT_POOL.links + EMERGENT_POOL.springs; i++) w.owners[i] = { grav: i, quantum: 2 };
  state.capitalBossEncounters = { fights: {} };
  for (let id = 1; id <= 3; id++) {
    state.entities.set(id, { id, alive: true, occupantGeneration: id });
    state.capitalBossEncounters.fights[id] = { fightId: 'swarm' + id, encounterId: 'alpha', bossId: id, wave: 2,
      started: true, clock: 22, phase: 'tell', actIndex: 0, cast: { id: 'attack', beatId: 'wave', startedAt: 14 } };
  }
  state.simTime = 0;
  for (let i = 0; i < 100; i++) state.entityList.push({ id: 100 + i, type: 'projectile', alive: true, team: 1, occupantGeneration: 10 + i });
  assert.equal(reserveProjectileCapacity(state, PROJECTILE_LIVE_CAP), 100);
  const packet = publish();
  assert.ok(packet.effectCount + 1660 <= RENDER_EFFECT_CAPACITY);
  draw(1);
  assert.equal(page.boltRetirements.end - page.boltRetirements.start, 64 * 3);
  assert.equal(page.capitalDrawClocks.count, 3);
  const p = page.emergent.picture;
  assert.equal(p.projectiles.length, 96);
  assert.equal(p.presentation[47].y2, 0);
  assert.equal(p.stickies[23].armed, true);
  assert.equal(p.stickies[23].oy, 4);
  assert.equal(p.owners[24].grav, 24);
  assert.equal(p.springs[15].rest, 4);
});
