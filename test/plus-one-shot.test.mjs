// fh2-feel-swarm-curve-02 (+1 Shot): parallel side-by-side bolts through the live Swarm route —
// the first hand offers the card, a taken rank feeds the shared attack compiler, and the weapons
// fire path spawns the row perpendicular to the aim line. Every bolt flies the aim heading at
// full damage; heat rises 20% per rank; spacing is 16 WU between neighbours, centred.
// Rank 3 (four bolts) is the Swarm hand cap (SWARM_RANK_SHOT_MAX = 3, fh2-feel-swarm-curve-26b);
// ranks 4-5 (five/six bolts) exceed it — the volley layout itself is proven to six bolts here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { describeVolley } from '../src/combat/attackPropagation.js';
import { collectAttackModifiers } from '../src/combat/adventureAttackReaders.js';
import { createSimulation } from '../src/core/sim.js';
import { createRunState, runXpForLevel } from '../src/core/runState.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_RANK_SHOT_ID, swarmRankAttackStacks } from '../src/data/swarmRanks.js';
import { runSession } from '../src/systems/runSession.js';
import { weapons } from '../src/systems/weapons.js';
import { flyProjectiles } from '../src/core/projectileFlight.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { CURRENT_VERSION } from '../src/save/migrations.js';
import { runMigrations } from '../src/save/saveSystem.js';
import { pilotCardFace } from '../src/ui/pilotCards.js';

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
    { bolts: 4, lanes: [-24, -8, 8, 24], heat: 1.728 },
  ];
  for (let rank = 0; rank <= 3; rank += 1) {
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
  // Swarm hand caps at rank 3 today: centred rows, 16 WU apart, all on the aim heading.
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

test('the third dealt +1 Shot pick fires four parallel bolts and leaves the next hand full', (t) => {
  const seed = 99;
  const sim = createSimulation({ seed, systems: [runSession, weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const transition = (nextPhase) => {
    bus.emit('run:transitionRequested', {
      expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: state.tick,
    });
    assert.equal(state.run.phase, nextPhase);
  };
  const clearRound = (wave, level) => {
    bus.emit('run:awardRequested', { xp: runXpForLevel(level) - state.run.xp, reason: 'wave_cleared', wave });
    transition('cleanup');
    transition('draft');
  };
  const takeShot = () => {
    const index = state.run.pilot.offer.cards.indexOf(SWARM_RANK_SHOT_ID);
    assert.ok(index >= 0, 'the live hand deals +1 Shot');
    bus.emit('run:pilotCardRequested', { index });
  };

  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, zeroScrapOpening: true });
  transition('arena_intro');
  transition('wave_intro');
  transition('active');
  clearRound(1, 3);
  takeShot();
  takeShot();
  transition('wave_intro');
  transition('active');
  clearRound(2, 5);
  const face = pilotCardFace(state, SWARM_RANK_SHOT_ID);
  assert.equal(face.tag, 'Rank 3 of 3');
  assert.equal(face.text, 'Fire four bolts at once, side by side.');
  takeShot();
  const nextHand = state.run.pilot.offer.cards;
  assert.equal(nextHand.length, 3, 'another card takes the slot after the final +1 Shot pick');
  assert.ok(!nextHand.includes(SWARM_RANK_SHOT_ID), '+1 Shot cannot be dealt past rank 3');
  transition('wave_intro');
  transition('active');

  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  registry.get('weapons')._serviceProjectileWeapon(
    player, { ...gun, defId: gun.id }, gun, true, 100, 1 / 60, state, 0, null,
  );
  const row = state.entityIndex.projectiles;
  assert.equal(row.length, 4, 'rank 3 spawns four bolts in the projectile batch');
  const { vel, data: { spawnPos } } = row[0];
  const speed = Math.hypot(vel.x, vel.z);
  for (const [index, bolt] of row.entries()) {
    const dx = bolt.data.spawnPos.x - spawnPos.x;
    const dz = bolt.data.spawnPos.z - spawnPos.z;
    assert.ok(near(dx * vel.x + dz * vel.z, 0), 'the row is perpendicular to the firing direction');
    assert.ok(near((dz * vel.x - dx * vel.z) / speed, index * 16), 'adjacent bolts are 16 WU apart');
    assert.ok(near(bolt.vel.x, vel.x) && near(bolt.vel.z, vel.z), 'all four travel in parallel');
    assert.equal(bolt.data.damage, gun.dmg, 'every bolt carries full damage');
  }
});

test('a post between the two right lanes clips only the outside bolt and siblings own independent hits', t => {
  const sim = createSimulation({ seed: 91, systems: [weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  state.mode = 'flight';
  const ship = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } });
  state.playerId = ship.id;
  const guns = registry.get('weapons');
  const mount = { ...gun, defId: gun.id };
  const origin = guns._muzzle(ship, mount, 0);
  sim.spawn({ type: 'station', radius: 3, collides: true, pos: { x: origin.x, z: origin.z + 16 } });
  const spec = specForShotRank(3);
  guns._emitProjectileVolley(ship, mount, gun, 0, null, false, state, spec);
  const bolts = state.entityIndex.projectiles;
  assert.deepEqual(bolts.map(b => Math.round(b.pos.z - origin.z)), [-24, -8, 8]);
  const roots = bolts.map(b => guns._attackLive.get(b.id).runtime);
  assert.equal(new Set(roots.map(r => r.budget)).size, 1);
  assert.equal(new Set(roots.map(r => r.visitedTargets)).size, 3);
  assert.equal(new Set(roots.map(r => r.remaining)).size, 3);
  assert.ok(bolts.every(b => b.ownerId === ship.id));

  const victim = sim.spawn({ type: 'ship', team: 1, radius: 21, mass: 50, hull: 5000, hullMax: 5000,
    pos: { x: origin.x + 45, z: origin.z - 8 }, collides: true });
  const hits = [];
  sim.bus.on('projectile:hit', p => { if (p.targetId === victim.id) hits.push([p.ownerId, p.damage]); });
  const step = { steps: 1, substeps: 6, h: Math.fround(1 / 360), ox: 0, oz: 0,
    consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 };
  for (let i = 0; i < 15 && hits.length < 3; i++) {
    state.tick++;
    flyProjectiles(bolts, step);
    registry.get('physics').sweepProjectiles(1 / 60, state);
  }
  assert.deepEqual(hits, Array(3).fill([ship.id, gun.dmg]));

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
