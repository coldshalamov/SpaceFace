// FND-SIM-BOSS-SEAMS (dir.bosses.md D1) — a capital with authored swarmDeath pieces dies
// into those pieces: one ordinary tetherable boss chunk per seam, at the rotated anchors,
// masses as weights rescaled onto the boss. The Maw keeps its halves; a capital with no
// swarmDeath keeps the 4-to-6 radial scatter. Driven through the live kill route
// (owner.start + entity:killed), the same harness swarm-maw-aftermath uses.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { observeFracturePiece } from '../src/systems/hullFracture.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { findSwarmArrival, noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';

const SEED = 4242;

function fixture(t, { encounterId, fightId, boss: bossSpec }) {
  let sim;
  const helpers = {
    routeCombatDamage(packet) { return packet; },
    spawnEntity(spec) {
      const { state } = sim;
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  sim = createSimulation({ seed: SEED, systems: [createProductionCapitalBossEncounters()], helpers });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED }),
    arenaId: 'helios_core', phase: 'active', wave: 25, telemetry: {} };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: -900, z: 0 },
    vel: { x: 0, z: 0 }, radius: 8, mass: 40, hull: 100, hullMax: 100, collides: true });
  state.playerId = player.id;
  const boss = sim.spawn({ type: 'ship', team: 1, hull: 1000, hullMax: 1000, collides: true,
    data: { isCapitalBoss: true }, ...bossSpec });
  const owner = sim.registry.get('capitalBossEncounters');
  owner.start({ encounterId, fightId, bossId: boss.id, targetId: player.id });
  const kill = () => sim.bus.emit('entity:killed', { id: boss.id });
  const record = () => state.capitalBossEncounters.fights[fightId];
  return { sim, state, player, boss, owner, kill, record };
}

const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('the Anvil dies into its face, its base and four chains, each seated where it is authored', (t) => {
  const pieces = requireCapitalBossEncounter('capital_boss_anvil').swarmDeath.pieces;
  assert.deepEqual(pieces.map((p) => [p.id, p.mass, p.radius]), [
    ['face', 900, 30], ['base', 1100, 32],
    ['chain_fore_port', 30, 7], ['chain_fore_starboard', 30, 7],
    ['chain_aft_port', 30, 7], ['chain_aft_starboard', 30, 7],
  ], 'the death line of dir.bosses.md C4');

  // The hull the live round fields: its radius is what the anchors are fractions of.
  const hull = makeEnemySpawnSpec('the_anvil', 8, { x: 0, z: 0 });
  assert.equal(hull.radius, 38, 'the live Anvil hull');
  const rot = Math.PI / 2;
  const h = fixture(t, { encounterId: 'capital_boss_anvil', fightId: 'swarm:w25:the_anvil',
    boss: { ...hull, vel: { x: 12, z: -7 }, rot, data: { ...hull.data, isCapitalBoss: true } } });
  h.kill();

  const bodies = h.record().swarmAmmoChunks.map((id) => h.state.entities.get(id));
  assert.equal(bodies.length, pieces.length, 'one body per authored piece');
  assert.equal(h.boss.alive, false, 'the hull is spent into its pieces');

  // Masses are weights spread over the hull's own mass.
  const weights = pieces.reduce((sum, p) => sum + p.mass, 0);
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    assert.ok(close(b.mass, pieces[i].mass * hull.mass / weights), `piece ${i} mass keeps its weight`);
    assert.equal(b.radius, pieces[i].radius, `piece ${i} keeps its authored radius`);
    assert.equal(b.data.swarmBossChunk, true, `piece ${i} is an ordinary boss chunk`);
    assert.equal(b.data.physicalRole, 'throw_mass', `piece ${i} is throw-mass`);
    assert.equal(isAttachable(b, h.state.playerId, h.state), true,
      `piece ${i} passes the live Rope eligibility gate (tetherGameplay isAttachable)`);
    assert.equal(b.flags.persistent, true, `piece ${i} outlives the round`);
    assert.ok(b.data.scanLabel.endsWith(pieces[i].label.toUpperCase()), `piece ${i} is named for its seam`);
    assert.equal(b.data.swarmSeamPieceId, pieces[i].id, `piece ${i} carries its seam id`);
    // The wreck density would give a slab the inertia of a body nearly three times heavier.
    assert.ok(close(b.physicsBody.inertiaY, 0.5 * b.mass * b.radius ** 2, 1e-3),
      `piece ${i} turns as its own mass (${b.physicsBody.inertiaY})`);
  }
  assert.ok(close(bodies.reduce((sum, b) => sum + b.mass, 0), hull.mass), 'pieces sum to the boss mass');

  // Places: authored anchors, scaled by the boss radius and turned by its rot. The fracture
  // balance shifts the group so its centre of mass stays on the boss, so assert the geometry
  // between pieces (which the balance preserves exactly) plus the centre itself. A piece the
  // seat search had to move off its seam, because two were authored overlapping, fails here.
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const turned = ({ x, z }) => ({ x: x * cos - z * sin, z: x * sin + z * cos });
  const anchorLocal = pieces.map((p) => ({ x: p.anchor.x * hull.radius, z: p.anchor.z * hull.radius }));
  for (let i = 0; i < bodies.length; i++) {
    for (let j = 0; j < bodies.length; j++) {
      const want = turned({ x: anchorLocal[i].x - anchorLocal[j].x, z: anchorLocal[i].z - anchorLocal[j].z });
      assert.ok(close(bodies[i].pos.x - bodies[j].pos.x, want.x),
        `piece ${i}-${j} x offset keeps the turned anchors (got ${bodies[i].pos.x - bodies[j].pos.x}, want ${want.x})`);
      assert.ok(close(bodies[i].pos.z - bodies[j].pos.z, want.z),
        `piece ${i}-${j} z offset keeps the turned anchors (got ${bodies[i].pos.z - bodies[j].pos.z}, want ${want.z})`);
    }
  }
  const total = bodies.reduce((sum, b) => sum + b.mass, 0);
  assert.ok(close(bodies.reduce((s, b) => s + b.mass * b.pos.x, 0) / total, h.boss.pos.x), 'centre of mass on the boss');
  assert.ok(close(bodies.reduce((s, b) => s + b.mass * b.pos.z, 0) / total, h.boss.pos.z), 'centre of mass on the boss');
  assert.ok(close(bodies.reduce((s, b) => s + b.mass * b.vel.x, 0) / total, h.boss.vel.x), 'momentum carries the boss velocity');
  assert.ok(close(bodies.reduce((s, b) => s + b.mass * b.vel.z, 0) / total, h.boss.vel.z), 'momentum carries the boss velocity');
});

test('rocks lying against the Anvil move its pieces but never swallow them', (t) => {
  // A kill is usually made with something still touching the hull: nose, flank and tail here.
  const hull = makeEnemySpawnSpec('the_anvil', 8, { x: 0, z: 0 });
  const h = fixture(t, { encounterId: 'capital_boss_anvil', fightId: 'swarm:w25:the_anvil',
    boss: { ...hull, vel: { x: 0, z: 0 }, rot: 0, data: { ...hull.data, isCapitalBoss: true } } });
  const rocks = [[54, 0], [0, 54], [-54, 0]].map(([x, z]) => h.sim.spawn({ type: 'asteroid', team: 2,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius: 16, mass: 240, hull: 160, hullMax: 160, collides: true }));
  h.kill();
  const bodies = h.record().swarmAmmoChunks.map((id) => h.state.entities.get(id));
  assert.equal(bodies.length, 6, 'the face, the base and all four chains still fall');
  for (const b of bodies) {
    for (const rock of rocks) {
      assert.ok(Math.hypot(b.pos.x - rock.pos.x, b.pos.z - rock.pos.z) >= b.radius + rock.radius,
        `${b.data.swarmSeamPieceId} is not born inside a rock`);
    }
  }
});

test('a floor crowded with wreckage sheds chains, never the face and base', (t) => {
  const hull = makeEnemySpawnSpec('the_anvil', 8, { x: 0, z: 0 });
  const h = fixture(t, { encounterId: 'capital_boss_anvil', fightId: 'swarm:w25:the_anvil',
    boss: { ...hull, vel: { x: 0, z: 0 }, rot: 0, data: { ...hull.data, isCapitalBoss: true } } });
  // 27 of the 32 live fracture pieces are already on the floor.
  for (let i = 0; i < 27; i++) {
    observeFracturePiece(h.state, h.sim.spawn({ type: 'wreck', team: 2, radius: 4, mass: 10,
      pos: { x: 600 + i * 20, z: 600 }, vel: { x: 0, z: 0 }, data: { swarmBossChunk: true } }));
  }
  h.kill();
  assert.deepEqual(h.record().swarmAmmoChunks.map((id) => h.state.entities.get(id).data.swarmSeamPieceId),
    ['face', 'base', 'chain_fore_port', 'chain_fore_starboard', 'chain_aft_port']);
});

// The real hall, the real damage route. A champion comes in through a blast door and fights
// close to it, where a wall panel read as a circle used to refuse every break.
test('in the Foundry an Anvil that dies at the door it came through still leaves its pieces, the Rope on a slab', async (t) => {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 25 });
  t.after(() => runtime.dispose?.());
  const record = () => Object.values(state.capitalBossEncounters?.fights || {})
    .find((r) => r.mode === 'swarm' && state.entities.get(r.bossId));
  for (let i = 0; i < 1800 && !record(); i++) runtime.step(DT);
  const rec = record();
  assert.equal(rec?.encounterId, 'capital_boss_anvil', 'round 25 fields the Anvil');
  for (let i = 0; i < 30; i++) runtime.step(DT);
  const boss = state.entities.get(rec.bossId);
  const hall = activeFoundryHall(state);
  // The pilot's line is on the hull before it dies, as it is in the fight.
  const lines = (runtime.getSystem('actions')?.kernel || runtime.getSystem('combat').kernel).attachments;
  const made = lines.create({ defId: 'tether_standard', ownerId: player.id, targetId: boss.id });
  assert.equal(made.ok, true, made.reason);

  const door = hall.doors.find((d) => d.id === 'door_n_w1');
  player.pos.x = door.pos.x + door.normal.x * 260;
  player.pos.z = door.pos.z + door.normal.z * 260;
  boss.alive = false;
  const seat = findSwarmArrival(state, { x: door.pos.x, z: door.pos.z }, boss.radius,
    { anchor: player.pos, ingress: true, capital: true });
  boss.alive = true;
  assert.ok(seat, 'the live arrival seats the champion');
  boss.pos.x = seat.x; boss.pos.z = seat.z; boss.vel.x = 0; boss.vel.z = 0;
  // Pilot on the flank, where a chain sits nearest his bearing and would win the Rope.
  boss.rot = Math.atan2(player.pos.z - seat.z, player.pos.x - seat.x) - Math.PI / 2;

  boss.hull = 1; boss.shield = 0;
  noteSwarmPilotAction(state); // the round holds all harm until the pilot's first act
  runtime.getHelpers().routeCombatDamage({ attackerId: player.id, targetId: boss.id,
    packet: { ...scalarHitToDamagePacket({ damage: 60, damageType: 'kinetic', source: { kind: 'test' } }),
      flags: { allowAnyTarget: true } } });
  assert.equal(boss.alive, false, 'the hit kills it');

  const bodies = rec.swarmAmmoChunks.map((id) => state.entities.get(id));
  assert.equal(bodies.length, 6, 'the face, the base and four chains');
  const slabs = [...state.entities.values()].filter((e) => e.data?.foundryHallBox?.hx > 0);
  for (const b of bodies) {
    for (const slab of slabs) {
      const box = slab.data.foundryHallBox;
      const gap = Math.hypot(Math.max(0, Math.abs(b.pos.x - slab.pos.x) - box.hx),
        Math.max(0, Math.abs(b.pos.z - slab.pos.z) - box.hz));
      assert.ok(gap >= b.radius, `${b.data.swarmSeamPieceId} is not born inside ${slab.data.roomToyId}`);
    }
  }
  const line = lines.listForEntity(player.id, true)[0];
  const held = bodies.find((b) => b.id === line?.targetId);
  assert.ok(held, 'the live Rope moved onto a piece');
  assert.ok(['face', 'base'].includes(held.data.swarmSeamPieceId),
    `the Rope holds a slab, not ${held.data.swarmSeamPieceId}`);
});

test('the Maw still dies into two halves and its scrap, seams or not', (t) => {
  const h = fixture(t, { encounterId: 'capital_boss_hulk', fightId: 'swarm:w5:iron_maw',
    boss: { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 60, mass: 2000 } });
  h.kill();
  const record = h.record();
  assert.equal(record.mawDeath.halves.length, 2, 'the keel halves are unchanged');
  for (const id of record.mawDeath.halves) {
    const half = h.state.entities.get(id);
    assert.equal(half.data.mawHalf, true, 'a real Maw half');
    assert.equal(half.data.tetherable, true, 'a half can be roped');
    assert.equal(isAttachable(half, h.state.playerId, h.state), true,
      'a half passes the live Rope eligibility gate');
  }
  assert.equal(record.mawDeath.scrap.length, 60, 'the scrap fountain is unchanged');
});

test('a capital with no swarmDeath still leaves the 4-to-6 radial chunks', (t) => {
  const encounter = requireCapitalBossEncounter('capital_boss_crane');
  assert.equal(encounter.swarmDeath, undefined, 'the crane authors no seams yet');
  const h = fixture(t, { encounterId: 'capital_boss_crane', fightId: 'swarm:w20:yardmaster',
    boss: { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 40, mass: 680 } });
  h.kill();
  const chunks = h.record().swarmAmmoChunks;
  assert.ok(chunks.length >= 4 && chunks.length <= 6, `four-to-six chunks, got ${chunks.length}`);
  for (const id of chunks) {
    const c = h.state.entities.get(id);
    assert.equal(c.data.swarmBossChunk, true, 'an ordinary boss chunk');
    assert.equal(c.data.tetherable, true, 'a chunk can be roped');
    assert.equal(c.data.swarmSeamPieceId, undefined, 'no seam stamp on a scatter chunk');
  }
});
