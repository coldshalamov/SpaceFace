// fh2-feel-swarm-curve-02 (+1 Shot): parallel side-by-side bolts through the live Swarm route —
// the first hand offers the card, a taken rank feeds the shared attack compiler, and the weapons
// fire path spawns the row perpendicular to the aim line. Every bolt flies the aim heading at
// full damage; heat rises 20% per rank; spacing is 16 WU between neighbours, centred.
// Ranks 4-5 (five/six bolts) exceed the Swarm hand cap (SWARM_RANK_SHOT_MAX = 2, ticket-cost
// ceiling until fh2-feel-swarm-curve-26b) — the volley layout itself is proven to six bolts here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { describeVolley } from '../src/combat/attackPropagation.js';
import { collectAttackModifiers } from '../src/combat/adventureAttackReaders.js';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_RANK_SHOT_ID, swarmRankAttackStacks } from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';
import { weapons } from '../src/systems/weapons.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { CURRENT_VERSION } from '../src/save/migrations.js';
import { runMigrations } from '../src/save/saveSystem.js';

const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
const times = (id, n) => Array.from({ length: n }, () => id);
const near = (a, b) => Math.abs(a - b) < 1e-9;

function specForShotRank(rank) {
  const run = {
    kind: 'survival', phase: 'wave', ruleset: 'swarm', modifiers: [],
    pilot: { points: {}, nodes: times(SWARM_RANK_SHOT_ID, rank), banked: 1, offer: null, level: 5 },
  };
  const state = { run, playerId: 1 };
  const modifiers = collectAttackModifiers(state, { id: 1, data: { fittings: [] } }, gun);
  assert.deepEqual(Object.fromEntries(swarmRankAttackStacks(run)),
    Object.fromEntries(modifiers.filter(([id]) => id === 'mod_twin_mount')),
    'the ranked pick feeds the compiler the same stack readers see');
  const { spec, ok, issues } = compileAttackSpec({ weapon: gun, modifiers });
  assert.equal(ok, true, JSON.stringify(issues));
  return spec;
}

test('+1 Shot: first hand offers it, ranks lay out parallel rows at 16 WU, full damage, +20% heat, deterministic', () => {
  // Done-when, live route: the very first Swarm hand always carries +1 Shot.
  let seed = 4242;
  const drawState = { rng: () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; } };
  const freshRun = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 });
  const firstHand = (runSession._drawPilotCards(drawState, freshRun) || []).map((c) => (typeof c === 'string' ? c : c.id));
  assert.ok(firstHand.includes(SWARM_RANK_SHOT_ID), `first hand offers +1 Shot (dealt: ${firstHand.join(',')})`);

  const base = specForShotRank(0);
  const baseDamage = base.payload.find((p) => p.kind === 'damage').channels;
  const expected = [
    { bolts: 1, lanes: [0], heat: 1 },
    { bolts: 2, lanes: [-8, 8], heat: 1.2 },
    { bolts: 3, lanes: [-16, 0, 16], heat: 1.44 },
  ];
  for (let rank = 0; rank <= 2; rank += 1) {
    const spec = specForShotRank(rank);
    const volley = describeVolley(spec);
    assert.equal(volley.rootCount, expected[rank].bolts, `rank ${rank}: ${expected[rank].bolts} bolt(s)`);
    assert.deepEqual(volley.roots.map((r) => r.lateralWu), expected[rank].lanes, `rank ${rank}: lateral lanes`);
    assert.ok(volley.roots.every((r) => r.offsetDeg === 0), `rank ${rank}: parallel, never a fan`);
    assert.ok(near(spec.costs.heatScale, expected[rank].heat), `rank ${rank}: heat scale ${spec.costs.heatScale}`);
    assert.equal(spec.costs.payloadScale, 1, `rank ${rank}: every bolt carries full damage`);
    assert.deepEqual(spec.payload.find((p) => p.kind === 'damage').channels, baseDamage, `rank ${rank}: damage channel unchanged`);
    // Determinism: same live stacks compile to the same digest and the same row.
    const again = specForShotRank(rank);
    assert.equal(again.digest, spec.digest, `rank ${rank}: digest is stable`);
    assert.deepEqual(describeVolley(again).roots, volley.roots, `rank ${rank}: row is stable`);
  }

  // The layout itself extends to the table's ranks 4-5 (five/six bolts) even though the
  // Swarm hand caps at rank 2 today: centred rows, 16 WU apart, all on the aim heading.
  const wide = specForShotRank(2);
  const tables = [
    [0],
    [-8, 8],
    [-16, 0, 16],
    [-24, -8, 8, 24],
    [-32, -16, 0, 16, 32],
    [-40, -24, -8, 8, 24, 40],
  ];
  for (let bolts = 1; bolts <= 6; bolts += 1) {
    const row = describeVolley({ ...wide, emitter: { ...wide.emitter, rootCount: bolts } });
    assert.deepEqual(row.roots.map((r) => r.lateralWu), tables[bolts - 1], `${bolts} bolt(s): centred 16 WU row`);
    assert.ok(row.roots.every((r) => r.offsetDeg === 0), `${bolts} bolt(s): parallel`);
  }
});

test('weapons fire path spawns the +1 Shot row perpendicular to aim, velocities parallel', (t) => {
  const sim = createSimulation({ seed: 99, systems: [weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const owner = registry.get('weapons');
  const spec = specForShotRank(2);
  const w = { ...gun, defId: gun.id };

  const fireRow = (dir) => {
    const before = state.entityIndex.projectiles.length;
    owner._emitProjectileVolley(player, w, gun, dir, null, false, state, spec);
    return state.entityIndex.projectiles.slice(before);
  };

  // Aim along +x: the row spreads across z, every bolt flying +x at full damage.
  const east = fireRow(0);
  assert.equal(east.length, 3, 'rank 2 spawns three bolt rows in the projectile batch');
  assert.deepEqual(east.map((p) => p.data.spawnPos.z - east[1].data.spawnPos.z), [-16, 0, 16]);
  assert.ok(east.every((p) => near(p.data.spawnPos.x, east[0].data.spawnPos.x)), 'no spread along the aim line');
  assert.ok(east.every((p) => near(p.vel.x, east[0].vel.x) && near(p.vel.z, east[0].vel.z)), 'velocities parallel');
  assert.ok(east.every((p) => p.data.damage === gun.dmg), 'every bolt carries full damage');

  // Aim along +z: the same row now spreads across x — perpendicular follows the aim.
  const south = fireRow(Math.PI / 2);
  assert.equal(south.length, 3);
  const xs = south.map((p) => p.data.spawnPos.x).sort((a, b) => a - b);
  assert.ok(near(xs[1] - xs[0], 16) && near(xs[2] - xs[1], 16), '16 WU spacing across the aim line');
  assert.ok(south.every((p) => near(p.data.spawnPos.z, south[0].data.spawnPos.z)), 'constant along the aim line');
  assert.ok(south.every((p) => near(p.vel.x, south[0].vel.x) && near(p.vel.z, south[0].vel.z)), 'velocities parallel');
});

test('a pre-+1-Shot save converts its fitted triad/twin rigs to the parallel rig (v27 fixture)', () => {
  const envelope = JSON.parse(readFileSync(new URL('./fixtures/saves/plus-one-shot-v27.json', import.meta.url), 'utf8'));
  assert.equal(envelope.version, 27, 'fixture predates the triad conversion');
  const data = JSON.parse(JSON.stringify(envelope.data));
  assert.equal(runMigrations(data, envelope.version), true);
  assert.equal(data.player.ownedShips[0].fittings[1], 'mod_twin_mount', 'fitted triad becomes the twin rig');
  assert.equal(data.player.ownedShips[0].fittings[2], 'mod_twin_mount', 'fitted twin stays the twin rig');
  assert.equal(data.player.moduleInventory[0].defId, 'mod_twin_mount', 'spare triad becomes the twin rig');
  assert.equal(data.entities.player.data.fittings[1], 'mod_twin_mount', 'hull-record triad becomes the twin rig');
  assert.ok(!JSON.stringify(data).includes('mod_triad_mount'), 'no triad id survives the load');

  // Idempotent at current version, and the converted fitting really fires the parallel row:
  // the twin rig carries attackTraitRank 2 — +1 Shot rank 2 power in the shared compiler.
  const rerun = JSON.parse(JSON.stringify(data));
  assert.equal(runMigrations(rerun, CURRENT_VERSION), true);
  assert.deepEqual(rerun, data, 'loading the converted save again changes nothing');
  const { spec } = compileAttackSpec({ weapon: gun, modifiers: [['mod_twin_mount', 2]] });
  const row = describeVolley(spec);
  assert.equal(row.rootCount, 3);
  assert.deepEqual(row.roots.map((r) => r.lateralWu), [-16, 0, 16]);
});
